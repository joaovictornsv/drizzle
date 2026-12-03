import * as THREE from 'three';

const COUNT = 9000;
const FALL = 22;

// Rain as line streaks in a box that follows the camera. Each drop keeps a
// fixed place in the world and wraps as the box moves past it.
export class Rain {
  constructor(scene) {
    const base = new Float32Array(COUNT * 6), end = new Float32Array(COUNT * 2);
    for (let i = 0; i < COUNT; i++) {
      const x = Math.random(), y = Math.random(), z = Math.random();
      base.set([x, y, z, x, y, z], i * 6);
      end[i * 2 + 1] = 1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(base, 3));
    geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.u = {
      uCam: { value: new THREE.Vector3() },
      uOff: { value: 0 },
      uDrift: { value: 0 },
      uStreak: { value: new THREE.Vector3() },
      uAlpha: { value: 0.3 },
      uColor: { value: new THREE.Color(0.55, 0.65, 0.85) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute float aEnd;
        uniform vec3 uCam; uniform float uOff; uniform float uDrift; uniform vec3 uStreak;
        varying float vA;
        const vec3 BOX = vec3(70.0, 50.0, 70.0);
        void main(){
          float k = 0.8 + 0.4 * fract(position.x * 17.0);
          vec3 p = position * BOX;
          p.y -= uOff * k;
          p.x += uDrift;
          vec3 wp = uCam + mod(p - uCam + BOX * 0.5, BOX) - BOX * 0.5;
          wp += aEnd * uStreak * k;
          vec4 mv = viewMatrix * vec4(wp, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = length(mv.xyz);
          vA = (1.0 - smoothstep(18.0, 34.0, d)) * smoothstep(0.6, 3.0, d) * (aEnd > 0.5 ? 0.15 : 1.0);
        }`,
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying float vA; void main(){ gl_FragColor = vec4(uColor * vA * uAlpha, 1.0); }',
    });
    this.mesh = new THREE.LineSegments(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
    this.off = 0;
    this.drift = 0;
    this.t = Math.random() * 100;
    this.amount = 0.7;
    this.enabled = true;
    this.fade = 1; // eases 1 <-> 0 when the rain is switched on or off
  }

  update(dt, camera, camVel, night) {
    this.t += dt;
    // Drizzle that swells and eases over a few minutes.
    this.fade += ((this.enabled ? 1 : 0) - this.fade) * Math.min(1, dt * 0.7);
    this.amount = (0.62 + 0.3 * Math.sin(this.t * 0.021) + 0.08 * Math.sin(this.t * 0.13)) * this.fade;
    this.mesh.visible = this.fade > 0.01;
    this.off = (this.off + dt * FALL) % 5000;
    this.drift = (this.drift + dt * 1.5) % 5000;
    this.u.uOff.value = this.off;
    this.u.uDrift.value = this.drift;
    this.u.uCam.value.copy(camera.position);
    // Streak = how far a drop moves relative to the camera during one exposure.
    this.u.uStreak.value.set(1.5 - camVel.x, -FALL - camVel.y, -camVel.z).multiplyScalar(0.035);
    this.u.uAlpha.value = (0.15 + 0.12 * night) * this.amount;
  }
}
