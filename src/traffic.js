import * as THREE from 'three';
import { CELL, VIEW_R } from './config.js';
import { SolidBuilder, GlowBuilder, lin, scale } from './geo.js';
import { WHITE_UV, SIGN_H } from './materials.js';

const N = 48; // deliberately sparse: enough that the sky is not empty
const WRAP = VIEW_R * CELL * 0.92;
const LANE = 3.2;
// Lanes along x and along z use different heights, so they never cross.
const LEVELS = [[44, 84, 128], [28, 62, 105]];
// What the airships advertise, and in which neon.
const AD_WORDS = ['NOODLES', 'HOTEL', 'ARCADE', 'DINER', 'KARAOKE', 'SYNTH'];
const AD_COLS = [0xff2a6d, 0x05d9e8, 0xffd319, 0xff7a1a, 0xb967ff, 0x01ffc3];
export const PAINT = [0x8a3b2a, 0x2a5a7a, 0x7a7a82, 0xb08a3a, 0x3a3a44, 0x5a2a5a, 0xc8c8d0, 0x2f6a5a];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
// Traffic keeps to the island: lanes stop at its outermost streets, and cars
// shrink away to nothing a little way out over the bay.
const LANE_MAX = 10, FADE_IN = 960, FADE_OUT = 1040;

function buildShip(mats, rnd) {
  const S = new SolidBuilder(), G = new GlowBuilder(WHITE_UV);
  const hull = lin(0x2a2e3a), dark = lin(0x1a1c24);
  S.box(-6, -5, -24, 6, 5, 24, hull, { bottom: true });
  S.box(-4.5, 5, -16, 4.5, 7, 14, dark);
  S.box(-4, -7, -10, 4, -5, 10, dark, { bottom: true });
  S.box(-3, -2.5, -29, 3, 2.5, -24, hull, { bottom: true });
  S.box(-0.4, 7, 10, 0.4, 13, 20, dark);
  const uv = SIGN_H[AD_WORDS[Math.floor(rnd() * AD_WORDS.length)]];
  const col = scale(lin(AD_COLS[Math.floor(rnd() * AD_COLS.length)]), 1.4);
  G.quad(6.1, 0, 0, 0, -1, 18, 9, uv, col, 0);
  G.quad(-6.1, 0, 0, 0, 1, 18, 9, uv, col, 0);
  G.box(-3.6, -7.2, -9, 3.6, -7.05, 9, [0.5, 2.2, 2.6]);
  G.box(-0.5, 13, 14.5, 0.5, 14, 15.5, [5, 0.2, 0.15], 2.1);
  G.box(6, -0.5, -23.5, 6.6, 0.5, -22.5, [0.2, 5, 0.6], 2.6);
  G.box(-6.6, -0.5, -23.5, -6, 0.5, -22.5, [5, 0.2, 0.15], 2.6);
  for (const sx of [-1, 1]) for (const z of [-14, 14]) {
    S.box(sx * 7.2 - 1.2, -3.5, z - 3, sx * 7.2 + 1.2, -1, z + 3, dark, { bottom: true });
    G.box(sx * 7.2 - 0.8, -3.7, z - 2.4, sx * 7.2 + 0.8, -3.5, z + 2.4, [0.4, 2.6, 3.2]);
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(S.build(), mats.solid), new THREE.Mesh(G.build(), mats.glow));
  return g;
}

// Sky-lane traffic recycled around the player, plus a few slow airships.
export class Traffic {
  constructor(scene, mats) {
    const S = new SolidBuilder(), G = new GlowBuilder(WHITE_UV);
    S.box(-0.9, -0.45, -2.1, 0.9, 0.1, 2.1, [1, 1, 1], { bottom: true });
    S.box(-0.75, 0.1, -0.8, 0.75, 0.55, 1.2, [0.1, 0.12, 0.16]);
    G.box(-0.8, -0.3, -2.18, -0.3, 0.0, -2.1, [6, 5.2, 4]);
    G.box(0.3, -0.3, -2.18, 0.8, 0.0, -2.1, [6, 5.2, 4]);
    G.box(-0.85, -0.3, 2.1, 0.85, 0.0, 2.18, [6, 0.35, 0.22]);
    G.box(-0.6, -0.5, -1.4, 0.6, -0.46, 1.4, [0.2, 1.6, 2.0]);
    this.body = new THREE.InstancedMesh(S.build(), new THREE.MeshLambertMaterial({ vertexColors: true }), N);
    this.lights = new THREE.InstancedMesh(G.build(), new THREE.MeshBasicMaterial({ vertexColors: true }), N);
    for (const m of [this.body, this.lights]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      scene.add(m);
    }
    this.cars = [];
    const col = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const axis = i % 2, dir = Math.random() < 0.5 ? -1 : 1;
      const big = Math.random() < 0.12;
      const c = {
        axis, dir, s: (Math.random() * 2 - 1) * WRAP, lane: 0, y: 0,
        speed: big ? 8 + Math.random() * 4 : 11 + Math.random() * 8,
        phase: Math.random() * 6.28,
        scale: big ? [1.5, 1.7, 2.4] : [1, 1, 1],
        yaw: axis === 0 ? -dir * Math.PI / 2 : (dir > 0 ? Math.PI : 0),
      };
      this.pickLane(c, 0, false);
      this.cars.push(c);
      col.set(PAINT[Math.floor(Math.random() * PAINT.length)]).multiplyScalar(0.7 + Math.random() * 0.5);
      this.body.setColorAt(i, col);
    }
    this.body.instanceColor.needsUpdate = true;

    this.ships = [];
    for (let i = 0; i < 3; i++) {
      const g = buildShip(mats, Math.random);
      const axis = i % 2, dir = i === 1 ? -1 : 1;
      g.rotation.y = axis === 0 ? -dir * Math.PI / 2 : (dir > 0 ? Math.PI : 0);
      scene.add(g);
      this.ships.push({ g, axis, dir, s: (Math.random() * 2 - 1) * 400, lane: (i - 1) * 260 + 60, y: 360 + i * 22, speed: 5 + i * 1.5 });
    }
    this.t = 0;
  }

  pickLane(c, across, far) {
    const off = far ? (Math.random() < 0.5 ? -1 : 1) * (2 + Math.floor(Math.random() * 2)) : Math.floor(Math.random() * 7) - 3;
    const idx = Math.max(-LANE_MAX, Math.min(LANE_MAX, Math.round(across / CELL) + off));
    c.lane = idx * CELL + (c.axis === 0 ? c.dir : -c.dir) * LANE;
    const lv = LEVELS[c.axis];
    c.y = lv[Math.min(lv.length - 1, Math.floor(Math.random() ** 1.6 * lv.length))] + (Math.random() - 0.5) * 3;
  }

  update(dt, focus) {
    this.t += dt;
    for (let i = 0; i < N; i++) {
      const c = this.cars[i];
      c.s += c.dir * c.speed * dt;
      const along = c.axis === 0 ? focus.x : focus.z, across = c.axis === 0 ? focus.z : focus.x;
      if ((c.s - along) * c.dir > WRAP) {
        c.s = along - c.dir * WRAP * (0.85 + 0.15 * Math.random());
        this.pickLane(c, across, false);
      } else if ((c.s - along) * c.dir < -WRAP * 1.05) {
        c.s = along + c.dir * WRAP * (0.85 + 0.15 * Math.random());
        this.pickLane(c, across, false);
      } else if (Math.abs(c.lane - across) > WRAP && Math.abs(across) < LANE_MAX * CELL) {
        this.pickLane(c, across, true);
      }
      const y = c.y + Math.sin(this.t * 1.3 + c.phase) * 0.25;
      if (c.axis === 0) _v.set(c.s, y, c.lane); else _v.set(c.lane, y, c.s);
      const out = (_v.x ** 4 + _v.z ** 4) ** 0.25;
      const k = Math.min(1, (FADE_OUT - out) / (FADE_OUT - FADE_IN));
      if (k <= 0) {
        this.body.setMatrixAt(i, ZERO);
        this.lights.setMatrixAt(i, ZERO);
        continue;
      }
      _q.setFromAxisAngle(UP, c.yaw);
      _s.set(c.scale[0] * k, c.scale[1] * k, c.scale[2] * k);
      _m.compose(_v, _q, _s);
      this.body.setMatrixAt(i, _m);
      this.lights.setMatrixAt(i, _m);
    }
    this.body.instanceMatrix.needsUpdate = true;
    this.lights.instanceMatrix.needsUpdate = true;

    for (const sh of this.ships) {
      sh.s += sh.dir * sh.speed * dt;
      const along = sh.axis === 0 ? focus.x : focus.z, across = sh.axis === 0 ? focus.z : focus.x;
      if ((sh.s - along) * sh.dir > 620) sh.s = along - sh.dir * 600;
      if (Math.abs(sh.lane - across) > 620) sh.lane = across + (Math.random() - 0.5) * 500;
      const y = sh.y + Math.sin(this.t * 0.2 + sh.y) * 2;
      if (sh.axis === 0) sh.g.position.set(sh.s, y, sh.lane); else sh.g.position.set(sh.lane, y, sh.s);
    }
  }
}
