import * as THREE from 'three';
import { CELL, HS, SLAB_H } from './config.js';
import { cell, DISTRICTS } from './map.js';

const N = 180;
const RANGE = 2; // blocks around the player that have people on them
const CLOTHES = [0x3a4a6a, 0x6a3a3a, 0x2a2a30, 0x5a5a48, 0x7a6a4a, 0x2f4a40, 0x8a8a90, 0x4a2f5a, 0xb0a070];
const SKIN = [0xe0b090, 0xc08a60, 0x8a5a3a, 0xf0c8a8, 0x6a4028];
const BROLLY = [0xff2a6d, 0x05d9e8, 0xffd319, 0xb967ff, 0x01ffc3, 0xe8f6ff, 0xff7a1a];
const _m = new THREE.Matrix4(), _a = new THREE.Matrix4(), _b = new THREE.Matrix4();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

function boxGeo(x0, y0, z0, x1, y1, z1) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}

// Blocky people walking laps of their block's pavement, some under umbrellas
// when it rains.
// A fixed pool is recycled onto the blocks nearest the player.
export class Peds {
  constructor(scene) {
    const lam = () => new THREE.MeshLambertMaterial();
    this.body = new THREE.InstancedMesh(boxGeo(-0.25, 0.8, -0.14, 0.25, 1.45, 0.14), lam(), N);
    this.head = new THREE.InstancedMesh(boxGeo(-0.15, 1.47, -0.15, 0.15, 1.77, 0.15), lam(), N);
    this.legs = new THREE.InstancedMesh(boxGeo(-0.09, -0.8, -0.1, 0.09, 0, 0.1), lam(), N * 2);
    this.stick = new THREE.InstancedMesh(boxGeo(0.24, 1.1, -0.22, 0.28, 2.1, -0.18), lam(), N);
    // Umbrella canopies glow faintly, like lit plastic.
    this.canopy = new THREE.InstancedMesh(boxGeo(-0.5, 2.1, -0.95, 1.0, 2.18, 0.55), new THREE.MeshBasicMaterial(), N);
    this.meshes = [this.body, this.head, this.legs, this.stick, this.canopy];
    for (const m of this.meshes) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      scene.add(m);
    }
    this.peds = [];
    const c = new THREE.Color();
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
    for (let i = 0; i < N; i++) {
      const p = {
        bx: Math.floor(Math.random() * (2 * RANGE + 1)) - RANGE, bz: Math.floor(Math.random() * (2 * RANGE + 1)) - RANGE,
        t: Math.random() * 1000, dir: Math.random() < 0.5 ? -1 : 1, speed: 0.9 + Math.random() * 0.8,
        inset: 1.3 + Math.random() * 1.2, phase: Math.random() * 6.28, umbrella: Math.random() < 0.45,
        brollyAt: 0.15 + Math.random() * 0.7, // how hard it must rain before they open it
        aside: 0, // metres stepped toward the middle of the block, to let a walker by
      };
      this.peds.push(p);
      this.body.setColorAt(i, c.set(pick(CLOTHES)));
      this.head.setColorAt(i, c.set(pick(SKIN)));
      this.legs.setColorAt(i * 2, c.set(0x1c1e26));
      this.legs.setColorAt(i * 2 + 1, c.set(0x1c1e26));
      this.stick.setColorAt(i, c.set(0x30343c));
      this.canopy.setColorAt(i, c.set(pick(BROLLY)).multiplyScalar(0.55));
    }
    for (const m of this.meshes) m.instanceColor.needsUpdate = true;
  }

  // walker: where someone on foot is, or null. People step aside for them.
  // rain: 0 (dry) to 1 (raining); umbrellas open and close one by one with it.
  update(dt, focus, walker, rain = 1) {
    const fcx = Math.floor(focus.x / CELL), fcz = Math.floor(focus.z / CELL);
    for (let i = 0; i < N; i++) {
      const p = this.peds[i];
      if (Math.max(Math.abs(p.bx - fcx), Math.abs(p.bz - fcz)) > RANGE) {
        // Left behind: move to the far edge of the populated area.
        const side = Math.floor(Math.random() * 4), k = Math.floor(Math.random() * (2 * RANGE + 1)) - RANGE;
        p.bx = fcx + (side === 0 ? -RANGE : side === 1 ? RANGE : k);
        p.bz = fcz + (side === 2 ? -RANGE : side === 3 ? RANGE : k);
      }
      // Nobody walks on water, and the working districts are nearly deserted.
      const kind = DISTRICTS[cell(p.bx, p.bz)].kind;
      if (kind === 'water' || ((kind === 'industry' || kind === 'harbour') && i % 4)) {
        this.body.setMatrixAt(i, ZERO); this.head.setMatrixAt(i, ZERO);
        this.stick.setMatrixAt(i, ZERO); this.canopy.setMatrixAt(i, ZERO);
        this.legs.setMatrixAt(i * 2, ZERO); this.legs.setMatrixAt(i * 2 + 1, ZERO);
        continue;
      }
      p.t += p.dir * p.speed * dt;
      const x0 = p.bx * CELL + HS + p.inset, z0 = p.bz * CELL + HS + p.inset;
      const L = CELL - 2 * HS - 2 * p.inset;
      const t = ((p.t % (4 * L)) + 4 * L) % (4 * L);
      const side = Math.floor(t / L), u = t - side * L;
      let x, z, hx, hz;
      if (side === 0) { x = x0 + u; z = z0; hx = 1; hz = 0; }
      else if (side === 1) { x = x0 + L; z = z0 + u; hx = 0; hz = 1; }
      else if (side === 2) { x = x0 + L - u; z = z0 + L; hx = -1; hz = 0; }
      else { x = x0; z = z0 + L - u; hx = 0; hz = -1; }
      // Step aside for a walker coming along the same pavement: to whichever
      // side leaves them the most room, staying on the pavement.
      let aside = 0;
      if (walker && Math.abs(walker.y - SLAB_H) < 1.5) {
        const dx = walker.x - x, dz = walker.z - z, along = Math.abs(dx * hx + dz * hz), off = dz * hx - dx * hz;
        if (along < 3 && Math.abs(off) < 0.9) {
          aside = Math.max(0.45 - p.inset, Math.min(2.75 - p.inset, off - (off < 0 ? -0.9 : 0.9))) * Math.min(1, (3 - along) / 1.5);
        }
      }
      p.aside += (aside - p.aside) * Math.min(1, dt * 6);
      x -= hz * p.aside; z += hx * p.aside;
      const yaw = Math.atan2(-hx * p.dir, -hz * p.dir);
      const cyc = p.t * 2.4 + p.phase;
      const swing = Math.sin(cyc * 2.2) * 0.55;
      const y = SLAB_H + Math.abs(Math.cos(cyc * 2.2)) * 0.03;

      _m.makeRotationY(yaw).setPosition(x, y, z);
      this.body.setMatrixAt(i, _m);
      this.head.setMatrixAt(i, _m);
      const brolly = p.umbrella && rain > p.brollyAt;
      this.stick.setMatrixAt(i, brolly ? _m : ZERO);
      this.canopy.setMatrixAt(i, brolly ? _m : ZERO);
      for (let k = 0; k < 2; k++) {
        _a.makeTranslation(k ? 0.13 : -0.13, 0.8, 0);
        _b.makeRotationX(k ? swing : -swing);
        _a.multiply(_b);
        _b.copy(_m).multiply(_a);
        this.legs.setMatrixAt(i * 2 + k, _b);
      }
    }
    for (const m of this.meshes) m.instanceMatrix.needsUpdate = true;
  }
}
