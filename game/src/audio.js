// All sound is synthesised with WebAudio: engine, wind, chimes, thuds and a
// slow evening pad. Nothing is loaded; the first user gesture starts the ctx.
export class GameAudio {
  constructor() {
    this.ctx = null; this.muted = false; this.master = null;
    this.engine = null; this.wind = null; this.padTimer = 0; this.chord = 0;
  }
  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);
    // Engine: two detuned saws through a lowpass, pitch follows throttle.
    const engGain = ctx.createGain(); engGain.gain.value = 0;
    const engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass'; engFilter.frequency.value = 420; engFilter.Q.value = 2.2;
    const osc1 = ctx.createOscillator(); osc1.type = 'sawtooth'; osc1.frequency.value = 62;
    const osc2 = ctx.createOscillator(); osc2.type = 'square'; osc2.frequency.value = 31;
    const putter = ctx.createOscillator(); putter.type = 'sine'; putter.frequency.value = 11;
    const putterGain = ctx.createGain(); putterGain.gain.value = 14;
    putter.connect(putterGain); putterGain.connect(osc1.frequency);
    osc1.connect(engFilter); osc2.connect(engFilter);
    engFilter.connect(engGain); engGain.connect(this.master);
    osc1.start(); osc2.start(); putter.start();
    this.engine = { osc1, osc2, putter, gain: engGain, filter: engFilter };
    // Wind: looped noise through a bandpass, gain follows airspeed.
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = last * 0.72 + w * 0.28; data[i] = last * 2.4; }
    const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 640; bp.Q.value = 0.55;
    const windGain = ctx.createGain(); windGain.gain.value = 0;
    noise.connect(bp); bp.connect(windGain); windGain.connect(this.master);
    noise.start();
    this.wind = { gain: windGain, bp };
    this.nextPad = ctx.currentTime + 0.4;
  }
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.9;
  }
  // Called every frame while flying.
  update(dt, throttle, speed, flying, stalled) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = flying ? 0.25 + throttle * 0.95 : 0;
    this.engine.osc1.frequency.setTargetAtTime(46 + rpm * 86, t, 0.08);
    this.engine.osc2.frequency.setTargetAtTime(23 + rpm * 43, t, 0.08);
    this.engine.putter.frequency.setTargetAtTime(7 + rpm * 15, t, 0.1);
    this.engine.filter.frequency.setTargetAtTime(300 + rpm * 900, t, 0.1);
    this.engine.gain.gain.setTargetAtTime(flying ? 0.05 + throttle * 0.075 : 0, t, 0.12);
    const windAmt = flying ? Math.min(0.24, Math.max(0, (speed - 14) / 260)) : 0;
    this.wind.gain.gain.setTargetAtTime(windAmt, t, 0.18);
    this.wind.bp.frequency.setTargetAtTime(420 + speed * 9, t, 0.2);
    if (stalled && flying) this.stallBeep(dt);
    this.pad(dt, flying);
  }
  stallBeep(dt) {
    this.stallTimer = (this.stallTimer || 0) - dt;
    if (this.stallTimer <= 0) { this.stallTimer = 0.42; this.tone(1180, 0.09, 'square', 0.035); }
  }
  // Gentle two-chord pad under the flight, very quiet.
  pad(dt, flying) {
    if (!this.ctx || !flying) return;
    if (this.ctx.currentTime < this.nextPad) return;
    const chords = [[220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7], [164.8, 220, 329.6]];
    const notes = chords[this.chord++ % chords.length];
    this.nextPad = this.ctx.currentTime + 7.5;
    for (const f of notes) this.tone(f, 7.8, 'triangle', 0.016, 1.6);
    this.tone(notes[0] / 2, 7.8, 'sine', 0.02, 1.2);
  }
  tone(freq, dur, type = 'sine', vol = 0.12, attack = 0.01, when = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.value = freq;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }
  noiseBurst(dur, vol, freq) {
    if (!this.ctx) return;
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start();
  }
  ring(combo = 1) {
    const base = 660 * Math.pow(1.059, Math.min(combo, 8));
    this.tone(base, 0.5, 'sine', 0.14);
    this.tone(base * 1.5, 0.65, 'sine', 0.11, 0.01, 0.07);
    this.tone(base * 2, 0.8, 'triangle', 0.07, 0.01, 0.14);
  }
  fuel() { this.tone(392, 0.3, 'triangle', 0.12); this.tone(587, 0.45, 'triangle', 0.12, 0.01, 0.1); }
  drop() { this.tone(880, 0.35, 'sine', 0.08); this.tone(587, 0.5, 'sine', 0.06, 0.01, 0.12); }
  thud(hard = 0.5) { this.noiseBurst(0.28, 0.12 + hard * 0.3, 240); this.tone(58, 0.3, 'sine', 0.16 + hard * 0.2); }
  splash() { this.noiseBurst(0.7, 0.22, 900); }
  scrape() { this.noiseBurst(0.4, 0.14, 1800); }
  click() { this.tone(740, 0.07, 'triangle', 0.06); }
  radio() { this.tone(1320, 0.06, 'square', 0.03); this.tone(990, 0.08, 'square', 0.03, 0.01, 0.09); }
  fanfare(grade) {
    const notes = grade === 'S' ? [523, 659, 784, 1047, 1319] : [523, 659, 784, 1047];
    notes.forEach((f, i) => this.tone(f, 0.85, 'triangle', 0.13, 0.01, i * 0.13));
  }
  sad() { [392, 370, 349, 311].forEach((f, i) => this.tone(f, 0.7, 'triangle', 0.11, 0.02, i * 0.22)); }
}
