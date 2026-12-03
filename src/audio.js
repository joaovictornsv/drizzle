// The whole soundscape is synthesised here: rain, and a slow generative pad
// with sparse bell notes. No audio files, and no sound effects by design.
//
// A map may bring its own score (chords, the notes the bells pick from, how the
// pad sounds) and one more bed of its own, such as the village's harbour: see
// the `score` given to AudioSys.

const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
const CHORDS = [
  [38, 50, 57, 60, 64, 65], // Dm9
  [34, 46, 53, 57, 62, 65], // Bbmaj7
  [41, 48, 57, 60, 64, 67], // Fmaj9
  [36, 48, 55, 57, 64, 67], // C6
  [38, 50, 57, 60, 64, 65], // Dm9
  [43, 50, 58, 62, 65, 69], // Gm9
  [34, 46, 53, 57, 62, 65], // Bbmaj7
  [33, 45, 52, 55, 62, 64], // A7sus
];
const SCALE = [62, 65, 67, 69, 72, 74, 77, 79, 81];
const CHORD_LEN = 11;

export class AudioSys {
  // score: { chords, scale, chordLen, wave, pad } for the music, each optional, and
  // bed: { kind, name, vol, start(sys, bus), update(sys, s, t) } for a bed of the map's own.
  constructor(score = {}) {
    this.ctx = null;
    this.muted = false;
    this.score = { chords: CHORDS, scale: SCALE, chordLen: CHORD_LEN, wave: 'sawtooth', pad: 0.03, ...score };
    this.bed = score.bed || null;
    // Listener settings: volume 0..1 and on/off for each bed.
    this.vol = { music: 0.4, rain: 0.05 };
    this.on = { music: true, rain: true };
    if (this.bed) { this.vol[this.bed.kind] = this.bed.vol; this.on[this.bed.kind] = true; }
    this.kinds = Object.keys(this.vol);
    try {
      const saved = JSON.parse(localStorage.getItem('drizzle.sound') || 'null');
      if (saved) { Object.assign(this.vol, saved.vol); Object.assign(this.on, saved.on); }
    } catch { /* storage unavailable: keep defaults */ }
  }

  // Bus gain for a setting. Squared so the slider feels even to the ear.
  // Rain tops out well below the music on purpose: it is a backdrop.
  level(kind) {
    if (!this.on[kind]) return 0;
    const v = this.vol[kind];
    return (kind === 'music' ? 1.4 : kind === 'rain' ? 2.0 : 1.6) * v * v;
  }

  apply(ramp = 0.15) {
    try { localStorage.setItem('drizzle.sound', JSON.stringify({ vol: this.vol, on: this.on })); } catch { /* ignore */ }
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.musicG.gain.setTargetAtTime(this.level('music'), t, ramp);
    this.rainBus.gain.setTargetAtTime(this.level('rain'), t, ramp);
    if (this.bed) this.bedBus.gain.setTargetAtTime(this.level(this.bed.kind), t, ramp);
  }

  setVolume(kind, v) {
    this.vol[kind] = Math.max(0, Math.min(1, v));
    if (this.vol[kind] > 0) this.on[kind] = true;
    this.apply();
  }

  toggle(kind) {
    this.on[kind] = !this.on[kind];
    this.apply(0.4);
    return this.on[kind];
  }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    const now = ctx.currentTime;

    this.master = ctx.createGain();
    this.master.gain.value = 0.0001;
    this.master.gain.setTargetAtTime(0.9, now, 1.5);
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp);
    comp.connect(ctx.destination);

    this.noiseBuf = this.makeNoise(4);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(4.5);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.reverb.connect(wet);
    wet.connect(this.master);

    // Rain: a soft hiss plus a low wash; muffled when you are in the car.
    this.rainBus = this.gain(this.level('rain'));
    this.rainBus.connect(this.master);
    this.rainLP = this.filter('lowpass', 4200);
    this.rainG = this.gain(0.1);
    this.chain(this.noise(), this.filter('highpass', 450), this.rainLP, this.rainG, this.rainBus);
    this.rumbleG = this.gain(0.06);
    this.chain(this.noise(), this.filter('lowpass', 240), this.rumbleG, this.rainBus);

    // Music: pads through a slow filter, bells through a feedback delay.
    this.musicG = this.gain(this.level('music'));
    this.musicG.connect(this.master);
    this.musicG.connect(this.reverb);
    this.padLP = this.filter('lowpass', 800, 0.5);
    this.padLP.connect(this.musicG);
    this.delay = ctx.createDelay(1.5);
    this.delay.delayTime.value = 0.52;
    const fb = this.gain(0.42);
    this.chain(this.delay, fb, this.delay);
    this.delay.connect(this.musicG);
    this.chordIdx = 0;
    this.nextChord = now + 0.6;
    this.nextNote = now + 5;

    // The map's own bed, if it has one.
    if (this.bed) {
      this.bedBus = this.gain(this.level(this.bed.kind));
      this.bedBus.connect(this.master);
      this.bed.start(this, this.bedBus);
    }
  }

  gain(v) { const g = this.ctx.createGain(); g.gain.value = v; return g; }
  filter(type, f, q = 0.707) { const n = this.ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; }
  chain(...nodes) { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); }
  noise() { const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true; s.start(0, Math.random() * 3); return s; }

  makeNoise(sec) {
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate * sec, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  makeImpulse(sec) {
    const n = this.ctx.sampleRate * sec;
    const b = this.ctx.createBuffer(2, n, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2.6;
    }
    return b;
  }

  playChord(t) {
    const { chords, chordLen, wave, pad } = this.score;
    const notes = chords[this.chordIdx++ % chords.length];
    const end = t + chordLen;
    notes.forEach((m, i) => {
      const bass = i === 0;
      const g = this.gain(0);
      const peak = bass ? 0.16 : pad;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + (bass ? 2 : 3.5));
      g.gain.setValueAtTime(peak, end - 1);
      g.gain.linearRampToValueAtTime(0, end + 5);
      g.connect(bass ? this.musicG : this.padLP);
      for (const det of bass ? [0] : [-7, 7]) {
        const o = this.ctx.createOscillator();
        o.type = bass ? 'sine' : wave;
        o.frequency.value = mtof(m);
        o.detune.value = det;
        o.connect(g);
        o.start(t);
        o.stop(end + 5.2);
      }
    });
  }

  playBell(t) {
    const f = mtof(this.score.scale[Math.floor(Math.random() * this.score.scale.length)]);
    const g = this.gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.07, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 3.2);
    g.connect(this.musicG);
    g.connect(this.delay);
    for (const [mul, amp] of [[1, 1], [2, 0.3], [3.01, 0.08]]) {
      const o = this.ctx.createOscillator(), og = this.gain(amp);
      o.type = 'sine';
      o.frequency.value = f * mul;
      o.connect(og); og.connect(g);
      o.start(t); o.stop(t + 3.4);
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.9, this.ctx.currentTime, 0.1);
    return this.muted;
  }

  // s: { inCar, focus, hour, night, ... }; rain: how hard it is raining, 0 to 1.
  // Rain is muffled inside the car. A map's own bed is handed the same s.
  update(s, rain) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    this.rainLP.frequency.setTargetAtTime(s.inCar ? 1200 : 4200, t, 0.3);
    this.rainG.gain.setTargetAtTime((s.inCar ? 0.06 : 0.1) * rain, t, 0.5);
    this.rumbleG.gain.setTargetAtTime(0.075 * rain, t, 0.5);
    this.padLP.frequency.setTargetAtTime(700 + 350 * Math.sin(t * 0.07), t, 0.5);
    // After a long pause (tab hidden), skip ahead rather than play catch-up.
    if (this.nextChord < t - 1) this.nextChord = t + 0.2;
    if (t > this.nextChord - 0.3) { this.playChord(this.nextChord); this.nextChord += this.score.chordLen; }
    if (t > this.nextNote) {
      this.playBell(t + 0.05);
      if (Math.random() < 0.35) this.playBell(t + 0.05 + (Math.random() < 0.5 ? 0.52 : 1.04));
      this.nextNote = t + 1.6 + Math.random() * 5;
    }
    if (this.bed) this.bed.update(this, s, t);
  }
}
