import * as THREE from 'three';

function finish(geo, index, vertCount) {
  geo.setIndex(vertCount > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : new THREE.Uint16BufferAttribute(index, 1));
  geo.computeBoundingSphere();
  return geo;
}

// Lit, vertex-coloured boxes. aUv carries facade coordinates in window cells,
// aData = (seed, surface type, window tint) and drives the facade shader.
export class SolidBuilder {
  constructor() {
    this.p = []; this.n = []; this.c = []; this.u = []; this.d = []; this.i = []; this.v = 0;
  }

  face(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, col, s0, s1, cw, ch, seed, type, tint) {
    this.p.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    this.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    const r = col[0], g = col[1], b = col[2];
    this.c.push(r * s0, g * s0, b * s0, r * s0, g * s0, b * s0, r * s1, g * s1, b * s1, r * s1, g * s1, b * s1);
    this.u.push(0, 0, cw, 0, cw, ch, 0, ch);
    this.d.push(seed, type, tint, seed, type, tint, seed, type, tint, seed, type, tint);
    const v = this.v;
    this.i.push(v, v + 1, v + 2, v, v + 2, v + 3);
    this.v += 4;
  }

  // o: { type, seed, tint, cw, ch, top, bottom, sides }
  // top: surface type for the top face, or -1 to skip it.
  box(x0, y0, z0, x1, y1, z1, col, o = {}) {
    const type = o.type || 0, seed = o.seed || 0, tint = o.tint || 0;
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

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aUv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('aData', new THREE.Float32BufferAttribute(this.d, 3));
    return finish(g, this.i, this.v);
  }
}

// Unlit emissive geometry: sign quads (atlas UVs) and plain glowing boxes.
// aFx: 0 steady, (0,1) neon flicker, >= 2 slow blink.
export class GlowBuilder {
  constructor(whiteUv) {
    this.p = []; this.c = []; this.u = []; this.f = []; this.i = []; this.v = 0;
    this.wu = whiteUv[0]; this.wv = whiteUv[1];
  }

  // Upright quad centred on (cx,cy,cz); (rx,rz) is its horizontal "right"
  // direction, so it faces right x up.
  quad(cx, cy, cz, rx, rz, w, h, uv, col, fx = 0) {
    const hw = w / 2, hh = h / 2;
    this.p.push(
      cx - rx * hw, cy - hh, cz - rz * hw,
      cx + rx * hw, cy - hh, cz + rz * hw,
      cx + rx * hw, cy + hh, cz + rz * hw,
      cx - rx * hw, cy + hh, cz - rz * hw,
    );
    this.u.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    this.push4(col, fx);
  }

  push4(col, fx) {
    for (let k = 0; k < 4; k++) { this.c.push(col[0], col[1], col[2]); this.f.push(fx); }
    const v = this.v;
    this.i.push(v, v + 1, v + 2, v, v + 2, v + 3);
    this.v += 4;
  }

  flat(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, col, fx) {
    this.p.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    const u = this.wu, v = this.wv;
    this.u.push(u, v, u, v, u, v, u, v);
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

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('aFx', new THREE.Float32BufferAttribute(this.f, 1));
    return finish(g, this.i, this.v);
  }
}

// Additive light pools on the ground: fake wet-street reflections.
export class DecalBuilder {
  constructor() {
    this.p = []; this.c = []; this.u = []; this.i = []; this.v = 0;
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
    this.p.push(a0, y, b1, a1, y, b1, a1, y, b0, a0, y, b0);
    this.u.push(u0, v1, u1, v1, u1, v0, u0, v0);
    for (let k = 0; k < 4; k++) this.c.push(col[0], col[1], col[2]);
    const v = this.v;
    this.i.push(v, v + 1, v + 2, v, v + 2, v + 3);
    this.v += 4;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    return finish(g, this.i, this.v);
  }
}

export function lin(hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

export function scale(c, k) {
  return [c[0] * k, c[1] * k, c[2] * k];
}
