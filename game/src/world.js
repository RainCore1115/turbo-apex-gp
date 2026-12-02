// TURBO APEX GP — pure race logic, no DOM.
// Track (closed Catmull-Rom spline, arc-length resampled), car physics,
// AI drivers, collisions, laps/standings and particles.

import { CONFIG } from './config.js';
import { mulberry32, rngRange } from './random.js';

const TAU = Math.PI * 2;

// ---------- track construction ----------

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function buildTrack() {
  const pts = CONFIG.controlPoints;
  const n = pts.length;
  // Dense polyline first, then walk it at a fixed arc-length step.
  const dense = [];
  const SUB = 24;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let k = 0; k < SUB; k++) {
      dense.push(catmullRom(p0, p1, p2, p3, k / SUB));
    }
  }
  // Cumulative length of the dense polyline.
  const cum = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1];
    const b = dense[i % dense.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[dense.length];
  const spacing = 8;
  const N = Math.max(64, Math.round(total / spacing));
  const step = total / N;
  const samples = [];
  let seg = 0;
  for (let i = 0; i < N; i++) {
    const target = i * step;
    while (seg < dense.length - 1 && cum[seg + 1] < target) seg++;
    const a = dense[seg];
    const b = dense[(seg + 1) % dense.length];
    const segLen = cum[seg + 1] - cum[seg] || 1;
    const f = (target - cum[seg]) / segLen;
    samples.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, s: target });
  }
  // Tangents, normals, curvature (smoothed over neighbours).
  for (let i = 0; i < N; i++) {
    const prev = samples[(i - 1 + N) % N];
    const next = samples[(i + 1) % N];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    const s = samples[i];
    s.tx = tx / len;
    s.ty = ty / len;
    s.nx = -s.ty;
    s.ny = s.tx;
    s.ang = Math.atan2(s.ty, s.tx);
  }
  for (let i = 0; i < N; i++) {
    const prev = samples[(i - 1 + N) % N];
    const next = samples[(i + 1) % N];
    let d = next.ang - prev.ang;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    samples[i].curv = Math.abs(d) / (2 * step);
  }
  // Light smoothing pass on curvature so AI braking is not twitchy.
  const raw = samples.map((s) => s.curv);
  for (let i = 0; i < N; i++) {
    samples[i].curv = (raw[(i - 1 + N) % N] + raw[i] * 2 + raw[(i + 1) % N]) / 4;
  }
  return { samples, length: total, halfWidth: CONFIG.halfWidth, spacing: step, N };
}

// Nearest centerline sample for a point; returns { index, s, offset }.
export function project(track, x, y) {
  let best = 0;
  let bestD = Infinity;
  const { samples, N } = track;
  for (let i = 0; i < N; i++) {
    const dx = x - samples[i].x;
    const dy = y - samples[i].y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  const smp = samples[best];
  const offset = (x - smp.x) * smp.nx + (y - smp.y) * smp.ny;
  return { index: best, s: smp.s, offset };
}

function sampleAt(track, s) {
  const L = track.length;
  let w = s % L;
  if (w < 0) w += L;
  const idx = Math.round(w / track.spacing) % track.N;
  return track.samples[idx];
}

// ---------- world creation ----------

function makeCar(world, index, isPlayer, color, number, slot) {
  const L = world.track.length;
  const s = L - 35 - 30 * slot; // grid slots, 30 apart, first 35 behind the line
  const lateral = slot % 2 === 0 ? -26 : 26;
  const smp = sampleAt(world.track, s);
  return {
    index,
    isPlayer,
    color,
    number,
    x: smp.x + smp.nx * lateral,
    y: smp.y + smp.ny * lateral,
    angle: smp.ang,
    speed: 0,
    s: smp.s,
    lastS: smp.s,
    progress: smp.s - L,
    lap: 1,
    lapStart: 0,
    lastLap: Infinity,
    bestLap: Infinity,
    offset: lateral,
    offTrack: false,
    position: slot + 1,
    finished: false,
    finishTime: Infinity,
    // AI personality (player ignores these).
    skill: 0,
    laneBase: 0,
    lanePhase: 0,
    laneFreq: 0,
  };
}

export function createWorld(seed = 1) {
  const rng = mulberry32(seed);
  const track = buildTrack();
  const world = {
    seed,
    rng,
    track,
    mode: 'title',
    time: 0,
    raceTime: 0,
    countdown: 2.1,
    goFlash: 0,
    finalLapFlash: 0,
    playerIndex: 4,
    cars: [],
    particles: [],
    results: null,
    grassBlobs: [],
    grassDots: [],
  };
  // Mow patches + noise dots across the whole track bounding box.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of CONFIG.controlPoints) {
    minX = Math.min(minX, p[0]);
    maxX = Math.max(maxX, p[0]);
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
  }
  for (let i = 0; i < 110; i++) {
    world.grassBlobs.push({
      x: rngRange(rng, minX - 260, maxX + 260),
      y: rngRange(rng, minY - 260, maxY + 260),
      rx: rngRange(rng, 60, 260),
      ry: rngRange(rng, 40, 180),
      rot: rngRange(rng, 0, Math.PI),
      light: rng() < 0.5,
    });
  }
  for (let i = 0; i < 500; i++) {
    world.grassDots.push({
      x: rngRange(rng, minX - 260, maxX + 260),
      y: rngRange(rng, minY - 260, maxY + 260),
      r: rngRange(rng, 2, 5),
      a: rngRange(rng, 0.08, 0.2),
    });
  }
  // Six cars on the grid; player is index 4 (slot 5, P5 — a chase from mid-pack).
  for (let i = 0; i < 6; i++) {
    const isPlayer = i === world.playerIndex;
    const color = isPlayer ? CONFIG.colors.player : CONFIG.colors.ai[i < 4 ? i : 4];
    const number = isPlayer ? 6 : i < 4 ? i + 1 : 5;
    const car = makeCar(world, i, isPlayer, color, number, i);
    if (!isPlayer) {
      car.skill = 0.9 + rng() * 0.085;
      car.laneBase = (rng() * 2 - 1) * 30;
      car.lanePhase = rng() * TAU;
      car.laneFreq = rngRange(rng, 0.05, 0.14);
    }
    world.cars.push(car);
  }
  return world;
}

// ---------- particles ----------

function addParticle(world, p) {
  if (world.particles.length > 500) world.particles.shift();
  world.particles.push(p);
}

export function spawnConfetti(world, x, y, count) {
  const palette = ['#22d3ee', '#f59e0b', '#ef4444', '#a855f7', '#22c55e', '#f8fafc'];
  for (let i = 0; i < count; i++) {
    const a = world.rng() * TAU;
    const sp = rngRange(world.rng, 40, 190);
    addParticle(world, {
      type: 'confetti',
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - 60,
      life: rngRange(world.rng, 1.2, 2.4),
      maxLife: 2.4,
      size: rngRange(world.rng, 4, 8),
      rot: world.rng() * TAU,
      color: palette[Math.floor(world.rng() * palette.length)],
    });
  }
}

function spawnDust(world, car) {
  const back = car.angle + Math.PI;
  addParticle(world, {
    type: 'dust',
    x: car.x + Math.cos(back) * 20 + (world.rng() - 0.5) * 14,
    y: car.y + Math.sin(back) * 20 + (world.rng() - 0.5) * 14,
    vx: (world.rng() - 0.5) * 30,
    vy: (world.rng() - 0.5) * 30,
    life: rngRange(world.rng, 0.4, 0.9),
    maxLife: 1.0,
    size: rngRange(world.rng, 5, 11),
  });
}

function spawnSparks(world, x, y) {
  for (let i = 0; i < 6; i++) {
    const a = world.rng() * TAU;
    const sp = rngRange(world.rng, 60, 220);
    addParticle(world, {
      type: 'spark',
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: rngRange(world.rng, 0.15, 0.4),
      maxLife: 0.4,
      size: rngRange(world.rng, 2, 4),
    });
  }
}

function updateParticles(world, dt) {
  const ps = world.particles;
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i];
    p.life -= dt;
    if (p.life <= 0) {
      ps.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.type === 'confetti') {
      p.vy += 60 * dt;
      p.rot += dt * 6;
    } else {
      p.vx *= 1 - 1.6 * dt;
      p.vy *= 1 - 1.6 * dt;
    }
  }
}

// ---------- driving ----------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function angleDelta(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return d;
}

function stepPlayer(world, car, dt, input) {
  const P = CONFIG.physics;
  const steerIn = (input.left ? -1 : 0) + (input.right ? 1 : 0);
  const speedAbs = Math.abs(car.speed);
  // Steering needs motion, and bites less at very high speed.
  const turnRate = 2.9 * clamp(speedAbs / 70, 0, 1) * (1 - 0.45 * clamp(speedAbs / P.maxSpeed, 0, 1));
  car.angle += steerIn * turnRate * dt * (car.speed < 0 ? -1 : 1);
  if (input.up) {
    car.speed += P.accel * dt;
  } else if (input.down) {
    if (car.speed > 0.5) car.speed -= P.brake * dt;
    else car.speed -= P.accel * 0.55 * dt;
  }
  // Drag settles top speed at maxSpeed on road.
  car.speed -= car.speed * (P.accel / P.maxSpeed) * dt;
  if (!input.up && !input.down) car.speed -= car.speed * 0.35 * dt;
  if (car.speed < -P.reverseMax) car.speed = -P.reverseMax;
  if (car.speed > P.maxSpeed * 1.02) car.speed = P.maxSpeed * 1.02;
  car.x += Math.cos(car.angle) * car.speed * dt;
  car.y += Math.sin(car.angle) * car.speed * dt;
  if (car.offTrack && car.speed > P.offTrackCap) {
    car.speed -= (car.speed - P.offTrackCap) * 3 * dt;
    if (speedAbs > 40 && world.rng() < 0.6) spawnDust(world, car);
  }
}

function stepAI(world, car, dt) {
  const P = CONFIG.physics;
  const L = world.track.length;
  const lookahead = 70 + Math.abs(car.speed) * 0.8;
  const lane = car.laneBase + Math.sin(world.raceTime * car.laneFreq + car.lanePhase) * 18;
  const target = sampleAt(world.track, car.s + lookahead);
  const tx = target.x + target.nx * lane;
  const ty = target.y + target.ny * lane;
  // Slow for the corners ahead: scan curvature over the next stretch.
  let maxCurv = 0;
  const steps = 10;
  for (let i = 1; i <= steps; i++) {
    const s = sampleAt(world.track, car.s + (i * 260) / steps);
    if (s.curv > maxCurv) maxCurv = s.curv;
  }
  let cornerFactor = 1;
  if (maxCurv > 0.0035) cornerFactor = 0.6;
  else if (maxCurv > 0.002) cornerFactor = 0.8;
  const targetSpeed = P.maxSpeed * car.skill * cornerFactor;
  // Steer toward the target point.
  const desired = Math.atan2(ty - car.y, tx - car.x);
  const diff = angleDelta(car.angle, desired);
  const turnRate = 3.0 * clamp(Math.abs(car.speed) / 70, 0, 1);
  car.angle += clamp(diff, -turnRate * dt, turnRate * dt);
  if (car.speed < targetSpeed) car.speed += P.accel * 0.9 * dt;
  else car.speed -= P.brake * 0.8 * dt;
  car.x += Math.cos(car.angle) * car.speed * dt;
  car.y += Math.sin(car.angle) * car.speed * dt;
  if (car.offTrack && car.speed > P.offTrackCap) {
    car.speed -= (car.speed - P.offTrackCap) * 3 * dt;
  }
}

function resolveCollisions(world) {
  const cars = world.cars;
  const R = CONFIG.collisionRadius;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = R * 2;
      if (d >= min || d === 0) continue;
      const nx = dx / d;
      const ny = dy / d;
      const overlap = (min - d) / 2;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;
      // Only the car genuinely closing in loses speed.
      const vax = Math.cos(a.angle) * a.speed;
      const vay = Math.sin(a.angle) * a.speed;
      const vbx = Math.cos(b.angle) * b.speed;
      const vby = Math.sin(b.angle) * b.speed;
      const va = vax * nx + vay * ny;
      const vb = vbx * nx + vby * ny;
      if (va - vb > 5) {
        if (va > vb) a.speed *= 0.9;
        else if (vb > va) b.speed *= 0.9;
        spawnSparks(world, (a.x + b.x) / 2, (a.y + b.y) / 2);
      }
    }
  }
}

// ---------- laps, standings, results ----------

function refreshProgress(world, car) {
  const L = world.track.length;
  const proj = project(world.track, car.x, car.y);
  let ds = proj.s - car.lastS;
  if (ds < -L / 2) ds += L;
  else if (ds > L / 2) ds -= L;
  car.progress += ds;
  car.lastS = proj.s;
  car.s = proj.s;
  car.offset = proj.offset;
  car.offTrack = Math.abs(proj.offset) > world.track.halfWidth - 6;
  const lap = Math.max(1, Math.floor(car.progress / L) + 1);
  if (lap > car.lap) {
    car.lastLap = world.raceTime - car.lapStart;
    if (car.lastLap < car.bestLap) car.bestLap = car.lastLap;
    car.lapStart = world.raceTime;
    car.lap = lap;
    if (car.isPlayer && lap === CONFIG.laps) world.finalLapFlash = 2.0;
  }
  if (!car.finished && car.progress >= CONFIG.laps * L) {
    car.finished = true;
    car.finishTime = world.raceTime;
  }
}

function refreshStandings(world) {
  const order = [...world.cars].sort((a, b) => b.progress - a.progress);
  order.forEach((car, i) => {
    car.position = i + 1;
  });
}

function buildResults(world) {
  const L = world.track.length;
  const order = [...world.cars].sort((a, b) => b.progress - a.progress);
  return order.map((car, i) => ({
    pos: i + 1,
    car,
    number: car.number,
    color: car.color,
    isPlayer: car.isPlayer,
    time: car.finished
      ? car.finishTime
      : world.raceTime + Math.max(0, CONFIG.laps * L - car.progress) / Math.max(60, Math.abs(car.speed)),
    best: car.bestLap,
  }));
}

// ---------- main update ----------

export function update(world, dt, input) {
  world.time += dt;
  if (world.goFlash > 0) world.goFlash -= dt;
  if (world.finalLapFlash > 0) world.finalLapFlash -= dt;
  updateParticles(world, dt);

  if (world.mode === 'countdown') {
    world.countdown -= dt;
    if (world.countdown <= 0) {
      world.mode = 'racing';
      world.goFlash = 1.2;
    }
    return;
  }
  if (world.mode !== 'racing') return;

  world.raceTime += dt;
  const player = world.cars[world.playerIndex];
  stepPlayer(world, player, dt, input);
  for (const car of world.cars) {
    if (!car.isPlayer) stepAI(world, car, dt);
  }
  resolveCollisions(world);
  for (const car of world.cars) refreshProgress(world, car);
  refreshStandings(world);

  if (player.finished && world.mode === 'racing') {
    world.mode = 'finished';
    world.results = buildResults(world);
    spawnConfetti(world, player.x, player.y, 90);
  }
}
