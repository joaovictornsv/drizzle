import { CELL, HS, MAX_ALT } from './config.js';
import { SIZE, HALF, DISTRICTS, cell, landmarkAt } from './map.js';

export const MAX_STOPS = 8;
const LANE = 2; // metres from the middle of a street to where a flight ends: over the road
const WALK = HS + 1.8; // ... and to the line a walker keeps to: on the pavement, clear of the lamps at the kerb
const FAR = CELL - WALK;
const TURN = 15; // metres a corner counts for, so a walk prefers long straight streets
const CRUISE = 55; // metres up a flight holds, unless it began higher
const CLEAR = 14; // metres a flight keeps above the roofs under it
const LOOK = 220; // metres ahead a flight looks for roofs to climb over
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
// Yaw that faces along (dx, dz): yaw 0 looks north, down -z.
const facing = (dx, dz) => Math.atan2(-dx, -dz);

export const stopName = (s) => (landmarkAt(s.cx, s.cz) || DISTRICTS[cell(s.cx, s.cz)]).name;

// --- the way on foot --------------------------------------------------------
// A walker keeps to the pavement round a block. The corners of that ring are
// where it steps over a street to the next block, and what a way is found
// between: 0 north-west, 1 north-east, 2 south-east, 3 south-west.
const CX = [WALK, FAR, FAR, WALK], CZ = [WALK, WALK, FAR, FAR];
// On a block's own ground, as opposed to the street round it.
const paved = (x, z) => {
  const lx = x - Math.floor(x / CELL) * CELL, lz = z - Math.floor(z / CELL) * CELL;
  return lx > HS && lx < CELL - HS && lz > HS && lz < CELL - HS;
};
const land = (col, row) => cell(col - HALF, row - HALF) !== '~';

// Smallest-first queue of (cost, state) pairs.
class Heap {
  constructor() { this.c = []; this.s = []; }
  get size() { return this.c.length; }
  push(cost, state) {
    const { c, s } = this;
    let i = c.length;
    c.push(cost); s.push(state);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (c[p] <= cost) break;
      c[i] = c[p]; s[i] = s[p];
      i = p;
    }
    c[i] = cost; s[i] = state;
  }
  pop() {
    const { c, s } = this, top = s[0], cost = c.pop(), state = s.pop(), n = c.length;
    if (n) {
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= n) break;
        if (k + 1 < n && c[k + 1] < c[k]) k++;
        if (c[k] >= cost) break;
        c[i] = c[k]; s[i] = s[k];
        i = k;
      }
      c[i] = cost; s[i] = state;
    }
    return top;
  }
}

// Points to walk through, in order, from (px, pz) to the stop beside block
// (cx, cz): the middle of the pavement along its west side. Null if there is no way.
export function streets(px, pz, cx, cz) {
  const pc = Math.floor(px / CELL), pr = Math.floor(pz / CELL);
  if (cell(pc, pr) === '~' || cell(cx, cz) === '~') return null;
  // Join the ring of the block you are in at its nearest side: 0 north, 1 east, 2 south, 3 west.
  // Side s runs between corners s and s + 1.
  const lx = clamp(px - pc * CELL, WALK, FAR), lz = clamp(pz - pr * CELL, WALK, FAR);
  const gaps = [lz - WALK, FAR - lx, FAR - lz, lx - WALK];
  const side = gaps.indexOf(Math.min(...gaps));
  const join = { x: pc * CELL + (side === 1 ? FAR : side === 3 ? WALK : lx), z: pr * CELL + (side === 0 ? WALK : side === 2 ? FAR : lz) };
  const end = { x: cx * CELL + WALK, z: cz * CELL + CELL / 2 };
  if (pc === cx && pr === cz && side === 3) return [join, end];

  // Shortest way over the corners. A state is a corner and the axis it was
  // reached along (0 east-west, 1 north-south), so that turning can cost extra.
  const node = (col, row, k) => (row * SIZE + col) * 4 + k;
  const dist = new Float64Array(SIZE * SIZE * 8).fill(Infinity), prev = new Int32Array(SIZE * SIZE * 8).fill(-1);
  const heap = new Heap();
  const reach = (state, cost, from) => {
    if (cost >= dist[state]) return;
    dist[state] = cost; prev[state] = from;
    heap.push(cost, state);
  };
  const col0 = pc + HALF, row0 = pr + HALF;
  for (const k of [side, (side + 1) % 4]) {
    reach(node(col0, row0, k) * 2 + (side & 1), Math.abs(join.x - pc * CELL - CX[k]) + Math.abs(join.z - pr * CELL - CZ[k]), -1);
  }
  while (heap.size) {
    const cost = heap.c[0], state = heap.pop();
    if (cost > dist[state]) continue; // an older, longer way to the same state
    const axis = state & 1, at = state >> 1, k = at & 3, col = (at >> 2) % SIZE, row = Math.floor((at >> 2) / SIZE);
    const go = (to, ax, len) => reach(to * 2 + ax, cost + len + (ax === axis ? 0 : TURN), state);
    // Along the two sides of this block that meet here.
    go(node(col, row, (k + 1) % 4), k & 1, FAR - WALK);
    go(node(col, row, (k + 3) % 4), (k + 1) & 1, FAR - WALK);
    // Over the street to the block beside, where there is one.
    const nc = col + (CX[k] === WALK ? -1 : 1), nr = row + (CZ[k] === WALK ? -1 : 1);
    if (land(nc, row)) go(node(nc, row, k ^ 1), 0, 2 * WALK);
    if (land(col, nr)) go(node(col, nr, 3 - k), 1, 2 * WALK);
  }
  // The stop is on the west side, between corners 0 and 3.
  let best = -1, bestCost = Infinity;
  for (const k of [0, 3]) for (const axis of [0, 1]) {
    const state = node(cx + HALF, cz + HALF, k) * 2 + axis, cost = dist[state] + (axis ? 0 : TURN);
    if (cost < bestCost) { bestCost = cost; best = state; }
  }
  if (best < 0) return null;
  const pts = [end];
  for (let s = best; s >= 0; s = prev[s]) {
    const at = s >> 1, k = at & 3, col = (at >> 2) % SIZE, row = Math.floor((at >> 2) / SIZE);
    pts.push({ x: (col - HALF) * CELL + CX[k], z: (row - HALF) * CELL + CZ[k] });
  }
  pts.push(join);
  pts.reverse();
  // Keep only the points where the way turns.
  const out = [];
  for (const p of pts) {
    const a = out[out.length - 2], b = out[out.length - 1];
    if (b && b.x === p.x && b.z === p.z) continue;
    if (a && ((a.x === b.x && b.x === p.x) || (a.z === b.z && b.z === p.z))) out.pop();
    out.push(p);
  }
  return out;
}

// --- a route ----------------------------------------------------------------
// A list of stops (blocks of the island) and the driving that takes you through
// them: on foot along the pavements, or in the car in straight lines over the roofs.
// It steers by setting player.auto or car.guide each frame; nothing else changes
// about how either of them moves.
export class Tour {
  // say(text): show a message. hop(x, z): put the walker there (used when stuck).
  // busy(x, z): is traffic about to drive past that point of a street?
  constructor(player, car, city, input, { say, hop, busy }) {
    Object.assign(this, { player, car, city, input, say, hop, busy });
    this.stops = []; // { cx, cz } in the order they will be visited
    this.loop = false; // after the last stop, go back to the first and round again
    this.on = false;
    this.kind = 'walk'; // or 'drive'
    this.run = []; // the stops being visited: this.stops, after where you set off from if there is only one
    this.i = 0; // index in run of the stop being headed for
    this.path = null; // on foot: points to walk through to reach it
    this.go = false; // on foot: decided to step into the street ahead
    this.waited = 0; // ... and the seconds spent at the kerb before that
    this.steer = { steer: 0, thr: 0, lift: 0 };
  }

  add(cx, cz) {
    const last = this.stops[this.stops.length - 1];
    if (!Number.isInteger(cx) || !Number.isInteger(cz) || cell(cx, cz) === '~') return false;
    if (this.stops.length >= MAX_STOPS || (last && last.cx === cx && last.cz === cz)) return false;
    const s = { cx, cz };
    this.stops.push(s);
    if (this.on) this.run.push(s); // a stop added on the way joins the end of the queue
    return true;
  }

  remove(i) { this.stop(); this.stops.splice(i, 1); }
  clear() { this.stop(); this.stops.length = 0; }

  // Name of the stop being headed for.
  get next() { return this.on ? stopName(this.run[this.i]) : ''; }
  // Going round again only means something with two different places to go between.
  get round() { return this.loop && this.run.some((s) => s.cx !== this.run[0].cx || s.cz !== this.run[0].cz); }

  // Set off, walking or flying. With several stops you are expected to be at
  // the first already; with one, the block you are in counts as the first.
  begin(kind) {
    if (!this.stops.length) return;
    const at = kind === 'walk' ? this.player.pos : this.car.pos;
    this.kind = kind;
    this.run = this.stops.length > 1 ? this.stops.slice() : [{ cx: Math.floor(at.x / CELL), cz: Math.floor(at.z / CELL) }, this.stops[0]];
    this.on = true;
    this.t = 0;
    this.idle = 9; // seconds since the mouse last moved
    this.go = false; this.waited = 0;
    this.alt = clamp(Math.max(CRUISE, this.car.pos.y), CRUISE, MAX_ALT - 40);
    this.head(1);
  }

  head(i) {
    this.i = i;
    this.path = null;
  }

  // At the stop being headed for: on to the next, or done.
  reached() {
    if (this.i + 1 < this.run.length) this.head(this.i + 1);
    else if (this.round) this.head(0);
    else {
      const name = this.next;
      this.stop();
      this.say(`Arrived: ${name}`);
    }
  }

  stop() {
    this.on = false;
    this.hold();
  }

  // Let go of the controls for now (paused, or mid-jump) without ending the route.
  hold() {
    this.player.auto = null;
    this.car.guide = null;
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
      this.path = streets(p.x, p.z, s.cx, s.cz);
      if (!this.path) { this.stop(); this.say('No way there on foot'); return; }
      this.wi = 0;
      this.fresh();
    }
    let w = this.path[this.wi], dx = w.x - p.x, dz = w.z - p.z, d = Math.hypot(dx, dz);
    const last = this.wi === this.path.length - 1;
    if (d < (last ? 0.5 : 1.4)) {
      if (last) { this.reached(); return; }
      w = this.path[++this.wi]; dx = w.x - p.x; dz = w.z - p.z; d = Math.hypot(dx, dz);
      this.fresh();
    }
    let dir = facing(dx, dz);

    // About to step off the pavement: let whatever is driving by go first, but
    // not for ever. Once in the street, keep going.
    let wait = false;
    if (paved(p.x, p.z) && d > 0.01) {
      const ux = dx / d, uz = dz / d;
      // Having crossed, the next kerb is a new decision.
      if (this.go && paved(p.x + ux * 3, p.z + uz * 3)) this.go = false;
      // Close enough to the kerb to stop in time; and once stopped there, stay.
      const reach = this.waited ? 3 : 0.8 + player.speed * 0.3;
      if (this.go || paved(p.x + ux * reach, p.z + uz * reach)) this.waited = 0;
      else {
        // The middle of the street ahead: half its width past the kerb.
        const lx = p.x - Math.floor(p.x / CELL) * CELL, lz = p.z - Math.floor(p.z / CELL) * CELL;
        const kerb = Math.abs(ux) > Math.abs(uz) ? (ux > 0 ? CELL - HS - lx : lx - HS) : (uz > 0 ? CELL - HS - lz : lz - HS);
        wait = this.busy(p.x + ux * (kerb + HS), p.z + uz * (kerb + HS)) && (this.waited += dt) < 6;
        this.go = !wait;
      }
    }

    // Something in the way (a parked car, a wall when setting off from inside a
    // block): step round it, one side then the other. If that does not help, skip ahead.
    if (wait) this.stall = 0;
    else if (d < this.near - 0.05) { this.near = d; this.stall = 0; this.dodgeAt = 1.2; } else this.stall += dt;
    if (this.stall > 7) { this.fresh(); this.hop(w.x, w.z); return; }
    if (this.stall > this.dodgeAt) { this.dodgeAt = this.stall + 1.9; this.dodge = 0.7; this.side = -this.side; }
    if (this.dodge > 0) { this.dodge -= dt; dir += this.side * 1.2; }
    player.auto = wait ? null : dir;

    // The eyes are yours while the mouse moves. Left alone they drift back to
    // the way ahead, wandering a little, and turn into a corner just before it.
    if (input.mx || input.my) this.idle = 0; else this.idle += dt;
    if (this.idle > 2.5) {
      const n = this.path[this.wi + 1];
      const ahead = n && d < 4 ? facing(n.x - w.x, n.z - w.z) : facing(dx, dz);
      const k = 1 - Math.exp(-dt * 2), t = this.t;
      player.yaw += angDiff(ahead + 0.16 * Math.sin(t * 0.19) + 0.06 * Math.sin(t * 0.61), player.yaw) * k;
      player.pitch += (0.04 + 0.05 * Math.sin(t * 0.13) - player.pitch) * k;
    }
  }

  // Start measuring progress toward a new point.
  fresh() {
    this.near = Infinity; this.stall = 0; this.dodgeAt = 1.2; this.dodge = 0;
    this.side = this.side || 1;
  }

  fly(dt) {
    const { car, city, input } = this, p = car.pos, s = this.run[this.i];
    const dx = s.cx * CELL + LANE - p.x, dz = (s.cz + 0.5) * CELL - p.z, d = Math.hypot(dx, dz);
    const last = !this.round && this.i === this.run.length - 1;
    if (d < (last ? 5 : 22)) { this.reached(); return; }

    // Space and Shift still raise and lower the car: they move the height it holds.
    this.alt = clamp(this.alt + input.axis(['ShiftLeft', 'ShiftRight'], ['Space']) * 20 * dt, 20, MAX_ALT - 40);
    const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw), vf = car.vel.x * fx + car.vel.z * fz;
    // Climb over whatever stands on the line to the stop, and on the line the
    // nose points along. If it is already close at this height, wait until above it.
    let need = this.alt, wall = Infinity;
    const pad = car.r + 2.5, top = (b) => { if (b.y1 + CLEAR > need) need = b.y1 + CLEAR; };
    city.along(p.x, p.z, dx / d, dz / d, Math.min(d, LOOK), pad, top);
    city.along(p.x, p.z, fx, fz, 70, pad, (b, t) => {
      top(b);
      if (t < wall && p.y < b.y1 + car.r + 1 && p.y > b.y0 - car.r - 1) wall = t;
    });

    const err = angDiff(facing(dx, dz), car.yaw);
    let v = 15 * car.pace * clamp(1.5 - Math.abs(err) * 1.3, 0.15, 1); // the speed cruise keeps; slower while turning
    if (last) v = Math.min(v, 2 + d * 0.4);
    if (wall < 16 + Math.max(0, vf) * 1.3) v = 0;
    const g = this.steer;
    g.steer = clamp(err * 2.2, -1, 1);
    g.thr = clamp((v - vf) * 0.4, -1, 1);
    g.lift = clamp((need - p.y) / 6, -0.45, 1);
    car.guide = g;
  }
}
