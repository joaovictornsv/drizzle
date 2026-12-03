// The seaside village: pastel houses on a hillside above a small harbour, a
// lighthouse on the headland, a long pier. One of the maps; see island.js for
// what main.js expects of the object makeWorld returns.
import * as THREE from 'three';
import { U, makeSolidMaterial, makeGlowMaterial, makeDecalMaterial } from '../materials.js';
import { look } from '../sky.js';
import { CELL } from '../config.js';
import { makeVillageAtlas } from './signs.js';
import { Solid } from './kit.js';
import { Village, DEEP, PAVE, laneChart } from './build.js';
import { plan } from './town.js';
import { Plane, Moored, REACH, FLOAT } from './plane.js';
import { Chart, Mini } from './chart.js';
import { Tour, MAX_STOPS, laneNear } from './tour.js';
import { Life } from './life.js';
import { SCORE, HARBOUR } from './sound.js';
import { DISTRICTS, LANDMARKS, QUAY, SEA, LIMIT, MID, districtAt, shore, groundY } from './land.js';

// --- the sky -------------------------------------------------------------------
// The sun stands over the sea to the south, low enough at the ends of the day to
// lie on the water. Lamps are dull by day and come on as the light goes.
const NIGHT = { zen: 0x060a18, hor: 0x18243e, sun: 0x9ab2e8, sunI: 0.34, hs: 0x2a3a60, hg: 0x10141c, hi: 1.05, night: 1, fog: 0.0017, disc: 0.5, glint: 0.3 };
const DAY = { zen: 0x2a6cc4, hor: 0xb6d8ee, sun: 0xfff0d6, sunI: 2.9, hs: 0xc2daf4, hg: 0x8a7a5e, hi: 1.9, night: 0, fog: 0.0013, disc: 0.8, glint: 0.55 };
const GOLDEN = { zen: 0x3a66a6, hor: 0xf0bd92, sun: 0xffb46c, sunI: 2.7, hs: 0xa9b6dc, hg: 0x8c6a4c, hi: 1.55, night: 0.2, fog: 0.0015, lit: 0.2, disc: 1, glint: 1.25 };
const KEYS = [
  { h: 0, ...NIGHT, lit: 0.22 },
  { h: 4.8, ...NIGHT, lit: 0.08 },
  { h: 6.0, zen: 0x24406c, hor: 0xe89c88, sun: 0xffa888, sunI: 0.8, hs: 0x7a88b4, hg: 0x4c4044, hi: 1.3, night: 0.6, fog: 0.0028, lit: 0.14, disc: 0, glint: 0 },
  { h: 6.7, zen: 0x33609e, hor: 0xf2c0a0, sun: 0xffc49a, sunI: 2.0, hs: 0xa4b4d8, hg: 0x74624e, hi: 1.6, night: 0.15, fog: 0.0026, lit: 0.08, disc: 1, glint: 1.1 },
  { h: 9, ...DAY, lit: 0.02 },
  { h: 15.5, ...DAY, lit: 0.02 },
  { h: 17.4, ...GOLDEN },
  { h: 18.0, zen: 0x2c3c74, hor: 0xee8c5c, sun: 0xff8450, sunI: 1.3, hs: 0x8a86b4, hg: 0x5c4444, hi: 1.4, night: 0.45, fog: 0.0016, lit: 0.36, disc: 0, glint: 0 },
  { h: 19.0, zen: 0x121a3c, hor: 0x7c4a64, sun: 0xa890c8, sunI: 0.45, hs: 0x464c84, hg: 0x241c2c, hi: 1.15, night: 0.85, fog: 0.0017, lit: 0.5, disc: 0, glint: 0 },
  { h: 20.4, ...NIGHT, lit: 0.5 },
  { h: 24, ...NIGHT, lit: 0.22 },
].map(look);
const THEMES = {
  cycle: { name: 'Day & night' },
  golden: { name: 'Golden hour', hour: 17.4, look: look(GOLDEN) },
  mist: { name: 'Sea fog', hour: 8.5, look: look({ zen: 0x8c9aa6, hor: 0xc4ccce, sun: 0xf2ece0, sunI: 1.1, hs: 0xc4ccd2, hg: 0x74746c, hi: 2.2, night: 0.12, fog: 0.0062, lit: 0.12, disc: 0.12, glint: 0.1 }) },
  dark: { name: 'Night', hour: 23, look: look({ ...NIGHT, lit: 0.34 }) },
  sunny: { name: 'Sunny', hour: 11.5, look: look({ ...DAY, lit: 0.02 }) },
  sunset: { name: 'Sunset', hour: 17.85, look: look({ zen: 0x2e3e78, hor: 0xf09458, sun: 0xff8a4c, sunI: 1.9, hs: 0x9088b4, hg: 0x644a44, hi: 1.45, night: 0.36, fog: 0.0016, lit: 0.34, disc: 1, glint: 1.4 }) },
};
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export function makeWorld({ scene, $, pick }) {
  U.uSpill.value = 0; // no neon here to light the walls
  const solid = makeSolidMaterial();
  // Shallow water is laid on the sea: drawn a hair nearer, so the two do not flicker.
  const over = makeSolidMaterial();
  over.polygonOffset = true; over.polygonOffsetFactor = -1; over.polygonOffsetUnits = -2;
  const mats = { solid, over, glow: makeGlowMaterial(makeVillageAtlas()), decal: makeDecalMaterial() };
  const chart = laneChart();
  U.uLanes.value = chart.texture;
  U.uLaneBox.value.fromArray(chart.box);
  PAVE.forEach((c, i) => U.uPave.value[i].fromArray(c));
  const city = new Village(scene, mats);

  // The sea: one sheet of water out to the horizon, kept under whoever is looking.
  const S = new Solid();
  S.face(-3200, 0, 3200, 3200, 0, 3200, 3200, 0, -3200, -3200, 0, -3200, 0, 1, 0, DEEP, 1, 1, 1, 1, 0, 10, 0);
  const sea = new THREE.Mesh(S.build(), solid);
  sea.frustumCulled = false;
  sea.renderOrder = 1; // after the land, which hides most of it: the water shader then only runs where water shows
  scene.add(sea);

  // Your seaplane is tied up at the head of the pier; the others are spares.
  const town = plan();
  const car = new Plane(scene, mats, town.planes[0]);
  const parked = new Moored(scene, mats, town.planes.slice(1));
  const life = new Life(scene, mats, town);
  const map = new Chart($('map'), $('mapc'), $('legend'), $('map-tip'), pick);
  const mini = new Mini($('mini'), map);
  // Where someone on foot would arrive for a point chosen on the chart: on the lane
  // beside it if there is one, else on the spot if it is dry ground. Null out on the water.
  const footing = (p) => {
    const l = laneNear(p.x, p.z);
    if (l.d < 45) return l;
    const y = groundY(p.x, p.z);
    return y > SEA + 0.4 && !city.inside(p.x, y + 1, p.z) && city.surfaceAt(p.x, p.z, y + 1) < y + 0.6 ? { x: p.x, y, z: p.z } : null;
  };

  return {
    id: 'village', name: 'The Village',
    mats, city, car, parked, map, mini, reach: REACH,
    sky: { themes: THEMES, keys: KEYS, theme: 'golden', sunZ: 75, minEl: 0.12, gain: (night) => 0.1 + 0.9 * smooth(0.12, 0.6, night), swell: 0.25, refl: 0.3, cloud: 0.85 },
    lantern: { color: 0xffd9a8, day: 0, night: 5 },
    sound: { ...SCORE, bed: HARBOUR },
    words: {
      begin: 'Your seaplane is at the end of the pier', ride: 'Seaplane', enter: 'W for power, then Space to lift off',
      stuck: 'Come down on the water, near the pier, the quay or a beach',
      far: 'Only open sea out here. The village is behind you', get: 'get in', leave: 'step out',
      nowhere: 'Open water: only the seaplane goes there',
      // By the id of the element on the page that says it.
      page: {
        sub: 'a quiet fishing village by the sea', 'k-enter': 'Get in a seaplane (yours or a moored one)', 'k-thrust': 'More power, less / turn',
        'k-lift': 'Lift off, climb / come down', 'k-cruise': 'Cruise round the bay', 'k-out': 'Step out (afloat, by the pier, the quay or a beach)',
        'lbl-car': 'Seaplane speed', 'key-yours': 'your seaplane', 'key-spares': 'moored seaplanes',
      },
    },
    maxStops: MAX_STOPS,
    stopName: (s) => s.name,

    begin(player) {
      // On the quay, the pier a few steps ahead on the left and the harbour front beyond it.
      const p = shore(134, 9);
      player.pos.set(p.x, QUAY, p.z);
      player.yaw = 1.42;
    },

    placeAt(x, z) {
      for (const l of LANDMARKS) if (Math.hypot(x - l.x, z - l.z) < l.r) return { name: l.name, note: DISTRICTS[districtAt(x, z)].name };
      const d = DISTRICTS[districtAt(x, z)];
      return { name: d.name, note: d.note };
    },

    tour(player, input, hooks) { return new Tour(player, car, city, input, hooks); },
    keep: (s) => [Math.round(s.x), Math.round(s.z)],
    reachable: (p, mode) => Math.hypot(p.x - MID.x, p.z - MID.z) < LIMIT && (mode !== 'walk' || !!footing(p)),

    // Arrive at a point chosen on the chart: on foot, or in the seaplane. Afloat it
    // stays afloat if there is water there; otherwise it arrives in the air, flying.
    arrive(p, mode, player) {
      if (mode === 'walk') {
        const at = footing(p), lm = LANDMARKS.find((l) => Math.hypot(p.x - l.x, p.z - l.z) < l.r);
        player.pos.set(at.x, at.y, at.z);
        player.vel.set(0, 0, 0);
        player.onGround = true;
        // Face a landmark; otherwise look out over the water.
        player.yaw = lm && Math.hypot(lm.x - at.x, lm.z - at.z) > 4 ? Math.atan2(at.x - lm.x, at.z - lm.z) : Math.PI;
        player.pitch = lm ? 0.12 : 0;
        return;
      }
      if (car.afloat && city.water(p.x, p.z)) {
        car.pos.set(p.x, SEA + FLOAT, p.z);
        car.vel.set(0, 0, 0);
        car.thr = 0;
      } else {
        const v = Math.max(car.speed, 26);
        car.pos.set(p.x, Math.max(car.afloat ? 0 : car.pos.y, city.surfaceAt(p.x, p.z, 1e9) + 40, 50), p.z);
        car.vel.set(-Math.sin(car.yaw) * v, 0, -Math.cos(car.yaw) * v);
        car.thr = Math.max(car.thr, 0.6);
        car.afloat = false;
      }
      car.yawVel = 0; car.camYaw = car.yaw; car.orbYaw = 0; car.autopilot = false;
    },

    update(dt, s) {
      sea.position.set(Math.round(s.focus.x / CELL) * CELL, 0, Math.round(s.focus.z / CELL) * CELL);
      life.update(dt, s);
    },
    pushCar(pos, vel) { parked.pushCar(pos, vel); life.pushCar(pos, vel); },
    pushWalker() {},
    parts: { life },
  };
}
