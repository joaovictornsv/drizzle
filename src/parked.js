import { CELL, WORLD_SEED } from './config.js';
import { hash2i } from './rng.js';
import { SIZE, HALF, cell } from './map.js';
import { carBody } from './car.js';

const PAINT = [0x2f7a8a, 0xb8b0a0, 0x8a2f3a, 0x4a5a7a, 0xc9a04a, 0x6a4a9a];
const EVERY = 3; // one spare car per EVERY x EVERY blocks
const KERB = 5.8; // metres from the middle of the street: tight against the pavement
const REST_Y = 2; // where a car's centre sits when it rests on the street
const SHOW = 520; // metres; further than this the fog has them anyway

// Spare cars left at the kerb all over the island, always in the same spots.
// Any of them can be taken; the car you leave behind takes its place in the list.
export class Parked {
  constructor(scene, mats) {
    this.cars = [];
    for (let row = 0; row < SIZE; row++) for (let col = 0; col < SIZE; col++) {
      const cx = col - HALF, cz = row - HALF;
      if ((col + 1) % EVERY || (row + 1) % EVERY || cell(cx, cz) === '~') continue;
      const h = hash2i(cx, cz, WORLD_SEED + 77);
      // On the street along the block's west side, or the one along its north side,
      // mid-block so it is clear of the crossings.
      const along = 22 + ((h >>> 4) % 37), flip = (h >>> 2) & 1;
      const onWest = h & 1;
      const x = cx * CELL + (onWest ? KERB : along), z = cz * CELL + (onWest ? along : KERB);
      const yaw = onWest ? (flip ? 0 : Math.PI) : (flip ? Math.PI / 2 : -Math.PI / 2);
      const group = carBody(mats, PAINT[(h >>> 12) % PAINT.length]);
      const car = { group, pos: group.position.clone().set(x, REST_Y, z), yaw };
      this.cars.push(car);
      scene.add(group);
      this.place(car);
    }
  }

  // Put a car's body where its record says it is, settled on its skids.
  place(c) {
    c.group.position.set(c.pos.x, c.pos.y - 0.5, c.pos.z);
    c.group.rotation.set(0, c.yaw, 0);
  }

  update(focus) {
    for (const c of this.cars) {
      c.group.visible = Math.abs(c.pos.x - focus.x) < SHOW && Math.abs(c.pos.z - focus.z) < SHOW;
    }
  }

  // The closest spare within reach of a point, or null.
  nearest(p, reach) {
    let best = null, bd = reach;
    for (const c of this.cars) {
      const d = p.distanceTo(c.pos);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  // Keep a walker from passing through the spares.
  pushWalker(pos) {
    for (const c of this.cars) {
      const dx = pos.x - c.pos.x, dz = pos.z - c.pos.z, d = Math.hypot(dx, dz);
      if (d < 1.9 && d > 0.001 && Math.abs(pos.y - (c.pos.y - REST_Y)) < 2.2) {
        pos.x = c.pos.x + (dx / d) * 1.9;
        pos.z = c.pos.z + (dz / d) * 1.9;
      }
    }
  }

  // Keep the flying car from passing through them.
  pushCar(pos, vel) {
    for (const c of this.cars) boxPush(pos, vel, c.pos.x, c.pos.y, c.pos.z, Math.sin(c.yaw), Math.cos(c.yaw), 2.2, 1.7, 4.2);
  }
}

// Keep the flying car (at pos, moving at vel) out of a box centred on (x, y, z)
// and turned by the yaw whose sine and cosine are given; hw, hh, hl are half its
// width, height and length. The car is pushed out along whichever side it has
// entered least.
export function boxPush(pos, vel, x, y, z, sin, cos, hw, hh, hl) {
  const dx = pos.x - x, dz = pos.z - z, dy = pos.y - y;
  if (Math.abs(dx) > hw + hl || Math.abs(dz) > hw + hl || Math.abs(dy) > hh) return;
  const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos; // in the box's own frame
  const px = hw - Math.abs(lx), pz = hl - Math.abs(lz), py = hh - Math.abs(dy);
  if (px <= 0 || pz <= 0) return;
  let nx = 0, ny = 0, nz = 0, pen;
  if (py < px && py < pz) { ny = Math.sign(dy) || 1; pen = py; }
  else if (px < pz) { const s = Math.sign(lx) || 1; nx = s * cos; nz = -s * sin; pen = px; }
  else { const s = Math.sign(lz) || 1; nx = s * sin; nz = s * cos; pen = pz; }
  pos.x += nx * pen; pos.y += ny * pen; pos.z += nz * pen;
  const vn = vel.x * nx + vel.y * ny + vel.z * nz;
  if (vn < 0) { vel.x -= vn * nx; vel.y -= vn * ny; vel.z -= vn * nz; }
}
