import * as THREE from 'three';
import { CELL, MAX_ALT, SEA_LIMIT } from './config.js';
import { isLand } from './map.js';
import { SolidBuilder, GlowBuilder, lin, scale } from './geo.js';
import { WHITE_UV } from './materials.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const _t = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3();

// A hover-car body in the given paint. Bodies of one colour share geometry.
const bodyGeo = new Map();
export function carBody(mats, paint = 0xc8632b) {
  if (!bodyGeo.has(paint)) bodyGeo.set(paint, buildGeo(paint));
  const [solid, glow] = bodyGeo.get(paint);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(solid, mats.solid), new THREE.Mesh(glow, mats.glow));
  g.rotation.order = 'YXZ';
  return g;
}

function buildGeo(paint) {
  const S = new SolidBuilder(), G = new GlowBuilder(WHITE_UV);
  const body = lin(paint), trim = lin(0x26282e), glass = [0.015, 0.025, 0.04];
  S.box(-1.0, -0.75, -2.3, 1.0, -0.2, 2.3, body, { bottom: true });
  S.box(-0.85, -0.7, -2.85, 0.85, -0.32, -2.3, body, { bottom: true });
  S.box(-0.86, -0.2, -1.0, 0.86, 0.36, 1.3, glass);
  S.box(-0.92, 0.36, -0.85, 0.92, 0.46, 1.25, body, { bottom: true });
  S.box(-1.02, -0.3, -0.4, 1.02, -0.18, 2.32, trim, { bottom: true });
  S.box(-0.95, -0.1, 2.0, 0.95, 0.28, 2.2, trim, { bottom: true });
  for (const sx of [-1, 1]) {
    for (const z of [-1.5, 1.45]) {
      S.box(sx * 1.0 - 0.3, -0.72, z - 0.6, sx * 1.0 + 0.3, -0.36, z + 0.6, trim, { bottom: true });
      G.box(sx * 1.0 - 0.2, -0.78, z - 0.45, sx * 1.0 + 0.2, -0.72, z + 0.45, [0.3, 2.4, 3.0]);
    }
    G.box(sx * 0.6 - 0.2, -0.56, -2.88, sx * 0.6 + 0.2, -0.42, -2.84, [5, 4.4, 3.4]);
  }
  G.box(-0.85, -0.52, 2.3, 0.85, -0.4, 2.35, [4.5, 0.25, 0.2]);
  G.box(-0.3, 0.46, 0.0, 0.3, 0.6, 0.35, scale(lin(0xffb030), 1.6));
  return [S.build(), G.build()];
}

// The hover car. Collides as a sphere; the hull floats inside it.
export class Car {
  constructor(scene, mats) {
    this.pos = new THREE.Vector3(-5.8, 2, 26); // at the kerb across the street
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.yawVel = 0;
    this.roll = 0;
    this.pitch = 0;
    this.r = 2.0;
    this.occupied = false;
    this.grounded = false;
    this.autopilot = false;
    this.guide = null; // { steer, thr, lift } from a route, used in place of the keys; or null
    this.pace = 1; // speed setting: scales thrust and top speed
    this.atSea = false;
    this.park = 0.45;
    this.camYaw = 0;
    this.orbYaw = 0;
    this.orbPitch = 0;
    this.orbIdle = 9;
    this.camFrac = 1;

    this.group = carBody(mats);
    this.head = new THREE.SpotLight(0xffe2b8, 0, 110, 0.55, 0.7, 1.6);
    this.head.position.set(0, -0.5, -3.1);
    this.head.target.position.set(0, -4, -40);
    this.under = new THREE.PointLight(0x40d8ff, 20, 14, 1.8);
    this.under.position.set(0, -1.1, 0);
    this.group.add(this.head, this.head.target, this.under);
    scene.add(this.group);
  }

  get speed() { return this.vel.length(); }

  update(dt, input, city, time) {
    let thr = 0;
    if (this.occupied) {
      let steer = input.axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']);
      thr = input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
      let lift = input.axis(['ShiftLeft', 'ShiftRight'], ['Space']);
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      const fx = -sin, fz = -cos, rx = cos, rz = -sin;
      let vf = this.vel.x * fx + this.vel.z * fz, vs = this.vel.x * rx + this.vel.z * rz;

      if (this.guide) {
        ({ steer, thr, lift } = this.guide);
        this.autopilot = false;
      } else if (this.autopilot) {
        if (steer || thr) {
          this.autopilot = false;
        } else {
          // Cruise: line up with the nearest street and keep to its right side.
          const ty = Math.round(this.yaw / (Math.PI / 2)) * (Math.PI / 2);
          const c = Math.cos(ty), s = Math.sin(ty);
          const err = Math.abs(c) > 0.5
            ? (Math.round(this.pos.x / CELL) * CELL + c * 3.2 - this.pos.x) * c
            : (Math.round(this.pos.z / CELL) * CELL - s * 3.2 - this.pos.z) * -s;
          steer = clamp(angDiff(ty - clamp(err * 0.035, -0.6, 0.6), this.yaw) * 2.5, -1, 1);
          thr = vf < 15 * this.pace ? 0.6 : 0;
        }
      }

      this.yawVel += (steer * 1.25 - this.yawVel) * Math.min(1, dt * 4.5);
      this.yaw += this.yawVel * dt;
      vf += thr * (thr > 0 ? 16 : 13) * this.pace * dt;
      vf = clamp(vf * Math.exp(-0.45 * dt), -12 * this.pace, 40 * this.pace);
      vs *= Math.exp(-3.5 * dt);
      this.vel.x = fx * vf + rx * vs;
      this.vel.z = fz * vf + rz * vs;
      this.vel.y += (lift * 13 * (0.5 + 0.5 * this.pace) - this.vel.y) * Math.min(1, dt * 3.5);
      if (this.pos.y > MAX_ALT) this.vel.y = Math.min(this.vel.y, MAX_ALT + 8 - this.pos.y);
      this.roll += (this.yawVel * 0.32 - vs * 0.02 - this.roll) * Math.min(1, dt * 5);
      this.pitch += (-thr * 0.06 + this.vel.y * 0.014 - this.pitch) * Math.min(1, dt * 4);
    } else {
      // Parked: bleed off speed and sink onto whatever is below.
      const k = Math.exp(-3 * dt);
      this.vel.x *= k; this.vel.z *= k;
      this.vel.y += (-3 - this.vel.y) * Math.min(1, dt * 2);
      this.yawVel *= k;
      this.roll *= k; this.pitch *= k;
      this.autopilot = false;
    }
    // Far out over the bay an offshore wind leans on the car, harder the
    // further it strays, until it cannot make headway.
    const out = Math.hypot(this.pos.x, this.pos.z);
    this.atSea = out > SEA_LIMIT;
    if (this.atSea) {
      const push = Math.min(45, (out - SEA_LIMIT) * 0.3) * dt;
      this.vel.x -= (this.pos.x / out) * push;
      this.vel.z -= (this.pos.z / out) * push;
    }
    this.pos.addScaledVector(this.vel, dt);
    this.grounded = city.collideSphere(this.pos, this.r, this.vel);

    this.park += ((this.occupied ? 0 : 0.5) - this.park) * Math.min(1, dt * 2);
    const hover = Math.sin(time * 1.8) * 0.07 * (1 - this.park);
    this.group.position.set(this.pos.x, this.pos.y + hover - this.park, this.pos.z);
    this.group.rotation.set(this.pitch, this.yaw, this.roll);
    this.head.intensity += ((this.occupied ? 2600 : 0) - this.head.intensity) * Math.min(1, dt * 4);
    this.under.intensity = this.occupied ? 45 : 16;
  }

  // Move into one of the spare cars (see parked.js). The body being left stays
  // where it rests, and `spare` is rewritten to describe it, so it can be
  // found and taken again later.
  takeOver(spare) {
    const left = this.group, pos = this.pos.clone(), yaw = this.yaw;
    this.group = spare.group;
    this.group.visible = true;
    this.group.add(this.head, this.head.target, this.under); // lights follow the driver
    this.pos.copy(spare.pos);
    this.yaw = spare.yaw;
    this.vel.set(0, 0, 0);
    this.yawVel = 0; this.roll = 0; this.pitch = 0; this.park = 0.5;
    spare.group = left; spare.pos.copy(pos); spare.yaw = yaw;
  }

  // Close enough to a surface, and slow enough, to step out.
  canExit(city) {
    const gap = this.pos.y - this.r - city.surfaceAt(this.pos.x, this.pos.z, this.pos.y);
    return isLand(this.pos.x, this.pos.z) && (this.grounded || gap < 1.3) && this.speed < 7;
  }

  // Somewhere beside the car a person could stand, or null.
  exitSpot(city) {
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const tries = [[-2.7, 0], [2.7, 0], [-2.7, 2], [2.7, 2], [0, 4.2], [0, -4.6]];
    for (const [side, back] of tries) {
      const x = this.pos.x + cos * side + sin * back, z = this.pos.z - sin * side + cos * back;
      const y = city.surfaceAt(x, z, this.pos.y);
      if (isLand(x, z) && Math.abs(y - (this.pos.y - this.r)) < 2.2 && !city.inside(x, y + 1, z)) return new THREE.Vector3(x, y, z);
    }
    return null;
  }

  chase(dt, input, camera, city) {
    this.orbYaw -= input.mx * 0.0028;
    this.orbPitch = clamp(this.orbPitch + input.my * 0.002, -0.45, 1.15);
    if (input.mx || input.my) this.orbIdle = 0; else this.orbIdle += dt;
    const sp = this.speed;
    if (this.orbIdle > 3 && sp > 3) {
      const k = 1 - Math.exp(-dt * 1.2);
      this.orbYaw -= this.orbYaw * k;
      this.orbPitch -= this.orbPitch * k * 0.5;
    }
    this.camYaw += angDiff(this.yaw, this.camYaw) * (1 - Math.exp(-dt * 3.2));
    const yaw = this.camYaw + this.orbYaw, pitch = 0.2 + this.orbPitch;
    const dist = 12 + sp * 0.07, cp = Math.cos(pitch);
    _t.set(this.pos.x, this.pos.y + 1.1, this.pos.z);
    _d.set(Math.sin(yaw) * cp * dist, Math.sin(pitch) * dist + 0.8, Math.cos(yaw) * cp * dist);
    // Pull the camera in if a wall or the ground is in the way.
    let free = 1;
    for (let i = 1; i <= 12; i++) {
      _p.copy(_t).addScaledVector(_d, i / 12);
      if (_p.y < 0.5 || city.inside(_p.x, _p.y, _p.z)) { free = (i - 1) / 12; break; }
    }
    free = Math.max(free, 0.12);
    this.camFrac = free < this.camFrac ? free : this.camFrac + (free - this.camFrac) * Math.min(1, dt * 2.5);
    camera.position.copy(_t).addScaledVector(_d, this.camFrac);
    camera.lookAt(_t.x, _t.y + 0.5, _t.z);
    return 62 + sp * 0.3;
  }
}
