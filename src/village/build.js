// Builds the village a block at a time as you move, like the island's city, and
// answers the same questions about it: what is underfoot, what is in the way.
// A block is the ground and whatever town.js put on it; the lanes are painted on the
// ground from a chart of them.
import * as THREE from 'three';
import { CELL } from '../config.js';
import { valueNoise } from '../rng.js';
import { WHITE_UV } from '../materials.js';
import { SEA, NODE, N, LANES, heights, openSea, edgeY, groundY, kinds } from './land.js';
import { Solid, Glow, Pools, paint, COBBLE, STONE, EARTH, WOOD_GREY } from './kit.js';
import { plan, key } from './town.js';

export const VIEW_R = 9; // blocks kept built round you: the bay is seen whole from the hill
const NEAR_R = 3.3; // blocks within which the small things are drawn: shutters, pots, nets
const POOL_R = 5.2; // and the pools of light under the lamps

const GRASS = paint(0x7d9a4e), GRASS_DRY = paint(0xa8a862), SAND = paint(0xead9ae), SAND_WET = paint(0xb09c78);
const ROCK = paint(0xa59c8c), ROCK_DARK = paint(0x6c665c);
export const DEEP = [0.07, 0.3, 0.44], SHALLOW = [0.2, 0.56, 0.5]; // the sea far out, and over sand

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// The chart of the lanes that the ground is painted from (see uLanes in materials.js):
// a metre to a point. Red is the distance to the nearest lane's edge, half being the
// edge itself and the whole range 8 m; green, blue and alpha say it is a stairway, an
// earth path or a boardwalk, and none of them a cobbled lane.
export const PAVE = [COBBLE, STONE, EARTH, WOOD_GREY];
export function laneChart() {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  const lanes = LANES.filter((L) => L.kind !== 'quay'); // the quay is built of stone by town.js
  for (const L of lanes) for (let i = 0; i < L.n; i++) { x0 = Math.min(x0, L.x[i]); x1 = Math.max(x1, L.x[i]); z0 = Math.min(z0, L.z[i]); z1 = Math.max(z1, L.z[i]); }
  x0 = Math.floor(x0) - 10; z0 = Math.floor(z0) - 10;
  const W = Math.ceil(x1) + 10 - x0, H = Math.ceil(z1) + 10 - z0, sd = new Float32Array(W * H).fill(9), px = new Uint8Array(W * H * 4);
  for (const L of lanes) {
    const g = L.kind === 'stairs' ? 255 : 0, b = L.kind === 'path' ? 255 : 0, a = L.kind === 'boards' ? 255 : 0, r = L.w / 2 + 4.5;
    for (let i = 0; i + 1 < L.n; i++) {
      const ax = L.x[i], az = L.z[i], sx = L.x[i + 1] - ax, sz = L.z[i + 1] - az, len2 = sx * sx + sz * sz;
      const i0 = Math.max(0, Math.floor(Math.min(ax, ax + sx) - r - x0)), i1 = Math.min(W - 1, Math.ceil(Math.max(ax, ax + sx) + r - x0));
      const j0 = Math.max(0, Math.floor(Math.min(az, az + sz) - r - z0)), j1 = Math.min(H - 1, Math.ceil(Math.max(az, az + sz) + r - z0));
      for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) {
        const x = x0 + k + 0.5 - ax, z = z0 + j + 0.5 - az, t = clamp((x * sx + z * sz) / len2, 0, 1);
        const d = Math.hypot(x - sx * t, z - sz * t) - L.w / 2, o = j * W + k;
        if (d < sd[o]) { sd[o] = d; px[o * 4 + 1] = g; px[o * 4 + 2] = b; px[o * 4 + 3] = a; }
      }
    }
  }
  for (let o = 0; o < W * H; o++) px[o * 4] = Math.round(clamp(0.5 + sd[o] / 8, 0, 1) * 255);
  const texture = new THREE.DataTexture(px, W, H, THREE.RGBAFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { texture, box: [x0, z0, 1 / W, 1 / H] };
}

// Scratch space, used again for every block.
const M = N + 1;
const nrm = new Float32Array(M * M * 3), col = new Float32Array(M * M * 3);
const P = new Float32Array(12), Q = new Float32Array(12), C = new Float32Array(12);
const UP = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);

// The colour of bare ground: grass, sand by the water, rock where it is steep.
function tint(out, o, x, z, h, ny, wc, wb) {
  const dry = valueNoise(x / 41, z / 41, 17), g = 0.86 + 0.28 * valueNoise(x / 9, z / 9, 5);
  const sand = Math.max(wb * (1 - smooth(2.4, 4.6, h)), 1 - smooth(0.5, 1.5, h));
  const rock = clamp(smooth(0.86, 0.66, ny) + wc * 0.35 * smooth(0.97, 0.8, ny), 0, 1) * (1 - sand * 0.7);
  const wet = 1 - smooth(-0.1, 0.5, h);
  for (let k = 0; k < 3; k++) {
    let c = (GRASS[k] + (GRASS_DRY[k] - GRASS[k]) * clamp(dry * 1.3 + wc * 0.4 - 0.15, 0, 1)) * g;
    const s = SAND[k] + (SAND_WET[k] - SAND[k]) * wet;
    c += (s - c) * sand;
    c += ((ROCK[k] + (ROCK_DARK[k] - ROCK[k]) * dry) - c) * rock;
    out[o + k] = c;
  }
}

const EMPTY = new THREE.Group();

// A block is built in steps, so that a big one (a block of the Old Town has twenty
// thousand corners) can be spread over a few frames instead of holding one up:
// first the ground, then the things that stand on it one after another, then the
// meshes. start() begins a block and step() carries on with it.
function start(cx, cz, mats) {
  const items = plan().items.get(key(cx, cz)), sea = { cx, cz, out: { cx, cz, group: EMPTY } };
  // Open sea: nothing of its own, the one great sheet of water shows. Far out that is known at a glance.
  if (!items && openSea(cx, cz)) return sea;
  const t = heights(cx, cz);
  let lo = Infinity, hi = -Infinity;
  if (t) for (let i = 0; i < t.length; i++) { if (t[i] < lo) lo = t[i]; if (t[i] > hi) hi = t[i]; }
  if (!items && (!t || hi < -6)) return sea;
  const S = new Solid(), L = new Solid(), T = new Solid(), G = new Glow(WHITE_UV), D = new Pools();
  const B = { S, T, G, D, at(x, y, z, ux = 1, uz = 0) { S.at(x, y, z, ux, uz); T.at(x, y, z, ux, uz); G.at(x, y, z, ux, uz); return B; } };
  return { cx, cz, out: null, mats, items, i: -1, t, lo, hi, S, L, T, G, D, B };
}

// Carry on building until it is done or the clock passes `until` (milliseconds, as
// performance.now() counts them). Returns the block once it is whole, null before.
function step(job, until) {
  if (job.out) return job.out;
  if (job.i < 0) {
    ground(job);
    job.i = 0;
    if (performance.now() > until) return null;
  }
  const { items, B } = job;
  if (items) while (job.i < items.length) {
    items[job.i++](B);
    if (performance.now() > until) return null;
  }
  return (job.out = finish(job));
}

// The whole block at once.
export function genBlock(cx, cz, mats) {
  return step(start(cx, cz, mats), Infinity);
}

function ground({ cx, cz, t, lo, hi, S, L }) {
  const ox = cx * CELL, oz = cz * CELL, gx0 = cx * N, gz0 = cz * N;
  if (t && hi > -0.4) {
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const o = (j * M + i) * 3, inner = i > 0 && i < N && j > 0 && j < N;
      const hx = inner ? t[j * M + i - 1] - t[j * M + i + 1] : edgeY(gx0 + i - 1, gz0 + j) - edgeY(gx0 + i + 1, gz0 + j);
      const hz = inner ? t[(j - 1) * M + i] - t[(j + 1) * M + i] : edgeY(gx0 + i, gz0 + j - 1) - edgeY(gx0 + i, gz0 + j + 1);
      const l = Math.hypot(hx, 2 * NODE, hz);
      nrm[o] = hx / l; nrm[o + 1] = (2 * NODE) / l; nrm[o + 2] = hz / l;
    }
    for (let i = 0; i <= N; i++) {
      const x = ox + i * NODE, [wc, wb] = kinds(x);
      for (let j = 0; j <= N; j++) { const o = (j * M + i) * 3; tint(col, o, x, oz + j * NODE, t[j * M + i], nrm[o + 1], wc, wb); }
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * M + i, b = a + M, c = b + 1, d = a + 1; // going round, so the fold runs from a to c as groundY has it
      if (t[a] < -0.4 && t[b] < -0.4 && t[c] < -0.4 && t[d] < -0.4) continue; // under water
      const x = ox + i * NODE, z = oz + j * NODE;
      P[0] = x; P[1] = t[a]; P[2] = z; P[3] = x; P[4] = t[b]; P[5] = z + NODE;
      P[6] = x + NODE; P[7] = t[c]; P[8] = z + NODE; P[9] = x + NODE; P[10] = t[d]; P[11] = z;
      for (let q = 0; q < 3; q++) {
        Q[q] = nrm[a * 3 + q]; Q[3 + q] = nrm[b * 3 + q]; Q[6 + q] = nrm[c * 3 + q]; Q[9 + q] = nrm[d * 3 + q];
        C[q] = col[a * 3 + q]; C[3 + q] = col[b * 3 + q]; C[6 + q] = col[c * 3 + q]; C[9 + q] = col[d * 3 + q];
      }
      S.ground(P, Q, C, 12);
    }
  }
  // Shallow water is paler: squares of it laid on the sea wherever the bottom is near.
  if (t && lo < 0.3) {
    const W = 2, shade = (o, h) => { const f = smooth(0.2, 5.6, -h); for (let q = 0; q < 3; q++) C[o + q] = SHALLOW[q] + (DEEP[q] - SHALLOW[q]) * f; };
    for (let j = 0; j < N; j += W) for (let i = 0; i < N; i += W) {
      const a = t[j * M + i], b = t[(j + W) * M + i], c = t[(j + W) * M + i + W], d = t[j * M + i + W];
      if (Math.min(a, b, c, d) > 0.3 || Math.max(a, b, c, d) < -5.6) continue;
      const x = ox + i * NODE, z = oz + j * NODE, w = W * NODE;
      P[0] = x; P[1] = SEA; P[2] = z; P[3] = x; P[4] = SEA; P[5] = z + w; P[6] = x + w; P[7] = SEA; P[8] = z + w; P[9] = x + w; P[10] = SEA; P[11] = z;
      shade(0, a); shade(3, b); shade(6, c); shade(9, d);
      L.ground(P, UP, C, 10);
    }
  }
}

function finish({ cx, cz, mats, S, L, T, G, D }) {
  // Everything is placed where it belongs in the world: the block's group stays at the origin.
  const group = new THREE.Group(), out = { cx, cz, group, detail: null, pools: null };
  const add = (builder, mat) => {
    if (!builder.v) { builder.drop(); return null; }
    const m = new THREE.Mesh(builder.build(), mat);
    m.matrixAutoUpdate = false;
    group.add(m);
    return m;
  };
  add(S, mats.solid);
  add(L, mats.over);
  out.detail = add(T, mats.solid);
  add(G, mats.glow);
  out.pools = add(D, mats.decal);
  if (out.pools) out.pools.renderOrder = 2;
  group.matrixAutoUpdate = false;
  return out;
}

// Keeps the blocks round a point built, and answers questions about the ground
// and what stands on it. The same shape as the island's City.
export class Village {
  constructor(scene, mats) {
    this.scene = scene;
    this.mats = mats;
    this.chunks = new Map();
    this.queue = [];
    this.job = null; // the block being built, if one is under way
    this.center = null;
    this.solids = plan().solids;
  }

  update(px, pz, budget = 1) {
    const ccx = Math.floor(px / CELL), ccz = Math.floor(pz / CELL);
    if (!this.center || this.center[0] !== ccx || this.center[1] !== ccz) {
      this.center = [ccx, ccz];
      const keep = (VIEW_R + 1.5) ** 2;
      for (const [k, ch] of this.chunks) {
        const d2 = (ch.cx - ccx) ** 2 + (ch.cz - ccz) ** 2;
        if (d2 > keep) {
          this.scene.remove(ch.group);
          for (const m of ch.group.children) m.geometry.dispose();
          this.chunks.delete(k);
        } else this.show(ch, d2);
      }
      this.queue.length = 0;
      const r2 = (VIEW_R + 0.5) ** 2;
      for (let dz = -VIEW_R; dz <= VIEW_R; dz++) {
        for (let dx = -VIEW_R; dx <= VIEW_R; dx++) {
          const d2 = dx * dx + dz * dz;
          if (d2 > r2 || this.chunks.has(key(ccx + dx, ccz + dz))) continue;
          if (this.job && this.job.cx === ccx + dx && this.job.cz === ccz + dz) continue; // under way already
          this.queue.push([ccx + dx, ccz + dz, d2]);
        }
      }
      this.queue.sort((a, b) => b[2] - a[2]); // nearest last, popped first
    }
    // The budget is time here, not a count of blocks: a couple of milliseconds a frame, a little
    // more when many are waiting. Small blocks go several to a frame, a big one takes a few frames.
    // A budget in the thousands (starting up, travelling by map) builds everything at once.
    const all = budget > 100, until = all ? Infinity : performance.now() + (budget > 1 ? 2.6 : 1.6);
    while (this.job || this.queue.length) {
      if (!this.job) { const [cx, cz] = this.queue.pop(); this.job = start(cx, cz, this.mats); }
      const ch = step(this.job, until);
      if (!ch) break;
      this.job = null;
      this.chunks.set(key(ch.cx, ch.cz), ch);
      if (ch.group !== EMPTY) {
        this.show(ch, (ch.cx - ccx) ** 2 + (ch.cz - ccz) ** 2);
        this.scene.add(ch.group);
      }
      if (performance.now() > until) break;
    }
  }

  // Small things are only drawn close by.
  show(ch, d2) {
    if (ch.detail) ch.detail.visible = d2 <= NEAR_R * NEAR_R;
    if (ch.pools) ch.pools.visible = d2 <= POOL_R * POOL_R;
  }

  groundY(x, z) { return groundY(x, z); }

  // Dry land, or something built out over the water.
  isLand(x, z) { return this.surfaceAt(x, z, 1e9) > SEA + 0.3; }

  // May a walker at (px, pz) and height y step to (x, z)? Not into the sea, and not
  // up or down ground too steep to stand on: the cliffs are walls and their edges are rails.
  walkable(x, z, px, pz, y) {
    const s = this.surfaceAt(x, z, y);
    if (s < SEA + 0.3) return false;
    const g = groundY(x, z);
    if (s > g + 0.01) return true; // on something built
    const run = Math.hypot(x - px, z - pz);
    return run < 1e-5 || Math.abs(g - groundY(px, pz)) / run < 1.15;
  }

  // Highest surface under (x, z) that something standing at height y can use.
  surfaceAt(x, z, y, step = 0.55) {
    let s = groundY(x, z);
    const list = this.solids.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (list) {
      for (const b of list) {
        if (b.y1 > y + step || b.y1 <= s) continue;
        const dx = x - b.x, dz = z - b.z;
        if (Math.abs(dx * b.ux + dz * b.uz) <= b.hx && Math.abs(dz * b.ux - dx * b.uz) <= b.hz) s = b.y1;
      }
    }
    return s;
  }

  inside(x, y, z) {
    if (y < groundY(x, z) - 0.05) return true;
    const list = this.solids.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return false;
    for (const b of list) {
      if (y <= b.y0 || y >= b.y1) continue;
      const dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx * b.ux + dz * b.uz) < b.hx && Math.abs(dz * b.ux - dx * b.uz) < b.hz) return true;
    }
    return false;
  }

  // Everything solid within pad metres of the straight line that starts at (x, z)
  // and runs len metres along the unit direction (ux, uz): visit(box, t) for each,
  // t being how far along the line it is first met.
  along(x, z, ux, uz, len, pad, visit) {
    const xe = x + ux * len, ze = z + uz * len;
    const c0 = Math.floor((Math.min(x, xe) - pad) / CELL), c1 = Math.floor((Math.max(x, xe) + pad) / CELL);
    const r0 = Math.floor((Math.min(z, ze) - pad) / CELL), r1 = Math.floor((Math.max(z, ze) + pad) / CELL);
    for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) {
      const list = this.solids.get(key(cx, cz));
      if (!list) continue;
      for (const b of list) {
        // The line, seen from the box.
        const dx = x - b.x, dz = z - b.z, lx = dx * b.ux + dz * b.uz, lz = dz * b.ux - dx * b.uz;
        const vx = ux * b.ux + uz * b.uz, vz = uz * b.ux - ux * b.uz;
        let t0 = 0, t1 = len;
        if (Math.abs(vx) < 1e-6) { if (Math.abs(lx) > b.hx + pad) continue; }
        else { const a = (-b.hx - pad - lx) / vx, c = (b.hx + pad - lx) / vx; t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c)); }
        if (Math.abs(vz) < 1e-6) { if (Math.abs(lz) > b.hz + pad) continue; }
        else { const a = (-b.hz - pad - lz) / vz, c = (b.hz + pad - lz) / vz; t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c)); }
        if (t0 <= t1) visit(b, t0);
      }
    }
  }

  // Push a standing cylinder (feet at pos.y) out of walls. Mutates pos.
  collideWalker(pos, radius, height, step = 0.55) {
    const list = this.solids.get(key(Math.floor(pos.x / CELL), Math.floor(pos.z / CELL)));
    if (!list) return;
    for (const b of list) {
      if (b.y1 <= pos.y + step || b.y0 >= pos.y + height) continue;
      const dx = pos.x - b.x, dz = pos.z - b.z, lx = dx * b.ux + dz * b.uz, lz = dz * b.ux - dx * b.uz;
      let ex = lx - clamp(lx, -b.hx, b.hx), ez = lz - clamp(lz, -b.hz, b.hz);
      const d2 = ex * ex + ez * ez;
      if (d2 >= radius * radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2), push = (radius - d) / d;
        ex *= push; ez *= push;
      } else {
        // Centre is inside the box: leave through the nearest side.
        const mx = b.hx - Math.abs(lx), mz = b.hz - Math.abs(lz);
        ex = 0; ez = 0;
        if (mx < mz) ex = (lx < 0 ? -1 : 1) * (mx + radius); else ez = (lz < 0 ? -1 : 1) * (mz + radius);
      }
      pos.x += ex * b.ux - ez * b.uz; pos.z += ex * b.uz + ez * b.ux;
    }
  }

  // Open water, deep enough to float on, with nothing built over it.
  water(x, z) { return this.surfaceAt(x, z, 1e9) < SEA - 0.5; }

  // Push a sphere out of what is built, and kill velocity into it. Returns true if it
  // is left resting on top of something.
  pushOut(pos, r, vel) {
    let grounded = false;
    const list = this.solids.get(key(Math.floor(pos.x / CELL), Math.floor(pos.z / CELL)));
    if (list) {
      for (const b of list) {
        if (pos.y - r >= b.y1 || pos.y + r <= b.y0) continue;
        const dx = pos.x - b.x, dz = pos.z - b.z, lx = dx * b.ux + dz * b.uz, lz = dz * b.ux - dx * b.uz;
        let ex = lx - clamp(lx, -b.hx, b.hx), ey = pos.y - clamp(pos.y, b.y0, b.y1), ez = lz - clamp(lz, -b.hz, b.hz), pen;
        const d2 = ex * ex + ey * ey + ez * ez;
        if (d2 >= r * r) continue;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          ex /= d; ey /= d; ez /= d; pen = r - d;
        } else {
          const mx = b.hx - Math.abs(lx), mz = b.hz - Math.abs(lz), my = b.y1 - pos.y;
          ex = 0; ey = 0; ez = 0;
          if (my <= mx && my <= mz) { ey = 1; pen = my + r; } else if (mx < mz) { ex = lx < 0 ? -1 : 1; pen = mx + r; } else { ez = lz < 0 ? -1 : 1; pen = mz + r; }
        }
        const nx = ex * b.ux - ez * b.uz, nz = ex * b.uz + ez * b.ux;
        pos.x += nx * pen; pos.y += ey * pen; pos.z += nz * pen;
        const vn = vel.x * nx + vel.y * ey + vel.z * nz;
        if (vn < 0) { vel.x -= vn * nx * 1.15; vel.y -= vn * ey * 1.15; vel.z -= vn * nz * 1.15; }
        if (ey > 0.7) grounded = true;
      }
    }
    return grounded;
  }

  // The same, and out of the ground and the sea as well.
  collideSphere(pos, r, vel) {
    let grounded = this.pushOut(pos, r, vel);
    const floor = Math.max(groundY(pos.x, pos.z), SEA + 0.3) + r;
    if (pos.y < floor) { pos.y = floor; if (vel.y < 0) vel.y = 0; grounded = true; }
    return grounded;
  }
}
