// Canvas HUD: compass ribbon, speed/altitude tapes, artificial horizon,
// minimap, fuel & hull gauges, objective marker and a cockpit dashboard.
import { clamp, lerp, wrapAngle, DEG } from './math3.js';
import { heightAt, WORLD_R } from './world.js';
import { currentObjective, objectivePoint, fmtTime, knots, feet } from './flight.js';

const INK = '#fdf6e3', SAFFRON = '#ffb340', PANEL = 'rgba(18,28,56,0.62)',
  PANEL_LINE = 'rgba(255,217,138,0.55)', RED = '#ff6a55', GREEN = '#5fd68a';

export function makeMinimap(course) {
  const S = 200, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  const cell = 4;
  for (let j = 0; j < S / cell; j++) for (let i = 0; i < S / cell; i++) {
    const x = ((i * cell) / S * 2 - 1) * WORLD_R, z = ((j * cell) / S * 2 - 1) * WORLD_R;
    const h = heightAt(course, x, z);
    ctx.fillStyle = h < 0 ? '#1d5f7e' : h < 4 ? '#eed9a4' : h < 45 ? '#5d9450'
      : h < 110 ? '#3c7038' : h < 170 ? '#8a7a68' : '#e8e2d4';
    ctx.fillRect(i * cell, j * cell, cell, cell);
  }
  const toMap = (x, z) => [(x / WORLD_R * 0.5 + 0.5) * S, (z / WORLD_R * 0.5 + 0.5) * S];
  const r = course.runway;
  ctx.strokeStyle = '#fff6e8'; ctx.lineWidth = 3;
  ctx.beginPath();
  const [ax, ay] = toMap(r.x - Math.sin(r.heading) * r.len / 2, r.z + Math.cos(r.heading) * r.len / 2);
  const [bx, by] = toMap(r.x + Math.sin(r.heading) * r.len / 2, r.z - Math.cos(r.heading) * r.len / 2);
  ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  ctx.fillStyle = '#ffd98a';
  for (const v of course.villages) { const [x, y] = toMap(v.x, v.z); ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill(); }
  return cv;
}

function panel(ctx, x, y, w, h, r = 12) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PANEL; ctx.fill();
  ctx.strokeStyle = PANEL_LINE; ctx.lineWidth = 1.2; ctx.stroke();
}
function text(ctx, str, x, y, size, color = INK, align = 'left', weight = 'bold') {
  ctx.font = `${weight} ${size}px Georgia, serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(10,16,38,0.55)';
  ctx.fillText(str, x + 1, y + 1.4);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

export function drawHud(ctx, W, H, state, view) {
  ctx.clearRect(0, 0, W, H);
  if (!state || view.screen === 'title') return;
  const cockpit = view.camera === 'cockpit';
  if (cockpit) drawCockpitFrame(ctx, W, H);
  drawCompass(ctx, W, state);
  drawObjectiveCard(ctx, state);
  drawScoreCard(ctx, W, state, view);
  if (cockpit) drawDashboard(ctx, W, H, state);
  else {
    drawSpeedTape(ctx, H, state);
    drawAltTape(ctx, W, H, state);
    drawHorizon(ctx, H, state);
  }
  drawMinimap(ctx, W, H, state, view);
  drawGauges(ctx, W, H, state, cockpit);
  drawMarker(ctx, W, H, state, view);
  drawCentre(ctx, W, H, state, cockpit);
  if (state.warning && Math.floor(state.time * 2.4) % 2 === 0)
    text(ctx, '⚠ ' + state.warning, W / 2, 86, 21, RED, 'center');
  if (state.autopilot) text(ctx, 'AUTOPILOT ASSIST ON — L to take back', W / 2, H - 26, 14, GREEN, 'center');
  else if (state.grounded && !state.airborneOnce)
    text(ctx, 'SHIFT throttle up · hold W to rotate at 55 kt · A/D bank · SPACE drop parcel',
      W / 2, H - 26, 15, '#ffe9b0', 'center');
  else if (state.time < 16 && !state.grounded)
    text(ctx, 'A/D bank to turn · W/S climb & descend · C camera · L autopilot · H help',
      W / 2, H - 26, 14, 'rgba(255,243,214,0.85)', 'center');
}

function drawCompass(ctx, W, state) {
  const w = Math.min(460, W * 0.44), x = W / 2 - w / 2, y = 14, h = 40;
  panel(ctx, x, y, w, h, 10);
  const heading = ((state.yaw / DEG) % 360 + 360) % 360;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 8); ctx.clip();
  const pxPerDeg = w / 120;
  for (let d = -70; d <= 70; d += 5) {
    const hd = Math.round((heading + d) / 5) * 5;
    const off = wrapAngle((hd - heading) * DEG) / DEG;
    const tx = W / 2 + off * pxPerDeg;
    const major = ((hd % 360) + 360) % 360;
    ctx.strokeStyle = 'rgba(253,246,227,0.75)'; ctx.lineWidth = major % 30 === 0 ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(tx, y + h - 8); ctx.lineTo(tx, y + h - (major % 30 === 0 ? 20 : 13)); ctx.stroke();
    if (major % 30 === 0) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[major] || String(major / 10).padStart(2, '0');
      text(ctx, label, tx, y + 13, major % 90 === 0 ? 17 : 12, major === 0 ? SAFFRON : INK, 'center');
    }
  }
  ctx.restore();
  ctx.fillStyle = SAFFRON;
  ctx.beginPath(); ctx.moveTo(W / 2 - 8, y + h + 1); ctx.lineTo(W / 2 + 8, y + h + 1); ctx.lineTo(W / 2, y + h - 9); ctx.fill();
  text(ctx, String(Math.round(heading)).padStart(3, '0') + '°', W / 2, y + h + 16, 14, '#ffe9b0', 'center');
}

function drawObjectiveCard(ctx, state) {
  const o = currentObjective(state);
  panel(ctx, 16, 14, 292, 74);
  text(ctx, state.course.free ? 'FREE FLIGHT' : `${state.course.no} · ${state.course.name.toUpperCase()}`,
    30, 32, 12, SAFFRON);
  if (state.course.free) {
    text(ctx, `Rings threaded: ${state.stats.bonusRings} · land to finish`, 30, 56, 16);
    return;
  }
  if (!o) { text(ctx, 'Route complete', 30, 56, 17); return; }
  const target = objectivePoint(state);
  const dist = Math.hypot(target[0] - state.pos[0], target[2] - state.pos[2]);
  const icons = { ring: '◎', drop: '✉', fuel: '⛽', land: '🛬' };
  text(ctx, `${icons[o.type] || '◎'} ${o.label}`, 30, 54, 15.5);
  const distStr = dist > 1000 ? (dist / 1000).toFixed(2) + ' km' : Math.round(dist) + ' m';
  text(ctx, `${state.objIndex + 1} of ${state.objectives.length} · ${distStr}` +
    (state.combo > 1 ? ` · COMBO ×${(1 + 0.25 * Math.min(state.combo - 1, 4)).toFixed(2)}` : ''),
    30, 76, 13, '#ffe9b0', 'left', 'normal');
}

function drawScoreCard(ctx, W, state, view) {
  panel(ctx, W - 216, 14, 200, 74);
  text(ctx, 'SCORE', W - 200, 32, 12, SAFFRON);
  text(ctx, String(state.score).padStart(6, '0'), W - 32, 44, 27, INK, 'right');
  const par = state.course.parTime ? ` / par ${fmtTime(state.course.parTime)}` : '';
  text(ctx, `⏱ ${fmtTime(state.time)}${par}`, W - 200, 70, 14, '#ffe9b0', 'left', 'normal');
  if (view.best) text(ctx, `best ${view.best}`, W - 32, 70, 13, GREEN, 'right', 'normal');
}

function tape(ctx, x, y, w, h, value, step, fmt, label, dangerBelow = null) {
  panel(ctx, x, y, w, h, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 2, y + 2, w - 4, h - 4, 8); ctx.clip();
  const pxPer = h / (step * 6);
  const base = Math.round(value / step) * step;
  for (let v = base - step * 4; v <= base + step * 4; v += step) {
    if (v < 0) continue;
    const ty = y + h / 2 - (v - value) * pxPer;
    ctx.strokeStyle = dangerBelow !== null && v < dangerBelow ? RED : 'rgba(253,246,227,0.7)';
    ctx.beginPath(); ctx.moveTo(x + w - 14, ty); ctx.lineTo(x + w - 4, ty); ctx.stroke();
    text(ctx, fmt(v), x + w - 20, ty, 12.5, dangerBelow !== null && v < dangerBelow ? RED : INK, 'right', 'normal');
  }
  if (dangerBelow !== null) {
    const dy = y + h / 2 - (dangerBelow - value) * pxPer;
    ctx.fillStyle = 'rgba(255,80,60,0.35)';
    ctx.fillRect(x + 2, Math.max(y + 2, dy), 7, y + h - 2 - Math.max(y + 2, dy));
  }
  ctx.restore();
  ctx.fillStyle = SAFFRON;
  ctx.beginPath(); ctx.roundRect(x + 6, y + h / 2 - 15, w - 12, 30, 7); ctx.fill();
  text(ctx, fmt(Math.round(value)), x + w / 2, y + h / 2 + 1, 19, '#3a2005', 'center');
  text(ctx, label, x + w / 2, y - 13, 12, SAFFRON, 'center');
}
function drawSpeedTape(ctx, H, state) {
  tape(ctx, 16, H / 2 - 130, 86, 260, knots(state.speed), 10, (v) => String(v), 'KNOTS', 45);
  // Vertical speed readout under the tape.
  const fpm = Math.round(state.vy * 196.85 / 50) * 50;
  text(ctx, `${fpm >= 0 ? '▲' : '▼'} ${Math.abs(fpm)} fpm`, 59, H / 2 + 152, 14,
    fpm < -700 ? RED : '#ffe9b0', 'center');
}
function drawAltTape(ctx, W, H, state) {
  tape(ctx, W - 102, H / 2 - 130, 86, 260, feet(state.pos[1]), 100,
    (v) => v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(v), 'FEET');
  const agl = Math.max(0, state.pos[1] - Math.max(heightAt(state.course, state.pos[0], state.pos[2]), 0));
  text(ctx, `${Math.round(feet(agl))} ft AGL`, W - 59, H / 2 + 152, 14,
    agl < 90 && !state.grounded ? RED : '#ffe9b0', 'center');
}

function drawHorizon(ctx, H, state) {
  const cx = 86, cy = H - 104, r = 62;
  panel(ctx, cx - r - 12, cy - r - 12, (r + 12) * 2, (r + 12) * 2, 16);
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-state.roll);
  const pitchPx = clamp(state.pitch / DEG, -40, 40) * 1.7;
  ctx.fillStyle = '#4a86c4'; ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#8a6238'; ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.strokeStyle = '#fff6e8'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(-r * 1.6, pitchPx); ctx.lineTo(r * 1.6, pitchPx); ctx.stroke();
  ctx.lineWidth = 1.4;
  for (const d of [-20, -10, 10, 20]) {
    const y = pitchPx - d * 1.7, wLine = d % 20 === 0 ? 26 : 16;
    ctx.beginPath(); ctx.moveTo(-wLine, y); ctx.lineTo(wLine, y); ctx.stroke();
  }
  ctx.restore();
  // Fixed aircraft symbol + roll pointer.
  ctx.strokeStyle = SAFFRON; ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(cx - 34, cy); ctx.lineTo(cx - 10, cy); ctx.lineTo(cx, cy + 7);
  ctx.lineTo(cx + 10, cy); ctx.lineTo(cx + 34, cy); ctx.stroke();
  ctx.fillStyle = SAFFRON;
  ctx.beginPath(); ctx.arc(cx, cy, 3.4, 0, 7); ctx.fill();
  const ra = -Math.PI / 2 - state.roll;
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(ra) * (r - 3), cy + Math.sin(ra) * (r - 3));
  ctx.lineTo(cx + Math.cos(ra - 0.09) * (r - 13), cy + Math.sin(ra - 0.09) * (r - 13));
  ctx.lineTo(cx + Math.cos(ra + 0.09) * (r - 13), cy + Math.sin(ra + 0.09) * (r - 13));
  ctx.fill();
  // Throttle bar beside the horizon.
  const bx = cx + r + 26, by = cy - r, bh = r * 2;
  panel(ctx, bx, by, 30, bh, 9);
  ctx.fillStyle = 'rgba(255,243,214,0.22)';
  ctx.fillRect(bx + 6, by + 8, 18, bh - 16);
  ctx.fillStyle = SAFFRON;
  const fill = (bh - 16) * state.throttle;
  ctx.fillRect(bx + 6, by + bh - 8 - fill, 18, fill);
  text(ctx, 'THR', bx + 15, by - 13, 11, SAFFRON, 'center');
  text(ctx, Math.round(state.throttle * 100) + '%', bx + 15, by + bh + 14, 12, '#ffe9b0', 'center');
}

function drawMinimap(ctx, W, H, state, view) {
  const S = 168, x = W - S - 16, y = H - S - 64;
  panel(ctx, x - 6, y - 6, S + 12, S + 12, 14);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, S, S, 10); ctx.clip();
  ctx.drawImage(view.minimap, x, y, S, S);
  const toMap = (wx, wz) => [x + (wx / WORLD_R * 0.5 + 0.5) * S, y + (wz / WORLD_R * 0.5 + 0.5) * S];
  // Route dots.
  state.objectives.forEach((o, i) => {
    if (o.type === 'land') return;
    const [ox, oy] = toMap(o.x, o.z);
    ctx.fillStyle = o.done ? 'rgba(95,214,138,0.9)' : i === state.objIndex ? '#ffb340' : 'rgba(255,246,232,0.75)';
    ctx.beginPath(); ctx.arc(ox, oy, i === state.objIndex ? 5.5 : 3.4, 0, 7); ctx.fill();
    if (i === state.objIndex) {
      ctx.strokeStyle = '#fff6e8'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(ox, oy, 8.5 + Math.sin(state.time * 4) * 1.6, 0, 7); ctx.stroke();
    }
  });
  // Parcel in flight.
  for (const p of state.parcels) {
    if (p.landed) continue;
    const [px, py] = toMap(p.pos[0], p.pos[2]);
    ctx.fillStyle = '#fff'; ctx.fillRect(px - 3, py - 3, 6, 6);
  }
  // The plane.
  const [px, py] = toMap(state.pos[0], state.pos[2]);
  ctx.save(); ctx.translate(px, py); ctx.rotate(state.yaw);
  ctx.fillStyle = '#fff6e8'; ctx.strokeStyle = '#26355e'; ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -9); ctx.lineTo(6.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-6.5, 6); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.restore();
  text(ctx, 'N', x + S - 12, y + 12, 13, '#fff6e8', 'center');
  // Wind readout.
  const windKt = Math.round(knots(state.gust));
  text(ctx, `wind ${windKt} kt`, x + 4, y + S + 24, 12.5, '#ffe9b0', 'left', 'normal');
  if (state.thermalLift > 0.4)
    text(ctx, `thermal +${state.thermalLift.toFixed(1)} m/s`, x + S - 4, y + S + 24, 12.5, GREEN, 'right');
}

function drawGauges(ctx, W, H, state, cockpit) {
  if (cockpit) return; // the dashboard carries them
  const x = W - 200, y = H - 52;
  panel(ctx, x, y, 184, 40, 10);
  const bar = (label, value, yy, color) => {
    text(ctx, label, x + 10, yy, 11.5, SAFFRON);
    ctx.fillStyle = 'rgba(255,243,214,0.2)';
    ctx.beginPath(); ctx.roundRect(x + 52, yy - 6, 92, 12, 6); ctx.fill();
    ctx.fillStyle = value < 22 ? RED : color;
    ctx.beginPath(); ctx.roundRect(x + 52, yy - 6, 92 * clamp(value, 0, 100) / 100, 12, 6); ctx.fill();
    text(ctx, Math.round(value) + '', x + 172, yy, 12, INK, 'right');
  };
  bar('FUEL', state.fuel, y + 13, GREEN);
  bar('HULL', state.hull, y + 30, '#7fd4d8');
}

function drawMarker(ctx, W, H, state, view) {
  const target = objectivePoint(state);
  if (!target || state.course.free) return;
  const o = currentObjective(state);
  const p = view.project(target);
  const dist = Math.hypot(target[0] - state.pos[0], target[1] - state.pos[1], target[2] - state.pos[2]);
  let x = p[0], y = p[1];
  const off = p[2] || x < 40 || x > W - 40 || y < 90 || y > H - 60;
  if (off) {
    // Clamp to an ellipse around screen centre, arrow pointing outward.
    let dx = x - W / 2, dy = y - H / 2;
    if (p[2]) { dx = -dx; dy = H * 0.32; }
    const ang = Math.atan2(dy, dx);
    x = W / 2 + Math.cos(ang) * Math.min(W * 0.4, 430);
    y = H / 2 + Math.sin(ang) * Math.min(H * 0.34, 260);
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.fillStyle = SAFFRON;
    ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(4, -9); ctx.lineTo(4, 9); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  const pulse = 1 + Math.sin(state.time * 4.5) * 0.14;
  ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4); ctx.scale(pulse, pulse);
  ctx.strokeStyle = SAFFRON; ctx.lineWidth = 3;
  ctx.strokeRect(-11, -11, 22, 22);
  ctx.restore();
  const label = o.type === 'drop' ? '✉ DROP' : o.type === 'fuel' ? 'FUEL' : o.type === 'land' ? 'HOME STRIP' : 'RING';
  text(ctx, `${label} ${dist > 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m'}`,
    x, y + 30, 14, '#ffe9b0', 'center');
}

function drawCentre(ctx, W, H, state, cockpit) {
  const cx = W / 2, cy = H / 2;
  ctx.strokeStyle = 'rgba(255,246,232,0.85)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, 13, 0, 7); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 26, cy); ctx.lineTo(cx - 15, cy);
  ctx.moveTo(cx + 15, cy); ctx.lineTo(cx + 26, cy);
  ctx.moveTo(cx, cy - 26); ctx.lineTo(cx, cy - 15);
  ctx.stroke();
}
function drawCockpitFrame(ctx, W, H) {
  // Cockpit frame pillars.
  ctx.fillStyle = 'rgba(24,30,48,0.92)';
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(W * 0.03, 0); ctx.lineTo(W * 0.075, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W, 0); ctx.lineTo(W * 0.97, 0); ctx.lineTo(W * 0.925, H); ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  ctx.fillRect(0, 0, W, H * 0.035);
}

function dial(ctx, cx, cy, r, value, min, max, label, unit, redFrom = null) {
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7);
  ctx.fillStyle = '#1c2745'; ctx.fill();
  ctx.strokeStyle = '#c9a45c'; ctx.lineWidth = 3; ctx.stroke();
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  for (let i = 0; i <= 10; i++) {
    const a = a0 + (a1 - a0) * i / 10;
    const v = min + (max - min) * i / 10;
    ctx.strokeStyle = redFrom !== null && v >= redFrom ? RED : '#fdf6e3';
    ctx.lineWidth = i % 5 === 0 ? 2.4 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 7), cy + Math.sin(a) * (r - 7));
    ctx.lineTo(cx + Math.cos(a) * (r - (i % 5 === 0 ? 15 : 11)), cy + Math.sin(a) * (r - (i % 5 === 0 ? 15 : 11)));
    ctx.stroke();
  }
  const t = clamp((value - min) / (max - min), 0, 1);
  const a = a0 + (a1 - a0) * t;
  ctx.strokeStyle = SAFFRON; ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12)); ctx.stroke();
  ctx.fillStyle = '#c9a45c';
  ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, 7); ctx.fill();
  text(ctx, label, cx, cy + r * 0.52, 11, '#ffe9b0', 'center');
  text(ctx, unit, cx, cy + r * 0.52 + 14, 10, 'rgba(253,246,227,0.75)', 'center', 'normal');
}

function drawDashboard(ctx, W, H, state) {
  const top = H * 0.8;
  const grad = ctx.createLinearGradient(0, top, 0, H);
  grad.addColorStop(0, '#2c3757'); grad.addColorStop(1, '#141c33');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(W * 0.06, H);
  ctx.quadraticCurveTo(W * 0.5, top - H * 0.045, W * 0.94, H);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#c9a45c'; ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(W * 0.06, H);
  ctx.quadraticCurveTo(W * 0.5, top - H * 0.045, W * 0.94, H);
  ctx.stroke();
  const cy = H * 0.9, r = Math.min(52, H * 0.074);
  dial(ctx, W * 0.5 - r * 3.1, cy, r, knots(state.speed), 0, 160, 'AIRSPEED', 'knots');
  dial(ctx, W * 0.5 - r * 1.05, cy, r, feet(state.pos[1]) / 100, 0, 30, 'ALTITUDE', '×100 ft');
  dial(ctx, W * 0.5 + r * 1.05, cy, r, state.vy * 196.85 / 100, -20, 20, 'VERT SPEED', '×100 fpm');
  dial(ctx, W * 0.5 + r * 3.1, cy, r, state.fuel, 0, 100, 'FUEL', '%');
  // Throttle quadrant + hull lamp.
  text(ctx, `THR ${Math.round(state.throttle * 100)}%`, W * 0.5, H - 14, 13, SAFFRON, 'center');
  ctx.fillStyle = state.hull < 32 ? RED : GREEN;
  ctx.beginPath(); ctx.arc(W * 0.5 + r * 4.35, cy, 7, 0, 7); ctx.fill();
  text(ctx, 'HULL', W * 0.5 + r * 4.35, cy + 20, 10, '#ffe9b0', 'center');
}
export { lerp };
