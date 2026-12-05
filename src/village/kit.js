// What the village is built from: the same box builders as the city, able to
// work in a frame that is turned and moved (houses here stand at any angle),
// and the parts everything is put together out of: roofs, trees, lamps.
import * as THREE from 'three';
import { SolidBuilder, GlowBuilder, DecalBuilder, lin, scale } from '../geo.js';
import { makeRng } from '../rng.js';
import { groundY } from './land.js';

// --- builders that work in a frame ---------------------------------------------
// at(x, y, z, ux, uz): what is added next has its origin at (x, y, z) and its x
// axis along (ux, uz); its z axis is a quarter turn on from that.
export class Solid extends SolidBuilder {
  constructor() { super(); this.at(0, 0, 0); }

  at(x, y, z, ux = 1, uz = 0) { this.ox = x; this.oy = y; this.oz = z; this.ux = ux; this.uz = uz; return this; }

  face(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, col, s0, s1, cw, ch, seed, type, tint) {
    const { ox, oy, oz, ux, uz } = this;
    super.face(
      ox + ax * ux - az * uz, oy + ay, oz + ax * uz + az * ux, ox + bx * ux - bz * uz, oy + by, oz + bx * uz + bz * ux,
      ox + cx * ux - cz * uz, oy + cy, oz + cx * uz + cz * ux, ox + dx * ux - dz * uz, oy + dy, oz + dx * uz + dz * ux,
      nx * ux - nz * uz, ny, nx * uz + nz * ux, col, s0, s1, cw, ch, seed, type, tint,
    );
  }

  // A quad of ground, in the world's own frame: P, Nn and C each hold four corners' worth
  // (x, y, z) of positions, normals and colours, going round.
  ground(P, Nn, C, type) {
    this.p.a.set(P, this.p.grow(12));
    this.n.a.set(Nn, this.n.grow(12));
    this.c.a.set(C, this.c.grow(12));
    const u = this.u.grow(8), ua = this.u.a;
    ua[u] = ua[u + 1] = ua[u + 3] = ua[u + 6] = 0; ua[u + 2] = ua[u + 4] = ua[u + 5] = ua[u + 7] = 1;
    const d = this.d.grow(12), da = this.d.a;
    for (let k = 0; k < 12; k += 3) { da[d + k] = 0; da[d + k + 1] = type; da[d + k + 2] = 0; }
    this.v += 4;
  }
}

export class Glow extends GlowBuilder {
  constructor(whiteUv) { super(whiteUv); this.at(0, 0, 0); }

  at(x, y, z, ux = 1, uz = 0) { this.ox = x; this.oy = y; this.oz = z; this.ux = ux; this.uz = uz; return this; }

  quad(cx, cy, cz, rx, rz, w, h, uv, col, fx = 0) {
    const { ox, oy, oz, ux, uz } = this;
    super.quad(ox + cx * ux - cz * uz, oy + cy, oz + cx * uz + cz * ux, rx * ux - rz * uz, rx * uz + rz * ux, w, h, uv, col, fx);
  }

  flat(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, col, fx) {
    const { ox, oy, oz, ux, uz } = this;
    super.flat(
      ox + ax * ux - az * uz, oy + ay, oz + ax * uz + az * ux, ox + bx * ux - bz * uz, oy + by, oz + bx * uz + bz * ux,
      ox + cx * ux - cz * uz, oy + cy, oz + cx * uz + cz * ux, ox + dx * ux - dz * uz, oy + dy, oz + dx * uz + dz * ux, col, fx,
    );
  }
}

// Pools of light, laid on the ground whatever its slope.
export class Pools extends DecalBuilder {
  // A pool r metres across at (x, z), lying on the ground or at height y if that is higher.
  pool(x, z, r, col, y = -99) {
    const h = (px, pz) => Math.max(groundY(px, pz), y) + 0.24;
    this.quad(x - r, h(x - r, z + r), z + r, x + r, h(x + r, z + r), z + r, x + r, h(x + r, z - r), z - r, x - r, h(x - r, z - r), z - r, col);
  }
}

// --- colours -----------------------------------------------------------------
// Paint is kept well below white: in full sun a wall must stay under the level
// at which the picture starts to glow.
export const paint = (hex, k = 0.7) => scale(lin(hex), k);
export const WALLS = [0xf3e3c3, 0xf2c9a0, 0xeaa6a0, 0xa9cfe0, 0xb8dcc0, 0xf4dd8a, 0xd9bfe0, 0xe89a6a, 0xf5f0e6, 0xf0b47a, 0x9fc4c8, 0xf6d4c0, 0xf5f0e6].map((c) => paint(c));
export const ROOFS = [0xb5533a, 0xc2643f, 0xa84a3a, 0xcc7248, 0x9a4a3c, 0xbd5a3c, 0x5d6878].map((c) => paint(c, 0.8));
export const WOODWORK = [0x2f6b5a, 0x2f5a8a, 0x8a3a3a, 0x6a4a2e, 0xe8e2d4, 0x3a7a8a, 0xd9a13a].map((c) => paint(c, 0.8));
export const STRIPES = [0xc8483c, 0x2f6a9a, 0x3f8a6a, 0xe0a030, 0x7a4a9a].map((c) => paint(c, 0.85));
export const FLOWERS = [0xe0507a, 0xf0a030, 0xd8402c, 0xf0e060, 0xc060c0, 0xf5f0f0].map((c) => paint(c, 0.9));
export const STONE = paint(0xa39c8c), STONE_DARK = paint(0x7c766a), ROCK = paint(0xa59c8c), COBBLE = paint(0xa89e8e, 0.75), PAVING = paint(0xb8ae9a, 0.75);
export const WOOD = paint(0x8a6a48), WOOD_DARK = paint(0x5a4432), WOOD_GREY = paint(0x9a8e7c), IRON = paint(0x30343c), WHITE = paint(0xf5f0e6), CREAM = paint(0xf3e3c3);
export const EARTH = paint(0x9a8262), TERRACOTTA = paint(0xb5653a), ROPE = paint(0xc8b078), NET = paint(0x3f7a7a), NET_RED = paint(0x9a4a3a);
export const LEAF = [0x5d7a3c, 0x6a8a44, 0x4f6f3a, 0x7a8a52].map((c) => paint(c)), CYPRESS = [0x2f4a36, 0x35523a].map((c) => paint(c));
export const LAMP = [3.0, 2.0, 1.0]; // a warm lamp, bright enough to glow
export const WINDOW = [1.25, 0.82, 0.42]; // a lit shop window

export const FLOOR = 2.8; // metres a storey
export const WIN_W = 2.4; // metres a window bay

// --- parts -------------------------------------------------------------------
// A pitched roof over the rectangle (-hx..hx, -hz..hz) whose eaves are at height y.
// rise: how far the ridge stands above them. along: 'x' puts the ridge along x,
// with the gables at the ends; 'z' turns it a quarter. wall: colour of the gables.
export function roof(S, hx, hz, y, rise, along, col, wall, seed, over = 0.42) {
  const dark = scale(col, 0.5), yr = y + rise;
  if (along === 'x') {
    const W = hx + over, D = hz + over, ye = y - (over * rise) / hz, len = Math.hypot(D, yr - ye), ny = D / len, nz = (yr - ye) / len;
    const cw = Math.max(1, Math.round((2 * W) / 0.5)), ch = Math.max(1, Math.round(len / 0.55));
    S.face(-W, ye, D, W, ye, D, W, yr, 0, -W, yr, 0, 0, ny, nz, col, 0.86, 1, cw, ch, seed, 6, 0);
    S.face(W, ye, -D, -W, ye, -D, -W, yr, 0, W, yr, 0, 0, ny, -nz, col, 0.86, 1, cw, ch, seed + 0.3, 6, 0);
    S.face(W, ye, D, -W, ye, D, -W, yr, 0, W, yr, 0, 0, -ny, -nz, dark, 1, 1, 1, 1, 0, 0, 0);
    S.face(-W, ye, -D, W, ye, -D, W, yr, 0, -W, yr, 0, 0, -ny, nz, dark, 1, 1, 1, 1, 0, 0, 0);
    S.face(hx, y, hz, hx, y, -hz, hx, yr, 0, hx, yr, 0, 1, 0, 0, wall, 0.92, 1, 1, 1, 0, 0, 0);
    S.face(-hx, y, -hz, -hx, y, hz, -hx, yr, 0, -hx, yr, 0, -1, 0, 0, wall, 0.92, 1, 1, 1, 0, 0, 0);
  } else {
    const W = hx + over, D = hz + over, ye = y - (over * rise) / hx, len = Math.hypot(W, yr - ye), ny = W / len, nx = (yr - ye) / len;
    const cw = Math.max(1, Math.round((2 * D) / 0.5)), ch = Math.max(1, Math.round(len / 0.55));
    S.face(W, ye, D, W, ye, -D, 0, yr, -D, 0, yr, D, nx, ny, 0, col, 0.86, 1, cw, ch, seed, 6, 0);
    S.face(-W, ye, -D, -W, ye, D, 0, yr, D, 0, yr, -D, -nx, ny, 0, col, 0.86, 1, cw, ch, seed + 0.3, 6, 0);
    S.face(W, ye, -D, W, ye, D, 0, yr, D, 0, yr, -D, -nx, -ny, 0, dark, 1, 1, 1, 1, 0, 0, 0);
    S.face(-W, ye, D, -W, ye, -D, 0, yr, -D, 0, yr, D, nx, -ny, 0, dark, 1, 1, 1, 1, 0, 0, 0);
    S.face(-hx, y, hz, hx, y, hz, 0, yr, hz, 0, yr, hz, 0, 0, 1, wall, 0.92, 1, 1, 1, 0, 0, 0);
    S.face(hx, y, -hz, -hx, y, -hz, 0, yr, -hz, 0, yr, -hz, 0, 0, -1, wall, 0.92, 1, 1, 1, 0, 0, 0);
  }
}

// A four-sided spire or cap: from the square (-r..r) at height y up to a point.
export function spire(S, r, y, rise, col, seed = 0) {
  const len = Math.hypot(r, rise), n = r / len, m = rise / len, ch = Math.max(1, Math.round(len / 0.55));
  S.face(-r, y, r, r, y, r, 0, y + rise, 0, 0, y + rise, 0, 0, n, m, col, 0.86, 1, 3, ch, seed, 6, 0);
  S.face(r, y, -r, -r, y, -r, 0, y + rise, 0, 0, y + rise, 0, 0, n, -m, col, 0.86, 1, 3, ch, seed, 6, 0);
  S.face(r, y, r, r, y, -r, 0, y + rise, 0, 0, y + rise, 0, m, n, 0, col, 0.86, 1, 3, ch, seed, 6, 0);
  S.face(-r, y, -r, -r, y, r, 0, y + rise, 0, 0, y + rise, 0, -m, n, 0, col, 0.86, 1, 3, ch, seed, 6, 0);
}

// A sloping sheet: an awning or a lean-to. From the edge (x0..x1, y0, z0) down or up to (x0..x1, y1, z1).
export function sheet(S, x0, x1, y0, z0, y1, z1, col, under = null) {
  const len = Math.hypot(z1 - z0, y1 - y0), ny = Math.abs(z1 - z0) / len, nz = ((y0 - y1) / len) * Math.sign(z1 - z0);
  if (z1 > z0) {
    S.face(x0, y1, z1, x1, y1, z1, x1, y0, z0, x0, y0, z0, 0, ny, nz, col, 0.9, 1, 1, 1, 0, 0, 0);
    S.face(x1, y1, z1, x0, y1, z1, x0, y0, z0, x1, y0, z0, 0, -ny, -nz, under || scale(col, 0.6), 1, 1, 1, 1, 0, 0, 0);
  } else {
    S.face(x1, y1, z1, x0, y1, z1, x0, y0, z0, x1, y0, z0, 0, ny, nz, col, 0.9, 1, 1, 1, 0, 0, 0);
    S.face(x0, y1, z1, x1, y1, z1, x1, y0, z0, x0, y0, z0, 0, -ny, -nz, under || scale(col, 0.6), 1, 1, 1, 1, 0, 0, 0);
  }
}

// A striped awning out from a wall at z, over x0..x1.
export function awning(S, x0, x1, y, z, out, a, b = WHITE) {
  const n = Math.max(2, Math.round((x1 - x0) / 0.7)), w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) sheet(S, x0 + i * w, x0 + (i + 1) * w, y, z, y - out * 0.32, z + out, i % 2 ? b : a);
}

// Boards or planks seen face on: a thin panel with rows across it.
export function boards(S, x0, y0, x1, y1, z, col, rows, seed = 0) {
  S.face(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z, 0, 0, 1, col, 0.9, 1, 1, rows, seed, 6, 0);
}

export function cypress(S, x, y, z, h, rng) {
  const c = scale(rng.pick(CYPRESS), rng.range(0.85, 1.1)), w = h * 0.1 + 0.35;
  S.box(x - 0.14, y - 0.6, z - 0.14, x + 0.14, y + 0.9, z + 0.14, WOOD_DARK, { top: -1 });
  S.box(x - w, y + 0.7, z - w, x + w, y + h * 0.5, z + w, c, { bottom: true });
  S.box(x - w * 0.74, y + h * 0.5, z - w * 0.74, x + w * 0.74, y + h * 0.8, z + w * 0.74, c);
  S.box(x - w * 0.42, y + h * 0.8, z - w * 0.42, x + w * 0.42, y + h, z + w * 0.42, c);
}

// A round-headed tree: pine, olive, tamarisk.
export function tree(S, x, y, z, rng, size = 1) {
  const th = rng.range(2.2, 3.6) * size, c = scale(rng.pick(LEAF), rng.range(0.8, 1.1));
  S.box(x - 0.2, y - 0.8, z - 0.2, x + 0.2, y + th, z + 0.2, WOOD_DARK, { top: -1 });
  const n = rng.int(3, 4);
  for (let i = 0; i < n; i++) {
    const s = rng.range(0.9, 1.5) * size, px = x + rng.range(-1.1, 1.1) * size, pz = z + rng.range(-1.1, 1.1) * size, py = y + th + rng.range(-0.3, 1.2) * size;
    S.box(px - s, py - s * 0.8, pz - s, px + s, py + s * 0.8, pz + s, c, { bottom: true });
  }
}

// A lamp on a post: the post, the lantern, and its pool of light on the ground.
export function lampPost(B, x, y, z, h = 3.6) {
  const { T, G, D } = B;
  T.box(x - 0.07, y, z - 0.07, x + 0.07, y + h, z + 0.07, IRON, { top: -1 });
  T.box(x - 0.22, y + h + 0.42, z - 0.22, x + 0.22, y + h + 0.5, z + 0.22, IRON, { bottom: true });
  G.box(x - 0.16, y + h, z - 0.16, x + 0.16, y + h + 0.42, z + 0.16, LAMP);
  D.pool(G.ox + x * G.ux - z * G.uz, G.oz + x * G.uz + z * G.ux, 7, scale(LAMP, 0.16), G.oy + y);
}

export { lin, scale, makeRng, THREE };
