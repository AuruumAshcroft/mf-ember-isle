// EMBER ISLE — the renderer. One canvas, one camera that follows the
// castaway and leans toward the nearest threat, a pre-painted terrain, a
// night-lighting pass that punches warm holes out of the dark around the
// player, the campfire and a lit torch, dawn fog, rain, and a HUD drawn in
// the same hand-painted style as the world. Nothing here loads a file: every
// tree, rock, creature and icon is drawn from shapes.
//
// The frame is painted in layers, in order: terrain and the sorted world,
// the night-lighting pass, fog, rain, offscreen threat markers, a vignette
// that holds the eye in the middle, then the HUD, then the title / pause /
// game-over screens on top.

import { WORLD, DAY, PLAYER, RECIPES, FIRE, TORCH, FEEL, PALETTE } from './config.js';
import { lightLevel, fogLevel, fireAt, nearestThreat } from './world.js';
import { omenDef, omenObjectiveText, omenProgress } from './omens.js';
import { rankBadgeText } from './ranks.js';

export const SCREEN_TITLE = 0;
export const SCREEN_PLAY = 1;
export const SCREEN_PAUSED = 2;
export const SCREEN_OVER = 3;

const FONT = '"Trebuchet MS", Verdana, sans-serif';

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function ellipse(ctx, x, y, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const lightCanvas = document.createElement('canvas');
  const lightCtx = lightCanvas.getContext('2d');
  let terrain = null;
  let terrainSeed = -1;
  let view = { w: 1280, h: 720, dpr: 1 };
  let cam = { x: 0, y: 0 };
  let rainDrops = [];

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    view.w = window.innerWidth;
    view.h = window.innerHeight;
    view.dpr = dpr;
    canvas.width = Math.floor(view.w * dpr);
    canvas.height = Math.floor(view.h * dpr);
    canvas.style.width = `${view.w}px`;
    canvas.style.height = `${view.h}px`;
    lightCanvas.width = canvas.width;
    lightCanvas.height = canvas.height;
  }
  window.addEventListener('resize', resize);
  resize();

  function buildTerrain(state) {
    terrain = document.createElement('canvas');
    terrain.width = WORLD.width;
    terrain.height = WORLD.height;
    const t = terrain.getContext('2d');
    // Open water with a slow swell.
    const sea = t.createLinearGradient(0, 0, WORLD.width, WORLD.height);
    sea.addColorStop(0, PALETTE.waterDeep);
    sea.addColorStop(0.5, '#256a86');
    sea.addColorStop(1, PALETTE.waterDeep);
    t.fillStyle = sea;
    t.fillRect(0, 0, WORLD.width, WORLD.height);
    // The island: sand rim, then grass.
    const edge = (rx, ry) => {
      t.beginPath();
      for (let i = 0; i <= 96; i += 1) {
        const a = (i / 96) * Math.PI * 2;
        const slice = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 48) % 48;
        const bump = state.bumps[slice];
        const x = WORLD.islandX + Math.cos(a) * (WORLD.islandRX + rx + bump);
        const y = WORLD.islandY + Math.sin(a) * (WORLD.islandRY + ry + bump * 0.7);
        if (i === 0) t.moveTo(x, y);
        else t.lineTo(x, y);
      }
      t.closePath();
    };
    edge(26, 20);
    t.fillStyle = PALETTE.sand;
    t.fill();
    edge(-34, -26);
    t.fillStyle = PALETTE.grass;
    t.fill();
    // Grass mottling: darker and drier patches.
    for (let i = 0; i < 260; i += 1) {
      const a = state.rng.range(0, Math.PI * 2);
      const r = Math.sqrt(state.rng.next());
      const x = WORLD.islandX + Math.cos(a) * r * WORLD.islandRX * 0.88;
      const y = WORLD.islandY + Math.sin(a) * r * WORLD.islandRY * 0.88;
      if (!state.onIsland(x, y)) continue;
      t.fillStyle = state.rng.chance(0.5) ? PALETTE.grassDark : PALETTE.grassDry;
      t.globalAlpha = 0.16;
      ellipse(t, x, y, state.rng.range(24, 90), state.rng.range(16, 54));
      t.fill();
    }
    t.globalAlpha = 1;
    // Wet sand band where the waves reach.
    t.strokeStyle = PALETTE.sandWet;
    t.lineWidth = 10;
    t.globalAlpha = 0.5;
    edge(6, 4);
    t.stroke();
    t.globalAlpha = 1;
    // Grass tufts and flowers.
    for (const d of state.decor) {
      if (d.kind === 'flower') {
        t.fillStyle = '#e86a8a';
        for (let k = 0; k < 5; k += 1) {
          const a = (k / 5) * Math.PI * 2;
          ellipse(t, d.x + Math.cos(a) * 3, d.y + Math.sin(a) * 3, 2.4, 2.4);
          t.fill();
        }
        t.fillStyle = '#ffd75e';
        ellipse(t, d.x, d.y, 2, 2);
        t.fill();
      } else {
        t.strokeStyle = PALETTE.grassDark;
        t.lineWidth = 2;
        t.beginPath();
        t.moveTo(d.x - 4, d.y);
        t.lineTo(d.x - 6, d.y - 9);
        t.moveTo(d.x, d.y);
        t.lineTo(d.x, d.y - 11);
        t.moveTo(d.x + 4, d.y);
        t.lineTo(d.x + 6, d.y - 9);
        t.stroke();
      }
    }
    terrainSeed = state.seed;
  }

  // A tree sways almost imperceptibly with the wind; a felled tree is a bare
  // trunk with two broken branches.
  function drawTree(t, x, y, pine, bare, time) {
    const sway = Math.sin(time * 0.8 + x * 0.013 + y * 0.007) * 1.6;
    t.fillStyle = PALETTE.trunk;
    t.fillRect(x - 4, y - 6, 8, 16);
    if (bare) {
      t.strokeStyle = PALETTE.trunk;
      t.lineWidth = 3;
      t.beginPath();
      t.moveTo(x, y - 6);
      t.lineTo(x - 12, y - 22);
      t.moveTo(x, y - 6);
      t.lineTo(x + 10, y - 26);
      t.stroke();
      return;
    }
    if (pine) {
      t.fillStyle = PALETTE.pineDark;
      t.beginPath();
      t.moveTo(x + sway, y - 52);
      t.lineTo(x - 20 + sway, y - 8);
      t.lineTo(x + 20 + sway, y - 8);
      t.closePath();
      t.fill();
      t.fillStyle = PALETTE.pine;
      t.beginPath();
      t.moveTo(x + sway, y - 62);
      t.lineTo(x - 15 + sway, y - 22);
      t.lineTo(x + 15 + sway, y - 22);
      t.closePath();
      t.fill();
    } else {
      t.fillStyle = PALETTE.leafDark;
      ellipse(t, x + sway, y - 30, 24, 20);
      t.fill();
      t.fillStyle = PALETTE.leaf;
      ellipse(t, x - 6 + sway, y - 36, 18, 15);
      t.fill();
      ellipse(t, x + 8 + sway, y - 30, 13, 11);
      t.fill();
    }
  }

  // A rock shrinks and cracks as it is mined down.
  function drawRock(t, x, y, hits, maxHits) {
    const s = 0.75 + 0.25 * (hits / maxHits);
    t.fillStyle = PALETTE.rockDark;
    ellipse(t, x, y + 4, 26 * s, 14 * s);
    t.fill();
    t.fillStyle = PALETTE.rock;
    ellipse(t, x - 3, y, 22 * s, 15 * s);
    t.fill();
    t.fillStyle = '#a9a9b2';
    ellipse(t, x - 8, y - 6, 9 * s, 6 * s);
    t.fill();
    if (hits < maxHits) {
      t.strokeStyle = 'rgba(40, 40, 48, 0.6)';
      t.lineWidth = 1.5;
      t.beginPath();
      t.moveTo(x - 4, y - 12 * s);
      t.lineTo(x + 2, y - 4 * s);
      t.lineTo(x - 2, y + 4 * s);
      t.stroke();
    }
  }

  function drawBush(t, x, y, hits) {
    t.fillStyle = '#3f7a33';
    ellipse(t, x, y - 6, 22, 15);
    t.fill();
    t.fillStyle = '#4c8a3d';
    ellipse(t, x - 6, y - 10, 14, 10);
    t.fill();
    if (hits > 0) {
      t.fillStyle = PALETTE.berry;
      const spots = [[-10, -14], [2, -18], [10, -10], [-2, -8]];
      for (const [dx, dy] of spots) {
        ellipse(t, x + dx, y + dy, 3.4, 3.4);
        t.fill();
      }
    }
  }

  // A sunpetal herb: golden petals open in daylight, folded and dim at
  // night, when it cannot be gathered.
  function drawSunpetal(t, x, y, time, open) {
    const sway = Math.sin(time * 1.1 + x * 0.02) * 1.2;
    t.strokeStyle = PALETTE.herbStem;
    t.lineWidth = 2;
    t.beginPath();
    t.moveTo(x, y);
    t.lineTo(x + sway, y - 12);
    t.stroke();
    const cx = x + sway;
    const cy = y - 14;
    if (open) {
      t.fillStyle = PALETTE.herbPetal;
      for (let k = 0; k < 6; k += 1) {
        const a = (k / 6) * Math.PI * 2 + Math.sin(time * 0.7 + x) * 0.1;
        ellipse(t, cx + Math.cos(a) * 5, cy + Math.sin(a) * 5, 3.2, 3.2);
        t.fill();
      }
      t.fillStyle = '#ff9a2e';
      ellipse(t, cx, cy, 2.6, 2.6);
      t.fill();
    } else {
      t.fillStyle = 'rgba(180, 160, 90, 0.7)';
      ellipse(t, cx, cy, 2.6, 4);
      t.fill();
    }
  }

  // A snare trap: crossed sticks and a loop, waiting. An armed trap's loop
  // stands open; a spent one is gone with the dawn.
  function drawTrap(t, x, y, armed) {
    t.strokeStyle = '#8a6a3b';
    t.lineWidth = 3;
    t.beginPath();
    t.moveTo(x - 12, y + 4);
    t.lineTo(x + 12, y - 6);
    t.moveTo(x + 12, y + 4);
    t.lineTo(x - 12, y - 6);
    t.stroke();
    if (armed) {
      t.strokeStyle = '#d8c9a3';
      t.lineWidth = 1.6;
      t.beginPath();
      t.ellipse(x, y - 2, 10, 5, 0, 0, Math.PI * 2);
      t.stroke();
      t.fillStyle = PALETTE.berry;
      ellipse(t, x, y - 2, 2.6, 2.6);
      t.fill();
    }
  }

  function drawFire(t, x, y, time, fuel) {
    const flick = Math.sin(time * 9) * 3 + Math.sin(time * 23) * 2;
    const bright = Math.min(1, fuel / 60);
    // Stone ring.
    t.fillStyle = PALETTE.rockDark;
    for (let k = 0; k < 7; k += 1) {
      const a = (k / 7) * Math.PI * 2;
      ellipse(t, x + Math.cos(a) * 20, y + Math.sin(a) * 12, 6, 5);
      t.fill();
    }
    // Glow on the ground, breathing with the flame.
    const glowR = 90 + flick * 1.5;
    const glow = t.createRadialGradient(x, y, 4, x, y, glowR);
    glow.addColorStop(0, `rgba(255, 170, 60, ${0.5 * bright})`);
    glow.addColorStop(1, 'rgba(255, 120, 30, 0)');
    t.fillStyle = glow;
    ellipse(t, x, y, glowR, glowR);
    t.fill();
    // Flame tongues.
    t.fillStyle = PALETTE.fireEdge;
    t.beginPath();
    t.moveTo(x - 11, y);
    t.quadraticCurveTo(x - 8, y - 26 - flick, x, y - 34 - flick);
    t.quadraticCurveTo(x + 8, y - 26 + flick, x + 11, y);
    t.closePath();
    t.fill();
    t.fillStyle = PALETTE.fireMid;
    t.beginPath();
    t.moveTo(x - 7, y);
    t.quadraticCurveTo(x - 5, y - 18 - flick, x, y - 24 - flick);
    t.quadraticCurveTo(x + 5, y - 18 + flick, x + 7, y);
    t.closePath();
    t.fill();
    t.fillStyle = PALETTE.fireCore;
    ellipse(t, x, y - 7, 4.5, 7 + flick * 0.3);
    t.fill();
    // Embers rising.
    t.fillStyle = 'rgba(255, 200, 90, 0.9)';
    for (let k = 0; k < 4; k += 1) {
      const yy = y - 20 - ((time * 22 + k * 17) % 44);
      const xx = x + Math.sin(time * 3 + k * 2) * 8;
      ellipse(t, xx, yy, 1.8, 1.8);
      t.fill();
    }
  }

  // Creatures are built to be told apart at a glance, even in the dark:
  // a wisp is a small floating ghost with a wavy tail and green eyes; a brute
  // is a big horned bulk with red eyes and shoulder spikes.
  function drawCreature(t, c, time) {
    const bob = Math.sin(time * 3 + c.wobble) * 3;
    const body = c.kind === 'brute' ? PALETTE.bruteBody : PALETTE.wispBody;
    const eye = c.kind === 'brute' ? PALETTE.bruteEye : PALETTE.wispEye;
    const r = c.radius;
    if (c.kind === 'wisp') {
      // Wavy tail trailing below the body.
      t.fillStyle = PALETTE.wispTail;
      t.beginPath();
      t.moveTo(c.x - r * 0.5, c.y + bob + r * 0.4);
      t.quadraticCurveTo(c.x - r * 0.9, c.y + bob + r * 1.1, c.x - r * 0.2, c.y + bob + r * 1.4);
      t.quadraticCurveTo(c.x + r * 0.3, c.y + bob + r * 1.0, c.x + r * 0.5, c.y + bob + r * 0.4);
      t.closePath();
      t.fill();
    }
    // Smoky body.
    t.fillStyle = body;
    t.globalAlpha = 0.92;
    ellipse(t, c.x, c.y + bob, r, r * 0.86);
    t.fill();
    t.globalAlpha = 0.55;
    ellipse(t, c.x, c.y + bob + r * 0.5, r * 0.7, r * 0.4);
    t.fill();
    t.globalAlpha = 1;
    if (c.flash > 0) {
      t.fillStyle = 'rgba(255,255,255,0.85)';
      ellipse(t, c.x, c.y + bob, r, r * 0.86);
      t.fill();
    }
    if (c.kind === 'brute') {
      // Horns, shoulder spikes and a heavy brow: nothing else on the island
      // looks like this.
      t.fillStyle = PALETTE.bruteSpike;
      t.beginPath();
      t.moveTo(c.x - r * 0.6, c.y + bob - r * 0.5);
      t.lineTo(c.x - r * 0.9, c.y + bob - r * 1.15);
      t.lineTo(c.x - r * 0.25, c.y + bob - r * 0.7);
      t.closePath();
      t.fill();
      t.beginPath();
      t.moveTo(c.x + r * 0.6, c.y + bob - r * 0.5);
      t.lineTo(c.x + r * 0.9, c.y + bob - r * 1.15);
      t.lineTo(c.x + r * 0.25, c.y + bob - r * 0.7);
      t.closePath();
      t.fill();
      t.beginPath();
      t.moveTo(c.x - r * 0.85, c.y + bob - r * 0.1);
      t.lineTo(c.x - r * 1.15, c.y + bob - r * 0.45);
      t.lineTo(c.x - r * 0.7, c.y + bob - r * 0.4);
      t.closePath();
      t.fill();
      t.beginPath();
      t.moveTo(c.x + r * 0.85, c.y + bob - r * 0.1);
      t.lineTo(c.x + r * 1.15, c.y + bob - r * 0.45);
      t.lineTo(c.x + r * 0.7, c.y + bob - r * 0.4);
      t.closePath();
      t.fill();
      // A hurt brute glows faintly red: it is about to charge.
      const maxHp = c.hpMax || c.hp;
      if (c.hp < maxHp * 0.5) {
        t.fillStyle = 'rgba(255, 94, 110, 0.25)';
        ellipse(t, c.x, c.y + bob, r * 1.1, r * 0.95);
        t.fill();
      }
    }
    // The eyes are drawn again after the night overlay, so they shine.
    return { x: c.x, y: c.y + bob, eye, r };
  }

  function drawPlayer(t, p, time) {
    const bob = p.moving ? Math.sin(time * 11) * 2 : Math.sin(time * 2) * 1;
    const x = p.x;
    const y = p.y + bob * 0.4;
    // Shadow.
    t.fillStyle = 'rgba(0,0,0,0.28)';
    ellipse(t, x, p.y + 12, 15, 6);
    t.fill();
    // Cloak.
    t.fillStyle = PALETTE.playerCloak;
    t.beginPath();
    t.moveTo(x, y - 22);
    t.quadraticCurveTo(x - 13, y - 6, x - 11, y + 10);
    t.lineTo(x + 11, y + 10);
    t.quadraticCurveTo(x + 13, y - 6, x, y - 22);
    t.closePath();
    t.fill();
    // Satchel strap.
    t.strokeStyle = '#6b4423';
    t.lineWidth = 3;
    t.beginPath();
    t.moveTo(x - 10, y - 14);
    t.lineTo(x + 10, y + 2);
    t.stroke();
    // Hood and face.
    t.fillStyle = PALETTE.playerHood;
    ellipse(t, x, y - 24, 10, 9);
    t.fill();
    t.fillStyle = PALETTE.playerSkin;
    ellipse(t, x, y - 22, 6.5, 6);
    t.fill();
    // Eyes look where the player faces.
    const ex = Math.cos(p.facing) * 2;
    const ey = Math.sin(p.facing) * 1.5;
    t.fillStyle = '#22201c';
    ellipse(t, x - 2.5 + ex, y - 23 + ey, 1.3, 1.6);
    t.fill();
    ellipse(t, x + 2.5 + ex, y - 23 + ey, 1.3, 1.6);
    t.fill();
    if (p.hurtFlash > 0) {
      t.fillStyle = `rgba(229, 72, 77, ${p.hurtFlash * 1.6})`;
      ellipse(t, x, y - 8, 18, 20);
      t.fill();
    }
    // A lit torch burns in the raised hand, with its own small glow.
    if (p.torchTime > 0) {
      const hx = x + Math.cos(p.facing) * 12;
      const hy = y - 6 + Math.sin(p.facing) * 6;
      const fl = Math.sin(time * 11) * 1.5;
      const glow = t.createRadialGradient(hx, hy - 8, 2, hx, hy - 8, 34);
      glow.addColorStop(0, 'rgba(255, 179, 71, 0.5)');
      glow.addColorStop(1, 'rgba(255, 179, 71, 0)');
      t.fillStyle = glow;
      ellipse(t, hx, hy - 8, 34, 34);
      t.fill();
      t.strokeStyle = '#7a5230';
      t.lineWidth = 3;
      t.beginPath();
      t.moveTo(hx, hy + 6);
      t.lineTo(hx, hy - 8);
      t.stroke();
      t.fillStyle = PALETTE.torchGlow;
      t.beginPath();
      t.moveTo(hx - 4, hy - 8);
      t.quadraticCurveTo(hx - 3, hy - 18 - fl, hx, hy - 20 - fl);
      t.quadraticCurveTo(hx + 3, hy - 18 + fl, hx + 4, hy - 8);
      t.closePath();
      t.fill();
      t.fillStyle = PALETTE.fireCore;
      ellipse(t, hx, hy - 11, 2, 3.5 + fl * 0.3);
      t.fill();
    }
    // Spear swing arc.
    if (p.swingTimer > 0) {
      const prog = 1 - p.swingTimer / PLAYER.attackCooldown;
      const a0 = p.swingAngle - 1.1 + prog * 2.2;
      const reach = PLAYER.attackRange + (p.hasSpear ? 22 : 0);
      t.strokeStyle = 'rgba(255, 240, 200, 0.85)';
      t.lineWidth = 5;
      t.beginPath();
      t.arc(x, y - 8, reach * 0.7, a0 - 0.5, a0 + 0.5);
      t.stroke();
    }
    // Spear on the back when owned.
    if (p.hasSpear) {
      t.strokeStyle = '#8a6a3b';
      t.lineWidth = 3;
      t.beginPath();
      t.moveTo(x - 12, y - 26);
      t.lineTo(x + 12, y + 4);
      t.stroke();
      t.fillStyle = '#c9c9d2';
      t.beginPath();
      t.moveTo(x + 12, y + 4);
      t.lineTo(x + 17, y + 10);
      t.lineTo(x + 8, y + 10);
      t.closePath();
      t.fill();
    }
  }

  function paintMeter(g, box) {
    const inset = 2;
    const ratio = Math.max(0, Math.min(1, box.ratio));
    const fillW = Math.max(6, (box.w - inset * 2) * ratio);
    g.fillStyle = 'rgba(0, 0, 0, 0.45)';
    roundRectPath(g, box.x, box.y, box.w, box.h, box.h / 2);
    g.fill();
    if (ratio > 0) {
      g.fillStyle = box.fill;
      roundRectPath(g, box.x + inset, box.y + inset, fillW, box.h - inset * 2, (box.h - inset * 2) / 2);
      g.fill();
    }
    g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    g.lineWidth = 1;
    roundRectPath(g, box.x, box.y, box.w, box.h, box.h / 2);
    g.stroke();
    g.fillStyle = PALETTE.text;
    g.font = `bold 13px ${FONT}`;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(box.icon, box.x + 8, box.y + box.h / 2 + 0.5);
    g.fillText(box.label, box.x + 30, box.y + box.h / 2 + 0.5);
  }

  function phaseLabel(clock) {
    if (clock < 0.08) return 'DAWN';
    if (clock < DAY.duskStart) return 'DAY';
    if (clock < DAY.nightStart) return 'DUSK';
    if (clock < DAY.dawnStart) return 'NIGHT';
    return 'DAWN';
  }

  function paintDayDial(g, cx, cy, clock, day) {
    // A small dial: the sun travels the top by day, the moon by night,
    // with the phase of the day named underneath the day count.
    const panelX = cx - 34;
    const panelY = cy - 24;
    const panelW = 150;
    const panelH = 48;
    const orbR = 17;
    const orbX = cx;
    const orbY = cy + 6;
    g.fillStyle = PALETTE.hudPanel;
    roundRectPath(g, panelX, panelY, panelW, panelH, 10);
    g.fill();
    g.strokeStyle = PALETTE.hudEdge;
    g.lineWidth = 1;
    roundRectPath(g, panelX, panelY, panelW, panelH, 10);
    g.stroke();
    g.strokeStyle = 'rgba(255, 243, 214, 0.5)';
    g.beginPath();
    g.arc(orbX, orbY, orbR, Math.PI, 0);
    g.stroke();
    const ang = Math.PI + clock * Math.PI;
    const ox = orbX + Math.cos(ang) * orbR;
    const oy = orbY - Math.sin(ang) * orbR;
    const isNight = clock >= DAY.nightStart && clock < DAY.dawnStart;
    if (isNight) {
      g.fillStyle = '#e8e4d0';
      ellipse(g, ox, oy, 7, 7);
      g.fill();
      g.fillStyle = PALETTE.hudPanel;
      ellipse(g, ox + 3, oy - 2, 6, 6);
      g.fill();
    } else {
      g.fillStyle = '#ffd75e';
      ellipse(g, ox, oy, 7, 7);
      g.fill();
      g.strokeStyle = '#ffd75e';
      g.lineWidth = 2;
      for (let k = 0; k < 6; k += 1) {
        const ra = (k / 6) * Math.PI * 2;
        g.beginPath();
        g.moveTo(ox + Math.cos(ra) * 9, oy + Math.sin(ra) * 9);
        g.lineTo(ox + Math.cos(ra) * 12, oy + Math.sin(ra) * 12);
        g.stroke();
      }
    }
    g.fillStyle = PALETTE.text;
    g.font = `bold 15px ${FONT}`;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.fillText('DAY ' + day, cx + 30, cy + 7);
    g.fillStyle = PALETTE.textDim;
    g.font = `bold 10px ${FONT}`;
    g.fillText(phaseLabel(clock), cx + 30, cy + 20);
  }

  function paintSatchel(g, state, w, h) {
    const p = state.player;
    const slots = [
      { icon: '🪵', name: 'WOOD', n: p.wood },
      { icon: '🪨', name: 'STONE', n: p.stone },
      { icon: '🫐', name: 'BERRY', n: p.berries },
      { icon: '🌼', name: 'HERB', n: p.herbs },
    ];
    const slotW = 92;
    const slotH = 54;
    const gap = 10;
    const rowW = slots.length * slotW + (slots.length - 1) * gap;
    const rowX = (w - rowW) / 2;
    const rowY = h - slotH - 14;
    g.textBaseline = 'alphabetic';
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      const sx = rowX + i * (slotW + gap);
      g.fillStyle = PALETTE.hudPanel;
      roundRectPath(g, sx, rowY, slotW, slotH, 10);
      g.fill();
      g.strokeStyle = PALETTE.hudEdge;
      g.lineWidth = 1;
      roundRectPath(g, sx, rowY, slotW, slotH, 10);
      g.stroke();
      g.textAlign = 'center';
      g.font = '20px sans-serif';
      g.fillText(slot.icon, sx + slotW / 2, rowY + 22);
      g.fillStyle = PALETTE.text;
      g.font = `bold 14px ${FONT}`;
      g.fillText(slot.name + ' ×' + slot.n, sx + slotW / 2, rowY + 42);
    }
    paintRecipeChips(g, state, rowX, rowY - 30);
  }

  function paintRecipeChips(g, state, startX, chipY) {
    const p = state.player;
    // Craft recipes above the satchel: each chip lights up when its cost is
    // in the satchel, so the next build is always visible.
    const chips = [
      { key: '1', r: RECIPES.campfire, ok: p.wood >= 5 && p.stone >= 3 },
      { key: '2', r: RECIPES.fence, ok: p.wood >= 3 },
      { key: '3', r: RECIPES.spear, ok: p.wood >= 2 && p.stone >= 1 && !p.hasSpear },
      { key: '5', r: RECIPES.torch, ok: p.wood >= 1 && p.berries >= 1 && p.torchTime <= 0 },
      { key: '6', r: RECIPES.trap, ok: p.wood >= 2 && p.stone >= 1 && p.berries >= 1 },
    ];
    let cx = startX;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    for (const chip of chips) {
      const cost = (chip.r.wood || 0) + 'W ' + (chip.r.stone || 0) + 'S' + (chip.r.berries ? ' ' + chip.r.berries + 'B' : '');
      const label = '[' + chip.key + '] ' + chip.r.label + ' ' + cost;
      g.font = `bold 12px ${FONT}`;
      const tw = g.measureText(label).width + 18;
      g.fillStyle = chip.ok ? 'rgba(255, 215, 94, 0.28)' : PALETTE.hudPanel;
      roundRectPath(g, cx, chipY, tw, 24, 8);
      g.fill();
      g.strokeStyle = chip.ok ? 'rgba(255, 215, 94, 0.8)' : 'rgba(255, 255, 255, 0.18)';
      roundRectPath(g, cx, chipY, tw, 24, 8);
      g.stroke();
      g.fillStyle = chip.ok ? '#ffe9a8' : PALETTE.textDim;
      g.fillText(label, cx + 9, chipY + 12);
      cx += tw + 8;
    }
  }

  function drawRainfall(t, w, h, time) {
    if (rainDrops.length === 0) {
      for (let i = 0; i < 90; i += 1) {
        rainDrops.push({ x: Math.random() * w, y: Math.random() * h, s: 9 + Math.random() * 7 });
      }
    }
    // The wind leans the rain one way, then the other, over a slow minute.
    const slant = Math.sin(time * 0.11) * 4;
    t.strokeStyle = 'rgba(190, 210, 235, 0.4)';
    t.lineWidth = 1.4;
    t.beginPath();
    for (const d of rainDrops) {
      const yy = (d.y + time * d.s * 60) % (h + 40);
      const xx = (d.x + time * 40) % (w + 40);
      t.moveTo(xx, yy - 40);
      t.lineTo(xx - 5 + slant, yy - 26);
    }
    t.stroke();
  }

  // Dawn fog: slow pale bands drifting across the screen, thickest while the
  // light is still changing and gone by full morning.
  function drawFogLayer(t, w, h, time, amount) {
    if (amount <= 0.01) return;
    t.fillStyle = PALETTE.fog;
    for (let k = 0; k < 5; k += 1) {
      const speed = 12 + k * 7;
      const yy = ((time * speed + k * 173) % (h + 260)) - 130;
      const xx = Math.sin(time * 0.07 + k * 2.1) * 60;
      t.globalAlpha = amount * (0.5 + 0.28 * Math.sin(time * 0.3 + k));
      ellipse(t, w / 2 + xx, yy, w * 0.62, 52 + k * 9);
      t.fill();
    }
    t.globalAlpha = 1;
  }

  // A soft darkening toward the corners, holding the eye in the middle of
  // the frame where the castaway is.
  function drawVignette(t, w, h) {
    const g = t.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.75);
    g.addColorStop(0, 'rgba(6, 8, 14, 0)');
    g.addColorStop(1, PALETTE.vignette);
    t.fillStyle = g;
    t.fillRect(0, 0, w, h);
  }

  // --- the world layer: terrain, stumps, and everything sorted by depth ----
  function drawWorldLayer(state, time, ox, oy) {
    const p = state.player;
    const daylight = lightLevel(state) < 0.5;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.drawImage(terrain, 0, 0);
    // Stumps left by felled trees.
    for (const s of state.stumps) {
      ctx.fillStyle = '#8a6a3b';
      ellipse(ctx, s.x, s.y, 10, 6);
      ctx.fill();
      ctx.fillStyle = '#a8845a';
      ellipse(ctx, s.x, s.y - 2, 8, 5);
      ctx.fill();
    }
    // Resources, herbs, structures and creatures, sorted so nearer things
    // draw over farther ones.
    const drawables = [];
    for (const r of state.resources) {
      if (r.hits > 0) drawables.push({ y: r.y, fn: () => {
        if (r.kind === 'tree') drawTree(ctx, r.x, r.y, r.pine, false, time);
        else if (r.kind === 'rock') drawRock(ctx, r.x, r.y, r.hits, r.maxHits);
        else drawBush(ctx, r.x, r.y, r.hits);
      } });
    }
    for (const hb of state.herbs) {
      if (hb.hits > 0) drawables.push({ y: hb.y, fn: () => drawSunpetal(ctx, hb.x, hb.y, time, daylight) });
    }
    for (const s of state.structures) {
      drawables.push({ y: s.y, fn: () => {
        if (s.kind === 'fire') drawFire(ctx, s.x, s.y, time, s.fuel);
        else if (s.kind === 'trap') drawTrap(ctx, s.x, s.y, s.armed);
        else {
          // A fence, battered in proportion to the hits it has left.
          const hpFrac = Math.max(0, s.hp / FIRE.fenceHealth);
          ctx.fillStyle = hpFrac < 0.35 ? '#6e5233' : '#8a6a3b';
          for (let k = -1; k <= 1; k += 1) ctx.fillRect(s.x + k * 14 - 3, s.y - 20, 6, 34);
          ctx.fillStyle = hpFrac < 0.35 ? '#8a6a45' : '#a8845a';
          ctx.fillRect(s.x - 24, s.y - 16, 48, 5);
          ctx.fillRect(s.x - 24, s.y - 2, 48, 5);
        }
      } });
    }
    const eyeSpots = [];
    for (const c of state.creatures) {
      drawables.push({ y: c.y, fn: () => { eyeSpots.push(drawCreature(ctx, c, time)); } });
    }
    drawables.push({ y: p.y, fn: () => drawPlayer(ctx, p, time) });
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.fn();
    // Particles and floating text.
    for (const pt of state.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ellipse(ctx, pt.x, pt.y, pt.size, pt.size);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.font = `bold 15px ${FONT}`;
    ctx.textAlign = 'center';
    for (const f of state.floaters) {
      ctx.globalAlpha = Math.min(1, f.life);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    return eyeSpots;
  }

  // --- the night-lighting layer: darkness with warm holes --------------------
  function drawLightingLayer(state, ox, oy) {
    const p = state.player;
    const dark = lightLevel(state);
    if (dark <= 0.02) return 0;
    lightCtx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    lightCtx.clearRect(0, 0, view.w, view.h);
    lightCtx.fillStyle = `rgba(7, 11, 34, ${dark * 0.86})`;
    lightCtx.fillRect(0, 0, view.w, view.h);
    lightCtx.globalCompositeOperation = 'destination-out';
    const holes = [{ x: p.x + ox, y: p.y + oy, r: 200 }];
    const fire = fireAt(state);
    if (fire) holes.push({ x: fire.x + ox, y: fire.y + oy, r: FIRE.lightRadius * 1.5 });
    // A lit torch punches its own flickering hole out of the dark.
    if (p.torchTime > 0) {
      const flick = 1 + Math.sin(state.time * 9) * 0.06 + Math.sin(state.time * 23) * 0.04;
      holes.push({ x: p.x + ox, y: p.y + oy, r: TORCH.lightRadius * 1.4 * flick });
    }
    for (const h of holes) {
      const g = lightCtx.createRadialGradient(h.x, h.y, 10, h.x, h.y, h.r);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.7, 'rgba(0,0,0,0.85)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lightCtx.fillStyle = g;
      lightCtx.beginPath();
      lightCtx.arc(h.x, h.y, h.r, 0, Math.PI * 2);
      lightCtx.fill();
    }
    lightCtx.globalCompositeOperation = 'source-over';
    ctx.drawImage(lightCanvas, 0, 0, view.w, view.h);
    return dark;
  }

  function drawEyeSpots(eyeSpots, ox, oy) {
    for (const spot of eyeSpots) {
      const sx = spot.x + ox;
      const sy = spot.y + oy;
      ctx.fillStyle = spot.eye;
      ellipse(ctx, sx - spot.r * 0.35, sy - 2, 2.6, 3.4);
      ctx.fill();
      ellipse(ctx, sx + spot.r * 0.35, sy - 2, 2.6, 3.4);
      ctx.fill();
    }
  }

  // --- offscreen threat markers: the camera shows the danger before it arrives
  function drawThreatMarkers(state, ox, oy) {
    for (const c of state.creatures) {
      const sx = c.x + ox;
      const sy = c.y + oy;
      if (sx > -20 && sx < view.w + 20 && sy > -20 && sy < view.h + 20) continue;
      const cx = clamp(sx, 24, view.w - 24);
      const cy = clamp(sy, 24, view.h - 24);
      const a = Math.atan2(sy - cy, sx - cx);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.fillStyle = c.kind === 'brute' ? '#ff5e6e' : '#e5484d';
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-8, -8);
      ctx.lineTo(-8, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // --- the HUD, in the same hand-painted style as the world ------------------
  function paintOmenCard(g, state) {
    const omens = state.omens;
    if (!omens) return;
    const def = omenDef(state);
    const prog = omenProgress(state);
    const cardX = 266;
    const cardY = 74;
    const cardW = 200;
    const cardH = 42;
    g.fillStyle = PALETTE.hudPanel;
    roundRectPath(g, cardX, cardY, cardW, cardH, 10);
    g.fill();
    g.strokeStyle = PALETTE.hudEdge;
    g.lineWidth = 1;
    roundRectPath(g, cardX, cardY, cardW, cardH, 10);
    g.stroke();
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#ffd75e';
    g.font = `bold 11px ${FONT}`;
    g.fillText(def.sign + ' ' + def.name, cardX + 10, cardY + 16);
    g.fillStyle = omens.done ? '#b8ff5e' : PALETTE.text;
    g.font = `11px ${FONT}`;
    const goal = omenObjectiveText(state) + '  ' + prog.have + '/' + prog.need + (omens.done ? ' ✓' : '');
    g.fillText(goal, cardX + 10, cardY + 32);
  }

  function paintHud(g, state, screen, time) {
    const p = state.player;
    paintMeter(g, { x: 16, y: 16, w: 240, h: 26, ratio: p.health / PLAYER.maxHealth, fill: PALETTE.health, label: String(Math.ceil(p.health)), icon: '♥' });
    paintMeter(g, { x: 16, y: 48, w: 240, h: 26, ratio: p.hunger / PLAYER.maxHunger, fill: PALETTE.hunger, label: String(Math.ceil(p.hunger)), icon: '●' });
    // A lit torch gets its own small burning bar, so its remaining light is
    // always visible without opening anything.
    if (p.torchTime > 0) {
      paintMeter(g, { x: 16, y: 80, w: 240, h: 18, ratio: p.torchTime / TORCH.burnSeconds, fill: PALETTE.torchBar, label: Math.ceil(p.torchTime) + 's', icon: '🔥' });
    }
    paintDayDial(g, 300, 42, state.clock, state.day);
    paintOmenCard(g, state);
    g.textAlign = 'right';
    g.textBaseline = 'alphabetic';
    g.fillStyle = PALETTE.text;
    g.font = `bold 15px ${FONT}`;
    g.fillText('SCORE ' + state.score, view.w - 18, 28);
    g.font = `13px ${FONT}`;
    g.fillStyle = PALETTE.textDim;
    g.fillText(state.kills + ' banished · ' + state.built + ' built · ' + state.gathered + ' gathered · ' + state.trapped + ' trapped', view.w - 18, 48);
    g.fillStyle = '#ffe9a8';
    g.fillText(rankBadgeText(state), view.w - 18, 68);
    if (state.weather.raining) {
      g.textAlign = 'left';
      g.font = '16px sans-serif';
      g.fillText('🌧', 470, 42);
    }
    paintSatchel(g, state, view.w, view.h);
    // Objective line early on, and the pause hint.
    if (state.time < 14 && screen === SCREEN_PLAY) {
      g.textAlign = 'center';
      g.font = `bold 16px ${FONT}`;
      g.fillStyle = PALETTE.text;
      g.fillText('Gather wood & stone — build a campfire before dark.  [E] gather · [Space] attack · [5] torch · [6] trap', view.w / 2, 96);
    }
    // Toasts under the top bar.
    g.textAlign = 'center';
    g.font = `bold 15px ${FONT}`;
    let ty = 122;
    for (const toast of state.toasts) {
      g.globalAlpha = Math.min(1, toast.life);
      g.fillStyle = '#ffe9a8';
      g.fillText(toast.text, view.w / 2, ty);
      ty += 24;
    }
    g.globalAlpha = 1;
    g.textAlign = 'left';
    g.font = `12px ${FONT}`;
    g.fillStyle = 'rgba(255, 243, 214, 0.55)';
    g.fillText('WASD move · E gather · Space attack · 1 campfire · 2 fence · 3 spear · 5 torch · 6 trap · 4 eat · P pause · M mute', 16, view.h - 16);
  }

  // --- the screens over the game ---------------------------------------------
  function drawScreenOverlay(state, screen, time, best) {
    if (screen === SCREEN_TITLE) {
      ctx.fillStyle = 'rgba(8, 14, 10, 0.72)';
      ctx.fillRect(0, 0, view.w, view.h);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd75e';
      ctx.font = `bold 64px ${FONT}`;
      ctx.fillText('EMBER ISLE', view.w / 2, view.h / 2 - 96);
      ctx.fillStyle = PALETTE.text;
      ctx.font = `22px ${FONT}`;
      ctx.fillText('Survive the island. Mind the dark.', view.w / 2, view.h / 2 - 58);
      ctx.font = `16px ${FONT}`;
      ctx.fillStyle = PALETTE.textDim;
      ctx.fillText('Gather wood, stone and berries by day — sunpetal heals, if you find it in the sun.', view.w / 2, view.h / 2 - 18);
      ctx.fillText('Raise a campfire, a fence, a spear — a torch to carry, a trap for dawn.', view.w / 2, view.h / 2 + 8);
      ctx.fillText('When night falls the wisps come for you — firelight holds them back.', view.w / 2, view.h / 2 + 34);
      ctx.fillStyle = PALETTE.text;
      ctx.font = `bold 15px ${FONT}`;
      ctx.fillText('WASD move · E gather · Space attack · 1 campfire · 2 fence · 3 spear · 5 torch · 6 trap · 4 eat berry / herb', view.w / 2, view.h / 2 + 78);
      ctx.fillStyle = '#ffe9a8';
      ctx.font = `bold 20px ${FONT}`;
      const blink = Math.sin(time * 3) > -0.2;
      if (blink) ctx.fillText('— PRESS SPACE TO BEGIN —', view.w / 2, view.h / 2 + 126);
      if (best > 0) {
        ctx.fillStyle = PALETTE.textDim;
        ctx.font = `14px ${FONT}`;
        ctx.fillText(`Best: ${best} day${best === 1 ? '' : 's'} survived`, view.w / 2, view.h / 2 + 158);
      }
    } else if (screen === SCREEN_PAUSED) {
      ctx.fillStyle = 'rgba(8, 14, 10, 0.6)';
      ctx.fillRect(0, 0, view.w, view.h);
      ctx.textAlign = 'center';
      ctx.fillStyle = PALETTE.text;
      ctx.font = `bold 44px ${FONT}`;
      ctx.fillText('PAUSED', view.w / 2, view.h / 2);
      ctx.font = `16px ${FONT}`;
      ctx.fillText('Press P or Space to keep surviving', view.w / 2, view.h / 2 + 36);
    } else if (screen === SCREEN_OVER) {
      ctx.fillStyle = 'rgba(10, 6, 8, 0.78)';
      ctx.fillRect(0, 0, view.w, view.h);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff8ba0';
      ctx.font = `bold 48px ${FONT}`;
      ctx.fillText('THE ISLE CLAIMS YOU', view.w / 2, view.h / 2 - 70);
      ctx.fillStyle = PALETTE.text;
      ctx.font = `20px ${FONT}`;
      ctx.fillText(state.overReason, view.w / 2, view.h / 2 - 28);
      ctx.font = `17px ${FONT}`;
      ctx.fillStyle = PALETTE.textDim;
      ctx.fillText(`Days survived: ${state.day - 1}   ·   Wisps banished: ${state.kills}   ·   Traps sprung: ${state.trapped}   ·   Gathered: ${state.gathered}   ·   Score: ${state.score}`, view.w / 2, view.h / 2 + 12);
      ctx.fillStyle = '#ffe9a8';
      ctx.font = `bold 18px ${FONT}`;
      ctx.fillText('Press R to try again', view.w / 2, view.h / 2 + 56);
    }
  }

  function draw(state, screen, ui, best) {
    const time = state.time;
    if (terrain === null || terrainSeed !== state.seed) buildTerrain(state);
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.clearRect(0, 0, view.w, view.h);
    const p = state.player;
    // The camera follows the castaway, leans toward the nearest threat so
    // the danger is on screen before it arrives, and shudders on a hit.
    let leanX = 0;
    let leanY = 0;
    if (screen === SCREEN_PLAY) {
      const threat = nearestThreat(state, FEEL.threatLeanRange);
      if (threat) {
        const dx = threat.x - p.x;
        const dy = threat.y - p.y;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const strength = FEEL.threatLean * (1 - d / FEEL.threatLeanRange);
        leanX = (dx / d) * strength;
        leanY = (dy / d) * strength;
      }
    }
    const shakeMag = state.shake || 0;
    const shakeX = shakeMag * Math.sin(time * 127.1) * 0.9;
    const shakeY = shakeMag * Math.cos(time * 149.7) * 0.9;
    cam.x = clamp(p.x + leanX + shakeX, view.w / 2, WORLD.width - view.w / 2);
    cam.y = clamp(p.y + leanY + shakeY, view.h / 2, WORLD.height - view.h / 2);
    const ox = view.w / 2 - cam.x;
    const oy = view.h / 2 - cam.y;

    const eyeSpots = drawWorldLayer(state, time, ox, oy);
    drawLightingLayer(state, ox, oy);
    // Creature eyes shine through the dark — and in daylight too.
    drawEyeSpots(eyeSpots, ox, oy);
    drawFogLayer(ctx, view.w, view.h, time, fogLevel(state));
    if (state.weather.raining && screen !== SCREEN_TITLE) drawRainfall(ctx, view.w, view.h, time);
    if (screen === SCREEN_PLAY) drawThreatMarkers(state, ox, oy);
    drawVignette(ctx, view.w, view.h);

    if (screen !== SCREEN_TITLE) paintHud(ctx, state, screen, time);
    drawScreenOverlay(state, screen, time, best);
  }

  return { draw, resize, get view() { return view; } };
}
