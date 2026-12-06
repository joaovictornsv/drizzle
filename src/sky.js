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
].map(look);

// A look ready for blending: colours as THREE.Color.
function look(k) {
  return {
    ...k,
    zen: new THREE.Color(k.zen), hor: new THREE.Color(k.hor), sun: new THREE.Color(k.sun),
    hs: new THREE.Color(k.hs), hg: new THREE.Color(k.hg),
  };
}

// Themes. "cycle" runs the clock through KEYS above; every other theme holds one
// look, and one hour for the clock and the height of the sun, for as long as it
// is selected.
//   zen / hor: sky at the top and at the horizon (the fog takes the horizon colour)
//   sun, sunI: direct light; hs / hg / hi: light from the sky and off the ground
//   night: 0..1, how much the neon and street lights take over
//   fog: density; lit: share of windows with a light on
export const THEMES = {
  cycle: { name: 'Day & night' },
  cyberpunk: { name: 'Cyberpunk', hour: 21, look: look({ ...NIGHT, lit: 0.58 }) },
  mist: { name: 'Mist', hour: 13, look: look({ ...DAY, lit: 0.12 }) },
  dark: {
    name: 'Dark', hour: 2,
    look: look({ zen: 0x020308, hor: 0x0b1020, sun: 0x5a78c8, sunI: 0.22, hs: 0x262e4c, hg: 0x0c0a14, hi: 1.25, night: 1, fog: 0.0034, lit: 0.34 }),
  },
  sunny: {
    name: 'Sunny', hour: 11,
    look: look({ zen: 0x2460b8, hor: 0xa6ceec, sun: 0xffe4b4, sunI: 3.5, hs: 0xc2daf4, hg: 0x7a6e58, hi: 2.3, night: 0, fog: 0.003, lit: 0.05 }),
  },
  sunset: {
    name: 'Sunset', hour: 18.1,
    look: look({ zen: 0x2b2f5e, hor: 0xee8a4c, sun: 0xff8648, sunI: 2.1, hs: 0x9a86a8, hg: 0x5c3c3a, hi: 1.9, night: 0.32, fog: 0.0038, lit: 0.32 }),
  },
};

const COLOURS = ['zen', 'hor', 'sun', 'hs', 'hg'], NUMBERS = ['sunI', 'hi', 'night', 'fog', 'lit'];
const blank = () => ({ ...look({ zen: 0, hor: 0, sun: 0, hs: 0, hg: 0 }), sunI: 0, hi: 0, night: 0, fog: 0, lit: 0, sunPos: new THREE.Vector3() });
// out = a + (b - a) * t for every part of a look.
function mixLook(out, a, b, t) {
  for (const k of COLOURS) out[k].lerpColors(a[k], b[k], t);
  for (const k of NUMBERS) out[k] = a[k] + (b[k] - a[k]) * t;
  if (a.sunPos && b.sunPos) out.sunPos.lerpVectors(a.sunPos, b.sunPos, t);
  return out;
}

// The island's sky:
//   themes, keys: as THEMES and KEYS above; theme: the one to fall back on
//   sunZ: how far south the sun stands; minEl: how low it may sink (0..1)
//   gain(night): brightness of lamps and signs
const ISLAND = { themes: THEMES, keys: KEYS, theme: 'cycle', sunZ: 40, minEl: 0.25, gain: (night) => 0.75 + 0.25 * night };

export class Sky {
  constructor(scene, theme) {
    Object.assign(this, ISLAND);
    this.fallback = this.theme;
    this.theme = this.themes[theme] ? theme : this.fallback;
    this.hour = this.themes[this.theme].hour ?? 19.3;
    this.night = 1;
    // now = what is on screen; it moves from `from` to `goal` over a few
    // seconds after the theme changes, and simply is `goal` otherwise.
    this.now = blank(); this.from = blank(); this.goal = blank();
    this.blend = 1;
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
            vec3 d = normalize(vDir);
            float t = smoothstep(0.0, 0.6, d.y);
            gl_FragColor = vec4(mix(uHor, uZen, t), 1.0);
          }`,
      }),
    );
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    scene.add(this.dome);
    this.apply();
  }

  get fixed() { return this.theme !== 'cycle'; }

  // Switch theme; the look eases across rather than snapping. A fixed theme
  // sets the clock to its own hour, and "cycle" carries on from there.
  setTheme(id) {
    if (!this.themes[id] || id === this.theme) return this.theme;
    mixLook(this.from, this.now, this.now, 0);
    this.blend = 0;
    this.theme = id;
    if (this.themes[id].hour !== undefined) this.hour = this.themes[id].hour;
    return id;
  }

  // In the day & night theme game hours advance slowly, and slower still at
  // night so it lingers. In the others time stands still.
  update(dt, camera, fast) {
    if (!this.fixed) {
      const rate = fast ? 2.0 : 0.028 * (1 - 0.62 * this.night);
      this.hour = (this.hour + dt * rate) % 24;
    }
    this.blend = Math.min(1, this.blend + dt / 2.5);
    this.apply();
    this.dome.position.copy(camera.position);
  }

  // The look the clock asks for at this.hour, written into out.
  cycleLook(out) {
    const h = this.hour, KEYS = this.keys;
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const t = (h - a.h) / (b.h - a.h);
    return mixLook(out, a, b, t * t * (3 - 2 * t));
  }

  apply() {
    const g = this.goal, fixed = this.themes[this.theme].look;
    if (fixed) mixLook(g, fixed, fixed, 0); else this.cycleLook(g);
    // Sun by day, a dim moon from the opposite side by night.
    const ang = ((this.hour - 6) / 12) * Math.PI;
    const day = Math.sin(ang) > 0;
    const el = Math.max(this.minEl, Math.abs(Math.sin(ang)));
    const az = day ? Math.cos(ang) : -Math.cos(ang);
    g.sunPos.set(az * 100, el * 100, this.sunZ);

    const k = this.blend, n = mixLook(this.now, this.from, g, k * k * (3 - 2 * k));
    this.night = n.night;
    const hor = n.hor;
    this.domeU.uZen.value.copy(n.zen);
    this.domeU.uHor.value.copy(hor);
    this.fog.color.copy(hor);
    this.fog.density = n.fog;
    this.hemi.color.copy(n.hs);
    this.hemi.groundColor.copy(n.hg);
    this.hemi.intensity = n.hi;
    this.sun.color.copy(n.sun);
    this.sun.intensity = n.sunI;
    this.sun.position.copy(n.sunPos);
    U.uNight.value = n.night;
    U.uLit.value = n.lit;
    U.uSkyRefl.value.copy(hor).multiplyScalar(1.0 + n.night * 1.2);
    U.uGlowGain.value = this.gain(n.night);
  }

  clock() {
    const hh = Math.floor(this.hour), mm = Math.floor((this.hour - hh) * 60);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
}
