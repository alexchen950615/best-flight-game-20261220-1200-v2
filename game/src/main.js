// Saffron Coast Courier — main: screens, input, cameras, scene assembly,
// particles and the render loop. The game: fly the evening mail over a golden
// archipelago, thread beacon rings, drop parcels, land her home gently.
import { clamp, lerp, makeRng, matFromYawPitchRoll, matIdentity, matLookAt, matMultiply,
  matPerspective, matRotX, matRotY, matRotZ, matScale, matTranslate, forwardFromYawPitch,
  vAdd, vNorm, vScale, vSub, hexToRgb, DEG } from './math3.js';
import { COURSES, heightAt, sunDirection } from './world.js';
import { buildTerrain, buildProps, buildPlane, buildPropeller, buildParcel, buildRing,
  buildBird, MeshBuilder } from './geometry.js';
import { Renderer } from './renderer.js';
import { createRun, updateRun, dropParcel, autopilotInput, currentObjective,
  objectivePoint, finishBreakdown, fmtTime } from './flight.js';
import { drawHud, makeMinimap } from './hud.js';
import { GameAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const glCanvas = $('gl'), hudCanvas = $('hud'), hudCtx = hudCanvas.getContext('2d');
const renderer = new Renderer(glCanvas);
glCanvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  const n = Number(sessionStorage.getItem('saffron-ctx-lost') || 0);
  if (n < 2) { sessionStorage.setItem('saffron-ctx-lost', String(n + 1)); location.reload(); }
});
const audio = new GameAudio();
const params = new URLSearchParams(location.search);
const shotMode = params.get('shot');

let screen = 'title'; // title | flight | pause | results | help (help overlays)
let helpReturn = 'title';
let selected = 0;
let course = COURSES[0];
let state = createRun(course);
let scene = null;
let cameraMode = 'chase';
const CAMERAS = ['chase', 'cockpit', 'orbit', 'tower'];
let camPos = [0, 60, 900], camTarget = [0, 30, 700], camUp = [0, 1, 0];
let orbitYaw = 0.6, orbitPitch = 0.32, orbitDist = 38;
let viewProj = matIdentity(), projectFn = () => [0, 0, true];
let particles = [];
let clouds = [], flocks = [];
let finishDelay = -1, birdCooldown = 0, exhaustAcc = 0;
let mouseSteer = false, mouseX = 0, mouseY = 0, dragging = false, lastPX = 0, lastPY = 0;
const keys = new Set();
let bestScores = {};
try { bestScores = JSON.parse(localStorage.getItem('saffron-coast-best-v1') || '{}'); } catch { bestScores = {}; }

// Shared meshes.
const planeMesh = renderer.upload(buildPlane());
const propMesh = renderer.upload(buildPropeller());
const parcelMesh = renderer.upload(buildParcel());
const birdMesh = renderer.upload(buildBird());
const ringMeshes = new Map();
function ringMesh(r, color) {
  const key = r + color;
  if (!ringMeshes.has(key)) ringMeshes.set(key, renderer.upload(buildRing(r, Math.max(0.9, r * 0.045), color)));
  return ringMeshes.get(key);
}
function unitCylinder(color) {
  const b = new MeshBuilder();
  b.cylinder(0, 0, 0, 1, 1, 1, hexToRgb(color), 18);
  return renderer.upload(b.build());
}
function unitDisc(color) {
  const b = new MeshBuilder();
  b.groundRing(0, 0, 0, 0, 1, hexToRgb(color), 28);
  return renderer.upload(b.build());
}
const pillarMesh = unitCylinder('#ffd98a');
const thermalMesh = unitCylinder('#ffe9b0');
const shadowMesh = unitDisc('#0a1428');
const markerMesh = unitDisc('#ffb340');
const propDiscMesh = unitDisc('#d8dee8');
const beamMesh = (() => {
  const b = new MeshBuilder();
  b.cone(0, -0.5, 0, 0.16, 1, hexToRgb('#ffe9a0'), 14);
  return renderer.upload(b.build());
})();

function buildScene(forCourse) {
  course = forCourse;
  const terrain = renderer.upload(buildTerrain(course));
  const props = buildProps(course);
  const rng = makeRng(course.seed * 3 + 5);
  clouds = [];
  for (let i = 0; i < 105; i++) {
    clouds.push({
      pos: [(rng() * 2 - 1) * 2300, 300 + rng() * 320, (rng() * 2 - 1) * 2300],
      scale: 140 + rng() * 240, alpha: 0.5 + rng() * 0.5,
    });
  }
  flocks = [];
  for (let i = 0; i < 3; i++) {
    flocks.push({
      center: [(rng() * 2 - 1) * 1100, 150 + rng() * 130, (rng() * 2 - 1) * 1100],
      radius: 190 + rng() * 220, speed: 0.045 + rng() * 0.03, phase: rng() * 7,
      birds: Array.from({ length: 7 }, (_, k) => ({
        off: [(k % 2 ? 1 : -1) * Math.ceil(k / 2) * 7, (k % 3) * 1.6, Math.ceil(k / 2) * 8],
        flap: rng() * 7,
      })),
    });
  }
  scene = { terrain, props: renderer.upload(props.mesh), lamp: props.lamp,
    minimap: makeMinimap(course), sunDir: sunDirection(course.palette) };
}

// ---- DOM: title cards, buttons, toast/banner ------------------------------
function refreshCards() {
  const wrap = $('course-cards');
  wrap.innerHTML = '';
  COURSES.forEach((c, i) => {
    const btn = document.createElement('button');
    btn.className = 'course' + (i === selected ? ' sel' : '');
    const best = bestScores[c.id];
    btn.innerHTML = `<div class="no">${c.no} · KEY ${i + 1}</div><h3>${c.name}</h3><p>${c.blurb}</p>` +
      `<div class="meta">${c.free ? 'Open sky · no clock' : `${c.objectives.length} stops + landing · par ${fmtTime(c.parTime)}`}` +
      (best ? ` · <span class="best">best ${best.score} (${best.grade})</span>` : '') + '</div>';
    btn.addEventListener('click', () => {
      audio.ensure(); audio.click();
      if (selected === i && screen === 'title') startCourse(i);
      else selectCourse(i);
    });
    wrap.appendChild(btn);
  });
}
function selectCourse(i) {
  selected = i;
  if (COURSES[i] !== course) { buildScene(COURSES[i]); state = createRun(course); }
  refreshCards();
}
let toastTimer = 0, bannerTimer = 0;
function toast(msg, points = 0) {
  const el = $('toast');
  el.textContent = points ? `${msg}  +${points}` : msg;
  el.style.opacity = 1;
  toastTimer = 2.4;
}
function banner(msg, secs = 3.6) {
  const el = $('banner');
  el.textContent = msg;
  el.style.opacity = 1;
  bannerTimer = secs;
}
function show(id, on) { $(id).classList.toggle('hidden', !on); }

function startCourse(i) {
  selected = i;
  if (COURSES[i] !== course || !scene) buildScene(COURSES[i]);
  state = createRun(course);
  particles = [];
  cameraMode = 'chase';
  finishDelay = -1;
  screen = 'flight';
  show('title-screen', false); show('results-screen', false);
  show('pause-screen', false); show('help-screen', false);
  audio.ensure(); audio.radio();
  const o = currentObjective(state);
  banner(course.free ? 'Free flight — throttle up (Shift), rotate with W at 55 kt'
    : `First stop: ${o.label} — Shift for throttle, W to rotate`, 5);
  refreshCards();
}
function toTitle() {
  screen = 'title';
  state = createRun(course);
  show('title-screen', true); show('results-screen', false);
  show('pause-screen', false); show('help-screen', false);
  refreshCards();
}
function pauseGame(on) {
  if (on && screen === 'flight') { screen = 'pause'; show('pause-screen', true); }
  else if (!on && screen === 'pause') { screen = 'flight'; show('pause-screen', false); }
}
function showResults() {
  screen = 'results';
  const { rows, total, grade } = finishBreakdown(state);
  $('results-kicker').textContent = state.crashed ? 'ROUTE LOST' : 'ROUTE COMPLETE';
  $('results-title').textContent = state.crashed ? 'The mail did not get through'
    : grade === 'S' ? 'Postmaster’s own flying!' : grade === 'A' ? 'Delivered in style'
    : grade === 'B' ? 'Delivered, mostly dry' : 'Delivered — eventually';
  $('grade-stamp').textContent = grade;
  $('results-table').innerHTML = rows.map(([k, v]) =>
    `<tr><td>${k}</td><td>${v.toLocaleString()}</td></tr>`).join('') +
    `<tr class="total"><td>Total</td><td>${total.toLocaleString()}</td></tr>`;
  const prevBest = bestScores[course.id];
  let note = state.crashed ? state.crashReason + ' The post office believes in second chances.'
    : `Route time ${fmtTime(state.time)} · rings ${state.stats.rings}/${state.stats.ringsTotal}` +
      ` · parcels ${state.stats.drops} · best combo ×${(1 + 0.25 * Math.min(Math.max(state.stats.maxCombo - 1, 0), 4)).toFixed(2)}`;
  if (!state.crashed && (!prevBest || total > prevBest.score)) {
    bestScores[course.id] = { score: total, grade };
    try { localStorage.setItem('saffron-coast-best-v1', JSON.stringify(bestScores)); } catch { /* private mode */ }
    note += ' · New personal best!';
  } else if (prevBest) note += ` · Personal best ${prevBest.score} (${prevBest.grade})`;
  $('results-note').textContent = note;
  show('results-screen', true);
  if (state.crashed) audio.sad(); else audio.fanfare(grade);
  refreshCards();
}

// ---- input ------------------------------------------------------------------
function readInput() {
  const input = { pitchIn: 0, rollIn: 0, rudder: 0, throttleRate: 0, brake: false };
  if (keys.has('KeyW') || keys.has('ArrowUp')) input.pitchIn += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) input.pitchIn -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) input.rollIn += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) input.rollIn -= 1;
  if (keys.has('KeyE')) input.rudder += 1;
  if (keys.has('KeyQ')) input.rudder -= 1;
  if (keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Equal')) input.throttleRate += 1;
  if (keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('Minus')) input.throttleRate -= 1;
  if (keys.has('KeyB')) input.brake = true;
  if (mouseSteer && screen === 'flight' && cameraMode !== 'orbit') {
    input.rollIn = clamp(input.rollIn + mouseX * 1.15, -1, 1);
    input.pitchIn = clamp(input.pitchIn - mouseY * 1.05, -1, 1);
  }
  input.pitchIn = clamp(input.pitchIn, -1, 1);
  input.rollIn = clamp(input.rollIn, -1, 1);
  return input;
}
addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  audio.ensure();
  if (screen === 'title') {
    if (e.code.startsWith('Digit')) {
      const n = Number(e.code.slice(5)) - 1;
      if (n >= 0 && n < COURSES.length) selectCourse(n);
    }
    if (e.code === 'Enter' || e.code === 'Space') startCourse(selected);
    if (e.code === 'KeyH') toggleHelp(true);
    return;
  }
  if (screen === 'results') {
    if (e.code === 'Enter') startCourse(selected);
    if (e.code === 'Escape') toTitle();
    return;
  }
  switch (e.code) {
    case 'Space': case 'KeyF':
      if (screen === 'flight' && dropParcel(state)) audio.drop();
      else if (screen === 'flight') {
        const o = currentObjective(state);
        banner(o && o.type === 'drop' ? 'Parcel still being loaded…' : 'No parcel to drop on this leg', 1.8);
      }
      break;
    case 'KeyC': cycleCamera(); break;
    case 'KeyL':
      if (screen === 'flight' && !state.grounded) {
        state.autopilot = !state.autopilot;
        banner(state.autopilot ? 'Autopilot assist on — she flies to the next beacon' : 'You have the controls', 2.6);
        audio.radio();
      }
      break;
    case 'KeyP': case 'Escape':
      if (!$('help-screen').classList.contains('hidden')) toggleHelp(false);
      else pauseGame(screen === 'flight');
      break;
    case 'KeyM': toggleMute(); break;
    case 'KeyH': toggleHelp($('help-screen').classList.contains('hidden')); break;
    case 'KeyR':
      if (screen === 'flight' || screen === 'pause') startCourse(selected);
      break;
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('wheel', (e) => {
  if (screen !== 'flight') return;
  state.throttle = clamp(state.throttle - Math.sign(e.deltaY) * 0.07, 0, 1);
}, { passive: true });
glCanvas.addEventListener('pointerdown', (e) => {
  audio.ensure();
  dragging = true; lastPX = e.clientX; lastPY = e.clientY;
  if (cameraMode !== 'orbit' && screen === 'flight') {
    mouseSteer = !mouseSteer;
    banner(mouseSteer ? 'Mouse steering on — move to bank & climb, click to release' : 'Mouse steering off', 2.2);
  }
});
addEventListener('pointerup', () => { dragging = false; });
addEventListener('pointermove', (e) => {
  mouseX = clamp((e.clientX / innerWidth) * 2 - 1, -1, 1);
  mouseY = clamp((e.clientY / innerHeight) * 2 - 1, -1, 1);
  if (dragging && cameraMode === 'orbit') {
    orbitYaw -= (e.clientX - lastPX) * 0.006;
    orbitPitch = clamp(orbitPitch + (e.clientY - lastPY) * 0.005, -0.15, 1.15);
  }
  lastPX = e.clientX; lastPY = e.clientY;
});
function cycleCamera() {
  const i = (CAMERAS.indexOf(cameraMode) + 1) % CAMERAS.length;
  cameraMode = CAMERAS[i];
  banner(`Camera: ${cameraMode}${cameraMode === 'orbit' ? ' — drag to look around' : ''}`, 1.8);
  audio.click();
}
function toggleMute() {
  audio.setMuted(!audio.muted);
  $('btn-sound').textContent = `Sound: ${audio.muted ? 'off' : 'on'} (M)`;
  banner(audio.muted ? 'Sound off' : 'Sound on', 1.4);
}
function toggleHelp(on) {
  if (on) { helpReturn = screen; show('help-screen', true); }
  else show('help-screen', false);
}
$('btn-how').addEventListener('click', () => { audio.ensure(); toggleHelp(true); });
$('btn-help-close').addEventListener('click', () => toggleHelp(false));
$('btn-sound').addEventListener('click', () => { audio.ensure(); toggleMute(); });
$('btn-resume').addEventListener('click', () => pauseGame(false));
$('btn-restart').addEventListener('click', () => startCourse(selected));
$('btn-quit').addEventListener('click', toTitle);
$('btn-again').addEventListener('click', () => startCourse(selected));
$('btn-next').addEventListener('click', () => startCourse((selected + 1) % COURSES.length));
$('btn-menu').addEventListener('click', toTitle);

// ---- particles ---------------------------------------------------------------
function spawn(pos, vel, life, size, color, gravity = 0, drag = 0) {
  if (particles.length > 1400) particles.shift();
  particles.push({ pos: [...pos], vel: [...vel], life, maxLife: life, size, color, gravity, drag });
}
function burst(center, n, color, speed = 16, size = 26, life = 0.9) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.5) * 1.6;
    spawn(center, [Math.cos(a) * speed * Math.random(), Math.sin(e) * speed * 0.7 + 4, Math.sin(a) * speed * Math.random()],
      life * (0.6 + Math.random() * 0.7), size * (0.6 + Math.random() * 0.8), color, -3, 1.4);
  }
}
function updateParticles(dt) {
  for (const p of particles) {
    p.life -= dt;
    p.vel[1] += p.gravity * dt;
    const d = Math.max(0, 1 - p.drag * dt);
    p.vel = vScale(p.vel, d);
    p.pos = vAdd(p.pos, vScale(p.vel, dt));
  }
  particles = particles.filter((p) => p.life > 0);
}
function ambientParticles(dt) {
  if (screen !== 'flight' && screen !== 'results') return;
  const fwd = forwardFromYawPitch(state.yaw, state.pitch);
  // Exhaust puffs.
  exhaustAcc += dt * (state.throttle > 0.04 && state.fuel > 0 ? 26 * state.throttle + 4 : 0);
  while (exhaustAcc > 1) {
    exhaustAcc -= 1;
    const back = vAdd(state.pos, vScale(fwd, -5));
    spawn(back, vAdd(vScale(fwd, -state.speed * 0.35), [0, 1.2, 0]),
      0.75, 15, [0.92, 0.9, 0.88, 0.34], 1.6, 1.1);
  }
  // Wingtip trails in a hard turn.
  if (!state.grounded && Math.abs(state.roll) > 0.52 && state.speed > 34) {
    for (const side of [-1, 1]) {
      const right = [Math.cos(state.yaw), 0, Math.sin(state.yaw)];
      const tip = vAdd(vAdd(state.pos, vScale(right, side * 6.8)), [0, 1.2, 0]);
      spawn(tip, [0, -0.4, 0], 0.85, 13, [1, 1, 1, 0.4], 0, 0.4);
    }
  }
  // Dust while rolling fast on the ground.
  if (state.grounded && state.speed > 12 && Math.random() < dt * 22) {
    spawn(vAdd(state.pos, [0, -1.6, 0]), [(Math.random() - 0.5) * 4, 2.4, (Math.random() - 0.5) * 4],
      0.8, 20, [0.85, 0.76, 0.58, 0.4], -1, 1);
  }
  // Thermal sparkles.
  for (const t of course.thermals) {
    if (Math.hypot(t.x - state.pos[0], t.z - state.pos[2]) < 700 && Math.random() < dt * 9) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * t.r * 0.8;
      spawn([t.x + Math.cos(a) * r, Math.max(4, heightAt(course, t.x, t.z)) + Math.random() * 40, t.z + Math.sin(a) * r],
        [0, 13 + Math.random() * 8, 0], 3.4, 17, [1, 0.9, 0.6, 0.5], 0, 0);
    }
  }
  // Crash smoke.
  if (state.crashed && Math.random() < dt * 26)
    spawn(vAdd(state.pos, [0, 1, 0]), [(Math.random() - 0.5) * 3, 6 + Math.random() * 5, (Math.random() - 0.5) * 3],
      2.2, 34, [0.25, 0.24, 0.26, 0.55], 2.2, 0.5);
}

function handleEvents() {
  for (const ev of state.events.splice(0)) {
    const target = objectivePoint(state);
    switch (ev.kind) {
      case 'ring': toast(ev.text, ev.points); audio.ring(state.combo);
        burst(state.pos, 42, [1, 0.78, 0.3, 0.9], 17, 24, 1); break;
      case 'fuel': toast(ev.text, ev.points); audio.fuel();
        burst(state.pos, 34, [0.4, 0.95, 0.55, 0.9], 14, 22, 1); break;
      case 'drop-hit': toast(ev.text, ev.points); audio.ring(3);
        if (target) burst(target, 30, [1, 0.85, 0.45, 0.9], 12, 20, 1.1); break;
      case 'drop': banner(ev.text, 1.6); break;
      case 'objective': banner(`Next: ${ev.text}`, 3.4); audio.radio(); break;
      case 'warn': banner(ev.text, 3); break;
      case 'info': banner(ev.text, 3); break;
      case 'thud': banner(ev.text, 2.6); audio.thud(state.shake);
        burst(vAdd(state.pos, [0, -1.7, 0]), 20, [0.85, 0.76, 0.58, 0.55], 9, 22, 0.8); break;
      case 'splash': audio.splash();
        burst(state.pos, 60, [0.75, 0.92, 1, 0.9], 15, 26, 1.2); break;
      case 'crash': toast('💥 ' + ev.text); audio.thud(1); audio.scrape();
        burst(state.pos, 70, [1, 0.55, 0.25, 0.95], 20, 30, 1.3); break;
      case 'finish': finishDelay = state.crashed ? 1.9 : 0.9; break;
      default: if (ev.text) banner(ev.text, 2.6);
    }
  }
}

// ---- camera ------------------------------------------------------------------
function updateCamera(dt, time) {
  const plane = state.pos;
  let desired, target, up = [0, 1, 0], fov = 62;
  if (screen === 'title') {
    const a = time * 0.07;
    desired = [plane[0] + Math.sin(a) * 56, plane[1] + 18 + Math.sin(time * 0.11) * 3, plane[2] + Math.cos(a) * 56];
    target = [plane[0], plane[1] + 3, plane[2] - 46];
    camPos = desired; camTarget = target; camUp = up;
    return fov;
  }
  const fwd = forwardFromYawPitch(state.yaw, state.pitch);
  if (cameraMode === 'cockpit') {
    const m = matFromYawPitchRoll(plane, state.yaw, state.pitch, state.roll);
    const eye = [m[4] * 1.62 + m[8] * -2.75 + m[12],
      m[5] * 1.62 + m[9] * -2.75 + m[13],
      m[6] * 1.62 + m[10] * -2.75 + m[14]];
    camPos = eye;
    camTarget = vAdd(eye, vScale(fwd, 120));
    camUp = [m[4], m[5], m[6]];
    return 68;
  }
  if (cameraMode === 'orbit') {
    if (!dragging) orbitYaw += dt * 0.05;
    desired = [plane[0] + Math.sin(orbitYaw) * Math.cos(orbitPitch) * orbitDist,
      plane[1] + Math.sin(orbitPitch) * orbitDist,
      plane[2] + Math.cos(orbitYaw) * Math.cos(orbitPitch) * orbitDist];
    target = vAdd(plane, [0, 1.5, 0]);
    camPos = desired; camTarget = target; camUp = up;
    return 58;
  }
  if (cameraMode === 'tower') {
    const r = course.runway;
    camPos = [r.x + 95, r.elev + 42, r.z + 130];
    camTarget = plane;
    const dist = Math.hypot(plane[0] - camPos[0], plane[2] - camPos[2]);
    return clamp(52 - dist / 90, 17, 52);
  }
  // Chase: smoothed, sits high behind, leans a little with the bank.
  const back = forwardFromYawPitch(state.yaw, state.pitch * 0.45);
  const dist = 27 + state.speed * 0.14;
  desired = [plane[0] - back[0] * dist, plane[1] - back[1] * dist + 8.6, plane[2] - back[2] * dist];
  const groundY = Math.max(heightAt(course, desired[0], desired[2]), 0) + 3.2;
  desired[1] = Math.max(desired[1], groundY);
  const k = 1 - Math.exp(-dt * 3.4);
  camPos = [lerp(camPos[0], desired[0], k), lerp(camPos[1], desired[1], k), lerp(camPos[2], desired[2], k)];
  target = vAdd(plane, vScale(fwd, 34));
  target[1] += 2.2;
  camTarget = [lerp(camTarget[0], target[0], 1 - Math.exp(-dt * 7)),
    lerp(camTarget[1], target[1], 1 - Math.exp(-dt * 7)),
    lerp(camTarget[2], target[2], 1 - Math.exp(-dt * 7))];
  const lean = state.roll * 0.32;
  camUp = vNorm([Math.sin(state.yaw) * Math.sin(lean), Math.cos(lean), -Math.cos(state.yaw) * Math.sin(lean)]);
  // Camera shake from damage / stall / rough ground.
  if (state.shake > 0.02) {
    const s = state.shake * 0.55;
    camPos = [camPos[0] + (Math.random() - 0.5) * s, camPos[1] + (Math.random() - 0.5) * s, camPos[2] + (Math.random() - 0.5) * s];
  }
  return 62 + clamp(state.speed - 40, 0, 40) * 0.16;
}

// ---- scene drawing -------------------------------------------------------------
function drawScene(time, aspect, fovDeg) {
  const fov = fovDeg * DEG;
  const view = matLookAt(camPos, camTarget, camUp);
  const proj = matPerspective(fov, aspect, 0.4, 7200);
  viewProj = matMultiply(proj, view);
  const fwd = vNorm(vSub(camTarget, camPos));
  const right = vNorm([view[0], view[4], view[8]]);
  const up = [view[1], view[5], view[9]];
  projectFn = (p) => {
    const m = viewProj;
    const cx = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
    const cy = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
    const cw = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    if (cw <= 0.1) return [innerWidth / 2 - cx * 100, innerHeight, true];
    return [(cx / cw * 0.5 + 0.5) * innerWidth, (0.5 - cy / cw * 0.5) * innerHeight, false];
  };
  renderer.setScene(course.palette, scene.sunDir, camPos);
  renderer.drawSky(right, up, fwd, Math.tan(fov / 2), aspect);
  renderer.drawWater(viewProj, time);
  renderer.drawMesh(scene.terrain, viewProj, matIdentity());
  renderer.drawMesh(scene.props, viewProj, matIdentity());

  // Thermal columns.
  for (const t of course.thermals) {
    const base = Math.max(0, heightAt(course, t.x, t.z));
    const m = matMultiply(matTranslate(t.x, (base + t.top) / 2, t.z),
      matScale(t.r * 0.55, t.top - base, t.r * 0.55));
    renderer.drawMesh(thermalMesh, viewProj, m,
      { alpha: 0.013 + Math.sin(time * 1.7 + t.x) * 0.004, additive: true, noCull: true, depthWrite: false });
  }
  // Objective rings + beacon pillar; upcoming rings faint.
  const drawRingAt = (o, color, alpha, emissive, scalePulse = 1) => {
    const m = matMultiply(matTranslate(o.x, o.y, o.z),
      matMultiply(matRotY(-o.yaw), matScale(scalePulse, scalePulse, scalePulse)));
    renderer.drawMesh(ringMesh(o.r, color), viewProj, m,
      { alpha, emissive, noCull: alpha < 1, depthWrite: alpha >= 1 });
  };
  const ringList = course.free ? (course.bonusRings || []) : state.objectives;
  ringList.forEach((o, i) => {
    if (o.type !== 'ring' && o.type !== 'fuel') return;
    if (course.free && state.bonusTaken.has(i)) return;
    if (!course.free && o.done) return;
    const isCurrent = course.free || i === state.objIndex;
    const color = o.type === 'fuel' ? '#3ddc74' : '#ffb340';
    if (isCurrent) {
      drawRingAt(o, color, 1, 0.55, 1 + Math.sin(time * 3.6) * 0.022);
      const base = Math.max(0, heightAt(course, o.x, o.z));
      const m = matMultiply(matTranslate(o.x, (base + o.y) / 2, o.z),
        matScale(2.1, o.y - base, 2.1));
      renderer.drawMesh(pillarMesh, viewProj, m,
        { alpha: 0.1, additive: true, noCull: true, depthWrite: false, emissive: 0.4 });
    } else drawRingAt(o, color, 0.34, 0.15);
  });
  // Drop target pillar + predicted landing marker.
  const o = currentObjective(state);
  if (o && o.type === 'drop' && screen !== 'title') {
    const gy = heightAt(course, o.x, o.z);
    const m = matMultiply(matTranslate(o.x, gy + 95, o.z), matScale(2.6, 190, 2.6));
    renderer.drawMesh(pillarMesh, viewProj, m,
      { alpha: 0.1, additive: true, noCull: true, depthWrite: false, emissive: 0.4 });
    if (!state.grounded) {
      const pred = predictDrop();
      if (pred) {
        const mm = matMultiply(matTranslate(pred[0], pred[1] + 0.5, pred[2]), matScale(9, 1, 9));
        const onTarget = Math.hypot(pred[0] - o.x, pred[2] - o.z) <= o.r;
        renderer.drawMesh(markerMesh, viewProj, mm,
          { alpha: onTarget ? 0.75 : 0.4, emissive: onTarget ? 0.7 : 0.2, noCull: true, depthWrite: false });
      }
    }
  }
  // Lighthouse beam.
  if (scene.lamp) {
    const lamp = scene.lamp;
    const ang = time * 0.55;
    for (const s of [0, Math.PI]) {
      const m = matMultiply(matTranslate(lamp.x, lamp.y, lamp.z),
        matMultiply(matRotY(ang + s), matMultiply(matRotX(Math.PI / 2 - 0.06), matScale(1, 620, 1))));
      renderer.drawMesh(beamMesh, viewProj, m,
        { alpha: 0.13, additive: true, noCull: true, depthWrite: false, emissive: 0.5 });
    }
  }
  // Birds.
  for (const flock of flocks) {
    const a = flock.phase + time * flock.speed * Math.PI * 2;
    const cx = flock.center[0] + Math.cos(a) * flock.radius;
    const cz = flock.center[2] + Math.sin(a) * flock.radius;
    const heading = Math.atan2(-Math.sin(a), -Math.cos(a)) + Math.PI;
    for (const bird of flock.birds) {
      const flap = Math.sin(time * 9 + bird.flap) * 0.5;
      const pos = [cx + bird.off[0], flock.center[1] + bird.off[1] + Math.sin(time * 2 + bird.flap) * 1.4,
        cz + bird.off[2]];
      bird.pos = pos;
      const m = matFromYawPitchRoll(pos, heading, 0, flap * 0.4);
      renderer.drawMesh(birdMesh, viewProj, m, { noCull: true });
    }
  }
  // The plane, propeller, parcel.
  const planeM = matFromYawPitchRoll(state.pos, state.yaw, state.pitch, state.roll);
  renderer.drawMesh(planeMesh, viewProj, planeM);
  const propM = matMultiply(planeM, matMultiply(matTranslate(0, 0, -5.12), matRotZ(state.propAngle)));
  if (cameraMode !== 'cockpit') renderer.drawMesh(propMesh, viewProj, propM, { noCull: true });
  if (state.throttle > 0.05 && state.fuel > 0) {
    const discM = matMultiply(planeM, matMultiply(matTranslate(0, 0, -5.05),
      matMultiply(matRotX(Math.PI / 2), matScale(2.75, 1, 2.75))));
    renderer.drawMesh(propDiscMesh, viewProj, discM,
      { alpha: 0.1 + state.throttle * 0.1, noCull: true, depthWrite: false });
  }
  if (o && o.type === 'drop' && state.parcelReady <= 0 && !state.finished) {
    const pm = matMultiply(planeM, matTranslate(0, -1.62, 0.3));
    renderer.drawMesh(parcelMesh, viewProj, pm);
  }
  for (const p of state.parcels) {
    const pm = matFromYawPitchRoll(p.pos, state.yaw, p.landed ? 0 : Math.sin(p.spin) * 0.4,
      p.landed ? 0 : Math.cos(p.spin * 0.8) * 0.35);
    renderer.drawMesh(parcelMesh, viewProj, pm);
    if (!p.landed && p.age > 0.85) {
      const canopy = matMultiply(matTranslate(p.pos[0], p.pos[1] + 2.6, p.pos[2]), matScale(2.6, 1, 2.6));
      renderer.drawMesh(markerMesh, viewProj, canopy,
        { alpha: 0.92, noCull: true, emissive: 0.08 });
    }
  }
  // Soft shadow blob — the landing judgement aid.
  const groundY = Math.max(heightAt(course, state.pos[0], state.pos[2]), 0);
  const agl = state.pos[1] - groundY;
  if (agl < 260) {
    const sm = matMultiply(matTranslate(state.pos[0], groundY + 0.4, state.pos[2]),
      matScale(8.5, 1, 6));
    renderer.drawMesh(shadowMesh, viewProj, sm,
      { alpha: clamp(0.3 - agl / 800, 0.04, 0.3), noCull: true, depthWrite: false });
  }
  // Clouds (far to near for alpha).
  const sorted = [...clouds].sort((a, b) =>
    ((b.pos[0] - camPos[0]) ** 2 + (b.pos[2] - camPos[2]) ** 2) -
    ((a.pos[0] - camPos[0]) ** 2 + (a.pos[2] - camPos[2]) ** 2));
  const verts = [];
  for (const c of sorted) {
    const wHalf = c.scale / 2, hHalf = c.scale * 0.21;
    const corners = [[-1, -1, 0, 1], [1, -1, 1, 1], [1, 1, 1, 0], [-1, -1, 0, 1], [1, 1, 1, 0], [-1, 1, 0, 0]];
    for (const [sx, sy, u, v] of corners) {
      verts.push(
        c.pos[0] + right[0] * sx * wHalf + up[0] * sy * hHalf,
        c.pos[1] + right[1] * sx * wHalf + up[1] * sy * hHalf,
        c.pos[2] + right[2] * sx * wHalf + up[2] * sy * hHalf, u, v);
    }
  }
  const tint = course.id === 'storm' ? [0.62, 0.64, 0.78] : [1.04, 0.99, 0.94];
  renderer.drawBillboards(viewProj, new Float32Array(verts), tint);
  // Particles.
  if (particles.length) {
    const pos = new Float32Array(particles.length * 3);
    const col = new Float32Array(particles.length * 4);
    const size = new Float32Array(particles.length);
    particles.forEach((p, i) => {
      pos.set(p.pos, i * 3);
      const fade = clamp(p.life / p.maxLife, 0, 1);
      col.set([p.color[0], p.color[1], p.color[2], p.color[3] * fade], i * 4);
      size[i] = p.size * (1.6 - fade * 0.6);
    });
    renderer.drawPoints(viewProj, pos, col, size);
  }
  // Rain streaks around the camera on the storm route.
  if (course.rain && screen !== 'title') {
    const pos = [], col = [];
    const rng = makeRng(Math.floor(time * 24) + 99);
    for (let i = 0; i < 260; i++) {
      const x = camPos[0] + (rng() * 2 - 1) * 90;
      const y = camPos[1] + (rng() * 2 - 1) * 45;
      const z = camPos[2] + (rng() * 2 - 1) * 90;
      pos.push(x, y, z, x + state.windVec[0] * 0.22, y - 7.5, z + state.windVec[2] * 0.22);
      col.push(0.75, 0.85, 1, 0.34, 0.75, 0.85, 1, 0.05);
    }
    renderer.drawLines(viewProj, new Float32Array(pos), new Float32Array(col));
  }
}

function predictDrop() {
  const fwd = forwardFromYawPitch(state.yaw, state.pitch);
  let pos = [state.pos[0], state.pos[1] - 2.2, state.pos[2]];
  let vel = [fwd[0] * state.speed, state.vy - 1, fwd[2] * state.speed];
  const dt = 0.09;
  for (let t = 0; t < 40; t += dt) {
    const chute = t > 0.85;
    vel[1] -= (chute ? 3.2 : 9.8) * dt;
    if (chute) vel[1] = Math.max(vel[1], -7.5);
    const dragK = chute ? 0.55 : 0.06;
    vel[0] += (state.windVec[0] - vel[0]) * dragK * dt;
    vel[2] += (state.windVec[2] - vel[2]) * dragK * dt;
    pos = [pos[0] + vel[0] * dt, pos[1] + vel[1] * dt, pos[2] + vel[2] * dt];
    const ground = Math.max(heightAt(course, pos[0], pos[2]), 0);
    if (pos[1] <= ground + 0.5) return [pos[0], ground, pos[2]];
  }
  return null;
}

function checkBirdStrike(dt) {
  birdCooldown = Math.max(0, birdCooldown - dt);
  if (state.grounded || birdCooldown > 0 || state.finished) return;
  for (const flock of flocks) for (const bird of flock.birds) {
    if (!bird.pos) continue;
    const d = Math.hypot(bird.pos[0] - state.pos[0], bird.pos[1] - state.pos[1], bird.pos[2] - state.pos[2]);
    if (d < 5.2 && state.speed > 19) {
      birdCooldown = 4;
      state.hull = Math.max(0, state.hull - 11);
      state.shake = Math.min(1, state.shake + 0.55);
      burst(state.pos, 26, [0.95, 0.95, 0.98, 0.9], 8, 17, 1.1);
      banner('Bird strike! Hull dented — mind the flocks', 3);
      audio.thud(0.6);
      return;
    }
  }
}

// ---- shot mode: deterministic staged scenes for screenshots ------------------
function stageShot(name) {
  const set = (courseIdx, patch) => {
    selected = courseIdx;
    buildScene(COURSES[courseIdx]);
    state = createRun(course);
    Object.assign(state, patch);
    state.prevPos = [...state.pos];
    screen = 'flight';
    show('title-screen', false);
  };
  if (name === 'cover') {
    set(0, { pos: [20, 180, 34], yaw: -0.1, pitch: 0.015, roll: -0.2, speed: 45,
      throttle: 0.74, fuel: 82, score: 1250, combo: 2, comboTimer: 30, time: 74,
      grounded: false, airborneOnce: true, objIndex: 0, vy: 1.3, gust: 3.4 });
    cameraMode = 'chase';
    camPos = [29, 189, 58]; camTarget = [0, 166, -140];
  } else if (name === 'cockpit') {
    set(1, { pos: [86, 172, 150], yaw: 0.16, pitch: -0.02, roll: 0.14, speed: 48,
      throttle: 0.78, fuel: 71, score: 2380, combo: 3, comboTimer: 30, time: 142,
      grounded: false, airborneOnce: true, objIndex: 1, vy: -0.9, gust: 7.5 });
    state.objectives[0].done = true;
    cameraMode = 'cockpit';
  } else if (name === 'storm') {
    set(2, { pos: [470, 246, -330], yaw: 0.72, pitch: -0.03, roll: 0.24, speed: 47,
      throttle: 0.82, fuel: 63, score: 1960, combo: 2, comboTimer: 30, time: 168,
      grounded: false, airborneOnce: true, objIndex: 2, vy: 0.7, gust: 13 });
    state.objectives[0].done = state.objectives[1].done = true;
    cameraMode = 'chase';
    camPos = [448, 258, -304]; camTarget = [760, 205, -660];
  } else if (name === 'landing') {
    set(0, { pos: [6, 44, 1052], yaw: 0.012, pitch: -0.055, roll: 0.03, speed: 31,
      throttle: 0.3, fuel: 44, score: 4310, combo: 4, comboTimer: 30, time: 286,
      grounded: false, airborneOnce: true, objIndex: 8, vy: -2.7, gust: 3.1 });
    state.objectives.forEach((o, i) => { if (i < 8) o.done = true; });
    cameraMode = 'chase';
    camPos = [15, 53, 1086]; camTarget = [0, 24, 720];
  } else if (name === 'title') {
    selected = 0;
    buildScene(COURSES[0]);
    state = createRun(course);
    screen = 'title';
    show('title-screen', true);
    refreshCards();
  }
}

// ---- main loop -----------------------------------------------------------------
buildScene(COURSES[0]);
refreshCards();
if (shotMode) stageShot(shotMode);
let last = performance.now(), simTime = 0, firstFrame = true;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  simTime += shotMode ? 0 : dt;
  const time = shotMode ? 40 : simTime;

  if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) $('toast').style.opacity = 0; }
  if (bannerTimer > 0) { bannerTimer -= dt; if (bannerTimer <= 0) $('banner').style.opacity = 0; }

  if (!shotMode && screen === 'flight') {
    const input = state.autopilot && !state.grounded ? autopilotInput(state) : readInput();
    const sub = 2;
    for (let i = 0; i < sub; i++) updateRun(state, input, dt / sub);
    handleEvents();
    ambientParticles(dt);
    checkBirdStrike(dt);
    if (state.finished && finishDelay > 0) {
      finishDelay -= dt;
      if (finishDelay <= 0) showResults();
    }
  }
  if (!shotMode) {
    updateParticles(dt);
    // Clouds drift with the wind and wrap around the coast.
    for (const c of clouds) {
      c.pos[0] += (state.windVec[0] * 0.55 + 1.1) * dt;
      c.pos[2] += state.windVec[2] * 0.55 * dt;
      if (c.pos[0] > 2400) c.pos[0] = -2400;
      if (c.pos[2] > 2400) c.pos[2] = -2400;
      if (c.pos[2] < -2400) c.pos[2] = 2400;
    }
  }
  audio.update(dt, state.throttle, state.speed,
    (screen === 'flight' || screen === 'results') && !state.finished, state.stalled && !state.grounded);

  $('touch-note').style.display = screen === 'title' ? '' : 'none';
  const aspect = renderer.resize();
  hudCanvas.width = innerWidth * Math.min(devicePixelRatio || 1, 2);
  hudCanvas.height = innerHeight * Math.min(devicePixelRatio || 1, 2);
  hudCtx.setTransform(Math.min(devicePixelRatio || 1, 2), 0, 0, Math.min(devicePixelRatio || 1, 2), 0, 0);
  const fov = updateCamera(shotMode ? 0 : dt, time);
  drawScene(time, aspect, fov);
  drawHud(hudCtx, innerWidth, innerHeight, state, {
    screen, camera: cameraMode, project: projectFn, minimap: scene.minimap,
    best: bestScores[course.id]?.score,
  });
  if (firstFrame) { firstFrame = false; window.__ready = true; }
}
requestAnimationFrame(frame);

// Handle for automated play-testing (read-mostly; harmless in production).
window.__game = {
  get state() { return state; },
  get screen() { return screen; },
  get camera() { return cameraMode; },
  startCourse, selectCourse,
  version: 'saffron-coast-courier/1.0',
};
