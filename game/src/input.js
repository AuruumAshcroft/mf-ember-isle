// Keyboard and mouse state, read fresh every frame. Keys report both a held
// state (for movement) and a just-pressed edge (for one-shot actions), so a
// held key never fires gather or craft twice. Mouse clicks resolve to a world
// point the world uses for attack direction and for gathering by click.
// The pointer position is tracked on move as well as on press, so a click
// always aims where the cursor already is, not where it was a moment ago.

export const ACTION = {
  CONFIRM: 1,
  PAUSE: 2,
  CRAFT_FIRE: 4,
  CRAFT_FENCE: 8,
  CRAFT_SPEAR: 16,
  EAT: 32,
  ATTACK: 64,
  MUTE: 128,
  CRAFT_TORCH: 256,
  CRAFT_TRAP: 512,
};

const KEY_ACTIONS = {
  Space: ACTION.CONFIRM | ACTION.ATTACK,
  Enter: ACTION.CONFIRM,
  KeyR: ACTION.CONFIRM,
  KeyP: ACTION.PAUSE,
  Escape: ACTION.PAUSE,
  Digit1: ACTION.CRAFT_FIRE,
  Digit2: ACTION.CRAFT_FENCE,
  Digit3: ACTION.CRAFT_SPEAR,
  Digit4: ACTION.EAT,
  Digit5: ACTION.CRAFT_TORCH,
  Digit6: ACTION.CRAFT_TRAP,
  KeyM: ACTION.MUTE,
};

const SCROLL_KEYS = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

export function createInput(canvas) {
  const held = new Set();
  const pressed = new Set();
  const mouse = { x: 0, y: 0, clicked: false, down: false };

  function codeOf(e) {
    return e.code || e.key;
  }

  function trackPointer(e) {
    const rect = canvas.getBoundingClientRect();
    mouse.x = e.clientX - rect.left;
    mouse.y = e.clientY - rect.top;
  }

  window.addEventListener('keydown', (e) => {
    const code = codeOf(e);
    if (SCROLL_KEYS.includes(code)) e.preventDefault();
    if (!e.repeat) pressed.add(code);
    held.add(code);
  });
  window.addEventListener('keyup', (e) => {
    held.delete(codeOf(e));
  });
  window.addEventListener('blur', () => {
    held.clear();
  });
  canvas.addEventListener('pointermove', trackPointer);
  canvas.addEventListener('pointerdown', (e) => {
    trackPointer(e);
    mouse.down = true;
    mouse.clicked = true;
  });
  window.addEventListener('pointerup', () => {
    mouse.down = false;
  });

  function direction() {
    let x = 0;
    let y = 0;
    if (held.has('KeyA') || held.has('ArrowLeft')) x -= 1;
    if (held.has('KeyD') || held.has('ArrowRight')) x += 1;
    if (held.has('KeyW') || held.has('ArrowUp')) y -= 1;
    if (held.has('KeyS') || held.has('ArrowDown')) y += 1;
    if (x !== 0 && y !== 0) {
      const inv = 1 / Math.sqrt(2);
      x *= inv;
      y *= inv;
    }
    return { x, y };
  }

  // One frame's worth of one-shot actions. Reading clears the edges, so the
  // caller must call this exactly once per frame.
  function takeActions() {
    let flags = 0;
    for (const code of pressed) {
      const action = KEY_ACTIONS[code];
      if (action) flags |= action;
    }
    pressed.clear();
    if (mouse.clicked) {
      flags |= ACTION.ATTACK;
      mouse.clicked = false;
    }
    return flags;
  }

  function gatherHeld() {
    return held.has('KeyE');
  }

  // The aim angle from the centre of the screen toward the cursor: a click
  // attacks toward the click, and the player sits near the middle.
  function aimAngle(viewWidth, viewHeight) {
    return Math.atan2(mouse.y - viewHeight / 2, mouse.x - viewWidth / 2);
  }

  return {
    direction,
    takeActions,
    gatherHeld,
    aimAngle,
    mouse,
  };
}
