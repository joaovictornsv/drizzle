import * as THREE from 'three';
import { U } from './materials.js';

// Look of the world at each hour; values between keys are interpolated.
const NIGHT = { zen: 0x0c0714, hor: 0x461838, sun: 0x6f8cff, sunI: 0.35, hs: 0x44448a, hg: 0x3a1430, hi: 1.9, night: 1, fog: 0.0036 };
const DAY = { zen: 0x56667a, hor: 0x93a3ad, sun: 0xdfe8f0, sunI: 2.0, hs: 0xa9b8c8, hg: 0x5a5f66, hi: 2.8, night: 0, fog: 0.0048 };
const KEYS = [
  { h: 0, ...NIGHT, lit: 0.4 },
  { h: 4.6, ...NIGHT, lit: 0.24 },
  { h: 6.2, zen: 0x1a2140, hor: 0xa45a7c, sun: 0xff9a70, sunI: 0.8, hs: 0x6a6a9a, hg: 0x40304a, hi: 1.6, night: 0.7, fog: 0.0042, lit: 0.22 },
  { h: 7.5, zen: 0x3d4c66, hor: 0xc9967e, sun: 0xffc9a0, sunI: 1.6, hs: 0x8f9bb5, hg: 0x55505a, hi: 2.2, night: 0.25, fog: 0.0046, lit: 0.15 },
  { h: 10, ...DAY, lit: 0.1 },
  { h: 16, ...DAY, lit: 0.14 },
  { h: 17.8, zen: 0x3a3f66, hor: 0xd9826a, sun: 0xff9a60, sunI: 1.5, hs: 0x8a82a8, hg: 0x554050, hi: 2.0, night: 0.35, fog: 0.0044, lit: 0.3 },
  { h: 19.2, zen: 0x14102c, hor: 0x923466, sun: 0xff6a8a, sunI: 0.5, hs: 0x4a4488, hg: 0x3c1834, hi: 1.5, night: 0.8, fog: 0.004, lit: 0.5 },
  { h: 20.6, ...NIGHT, lit: 0.58 },
  { h: 24, ...NIGHT, lit: 0.4 },
].map((k) => ({
  ...k,
  zen: new THREE.Color(k.zen), hor: new THREE.Color(k.hor), sun: new THREE.Color(k.sun),
  hs: new THREE.Color(k.hs), hg: new THREE.Color(k.hg),
}));

export class Sky {
  constructor(scene) {
    this.hour = 19.3;
    this.night = 1;
    this.fog = new THREE.FogExp2(0x1c1238, 0.004);
    scene.fog = this.fog;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    scene.add(this.hemi, this.sun, this.sun.target);

    this.domeU = { uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() } };
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(900, 24, 12),
      new THREE.ShaderMaterial({
        uniforms: this.domeU,
        side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
        vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform vec3 uZen; uniform vec3 uHor; varying vec3 vDir;
          void main(){
            float t = smoothstep(0.0, 0.6, normalize(vDir).y);
            gl_FragColor = vec4(mix(uHor, uZen, t), 1.0);
          }`,
      }),
    );
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    scene.add(this.dome);
    this.apply();
  }

  // Game hours advance slowly, and slower still at night so it lingers.
  update(dt, camera, fast) {
    const rate = fast ? 2.0 : 0.028 * (1 - 0.62 * this.night);
    this.hour = (this.hour + dt * rate) % 24;
    this.apply();
    this.dome.position.copy(camera.position);
  }

  apply() {
    const h = this.hour;
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    let t = (h - a.h) / (b.h - a.h);
    t = t * t * (3 - 2 * t);
    const L = (k) => a[k] + (b[k] - a[k]) * t;
    this.night = L('night');
    this.domeU.uZen.value.lerpColors(a.zen, b.zen, t);
    this.domeU.uHor.value.lerpColors(a.hor, b.hor, t);
    this.fog.color.copy(this.domeU.uHor.value);
    this.fog.density = L('fog');
    this.hemi.color.lerpColors(a.hs, b.hs, t);
    this.hemi.groundColor.lerpColors(a.hg, b.hg, t);
    this.hemi.intensity = L('hi');
    this.sun.color.lerpColors(a.sun, b.sun, t);
    this.sun.intensity = L('sunI');
    // Sun by day, a dim moon from the opposite side by night.
    const ang = ((h - 6) / 12) * Math.PI;
    const day = Math.sin(ang) > 0;
    const el = Math.max(0.25, Math.abs(Math.sin(ang)));
    const az = day ? Math.cos(ang) : -Math.cos(ang);
    this.sun.position.set(az * 100, el * 100, 40);
    U.uNight.value = this.night;
    U.uLit.value = L('lit');
    U.uSkyRefl.value.copy(this.domeU.uHor.value).multiplyScalar(1.0 + this.night * 1.2);
    U.uGlowGain.value = 0.75 + 0.25 * this.night;
  }

  clock() {
    const hh = Math.floor(this.hour), mm = Math.floor((this.hour - hh) * 60);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
}
