// What the village sounds like: its own slow tune, and the harbour as a bed of
// its own: waves, gulls, ropes creaking at the moorings, the chapel bell. All of
// it is made here from noise and a few oscillators, as audio.js makes the rain.
import { CHAPEL, inland } from './land.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// A warm major tune, slower than the island's, on a softer wave.
export const SCORE = {
  chords: [
    [43, 55, 59, 62, 66, 69], // Gmaj7
    [40, 52, 59, 62, 64, 67], // Em7
    [36, 48, 55, 59, 64, 67], // Cmaj7
    [38, 50, 57, 62, 66, 69], // D
    [43, 55, 59, 62, 66, 71], // Gmaj7
    [35, 47, 54, 59, 62, 66], // Bm
    [36, 48, 55, 60, 64, 69], // C6
    [38, 50, 57, 60, 64, 67], // D7sus
  ],
  scale: [62, 64, 67, 69, 71, 74, 76, 79, 81],
  chordLen: 13,
  wave: 'triangle',
  pad: 0.075,
};

export const HARBOUR = {
  kind: 'sea', name: 'Harbour', vol: 0.4,

  start(sys, bus) {
    this.bus = bus;
    this.far = sys.gain(0.35); // what should ring: sent through the reverb as well
    this.far.connect(sys.reverb);
    // Waves: a wash of noise that swells and draws back, and a low rumble under it.
    this.wash = sys.gain(0);
    sys.chain(sys.noise(), sys.filter('highpass', 280), this.washLP = sys.filter('lowpass', 1500), this.wash, bus);
    this.deep = sys.gain(0);
    sys.chain(sys.noise(), sys.filter('lowpass', 150), this.deep, bus);
    const now = sys.ctx.currentTime;
    this.nextGull = now + 4; this.nextCreak = now + 6; this.nextBell = now + 25;
    this.hour = -1;
    this.ringing = 0; // until when the bell is busy
  },

  // One cry of a gull: a thin tone that falls and wavers.
  cry(sys, t, f, len, amp) {
    const ctx = sys.ctx, o = ctx.createOscillator(), g = sys.gain(0), lp = sys.filter('bandpass', f * 1.1, 1.6);
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f * 0.86, t);
    o.frequency.linearRampToValueAtTime(f * 1.12, t + len * 0.22);
    o.frequency.exponentialRampToValueAtTime(f * 0.7, t + len);
    const vib = ctx.createOscillator(), vg = sys.gain(f * 0.035);
    vib.frequency.value = 27;
    vib.connect(vg); vg.connect(o.frequency);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + len * 0.18);
    g.gain.exponentialRampToValueAtTime(0.0004, t + len);
    sys.chain(o, lp, g, this.bus);
    g.connect(this.far);
    o.start(t); vib.start(t); o.stop(t + len + 0.05); vib.stop(t + len + 0.05);
  },

  // A rope taking the strain: a low rasp that slides up a little.
  creak(sys, t, amp) {
    const o = sys.ctx.createOscillator(), g = sys.gain(0), bp = sys.filter('bandpass', 620 + Math.random() * 500, 7);
    const f = 62 + Math.random() * 50, len = 0.35 + Math.random() * 0.55;
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f, t);
    o.frequency.linearRampToValueAtTime(f * (1.1 + Math.random() * 0.3), t + len);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + len * 0.3);
    g.gain.linearRampToValueAtTime(0, t + len);
    sys.chain(o, bp, g, this.bus);
    o.start(t); o.stop(t + len + 0.05);
  },

  // One stroke of the chapel bell.
  toll(sys, t, amp) {
    const g = sys.gain(amp);
    g.connect(this.bus); g.connect(this.far);
    for (const [mul, a, dec] of [[0.5, 0.5, 5], [1, 1, 4.2], [1.19, 0.5, 3], [1.5, 0.3, 2.4], [2, 0.42, 1.8], [2.51, 0.14, 1.1], [3.01, 0.1, 0.8]]) {
      const o = sys.ctx.createOscillator(), og = sys.gain(0);
      o.frequency.value = 311 * mul;
      og.gain.setValueAtTime(0, t);
      og.gain.linearRampToValueAtTime(a * 0.16, t + 0.012);
      og.gain.exponentialRampToValueAtTime(0.0003, t + dec);
      o.connect(og); og.connect(g);
      o.start(t); o.stop(t + dec + 0.1);
    }
  },

  // s: { inCar, rain, focus, hour, night } from main.js.
  update(sys, s, t) {
    if (!s.focus) return;
    const { x, y, z } = s.focus, off = inland(x, z);
    // How much of the sea is heard: all of it at the water's edge, little up the hill or high above it.
    const shore = clamp(1 - Math.max(0, off) / 260, 0.18, 1) * clamp(1 - (y - 20) / 220, 0.25, 1) * (s.inCar ? 0.55 : 1);
    const harbour = clamp(1 - Math.hypot(x - 10, z - 20) / 330, 0, 1) * (s.inCar ? 0.5 : 1);
    const swell = 0.5 + 0.5 * Math.sin(t * 0.52 + Math.sin(t * 0.13) * 1.4), surge = swell * swell;
    this.wash.gain.setTargetAtTime((0.025 + 0.11 * surge) * shore, t, 0.4);
    this.washLP.frequency.setTargetAtTime(700 + 1500 * surge, t, 0.4);
    this.deep.gain.setTargetAtTime((0.05 + 0.1 * surge) * shore, t, 0.6);

    // Gulls call by day, more of them near the boats; a few are still up after dark.
    if (t > this.nextGull) {
      const n = 2 + Math.floor(Math.random() * 4), f = 1250 + Math.random() * 650, amp = (0.012 + 0.03 * Math.random()) * (0.3 + 0.7 * Math.max(harbour, shore * 0.6));
      let at = t + 0.05;
      for (let i = 0; i < n; i++) { const len = i ? 0.2 + Math.random() * 0.14 : 0.5; this.cry(sys, at, f * (1 - i * 0.03), len, amp); at += len + 0.06 + Math.random() * 0.1; }
      this.nextGull = t + (3 + Math.random() * 10) * (1 + 3.5 * s.night);
    }
    // Ropes and timbers creak where the boats lie.
    if (t > this.nextCreak) {
      if (harbour > 0.25 && off < 30 && y < 30 && !s.inCar) { this.creak(sys, t + 0.05, 0.05 * harbour); if (Math.random() < 0.4) this.creak(sys, t + 0.7 + Math.random() * 0.5, 0.035 * harbour); }
      this.nextCreak = t + 2.5 + Math.random() * 7;
    }
    // The bell: the hours when the clock passes one, and a few strokes every so often besides.
    const far = clamp(1.25 - Math.hypot(x - CHAPEL.x, z - CHAPEL.z) / 620, 0.12, 1), hour = Math.floor(s.hour ?? 0);
    let strokes = 0;
    if (this.hour >= 0 && hour !== this.hour) strokes = hour % 12 || 12;
    else if (t > this.nextBell) strokes = 3;
    this.hour = hour;
    if (strokes && t > this.ringing) { // not while it is still striking: holding T runs the hours by
      this.ringing = t + strokes * 2.3 + 3;
      for (let i = 0; i < strokes; i++) this.toll(sys, t + 0.1 + i * 2.3, 0.5 * far * far);
      this.nextBell = t + strokes * 2.3 + 70 + Math.random() * 80;
    }
  },
};
