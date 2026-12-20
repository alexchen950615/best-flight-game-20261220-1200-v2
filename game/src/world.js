// The Saffron Coast: three postal routes over one procedural archipelago.
// Terrain is an analytic height field (island gaussians + fbm relief), so the
// mesh, the collision and the minimap all read the same ground truth.
import { clamp, fbm, lerp, smoothstep } from './math3.js';

export const WORLD_R = 2150; // playable radius; soft wall of wind beyond

const dawn = {
  skyTop: '#2e5fa3', skyMid: '#7fb2dd', horizon: '#ffd9a0', sun: '#fff3c4',
  fog: '#f2cf9e', fogNear: 900, fogFar: 3400, water: '#1d6f8e', waterHi: '#7fd4d8',
  sand: '#eed9a4', grass: '#69a854', forest: '#2f6b3c', rock: '#8a7a68', snow: '#fff6e8',
  sunAz: -0.9, sunEl: 0.34, ambient: 0.52,
};
const canyon = {
  skyTop: '#3a6db0', skyMid: '#a8c8e4', horizon: '#ffe3b3', sun: '#fff8dc',
  fog: '#ecd3a8', fogNear: 800, fogFar: 3100, water: '#2a7d96', waterHi: '#93dde0',
  sand: '#e8cf9c', grass: '#7fa653', forest: '#3c7038', rock: '#a06a4a', snow: '#fff2dd',
  sunAz: 0.7, sunEl: 0.62, ambient: 0.58,
};
const storm = {
  skyTop: '#1c2a52', skyMid: '#4a5a8c', horizon: '#ff9a5c', sun: '#ffb37a',
  fog: '#6a6a94', fogNear: 550, fogFar: 2400, water: '#1d4468', waterHi: '#5f93b8',
  sand: '#cbb490', grass: '#4d7a4e', forest: '#274d33', rock: '#6a6070', snow: '#e8e4f2',
  sunAz: 2.6, sunEl: 0.13, ambient: 0.4,
};

export const COURSES = [
  {
    id: 'dawn', no: 'ROUTE 1', name: 'Dawn Archipelago', seed: 1103, palette: dawn,
    blurb: 'The morning round: five beacon rings and two parcels over calm, golden water. Learn her manners here.',
    parTime: 300, parScore: 5200, startFuel: 100, wind: { dir: 0.6, base: 2.2, gust: 1.6 },
    runway: { x: 0, z: 700, heading: 0, len: 360, width: 36, elev: 16 },
    islands: [
      { x: 0, z: 780, h: 52, rx: 560, rz: 520 }, { x: -980, z: -220, h: 74, rx: 430, rz: 400 },
      { x: 1020, z: 260, h: 66, rx: 460, rz: 420 }, { x: -560, z: -760, h: 96, rx: 420, rz: 380 },
      { x: 640, z: -680, h: 84, rx: 400, rz: 440 }, { x: -1250, z: 620, h: 58, rx: 380, rz: 360 },
      { x: 1300, z: 980, h: 48, rx: 420, rz: 380 }, { x: 180, z: -1250, h: 110, rx: 520, rz: 420 },
      { x: -1500, z: -1050, h: 70, rx: 420, rz: 400 }, { x: 1550, z: -420, h: 62, rx: 400, rz: 380 },
    ],
    villages: [{ x: -950, z: -160, r: 150 }, { x: 980, z: 300, r: 150 }, { x: 190, z: 980, r: 170 }],
    thermals: [{ x: -420, z: -420, r: 130, strength: 7, top: 420 }, { x: 760, z: -120, r: 120, strength: 6, top: 400 }],
    objectives: [
      { type: 'ring', x: 0, y: 165, z: -140, yaw: 0, r: 36, label: 'Beacon ring — Gull Rock' },
      { type: 'ring', x: -520, y: 205, z: -640, yaw: -0.7, r: 34, label: 'Beacon ring — the Twins' },
      { type: 'drop', x: -950, z: -160, r: 46, label: 'Drop the parcel — Port Saffron' },
      { type: 'ring', x: -560, y: 185, z: 430, yaw: 2.6, r: 34, label: 'Beacon ring — south channel' },
      { type: 'fuel', x: 240, y: 150, z: 60, yaw: 1.2, r: 32, label: 'Fuel ring — the barge' },
      { type: 'ring', x: 640, y: 215, z: -430, yaw: 0.5, r: 34, label: 'Beacon ring — lighthouse hill' },
      { type: 'drop', x: 980, z: 300, r: 46, label: 'Drop the parcel — Marigold Bay' },
      { type: 'ring', x: 0, y: 130, z: 1280, yaw: 0, r: 36, label: 'Final ring — line up for home' },
    ],
  },
  {
    id: 'canyon', no: 'ROUTE 2', name: 'Canyon Post', seed: 2207, palette: canyon,
    blurb: 'A snaking valley, tight gates and crosswind gusts. Throttle discipline pays; the thermals are your friends.',
    parTime: 330, parScore: 5600, startFuel: 88, wind: { dir: 1.9, base: 4.5, gust: 5.5 },
    runway: { x: 0, z: 980, heading: 0, len: 340, width: 34, elev: 20 },
    islands: [
      { x: 0, z: 1060, h: 58, rx: 520, rz: 460 },
      { x: -620, z: 420, h: 210, rx: 430, rz: 760, rot: 0.25 }, { x: 640, z: 380, h: 225, rx: 450, rz: 780, rot: -0.2 },
      { x: -680, z: -520, h: 240, rx: 460, rz: 720, rot: -0.3 }, { x: 700, z: -560, h: 230, rx: 440, rz: 740, rot: 0.3 },
      { x: -420, z: -1280, h: 200, rx: 620, rz: 460 }, { x: 720, z: -1300, h: 190, rx: 560, rz: 440 },
      { x: -1450, z: 60, h: 130, rx: 460, rz: 620 }, { x: 1480, z: -80, h: 140, rx: 460, rz: 640 },
      { x: 60, z: -820, h: 66, rx: 300, rz: 300 },
    ],
    villages: [{ x: 60, z: -800, r: 130 }, { x: 210, z: 1240, r: 150 }],
    thermals: [
      { x: -140, z: 120, r: 110, strength: 10, top: 520 }, { x: 180, z: -460, r: 110, strength: 11, top: 560 },
      { x: -60, z: -1020, r: 120, strength: 9, top: 520 },
    ],
    objectives: [
      { type: 'ring', x: -60, y: 150, z: 330, yaw: -0.15, r: 28, label: 'Canyon gate 1 — mind the walls' },
      { type: 'ring', x: 130, y: 135, z: -90, yaw: 0.35, r: 27, label: 'Canyon gate 2 — the bend' },
      { type: 'drop', x: 60, z: -800, r: 40, label: 'Drop the parcel — valley village' },
      { type: 'ring', x: -150, y: 170, z: -1180, yaw: -0.4, r: 28, label: 'Canyon gate 3 — the narrows' },
      { type: 'fuel', x: 420, y: 210, z: -760, yaw: 2.2, r: 30, label: 'Fuel ring — ridge barge' },
      { type: 'ring', x: 330, y: 190, z: -180, yaw: 2.9, r: 27, label: 'Canyon gate 4 — homeward bend' },
      { type: 'ring', x: -40, y: 165, z: 520, yaw: 3.05, r: 28, label: 'Canyon gate 5 — south mouth' },
      { type: 'ring', x: 0, y: 140, z: 1520, yaw: 0, r: 34, label: 'Final ring — line up for home' },
    ],
  },
  {
    id: 'storm', no: 'ROUTE 3', name: 'Storm Lighthouse', seed: 3311, palette: storm, rain: true,
    blurb: 'Dusk, rain and a rising wind. The lighthouse keeper needs his parcel before dark — and your tank starts half empty.',
    parTime: 330, parScore: 6000, startFuel: 56, wind: { dir: 2.8, base: 7, gust: 8 },
    runway: { x: -260, z: 860, heading: 0.35, len: 340, width: 34, elev: 18 },
    islands: [
      { x: -320, z: 940, h: 56, rx: 540, rz: 480 }, { x: 880, z: -760, h: 150, rx: 380, rz: 380 },
      { x: -1080, z: -420, h: 88, rx: 440, rz: 420 }, { x: 240, z: -320, h: 72, rx: 400, rz: 380 },
      { x: 1250, z: 420, h: 64, rx: 420, rz: 400 }, { x: -1350, z: 520, h: 60, rx: 400, rz: 380 },
      { x: -240, z: -1220, h: 118, rx: 520, rz: 420 }, { x: 1420, z: -980, h: 80, rx: 420, rz: 400 },
    ],
    villages: [{ x: -1080, z: -380, r: 140 }, { x: -60, z: 1120, r: 150 }],
    lighthouse: { x: 880, z: -820 },
    thermals: [{ x: -520, z: -80, r: 120, strength: 6, top: 380 }],
    objectives: [
      { type: 'ring', x: -140, y: 175, z: 120, yaw: 0.2, r: 34, label: 'Beacon ring — dusk channel' },
      { type: 'fuel', x: 240, y: 160, z: -320, yaw: 0.8, r: 32, label: 'Fuel ring — you will need it' },
      { type: 'drop', x: 820, z: -700, r: 44, label: "Drop the parcel — keeper's cottage" },
      { type: 'ring', x: 420, y: 230, z: -980, yaw: -1.2, r: 32, label: 'Beacon ring — storm wall' },
      { type: 'ring', x: -620, y: 200, z: -760, yaw: -1.9, r: 32, label: 'Beacon ring — west squall' },
      { type: 'drop', x: -1080, z: -380, r: 44, label: 'Drop the parcel — Port Ember' },
      { type: 'ring', x: -700, y: 165, z: 420, yaw: 2.7, r: 34, label: 'Beacon ring — homeward' },
      { type: 'ring', x: -470, y: 135, z: 1420, yaw: 0.35, r: 34, label: 'Final ring — line up for home' },
    ],
  },
  {
    id: 'free', no: 'NO ROUTE', name: 'Free Flight', seed: 1103, palette: dawn, free: true,
    blurb: 'No parcels, no clock. Chase thermals, buzz the villages, thread any ring for fun — land when you are ready.',
    parTime: 0, parScore: 0, startFuel: 100, wind: { dir: 0.6, base: 2.2, gust: 1.6 },
    runway: { x: 0, z: 700, heading: 0, len: 360, width: 36, elev: 16 },
    islands: null, villages: null, thermals: null, objectives: [],
  },
];
// Free flight shares the dawn archipelago.
COURSES[3].islands = COURSES[0].islands;
COURSES[3].villages = COURSES[0].villages;
COURSES[3].thermals = COURSES[0].thermals;
COURSES[3].bonusRings = COURSES[0].objectives.filter((o) => o.type === 'ring');

function islandHeight(course, x, z) {
  let h = -17 + fbm(x * 0.0016, z * 0.0016, course.seed) * 5;
  for (const isl of course.islands) {
    let dx = x - isl.x, dz = z - isl.z;
    if (isl.rot) {
      const c = Math.cos(isl.rot), s = Math.sin(isl.rot);
      const rx = dx * c - dz * s, rz = dx * s + dz * c; dx = rx; dz = rz;
    }
    const d2 = (dx * dx) / (isl.rx * isl.rx) + (dz * dz) / (isl.rz * isl.rz);
    if (d2 > 4.5) continue;
    const base = isl.h * Math.exp(-d2 * 1.55);
    const relief = fbm(x * 0.004, z * 0.004, course.seed + 7) * Math.min(26, isl.h * 0.34) * Math.exp(-d2);
    h = Math.max(h, base + relief - 6);
  }
  return h;
}

// Runway-local coordinates: u along the strip (takeoff direction), v across.
export function runwayLocal(course, x, z) {
  const r = course.runway;
  const fx = Math.sin(r.heading), fz = -Math.cos(r.heading);
  const dx = x - r.x, dz = z - r.z;
  return { u: dx * fx + dz * fz, v: dx * -fz + dz * fx };
}

export function heightAt(course, x, z) {
  let h = islandHeight(course, x, z);
  // Village pads: gently level ground for houses and drop bullseyes.
  for (const v of course.villages) {
    const d = Math.hypot(x - v.x, z - v.z);
    if (d < v.r * 1.5) {
      const padH = Math.max(6, islandHeight(course, v.x, v.z) * 0.55);
      h = lerp(padH, h, smoothstep(v.r * 0.55, v.r * 1.5, d));
    }
  }
  // The strip itself is dead flat, with a grass apron blending into the hill.
  const r = course.runway, { u, v } = runwayLocal(course, x, z);
  const du = Math.max(0, Math.abs(u) - r.len / 2), dv = Math.max(0, Math.abs(v) - r.width / 2);
  const outside = Math.hypot(du, dv);
  if (outside < 130) h = lerp(r.elev, h, smoothstep(18, 130, outside));
  return h;
}

export function slopeAt(course, x, z) {
  const e = 7;
  const dx = heightAt(course, x + e, z) - heightAt(course, x - e, z);
  const dz = heightAt(course, x, z + e) - heightAt(course, x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

export function sunDirection(palette) {
  return [Math.sin(palette.sunAz) * Math.cos(palette.sunEl), Math.sin(palette.sunEl),
    -Math.cos(palette.sunAz) * Math.cos(palette.sunEl)];
}
export const clampWorld = (v) => clamp(v, -WORLD_R - 500, WORLD_R + 500);
