import * as THREE from 'three';

const RADIUS = 0.4, HEIGHT = 1.75, EYE = 1.62;

// First-person walker. pos is the point between the feet.
export class Player {
  constructor() {
    this.pos = new THREE.Vector3(5.4, 0, 40); // by the kerb, out of the way of the traffic
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = true;
    this.stride = 0;
    this.pace = 1; // speed setting: scales walking and running
    this.speed = 0;
    this.auto = null; // a heading to walk along by itself (set by a route), or null
  }

  update(dt, input, city) {
    this.yaw -= input.mx * 0.0022;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - input.my * 0.0022));

    // On a route the legs follow its heading and the eyes stay free to look around.
    const led = this.auto !== null, dir = led ? this.auto : this.yaw;
    const f = led ? 1 : input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
    const s = led ? 0 : input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    const top = (input.down('ShiftLeft', 'ShiftRight') ? 7.5 : 3.3) * this.pace;
    const sin = Math.sin(dir), cos = Math.cos(dir);
    let dx = -sin * f + cos * s, dz = -cos * f - sin * s;
    const len = Math.hypot(dx, dz);
    if (len > 0) { dx /= len; dz /= len; }
    const k = Math.min(1, dt * (this.onGround ? 10 : 3));
    this.vel.x += (dx * top - this.vel.x) * k;
    this.vel.z += (dz * top - this.vel.z) * k;
    const px = this.pos.x, pz = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    city.collideWalker(this.pos, RADIUS, HEIGHT);
    // No swimming, and no walking up a cliff: slide along the edge instead of stepping off it.
    const ok = (x, z) => city.walkable(x, z, px, pz, this.pos.y);
    if (!ok(this.pos.x, this.pos.z)) {
      if (ok(this.pos.x, pz)) { this.pos.z = pz; this.vel.z = 0; }
      else if (ok(px, this.pos.z)) { this.pos.x = px; this.vel.x = 0; }
      else { this.pos.x = px; this.pos.z = pz; this.vel.x = 0; this.vel.z = 0; }
    }

    const ground = city.surfaceAt(this.pos.x, this.pos.z, this.pos.y);
    const gap = this.pos.y - ground;
    if (gap > 0.02 && !(this.onGround && gap < 0.6)) {
      this.vel.y -= 24 * dt;
      this.pos.y += this.vel.y * dt;
      this.onGround = false;
      if (this.pos.y <= ground) { this.pos.y = ground; this.vel.y = 0; this.onGround = true; }
    } else {
      // Kerbs and small ledges: glide up or down instead of snapping.
      this.pos.y += (ground - this.pos.y) * Math.min(1, dt * 16);
      this.vel.y = 0;
      this.onGround = true;
      if (input.hit('Space')) { this.vel.y = 6.8; this.pos.y += 0.03; this.onGround = false; }
    }

    this.speed = Math.hypot(this.vel.x, this.vel.z);
    // Stride only drives the head bob now.
    if (this.onGround && this.speed > 0.5) this.stride += (this.speed * dt) / (this.speed > 5 ? 1.5 : 0.85);
  }

  applyCamera(camera) {
    const bob = this.onGround ? Math.abs(Math.sin(this.stride * Math.PI)) * 0.045 * Math.min(1, this.speed / 3) : 0;
    camera.position.set(this.pos.x, this.pos.y + EYE + bob, this.pos.z);
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
