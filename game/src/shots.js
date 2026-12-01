// The screenshot scenes behind ?shot=cover|night|craft|gather. Each one plays
// the real rules forward from a fresh world for a fixed stretch, steered by a
// simple autopilot (gather the nearest resource, build a fire as soon as the
// wood and stone allow, stand by the fire at night and swing at anything
// close), so the frame is what a short game really looks like — and the same
// seed always gives the same frame.
//
// The staging decisions here are deliberate and frozen: changing what the
// autopilot does changes the verified screenshots, so this file is only
// ever restructured, never re-tuned, without re-shooting the contact sheet.

import { CREATURE, DAY, PLAYER, RECIPES } from './config.js';
import { fireAt, stepWorld, resetWorld } from './world.js';
import { SCREEN_PLAY } from './render.js';

const STEP = 1 / 60;

function distanceBetween(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

function findNearestResource(state) {
  let best = null;
  let bestD = Infinity;
  for (const r of state.resources) {
    if (r.hits <= 0) continue;
    const d = distanceBetween(state.player.x, state.player.y, r.x, r.y);
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return { res: best, d: bestD };
}

function findNearestCreature(state) {
  let best = null;
  let bestD = Infinity;
  for (const c of state.creatures) {
    const d = distanceBetween(state.player.x, state.player.y, c.x, c.y);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return { creature: best, d: bestD };
}

// Steer the pilot toward a point: walk while far away, stand still on arrival.
function walkToward(state, ctrl, tx, ty, stopAt) {
  const p = state.player;
  if (distanceBetween(p.x, p.y, tx, ty) > stopAt) {
    const a = Math.atan2(ty - p.y, tx - p.x);
    ctrl.mx = Math.cos(a);
    ctrl.my = Math.sin(a);
  }
  return ctrl;
}

// One pilot decision for this step: where to walk, whether to gather, and
// which one-shot action (if any) to fire.
function pilotStep(state) {
  const p = state.player;
  const fire = fireAt(state);
  const ctrl = { mx: 0, my: 0, gather: false, attack: false, attackAngle: p.facing };
  const dark = state.clock >= DAY.nightStart && state.clock < DAY.dawnStart;

  // Eat before starving.
  if (p.hunger < 50 && p.berries > 0) ctrl.eat = true;
  // Build a fire the moment the wood and stone allow it.
  if (!fire && p.wood >= RECIPES.campfire.wood && p.stone >= RECIPES.campfire.stone) {
    ctrl.craftFire = true;
    return ctrl;
  }
  // Then a fence — but raise it by the fire, where it guards the camp,
  // not out in the wild where it guards nothing.
  if (fire && !state.structures.some((s) => s.kind === 'fence') && p.wood >= RECIPES.fence.wood) {
    if (distanceBetween(p.x, p.y, fire.x, fire.y) > 70) {
      return walkToward(state, ctrl, fire.x, fire.y, 70);
    }
    ctrl.craftFence = true;
    return ctrl;
  }
  if (!p.hasSpear && p.wood >= RECIPES.spear.wood && p.stone >= RECIPES.spear.stone) {
    ctrl.craftSpear = true;
    return ctrl;
  }

  // At night, hold the fire and swing at anything that gets close.
  if (dark && fire) {
    const { creature, d } = findNearestCreature(state);
    if (creature && d < PLAYER.attackRange + creature.radius + 6) {
      ctrl.attack = true;
      ctrl.attackAngle = Math.atan2(creature.y - p.y, creature.x - p.x);
      return ctrl;
    }
    return walkToward(state, ctrl, fire.x, fire.y, 90);
  }

  // By day: walk to the nearest resource and work it.
  // Once the base is complete and the satchel holds spare wood, head home
  // and rest by the fire instead of wandering the island.
  if (fire && state.structures.some((s) => s.kind === 'fence') && p.hasSpear && p.wood >= 3) {
    return walkToward(state, ctrl, fire.x, fire.y, 90);
  }
  const { res, d } = findNearestResource(state);
  if (!res) return ctrl;
  if (d > PLAYER.gatherRange - 12) {
    return walkToward(state, ctrl, res.x, res.y, PLAYER.gatherRange - 12);
  }
  ctrl.gather = true;
  return ctrl;
}

function simulateSeconds(state, seconds, stopWhen, sound) {
  const steps = Math.floor(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    if (state.gameOver) break;
    const ctrl = pilotStep(state);
    stepWorld(state, STEP, ctrl, sound);
    if (stopWhen && stopWhen(state)) break;
  }
}

// Stage `name` on a fresh world and return the screen to draw over it.
export function stageShot(name, world, sound) {
  resetWorld(world);
  if (name === 'gather') {
    // Morning light, mid-chop: stop right after the first successful gather
    // so wood chips are still in the air.
    let gathered = 0;
    simulateSeconds(world, 40, (s) => {
      if (s.gathered > gathered) {
        gathered = s.gathered;
        return gathered >= 2;
      }
      return false;
    }, sound);
    return { screen: SCREEN_PLAY };
  }
  if (name === 'craft') {
    // Stop the moment the fence goes up, while its toast is still showing.
    simulateSeconds(world, 90, (s) => s.structures.some((st) => st.kind === 'fence'), sound);
    return { screen: SCREEN_PLAY };
  }
  if (name === 'night') {
    // Play through to the second night, when brutes join the wisps, and stop
    // once the brute is closing in and wisps ring the fire — the frame has
    // to show the threat, not just promise it from the shore.
    simulateSeconds(world, 300, (s) => {
      if (s.day < 2 || s.clock < 0.75) return false;
      const p = s.player;
      let wispsNear = 0;
      let bruteNear = false;
      for (const c of s.creatures) {
        const d = distanceBetween(p.x, p.y, c.x, c.y);
        if (c.kind === 'brute' && d < 360) bruteNear = true;
        if (c.kind === 'wisp' && d < 400) wispsNear += 1;
      }
      return bruteNear && wispsNear >= 2;
    }, sound);
    world.weather.raining = true;
    world.weather.rainLeft = 60;
    return { screen: SCREEN_PLAY };
  }
  // Cover: dusk on day one, fire lit, fence up, spare wood in the satchel,
  // the castaway resting by the fire as a wisp closes in.
  simulateSeconds(world, 120, (s) => {
    const fire = fireAt(s);
    if (!fire || !s.structures.some((st) => st.kind === 'fence')) return false;
    if (s.player.wood < 3) return false;
    return distanceBetween(s.player.x, s.player.y, fire.x, fire.y) < 130;
  }, sound);
  // Let the last wood chips and floating texts clear, then ease the clock
  // to a golden dusk so the sky reads as day turning to night.
  for (let i = 0; i < 120; i += 1) stepWorld(world, STEP, { mx: 0, my: 0 }, sound);
  world.clock = 0.66;
  // One wisp, close enough to see, stalking up to the right of the
  // castaway so it sits in open grass, clear of the HUD.
  const fire = fireAt(world);
  if (fire && world.creatures.length === 0) {
    const a = -0.5;
    world.creatures.push({
      kind: 'wisp',
      x: world.player.x + Math.cos(a) * 280,
      y: world.player.y + Math.sin(a) * 280,
      hp: CREATURE.wisp.hp, hpMax: CREATURE.wisp.hp,
      speed: CREATURE.wisp.speed, damage: CREATURE.wisp.damage,
      radius: CREATURE.wisp.radius,
      attackTimer: 0, wobble: 0, flash: 0,
    });
  }
  return { screen: SCREEN_PLAY };
}
