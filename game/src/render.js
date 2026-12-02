// TURBO APEX GP — all drawing. Canvas 2D, ES module.
// Only the canvas context is touched; every number comes from world/CONFIG.

import { CONFIG } from './config.js';

const TAU = Math.PI * 2;

export function formatTime(sec) {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '--:--.---';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  const whole = Math.floor(s);
  const ms = Math.floor((s - whole) * 1000);
  return `${m}:${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(ctx, x, y, w, h) {
  roundRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = 'rgba(5,10,16,0.62)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

// ---------- world ----------

export function renderWorld(ctx, world, cam) {
  const { WIDTH, HEIGHT } = CONFIG;
  const zoom = cam.zoom;
  ctx.save();
  ctx.translate(WIDTH / 2, HEIGHT / 2);
  ctx.scale(zoom, zoom);
  ctx.rotate(-Math.PI / 2 - cam.heading);
  ctx.translate(-cam.x, -cam.y);

  const viewR = Math.hypot(WIDTH / 2, HEIGHT / 2) / zoom + 220;
  const track = world.track;
  const hw = track.halfWidth;

  // Grass base + mow patches + noise dots (only what is near the view).
  ctx.fillStyle = CONFIG.colors.grass;
  ctx.fillRect(cam.x - viewR, cam.y - viewR, viewR * 2, viewR * 2);
  for (const b of world.grassBlobs) {
    const dx = b.x - cam.x;
    const dy = b.y - cam.y;
    if (dx * dx + dy * dy > (viewR + 300) * (viewR + 300)) continue;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.rot);
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = b.light ? CONFIG.colors.grassLight : CONFIG.colors.grassDark;
    ctx.beginPath();
    ctx.ellipse(0, 0, b.rx, b.ry, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(0,0,0,1)';
  for (const d of world.grassDots) {
    const dx = d.x - cam.x;
    const dy = d.y - cam.y;
    if (dx * dx + dy * dy > viewR * viewR) continue;
    ctx.globalAlpha = d.a;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Road: collect visible runs of consecutive samples (no chords across the map).
  const N = track.N;
  const samples = track.samples;
  const visible = new Array(N).fill(false);
  for (let i = 0; i < N; i++) {
    const dx = samples[i].x - cam.x;
    const dy = samples[i].y - cam.y;
    visible[i] = dx * dx + dy * dy < viewR * viewR;
  }
  const runs = [];
  let runStart = -1;
  for (let i = 0; i <= N; i++) {
    const v = i < N && visible[i];
    if (v && runStart < 0) runStart = i;
    if (!v && runStart >= 0) {
      runs.push([runStart, i - 1]);
      runStart = -1;
    }
  }
  // Kerbs: alternating red/white groups of 6 samples along each visible run.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  for (const [a, b] of runs) {
    for (let g = a; g <= b; g += 6) {
      const end = Math.min(g + 6, b + 1);
      ctx.beginPath();
      ctx.moveTo(samples[g].x, samples[g].y);
      for (let i = g + 1; i < end; i++) ctx.lineTo(samples[i].x, samples[i].y);
      ctx.strokeStyle = Math.floor(g / 6) % 2 === 0 ? CONFIG.colors.kerbRed : CONFIG.colors.kerbWhite;
      ctx.lineWidth = 2 * hw + 14;
      ctx.stroke();
    }
  }
  // Asphalt.
  for (const [a, b] of runs) {
    ctx.beginPath();
    ctx.moveTo(samples[a].x, samples[a].y);
    for (let i = a + 1; i <= b; i++) ctx.lineTo(samples[i].x, samples[i].y);
    ctx.strokeStyle = CONFIG.colors.asphalt;
    ctx.lineWidth = 2 * hw;
    ctx.stroke();
  }
  // Edge lines + dashed center line.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < N; i++) {
      if (!visible[i]) {
        started = false;
        continue;
      }
      const s = samples[i];
      const px = s.x + s.nx * side * (hw - 4);
      const py = s.y + s.ny * side * (hw - 4);
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.beginPath();
  let started = false;
  for (let i = 0; i < N; i++) {
    if (!visible[i]) {
      started = false;
      continue;
    }
    if (!started) {
      ctx.moveTo(samples[i].x, samples[i].y);
      started = true;
    } else ctx.lineTo(samples[i].x, samples[i].y);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 3;
  ctx.setLineDash([26, 34]);
  ctx.stroke();
  ctx.setLineDash([]);

  drawFinishLine(ctx, track);
  for (const car of world.cars) drawCar(ctx, car);
  drawParticles(ctx, world);

  ctx.restore();

  // Vignette in screen space.
  const grad = ctx.createRadialGradient(640, 400, 320, 640, 400, 760);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

function drawFinishLine(ctx, track) {
  const s0 = track.samples[0];
  const hw = track.halfWidth;
  const sqW = (2 * hw) / 10;
  const sqD = 7;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 10; c++) {
      const along = (r - 1) * sqD;
      const across = -hw + (c + 0.5) * sqW;
      const px = s0.x + s0.tx * along + s0.nx * across;
      const py = s0.y + s0.ty * along + s0.ny * across;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(s0.ang);
      ctx.fillStyle = (r + c) % 2 === 0 ? '#0f172a' : '#f8fafc';
      ctx.fillRect(-sqW / 2, -sqD / 2, sqW, sqD);
      ctx.restore();
    }
  }
  // Gantry: two posts + a banner across the track at the line.
  const postL = hw + 16;
  for (const side of [-1, 1]) {
    const px = s0.x + s0.nx * side * postL;
    const py = s0.y + s0.ny * side * postL;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(s0.ang);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-4, -8, 8, 16);
    ctx.restore();
  }
  ctx.save();
  ctx.translate(s0.x, s0.y);
  let ang = s0.ang;
  if (Math.cos(ang) < 0) ang += Math.PI;
  ctx.rotate(ang);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-postL, -9, postL * 2, 18);
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 2;
  ctx.strokeRect(-postL, -9, postL * 2, 18);
  ctx.fillStyle = '#e2f5ff';
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TURBO APEX GP', 0, 1);
  ctx.restore();
}

function drawCar(ctx, car) {
  ctx.save();
  ctx.translate(car.x, car.y);
  // Soft shadow (world space, slight offset).
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath();
  ctx.ellipse(2, 3, 24, 13, 0, 0, TAU);
  ctx.fill();
  ctx.rotate(car.angle);
  if (car.isPlayer) {
    ctx.shadowColor = 'rgba(34,211,238,0.9)';
    ctx.shadowBlur = 18;
  }
  // Wheels.
  ctx.fillStyle = '#0b0f14';
  for (const [wx, wy] of [[14, -13], [14, 13], [-14, -13], [-14, 13]]) {
    roundRect(ctx, wx - 5.5, wy - 3, 11, 6, 2);
    ctx.fill();
  }
  // Body with a tapered nose.
  ctx.shadowBlur = 0;
  ctx.fillStyle = car.color;
  ctx.beginPath();
  ctx.moveTo(-23, -10);
  ctx.lineTo(14, -12);
  ctx.quadraticCurveTo(23, -10, 23, 0);
  ctx.quadraticCurveTo(23, 10, 14, 12);
  ctx.lineTo(-23, 10);
  ctx.quadraticCurveTo(-25, 0, -23, -10);
  ctx.closePath();
  ctx.fill();
  // Racing stripe (dark on the white car, white otherwise).
  const stripe = car.color === '#f8fafc' ? 'rgba(15,23,42,0.85)' : 'rgba(255,255,255,0.85)';
  ctx.fillStyle = stripe;
  ctx.fillRect(-23, -3, 46, 6);
  // Rear wing + front wing.
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(-25, -13, 5, 26);
  ctx.fillRect(20, -11, 4, 22);
  // Cockpit + visor.
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.ellipse(-2, 0, 9, 6.5, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(148,197,255,0.75)';
  ctx.beginPath();
  ctx.ellipse(2, 0, 4.5, 5, 0, 0, TAU);
  ctx.fill();
  // Number roundel.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-11, 0, 6.5, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 9px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(car.number), -11, 0.5);
  ctx.restore();
  // Player marker: white triangle above the car (world space).
  if (car.isPlayer) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(car.x - 9, car.y - 48);
    ctx.lineTo(car.x + 9, car.y - 48);
    ctx.lineTo(car.x, car.y - 34);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = 'rgba(2,6,12,0.8)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
}

function drawParticles(ctx, world) {
  for (const p of world.particles) {
    const t = Math.max(0, p.life / p.maxLife);
    if (p.type === 'dust') {
      ctx.fillStyle = `rgba(194,178,150,${(t * 0.5).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1.6 - t), 0, TAU);
      ctx.fill();
    } else if (p.type === 'spark') {
      ctx.fillStyle = `rgba(255,240,170,${t.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * t + 0.5, 0, TAU);
      ctx.fill();
    } else if (p.type === 'confetti') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot || 0);
      ctx.globalAlpha = Math.min(1, t * 1.5);
      ctx.fillStyle = p.color || '#f59e0b';
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    }
  }
  ctx.globalAlpha = 1;
}

// ---------- HUD ----------

export function renderHUD(ctx, world, hud) {
  ctx.textBaseline = 'alphabetic';
  // Top-left: LAP.
  panel(ctx, 24, 24, 210, 86);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#67e8f9';
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.fillText('LAP', 44, 50);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 38px "Arial Black", Arial, sans-serif';
  ctx.fillText(`${hud.lap}/${hud.laps}`, 44, 92);
  // Top-right: TIME / BEST.
  panel(ctx, 1006, 24, 250, 86);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 14px Arial, sans-serif';
  ctx.fillText('TIME', 1136, 50);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px Arial, sans-serif';
  ctx.fillText(formatTime(hud.time), 1236, 54);
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 14px Arial, sans-serif';
  ctx.fillText('BEST', 1136, 84);
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 20px Arial, sans-serif';
  ctx.fillText(formatTime(hud.best), 1236, 88);
  // Minimap, top-center.
  drawMinimap(ctx, world);
  // Bottom-left: POSITION.
  panel(ctx, 24, 690, 190, 86);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#67e8f9';
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.fillText('POSITION', 44, 716);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 54px "Arial Black", Arial, sans-serif';
  const pText = `P${hud.position}`;
  ctx.fillText(pText, 44, 766);
  const pWidth = ctx.measureText(pText).width;
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 26px Arial, sans-serif';
  ctx.fillText(`/${hud.total}`, 44 + pWidth + 8, 766);
  // Bottom-right: SPEED.
  panel(ctx, 1006, 690, 250, 86);
  ctx.textAlign = 'right';
  const barW = 210;
  const frac = Math.max(0, Math.min(1, hud.speedKmh / 331));
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(1026, 706, barW, 10);
  const grad = ctx.createLinearGradient(1026, 0, 1026 + barW, 0);
  grad.addColorStop(0, '#22d3ee');
  grad.addColorStop(0.6, '#f59e0b');
  grad.addColorStop(1, '#ef4444');
  ctx.fillStyle = grad;
  ctx.fillRect(1026, 706, barW * frac, 10);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 58px "Arial Black", Arial, sans-serif';
  ctx.fillText(String(hud.speedKmh), 1236, 766);
  ctx.fillStyle = '#67e8f9';
  ctx.font = 'bold 18px Arial, sans-serif';
  ctx.fillText('km/h', 1236, 724 - 14);
  // Countdown / flashes (read world directly).
  ctx.textAlign = 'center';
  if (world.mode === 'countdown') {
    const n = Math.max(1, Math.min(3, Math.ceil(world.countdown / 0.7)));
    ctx.fillStyle = 'rgba(2,6,12,0.75)';
    ctx.font = 'bold 20px Arial, sans-serif';
    ctx.fillText('GET READY', 640, 300);
    ctx.font = '900 120px "Arial Black", Arial, sans-serif';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(2,6,12,0.9)';
    ctx.strokeText(String(n), 640, 420);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(n), 640, 420);
  } else if (world.goFlash > 0) {
    ctx.font = '900 92px "Arial Black", Arial, sans-serif';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(2,6,12,0.9)';
    ctx.strokeText('GO!', 640, 400);
    ctx.fillStyle = '#22c55e';
    ctx.fillText('GO!', 640, 400);
  } else if (world.finalLapFlash > 0) {
    ctx.font = '900 64px "Arial Black", Arial, sans-serif';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(2,6,12,0.9)';
    ctx.strokeText('FINAL LAP', 640, 280);
    ctx.fillStyle = '#fbbf24';
    ctx.fillText('FINAL LAP', 640, 280);
  }
}

function drawMinimap(ctx, world) {
  const x0 = 515;
  const y0 = 24;
  const w = 250;
  const h = 172;
  panel(ctx, x0, y0, w, h);
  ctx.fillStyle = '#67e8f9';
  ctx.font = 'bold 13px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('CIRCUIT', x0 + 14, y0 + 22);
  if (!world._mmBounds) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const s of world.track.samples) {
      minX = Math.min(minX, s.x);
      maxX = Math.max(maxX, s.x);
      minY = Math.min(minY, s.y);
      maxY = Math.max(maxY, s.y);
    }
    world._mmBounds = { minX, maxX, minY, maxY };
  }
  const b = world._mmBounds;
  const pad = 16;
  const sc = Math.min((w - pad * 2) / (b.maxX - b.minX), (h - 30 - pad) / (b.maxY - b.minY));
  const ox = x0 + pad + ((w - pad * 2) - (b.maxX - b.minX) * sc) / 2;
  const oy = y0 + 26 + ((h - 30 - pad) - (b.maxY - b.minY) * sc) / 2;
  const mx = (x) => ox + (x - b.minX) * sc;
  const my = (y) => oy + (y - b.minY) * sc;
  ctx.beginPath();
  world.track.samples.forEach((s, i) => {
    if (i === 0) ctx.moveTo(mx(s.x), my(s.y));
    else ctx.lineTo(mx(s.x), my(s.y));
  });
  ctx.closePath();
  ctx.strokeStyle = '#9aa7b8';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.strokeStyle = '#454c59';
  ctx.lineWidth = 3;
  ctx.stroke();
  // Finish tick at s=0.
  const f = world.track.samples[0];
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(mx(f.x) - 3, my(f.y) - 3, 6, 6);
  // Car dots by progress.
  const L = world.track.length;
  for (const car of world.cars) {
    const sw = ((car.progress % L) + L) % L;
    const idx = Math.round(sw / world.track.spacing) % world.track.N;
    const s = world.track.samples[idx];
    const px = mx(s.x);
    const py = my(s.y);
    ctx.beginPath();
    ctx.arc(px, py, car.isPlayer ? 5.5 : 4, 0, TAU);
    ctx.fillStyle = car.color;
    ctx.fill();
    ctx.strokeStyle = car.isPlayer ? '#ffffff' : 'rgba(2,6,12,0.7)';
    ctx.lineWidth = car.isPlayer ? 2 : 1;
    ctx.stroke();
  }
}

// ---------- title / results overlays ----------

export function renderTitle(ctx, world) {
  ctx.fillStyle = 'rgba(3,6,10,0.42)';
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
  ctx.textAlign = 'center';
  const grad = ctx.createLinearGradient(240, 0, 1040, 0);
  grad.addColorStop(0, '#67e8f9');
  grad.addColorStop(0.5, '#ffffff');
  grad.addColorStop(1, '#67e8f9');
  ctx.font = 'italic 900 84px "Arial Black", Arial, sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(2,6,12,0.9)';
  ctx.strokeText('TURBO APEX GP', 640, 210);
  ctx.fillStyle = grad;
  ctx.fillText('TURBO APEX GP', 640, 210);
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 24px Arial, sans-serif';
  ctx.fillText('3 LAPS · 6 RACERS · ONE TROPHY', 640, 262);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '20px Arial, sans-serif';
  ctx.fillText('↑ ↓ ← → / WASD — DRIVE      P — PAUSE      R — RESTART', 640, 640);
  const blink = Math.floor(world.time * 1.6) % 2 === 0;
  ctx.globalAlpha = blink ? 1 : 0.25;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px Arial, sans-serif';
  ctx.fillText('PRESS ENTER OR CLICK TO RACE', 640, 700);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#94a3b8';
  ctx.font = '14px Arial, sans-serif';
  ctx.fillText('A top-down grand prix · built with canvas 2D', 640, 760);
}

export function renderResults(ctx, world) {
  if (!world.results) return;
  ctx.fillStyle = 'rgba(3,6,10,0.55)';
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
  const px = 340;
  const py = 150;
  const pw = 600;
  const ph = 500;
  roundRect(ctx, px, py, pw, ph, 16);
  ctx.fillStyle = 'rgba(6,12,20,0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(34,211,238,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Checkered strip across the panel top.
  ctx.save();
  roundRect(ctx, px, py, pw, ph, 16);
  ctx.clip();
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 38; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#0f172a' : '#f8fafc';
      ctx.fillRect(px + c * 16, py + r * 16, 16, 16);
    }
  }
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 54px "Arial Black", Arial, sans-serif';
  ctx.fillText('FINISH!', 640, 258);
  const playerRow = world.results.find((r) => r.isPlayer);
  if (playerRow) {
    ctx.fillStyle = CONFIG.colors.player;
    ctx.font = 'bold 30px Arial, sans-serif';
    ctx.fillText(`YOU FINISHED P${playerRow.pos}`, 640, 306);
  }
  // Standings table.
  const rowY0 = 340;
  const rowH = 44;
  ctx.textAlign = 'left';
  world.results.forEach((row, i) => {
    const y = rowY0 + i * rowH;
    if (row.isPlayer) {
      ctx.fillStyle = 'rgba(34,211,238,0.16)';
      roundRect(ctx, px + 16, y - 26, pw - 32, rowH - 6, 8);
      ctx.fill();
    }
    ctx.fillStyle = row.isPlayer ? '#ffffff' : '#cbd5e1';
    ctx.font = 'bold 22px Arial, sans-serif';
    ctx.fillText(`P${row.pos}`, px + 36, y);
    ctx.fillStyle = row.color;
    roundRect(ctx, px + 96, y - 20, 26, 16, 4);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(row.number), px + 109, y - 7);
    ctx.textAlign = 'left';
    ctx.fillStyle = row.isPlayer ? '#ffffff' : '#cbd5e1';
    ctx.font = row.isPlayer ? 'bold 22px Arial, sans-serif' : '22px Arial, sans-serif';
    ctx.fillText(row.isPlayer ? 'YOU' : `CAR #${row.number}`, px + 140, y);
    ctx.textAlign = 'right';
    ctx.font = '20px Arial, sans-serif';
    ctx.fillText(formatTime(row.time), px + pw - 140, y);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '16px Arial, sans-serif';
    ctx.fillText(row.best === Infinity ? '—' : formatTime(row.best), px + pw - 36, y);
    ctx.textAlign = 'left';
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 20px Arial, sans-serif';
  ctx.fillText('PRESS R TO RACE AGAIN', 640, py + ph - 28);
}
