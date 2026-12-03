import * as THREE from 'three';
import { WATER_Y } from './config.js';
import { SolidBuilder, GlowBuilder, DecalBuilder, lin, scale } from './geo.js';
import { WHITE_UV } from './materials.js';

// Boats face -z, with the waterline at y = 0. Port (left, -x) shows red,
// starboard green.
const RED = [4, 0.2, 0.15], GREEN = [0.2, 4, 0.6], WARM = [1.5, 1.05, 0.5];
const CARGO = [0x8a3a2a, 0x2a4a7a, 0x2f6a4a, 0xb08a2a, 0x9a9aa0].map(lin);

function navLights(G, hw, z, y) {
  G.box(-hw - 0.2, y, z, -hw, y + 0.4, z + 0.5, RED);
  G.box(hw, y, z, hw + 0.2, y + 0.4, z + 0.5, GREEN);
}

const MODELS = {
  // Long, low and slow, with containers on deck and a wheelhouse aft.
  barge(S, G, D, rnd) {
    const hull = lin(0x3a2a26);
    S.box(-4, -0.8, -16, 4, 1.2, 16, hull);
    S.box(-3, -0.8, -19, 3, 1.0, -16, hull);
    for (let z = -14; z < 6; z += 6.6) for (const x of [-3.4, 0.3]) {
      const n = Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) S.box(x, 1.2 + k * 2.6, z, x + 3.1, 3.74 + k * 2.6, z + 6.2, scale(CARGO[Math.floor(rnd() * CARGO.length)], 0.8), { bottom: k > 0 });
    }
    S.box(-3, 1.2, 9.5, 3, 5.4, 15, lin(0x6a6a70));
    G.box(-3.05, 3.6, 9.45, 3.05, 4.6, 15.05, WARM);
    S.box(-0.1, 5.4, 12, 0.1, 9, 12.2, lin(0x30343c));
    G.box(-0.25, 9, 11.85, 0.25, 9.5, 12.35, [3, 3, 3]);
    navLights(G, 4, -14, 1.3);
    D.rect(-12, 2, 12, 24, 0.1, scale(WARM, 0.22));
  },

  // White, two decks of lit windows, a pink stripe on the funnel.
  ferry(S, G, D) {
    const white = lin(0xb8b8c0);
    S.box(-4.5, -0.8, -13, 4.5, 1.5, 14, lin(0x2a3a5a));
    S.box(-3.4, -0.8, -16, 3.4, 1.3, -13, lin(0x2a3a5a));
    S.box(-4, 1.5, -10.5, 4, 4.3, 11.5, white);
    G.box(-4.05, 2.3, -10, 4.05, 3.4, 11, [1.3, 1.1, 0.7]);
    S.box(-3.3, 4.3, -8, 3.3, 6.8, 7, white);
    G.box(-3.35, 5.0, -7.5, 3.35, 6.0, 6.5, [1.3, 1.1, 0.7]);
    S.box(-1.1, 6.8, 1, 1.1, 10, 4, lin(0x40444c));
    G.box(-1.16, 8.4, 0.94, 1.16, 9, 4.06, [2.6, 0.35, 0.9]);
    G.box(-0.25, 6.8, -7.2, 0.25, 7.3, -6.7, [3, 3, 3]);
    navLights(G, 4.5, -11, 1.6);
    D.rect(-16, -18, 16, 18, 0.1, [0.3, 0.25, 0.15]);
  },

  // Small, one lantern on the mast and a few along the boom.
  fishing(S, G, D) {
    S.box(-1.9, -0.6, -4.5, 1.9, 0.9, 5, lin(0x2f5a5a));
    S.box(-1.2, -0.6, -6.5, 1.2, 0.8, -4.5, lin(0x2f5a5a));
    S.box(-1.3, 0.9, 0.5, 1.3, 2.9, 3.6, lin(0x8a8478));
    G.box(-1.34, 1.8, 0.46, 1.34, 2.5, 3.64, WARM);
    S.box(-0.08, 0.9, -2.4, 0.08, 6, -2.24, lin(0x30343c));
    S.box(-0.05, 5.2, -2.3, 0.05, 5.3, 4.6, lin(0x30343c));
    G.box(-0.25, 6, -2.57, 0.25, 6.5, -2.07, [3.2, 2.2, 0.8]);
    for (const z of [-0.6, 1.2, 3, 4.5]) G.box(-0.14, 4.85, z, 0.14, 5.2, z + 0.28, [2.6, 1.4, 0.5]);
    navLights(G, 1.9, -4, 1.0);
    D.rect(-9, -10, 9, 10, 0.1, [0.32, 0.2, 0.08]);
  },
};

const FLEET = ['barge', 'fishing', 'ferry', 'fishing', 'fishing', 'barge', 'fishing', 'ferry'];
const SPEED = { barge: 3.2, ferry: 6.5, fishing: 4.2 };
// The island is a rounded square, so the boats circle it on one too: far
// enough out to clear every quay. Inner ring one way, outer ring the other.
const RINGS = [985, 1060], MID_Z = -40;

function onRing(R, t, out) {
  const c = Math.cos(t), s = Math.sin(t);
  const r = R / (c * c * c * c + s * s * s * s) ** 0.25;
  return out.set(r * c, 0, MID_Z + r * s);
}

// A handful of lit boats slowly circling the island.
export class Boats {
  constructor(scene, mats) {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this.boats = FLEET.map((kind, i) => {
      const S = new SolidBuilder(), G = new GlowBuilder(WHITE_UV), D = new DecalBuilder();
      MODELS[kind](S, G, D, rnd);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(S.build(), mats.solid), new THREE.Mesh(G.build(), mats.glow), new THREE.Mesh(D.build(), mats.decal));
      scene.add(g);
      const ring = i % 2;
      return { g, R: RINGS[ring], dir: ring ? -1 : 1, t: (i / FLEET.length) * Math.PI * 2 + rnd(), speed: SPEED[kind] * (0.85 + 0.3 * rnd()), phase: rnd() * 6.28 };
    });
    this.time = 0;
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
  }

  update(dt) {
    this.time += dt;
    const a = this._a, b = this._b;
    for (const s of this.boats) {
      onRing(s.R, s.t, a);
      onRing(s.R, s.t + s.dir * 0.002, b);
      const hx = b.x - a.x, hz = b.z - a.z, step = Math.hypot(hx, hz);
      s.t += s.dir * 0.002 * ((s.speed * dt) / step);
      s.g.position.set(a.x, WATER_Y + Math.sin(this.time * 0.7 + s.phase) * 0.12, a.z);
      s.g.rotation.set(Math.sin(this.time * 0.5 + s.phase) * 0.012, Math.atan2(-hx, -hz), Math.sin(this.time * 0.6 + s.phase * 2) * 0.025);
    }
  }
}
