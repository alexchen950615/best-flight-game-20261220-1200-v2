// Flight model and route logic: arcade-but-honest aerodynamics (throttle,
// bank-to-turn, stall, thermals, wind), beacon rings, parcel drops, fuel,
// hull damage and a scored landing to finish every route.
import { clamp, forwardFromYawPitch, lerp, wrapAngle, bearingTo, DEG } from './math3.js';
import { heightAt, runwayLocal, slopeAt, WORLD_R } from './world.js';

export const STALL_SPEED = 23; // m/s, about 45 knots
const GEAR = 1.9;

export function createRun(course) {
  const r = course.runway;
  const fx = Math.sin(r.heading), fz = -Math.cos(r.heading);
  const startU = -r.len / 2 + 46;
  const objectives = course.objectives.map((o) => ({ ...o, done: false }));
  if (!course.free) objectives.push({ type: 'land', label: 'Land on the home strip', done: false });
  return {
    course, objectives, objIndex: 0,
    pos: [r.x + fx * startU, r.elev + GEAR, r.z + fz * startU],
    prevPos: [r.x + fx * startU, r.elev + GEAR, r.z + fz * startU],
    yaw: r.heading, pitch: 0.02, roll: 0, speed: 0, vy: 0,
    throttle: 0, fuel: course.startFuel, hull: 100,
    grounded: true, airborneOnce: false, stalled: false, inThermal: false,
    time: 0, score: 0, combo: 0, comboTimer: 0,
    parcels: [], parcelReady: 0, events: [],
    windVec: [0, 0, 0], gust: 0, thermalLift: 0,
    autopilot: false, finished: false, crashed: false, crashReason: '',
    touchdown: null, landedOnce: false, finishTimer: -1,
    stats: { rings: 0, ringsTotal: objectives.filter((o) => o.type === 'ring').length,
      drops: 0, dropPoints: 0, fuelRings: 0, bonusRings: 0, maxCombo: 0, thermals: 0 },
    bonusTaken: new Set(), propAngle: 0, shake: 0, warning: '',
  };
}

export function currentObjective(state) {
  return state.objectives[state.objIndex] || null;
}
export function objectivePoint(state) {
  const o = currentObjective(state);
  if (!o) return null;
  if (o.type === 'land') {
    const r = state.course.runway;
    const fx = Math.sin(r.heading), fz = -Math.cos(r.heading);
    return [r.x - fx * (r.len / 2), r.elev + 6, r.z - fz * (r.len / 2)];
  }
  if (o.type === 'drop') return [o.x, heightAt(state.course, o.x, o.z) + 4, o.z];
  return [o.x, o.y, o.z];
}

function emit(state, kind, text, points = 0) {
  state.events.push({ kind, text, points });
}
function award(state, base, text, kind = 'score') {
  state.combo = state.comboTimer > 0 ? state.combo + 1 : 1;
  state.comboTimer = 50;
  state.stats.maxCombo = Math.max(state.stats.maxCombo, state.combo);
  const mult = 1 + 0.25 * Math.min(state.combo - 1, 4);
  const points = Math.round(base * mult);
  state.score += points;
  emit(state, kind, text, points);
  return points;
}
function advance(state) {
  const o = currentObjective(state);
  if (o) o.done = true;
  state.objIndex++;
  const next = currentObjective(state);
  if (next) emit(state, 'objective', next.label);
}

export function dropParcel(state) {
  const o = currentObjective(state);
  if (!o || o.type !== 'drop' || state.grounded || state.parcelReady > 0 || state.finished) return false;
  const fwd = forwardFromYawPitch(state.yaw, state.pitch);
  state.parcels.push({
    pos: [state.pos[0], state.pos[1] - 2.2, state.pos[2]],
    vel: [fwd[0] * state.speed, state.vy - 1, fwd[2] * state.speed],
    age: 0, landed: false, spin: 0,
  });
  state.parcelReady = 2.5;
  emit(state, 'drop', 'Parcel away!');
  return true;
}

// Autopilot assist: flies toward the next beacon, keeps a sane speed, and
// hands back control for the drop and the landing.
export function autopilotInput(state) {
  const target = objectivePoint(state);
  const input = { pitchIn: 0, rollIn: 0, rudder: 0, throttleRate: 0, brake: false };
  if (!target || state.grounded) return input;
  const o = currentObjective(state);
  let aim = target;
  if (o && o.type === 'drop') aim = [target[0], target[1] + 150, target[2]];
  if (o && o.type === 'land') {
    const r = state.course.runway;
    const fx = Math.sin(r.heading), fz = -Math.cos(r.heading);
    aim = [r.x - fx * (r.len / 2 + 460), r.elev + 105, r.z - fz * (r.len / 2 + 460)];
  }
  const dist = Math.hypot(aim[0] - state.pos[0], aim[2] - state.pos[2]);
  const wantYaw = bearingTo(state.pos, aim);
  const yawErr = wrapAngle(wantYaw - state.yaw);
  input.rollIn = clamp(yawErr * 1.5, -0.85, 0.85);
  const altErr = aim[1] - state.pos[1];
  const wantPitch = clamp(Math.atan2(altErr, Math.max(dist, 60)), -0.32, 0.3);
  input.pitchIn = clamp((wantPitch - state.pitch) * 2.6, -1, 1);
  const wantSpeed = o && o.type === 'land' ? 34 : 46;
  const wantThrottle = clamp(0.55 + (wantSpeed - state.speed) * 0.03, 0.25, 0.95);
  input.throttleRate = clamp((wantThrottle - state.throttle) * 2, -1, 1);
  if (o && o.type === 'land' && dist < 650) {
    state.autopilot = false;
    emit(state, 'warn', 'Autopilot off — the landing is yours');
  }
  return input;
}

export function updateRun(state, input, dt) {
  if (state.finished) return;
  const course = state.course;
  state.time += dt;
  state.prevPos = [...state.pos];
  state.comboTimer = Math.max(0, state.comboTimer - dt);
  if (state.comboTimer === 0) state.combo = 0;
  state.parcelReady = Math.max(0, state.parcelReady - dt);
  state.shake = Math.max(0, state.shake - dt * 2.2);

  // Wind: steady flow plus slow gusts (storm route gusts hard).
  const w = course.wind;
  state.gust = w.base + w.gust * (0.5 + 0.5 * Math.sin(state.time * 0.37 + Math.sin(state.time * 0.13) * 2));
  state.windVec = [Math.sin(w.dir) * state.gust, 0, -Math.cos(w.dir) * state.gust];

  // Throttle lever.
  state.throttle = clamp(state.throttle + input.throttleRate * dt * 0.55, 0, 1);
  const engineOn = state.fuel > 0;
  if (engineOn && state.throttle > 0.02)
    state.fuel = Math.max(0, state.fuel - dt * (0.045 + state.throttle * 0.33));
  if (state.fuel === 0 && !state.fuelWarned) {
    state.fuelWarned = true;
    emit(state, 'warn', 'Tank dry — glide her home!');
  }
  state.propAngle += dt * (engineOn ? 4 + state.throttle * 46 : Math.max(0, 12 - state.time));

  if (state.grounded) updateGround(state, input, dt, engineOn);
  else updateAir(state, input, dt, engineOn);

  updateParcels(state, dt);
  updateObjectives(state);
  updateWarnings(state);
}

function updateGround(state, input, dt, engineOn) {
  const course = state.course;
  const { u, v } = runwayLocal(course, state.pos[0], state.pos[2]);
  const onStrip = Math.abs(u) < course.runway.len / 2 + 30 && Math.abs(v) < course.runway.width / 2 + 6;
  const thrust = engineOn ? state.throttle * 13.5 : 0;
  const drag = 0.0038 * state.speed * state.speed + (onStrip ? 0.25 : 1.6);
  const brake = input.brake ? 7.5 : 0;
  state.speed = Math.max(0, state.speed + (thrust - drag - brake) * dt);
  // Steering: rudder and bank keys taxi her; authority grows with speed.
  const steer = (input.rudder + input.rollIn * 0.7) * clamp(state.speed / 16, 0, 1) * 0.55;
  state.yaw += steer * dt * (state.speed > 0.4 ? 1 : 0);
  state.roll = lerp(state.roll, 0, dt * 4);
  state.pitch = lerp(state.pitch, 0.03, dt * 4);
  const fwd = forwardFromYawPitch(state.yaw, 0);
  state.pos[0] += (fwd[0] * state.speed + state.windVec[0] * 0.12) * dt;
  state.pos[2] += (fwd[2] * state.speed + state.windVec[2] * 0.12) * dt;
  const ground = Math.max(heightAt(course, state.pos[0], state.pos[2]), 0);
  state.pos[1] = ground + GEAR;
  state.vy = 0;
  if (!onStrip && state.speed > 17) { // rough grass at speed shakes her apart
    state.shake = Math.min(1, state.shake + dt * 1.6);
    state.hull = Math.max(0, state.hull - dt * 3.2);
    if (state.hull <= 0) return crash(state, 'She shook apart in the rough grass.');
  }
  if (heightAt(course, state.pos[0], state.pos[2]) < -1 && state.speed > 3)
    return crash(state, 'She rolled into the sea.');
  // Rotate.
  if (input.pitchIn > 0.25 && state.speed > 25) {
    state.grounded = false;
    state.airborneOnce = true;
    state.pitch = 0.13;
    state.vy = 2.2;
    emit(state, 'info', 'Airborne — the post is on its way');
  }
  // Rollout finished: the route ends when she stops on the strip.
  if (state.finishTimer >= 0) {
    state.finishTimer -= dt;
    if (state.speed < 5 || state.finishTimer <= 0) finish(state, false);
  }
}

function updateAir(state, input, dt, engineOn) {
  const course = state.course;
  const authority = clamp(state.speed / 34, 0.35, 1.15);
  const targetRoll = input.rollIn * 1.02;
  const targetPitch = input.pitchIn * 0.46 + 0.015;
  state.roll += clamp(targetRoll - state.roll, -2.4 * authority * dt, 2.4 * authority * dt);
  state.pitch += clamp(targetPitch - state.pitch, -1.15 * authority * dt, 1.15 * authority * dt);
  state.stalled = state.speed < STALL_SPEED;
  if (state.stalled) {
    state.pitch = lerp(state.pitch, -0.34, dt * 1.7); // nose drops
    state.roll += Math.sin(state.time * 7.3) * dt * 0.35; // wing rock
    state.shake = Math.min(0.7, state.shake + dt * 1.4);
  }
  // Bank-to-turn, plus a little rudder.
  const turnRate = Math.tan(clamp(state.roll, -1.15, 1.15)) * 9.8 / Math.max(state.speed, 17);
  state.yaw += (turnRate + input.rudder * 0.22 * authority) * dt;
  // Speed: thrust against drag and gravity along the flight path.
  const thrust = engineOn ? state.throttle * 15.5 : 0;
  const drag = 0.0038 * state.speed * state.speed * (1 + Math.abs(state.roll) * 0.35);
  state.speed = clamp(state.speed + (thrust - drag - 9.8 * Math.sin(state.pitch) * 0.88) * dt, 6, 82);
  // Sink: induced drag in turns, big penalty stalled, thermals give it back.
  const load = 1 / Math.max(Math.cos(state.roll), 0.42);
  let sink = (95 / Math.max(state.speed, 12)) * load * 0.5;
  if (state.stalled) sink += (STALL_SPEED - state.speed) * 0.55;
  state.thermalLift = 0;
  for (const t of course.thermals) {
    const d = Math.hypot(state.pos[0] - t.x, state.pos[2] - t.z);
    if (d < t.r && state.pos[1] < t.top) {
      state.thermalLift = Math.max(state.thermalLift, t.strength * (1 - d / t.r));
      if (!state.inThermal) {
        state.inThermal = true;
        state.stats.thermals++;
        emit(state, 'info', 'Thermal! Free climb — circle in it');
      }
    }
  }
  if (state.thermalLift === 0) state.inThermal = false;
  state.vy = Math.sin(state.pitch) * state.speed - sink + state.thermalLift;
  const fwd = forwardFromYawPitch(state.yaw, state.pitch);
  const horiz = Math.cos(state.pitch) * state.speed;
  state.pos[0] += (Math.sin(state.yaw) * horiz + state.windVec[0]) * dt;
  state.pos[2] += (-Math.cos(state.yaw) * horiz + state.windVec[2]) * dt;
  state.pos[1] += state.vy * dt;
  void fwd;
  // Soft world wall: a friendly headwind turns her back.
  const rr = Math.hypot(state.pos[0], state.pos[2]);
  if (rr > WORLD_R) {
    const push = (rr - WORLD_R) / rr;
    state.pos[0] -= state.pos[0] * push * dt * 2.2;
    state.pos[2] -= state.pos[2] * push * dt * 2.2;
    if (!state.wallWarned) { state.wallWarned = true; emit(state, 'warn', 'Open sea — turn back to the coast'); }
  } else state.wallWarned = false;
  if (state.pos[1] > 640) { state.pos[1] = 640; state.vy = Math.min(state.vy, 0); }
  // Ground contact.
  const groundH = heightAt(course, state.pos[0], state.pos[2]);
  const surface = Math.max(groundH, 0);
  if (state.pos[1] - GEAR <= surface) touchdown(state, groundH, surface);
}

function touchdown(state, groundH, surface) {
  const course = state.course;
  const sinkRate = -state.vy;
  const { u, v } = runwayLocal(course, state.pos[0], state.pos[2]);
  const onStrip = Math.abs(u) < course.runway.len / 2 && Math.abs(v) < course.runway.width / 2 + 5;
  const alignErr = Math.abs(wrapAngle(state.yaw - course.runway.heading));
  state.pos[1] = surface + GEAR;
  if (groundH < -0.5) { // water
    emit(state, 'splash', '');
    return crash(state, state.speed > 30
      ? 'She cartwheeled into the sea.' : 'A soggy ditching — the mail got wet.');
  }
  const slope = slopeAt(course, state.pos[0], state.pos[2]);
  if (slope > 0.62 && !onStrip) return crash(state, 'She flew into the hillside.');
  if (sinkRate > 8.5 || Math.abs(state.roll) > 0.62)
    return crash(state, sinkRate > 8.5 ? 'She dropped in too hard and the gear folded.'
      : 'A wingtip caught the ground.');
  // Damage from a firm arrival.
  let damage = 0;
  if (sinkRate > 3.4) damage += (sinkRate - 3.4) * 7;
  if (!onStrip) damage += 9 + state.speed * 0.12;
  if (alignErr > 0.5 && onStrip) damage += 12;
  if (damage > 0) {
    state.hull = Math.max(0, state.hull - damage);
    state.shake = Math.min(1, 0.4 + damage / 40);
    emit(state, 'thud', damage > 16 ? 'That arrival bent something!' : 'A firm arrival');
    if (state.hull <= 0) return crash(state, 'The airframe gave up on touchdown.');
  } else {
    emit(state, 'thud', onStrip ? 'Greaser! Barely a chirp' : 'Down in one piece');
  }
  state.grounded = true;
  state.roll = 0; state.pitch = 0.03;
  state.touchdown = { sinkRate, offset: v, speed: state.speed, u, onStrip, alignErr };
  state.landedOnce = true;
  const o = currentObjective(state);
  // Landing a little short or wide on the flat airfield still ends the route.
  const nearStrip = Math.abs(u) < course.runway.len / 2 + 80 && Math.abs(v) < course.runway.width / 2 + 18;
  if ((onStrip || nearStrip) && (state.course.free || (o && o.type === 'land'))) {
    if (o && o.type === 'land') o.done = true;
    state.finishTimer = 6; // ends once she slows, or after the rollout
    emit(state, 'info', 'Home! Roll her to a stop (B for brakes)');
  } else if (onStrip) {
    emit(state, 'info', 'Touched down early — throttle up and go again, or stop and restart (R)');
  } else {
    emit(state, 'warn', 'Off-strip landing — she can still take off from flat grass');
  }
}

function crash(state, reason) {
  state.crashed = true;
  state.crashReason = reason;
  state.shake = 1;
  emit(state, 'crash', reason);
  finish(state, true);
}
function finish(state, crashed) {
  state.finished = true;
  state.crashed = crashed;
  emit(state, 'finish', crashed ? 'Route lost' : 'Route complete');
}

function updateParcels(state, dt) {
  for (const p of state.parcels) {
    if (p.landed) continue;
    p.age += dt;
    p.spin += dt * 2.4;
    const chute = p.age > 0.85;
    p.vel[1] -= (chute ? 3.2 : 9.8) * dt;
    if (chute) p.vel[1] = Math.max(p.vel[1], -7.5);
    const dragK = chute ? 0.55 : 0.06;
    p.vel[0] += (state.windVec[0] - p.vel[0]) * dragK * dt;
    p.vel[2] += (state.windVec[2] - p.vel[2]) * dragK * dt;
    p.pos[0] += p.vel[0] * dt; p.pos[1] += p.vel[1] * dt; p.pos[2] += p.vel[2] * dt;
    const ground = Math.max(heightAt(state.course, p.pos[0], p.pos[2]), 0);
    if (p.pos[1] <= ground + 0.5) {
      p.pos[1] = ground + 0.5;
      p.landed = true;
      scoreDrop(state, p);
    }
  }
  state.parcels = state.parcels.filter((p) => !p.landed || p.age < 999);
}
function scoreDrop(state, parcel) {
  const o = currentObjective(state);
  if (!o || o.type !== 'drop') return;
  const d = Math.hypot(parcel.pos[0] - o.x, parcel.pos[2] - o.z);
  if (d <= o.r) {
    const bullseye = d <= o.r * 0.28;
    const base = bullseye ? 1000 : Math.round(950 - (d / o.r) * 550);
    state.stats.drops++;
    state.stats.dropPoints += award(state, base,
      bullseye ? 'BULLSEYE! Right in the gold' : `Parcel delivered — ${Math.round(d)} m from centre`, 'drop-hit');
    advance(state);
  } else if (d <= o.r * 2.4) {
    state.stats.drops++;
    state.stats.dropPoints += award(state, 220, `Parcel in the village, ${Math.round(d)} m out — close enough`, 'drop-hit');
    advance(state);
  } else {
    emit(state, 'warn', `Parcel lost ${Math.round(d)} m out — circle back and drop again`);
    state.combo = 0; state.comboTimer = 0;
  }
}

function ringCrossing(state, o) {
  const n = forwardFromYawPitch(o.yaw, 0);
  const c = [o.x, o.y, o.z];
  const dPrev = (state.prevPos[0] - c[0]) * n[0] + (state.prevPos[1] - c[1]) * n[1] + (state.prevPos[2] - c[2]) * n[2];
  const dNow = (state.pos[0] - c[0]) * n[0] + (state.pos[1] - c[1]) * n[1] + (state.pos[2] - c[2]) * n[2];
  const radial = Math.hypot(state.pos[0] - c[0], state.pos[1] - c[1], state.pos[2] - c[2]);
  if (radial < o.r * 0.72) return radial; // forgiving sphere catch
  if (dPrev === 0 || Math.sign(dPrev) === Math.sign(dNow)) return -1;
  const t = Math.abs(dPrev) / (Math.abs(dPrev) + Math.abs(dNow));
  const px = lerp(state.prevPos[0], state.pos[0], t) - c[0];
  const py = lerp(state.prevPos[1], state.pos[1], t) - c[1];
  const pz = lerp(state.prevPos[2], state.pos[2], t) - c[2];
  const inPlane = Math.hypot(px, py, pz);
  return inPlane <= o.r ? inPlane : (inPlane <= o.r * 2.1 ? -2 : -1);
}

function updateObjectives(state) {
  if (state.grounded || state.finished) return;
  // Free flight: any ring, any order, just for joy.
  if (state.course.free && state.course.bonusRings) {
    state.course.bonusRings.forEach((o, i) => {
      if (state.bonusTaken.has(i)) return;
      const radial = ringCrossing(state, o);
      if (radial >= 0) {
        state.bonusTaken.add(i);
        state.stats.bonusRings++;
        award(state, 300, 'Ring threaded!', 'ring');
      }
    });
    return;
  }
  const o = currentObjective(state);
  if (!o || (o.type !== 'ring' && o.type !== 'fuel')) return;
  const radial = ringCrossing(state, o);
  if (radial === -2) {
    if (!o.missWarned || state.time - o.missWarned > 6) {
      o.missWarned = state.time;
      emit(state, 'warn', 'Just outside the ring — circle back');
    }
    return;
  }
  if (radial < 0) return;
  if (o.type === 'fuel') {
    state.fuel = Math.min(100, state.fuel + 46);
    state.stats.fuelRings++;
    award(state, 200, 'Fuel aboard — tank topped up', 'fuel');
  } else {
    state.stats.rings++;
    const centre = 1 - radial / o.r;
    award(state, 300 + Math.round(centre * 320),
      centre > 0.8 ? 'Dead centre through the ring!' : 'Through the ring!', 'ring');
  }
  advance(state);
}

function updateWarnings(state) {
  if (state.finished) return;
  const ground = Math.max(heightAt(state.course, state.pos[0], state.pos[2]), 0);
  const agl = state.pos[1] - ground;
  if (!state.grounded && agl < 26 && state.vy < -4.5) state.warning = 'SINK RATE — PULL UP';
  else if (state.stalled && !state.grounded) state.warning = 'STALL — NOSE DOWN, THROTTLE UP';
  else if (state.fuel < 14 && state.fuel > 0) state.warning = 'FUEL LOW';
  else if (state.hull < 32) state.warning = 'AIRFRAME HURT — LAND GENTLY';
  else state.warning = '';
}

// End-of-route accounting: bonuses, landing grade, letter grade.
export function finishBreakdown(state) {
  const course = state.course;
  const rows = [];
  rows.push(['Flying score', state.score]);
  let total = state.score;
  if (!state.crashed) {
    if (!course.free && course.parTime > 0) {
      const timeBonus = Math.max(0, Math.round((course.parTime - state.time) * 4));
      if (timeBonus > 0) { rows.push([`Ahead of schedule (${fmtTime(state.time)} of ${fmtTime(course.parTime)})`, timeBonus]); total += timeBonus; }
      else rows.push([`Route time ${fmtTime(state.time)}`, 0]);
    }
    const fuelBonus = Math.round(state.fuel * 4);
    rows.push([`Fuel remaining ${Math.round(state.fuel)}%`, fuelBonus]); total += fuelBonus;
    const hullBonus = Math.round(state.hull * 4);
    rows.push([`Airframe ${Math.round(state.hull)}%`, hullBonus]); total += hullBonus;
    const td = state.touchdown;
    if (td && td.onStrip) {
      const sinkPts = Math.max(0, 420 - td.sinkRate * 95);
      const centrePts = Math.max(0, 300 - Math.abs(td.offset) * 17);
      const speedPts = Math.max(0, 220 - Math.abs(td.speed - 27) * 9);
      const landing = Math.round(sinkPts + centrePts + speedPts);
      rows.push([`Landing (sink ${td.sinkRate.toFixed(1)} m/s, ${Math.abs(td.offset).toFixed(0)} m off centre)`, landing]);
      total += landing;
    } else if (td) {
      rows.push(['Landing (off the strip)', 120]); total += 120;
    }
  }
  let grade = 'D';
  if (state.crashed) grade = '—';
  else if (course.free) grade = total > 2400 ? 'S' : total > 1500 ? 'A' : total > 800 ? 'B' : 'C';
  else {
    const ratio = total / course.parScore;
    grade = ratio >= 1.12 ? 'S' : ratio >= 0.92 ? 'A' : ratio >= 0.72 ? 'B' : ratio >= 0.5 ? 'C' : 'D';
  }
  return { rows, total, grade };
}
export function fmtTime(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
export const knots = (ms) => ms * 1.94384;
export const feet = (m) => m * 3.28084;
export { DEG };
