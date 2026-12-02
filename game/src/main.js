// TURBO APEX GP — wiring: canvas sizing, fixed-step loop, camera, modes,
// screenshot scenes and the live window.__game snapshot.

import { CONFIG } from './config.js';
import { createWorld, update } from './world.js';
import { initInput, isDown, wasPressed } from './input.js';
import { renderWorld, renderHUD, renderTitle, renderResults } from './render.js';
import { buildScene } from './shots.js';

const TAU = Math.PI * 2;

function angleDelta(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return d;
}

function fitCanvas(canvas) {
  const scale = Math.min(window.innerWidth / CONFIG.WIDTH, window.innerHeight / CONFIG.HEIGHT);
  canvas.style.width = `${Math.floor(CONFIG.WIDTH * scale)}px`;
  canvas.style.height = `${Math.floor(CONFIG.HEIGHT * scale)}px`;
}

function snapshot(world, hud) {
  const player = world.cars[world.playerIndex];
  return {
    mode: world.mode,
    speedKmh: hud ? hud.speedKmh : Math.round(Math.abs(player.speed) * CONFIG.kmhScale),
    lap: hud ? hud.lap : player.lap,
    position: hud ? hud.position : player.position,
    player: { x: player.x, y: player.y, angle: player.angle, speed: player.speed },
    cars: world.cars.map((c) => ({ x: c.x, y: c.y, angle: c.angle })),
  };
}

function hudFor(world) {
  const player = world.cars[world.playerIndex];
  return {
    lap: Math.max(1, Math.min(CONFIG.laps, player.lap)),
    laps: CONFIG.laps,
    time: world.raceTime,
    best: player.bestLap === Infinity ? null : player.bestLap,
    position: player.position,
    total: world.cars.length,
    speedKmh: Math.round(Math.abs(player.speed) * CONFIG.kmhScale),
  };
}

function titleCamera(world) {
  const s = world.track.samples;
  const idx = Math.round((world.track.length - 160) / world.track.spacing) % world.track.N;
  const smp = s[idx];
  return {
    x: smp.x,
    y: smp.y,
    heading: smp.ang + Math.sin(world.time * 0.1) * 0.05,
    zoom: CONFIG.titleScale,
  };
}

function init() {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const statusEl = document.getElementById('status');
  initInput(canvas);
  fitCanvas(canvas);
  window.addEventListener('resize', () => fitCanvas(canvas));

  const params = new URLSearchParams(window.location.search);
  const shot = params.get('shot');
  const seed = parseInt(params.get('seed') || '1', 10) || 1;

  // ---- Screenshot mode: one deterministic frame, then stop. ----
  if (shot === 'start' || shot === 'play' || shot === 'end') {
    const scene = buildScene(shot, seed);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = CONFIG.WIDTH * dpr;
    canvas.height = CONFIG.HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderWorld(ctx, scene.world, scene.cam);
    if (scene.overlay === 'title') renderTitle(ctx, scene.world);
    else if (scene.overlay === 'results') renderResults(ctx, scene.world);
    else if (scene.hud) renderHUD(ctx, scene.world, scene.hud);
    window.__game = snapshot(scene.world, scene.hud);
    return;
  }

  // ---- Live mode. ----
  let world = createWorld(seed);
  let paused = false;
  let cam = titleCamera(world);
  let lastMode = world.mode;
  let lastTime = performance.now();
  let acc = 0;

  function startRace() {
    world.mode = 'countdown';
    world.countdown = 2.1;
  }

  function restartRace() {
    world = createWorld(seed);
    cam = titleCamera(world);
    startRace();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && (world.mode === 'racing' || world.mode === 'countdown')) {
      paused = true;
    }
  });

  function frame(now) {
    const frameDt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = CONFIG.WIDTH * dpr;
    canvas.height = CONFIG.HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const inputState = {
      up: isDown(['ArrowUp', 'KeyW']),
      down: isDown(['ArrowDown', 'KeyS']),
      left: isDown(['ArrowLeft', 'KeyA']),
      right: isDown(['ArrowRight', 'KeyD']),
    };

    if (world.mode === 'title') {
      if (wasPressed('Enter') || wasPressed('Space') || wasPressed('Pointer')) startRace();
    } else if (world.mode === 'countdown' || world.mode === 'racing') {
      if (wasPressed('KeyR')) restartRace();
      if (wasPressed('KeyP')) paused = !paused;
    } else if (world.mode === 'finished') {
      if (wasPressed('KeyR') || wasPressed('Enter') || wasPressed('Pointer')) restartRace();
    }

    if (!paused) {
      acc += frameDt;
      const step = 1 / 120;
      let steps = 0;
      while (acc >= step && steps < 12) {
        update(world, step, inputState);
        acc -= step;
        steps++;
      }
      if (steps === 12) acc = 0; // drop backlog rather than spiral into slow motion
    }

    // Camera.
    if (world.mode === 'title') {
      cam = titleCamera(world);
    } else {
      const player = world.cars[world.playerIndex];
      const tx = player.x + Math.cos(player.angle) * 58;
      const ty = player.y + Math.sin(player.angle) * 58;
      const kPos = 1 - Math.exp(-6 * frameDt);
      const kHead = 1 - Math.exp(-7 * frameDt);
      cam.x += (tx - cam.x) * kPos;
      cam.y += (ty - cam.y) * kPos;
      cam.heading += angleDelta(cam.heading, player.angle) * kHead;
      cam.zoom = CONFIG.displayScale;
    }

    renderWorld(ctx, world, cam);
    if (world.mode === 'title') renderTitle(ctx, world);
    else if (world.mode === 'finished') renderResults(ctx, world);
    else renderHUD(ctx, world, hudFor(world));

    if (paused) {
      ctx.fillStyle = 'rgba(3,6,10,0.55)';
      ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 64px "Arial Black", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('PAUSED', 640, 400);
      ctx.font = 'bold 20px Arial, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('Press P to resume', 640, 460);
    }

    if (world.mode !== lastMode) {
      lastMode = world.mode;
      if (statusEl) {
        statusEl.textContent =
          world.mode === 'title'
            ? 'Turbo Apex GP — title screen. Press Enter to race.'
            : world.mode === 'countdown'
              ? 'Turbo Apex GP — get ready.'
              : world.mode === 'racing'
                ? 'Turbo Apex GP — racing.'
                : 'Turbo Apex GP — race finished. Press R to race again.';
      }
    }
    window.__game = snapshot(world, world.mode === 'title' ? null : hudFor(world));
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

try {
  init();
} catch (err) {
  console.error(err);
}
