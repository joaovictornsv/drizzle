import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LANDMARKS } from './map.js';
import { makeBeamMaterial } from './materials.js';

const TAU = Math.PI * 2;
const spot = (id) => LANDMARKS.find((l) => l.id === id);

// Box with a flat vertex colour, optionally moved by a matrix.
function box(w, h, d, col, m) {
  const g = new THREE.BoxGeometry(w, h, d);
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (m) g.applyMatrix4(m);
  return g;
}

// Place something at radius r on a wheel that turns about the x axis.
const _rot = new THREE.Matrix4(), _tr = new THREE.Matrix4();
const onWheel = (angle, x, r) => new THREE.Matrix4().multiplyMatrices(_rot.makeRotationX(angle), _tr.makeTranslation(x, r, 0));

// The lighthouse beam: two opposite shafts of light, each a pair of crossed
// quads that fade to nothing at the far end.
function buildBeam() {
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

const R = 30, HUB_Y = 38, SIDE = 1.3, CABINS = 12;
const WHEEL_NEON = [[2.6, 0.35, 0.9], [0.25, 2.0, 2.4], [2.6, 1.9, 0.3]];

// The turning parts of the ferris wheel: rims, spokes, bulbs. Cabins are separate
// so they can stay upright.
function buildWheel() {
  const steel = [0.2, 0.21, 0.25], solid = [], glow = [];
  const SEG = 24, chord = 2 * R * Math.sin(Math.PI / SEG) + 0.1;
  for (const sx of [-SIDE, SIDE]) {
    for (let i = 0; i < SEG; i++) {
      const a = ((i + 0.5) / SEG) * TAU;
      solid.push(box(0.4, 0.4, chord, steel, onWheel(a, sx, R * Math.cos(Math.PI / SEG))));
      solid.push(box(0.25, 0.25, chord * 0.5, steel, onWheel(a, sx, R * 0.5 * Math.cos(Math.PI / SEG))));
    }
    for (let i = 0; i < CABINS; i++) {
      const a = (i / CABINS) * TAU, neon = WHEEL_NEON[i % 3];
      solid.push(box(0.24, R, 0.24, steel, onWheel(a, sx, R / 2)));
      // A strip of light down the outside of each spoke.
      glow.push(box(0.1, R * 0.62, 0.12, neon, onWheel(a, sx * 1.12, R * 0.62)));
    }
    for (let i = 0; i < 48; i++) {
      glow.push(box(0.3, 0.45, 0.45, WHEEL_NEON[i % 3], onWheel((i / 48) * TAU, sx * 1.2, R + 0.25)));
    }
  }
  for (let i = 0; i < CABINS; i++) solid.push(box(2 * SIDE, 0.22, 0.22, steel, onWheel((i / CABINS) * TAU, 0, R)));
  solid.push(box(2 * SIDE + 1, 2.4, 2.4, steel));
  for (const sx of [-1, 1]) glow.push(box(0.12, 4.4, 4.4, [2.4, 2.0, 1.1], new THREE.Matrix4().makeTranslation(sx * (SIDE + 0.55), 0, 0)));
  return { solid: mergeGeometries(solid), glow: mergeGeometries(glow) };
}

// The moving parts of the landmarks: the lighthouse beam and the ferris wheel.
// Their fixed parts (tower, pylons) are built with the rest of the city.
export class Landmarks {
  constructor(scene) {
    const light = spot('lighthouse');
    this.beamMat = makeBeamMaterial();
    this.beam = new THREE.Mesh(buildBeam(), this.beamMat);
    this.beam.position.set(light.x, 44.2, light.z);
    scene.add(this.beam);

    const site = spot('wheel');
    this.hub = new THREE.Vector3(site.x, HUB_Y, site.z);
    const parts = buildWheel();
    this.lightMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.wheel = new THREE.Group();
    this.wheel.add(
      new THREE.Mesh(parts.solid, new THREE.MeshLambertMaterial({ vertexColors: true })),
      new THREE.Mesh(parts.glow, this.lightMat),
    );
    this.wheel.position.copy(this.hub);
    scene.add(this.wheel);

    // Cabins hang from the rim: a hanger, a box, and a lit window band.
    const down = (y) => new THREE.Matrix4().makeTranslation(0, y, 0);
    const cabinGeo = mergeGeometries([
      box(0.14, 1.0, 0.14, [0.2, 0.21, 0.25], down(-0.5)),
      box(2.1, 0.9, 2.3, [1, 1, 1], down(-2.75)),
      box(2.3, 0.2, 2.5, [1, 1, 1], down(-1.0)),
    ]);
    this.cabins = new THREE.InstancedMesh(cabinGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), CABINS);
    this.windows = new THREE.InstancedMesh(box(2.05, 1.2, 2.25, [1.5, 1.05, 0.55], down(-1.7)), this.lightMat, CABINS);
    const paint = [0xb03a4a, 0x2f7a8a, 0xc9a04a, 0x6a4a9a], col = new THREE.Color();
    for (let i = 0; i < CABINS; i++) this.cabins.setColorAt(i, col.set(paint[i % paint.length]));
    for (const m of [this.cabins, this.windows]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      scene.add(m);
    }
    this.turn = 0;
    this.sweep = 0;
    this._m = new THREE.Matrix4();
  }

  // night: 0 by day, 1 at night. Lights are dimmer in daylight.
  update(dt, night) {
    this.sweep += dt * 0.42;
    this.beam.rotation.y = this.sweep;
    this.beamMat.color.setScalar(0.12 + 0.88 * night);

    this.turn += dt * 0.07;
    this.wheel.rotation.x = this.turn;
    this.lightMat.color.setScalar(0.45 + 0.55 * night);
    for (let i = 0; i < CABINS; i++) {
      const a = this.turn + (i / CABINS) * TAU;
      this._m.makeTranslation(this.hub.x, this.hub.y + R * Math.cos(a), this.hub.z + R * Math.sin(a));
      this.cabins.setMatrixAt(i, this._m);
      this.windows.setMatrixAt(i, this._m);
    }
    this.cabins.instanceMatrix.needsUpdate = true;
    this.windows.instanceMatrix.needsUpdate = true;
  }
}
