import * as THREE from 'three';
import { CELL, HS } from './config.js';
import { cell } from './map.js';
import { SolidBuilder, GlowBuilder } from './geo.js';
import { WHITE_UV } from './materials.js';
import { PAINT } from './traffic.js';
import { boxPush } from './parked.js';

const CARS = 36, TRUCKS = 6; // few on purpose: most of the traffic flies
const RANGE = 5; // blocks around the focus that have traffic on their streets
const LANE = 2.4; // metres from the middle of a street to the middle of a lane; traffic keeps right
// Each lane belongs to the block beside it, so traffic goes round a block
// clockwise along its four sides: 0 north (heading east), 1 east (south),
// 2 south (west), 3 west (north). A lane runs straight from A to B along the
// block; between B and the next A is the crossing.
const A = HS, B = CELL - HS;
const HEAD = [[1, 0], [0, 1], [-1, 0], [0, -1]], RIGHT = [[0, 1], [-1, 0], [0, -1], [1, 0]];
const START = [[0, 0], [1, 0], [1, 1], [0, 1]]; // the corner of the block each side sets off from
// Ways over a crossing: 1 turn right (on round the same block), 2 straight on, 3 turn left.
const R_RIGHT = HS - LANE, R_LEFT = HS + LANE;
const LEN = [0, R_RIGHT * Math.PI / 2, 2 * HS, R_LEFT * Math.PI / 2];
const TURN_V = [0, 4.5, 99, 6.5]; // metres a second each is taken at
// half, wide: half its length and width. y: how high its middle rides. top: its roof above that.
// mid, tall: the box the flying car is kept out of.
const KIND = {
  car: { scale: 1.15, half: 2.5, wide: 1.05, y: 1.2, top: 0.65, mid: 0.1, tall: 1.4, speed: [7, 11], acc: 2.6 },
  truck: { scale: 1, half: 4.4, wide: 1.25, y: 1.3, top: 2.3, mid: 0.8, tall: 2.2, speed: [5.5, 7.5], acc: 1.5 },
};
const LOADS = [0x8a3a2a, 0x2a4a7a, 0x2f6a4a, 0xb08a2a, 0x9a9aa0, 0x7a3a5a];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const land = (cx, cz) => cell(cx, cz) !== '~';
// What a vehicle found in its way, filled in by Roads.see.
let need = 0, near = false, block = Infinity;

function truckGeo() {
  const S = new SolidBuilder(), G = new GlowBuilder(WHITE_UV);
  S.box(-1.05, -0.6, -4.1, 1.05, -0.15, 4.3, [0.1, 0.11, 0.14], { bottom: true });
  S.box(-1.2, -0.15, -4.3, 1.2, 1.7, -2.5, [0.8, 0.8, 0.8], { bottom: true }); // cab
  S.box(-1.1, 0.7, -4.34, 1.1, 1.45, -4.3, [0.03, 0.045, 0.07]); // windscreen
  S.box(-1.25, -0.15, -2.2, 1.25, 2.3, 4.3, [1, 1, 1], { bottom: true }); // load
  for (const sx of [-1, 1]) {
    G.box(sx * 0.85 - 0.25, -0.05, -4.38, sx * 0.85 + 0.25, 0.25, -4.3, [6, 5.2, 4]);
    G.box(sx * 1.05 - 0.2, 0, 4.3, sx * 1.05 + 0.2, 0.3, 4.36, [6, 0.35, 0.22]);
  }
  for (const x of [-0.8, 0, 0.8]) G.box(x - 0.1, 1.7, -4.2, x + 0.1, 1.8, -4, [3, 1.6, 0.3]);
  G.box(-0.8, -0.66, -3.4, 0.8, -0.62, 3.6, [0.2, 1.6, 2.0]);
  return [S.build(), G.build()];
}

// The few cars and trucks that keep to the streets, recycled around the player
// like the traffic in the sky. They take turns at crossings, stop for whoever
// is in their lane and, being hover cars, lift over what does not move.
export class Roads {
  // body, lights: the sky traffic's car, which the cars down here share.
  constructor(scene, body, lights) {
    const [truck, lamps] = truckGeo();
    const mesh = (geo, like, n) => {
      const m = new THREE.InstancedMesh(geo, like.material, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      for (let i = 0; i < n; i++) m.setMatrixAt(i, ZERO);
      scene.add(m);
      return m;
    };
    const cars = [mesh(body.geometry, body, CARS), mesh(lights.geometry, lights, CARS)];
    const trucks = [mesh(truck, body, TRUCKS), mesh(lamps, lights, TRUCKS)];
    this.meshes = [...cars, ...trucks];
    this.list = [];
    const col = new THREE.Color(), every = Math.floor((CARS + TRUCKS) / TRUCKS);
    for (let i = 0, t = 0; i < CARS + TRUCKS; i++) {
      // Trucks are spread through the list, so thinning it out keeps the mix.
      const big = t < TRUCKS && i % every === every >> 1, kind = big ? KIND.truck : KIND.car;
      const [shell, glow] = big ? trucks : cars, at = big ? t++ : i - t;
      this.list.push({
        kind, shell, glow, at, on: false, cruise: kind.speed[0] + Math.random() * (kind.speed[1] - kind.speed[0]),
        stop: B - 3.5 - kind.half, // where it waits for a crossing: short of where people cross
        phase: Math.random() * 6.28, lock: -1, tail: -1,
      });
      col.set((big ? LOADS : PAINT)[Math.floor(Math.random() * (big ? LOADS : PAINT).length)]).multiplyScalar(0.7 + Math.random() * 0.5);
      shell.setColorAt(at, col);
    }
    cars[0].instanceColor.needsUpdate = trucks[0].instanceColor.needsUpdate = true;
    this.held = new Map(); // crossing -> the vehicle whose turn it is
    this.at = null; // block the focus was in
    this.quota = 0; // how many of the list are out, fewer where the area is partly sea
    this.t = 0;
  }

  // Put a vehicle on a street of block (cx, cz), if that is land and the spot is free.
  put(c, cx, cz) {
    if (!land(cx, cz)) return false;
    const k = Math.floor(Math.random() * 4), u = A + Math.random() * (c.stop - 8 - A);
    for (const o of this.list) if (o.on && !o.seg && o.cx === cx && o.cz === cz && o.k === k && Math.abs(o.u - u) < 18) return false;
    Object.assign(c, { on: true, cx, cz, k, u, seg: 0, v: c.cruise, y: c.kind.y, wait: 0, over: false, grow: 0 });
    this.plan(c);
    this.pose(c);
    return true;
  }

  // Take a vehicle off the street, giving up any crossing it held.
  drop(c) {
    c.on = false;
    this.free(c, 'lock');
    this.free(c, 'tail');
    c.shell.setMatrixAt(c.at, ZERO);
    c.glow.setMatrixAt(c.at, ZERO);
  }

  free(c, which) {
    if (this.held.get(c[which]) === c) this.held.delete(c[which]);
    c[which] = -1;
  }

  // Choose the way over the crossing at the end of the side it is on. Turning
  // right is always open; the others need land under them: the block ahead to
  // go straight on, the two across the street to turn left.
  plan(c) {
    const h = HEAD[c.k], r = RIGHT[c.k];
    const on = land(c.cx + h[0], c.cz + h[1]) ? (c.kind === KIND.truck ? 6 : 3) : 0;
    const left = land(c.cx - r[0], c.cz - r[1]) && land(c.cx + h[0] - r[0], c.cz + h[1] - r[1]) ? 1 : 0;
    const pick = Math.random() * (1 + on + left);
    c.next = pick < on ? 2 : pick < on + left ? 3 : 1;
  }

  // Where it is and which way it points: along its side, or part of the way over a crossing.
  pose(c) {
    const h = HEAD[c.k], r = RIGHT[c.k], s = START[c.k], along = c.seg ? B : c.u;
    let x = (c.cx + s[0]) * CELL + r[0] * LANE + h[0] * along, z = (c.cz + s[1]) * CELL + r[1] * LANE + h[1] * along;
    let hx = h[0], hz = h[1];
    if (c.seg === 2) { x += hx * c.u; z += hz * c.u; }
    else if (c.seg) {
      // A quarter circle: round the corner of its own block, or wide round the one opposite.
      const R = c.seg === 1 ? R_RIGHT : R_LEFT, side = c.seg === 1 ? 1 : -1, a = c.u / R, sin = Math.sin(a), cos = Math.cos(a);
      x += (side * r[0] * (1 - cos) + h[0] * sin) * R;
      z += (side * r[1] * (1 - cos) + h[1] * sin) * R;
      hx = h[0] * cos + side * r[0] * sin; hz = h[1] * cos + side * r[1] * sin;
    }
    c.x = x; c.z = z; c.hx = hx; c.hz = hz;
  }

  // Something standing at p, top metres high and r across: is it in c's way?
  see(c, p, top, r, long) {
    const dx = p.x - c.x, dz = p.z - c.z;
    if (Math.abs(dx) > 45 || Math.abs(dz) > 45) return;
    const f = dx * c.hx + dz * c.hz, lat = dz * c.hx - dx * c.hz, K = c.kind;
    if (Math.abs(lat) > K.wide + r || f < -K.half - long - 1 || f > 34) return;
    near = true;
    need = Math.max(need, top + 1.5);
    if (f > 0) block = Math.min(block, f - K.half - long - 1.5);
  }

  drive(c, dt, walker, car, spares) {
    const K = c.kind;
    // The nearest vehicle ahead in its lane, if any. One coming the other way
    // is in the lane beside, however close a turn swings past it.
    let gap = Infinity, ahead = Infinity;
    for (const o of this.list) {
      if (o === c || !o.on || Math.abs(o.y - c.y) > 2.2 || o.hx * c.hx + o.hz * c.hz < -0.3) continue;
      const dx = o.x - c.x, dz = o.z - c.z;
      if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
      const f = dx * c.hx + dz * c.hz;
      if (f <= 0 || Math.abs(dz * c.hx - dx * c.hz) > K.wide + o.kind.wide + 0.3) continue;
      ahead = Math.min(ahead, f);
      gap = Math.min(gap, f - K.half - o.kind.half - 1.5);
    }
    // How fast it would like to go: slower into a turn, and stopping short of
    // a crossing until it is its turn. The first in line asks for the turn.
    let want = c.cruise;
    if (c.seg) want = Math.min(want, TURN_V[c.seg]);
    else {
      if (c.tail >= 0 && c.u > A + K.half + 1) this.free(c, 'tail');
      want = Math.min(want, Math.sqrt(TURN_V[c.next] ** 2 + 6 * (B - c.u)));
      if (c.lock < 0 && c.u > c.stop - 16 && ahead > B - c.u) {
        const e = START[(c.k + 1) % 4], key = (c.cx + e[0] + 64) * 256 + c.cz + e[1] + 64;
        if (!this.held.has(key)) { this.held.set(key, c); c.lock = key; }
      }
      if (c.lock < 0) want = Math.min(want, Math.sqrt(8 * Math.max(0, c.stop - c.u)));
    }
    c.v += clamp(want - c.v, -8 * dt, K.acc * dt);

    // Whatever is in its way stops it at once: the vehicle ahead, someone on
    // foot, or a car left standing in the street. Those last it waits for a
    // moment, then lifts over.
    need = 0; near = false; block = Infinity;
    if (walker && walker.y < 3) this.see(c, walker, walker.y + 1.75, 1, 0.4);
    if (car.y < 5) this.see(c, car, car.y + 0.2, 1.5, 2.9);
    for (const s of spares) if (s.pos.y < 5) this.see(c, s.pos, s.pos.y + 0.2, 1.5, 2.9);
    if (!c.over || c.y < need - 0.2) gap = Math.min(gap, block);
    if (gap < Infinity) c.v = Math.min(c.v, Math.sqrt(18 * Math.max(0, gap)));
    if (!near) { c.wait = 0; c.over = false; }
    else if (block < 1 && c.v < 0.4 && (c.wait += dt) > 2) c.over = true;
    c.y += ((c.over ? Math.max(K.y, need) : K.y) - c.y) * (1 - Math.exp(-dt * 2.5));

    c.u += c.v * dt;
    if (!c.seg) {
      if (c.lock < 0) c.u = Math.min(c.u, c.stop);
      else if (c.u >= B) { c.u -= B; c.seg = c.next; }
    }
    if (c.seg && c.u >= LEN[c.seg]) {
      // Over the crossing: onto the next side, of this block or of another.
      const h = HEAD[c.k], r = RIGHT[c.k], more = c.u - LEN[c.seg];
      if (c.seg === 1) c.k = (c.k + 1) % 4;
      else {
        c.cx += h[0]; c.cz += h[1];
        if (c.seg === 3) { c.cx -= r[0]; c.cz -= r[1]; c.k = (c.k + 3) % 4; }
      }
      c.seg = 0; c.u = A + more;
      // The crossing stays its own until its tail is clear of it.
      this.free(c, 'tail');
      c.tail = c.lock; c.lock = -1;
      this.plan(c);
    }
    this.pose(c);
  }

  // walker: where someone on foot is, or null. car: where the player's car is.
  // spares: the parked cars (see parked.js).
  update(dt, focus, walker, car, spares) {
    this.t += dt;
    const fx = Math.floor(focus.x / CELL), fz = Math.floor(focus.z / CELL);
    // Arrived from somewhere else altogether (the start, travel by map): fill
    // the whole area at once. Otherwise new arrivals come in at its edge, out of sight.
    const jumped = !this.at || Math.max(Math.abs(fx - this.at[0]), Math.abs(fz - this.at[1])) > 2;
    if (!this.at || fx !== this.at[0] || fz !== this.at[1]) {
      this.at = [fx, fz];
      let n = 0;
      for (let dz = -RANGE; dz <= RANGE; dz++) for (let dx = -RANGE; dx <= RANGE; dx++) if (land(fx + dx, fz + dz)) n++;
      this.quota = Math.round(this.list.length * n / (2 * RANGE + 1) ** 2);
    }
    const span = 2 * RANGE + 1, rnd = () => Math.floor(Math.random() * span) - RANGE;
    for (let i = 0; i < this.list.length; i++) {
      const c = this.list[i];
      if (c.on && (jumped || Math.max(Math.abs(c.cx - fx), Math.abs(c.cz - fz)) > RANGE)) this.drop(c);
      if (!c.on) {
        if (i >= this.quota) continue;
        if (jumped) {
          if (this.put(c, fx + rnd(), fz + rnd())) {
            if (Math.hypot(c.x - focus.x, c.z - focus.z) < 16) this.drop(c); // not on top of you
            else c.grow = 1;
          }
        } else {
          const side = Math.floor(Math.random() * 4), k = rnd();
          this.put(c, fx + (side === 0 ? -RANGE : side === 1 ? RANGE : k), fz + (side === 2 ? -RANGE : side === 3 ? RANGE : k));
        }
        if (!c.on) continue;
      }
      this.drive(c, dt, walker, car, spares);
      c.grow = Math.min(1, c.grow + dt);
      _v.set(c.x, c.y + Math.sin(this.t * 1.6 + c.phase) * 0.04, c.z);
      _q.setFromAxisAngle(UP, Math.atan2(-c.hx, -c.hz));
      _s.setScalar(c.kind.scale * c.grow);
      _m.compose(_v, _q, _s);
      c.shell.setMatrixAt(c.at, _m);
      c.glow.setMatrixAt(c.at, _m);
    }
    for (const m of this.meshes) m.instanceMatrix.needsUpdate = true;
  }

  // Is anything about to drive past (x, z)? Asked before stepping into a street.
  coming(x, z) {
    for (const c of this.list) {
      if (!c.on || c.over || c.v < 1) continue;
      const dx = x - c.x, dz = z - c.z, f = dx * c.hx + dz * c.hz;
      if (f > 0 && f < 12 + c.v * 3.5 && Math.abs(dz * c.hx - dx * c.hz) < 5) return true;
    }
    return false;
  }

  // Keep a walker from passing through them: out by its side or its end, whichever is nearer.
  pushWalker(pos) {
    for (const c of this.list) {
      if (!c.on || pos.y > c.y + c.kind.top || pos.y + 1.75 < c.y - 0.7) continue;
      const dx = pos.x - c.x, dz = pos.z - c.z;
      const f = dx * c.hx + dz * c.hz, lat = dz * c.hx - dx * c.hz;
      const pf = c.kind.half + 0.4 - Math.abs(f), pl = c.kind.wide + 0.4 - Math.abs(lat);
      if (pf <= 0 || pl <= 0) continue;
      if (pl < pf) { const s = (Math.sign(lat) || 1) * pl; pos.x -= c.hz * s; pos.z += c.hx * s; }
      else { const s = (Math.sign(f) || 1) * pf; pos.x += c.hx * s; pos.z += c.hz * s; }
    }
  }

  // Keep the flying car from passing through them.
  pushCar(pos, vel) {
    for (const c of this.list) {
      const K = c.kind;
      if (c.on) boxPush(pos, vel, c.x, c.y + K.mid, c.z, -c.hx, -c.hz, K.wide + 1.2, K.tall, K.half + 2);
    }
  }
}
