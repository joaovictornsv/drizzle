// Routes in the village: a list of places that the game walks or flies through
// by itself. It does what tour.js does on the island and is used by main.js in
// the same way; only the ways are different. On foot it keeps to the lanes, the
// quay, the stairways and the pier. In the seaplane it takes off from the water
// and flies over each stop in turn. After the last it comes down there if that is
// on the water, and taxis to it; otherwise it goes on circling the bay.
import { LIMIT, MID, LANES, STEP, SEA } from './land.js';
import { nameAt } from './chart.js';
import { plan, QTOP, MOLE_TOP } from './town.js';
import { CEILING, FLOAT } from './plane.js';

export const MAX_STOPS = 8;
const CRUISE = 60; // metres up a flight holds, unless it began higher
const OVER = 24; // metres a flight keeps above the land ahead of it
const NEAR = 45; // metres from a lane a stop may be and still be walked to
const GLIDE = 0.2; // the slope a flight comes down at to a last stop on the water
const BERTH = 12; // metres from that stop it stops at
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const facing = (dx, dz) => Math.atan2(-dx, -dz); // yaw 0 looks north, down -z

// --- the way on foot --------------------------------------------------------
// Every point of every lane is somewhere to walk through; points of two lanes
// that lie close together are where one lane is left for the other.
let web = null;
function ways() {
  if (web) return web;
  const X = [], Z = [], Y = [], W = [], of = [], next = [];
  const link = (a, b) => { const d = Math.hypot(X[a] - X[b], Z[a] - Z[b]); next[a].push(b, d); next[b].push(a, d); };
  const lay = (n, w, id, at) => {
    for (let i = 0; i < n; i++) {
      const [x, y, z] = at(i);
      X.push(x); Y.push(y); Z.push(z); W.push(w); of.push(id); next.push([]);
      if (i) link(X.length - 2, X.length - 1);
    }
  };
  for (const L of LANES) lay(L.n, L.w, L.index, (i) => [L.x[i], L.kind === 'quay' ? QTOP : L.y[i], L.z[i]]);
  // The pier is not a lane on the ground, but it is walked like one.
  const pier = plan().pier, from = pier.z0 - 6;
  lay(Math.floor((pier.z1 - 3 - from) / STEP), 4, -1, (i) => [pier.x, i < 3 ? QTOP : pier.y, from + i * STEP]);
  // Nor is the breakwater: along the top of it, from the shore to just short of the light at its end.
  const mole = plan().mole, mx = [], mz = [];
  for (let k = 1; k < mole.length; k++) {
    const [ax, az] = mole[k - 1], [bx, bz] = mole[k], steps = Math.ceil(Math.hypot(bx - ax, bz - az) / STEP);
    for (let j = k > 1 ? 1 : 0; j <= steps; j++) { mx.push(ax + ((bx - ax) * j) / steps); mz.push(az + ((bz - az) * j) / steps); }
  }
  const shoreEnd = X.length;
  lay(mx.length - 2, 5, -2, (i) => [mx[i], MOLE_TOP, mz[i]]);
  for (let a = 0; a < X.length; a++) for (let b = a + 1; b < X.length; b++) {
    if (of[a] === of[b] || Math.abs(X[a] - X[b]) > 8 || Math.abs(Z[a] - Z[b]) > 8) continue;
    if (Math.hypot(X[a] - X[b], Z[a] - Z[b]) < Math.max(W[a], W[b]) / 2 + 1) link(a, b);
  }
  // It leaves the shore a few steps beyond where the quay ends: over the ground between the two.
  let to = 0;
  for (let i = 1; i < shoreEnd; i++) if (Math.hypot(X[i] - mx[0], Z[i] - mz[0]) < Math.hypot(X[to] - mx[0], Z[to] - mz[0])) to = i;
  link(shoreEnd, to);
  return (web = { X, Y, Z, next, n: X.length });
}
function nearest(x, z) {
  const { X, Z, n } = ways();
  let best = -1, bd = Infinity;
  for (let i = 0; i < n; i++) { const d = (X[i] - x) ** 2 + (Z[i] - z) ** 2; if (d < bd) { bd = d; best = i; } }
  return [best, Math.sqrt(bd)];
}
// How far (x, z) is from the nearest lane: a walk can end there if that is not far.
export const laneNear = (x, z) => { const [i, d] = nearest(x, z), w = ways(); return { x: w.X[i], y: w.Y[i], z: w.Z[i], d }; };

// Points to walk through, in order, from (px, pz) to the lane point nearest (sx, sz). Null if there is none near.
function lanes(px, pz, sx, sz) {
  const { X, Y, Z, next, n } = ways(), [a] = nearest(px, pz), [b, off] = nearest(sx, sz);
  if (off > NEAR) return null;
  const dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  dist[a] = 0;
  for (;;) {
    let at = -1, best = Infinity;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; at = i; }
    if (at < 0 || at === b) break;
    done[at] = 1;
    const e = next[at];
    for (let k = 0; k < e.length; k += 2) if (best + e[k + 1] < dist[e[k]]) { dist[e[k]] = best + e[k + 1]; prev[e[k]] = at; }
  }
  if (dist[b] === Infinity) return null;
  const pts = [];
  for (let i = b; i >= 0; i = prev[i]) pts.push({ x: X[i], y: Y[i], z: Z[i] });
  pts.reverse();
  // Already past the first few? Then do not walk back to them.
  while (pts.length > 1 && Math.hypot(pts[1].x - px, pts[1].z - pz) < Math.hypot(pts[1].x - pts[0].x, pts[1].z - pts[0].z) + 1) pts.shift();
  return pts;
}

export class Tour {
  // say(text): show a message. hop(x, z, y): put the walker there (used when stuck).
  constructor(player, car, city, input, { say, hop }) {
    Object.assign(this, { player, car, city, input, say, hop });
    this.stops = []; // { x, z, name } in the order they will be visited
    this.loop = false;
    this.on = false;
    this.kind = 'walk'; // or 'drive'
    this.run = [];
    this.i = 0;
    this.path = null;
    this.steer = { steer: 0, thr: 0, lift: 0 };
    this.way = 0; // afloat: the heading with open water ahead, and when it was last looked for
    this.wayAt = -9;
  }

  add(x, z) {
    const last = this.stops[this.stops.length - 1];
    if (!Number.isFinite(x) || !Number.isFinite(z) || Math.hypot(x - MID.x, z - MID.z) > LIMIT) return false;
    if (this.stops.length >= MAX_STOPS || (last && Math.hypot(last.x - x, last.z - z) < 6)) return false;
    const s = { x, z, name: nameAt(x, z) };
    this.stops.push(s);
    if (this.on) this.run.push(s);
    return true;
  }

  remove(i) { this.stop(); this.stops.splice(i, 1); }
  clear() { this.stop(); this.stops.length = 0; }

  get next() { return this.on ? this.run[this.i].name : ''; }
  get round() { return this.loop && this.run.some((s) => Math.hypot(s.x - this.run[0].x, s.z - this.run[0].z) > 30); }

  begin(kind) {
    if (!this.stops.length) return;
    const at = kind === 'walk' ? this.player.pos : this.car.pos;
    this.kind = kind;
    this.run = this.stops.length > 1 ? this.stops.slice() : [{ x: at.x, z: at.z, name: nameAt(at.x, at.z) }, this.stops[0]];
    this.on = true;
    this.t = 0;
    this.idle = 9;
    this.alt = clamp(Math.max(CRUISE, this.car.pos.y), CRUISE, CEILING - 30);
    this.wayAt = -9;
    this.up = false; // it has been in the air
    this.taxi = false; // it has come down again, at the end
    this.head(1);
  }

  head(i) {
    this.i = i;
    this.path = null;
  }

  reached() {
    if (this.i + 1 < this.run.length) this.head(this.i + 1);
    else if (this.round) this.head(0);
    else {
      const name = this.next, flying = this.kind === 'drive';
      this.stop();
      // A seaplane cannot stop in the air: it goes on round the bay until you take it.
      if (flying) { this.car.hold = this.car.pos.y; this.car.autopilot = true; }
      this.say(flying ? `Over ${name}. Circling the bay: steer to take over` : `Arrived: ${name}`);
    }
  }

  stop() {
    this.on = false;
    this.hold();
  }

  hold() {
    this.player.auto = null;
    this.car.guide = null;
  }

  // Flying the last leg of a route that ends there, to a stop on the water: it comes down on it.
  get alighting() {
    const s = this.run[this.i];
    return this.kind === 'drive' && this.i === this.run.length - 1 && !this.round && this.city.water(s.x, s.z);
  }

  update(dt) {
    if (!this.on) return;
    this.t += dt;
    if (this.kind === 'walk') this.walk(dt); else this.fly(dt);
  }

  walk(dt) {
    const { player, input } = this, p = player.pos;
    if (!this.path) {
      const s = this.run[this.i];
      this.path = lanes(p.x, p.z, s.x, s.z);
      if (!this.path) { this.stop(); this.say('No way there on foot'); return; }
      this.wi = 0;
      this.fresh();
    }
    let w = this.path[this.wi], dx = w.x - p.x, dz = w.z - p.z, d = Math.hypot(dx, dz);
    const last = this.wi === this.path.length - 1;
    if (d < (last ? 0.6 : 1.5)) {
      if (last) { this.reached(); return; }
      w = this.path[++this.wi]; dx = w.x - p.x; dz = w.z - p.z; d = Math.hypot(dx, dz);
      this.fresh();
    }
    let dir = facing(dx, dz);

    // Something in the way (a bench, a wall when setting off from a doorstep):
    // step round it, one side then the other. If that does not help, skip ahead.
    if (d < this.near - 0.05) { this.near = d; this.stall = 0; this.dodgeAt = 1.2; } else this.stall += dt;
    if (this.stall > 7) { this.fresh(); this.hop(w.x, w.z, w.y); return; }
    if (this.stall > this.dodgeAt) { this.dodgeAt = this.stall + 1.9; this.dodge = 0.7; this.side = -this.side; }
    if (this.dodge > 0) { this.dodge -= dt; dir += this.side * 1.2; }
    player.auto = dir;

    // The eyes are yours while the mouse moves. Left alone they drift to the way ahead, wandering a little.
    if (input.mx || input.my) this.idle = 0; else this.idle += dt;
    if (this.idle > 2.5) {
      const n = this.path[Math.min(this.path.length - 1, this.wi + 3)];
      const ahead = n !== w ? facing(n.x - p.x, n.z - p.z) : facing(dx, dz);
      const k = 1 - Math.exp(-dt * 2), t = this.t;
      player.yaw += angDiff(ahead + 0.2 * Math.sin(t * 0.19) + 0.07 * Math.sin(t * 0.61), player.yaw) * k;
      player.pitch += (0.02 + 0.05 * Math.sin(t * 0.13) - player.pitch) * k;
    }
  }

  fresh() {
    this.near = Infinity; this.stall = 0; this.dodgeAt = 1.2; this.dodge = 0;
    this.side = this.side || 1;
  }

  // Is there water all the way along a heading, far enough to get off it?
  open(yaw) {
    const { city, car } = this, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    for (let d = 6; d <= 150; d += 6) if (!city.water(car.pos.x + fx * d, car.pos.z + fz * d)) return false;
    return true;
  }

  fly(dt) {
    const { car, city, input } = this, p = car.pos, s = this.run[this.i];
    const dx = s.x - p.x, dz = s.z - p.z, d = Math.hypot(dx, dz), g = this.steer;
    let want = facing(dx, dz);
    car.guide = g;
    const down = this.alighting;

    if (car.afloat && down && this.up && !this.taxi) { this.taxi = true; this.fresh(); }
    if (car.afloat && this.taxi) {
      // Down on the water: on to the stop slowly, too slowly to lift off, and stop there,
      // or where it gets no nearer (the quay, a moored plane).
      const err = angDiff(want, car.yaw), turning = Math.abs(err) > 1.2; // turning round on the spot is not stuck
      if (turning || d < this.near - 0.5) { this.near = d; this.stall = 0; } else this.stall += dt;
      const done = d < BERTH || this.stall > 4;
      g.steer = d < BERTH ? 0 : clamp(err * 2, -1, 1);
      g.lift = 0;
      g.thr = done || turning ? 0 : clamp(d / 120, 0.05, 0.2) / car.pace;
      if (done && car.speed < 0.5) { const name = this.next; this.stop(); this.say(`Down on the water: ${name}`); }
      return;
    }
    if (car.afloat) {
      // Taking off: the heading nearest the stop's that has open water ahead, full power, and up.
      if (this.t - this.wayAt > 0.4) {
        this.wayAt = this.t;
        this.way = want;
        for (let k = 0; k <= 12; k++) {
          if (this.open(want + k * 0.26)) { this.way = want + k * 0.26; break; }
          if (this.open(want - k * 0.26)) { this.way = want - k * 0.26; break; }
        }
      }
      const err = angDiff(this.way, car.yaw);
      g.steer = clamp(err * 2.5, -1, 1);
      g.thr = Math.abs(err) < 0.5 ? 1 : 0.3; // turn first, then run
      g.lift = 1;
      return;
    }
    this.up = true;
    if (d < 38 && !down) { this.reached(); return; }

    // Space and Shift move the height it holds. Higher where the land ahead is.
    this.alt = clamp(this.alt + input.axis(['ShiftLeft', 'ShiftRight'], ['Space']) * 20 * dt, 25, CEILING - 30);
    // Coming down to the last stop: lower the nearer it is, down to the water short of it.
    let need = down ? Math.min(this.alt, SEA + FLOAT - 3 + Math.max(0, d - 60) * GLIDE) : this.alt;
    const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw);
    for (let a = 30; a <= (down ? Math.min(240, d) : 240); a += 30) {
      const x = p.x + fx * a, z = p.z + fz * a;
      if (!city.water(x, z)) need = Math.max(need, city.groundY(x, z) + 14 + OVER);
    }
    // Keep inside the play area: turn for the middle of the bay when the stop is past its edge.
    if (Math.hypot(p.x - MID.x, p.z - MID.z) > LIMIT - 40) want = facing(MID.x - p.x, MID.z - p.z);
    g.steer = clamp(angDiff(want, car.yaw) * 1.8, -1, 1);
    g.thr = down ? Math.min(0.6, clamp(d / 300, 0.2, 0.6) / car.pace) : 0.6; // power off as it comes in, to the same speed at any pace
    g.lift = clamp((Math.min(need, CEILING - 10) - p.y) / 8, -0.5, 1);
    if (!down && p.y < SEA + 12 && g.lift < 0.3) g.lift = 0.3; // never back onto the water before the end
  }
}
