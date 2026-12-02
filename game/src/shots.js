// TURBO APEX GP — deterministic screenshot scenes.
// No timers, no animation, no randomness outside the world's seeded rng:
// the same seed always renders the same frame.

import { CONFIG } from './config.js';
import { createWorld, spawnConfetti } from './world.js';

function place(car, track, s, lateral, speed) {
  const L = track.length;
  let w = s % L;
  if (w < 0) w += L;
  const idx = Math.round(w / track.spacing) % track.N;
  const smp = track.samples[idx];
  car.x = smp.x + smp.nx * lateral;
  car.y = smp.y + smp.ny * lateral;
  car.angle = smp.ang;
  car.s = smp.s;
  car.lastS = smp.s;
  car.offset = lateral;
  car.speed = speed;
}

function sampleAtS(track, s) {
  const L = track.length;
  let w = s % L;
  if (w < 0) w += L;
  return track.samples[Math.round(w / track.spacing) % track.N];
}

export function buildScene(name, seed) {
  const world = createWorld(seed);
  const track = world.track;
  const L = track.length;
  const player = world.cars[world.playerIndex];
  const [c0, c1, c2, c3, c5] = [0, 1, 2, 3, 5].map((i) => world.cars[i]);

  if (name === 'start') {
    world.mode = 'title';
    world.time = 0.4; // blink phase: the "PRESS ENTER" prompt is lit (bright half of its cycle)
    const anchor = sampleAtS(track, L - 70);
    return {
      world,
      cam: { x: anchor.x, y: anchor.y, heading: anchor.ang, zoom: CONFIG.titleScale },
      hud: null,
      overlay: 'title',
    };
  }

  if (name === 'play') {
    // Sharpest bend in the middle third of the lap.
    let sStar = 0.45 * L;
    let bestCurv = -1;
    for (const s of track.samples) {
      if (s.s >= 0.3 * L && s.s <= 0.6 * L && s.curv > bestCurv) {
        bestCurv = s.curv;
        sStar = s.s;
      }
    }
    place(player, track, sStar, -10, 171.2); // 171.2 * 1.25 = 214 km/h
    player.progress = L + sStar;
    player.lap = 2;
    player.bestLap = 52.08;
    player.lastLap = 53.4;
    place(c0, track, sStar + 95, 14, 176);
    c0.progress = L + sStar + 95;
    c0.lap = 2;
    place(c1, track, sStar + 205, -18, 174);
    c1.progress = L + sStar + 205;
    c1.lap = 2;
    place(c2, track, sStar - 135, 20, 168);
    c2.progress = L + sStar - 135;
    c2.lap = 2;
    place(c3, track, 0.16 * L, -8, 150);
    c3.progress = 0.16 * L;
    c3.lap = 1;
    place(c5, track, 0.58 * L, 10, 152);
    c5.progress = 0.58 * L;
    c5.lap = 1;
    player.position = 3;
    c0.position = 2;
    c1.position = 1;
    c2.position = 4;
    c3.position = 6;
    c5.position = 5;
    // Dust kicked up behind the player's wheels.
    for (let i = 0; i < 10; i++) {
      const back = player.angle + Math.PI;
      const d = 18 + i * 7;
      world.particles.push({
        type: 'dust',
        x: player.x + Math.cos(back) * d + (world.rng() - 0.5) * 18,
        y: player.y + Math.sin(back) * d + (world.rng() - 0.5) * 18,
        vx: (world.rng() - 0.5) * 30,
        vy: (world.rng() - 0.5) * 30,
        life: 0.4 + world.rng() * 0.5,
        maxLife: 1.0,
        size: 5 + world.rng() * 6,
      });
    }
    world.mode = 'racing';
    world.raceTime = 101.27;
    return {
      world,
      cam: {
        x: player.x + Math.cos(player.angle) * 58,
        y: player.y + Math.sin(player.angle) * 58,
        heading: player.angle,
        zoom: CONFIG.displayScale,
      },
      hud: { lap: 2, laps: 3, time: 101.27, best: 52.08, position: 3, total: 6, speedKmh: 214 },
      overlay: 'none',
    };
  }

  // 'end' — results over the finish straight.
  place(player, track, 120, -6, 150);
  player.progress = 3 * L + 120;
  player.lap = 4;
  player.bestLap = 52.08;
  place(c2, track, 235, 12, 155);
  c2.progress = 3 * L + 235;
  place(c0, track, L - 60, -16, 160);
  c0.progress = 3 * L - 60;
  place(c1, track, L - 320, 18, 158);
  c1.progress = 3 * L - 320;
  place(c3, track, L - 700, -12, 148);
  c3.progress = 3 * L - 700;
  place(c5, track, L - 480, 6, 150);
  c5.progress = 3 * L - 480;
  player.position = 2;
  c2.position = 1;
  c0.position = 3;
  c5.position = 4;
  c1.position = 5;
  c3.position = 6;
  world.results = [
    { pos: 1, car: c2, number: 3, color: c2.color, isPlayer: false, time: 166.9, best: 51.87 },
    { pos: 2, car: player, number: 6, color: player.color, isPlayer: true, time: 167.31, best: 52.08 },
    { pos: 3, car: c0, number: 1, color: c0.color, isPlayer: false, time: 169.02, best: 52.66 },
    { pos: 4, car: c5, number: 5, color: c5.color, isPlayer: false, time: 172.44, best: 53.91 },
    { pos: 5, car: c1, number: 2, color: c1.color, isPlayer: false, time: 175.1, best: 54.37 },
    { pos: 6, car: c3, number: 4, color: c3.color, isPlayer: false, time: 178.73, best: 55.02 },
  ];
  world.mode = 'finished';
  world.raceTime = 167.31;
  spawnConfetti(world, player.x, player.y, 70);
  spawnConfetti(world, c2.x, c2.y, 40);
  for (const p of world.particles) {
    p.x += p.vx * 0.5;
    p.y += p.vy * 0.5;
  }
  const anchor = sampleAtS(track, 40);
  return {
    world,
    cam: { x: anchor.x, y: anchor.y, heading: anchor.ang, zoom: 1.35 },
    hud: null,
    overlay: 'results',
  };
}
