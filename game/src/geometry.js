// Low-poly mesh builders: terrain, island props, the mail plane, rings.
// Everything is vertex-coloured triangles; flat shading gives the postcard look.
import { clamp, fbm, hexToRgb, lerp, makeRng, mixColor, smoothstep, vCross, vNorm, vSub } from './math3.js';
import { heightAt, slopeAt } from './world.js';

export class MeshBuilder {
  constructor() { this.pos = []; this.norm = []; this.col = []; }
  tri(a, b, c, color) {
    const n = vNorm(vCross(vSub(b, a), vSub(c, a)));
    for (const p of [a, b, c]) { this.pos.push(p[0], p[1], p[2]); this.norm.push(n[0], n[1], n[2]); this.col.push(color[0], color[1], color[2]); }
  }
  quad(a, b, c, d, color) { this.tri(a, b, c, color); this.tri(a, c, d, color); }
  // Axis-aligned or yaw-rotated box centred at (cx,cy,cz).
  box(cx, cy, cz, sx, sy, sz, color, yaw = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw), hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const P = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    const v = [P(-hx,-hy,-hz),P(hx,-hy,-hz),P(hx,hy,-hz),P(-hx,hy,-hz),
               P(-hx,-hy,hz),P(hx,-hy,hz),P(hx,hy,hz),P(-hx,hy,hz)];
    const shade = (f) => [color[0] * f, color[1] * f, color[2] * f];
    this.quad(v[0], v[1], v[2], v[3], shade(0.82)); // north
    this.quad(v[5], v[4], v[7], v[6], shade(0.92)); // south
    this.quad(v[4], v[0], v[3], v[7], shade(0.74)); // west
    this.quad(v[1], v[5], v[6], v[2], shade(1.0));  // east
    this.quad(v[3], v[2], v[6], v[7], shade(1.12)); // top
    this.quad(v[4], v[5], v[1], v[0], shade(0.55)); // bottom
  }
  cylinder(cx, cy, cz, r0, r1, h, color, seg = 10, yaw = 0) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2 + yaw, a1 = ((i + 1) / seg) * Math.PI * 2 + yaw;
      const p = (a, r, y) => [cx + Math.sin(a) * r, cy + y, cz + Math.cos(a) * r];
      const f = 0.82 + 0.28 * Math.max(0, Math.sin(a0 + 0.7));
      this.quad(p(a0, r0, -h / 2), p(a1, r0, -h / 2), p(a1, r1, h / 2), p(a0, r1, h / 2),
        [color[0] * f, color[1] * f, color[2] * f]);
    }
  }
  cone(cx, cy, cz, r, h, color, seg = 8) { this.cylinder(cx, cy, cz, r, 0.01, h, color, seg); }
  sphere(cx, cy, cz, rx, ry, rz, color, seg = 10, rings = 6) {
    for (let j = 0; j < rings; j++) {
      const t0 = (j / rings) * Math.PI, t1 = ((j + 1) / rings) * Math.PI;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
        const P = (a, t) => [cx + Math.sin(a) * Math.sin(t) * rx, cy + Math.cos(t) * ry, cz + Math.cos(a) * Math.sin(t) * rz];
        const f = 0.8 + 0.35 * Math.max(0, Math.cos(t0));
        this.quad(P(a0, t1), P(a1, t1), P(a1, t0), P(a0, t0), [color[0] * f, color[1] * f, color[2] * f]);
      }
    }
  }
  // Flat ring/disc on the ground (bullseyes, helipad-style markers).
  groundRing(cx, cy, cz, r0, r1, color, seg = 36) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const P = (a, r) => [cx + Math.sin(a) * r, cy, cz + Math.cos(a) * r];
      this.quad(P(a0, r0), P(a1, r0), P(a1, r1), P(a0, r1), color);
    }
  }
  build() {
    return { pos: new Float32Array(this.pos), norm: new Float32Array(this.norm),
      col: new Float32Array(this.col), count: this.pos.length / 3, indexed: false };
  }
}

const C = (hex) => hexToRgb(hex);

// ---- terrain -------------------------------------------------------------
export function buildTerrain(course) {
  const N = 152, EXT = 2350, step = (EXT * 2) / N;
  const pal = course.palette;
  const sand = C(pal.sand), grass = C(pal.grass), forest = C(pal.forest),
    rock = C(pal.rock), snow = C(pal.snow), seabed = C('#2c6e7e');
  const pos = [], norm = [], col = [], idx = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const x = -EXT + i * step, z = -EXT + j * step;
    const h = heightAt(course, x, z);
    const e = step * 0.6;
    const gx = heightAt(course, x + e, z) - heightAt(course, x - e, z);
    const gz = heightAt(course, x, z + e) - heightAt(course, x, z - e);
    const n = vNorm([-gx / (2 * e), 1, -gz / (2 * e)]);
    pos.push(x, h, z); norm.push(n[0], n[1], n[2]);
    const slope = clamp(Math.hypot(gx, gz) / (2 * e), 0, 2);
    const grain = fbm(x * 0.012, z * 0.012, course.seed + 31) * 0.5 + 0.5;
    let c;
    if (h < 0.5) c = mixColor(seabed, sand, smoothstep(-9, 0.5, h));
    else if (h < 4.5) c = mixColor(sand, grass, smoothstep(1.5, 4.5, h));
    else {
      c = mixColor(grass, forest, smoothstep(0.3, 0.72, grain) * smoothstep(6, 26, h));
      const field = fbm(x * 0.0022 + 40, z * 0.0022, course.seed + 53);
      if (h < 34 && slope < 0.32) {
        if (field > 0.28) c = mixColor(c, C('#d9b45c'), 0.55);       // wheat
        else if (field < -0.34) c = mixColor(c, C('#4d7a3a'), 0.5);  // dark pasture
      }
    }
    c = mixColor(c, rock, smoothstep(0.55, 1.05, slope));
    c = mixColor(c, snow, smoothstep(150, 205, h) * (1 - smoothstep(0.8, 1.3, slope)));
    const tint = 0.92 + grain * 0.16;
    col.push(c[0] * tint, c[1] * tint, c[2] * tint);
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, d = a + N + 1, e2 = d + 1;
    idx.push(a, d, b, b, d, e2);
  }
  return { pos: new Float32Array(pos), norm: new Float32Array(norm), col: new Float32Array(col),
    idx: new Uint32Array(idx), count: idx.length, indexed: true };
}

// ---- island props --------------------------------------------------------
function addTree(b, x, y, z, s, rng) {
  const trunk = C('#6b4a2f'), leaf = mixColor(C('#2f6b3c'), C('#7fa653'), rng() * 0.7);
  b.cylinder(x, y + 1.6 * s, z, 0.32 * s, 0.22 * s, 3.2 * s, trunk, 5);
  b.cone(x, y + (3.2 + 2.6) * s, z, 2.3 * s, 5.4 * s, leaf, 7);
  b.cone(x, y + (5.6 + 2.0) * s, z, 1.6 * s, 4.2 * s, mixColor(leaf, C('#a8c86a'), 0.35), 7);
}
function addHouse(b, x, y, z, yaw, rng) {
  const walls = [C('#fff3da'), C('#ffe3c2'), C('#f7e8ff'), C('#dff2e4')][(rng() * 4) | 0];
  const roof = [C('#c94f38'), C('#a83e2e'), C('#14707e'), C('#7a4a8c')][(rng() * 4) | 0];
  const w = 9 + rng() * 5, d = 8 + rng() * 4, h = 5 + rng() * 2.5;
  b.box(x, y + h / 2, z, w, h, d, walls, yaw);
  // Prism roof.
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const P = (px, py, pz) => [x + px * c + pz * s, y + py, z - px * s + pz * c];
  const hw = w / 2 + 0.7, hd = d / 2 + 0.7, top = h + 3.2;
  b.quad(P(-hw, h, -hd), P(hw, h, -hd), P(hw, top, 0), P(-hw, top, 0), roof);
  b.quad(P(hw, h, hd), P(-hw, h, hd), P(-hw, top, 0), P(hw, top, 0),
    [roof[0] * 0.85, roof[1] * 0.85, roof[2] * 0.85]);
  b.tri(P(-hw, h, hd), P(-hw, h, -hd), P(-hw, top, 0), walls);
  b.tri(P(hw, h, -hd), P(hw, h, hd), P(hw, top, 0), walls);
  // Lit windows.
  const win = C('#ffd98a');
  b.box(...P(0, h * 0.55, -d / 2 - 0.06), 1.6, 1.8, 0.12, win, yaw);
  b.box(...P(-w * 0.28, h * 0.55, -d / 2 - 0.06), 1.3, 1.5, 0.12, win, yaw);
}
function addBoat(b, x, z, yaw, rng) {
  const hull = [C('#c94f38'), C('#14707e'), C('#f0f0e8')][(rng() * 3) | 0];
  b.box(x, 0.8, z, 3.2, 1.8, 11, hull, yaw);
  b.box(x, 2.0, z, 2.6, 0.8, 8.5, C('#8a6a48'), yaw);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const P = (px, py, pz) => [x + px * c + pz * s, py, z - px * s + pz * c];
  b.cylinder(x, 6.5, z, 0.14, 0.1, 10, C('#6b4a2f'), 5);
  b.tri(P(0, 11, 0.3), P(0, 3.2, 0.3), P(0, 3.2, 5.2), C('#fff8e8'));
  b.tri(P(0, 10.4, -0.3), P(0, 3.2, -4.4), P(0, 3.2, -0.3), C('#ffe3c2'));
}
function addLighthouse(b, course) {
  const { x, z } = course.lighthouse;
  const y = heightAt(course, x, z);
  const red = C('#c93a2e'), white = C('#fff6e8');
  for (let i = 0; i < 5; i++)
    b.cylinder(x, y + 5 + i * 9.4, z, 6.4 - i * 0.55, 5.9 - i * 0.55, 9.4, i % 2 ? white : red, 14);
  b.cylinder(x, y + 53, z, 5.6, 5.6, 2.2, C('#26355e'), 14);
  b.cylinder(x, y + 57.5, z, 3.6, 3.6, 6.5, C('#ffe9a0'), 10);
  b.cone(x, y + 64.5, z, 4.6, 7, C('#26355e'), 12);
  return { x, y: y + 57.5, z };
}

export function buildProps(course) {
  const b = new MeshBuilder();
  const rng = makeRng(course.seed * 7 + 13);
  // Forest: rejection-sample the height field.
  let planted = 0;
  for (let tries = 0; tries < 16000 && planted < 1000; tries++) {
    const x = (rng() * 2 - 1) * 2050, z = (rng() * 2 - 1) * 2050;
    const h = heightAt(course, x, z);
    if (h < 4 || h > 120) continue;
    if (slopeAt(course, x, z) > 0.75) continue;
    const { u, v } = { u: 0, v: 0 };
    void u; void v;
    addTree(b, x, h - 0.3, z, 1.25 + rng() * 1.5, rng);
    planted++;
  }
  // Villages: houses ringed around a little green, plus a jetty of boats.
  for (const v of course.villages) {
    const n = 16 + ((rng() * 8) | 0);
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2, r = 26 + rng() * (v.r * 0.62);
      const x = v.x + Math.sin(a) * r, z = v.z + Math.cos(a) * r;
      const h = heightAt(course, x, z);
      if (h < 2.5) continue;
      addHouse(b, x, h - 0.2, z, rng() * Math.PI, rng);
    }
    for (let i = 0; i < 4; i++) {
      const a = rng() * Math.PI * 2, r = v.r + 90 + rng() * 160;
      const x = v.x + Math.sin(a) * r, z = v.z + Math.cos(a) * r;
      if (heightAt(course, x, z) < -2) addBoat(b, x, z, rng() * Math.PI * 2, rng);
    }
  }
  // Scattered sailboats and channel buoys.
  for (let i = 0; i < 26; i++) {
    const x = (rng() * 2 - 1) * 1950, z = (rng() * 2 - 1) * 1950;
    if (heightAt(course, x, z) < -4) addBoat(b, x, z, rng() * Math.PI * 2, rng);
  }
  for (let i = 0; i < 22; i++) {
    const x = (rng() * 2 - 1) * 1900, z = (rng() * 2 - 1) * 1900;
    if (heightAt(course, x, z) < -3) {
      b.cone(x, 1.6, z, 1.7, 4.4, i % 2 ? C('#c93a2e') : C('#2e9e5b'), 8);
      b.sphere(x, 4.3, z, 0.55, 0.55, 0.55, C('#ffe9a0'), 6, 4);
    }
  }
  // Drop bullseyes painted on the grass.
  for (const o of course.objectives) {
    if (o.type !== 'drop') continue;
    const y = heightAt(course, o.x, o.z) + 0.35;
    b.groundRing(o.x, y, o.z, o.r * 0.78, o.r, C('#c93a2e'));
    b.groundRing(o.x, y + 0.02, o.z, o.r * 0.52, o.r * 0.78, C('#fff6e8'));
    b.groundRing(o.x, y + 0.04, o.z, o.r * 0.28, o.r * 0.52, C('#c93a2e'));
    b.groundRing(o.x, y + 0.06, o.z, 0, o.r * 0.28, C('#ffb340'));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      b.box(o.x + Math.sin(a) * (o.r + 4), y + 1.4, o.z + Math.cos(a) * (o.r + 4),
        0.5, 3.2, 0.5, C('#fff6e8'));
      b.sphere(o.x + Math.sin(a) * (o.r + 4), y + 3.4, o.z + Math.cos(a) * (o.r + 4),
        0.7, 0.7, 0.7, C('#ffb340'), 6, 4);
    }
  }
  // Fuel barges under the green rings.
  for (const o of course.objectives) {
    if (o.type !== 'fuel') continue;
    const gy = Math.max(0, heightAt(course, o.x, o.z));
    b.box(o.x, gy + 1.2, o.z, 26, 2.4, 16, C('#5a4632'), o.yaw);
    for (let i = 0; i < 6; i++)
      b.cylinder(o.x + (i % 3 - 1) * 7, gy + 4.6, o.z + ((i / 3 | 0) - 0.5) * 7,
        2.2, 2.2, 4.6, i % 2 ? C('#2e9e5b') : C('#ffb340'), 10);
  }
  let lamp = null;
  if (course.lighthouse) lamp = addLighthouse(b, course);
  buildRunway(b, course, rng);
  return { mesh: b.build(), lamp };
}

function buildRunway(b, course, rng) {
  const r = course.runway;
  const fx = Math.sin(r.heading), fz = -Math.cos(r.heading);
  const rx = -fz, rz = fx; // right vector
  const P = (u, v, y) => [r.x + fx * u + rx * v, y, r.z + fz * u + rz * v];
  const y = r.elev + 0.22, hl = r.len / 2, hw = r.width / 2;
  // Asphalt, threshold piano keys, centreline dashes, edge lights.
  b.quad(P(-hl, -hw, y), P(-hl, hw, y), P(hl, hw, y), P(hl, -hw, y), C('#3c414d'));
  b.quad(P(-hl - 26, -hw - 6, y - 0.05), P(-hl - 26, hw + 6, y - 0.05),
    P(-hl, hw + 6, y - 0.05), P(-hl, -hw - 6, y - 0.05), C('#4a4f5c'));
  for (const end of [-1, 1]) for (let i = 0; i < 6; i++) {
    const v = -hw + 4 + i * ((r.width - 8) / 5);
    b.quad(P(end * (hl - 16), v - 1.4, y + 0.03), P(end * (hl - 16), v + 1.4, y + 0.03),
      P(end * (hl - 4), v + 1.4, y + 0.03), P(end * (hl - 4), v - 1.4, y + 0.03), C('#fff6e8'));
  }
  for (let u = -hl + 30; u < hl - 24; u += 34)
    b.quad(P(u, -0.9, y + 0.03), P(u, 0.9, y + 0.03), P(u + 17, 0.9, y + 0.03), P(u + 17, -0.9, y + 0.03), C('#fff6e8'));
  for (let u = -hl; u <= hl; u += 40) for (const side of [-1, 1]) {
    const p = P(u, side * (hw + 3.5), y + 0.7);
    b.sphere(p[0], p[1], p[2], 0.65, 0.65, 0.65, C('#ffe9a0'), 6, 4);
  }
  // PAPI lights beside the landing threshold (south end).
  for (let i = 0; i < 4; i++) {
    const p = P(-hl + 42, -hw - 9 - i * 4.5, y + 0.8);
    b.box(p[0], p[1], p[2], 2.6, 1.4, 1.2, i < 2 ? C('#ff5040') : C('#fff6e8'), r.heading);
  }
  // Hangar + post office + windsock + crates at the apron.
  const apron = P(-hl + 60, hw + 52, 0), gy = heightAt(course, apron[0], apron[2]);
  b.box(apron[0], gy + 7, apron[2], 34, 14, 26, C('#14707e'), r.heading);
  const c = Math.cos(r.heading), s = Math.sin(r.heading);
  const Q = (px, py, pz) => [apron[0] + px * c + pz * s, gy + py, apron[2] - px * s + pz * c];
  for (let i = 0; i < 7; i++) {
    const a0 = (i / 7) * Math.PI, a1 = ((i + 1) / 7) * Math.PI;
    b.quad(Q(Math.cos(a0) * 17.5, 14 + Math.sin(a0) * 8, -13.5), Q(Math.cos(a1) * 17.5, 14 + Math.sin(a1) * 8, -13.5),
      Q(Math.cos(a1) * 17.5, 14 + Math.sin(a1) * 8, 13.5), Q(Math.cos(a0) * 17.5, 14 + Math.sin(a0) * 8, 13.5), C('#f59a23'));
  }
  const office = P(-hl + 118, hw + 46, 0), oy = heightAt(course, office[0], office[2]);
  addHouse(b, office[0], oy, office[2], r.heading + 0.2, rng);
  b.box(office[0], oy + 9.5, office[2], 10, 2.6, 0.6, C('#c93a2e'), r.heading + 0.2);
  const sock = P(-hl + 30, -hw - 26, 0), sy = heightAt(course, sock[0], sock[2]);
  b.cylinder(sock[0], sy + 6, sock[2], 0.22, 0.16, 12, C('#e8e8e8'), 6);
  b.sphere(sock[0] + 3.2, sy + 11.4, sock[2], 3.4, 1.05, 1.05, C('#f08a1d'), 10, 6);
  for (let i = 0; i < 7; i++) {
    const p = P(-hl + 44 + rng() * 40, hw + 24 + rng() * 14, 0);
    b.box(p[0], heightAt(course, p[0], p[2]) + 1.1, p[2], 2.4, 2.2, 2.4, C('#a87c4f'), rng());
  }
}

// ---- the mail plane --------------------------------------------------------
// Built facing -Z (nose), origin at the centre of mass, gear reaching y=-1.9.
export function buildPlane() {
  const b = new MeshBuilder();
  const cream = C('#fff2d8'), saffron = C('#f59a23'), teal = C('#14707e'),
    red = C('#c93a2e'), dark = C('#26355e'), glass = C('#9fd8e8'), tyre = C('#22242c');
  // Fuselage: tapered tube from spinner to tail.
  const profile = [[-4.7, 0.32], [-4.2, 0.78], [-3.2, 0.95], [-1.4, 1.0], [0.6, 0.92], [2.4, 0.66], [4.0, 0.4], [4.9, 0.16]];
  const SEG = 12;
  for (let j = 0; j < profile.length - 1; j++) {
    const [z0, r0] = profile[j], [z1, r1] = profile[j + 1];
    for (let i = 0; i < SEG; i++) {
      const a0 = (i / SEG) * Math.PI * 2, a1 = ((i + 1) / SEG) * Math.PI * 2;
      const P = (a, r, z) => [Math.sin(a) * r, Math.cos(a) * r * 1.06, z];
      const belly = Math.cos(a0) < -0.52;
      const stripe = Math.abs(Math.cos(a0)) < 0.22 && z0 > -3.4 && z1 < 3.4;
      const col = stripe ? red : belly ? saffron : cream;
      const f = 0.86 + 0.2 * Math.max(0, Math.cos(a0));
      b.quad(P(a0, r0, z0), P(a1, r0, z0), P(a1, r1, z1), P(a0, r1, z1),
        [col[0] * f, col[1] * f, col[2] * f]);
    }
  }
  // Engine cowling + spinner.
  b.sphere(0, 0, -4.55, 0.8, 0.85, 0.55, teal, 12, 7);
  b.sphere(0, 0, -5.15, 0.34, 0.34, 0.55, red, 10, 6);
  // Canopy glasshouse.
  b.sphere(0, 0.78, -1.15, 0.72, 0.62, 1.55, glass, 12, 7);
  b.box(0, 1.18, -1.15, 0.18, 0.5, 2.6, teal);
  // High wing with saffron top, teal tips, struts, nav lights.
  const wing = (side) => {
    const x0 = side * 0.4, x1 = side * 6.6;
    b.quad([x0, 1.02, -1.55], [x1, 1.32, -1.3], [x1, 1.32, 0.35], [x0, 1.02, 0.55], saffron);
    b.quad([x0, 0.88, 0.55], [x1, 1.18, 0.35], [x1, 1.18, -1.3], [x0, 0.88, -1.55], cream);
    b.quad([x1, 1.32, -1.3], [side * 7.0, 1.36, -1.05], [side * 7.0, 1.36, 0.1], [x1, 1.32, 0.35], teal);
    b.box(side * 3.4, 0.1, -0.5, 0.16, 1.9, 0.16, dark);
    b.sphere(side * 6.95, 1.3, -0.45, 0.22, 0.22, 0.22, side < 0 ? C('#ff4040') : C('#40ff70'), 6, 4);
  };
  wing(-1); wing(1);
  // Tail feathers.
  b.quad([-3.1, 0.42, 3.8], [3.1, 0.42, 3.8], [3.1, 0.42, 5.1], [-3.1, 0.42, 5.1], saffron);
  b.quad([-3.1, 0.3, 5.1], [3.1, 0.3, 5.1], [3.1, 0.3, 3.8], [-3.1, 0.3, 3.8], cream);
  b.quad([0, 0.3, 5.15], [0, 0.3, 3.55], [0, 2.65, 4.55], [0, 2.5, 5.2], teal);
  b.quad([0, 0.3, 3.55], [0, 0.3, 5.15], [0, 2.5, 5.2], [0, 2.65, 4.55], teal);
  b.sphere(0, 2.25, 4.85, 0.2, 0.2, 0.2, C('#ffffff'), 6, 4);
  // Fixed gear with wheel spats.
  for (const side of [-1, 1]) {
    b.box(side * 1.15, -1.15, -1.7, 0.18, 1.7, 0.18, dark);
    b.sphere(side * 1.35, -1.95, -1.7, 0.24, 0.62, 0.62, tyre, 10, 7);
    b.sphere(side * 1.35, -1.8, -1.7, 0.3, 0.55, 0.85, saffron, 8, 5);
  }
  b.sphere(0, -0.55, 4.6, 0.14, 0.3, 0.3, tyre, 8, 5);
  // Exhaust stub + mail door outline.
  b.sphere(0.72, -0.62, -3.7, 0.14, 0.14, 0.45, dark, 6, 4);
  b.box(0.96, 0.1, 1.3, 0.06, 1.1, 1.5, teal);
  return b.build();
}
export function buildPropeller() {
  const b = new MeshBuilder();
  const blade = C('#4a3220'), tip = C('#ffd98a');
  for (const s of [-1, 1]) {
    b.box(0, s * 1.45, 0, 0.34, 2.5, 0.1, blade);
    b.box(0, s * 2.55, 0, 0.36, 0.5, 0.11, tip);
  }
  b.sphere(0, 0, 0, 0.3, 0.3, 0.3, C('#26355e'), 8, 5);
  return b.build();
}
export function buildParcel() {
  const b = new MeshBuilder();
  b.box(0, 0, 0, 1.15, 0.85, 1.15, C('#b98a56'));
  b.box(0, 0.02, 0, 1.2, 0.9, 0.18, C('#8a6238'));
  b.box(0, 0.02, 0, 0.18, 0.9, 1.2, C('#8a6238'));
  b.box(0, 0.46, 0, 0.7, 0.06, 0.5, C('#fff6e8'));
  return b.build();
}
// Beacon ring: torus in the XY plane (normal +Z), re-aimed by the caller.
export function buildRing(radius, tube, colorHex) {
  const b = new MeshBuilder();
  const col = C(colorHex), SEG = 40, TSEG = 8;
  for (let i = 0; i < SEG; i++) {
    const a0 = (i / SEG) * Math.PI * 2, a1 = ((i + 1) / SEG) * Math.PI * 2;
    for (let j = 0; j < TSEG; j++) {
      const t0 = (j / TSEG) * Math.PI * 2, t1 = ((j + 1) / TSEG) * Math.PI * 2;
      const P = (a, t) => {
        const rr = radius + Math.cos(t) * tube;
        return [Math.cos(a) * rr, Math.sin(a) * rr, Math.sin(t) * tube];
      };
      const f = 0.85 + 0.3 * Math.max(0, Math.cos(t0));
      b.quad(P(a0, t0), P(a1, t0), P(a1, t1), P(a0, t1), [col[0] * f, col[1] * f, col[2] * f]);
    }
  }
  return b.build();
}
export function buildBird() {
  const b = new MeshBuilder();
  const col = C('#33415e');
  b.tri([0, 0, -1.1], [0.35, 0.1, 0.7], [-0.35, 0.1, 0.7], col);
  b.tri([0, 0, -0.2], [-2.6, 0.55, 0.5], [-0.3, 0, 0.6], col);
  b.tri([0, 0, -0.2], [0.3, 0, 0.6], [2.6, 0.55, 0.5], col);
  return b.build();
}
export { lerp, smoothstep, clamp };
