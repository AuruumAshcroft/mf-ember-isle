// EMBER ISLE — boot and the one loop. Input is read once per frame, the
// world advances in fixed 1/60 s steps (several in a slow frame, none in a
// fast one), and the renderer paints what is there. The game moves between
// four screens: title, play, paused and game over.
//
// ?seed=N fixes the island. ?shot=cover|night|craft|gather (with &seed=N)
// stages that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot — plus window.__shotState, a small
// summary of the staged frame, so the screenshot run can check the scene
// really shows what it should.

import { STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, stepWorld, EVENT } from './world.js';
import { ACTION, createInput } from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { createSound } from './audio.js';
import { rankFor } from './ranks.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.25;
const BEST_KEY_NAME = 'ember-isle-best-days';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed), seed);
const renderer = createRenderer(canvas);
const sound = createSound();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY_NAME) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY_NAME, String(value));
  } catch {
    // Storage can be off (private windows): the best then lasts this visit only.
  }
}

function shotSummary(name) {
  const p = world.player;
  return {
    shot: name,
    seed,
    day: world.day,
    clock: Number(world.clock.toFixed(3)),
    raining: world.weather.raining,
    health: Math.round(p.health),
    hunger: Math.round(p.hunger),
    wood: p.wood,
    stone: p.stone,
    berries: p.berries,
    herbs: p.herbs,
    hasSpear: p.hasSpear,
    torchTime: Math.round(p.torchTime),
    fires: world.structures.filter((s) => s.kind === 'fire').length,
    fences: world.structures.filter((s) => s.kind === 'fence').length,
    traps: world.structures.filter((s) => s.kind === 'trap').length,
    creatures: world.creatures.length,
    creatureKinds: world.creatures.map((c) => c.kind),
    kills: world.kills,
    gathered: world.gathered,
    trapped: world.trapped,
    omen: world.omens.omen.name,
    omenDone: world.omens.done,
    rank: rankFor(world.score, world.day).current.title,
    gameOver: world.gameOver,
  };
}

function runShot(name) {
  const scene = stageShot(name, world, sound);
  let painted = 0;
  function paint() {
    renderer.draw(world, scene.screen, {}, readBest());
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else {
      window.__shotState = shotSummary(name);
      console.log(`[shot] ${name} ready ` + JSON.stringify(window.__shotState));
      window.__shotReady = true;
    }
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  // One-shot actions read once per frame, consumed by the first step.
  let frameActions = 0;

  function announce(message) {
    status.textContent = message;
  }

  // One line of spoken feedback per world event, most urgent first, so the
  // status line never chatters over itself.
  function announceEvent(events) {
    if (events & EVENT.OVER) return 'over';
    if (events & EVENT.HURT) announce(`Hit. Health ${Math.ceil(world.player.health)}.`);
    else if (events & EVENT.DAY) announce(`Day ${world.day}.`);
    else if (events & EVENT.NIGHT) announce('Night falls. Stay near the fire.');
    else if (events & EVENT.TORCH_OUT) announce('Your torch went out.');
    else if (events & EVENT.TRAP_CATCH) announce('A trap caught something!');
    else if (events & EVENT.FIRE_OUT) announce('The campfire burned out.');
    return 'playing';
  }

  function startGame() {
    const newSeed = Math.floor(Math.random() * 4294967296);
    const fresh = createWorld(createRandom(newSeed), newSeed);
    for (const key of Object.keys(fresh)) world[key] = fresh[key];
    frameActions = 0;
    accumulator = 0;
    screen = SCREEN_PLAY;
    sound.unlock();
    announce('Playing. Gather wood and stone before dark.');
  }

  function endGame() {
    screen = SCREEN_OVER;
    const days = world.day - 1;
    if (days > best) {
      best = days;
      saveBest(best);
    }
    announce(`Game over. Survived ${days} day${days === 1 ? '' : 's'}. Score ${world.score}.`);
  }

  function handleActions() {
    frameActions = input.takeActions();
    if (frameActions & ACTION.MUTE) {
      const muted = sound.toggleMute();
      announce(muted ? 'Muted.' : 'Sound on.');
    }
    if (screen === SCREEN_TITLE || screen === SCREEN_OVER) {
      if (frameActions & ACTION.CONFIRM) startGame();
      return;
    }
    if (screen === SCREEN_PAUSED) {
      if (frameActions & (ACTION.PAUSE | ACTION.CONFIRM)) {
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
      return;
    }
    if (frameActions & ACTION.PAUSE) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  }

  function step() {
    const actions = frameActions;
    frameActions = 0;
    const dir = input.direction();
    // A click attacks toward the click; the player sits near the middle of
    // the screen, so the angle from the screen centre is the aim.
    let attackAngle = world.player.facing;
    if (actions & ACTION.ATTACK) {
      const view = renderer.view;
      attackAngle = input.aimAngle(view.w, view.h);
    }
    const ctrl = {
      mx: dir.x,
      my: dir.y,
      gather: input.gatherHeld(),
      attack: Boolean(actions & ACTION.ATTACK),
      attackAngle,
      craftFire: Boolean(actions & ACTION.CRAFT_FIRE),
      craftFence: Boolean(actions & ACTION.CRAFT_FENCE),
      craftSpear: Boolean(actions & ACTION.CRAFT_SPEAR),
      craftTorch: Boolean(actions & ACTION.CRAFT_TORCH),
      craftTrap: Boolean(actions & ACTION.CRAFT_TRAP),
      eat: Boolean(actions & ACTION.EAT),
    };
    const events = stepWorld(world, STEP, ctrl, sound);
    if (events & EVENT.OVER) endGame();
    else announceEvent(events);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_PLAY) {
      while (accumulator >= STEP && screen === SCREEN_PLAY) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(world, screen, {}, best);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });
  window.addEventListener('pointerdown', () => sound.unlock(), { once: true });

  announce('Ember Isle. Press Space or click to start.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
