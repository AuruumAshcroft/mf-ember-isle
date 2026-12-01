// EMBER ISLE — tuning constants, palette and crafting recipes.
// One place for every number the world, the creatures and the HUD agree on,
// so a balance change never has to hunt through the simulation or the renderer.
//
// The survival loop, in one paragraph: by day you gather wood, stone and
// berries, and the daylight-only sunpetal herb that heals. Before dusk you
// spend them on a campfire (holds the wisps back), a fence (slows them down),
// a spear (fights back), a torch (a light you carry into the dark) and a
// trap (baited at dusk, it may catch breakfast by dawn). At night the wisps
// and brutes come; rain makes everything harder — gathering slower, fires
// thirstier — and the fog rolls in at dawn.

// The fixed simulation step: the world advances in 1/60 s slices.
export const STEP = 1 / 60;

export const WORLD = {
  width: 2600,
  height: 1800,
  // The island is an ellipse with a wobbly edge; outside it is open water.
  islandX: 1300,
  islandY: 900,
  islandRX: 1180,
  islandRY: 780,
  edgeWobble: 46,
};

export const DAY = {
  // One full cycle in seconds. 0.00 dawn, 0.60 dusk begins, 0.70 night,
  // 0.95 dawn begins again.
  length: 100,
  duskStart: 0.6,
  nightStart: 0.7,
  dawnStart: 0.95,
  // Fog hangs over the shore while the light is still changing.
  fogStart: 0.97,
  fogEnd: 0.05,
};

export const PLAYER = {
  radius: 14,
  speed: 178,
  maxHealth: 100,
  maxHunger: 100,
  // Hunger drains about 0.55 a second: ~3 minutes from full to empty.
  hungerDrain: 0.55,
  starveDamage: 2.2,
  // Slow healing while fed, faster beside a lit campfire.
  regenFed: 1.4,
  regenFire: 3.2,
  attackRange: 82,
  attackArc: 1.9,
  attackCooldown: 0.42,
  damageBare: 15,
  damageSpear: 35,
  gatherRange: 74,
  gatherCooldown: 0.38,
};

export const GATHER = {
  treeHits: 3,
  treeWood: 3,
  rockHits: 3,
  rockStone: 3,
  bushHits: 2,
  bushBerries: 3,
  herbHits: 1,
  // A stripped bush grows its berries back after this many seconds.
  bushRegrow: 75,
  // One herb eaten heals this much; berries feed hunger instead.
  herbHeal: 18,
  berryFood: 22,
};

export const RECIPES = {
  campfire: { wood: 5, stone: 3, label: 'CAMPFIRE', hint: 'Light that holds the dark back' },
  fence: { wood: 3, stone: 0, label: 'FENCE', hint: 'Blocks the wisps for a while' },
  spear: { wood: 2, stone: 1, label: 'SPEAR', hint: 'Long reach, heavy hits' },
  // A torch is wood wrapped in berry resin: a light you carry, so the dark
  // has to keep its distance from you, not just from your camp.
  torch: { wood: 1, berries: 1, label: 'TORCH', hint: 'Carry the light with you' },
  // A snare trap, baited with a berry: set it before dark and check it at
  // dawn — it trades one berry tonight for a chance at two by morning.
  trap: { wood: 2, stone: 1, berries: 1, label: 'TRAP', hint: 'Bait it at dusk, check at dawn' },
};

export const FIRE = {
  lightRadius: 165,
  // Wisps will not willingly step inside this ring while the fire burns.
  wispKeepOut: 178,
  fuelSeconds: 240,
  feedSeconds: 60,
  fenceHealth: 60,
  // Rain makes a fire burn through its fuel faster.
  rainFuelDrain: 1.6,
};

export const TORCH = {
  // How long one torch burns, in seconds.
  burnSeconds: 90,
  lightRadius: 150,
  // Wisps keep this far from a lit torch-bearer.
  wispKeepOut: 110,
  // A torch-bearer walks a touch slower, one hand busy with the flame.
  speedFactor: 0.97,
};

export const TRAP = {
  // Chance an armed trap has caught something when dawn breaks.
  catchChance: 0.65,
  // Berries a caught critter is worth.
  catchBerries: 2,
  // A trap only springs once; after a catch it is spent.
  singleUse: true,
};

export const CREATURE = {
  wisp: { hp: 20, speed: 64, damage: 8, radius: 13, score: 1 },
  brute: { hp: 65, speed: 41, damage: 16, radius: 19, score: 3 },
  attackCooldown: 0.9,
  // How many wisps the dark sends each night, growing with the day count.
  wispsPerNight: (day) => 2 + day,
  brutesPerNight: (day) => (day >= 2 ? day - 1 : 0),
  // A brute under half health stops shambling and charges.
  bruteEnrageHp: 0.5,
  bruteEnrageSpeed: 1.35,
  // Rain drags the wisps down a little; the dark is slower when it pours.
  rainSpeedFactor: 0.9,
};

export const WEATHER = {
  // Rolled once per dawn: this share of days turns rainy for a stretch.
  rainChance: 0.3,
  rainMin: 18,
  rainMax: 36,
  // Gathering in the rain takes this much longer per swing.
  rainGatherSlow: 1.45,
};

export const FEEL = {
  // Screen shake, in pixels at full strength, decaying to nothing.
  shakeOnHurt: 7,
  shakeOnKill: 4,
  shakeDecay: 22,
  // How far the camera leans toward the nearest threat, in pixels.
  threatLean: 48,
  threatLeanRange: 430,
};

export const PALETTE = {
  waterDeep: '#1d4e6b',
  waterShallow: '#2e7d9b',
  sand: '#d9c184',
  sandWet: '#c4a86a',
  grass: '#5da24a',
  grassDark: '#4c8a3d',
  grassDry: '#8aa653',
  pine: '#2e6b34',
  pineDark: '#245628',
  leaf: '#6fbf4a',
  leafDark: '#579e38',
  trunk: '#7a5230',
  rock: '#8d8d94',
  rockDark: '#6f6f77',
  berry: '#d93a4e',
  herbPetal: '#ffd75e',
  herbStem: '#3f7a33',
  fireCore: '#ffd75e',
  fireMid: '#ff9a2e',
  fireEdge: '#e4572e',
  torchGlow: '#ffb347',
  wispBody: '#3a2d5e',
  wispEye: '#b8ff5e',
  wispTail: 'rgba(120, 90, 200, 0.5)',
  bruteBody: '#4a2333',
  bruteEye: '#ff5e6e',
  bruteSpike: '#d8cfc0',
  playerCloak: '#c96f2e',
  playerHood: '#8a4b1d',
  playerSkin: '#e8b98a',
  hudPanel: 'rgba(16, 22, 18, 0.78)',
  hudEdge: 'rgba(255, 225, 150, 0.55)',
  health: '#e5484d',
  hunger: '#f5a623',
  torchBar: '#ffb347',
  text: '#fff3d6',
  textDim: '#cbb98a',
  fog: 'rgba(210, 220, 235, 0.10)',
  vignette: 'rgba(6, 8, 14, 0.34)',
};

export const SCORE = {
  perDay: 100,
  perWisp: 10,
  perBrute: 30,
  perBuild: 5,
  perTrapCatch: 15,
  perHerb: 2,
};
