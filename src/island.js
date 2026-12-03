// The island: the neon city the game began with. One of the maps; main.js
// loads this file or another map's, never both, and talks to whichever it is
// through the object makeWorld returns.
import { makeSolidMaterial, makeGlowMaterial, makeDecalMaterial, makeSignAtlas } from './materials.js';
import { City } from './city.js';
import { Car } from './car.js';
import { Traffic } from './traffic.js';
import { Roads } from './roads.js';
import { Peds } from './peds.js';
import { Landmarks } from './landmarks.js';
import { Boats } from './boats.js';
import { MapView, MiniMap } from './mapview.js';
import { Parked } from './parked.js';
import { Tour, MAX_STOPS, stopName } from './tour.js';
import { CELL } from './config.js';
import { cell, landmarkAt, DISTRICTS } from './map.js';

export function makeWorld({ scene, $, pick }) {
  const mats = { solid: makeSolidMaterial(), glow: makeGlowMaterial(makeSignAtlas()), decal: makeDecalMaterial() };
  const city = new City(scene, mats);
  const car = new Car(scene, mats);
  const traffic = new Traffic(scene, mats);
  const roads = new Roads(scene, traffic.body, traffic.lights);
  const peds = new Peds(scene);
  const landmarks = new Landmarks(scene);
  const boats = new Boats(scene, mats);
  const map = new MapView($('map'), $('mapc'), $('legend'), $('map-tip'), (cx, cz) => pick({ cx, cz }));
  const mini = new MiniMap($('mini'), map);
  const parked = new Parked(scene, mats);

  return {
    id: 'island', name: 'The Island',
    mats, city, car, parked, map, mini,
    sky: {}, // the sky's own defaults are the island's
    lantern: { color: 0xffd2e4, day: 4, night: 6 }, // the bounce light carried on foot
    words: {
      begin: 'The car is parked just ahead', ride: 'Car', enter: 'Space to lift off', stuck: 'Land first: hold Shift to descend',
      far: 'Only open water out here. The island is behind you', get: 'get in', leave: 'step out',
    },
    maxStops: MAX_STOPS,
    stopName,

    // Put the walker and the car where the game begins.
    begin(player) { player.pos.set(5.4, 0, 40); }, // by the kerb, out of the way of the traffic

    // The place under a point: a landmark's own block, otherwise its district.
    placeAt(x, z) {
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      const d = DISTRICTS[cell(cx, cz)], lm = landmarkAt(cx, cz);
      return lm ? { name: lm.name, note: d.name } : { name: d.name, note: d.note };
    },

    tour(player, input, hooks) { return new Tour(player, car, city, input, { ...hooks, busy: (x, z) => roads.coming(x, z) }); },
    // A stop as it is saved, and back.
    keep: (s) => [s.cx, s.cz],
    stop: (raw) => (Array.isArray(raw) ? { cx: raw[0], cz: raw[1] } : null),
    reachable: (p) => cell(p.cx, p.cz) !== '~',

    // Arrive at a place chosen on the map: on foot, or in the car at the height it was flying.
    arrive(p, mode, player) {
      const z = p.cz * CELL + CELL / 2, lm = landmarkAt(p.cx, p.cz);
      if (mode === 'walk') {
        player.pos.set(p.cx * CELL + 2, 0, z);
        player.vel.set(0, 0, 0);
        player.onGround = true;
        // Face a landmark; otherwise look up the street.
        player.yaw = lm ? -Math.PI / 2 : 0;
        player.pitch = lm ? 0.25 : 0;
      } else {
        car.pos.set(p.cx * CELL + 2.6, Math.max(car.pos.y, car.r), z);
        car.vel.set(0, 0, 0);
        car.yaw = 0; car.yawVel = 0; car.camYaw = 0; car.orbYaw = 0; car.autopilot = false;
      }
    },

    // Everything that moves by itself. s: { focus, walker (or null), night, rain, time }
    update(dt, s) {
      traffic.update(dt, s.focus);
      roads.update(dt, s.focus, s.walker, car.pos, parked.cars);
      peds.update(dt, s.focus, s.walker, s.rain);
      landmarks.update(dt, s.night);
      boats.update(dt);
    },
    pushCar(pos, vel) { parked.pushCar(pos, vel); roads.pushCar(pos, vel); },
    pushWalker(pos) { parked.pushWalker(pos); roads.pushWalker(pos); },

    parts: { peds, traffic, roads, landmarks, boats }, // for window.__g
  };
}
