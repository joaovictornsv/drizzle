import * as THREE from 'three';

// A list of numbers that grows as it is written. Blocks of the city are built
// all the time while moving, and writing straight into typed arrays is far
// quicker than pushing to plain ones and converting them at the end.
class Floats {
  constructor() { this.a = new Float32Array(8192); this.n = 0; }

  // Make room for k more values; returns where the first of them goes.
  grow(k) {
    const at = this.n;
    this.n += k;
    if (this.n > this.a.length) {
      const b = new Float32Array(Math.max(this.n, this.a.length * 2));
      b.set(this.a);
      this.a = b;
    }
    return at;
  }
}

// Finished lists are kept and handed to the next builder, so after the first
// few blocks nothing has to grow any more.
const spare = [];
function floats() {
  const f = spare.pop() || new Floats();
  f.n = 0;
  return f;
}

// An attribute holding a copy of what was written. The list goes back for reuse.
function attr(f, size) {
  spare.push(f);
  return new THREE.BufferAttribute(f.a.slice(0, f.n), size);
}

// The four corners of a quad.
function corners(f, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz) {
  const i = f.grow(12), a = f.a;
  a[i] = ax; a[i + 1] = ay; a[i + 2] = az; a[i + 3] = bx; a[i + 4] = by; a[i + 5] = bz;
  a[i + 6] = cx; a[i + 7] = cy; a[i + 8] = cz; a[i + 9] = dx; a[i + 10] = dy; a[i + 11] = dz;
}

// The same three values for each corner of a quad.
function each(f, x, y, z) {
  const i = f.grow(12), a = f.a;
  a[i] = a[i + 3] = a[i + 6] = a[i + 9] = x;
  a[i + 1] = a[i + 4] = a[i + 7] = a[i + 10] = y;
  a[i + 2] = a[i + 5] = a[i + 8] = a[i + 11] = z;
}

function uvs(f, u0, v0, u1, v1, u2, v2, u3, v3) {
  const i = f.grow(8), a = f.a;
  a[i] = u0; a[i + 1] = v0; a[i + 2] = u1; a[i + 3] = v1; a[i + 4] = u2; a[i + 5] = v2; a[i + 6] = u3; a[i + 7] = v3;
}

// Everything is made of quads, four vertices in a row: two triangles each.
function finish(geo, vertCount) {
  const index = new (vertCount > 65535 ? Uint32Array : Uint16Array)((vertCount / 4) * 6);
  for (let i = 0, v = 0; v < vertCount; v += 4) {
    index[i++] = v; index[i++] = v + 1; index[i++] = v + 2;
    index[i++] = v; index[i++] = v + 2; index[i++] = v + 3;
  }
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeBoundingSphere();
  return geo;
}

// Lit, vertex-coloured boxes. aUv carries facade coordinates in window cells,
// aData = (seed, surface type, window tint + 8 x zone) and drives the facade shader.
// zone: which street light washes over what is built (SPILL in materials.js); 0 unless set.
export class SolidBuilder {
  constructor() {
    this.p = floats(); this.n = floats(); this.c = floats(); this.u = floats(); this.d = floats(); this.v = 0;
    this.zone = 0;
  }

  face(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, col, s0, s1, cw, ch, seed, type, tint) {
    corners(this.p, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    each(this.n, nx, ny, nz);
    const r = col[0], g = col[1], b = col[2];
    corners(this.c, r * s0, g * s0, b * s0, r * s0, g * s0, b * s0, r * s1, g * s1, b * s1, r * s1, g * s1, b * s1);
    uvs(this.u, 0, 0, cw, 0, cw, ch, 0, ch);
    each(this.d, seed, type, tint);
    this.v += 4;
  }

  // o: { type, seed, tint, cw, ch, top, bottom, sides }
  // top: surface type for the top face, or -1 to skip it.
  box(x0, y0, z0, x1, y1, z1, col, o = {}) {
    const type = o.type || 0, seed = o.seed || 0, tint = (o.tint || 0) + this.zone * 8;
    const top = o.top === undefined ? 0 : o.top;
    if (o.sides !== false) {
      const h = y1 - y0, wx = x1 - x0, wz = z1 - z0;
      const ch = type ? Math.max(1, Math.round(h / (o.ch || 3.2))) : 1;
      const cx = type ? Math.max(1, Math.round(wx / (o.cw || 2.2))) : 1;
      const cz = type ? Math.max(1, Math.round(wz / (o.cw || 2.2))) : 1;
      const s0 = 0.78, s1 = 1.0;
      this.face(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0, col, s0, s1, cz, ch, seed, type, tint);
      this.face(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, col, s0, s1, cz, ch, seed + 0.13, type, tint);
      this.face(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, col, s0, s1, cx, ch, seed + 0.29, type, tint);
      this.face(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1, col, s0, s1, cx, ch, seed + 0.41, type, tint);
    }
    if (top >= 0) this.face(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, 0, 1, 0, col, 1, 1, 1, 1, seed, top, tint);
    if (o.bottom) this.face(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, col, 0.6, 0.6, 1, 1, seed, 0, tint);
  }

  // Nothing was added, or it is not wanted: hand the lists back.
  drop() { spare.push(this.p, this.n, this.c, this.u, this.d); this.p = this.n = this.c = this.u = this.d = null; }

  // Call once: the builder is used up.
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', attr(this.p, 3));
    g.setAttribute('normal', attr(this.n, 3));
    g.setAttribute('color', attr(this.c, 3));
    g.setAttribute('aUv', attr(this.u, 2));
    g.setAttribute('aData', attr(this.d, 3));
    this.p = this.n = this.c = this.u = this.d = null;
    return finish(g, this.v);
  }
}

// Unlit emissive geometry: sign quads (atlas UVs) and plain glowing boxes.
// aFx: 0 steady, (0,1) neon flicker, >= 2 slow blink, -1 painted (follows the daylight, does not glow).
export class GlowBuilder {
  constructor(whiteUv) {
    this.p = floats(); this.c = floats(); this.u = floats(); this.f = floats(); this.v = 0;
    this.wu = whiteUv[0]; this.wv = whiteUv[1];
  }

  // Upright quad centred on (cx,cy,cz); (rx,rz) is its horizontal "right"
  // direction, so it faces right x up.
  quad(cx, cy, cz, rx, rz, w, h, uv, col, fx = 0) {
    const hw = w / 2, hh = h / 2;
    corners(
      this.p,
      cx - rx * hw, cy - hh, cz - rz * hw,
      cx + rx * hw, cy - hh, cz + rz * hw,
      cx + rx * hw, cy + hh, cz + rz * hw,
      cx - rx * hw, cy + hh, cz - rz * hw,
    );
    uvs(this.u, uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    this.push4(col, fx);
  }

  push4(col, fx) {
    each(this.c, col[0], col[1], col[2]);
    const i = this.f.grow(4), a = this.f.a;
    a[i] = a[i + 1] = a[i + 2] = a[i + 3] = fx;
    this.v += 4;
  }

  flat(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, col, fx) {
    corners(this.p, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    const u = this.wu, v = this.wv;
    uvs(this.u, u, v, u, v, u, v, u, v);
    this.push4(col, fx);
  }

  box(x0, y0, z0, x1, y1, z1, col, fx = 0) {
    this.flat(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, col, fx);
    this.flat(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, col, fx);
    this.flat(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, col, fx);
    this.flat(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, col, fx);
    this.flat(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, col, fx);
    this.flat(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, col, fx);
  }

  drop() { spare.push(this.p, this.c, this.u, this.f); this.p = this.c = this.u = this.f = null; }

  // Call once: the builder is used up.
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', attr(this.p, 3));
    g.setAttribute('color', attr(this.c, 3));
    g.setAttribute('uv', attr(this.u, 2));
    g.setAttribute('aFx', attr(this.f, 1));
    this.p = this.c = this.u = this.f = null;
    return finish(g, this.v);
  }
}

// Additive light pools on the ground: fake wet-street reflections.
export class DecalBuilder {
  constructor() {
    this.p = floats(); this.c = floats(); this.u = floats(); this.v = 0;
  }

  // clip: optional [x0, z0, x1, z1]; the pool is cut to it and keeps its falloff.
  rect(x0, z0, x1, z1, y, col, clip) {
    let a0 = x0, b0 = z0, a1 = x1, b1 = z1;
    if (clip) {
      a0 = Math.max(a0, clip[0]); b0 = Math.max(b0, clip[1]);
      a1 = Math.min(a1, clip[2]); b1 = Math.min(b1, clip[3]);
      if (a1 <= a0 || b1 <= b0) return;
    }
    const w = x1 - x0, d = z1 - z0;
    const u0 = (a0 - x0) / w, u1 = (a1 - x0) / w, v0 = (b0 - z0) / d, v1 = (b1 - z0) / d;
    corners(this.p, a0, y, b1, a1, y, b1, a1, y, b0, a0, y, b0);
    uvs(this.u, u0, v1, u1, v1, u1, v0, u0, v0);
    each(this.c, col[0], col[1], col[2]);
    this.v += 4;
  }

  // A whole pool on ground that is not level: its four corners, going round.
  quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, col) {
    corners(this.p, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    uvs(this.u, 0, 1, 1, 1, 1, 0, 0, 0);
    each(this.c, col[0], col[1], col[2]);
    this.v += 4;
  }

  drop() { spare.push(this.p, this.c, this.u); this.p = this.c = this.u = null; }

  // Call once: the builder is used up.
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', attr(this.p, 3));
    g.setAttribute('color', attr(this.c, 3));
    g.setAttribute('uv', attr(this.u, 2));
    this.p = this.c = this.u = null;
    return finish(g, this.v);
  }
}

export function lin(hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

export function scale(c, k) {
  return [c[0] * k, c[1] * k, c[2] * k];
}

// The lighthouse beam: two opposite shafts of light, each a pair of crossed
// quads that fade to nothing at the far end.
export function buildBeam() {
  const p = [], c = [], idx = [];
  const r0 = 2.6, r1 = 300, near = [0.3, 0.27, 0.19];
  for (const dir of [1, -1]) {
    for (const [wy, wz] of [[0, 1], [1, 0]]) {
      // Half-widths: narrow at the lamp, wide where it dies out.
      const a = 0.8, b = wz ? 9 : 4;
      const v = p.length / 3;
      p.push(dir * r0, -wy * a, -wz * a, dir * r0, wy * a, wz * a, dir * r1, wy * b, wz * b, dir * r1, -wy * b, -wz * b);
      c.push(...near, ...near, 0, 0, 0, 0, 0, 0);
      idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.setIndex(idx);
  return g;
}
