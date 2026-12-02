// Keyboard + pointer input. Poll with isDown(codes); consume edges with wasPressed(code).

const down = new Set();
const pressed = new Set();
let attached = false;

const PREVENT = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
]);

export function initInput(canvas) {
  if (attached) return;
  attached = true;
  window.addEventListener('keydown', (e) => {
    if (PREVENT.has(e.code)) e.preventDefault();
    if (!e.repeat) pressed.add(e.code);
    down.add(e.code);
  });
  window.addEventListener('keyup', (e) => {
    down.delete(e.code);
  });
  window.addEventListener('blur', () => {
    down.clear();
  });
  if (canvas) {
    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pressed.add('Pointer');
    });
  }
}

// True while any of the given codes is held.
export function isDown(codes) {
  for (const c of codes) {
    if (down.has(c)) return true;
  }
  return false;
}

// True once per physical press; consumes the edge.
export function wasPressed(code) {
  if (pressed.has(code)) {
    pressed.delete(code);
    return true;
  }
  return false;
}

export function clearPressed() {
  pressed.clear();
}
