// The seaplane: what you fly in the village, in place of the island's hover car.
// It has the same shape to main.js as the car (src/car.js), but it is a plane:
// it has a throttle, it needs speed to stay up, and it only comes down on water.
//
//   W / S       more / less power; the setting stays where you leave it
//   A / D       turn
//   Space       lift off once fast enough, and climb
//   Shift       descend; over water, all the way down to land on it
//
// It cannot be crashed. Over land and roofs it holds itself a little above
// whatever is below, however slow it gets, so nothing leaves it stuck; cut the
// power over water and it settles there. You step out where it floats within
// reach of somewhere to stand: the pier, the quay, the beach.
import * as THREE from 'three';
import { SolidBuilder, GlowBuilder, lin, scale } from '../geo.js';
import { U, WHITE_UV } from '../materials.js';
import { SEA, LIMIT, MID } from './land.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const _t = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3();

export const FLOAT = 1.38; // height of the plane's middle above the sea when it floats
export const REACH = 21; // metres from the plane a place to step out may be
const TOP = 46; // metres a second flat out, at normal pace
const LIFT_OFF = 14; // ... needed to leave the water
const STALL = 11; // ... below which it sinks
const GLIDE = 8; // ... it never drops below in the air: it has to keep moving
const CLEAR = 5.5; // metres it keeps above land and roofs
export const CEILING = 260;

// A seaplane body in the given paint; bodies of one colour share their geometry.
// It faces -z; y = 0 is the middle of the cabin and the floats' keels are at -1.5.
const bodies = new Map();
export function planeBody(mats, paint = 0xc8483c) {
  if (!bodies.has(paint)) bodies.set(paint, build(paint));
  const [solid, glow, prop] = bodies.get(paint);
  const g = new THREE.Group();
  const spin = new THREE.Mesh(prop, mats.solid);
  spin.position.set(0, 0, -3.42);
  g.add(new THREE.Mesh(solid, mats.solid), new THREE.Mesh(glow, mats.glow), spin);
  g.rotation.order = 'YXZ';
  g.userData.prop = spin;
  return g;
}

function build(paint) {
  const S = new SolidBuilder(), G = new GlowBuilder(WHITE_UV), P = new SolidBuilder();
  const body = scale(lin(paint), 0.8), cream = scale(lin(0xf3ead6), 0.7), dark = lin(0x2a2c32), glass = [0.02, 0.035, 0.05], metal = scale(lin(0xb8bcc4), 0.6);
  // The hull: cowling, cabin, a tail that narrows.
  S.box(-0.5, -0.42, -3.3, 0.5, 0.42, -2.5, dark, { bottom: true });
  S.box(-0.62, -0.55, -2.5, 0.62, 0.15, 2.0, body, { bottom: true });
  S.box(-0.62, 0.15, -2.5, 0.62, 0.62, -1.7, body);
  S.box(-0.6, 0.15, -1.7, 0.6, 0.66, 0.5, glass);
  S.box(-0.62, 0.15, 0.5, 0.62, 0.62, 2.0, body);
  S.box(-0.4, -0.3, 2.0, 0.4, 0.5, 3.3, body, { bottom: true });
  S.box(-0.24, -0.08, 3.3, 0.24, 0.42, 4.5, body, { bottom: true });
  S.box(-0.64, -0.2, -2.3, 0.64, -0.06, 1.9, cream); // a stripe along the side
  // One wing over the cabin, a fin and a tailplane.
  S.box(-5.4, 0.66, -1.75, 5.4, 0.86, 0.05, cream, { bottom: true });
  for (const sx of [-1, 1]) S.box(sx * 5.4 - 0.5, 0.65, -1.76, sx * 5.4 + 0.5, 0.87, 0.06, body, { bottom: true });
  S.box(-0.07, 0.4, 3.2, 0.07, 1.75, 4.5, body);
  S.box(-1.8, 0.36, 3.5, 1.8, 0.46, 4.45, cream, { bottom: true });
  // Two floats, and the struts that hold them.
  for (const sx of [-1, 1]) {
    const x = sx * 1.35;
    S.box(x - 0.36, -1.5, -2.6, x + 0.36, -0.98, 2.3, cream, { bottom: true });
    S.box(x - 0.26, -1.42, -3.3, x + 0.26, -1.04, -2.6, cream, { bottom: true });
    S.box(x - 0.2, -1.42, 2.3, x + 0.2, -1.1, 2.9, cream, { bottom: true });
    for (const z of [-1.5, 0.9]) {
      S.box(x - 0.05, -0.98, z - 0.05, x + 0.05, -0.5, z + 0.05, metal);
      S.box(Math.min(x, sx * 0.6), -0.56, z - 0.05, Math.max(x, sx * 0.6), -0.46, z + 0.05, metal, { bottom: true });
    }
    S.box(sx * 2.6 - 0.04, -0.4, -0.95, sx * 2.6 + 0.04, 0.66, -0.87, metal); // wing strut
    S.box(sx * 0.62, -0.46, -0.95, sx * 2.6, -0.38, -0.87, metal, { bottom: true });
  }
  // Lights: red to port, green to starboard, white on the tail, a lamp under the nose.
  G.box(-5.95, 0.68, -1.1, -5.88, 0.84, -0.7, [4, 0.2, 0.15]);
  G.box(5.88, 0.68, -1.1, 5.95, 0.84, -0.7, [0.2, 4, 0.6]);
  G.box(-0.06, 1.75, 4.2, 0.06, 1.87, 4.4, [3, 3, 3]);
  G.box(-0.16, -0.5, -3.34, 0.16, -0.26, -3.3, [3.2, 2.6, 1.6]);
  G.box(-0.61, 0.2, -1.6, 0.61, 0.3, 0.4, [0.5, 0.36, 0.2]); // the cabin lit from inside
  // The propeller, by itself so that it can turn.
  P.box(-1.15, -0.09, -0.03, 1.15, 0.09, 0.03, dark, { bottom: true });
  P.box(-0.16, -0.16, -0.2, 0.16, 0.16, 0.05, metal, { bottom: true });
  return [S.build(), G.build(), P.build()];
}

export class Plane {
  constructor(scene, mats, at) {
    this.pos = new THREE.Vector3(at.x, SEA + FLOAT, at.z);
    this.vel = new THREE.Vector3();
    this.yaw = at.yaw;
    this.yawVel = 0;
    this.roll = 0;
    this.pitch = 0;
    this.r = 1.5;
    this.occupied = false;
    this.afloat = true;
    this.grounded = true; // on the water
    this.thr = 0; // the throttle, 0 to 1
    this.autopilot = false; // cruise: round the bay by itself
    this.guide = null; // { steer, thr, lift } from a route, used in place of the keys; or null
    this.pace = 1;
    this.atSea = false;
    this.camYaw = at.yaw;
    this.orbYaw = 0;
    this.orbPitch = 0;
    this.orbIdle = 9;
    this.camFrac = 1;
    this.hold = 60; // the height cruise keeps
    this.spot = null; // where you would step out to, worked out when asked
    this.spotAt = new THREE.Vector3(1e9, 0, 0);

    this.group = planeBody(mats);
    this.head = new THREE.SpotLight(0xffe6c0, 0, 130, 0.5, 0.7, 1.5);
    this.head.position.set(0, -0.4, -3.4);
    this.head.target.position.set(0, -9, -40);
    this.group.add(this.head, this.head.target);
    scene.add(this.group);
    this.pose(0);
  }

  get speed() { return this.vel.length(); }

  update(dt, input, city, time) {
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw), fx = -sin, fz = -cos, p = this.pos;
    let v = this.vel.x * fx + this.vel.z * fz, steer = 0, lift = 0;
    if (this.occupied) {
      steer = input.axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']);
      lift = input.axis(['ShiftLeft', 'ShiftRight'], ['Space']);
      const power = input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
      if (this.guide) {
        ({ steer, lift } = this.guide);
        this.thr += (clamp(this.guide.thr, 0, 1) - this.thr) * Math.min(1, dt * 2);
        this.autopilot = false;
      } else if (this.autopilot && (steer || power)) {
        this.autopilot = false;
      } else if (this.autopilot) {
        // Cruise: a wide circle round the bay, at an easy speed, at the height it was switched on at.
        const dx = p.x - MID.x, dz = p.z - MID.z, d = Math.hypot(dx, dz) || 1;
        const want = Math.atan2(-dx / d, -dz / d) - Math.PI / 2 - clamp((d - 330) / 220, -0.9, 0.9);
        steer = clamp(angDiff(want, this.yaw) * 1.6, -1, 1);
        this.thr += (0.55 - this.thr) * Math.min(1, dt);
        lift = this.afloat ? 1 : clamp((this.hold - p.y) / 8, -0.5, 0.6);
      } else this.thr = clamp(this.thr + power * 0.6 * dt, 0, 1);
    } else {
      this.thr = 0;
      this.autopilot = false;
    }
    const top = TOP * this.pace, want = Math.max(this.thr * top, this.afloat ? 0 : GLIDE);
    v += clamp(want - v, -(this.afloat ? 7 : 5) * dt, 10 * (0.5 + 0.5 * this.pace) * dt);

    if (this.afloat) {
      // On the water: steered like a boat, slowly when slow.
      this.yawVel += (steer * Math.min(1.0, 0.3 + Math.abs(v) * 0.07) - this.yawVel) * Math.min(1, dt * 3);
      this.vel.y = 0;
      p.y = SEA + FLOAT;
      if (this.occupied && v > LIFT_OFF && (lift > 0 || v > LIFT_OFF * 1.4)) { this.afloat = false; this.vel.y = 3; }
    } else {
      this.yawVel += (steer * 0.95 - this.yawVel) * Math.min(1, dt * 3.2);
      let vy = lift * 11 * (0.6 + 0.4 * this.pace);
      if (v < STALL) vy = Math.min(vy, -8 * (1 - v / STALL)); // too slow to hold itself up
      this.vel.y += (vy - this.vel.y) * Math.min(1, dt * 2.6);
      if (p.y > CEILING) this.vel.y = Math.min(this.vel.y, CEILING + 8 - p.y);
      // Land, roofs and trees: whatever is below, or shortly will be, is kept clear of.
      let need = -1e9;
      for (const ahead of [0, 6 + v * 0.9, 12 + v * 2]) {
        const x = p.x + fx * ahead, z = p.z + fz * ahead;
        if (!city.water(x, z)) need = Math.max(need, city.surfaceAt(x, z, 1e9) + CLEAR + this.r);
      }
      if (p.y < need) this.vel.y = Math.max(this.vel.y, Math.min(34, (need - p.y) * 3.2));
      if (!this.autopilot) this.hold = Math.max(45, p.y);
    }
    this.yaw += this.yawVel * dt;
    this.vel.x = -Math.sin(this.yaw) * v;
    this.vel.z = -Math.cos(this.yaw) * v;

    // Far out an offshore wind leans on the plane, harder the further it strays.
    const ox = p.x - MID.x, oz = p.z - MID.z, out = Math.hypot(ox, oz);
    this.atSea = out > LIMIT;
    if (this.atSea) {
      const push = Math.min(60, (out - LIMIT) * 0.35) * dt;
      this.vel.x -= (ox / out) * push;
      this.vel.z -= (oz / out) * push;
    }

    const px = p.x, pz = p.z;
    p.addScaledVector(this.vel, dt);
    if (this.afloat) {
      // It floats where there is water enough, and stops against anything else.
      city.pushOut(p, this.r + 0.6, this.vel);
      p.y = SEA + FLOAT;
      if (!city.water(p.x, p.z)) { p.x = px; p.z = pz; this.vel.x = 0; this.vel.z = 0; }
    } else {
      city.pushOut(p, this.r, this.vel);
      if (p.y <= SEA + FLOAT && city.water(p.x, p.z)) {
        p.y = SEA + FLOAT;
        this.afloat = true;
        this.vel.y = 0;
      }
    }
    this.grounded = this.afloat;

    const bank = this.afloat ? 0.12 : 0.55;
    this.roll += (this.yawVel * bank - this.roll) * Math.min(1, dt * 4);
    this.pitch += ((this.afloat ? Math.min(0.1, Math.max(0, v - 4) * 0.008) : this.vel.y * 0.022) - this.pitch) * Math.min(1, dt * 3);
    this.pose(time);
    if (this.occupied || this.thr > 0) this.group.userData.prop.rotation.z += dt * (9 + this.thr * 38);
    this.head.intensity += ((this.occupied ? 200 + 2000 * U.uNight.value : 0) - this.head.intensity) * Math.min(1, dt * 4); // the lamp is for the dark
  }

  // Put the body where the plane is; afloat it rides the swell.
  pose(time) {
    const f = this.afloat ? 1 : 0, sp = Math.min(1, this.speed / 6);
    const bob = f * Math.sin(time * 1.3 + this.pos.x * 0.1) * 0.07 * (1 - sp);
    this.group.position.set(this.pos.x, this.pos.y + bob, this.pos.z);
    this.group.rotation.set(this.pitch + f * Math.sin(time * 0.9) * 0.012, this.yaw, this.roll + f * Math.sin(time * 1.1 + 1) * 0.025 * (1 - sp));
  }

  // Move into one of the spare planes (see moored.js). The body being left stays
  // where it floats, and `spare` is rewritten to describe it, so it can be taken again.
  takeOver(spare) {
    const left = this.group, pos = this.pos.clone(), yaw = this.yaw;
    this.group = spare.group;
    this.group.visible = true;
    this.group.add(this.head, this.head.target); // the lamp follows the pilot
    this.pos.copy(spare.pos);
    this.yaw = this.camYaw = spare.yaw;
    this.vel.set(0, 0, 0);
    this.yawVel = 0; this.roll = 0; this.pitch = 0; this.thr = 0; this.afloat = true;
    spare.group = left; spare.pos.copy(pos); spare.yaw = yaw;
  }

  // On the water, nearly stopped, with somewhere to stand in reach.
  canExit(city) { return this.afloat && this.speed < 3 && !!this.exitSpot(city); }

  // The nearest place a person could step out to, or null.
  exitSpot(city) {
    if (this.spotAt.distanceToSquared(this.pos) < 0.25) return this.spot;
    this.spotAt.copy(this.pos);
    this.spot = null;
    for (let r = 2.5; r <= REACH - 1 && !this.spot; r += 1.5) {
      for (let k = 0; k < 20 && !this.spot; k++) {
        const a = this.yaw + (k / 20) * Math.PI * 2, x = this.pos.x + Math.sin(a) * r, z = this.pos.z + Math.cos(a) * r;
        const y = city.surfaceAt(x, z, SEA + 3.6);
        if (y > SEA + 0.4 && !city.inside(x, y + 1, z) && city.walkable(x, z, x, z, y)) this.spot = new THREE.Vector3(x, y, z);
      }
    }
    return this.spot;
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
    this.camYaw += angDiff(this.yaw, this.camYaw) * (1 - Math.exp(-dt * 2.6));
    const yaw = this.camYaw + this.orbYaw, pitch = 0.17 + this.orbPitch;
    const dist = 16 + sp * 0.09, cp = Math.cos(pitch);
    _t.set(this.pos.x, this.pos.y + 1.4, this.pos.z);
    _d.set(Math.sin(yaw) * cp * dist, Math.sin(pitch) * dist + 1, Math.cos(yaw) * cp * dist);
    // Pull the camera in if the ground, the sea or a wall is in the way.
    let free = 1;
    for (let i = 1; i <= 12; i++) {
      _p.copy(_t).addScaledVector(_d, i / 12);
      if (_p.y < SEA + 0.5 || city.inside(_p.x, _p.y, _p.z)) { free = (i - 1) / 12; break; }
    }
    free = Math.max(free, 0.12);
    this.camFrac = free < this.camFrac ? free : this.camFrac + (free - this.camFrac) * Math.min(1, dt * 2.5);
    camera.position.copy(_t).addScaledVector(_d, this.camFrac);
    camera.lookAt(_t.x, _t.y + 0.6, _t.z);
    return 60 + sp * 0.26;
  }
}

// Spare seaplanes at moorings round the bay, always in the same places. Any of
// them can be taken; the one you leave takes its place in the list.
export class Moored {
  constructor(scene, mats, places) {
    const PAINT = [0xe0a030, 0x2f6a9a, 0x3f8a6a, 0xf3ead6, 0x7a4a9a];
    this.cars = places.map((at, i) => {
      const group = planeBody(mats, PAINT[i % PAINT.length]);
      scene.add(group);
      return { group, pos: new THREE.Vector3(at.x, SEA + FLOAT, at.z), yaw: at.yaw };
    });
    this.time = 0;
    for (const c of this.cars) this.place(c);
  }

  place(c) {
    c.group.position.copy(c.pos);
    c.group.rotation.set(0, c.yaw, 0);
  }

  // They ride the swell, the near ones at least.
  update(focus, dt = 0) {
    this.time += dt;
    for (const c of this.cars) {
      const dx = c.pos.x - focus.x, dz = c.pos.z - focus.z;
      c.group.visible = Math.abs(dx) < 700 && Math.abs(dz) < 700;
      if (dx * dx + dz * dz > 160 * 160) continue;
      c.group.position.y = c.pos.y + Math.sin(this.time * 1.3 + c.pos.x * 0.1) * 0.07;
      c.group.rotation.z = Math.sin(this.time * 1.1 + c.pos.x) * 0.025;
    }
  }

  nearest(p, reach) {
    let best = null, bd = reach;
    for (const c of this.cars) {
      const d = Math.hypot(p.x - c.pos.x, p.z - c.pos.z);
      if (d < bd && Math.abs(p.y - c.pos.y) < 6) { bd = d; best = c; }
    }
    return best;
  }

  pushWalker() {} // they are out on the water

  // Keep the plane you are in from passing through them.
  pushCar(pos, vel) {
    for (const c of this.cars) {
      const dx = pos.x - c.pos.x, dz = pos.z - c.pos.z, d = Math.hypot(dx, dz);
      if (d > 6.5 || d < 0.001 || Math.abs(pos.y - c.pos.y) > 3) continue;
      const nx = dx / d, nz = dz / d, vn = vel.x * nx + vel.z * nz;
      pos.x = c.pos.x + nx * 6.5; pos.z = c.pos.z + nz * 6.5;
      if (vn < 0) { vel.x -= vn * nx; vel.z -= vn * nz; }
    }
  }
}
