// EMBER ISLE — daily omens and the day's objective.
//
// Every dawn the island speaks: an omen names what the day will bring, and
// one objective is set beside it. Finish the objective before the next dawn
// and the island pays you back — a couple of berries, a little health, a
// little score. The omen itself bends the day a touch: a bountiful day
// gathers extra, an ember day burns its fires slower, a bloom day doubles
// the herbs, a calm day slows the dark down, steady hands gather faster.
//
// Nothing here draws on the world's seeded random source: the omen for a
// day is a pure function of the seed and the day number, so a staged scene
// from a seed still replays exactly the way it did before omens existed.

import { PLAYER } from './config.js';

const OMEN_DEFS = [
  {
    id: 'bounty',
    name: 'BOUNTIFUL HARVEST',
    sign: '🌾',
    line: 'The bushes hang heavy — every gather brings one extra.',
    extraYield: 1,
    extraHerb: 0,
    fireDrain: 1,
    creaturePace: 1,
    gatherPace: 1,
  },
  {
    id: 'ember',
    name: 'EMBER-KEEPER',
    sign: '🔥',
    line: 'The coals hold their heat — campfires burn slower today.',
    extraYield: 0,
    extraHerb: 0,
    fireDrain: 0.7,
    creaturePace: 1,
    gatherPace: 1,
  },
  {
    id: 'bloom',
    name: 'SUNPETAL BLOOM',
    sign: '🌼',
    line: 'Sunpetals open wide — each herb picked brings one extra.',
    extraYield: 0,
    extraHerb: 1,
    fireDrain: 1,
    creaturePace: 1,
    gatherPace: 1,
  },
  {
    id: 'calm',
    name: 'QUIET DARK',
    sign: '🌙',
    line: 'The night is sluggish — wisps and brutes move slower.',
    extraYield: 0,
    extraHerb: 0,
    fireDrain: 1,
    creaturePace: 0.88,
    gatherPace: 1,
  },
  {
    id: 'focus',
    name: 'STEADY HANDS',
    sign: '✋',
    line: 'Your hands are quick — every gather finishes sooner.',
    extraYield: 0,
    extraHerb: 0,
    fireDrain: 1,
    creaturePace: 1,
    gatherPace: 0.85,
  },
];

const OBJECTIVE_DEFS = [
  {
    id: 'gather',
    describe: (n) => `Gather ${n} resources`,
    have: (state, base) => state.gathered - base.gathered,
  },
  {
    id: 'wood',
    describe: (n) => `Hold ${n} wood at once`,
    have: (state) => state.player.wood,
  },
  {
    id: 'berries',
    describe: (n) => `Hold ${n} berries at once`,
    have: (state) => state.player.berries,
  },
  {
    id: 'banish',
    describe: (n) => `Banish ${n} creatures`,
    have: (state, base) => state.kills - base.kills,
  },
  {
    id: 'build',
    describe: (n) => `Raise ${n} structures`,
    have: (state, base) => state.built - base.built,
  },
  {
    id: 'trap',
    describe: (n) => `Catch ${n} with a trap`,
    have: (state, base) => state.trapped - base.trapped,
  },
];

const OBJECTIVE_TARGETS = {
  gather: [6, 8, 10],
  wood: [8, 10],
  berries: [5, 6],
  banish: [2, 3],
  build: [1, 2],
  trap: [1],
};

const OMEN_REWARD_BERRIES = 2;
const OMEN_REWARD_HEALTH = 15;
const OMEN_REWARD_SCORE = 25;

function dayHash(seed, day) {
  let h = ((seed >>> 0) + 0x9e3779b9 + Math.imul(day, 2654435761)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489917);
  h ^= h >>> 16;
  return h >>> 0;
}

export function pickOmenForDay(seed, day) {
  const omenRoll = dayHash(seed, day);
  const omen = OMEN_DEFS[omenRoll % OMEN_DEFS.length];
  const taskRoll = dayHash(seed, day + 7919);
  const task = OBJECTIVE_DEFS[taskRoll % OBJECTIVE_DEFS.length];
  const options = OBJECTIVE_TARGETS[task.id];
  const target = options[Math.floor(taskRoll / OBJECTIVE_DEFS.length) % options.length];
  return { omen, objective: task.id, target };
}

function snapshotCounters(state) {
  return {
    gathered: state.gathered,
    kills: state.kills,
    built: state.built,
    trapped: state.trapped,
  };
}

export function createOmens(seed) {
  const pick = pickOmenForDay(seed, 1);
  return {
    omen: pick.omen,
    objective: pick.objective,
    target: pick.target,
    baseline: { gathered: 0, kills: 0, built: 0, trapped: 0 },
    done: false,
    fulfilled: 0,
  };
}

export function rollDawnOmen(state) {
  const omens = state.omens;
  if (!omens) return '';
  const pick = pickOmenForDay(state.seed, state.day);
  omens.omen = pick.omen;
  omens.objective = pick.objective;
  omens.target = pick.target;
  omens.baseline = snapshotCounters(state);
  omens.done = false;
  const def = OBJECTIVE_DEFS.find((d) => d.id === pick.objective);
  const task = def ? def.describe(pick.target) : '';
  return `Omen — ${pick.omen.name}: ${task}`;
}

export function omenDef(state) {
  return state.omens ? state.omens.omen : OMEN_DEFS[0];
}

export function omenObjectiveText(state) {
  const omens = state.omens;
  if (!omens) return '';
  const def = OBJECTIVE_DEFS.find((d) => d.id === omens.objective);
  return def ? def.describe(omens.target) : '';
}

export function omenProgress(state) {
  const omens = state.omens;
  if (!omens) return { have: 0, need: 1 };
  const def = OBJECTIVE_DEFS.find((d) => d.id === omens.objective);
  const have = def ? def.have(state, omens.baseline) : 0;
  return { have: Math.max(0, have), need: omens.target };
}

export function omenYieldBonus(state) {
  return state.omens ? state.omens.omen.extraYield : 0;
}

export function omenHerbBonus(state) {
  return state.omens ? state.omens.omen.extraHerb : 0;
}

export function omenFireDrain(state) {
  return state.omens ? state.omens.omen.fireDrain : 1;
}

export function omenCreaturePace(state) {
  return state.omens ? state.omens.omen.creaturePace : 1;
}

export function omenGatherPace(state) {
  return state.omens ? state.omens.omen.gatherPace : 1;
}

export function checkOmenObjective(state) {
  const omens = state.omens;
  if (!omens || omens.done) return '';
  const prog = omenProgress(state);
  if (prog.have < prog.need) return '';
  omens.done = true;
  omens.fulfilled += 1;
  const p = state.player;
  p.berries += OMEN_REWARD_BERRIES;
  p.health = Math.min(PLAYER.maxHealth, p.health + OMEN_REWARD_HEALTH);
  state.score += OMEN_REWARD_SCORE;
  return `Omen fulfilled — ${omens.omen.name}! +${OMEN_REWARD_BERRIES} berries, +${OMEN_REWARD_SCORE} score`;
}
