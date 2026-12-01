// EMBER ISLE — the simulation. One world, one step: the clock, the weather,
// the player's gathering and crafting, the creatures of the night, hunger and
// health. Everything here is deterministic given the seed: weather rolls,
// spawn positions and trap checks come from the world's own random source,
// never Math.random, so a screenshot scene staged from a seed always plays
// out the same way.
//
// The loop the numbers serve: gather by day, spend before dusk. Wood and
// stone raise a campfire and a fence; a spear fights back; a torch (wood
// wrapped in berry resin) carries light — and a wisp-free ring — with you;
// a baited trap trades one berry at dusk for a chance at two by dawn; the
// sunpetal herb only opens in daylight and heals when eaten. Rain makes the
// whole loop harder: slower gathering, thirstier fires, slower wisps.

import { WORLD, DAY, PLAYER, GATHER, RECIPES, FIRE, TORCH, TRAP, CREATURE, WEATHER, SCORE, FEEL } from './config.js';
import { createRandom } from './random.js';
import { checkOmenObjective, createOmens, omenCreaturePace, omenFireDrain, omenGatherPace, omenHerbBonus, omenYieldBonus, rollDawnOmen } from './omens.js';
import { checkRankUp } from './ranks.js';

export const EVENT = {
  HURT: 1,
  OVER: 2,
  DAY: 4,
  NIGHT: 8,
  CRAFT: 16,
  GATHER: 32,
  KILL: 64,
  FIRE_OUT: 128,
  TORCH_OUT: 256,
  TRAP_CATCH: 512,
};

function distanceBetween(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

export function createWorld(rng, seed) {
  // The island edge wobbles: one fixed bump per slice of angle, so the shore
  // is the same every run from the same seed.
  const bumps = [];
  for (let i = 0; i < 48; i += 1) bumps.push(rng.range(-WORLD.edgeWobble, WORLD.edgeWobble));

  function onIsland(x, y) {
    const dx = (x - WORLD.islandX) / WORLD.islandRX;
    const dy = (y - WORLD.islandY) / WORLD.islandRY;
    const angle = Math.atan2(dy, dx);
    const slice = Math.floor(((angle + Math.PI) / (Math.PI * 2)) * 48) % 48;
    const r = 1 + bumps[slice] / 1000;
    return dx * dx + dy * dy < r * r * 0.94;
  }

  function scatter(count, minR, maxR, keepClear) {
    const placed = [];
    let guard = 0;
    while (placed.length < count && guard < count * 40) {
      guard += 1;
      const angle = rng.range(0, Math.PI * 2);
      const radius = Math.sqrt(rng.next()) * maxR;
      const x = WORLD.islandX + Math.cos(angle) * radius * WORLD.islandRX * 0.9;
      const y = WORLD.islandY + Math.sin(angle) * radius * WORLD.islandRY * 0.9;
      if (!onIsland(x, y)) continue;
      if (distanceBetween(x, y, WORLD.islandX, WORLD.islandY) < keepClear) continue;
      let clear = true;
      for (const p of placed) {
        if (distanceBetween(x, y, p.x, p.y) < minR) {
          clear = false;
          break;
        }
      }
      if (clear) placed.push({ x, y });
    }
    return placed;
  }

  const trees = scatter(26, 90, 1, 170).map((p) => ({
    kind: 'tree', x: p.x, y: p.y, hits: GATHER.treeHits, maxHits: GATHER.treeHits, pine: rng.chance(0.5),
  }));
  const rocks = scatter(14, 100, 1, 150).map((p) => ({
    kind: 'rock', x: p.x, y: p.y, hits: GATHER.rockHits, maxHits: GATHER.rockHits,
  }));
  const bushes = scatter(12, 110, 1, 180).map((p) => ({
    kind: 'bush', x: p.x, y: p.y, hits: GATHER.bushHits, maxHits: GATHER.bushHits, regrow: 0,
  }));
  const tufts = scatter(70, 26, 1, 60).map((p) => ({ x: p.x, y: p.y, kind: rng.chance(0.25) ? 'flower' : 'tuft' }));
  // Sunpetal herbs are scattered last, so the trees, rocks, bushes and tufts
  // keep exactly the places — and the staged screenshot scenes — they had.
  const herbs = scatter(8, 120, 1, 200).map((p) => ({
    kind: 'herb', x: p.x, y: p.y, hits: GATHER.herbHits, maxHits: GATHER.herbHits,
  }));
  const stumps = [];

  return {
    rng,
    seed,
    bumps,
    onIsland,
    time: 0,
    day: 1,
    clock: 0.08,
    weather: { raining: false, rainLeft: 0, rolledDay: 0 },
    player: {
      x: WORLD.islandX, y: WORLD.islandY, facing: -Math.PI / 2,
      health: PLAYER.maxHealth, hunger: PLAYER.maxHunger,
      wood: 0, stone: 0, berries: 0, herbs: 0, hasSpear: false,
      torchTime: 0,
      swingTimer: 0, swingAngle: 0, gatherTimer: 0, hurtFlash: 0, moving: false,
    },
    resources: [...trees, ...rocks, ...bushes],
    herbs,
    decor: tufts,
    stumps,
    structures: [],
    creatures: [],
    particles: [],
    floaters: [],
    toasts: [],
    kills: 0,
    built: 0,
    gathered: 0,
    trapped: 0,
    score: 0,
    rankSeen: 0,
    shake: 0,
    nightWaveSpawned: false,
    omens: createOmens(seed),
    gameOver: false,
    overReason: '',
  };
}

export function lightLevel(state) {
  // 0 is full daylight, 1 is the dead of night. Dusk and dawn blend.
  const c = state.clock;
  if (c < DAY.duskStart) return 0;
  if (c < DAY.nightStart) return (c - DAY.duskStart) / (DAY.nightStart - DAY.duskStart);
  if (c < DAY.dawnStart) return 1;
  return 1 - (c - DAY.dawnStart) / (1 - DAY.dawnStart);
}

export function isDaylight(state) {
  // The sun is still properly up: herbs are open and the island is safe-ish.
  return lightLevel(state) < 0.5;
}

export function fogLevel(state) {
  // Fog hangs on while the light is still changing at dawn, then lifts.
  const c = state.clock;
  if (c >= DAY.fogStart) return Math.min(1, (c - DAY.fogStart) / (1 - DAY.fogStart));
  if (c <= DAY.fogEnd) return Math.max(0, 1 - c / DAY.fogEnd);
  return 0;
}

export function fireAt(state) {
  return state.structures.find((s) => s.kind === 'fire' && s.fuel > 0) || null;
}

export function nearestThreat(state, maxDist) {
  // The closest creature, if one is near enough to matter — the camera leans
  // toward it so the danger is on screen before it is on the player.
  let best = null;
  let bestD = maxDist;
  for (const c of state.creatures) {
    const d = distanceBetween(state.player.x, state.player.y, c.x, c.y);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

function spawnParticleBurst(state, x, y, color, count, speed, up) {
  for (let i = 0; i < count; i += 1) {
    const a = state.rng.range(0, Math.PI * 2);
    const v = state.rng.range(speed * 0.3, speed);
    state.particles.push({
      x, y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - (up || 0),
      life: state.rng.range(0.3, 0.7),
      maxLife: 0.7,
      color,
      size: state.rng.range(2, 5),
    });
  }
}

function spawnFloater(state, x, y, text, color) {
  state.floaters.push({ x, y, text, life: 1.1, color });
}

function showToast(state, text) {
  state.toasts.push({ text, life: 3.6 });
  if (state.toasts.length > 3) state.toasts.shift();
}

function findNearestResource(state, maxDist) {
  let best = null;
  let bestD = maxDist;
  for (const r of state.resources) {
    if (r.hits <= 0) continue;
    const d = distanceBetween(state.player.x, state.player.y, r.x, r.y);
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

function findNearestHerb(state, maxDist) {
  let best = null;
  let bestD = maxDist;
  for (const h of state.herbs) {
    if (h.hits <= 0) continue;
    const d = distanceBetween(state.player.x, state.player.y, h.x, h.y);
    if (d < bestD) {
      bestD = d;
      best = h;
    }
  }
  return best;
}

function gatherHerb(state, herb, sound) {
  const p = state.player;
  const bonus = omenHerbBonus(state);
  herb.hits -= 1;
  p.herbs += 1 + bonus;
  state.gathered += 1;
  state.score += SCORE.perHerb;
  spawnParticleBurst(state, herb.x, herb.y - 12, '#ffd75e', 6, 80, 40);
  spawnFloater(state, herb.x, herb.y - 36, `+${1 + bonus} SUNPETAL`, '#ffe9a8');
  if (sound) sound.herbPick();
}

function attemptGather(state, sound) {
  const p = state.player;
  if (p.gatherTimer > 0) return 0;
  // Feeding the fire comes first when standing beside it with wood to spare.
  const fire = fireAt(state);
  if (fire && distanceBetween(p.x, p.y, fire.x, fire.y) < 70 && p.wood > 0) {
    p.wood -= 1;
    fire.fuel = Math.min(FIRE.fuelSeconds, fire.fuel + FIRE.feedSeconds);
    p.gatherTimer = PLAYER.gatherCooldown;
    spawnFloater(state, fire.x, fire.y - 30, '+FUEL', '#ffd75e');
    if (sound) sound.pick();
    return EVENT.GATHER;
  }
  // Rain slows every swing: gathering in a downpour takes longer.
  const slowdown = state.weather.raining ? WEATHER.rainGatherSlow : 1;
  // Gather whichever is nearer: a tree, rock or bush — or a sunpetal herb,
  // which only opens while the sun is up.
  const res = findNearestResource(state, PLAYER.gatherRange);
  const herb = isDaylight(state) ? findNearestHerb(state, PLAYER.gatherRange) : null;
  const dRes = res ? distanceBetween(p.x, p.y, res.x, res.y) : Infinity;
  const dHerb = herb ? distanceBetween(p.x, p.y, herb.x, herb.y) : Infinity;
  if (!res && !herb) return 0;
  p.gatherTimer = PLAYER.gatherCooldown * slowdown * omenGatherPace(state);
  const yieldBonus = omenYieldBonus(state);
  if (herb && dHerb <= dRes) {
    p.facing = Math.atan2(herb.y - p.y, herb.x - p.x);
    gatherHerb(state, herb, sound);
    return EVENT.GATHER;
  }
  p.facing = Math.atan2(res.y - p.y, res.x - p.x);
  res.hits -= 1;
  if (res.kind === 'tree') {
    p.wood += 1 + yieldBonus;
    state.gathered += 1;
    spawnParticleBurst(state, res.x, res.y - 20, '#8a6a3b', 6, 90, 40);
    spawnFloater(state, res.x, res.y - 44, `+${1 + yieldBonus} WOOD`, '#e8c07a');
    if (sound) sound.chop();
    if (res.hits <= 0) {
      state.stumps.push({ x: res.x, y: res.y });
      spawnParticleBurst(state, res.x, res.y - 10, '#7a5230', 12, 120, 60);
    }
  } else if (res.kind === 'rock') {
    p.stone += 1 + yieldBonus;
    state.gathered += 1;
    spawnParticleBurst(state, res.x, res.y - 12, '#b9b9c0', 6, 100, 50);
    spawnFloater(state, res.x, res.y - 36, `+${1 + yieldBonus} STONE`, '#d5d5dd');
    if (sound) sound.mine();
  } else {
    p.berries += 1 + yieldBonus;
    state.gathered += 1;
    spawnParticleBurst(state, res.x, res.y - 14, '#d93a4e', 5, 70, 30);
    spawnFloater(state, res.x, res.y - 36, `+${1 + yieldBonus} BERRY`, '#ff8ba0');
    if (sound) sound.pick();
    if (res.hits <= 0) res.regrow = GATHER.bushRegrow;
  }
  return EVENT.GATHER;
}

function recipeCostText(recipe) {
  const parts = [];
  if (recipe.wood) parts.push(`${recipe.wood} wood`);
  if (recipe.stone) parts.push(`${recipe.stone} stone`);
  if (recipe.berries) parts.push(`${recipe.berries} berry`);
  return parts.join(', ');
}

function canAfford(player, recipe) {
  return (player.wood >= (recipe.wood || 0))
    && (player.stone >= (recipe.stone || 0))
    && (player.berries >= (recipe.berries || 0));
}

function payRecipe(player, recipe) {
  player.wood -= recipe.wood || 0;
  player.stone -= recipe.stone || 0;
  player.berries -= recipe.berries || 0;
}

function refundRecipe(player, recipe) {
  player.wood += recipe.wood || 0;
  player.stone += recipe.stone || 0;
  player.berries += recipe.berries || 0;
}

function attemptCraft(state, kind, sound) {
  const p = state.player;
  const recipe = RECIPES[kind];
  if (!recipe) return 0;
  if (kind === 'spear' && p.hasSpear) {
    showToast(state, 'You already carry a spear');
    return 0;
  }
  if (kind === 'torch' && p.torchTime > 0) {
    showToast(state, 'Your torch is already lit');
    return 0;
  }
  if (!canAfford(p, recipe)) {
    showToast(state, `Need ${recipeCostText(recipe)} for ${recipe.label}`);
    if (sound) sound.craftFail();
    return 0;
  }
  payRecipe(p, recipe);
  if (kind === 'spear') {
    p.hasSpear = true;
    spawnFloater(state, p.x, p.y - 34, 'SPEAR READY', '#ffd75e');
  } else if (kind === 'torch') {
    p.torchTime = TORCH.burnSeconds;
    spawnParticleBurst(state, p.x, p.y - 20, '#ffb347', 12, 90, 60);
    spawnFloater(state, p.x, p.y - 34, 'TORCH LIT', '#ffb347');
    state.built += 1;
    state.score += SCORE.perBuild;
    if (sound) sound.torchLit();
    return EVENT.CRAFT;
  } else {
    const a = p.facing;
    const x = p.x + Math.cos(a) * 52;
    const y = p.y + Math.sin(a) * 52;
    if (!state.onIsland(x, y)) {
      refundRecipe(p, recipe);
      showToast(state, 'No room to build here');
      return 0;
    }
    if (kind === 'campfire') {
      state.structures.push({ kind: 'fire', x, y, fuel: FIRE.fuelSeconds });
      spawnParticleBurst(state, x, y - 8, '#ff9a2e', 16, 90, 70);
    } else if (kind === 'trap') {
      state.structures.push({ kind: 'trap', x, y, armed: true });
      spawnParticleBurst(state, x, y - 8, '#c9a06a', 8, 60, 30);
    } else {
      state.structures.push({ kind: 'fence', x, y, hp: FIRE.fenceHealth });
      spawnParticleBurst(state, x, y - 8, '#c9a06a', 10, 70, 40);
    }
    spawnFloater(state, x, y - 34, `${recipe.label} BUILT`, '#ffd75e');
  }
  state.built += 1;
  state.score += SCORE.perBuild;
  if (sound) {
    // A snare set with a click, everything else with the build chime.
    if (kind === 'trap') sound.trapSnap();
    else sound.craft();
  }
  return EVENT.CRAFT;
}

function attemptEat(state, sound) {
  const p = state.player;
  // Berries feed hunger; sunpetal heals wounds. One key, whichever need is
  // open first: eat a berry while hungry, a herb while hurt.
  if (p.hunger < PLAYER.maxHunger && p.berries > 0) {
    p.berries -= 1;
    p.hunger = Math.min(PLAYER.maxHunger, p.hunger + GATHER.berryFood);
    spawnFloater(state, p.x, p.y - 34, `+${GATHER.berryFood} FOOD`, '#ff8ba0');
    if (sound) sound.eat();
    return EVENT.GATHER;
  }
  if (p.health < PLAYER.maxHealth && p.herbs > 0) {
    p.herbs -= 1;
    p.health = Math.min(PLAYER.maxHealth, p.health + GATHER.herbHeal);
    spawnParticleBurst(state, p.x, p.y - 16, '#ffd75e', 8, 70, 50);
    spawnFloater(state, p.x, p.y - 34, `+${GATHER.herbHeal} HEALTH`, '#ffe9a8');
    if (sound) sound.heal();
    return EVENT.GATHER;
  }
  if (p.berries <= 0 && p.herbs <= 0) {
    showToast(state, 'No berries — pick a bush first');
  } else {
    showToast(state, 'Already full');
  }
  return 0;
}

function attemptAttack(state, angle, sound) {
  const p = state.player;
  if (p.swingTimer > 0) return 0;
  p.swingTimer = PLAYER.attackCooldown;
  p.swingAngle = angle;
  p.facing = angle;
  if (sound) sound.swing();
  const range = PLAYER.attackRange + (p.hasSpear ? 22 : 0);
  const damage = p.hasSpear ? PLAYER.damageSpear : PLAYER.damageBare;
  let hitAny = false;
  for (const c of state.creatures) {
    const d = distanceBetween(p.x, p.y, c.x, c.y);
    if (d > range + c.radius) continue;
    let da = Math.atan2(c.y - p.y, c.x - p.x) - angle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    if (Math.abs(da) > PLAYER.attackArc / 2) continue;
    c.hp -= damage;
    c.flash = 0.18;
    const ka = Math.atan2(c.y - p.y, c.x - p.x);
    c.x += Math.cos(ka) * 26;
    c.y += Math.sin(ka) * 26;
    spawnParticleBurst(state, c.x, c.y, '#b8ff5e', 8, 110, 20);
    hitAny = true;
  }
  if (hitAny && sound) sound.hitFlesh();
  return 0;
}

function spawnNightWave(state, sound) {
  const day = state.day;
  const count = CREATURE.wispsPerNight(day);
  const brutes = CREATURE.brutesPerNight(day);
  for (let i = 0; i < count + brutes; i += 1) {
    const isBrute = i >= count;
    const kind = isBrute ? 'brute' : 'wisp';
    const spec = CREATURE[kind];
    // Spawn at the shore, on the far side from the player when possible.
    const a = state.rng.range(0, Math.PI * 2);
    const x = WORLD.islandX + Math.cos(a) * WORLD.islandRX * 0.82;
    const y = WORLD.islandY + Math.sin(a) * WORLD.islandRY * 0.82;
    state.creatures.push({
      kind, x, y,
      hp: spec.hp, hpMax: spec.hp,
      // Bell-curve speed: most of the wave shambles at the base pace, a few
      // straggle or hurry.
      speed: spec.speed * (1 + state.rng.gaussian() * 0.05),
      damage: spec.damage, radius: spec.radius,
      attackTimer: 0, wobble: state.rng.range(0, Math.PI * 2), flash: 0,
    });
  }
  showToast(state, `Night ${day}: something stirs in the dark…`);
  if (sound) sound.growl();
}

// At dawn, every armed trap is checked: a caught critter is worth berries,
// and a spent trap is gone. The roll is seeded, so a staged dawn replays.
function checkTrapsAtDawn(state, sound) {
  let events = 0;
  for (let i = state.structures.length - 1; i >= 0; i -= 1) {
    const s = state.structures[i];
    if (s.kind !== 'trap' || !s.armed) continue;
    if (!state.rng.chance(TRAP.catchChance)) continue;
    if (TRAP.singleUse) state.structures.splice(i, 1);
    else s.armed = false;
    state.player.berries += TRAP.catchBerries;
    state.trapped += 1;
    state.score += SCORE.perTrapCatch;
    spawnParticleBurst(state, s.x, s.y - 10, '#ffd75e', 10, 90, 50);
    spawnFloater(state, s.x, s.y - 30, `TRAP CAUGHT +${TRAP.catchBerries} BERRY`, '#ffe9a8');
    showToast(state, 'A trap caught something!');
    if (sound) sound.trapCatch();
    events |= EVENT.TRAP_CATCH;
  }
  return events;
}

function stepCreatures(state, dt, sound) {
  const p = state.player;
  const fire = fireAt(state);
  for (const c of state.creatures) {
    if (c.flash > 0) c.flash -= dt;
    if (c.attackTimer > 0) c.attackTimer -= dt;
    c.wobble += dt * 2.2;
    const dPlayer = distanceBetween(c.x, c.y, p.x, p.y);
    // Wisps keep out of a burning fire's ring; brutes push through, slower.
    let targetX = p.x;
    let targetY = p.y;
    let speed = c.speed * omenCreaturePace(state);
    if (fire && c.kind === 'wisp') {
      const dFire = distanceBetween(c.x, c.y, fire.x, fire.y);
      if (dFire < FIRE.wispKeepOut) {
        const a = Math.atan2(c.y - fire.y, c.x - fire.x) + 0.6;
        targetX = fire.x + Math.cos(a) * (FIRE.wispKeepOut + 12);
        targetY = fire.y + Math.sin(a) * (FIRE.wispKeepOut + 12);
      }
    }
    // A lit torch carries its own keep-out ring: wisps shy away from the
    // flame-bearer too, so a torch is a way to walk the night, not just hide.
    if (c.kind === 'wisp' && p.torchTime > 0 && dPlayer < TORCH.wispKeepOut) {
      const a = Math.atan2(c.y - p.y, c.x - p.x);
      targetX = p.x + Math.cos(a) * (TORCH.wispKeepOut + 16);
      targetY = p.y + Math.sin(a) * (TORCH.wispKeepOut + 16);
    }
    // Rain drags the wisps down; a hurt brute stops shambling and charges.
    if (state.weather.raining && c.kind === 'wisp') speed *= CREATURE.rainSpeedFactor;
    const maxHp = c.hpMax || c.hp;
    if (c.kind === 'brute' && c.hp < maxHp * CREATURE.bruteEnrageHp) speed *= CREATURE.bruteEnrageSpeed;
    if (fire && c.kind === 'brute' && distanceBetween(c.x, c.y, fire.x, fire.y) < FIRE.lightRadius + 40) speed *= 0.6;
    const dx = targetX - c.x;
    const dy = targetY - c.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const wob = Math.sin(c.wobble) * 14;
    const nx = dx / d;
    const ny = dy / d;
    let mx = nx * speed * dt + -ny * wob * dt;
    let my = ny * speed * dt + nx * wob * dt;
    // Fences block creatures: they stop and chew on the fence instead.
    let blocked = false;
    for (const s of state.structures) {
      if (s.kind !== 'fence') continue;
      const fd = distanceBetween(c.x + mx, c.y + my, s.x, s.y);
      if (fd < 30) {
        blocked = true;
        if (c.attackTimer <= 0) {
          c.attackTimer = CREATURE.attackCooldown;
          s.hp -= c.damage;
          spawnParticleBurst(state, s.x, s.y - 10, '#c9a06a', 5, 70, 30);
          if (s.hp <= 0) {
            state.structures.splice(state.structures.indexOf(s), 1);
            showToast(state, 'A fence was torn down!');
          }
        }
        break;
      }
    }
    if (!blocked) {
      c.x += mx;
      c.y += my;
    }
    if (!state.onIsland(c.x, c.y)) {
      c.x -= mx;
      c.y -= my;
    }
    // Bite the player on contact.
    if (dPlayer < c.radius + PLAYER.radius + 4 && c.attackTimer <= 0) {
      c.attackTimer = CREATURE.attackCooldown;
      p.health -= c.damage;
      p.hurtFlash = 0.35;
      state.shake = Math.max(state.shake, FEEL.shakeOnHurt);
      spawnParticleBurst(state, p.x, p.y, '#e5484d', 8, 120, 40);
      if (sound) sound.hurt();
    }
  }
  // The dead fall away in a puff of green sparks.
  for (let i = state.creatures.length - 1; i >= 0; i -= 1) {
    const c = state.creatures[i];
    if (c.hp > 0) continue;
    spawnParticleBurst(state, c.x, c.y, '#b8ff5e', 18, 140, 50);
    spawnFloater(state, c.x, c.y - 20, c.kind === 'brute' ? '+30' : '+10', '#b8ff5e');
    state.shake = Math.max(state.shake, FEEL.shakeOnKill);
    state.kills += 1;
    state.score += c.kind === 'brute' ? SCORE.perBrute : SCORE.perWisp;
    state.creatures.splice(i, 1);
    if (sound) sound.wispDie();
  }
}

// A fresh world from the same seed, written back into the same object so
// anything holding the state (the renderer, the loop) keeps its reference.
export function resetWorld(state) {
  const fresh = createWorld(createRandom(state.seed), state.seed);
  for (const key of Object.keys(fresh)) state[key] = fresh[key];
  for (const key of Object.keys(state)) {
    if (!(key in fresh)) delete state[key];
  }
}

// ctrl: { mx, my, gather, attack, attackAngle, craftFire, craftFence,
//         craftSpear, craftTorch, craftTrap, eat } — every field optional.
// sound may be null.
export function stepWorld(state, dt, ctrl, sound) {
  if (state.gameOver) return 0;
  let events = 0;
  state.time += dt;
  const p = state.player;

  // --- the clock and the weather -------------------------------------------
  const prevClock = state.clock;
  state.clock += dt / DAY.length;
  if (state.clock >= 1) {
    state.clock -= 1;
    state.day += 1;
    state.score += SCORE.perDay;
    state.nightWaveSpawned = false;
    events |= EVENT.DAY;
    events |= checkTrapsAtDawn(state, sound);
    showToast(state, `Day ${state.day} — the island wakes`);
    const omenLine = rollDawnOmen(state);
    if (omenLine) showToast(state, omenLine);
    if (sound) sound.daybreak();
    // Roll today's rain once, at dawn.
    if (state.rng.chance(WEATHER.rainChance)) {
      state.weather.raining = true;
      state.weather.rainLeft = state.rng.range(WEATHER.rainMin, WEATHER.rainMax);
      state.weather.rolledDay = state.day;
      if (sound) sound.startRain();
    }
  }
  if (state.weather.raining) {
    state.weather.rainLeft -= dt;
    if (state.weather.rainLeft <= 0) {
      state.weather.raining = false;
      if (sound) sound.stopRain();
    }
  }
  if (prevClock < DAY.nightStart && state.clock >= DAY.nightStart) {
    events |= EVENT.NIGHT;
    if (sound) sound.nightfall();
    if (state.weather.raining && sound) sound.thunder();
  }
  if (state.clock >= DAY.nightStart && state.clock < DAY.dawnStart && !state.nightWaveSpawned) {
    state.nightWaveSpawned = true;
    spawnNightWave(state, sound);
  }

  // --- the player ------------------------------------------------------------
  const rainSlow = state.weather.raining ? 0.94 : 1;
  const torchSlow = p.torchTime > 0 ? TORCH.speedFactor : 1;
  const speed = PLAYER.speed * rainSlow * torchSlow;
  const mx = ctrl.mx || 0;
  const my = ctrl.my || 0;
  p.moving = mx !== 0 || my !== 0;
  if (p.moving) {
    p.facing = Math.atan2(my, mx);
    const nx = p.x + mx * speed * dt;
    const ny = p.y + my * speed * dt;
    if (state.onIsland(nx, p.y)) p.x = nx;
    if (state.onIsland(p.x, ny)) p.y = ny;
    // Solid trunks and boulders push the player out.
    for (const r of state.resources) {
      if (r.hits <= 0) continue;
      const rr = r.kind === 'rock' ? 22 : 18;
      const d = distanceBetween(p.x, p.y, r.x, r.y);
      if (d < rr + PLAYER.radius && d > 0.01) {
        p.x = r.x + ((p.x - r.x) / d) * (rr + PLAYER.radius);
        p.y = r.y + ((p.y - r.y) / d) * (rr + PLAYER.radius);
      }
    }
  }
  if (p.gatherTimer > 0) p.gatherTimer -= dt;
  if (p.swingTimer > 0) p.swingTimer -= dt;
  if (p.hurtFlash > 0) p.hurtFlash -= dt;
  // A lit torch burns down; when it dies the dark comes back.
  if (p.torchTime > 0) {
    p.torchTime -= dt;
    if (p.torchTime <= 0) {
      p.torchTime = 0;
      showToast(state, 'Your torch sputters out…');
      events |= EVENT.TORCH_OUT;
      if (sound) sound.torchOut();
    }
  }
  if (ctrl.gather) events |= attemptGather(state, sound);
  if (ctrl.craftFire) events |= attemptCraft(state, 'campfire', sound);
  if (ctrl.craftFence) events |= attemptCraft(state, 'fence', sound);
  if (ctrl.craftSpear) events |= attemptCraft(state, 'spear', sound);
  if (ctrl.craftTorch) events |= attemptCraft(state, 'torch', sound);
  if (ctrl.craftTrap) events |= attemptCraft(state, 'trap', sound);
  if (ctrl.eat) events |= attemptEat(state, sound);
  if (ctrl.attack) attemptAttack(state, ctrl.attackAngle !== undefined ? ctrl.attackAngle : p.facing, sound);

  // --- hunger and health ------------------------------------------------------
  p.hunger = Math.max(0, p.hunger - PLAYER.hungerDrain * dt);
  if (p.hunger <= 0) p.health -= PLAYER.starveDamage * dt;
  else {
    const nearFire = fireAt(state) && distanceBetween(p.x, p.y, fireAt(state).x, fireAt(state).y) < FIRE.lightRadius;
    p.health = Math.min(PLAYER.maxHealth, p.health + (nearFire ? PLAYER.regenFire : PLAYER.regenFed) * dt);
  }

  // --- fire, bushes, creatures ------------------------------------------------
  for (let i = state.structures.length - 1; i >= 0; i -= 1) {
    const s = state.structures[i];
    if (s.kind === 'fire') {
      // Rain makes a fire burn through its fuel faster.
      s.fuel -= dt * (state.weather.raining ? FIRE.rainFuelDrain : 1) * omenFireDrain(state);
      if (s.fuel <= 0) {
        state.structures.splice(i, 1);
        showToast(state, 'The campfire burned out…');
        events |= EVENT.FIRE_OUT;
        if (sound) sound.fireOut();
      }
    }
  }
  for (const r of state.resources) {
    if (r.kind === 'bush' && r.hits <= 0) {
      r.regrow -= dt;
      if (r.regrow <= 0) r.hits = r.maxHits;
    }
  }
  stepCreatures(state, dt, sound);

  // --- particles, floaters, toasts, shake --------------------------------------
  for (let i = state.particles.length - 1; i >= 0; i -= 1) {
    const pt = state.particles[i];
    pt.life -= dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += 160 * dt;
    if (pt.life <= 0) state.particles.splice(i, 1);
  }
  for (let i = state.floaters.length - 1; i >= 0; i -= 1) {
    const f = state.floaters[i];
    f.life -= dt;
    f.y -= 26 * dt;
    if (f.life <= 0) state.floaters.splice(i, 1);
  }
  for (let i = state.toasts.length - 1; i >= 0; i -= 1) {
    state.toasts[i].life -= dt;
    if (state.toasts[i].life <= 0) state.toasts.splice(i, 1);
  }
  if (state.shake > 0) state.shake = Math.max(0, state.shake - FEEL.shakeDecay * dt);

  const omenNews = checkOmenObjective(state);
  if (omenNews) {
    showToast(state, omenNews);
    spawnFloater(state, p.x, p.y - 40, 'OMEN FULFILLED  +25', '#ffd75e');
    if (sound) sound.craft();
  }
  checkRankUp(state, sound);

  if (p.health <= 0) {
    p.health = 0;
    state.gameOver = true;
    state.overReason = state.day === 1 && state.time < 60
      ? 'The island was hungrier than you.'
      : `You survived ${state.day - 1} day${state.day - 1 === 1 ? '' : 's'} on Ember Isle.`;
    events |= EVENT.OVER;
  }
  return events;
}
