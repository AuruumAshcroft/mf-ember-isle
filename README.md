# Ember Isle

[![make.fun · best-survival-game-20261130-2200](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/AuruumAshcroft/survival-game-01/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/AuruumAshcroft/survival-game-01/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)

An original top-down 2D survival game for the [make.fun "Make the best survival game" bounty](https://make.fun/bounty/best-survival-game-20261130-2200). No build step, no network: open `game/index.html` in a desktop browser and play.

## The game

You are a castaway on a small island. By day you gather wood, stone and
berries; before dark you raise a campfire, a fence and a spear. When night
falls the wisps come for you — firelight holds them back, and on the second
night something bigger walks out of the dark. Rain comes and goes, hunger
never stops draining, and every day you survive is worth 100 points.

- **Gather** — chop trees for wood, mine rocks for stone, pick berry bushes
  (they regrow). Hold **E** beside a resource.
- **Craft** — **1** campfire (5 wood, 3 stone): light that holds the wisps
  back and heals you beside it. **2** fence (3 wood): blocks creatures until
  they tear it down. **3** spear (2 wood, 1 stone): longer reach, heavier
  hits. Feed a fire with wood (hold **E** beside it).
- **Fight** — **Space** or click swings your weapon. Wisps circle the
  firelight; brutes push straight through it, slower in the light.
- **Survive** — eat berries with **4**. Hunger at zero drains health. The
  day-night dial, the weather and the off-screen threat markers tell you
  what is coming before it arrives.

**WASD** / arrows move · **E** gather · **Space** attack · **1/2/3** craft ·
**4** eat · **P** pause · **M** mute · **R** restart after game over.

All art is drawn procedurally on canvas and all sound is synthesized live
with WebAudio — no downloaded assets of any kind.

## Files

- `game/index.html` — the page: one canvas, one module script.
- `game/src/main.js` — bootstrap, the game loop, and the `?shot=` scenes.
- `game/src/config.js` — tuning constants, palette and recipes.
- `game/src/random.js` — the seeded random source (same seed, same island).
- `game/src/world.js` — the simulation: clock, weather, gathering, crafting,
  creatures, hunger and health.
- `game/src/input.js` — keyboard and mouse state.
- `game/src/render.js` — canvas drawing: terrain, night lighting, rain, HUD.
- `game/src/audio.js` — synthesized sound effects and rain.
- `game/src/shots.js` — the four deterministic screenshot scenes.
- `main.ts` — the hand-in program: copies `game/` + `screenshots/` to
  `/output` and writes `dossier.json` with the vendored `buildDossier`.

## Screenshots

Staged deterministically from seed 7 with `?shot=` scenes played by an
autopilot through the real rules:

1. `1-cover.jpg` — dusk on day one: fire lit, fence up, a wisp closing in.
2. `2-night.jpg` — night two in the rain: wisps ring the fire, a brute
   walks out of the dark.
3. `3-craft.jpg` — the moment the fence goes up beside the campfire.
4. `4-gather.jpg` — morning: chopping a tree for wood.
