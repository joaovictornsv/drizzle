import * as THREE from 'three';
import { U, makeSolidMaterial, makeGlowMaterial, makeDecalMaterial, makeSignAtlas } from './materials.js';
import { City } from './city.js';
import { Sky, THEMES } from './sky.js';
import { Rain } from './rain.js';
import { Input } from './input.js';
import { Player } from './player.js';
import { Car } from './car.js';
import { Traffic } from './traffic.js';
import { Roads } from './roads.js';
import { Peds } from './peds.js';
import { AudioSys } from './audio.js';
import { Landmarks } from './landmarks.js';
import { Boats } from './boats.js';
import { MapView, MiniMap } from './mapview.js';
import { Parked } from './parked.js';
import { Post } from './post.js';
import { Tour, MAX_STOPS, stopName } from './tour.js';
import { CELL } from './config.js';
import { cell, landmarkAt, DISTRICTS } from './map.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c'), overlay = $('overlay'), hud = $('hud');
const auto = new URLSearchParams(location.search).has('auto'); // run without pointer lock (testing)

// The scene is drawn into post.js's own buffer, so the canvas needs no depth or antialiasing.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.25, 1600);

const mats = { solid: makeSolidMaterial(), glow: makeGlowMaterial(makeSignAtlas()), decal: makeDecalMaterial() };
let savedTheme = null;
try { savedTheme = localStorage.getItem('drizzle.theme'); } catch { /* ignore */ }
const sky = new Sky(scene, savedTheme || 'cycle');
const city = new City(scene, mats);
const rain = new Rain(scene);
const input = new Input(canvas);
const player = new Player();
const car = new Car(scene, mats);
const traffic = new Traffic(scene, mats);
const roads = new Roads(scene, traffic.body, traffic.lights);
const peds = new Peds(scene);
const audio = new AudioSys();
const landmarks = new Landmarks(scene);
const boats = new Boats(scene, mats);
const map = new MapView($('map'), $('mapc'), $('legend'), $('map-tip'), pickPlace);
const mini = new MiniMap($('mini'), map);
const parked = new Parked(scene, mats);

// A little bounce light so nearby walls read while on foot.
const lantern = new THREE.PointLight(0xffd2e4, 0, 24, 1.0);
scene.add(lantern);

const post = new Post(renderer);

function resize() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  post.resize();
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// --- state -----------------------------------------------------------------
let mode = 'walk';
let hudHidden = false;
let toastTimer = 0;

function toast(text, sec = 3.5) {
  $('toast').textContent = text;
  $('toast').classList.add('on');
  toastTimer = sec;
}

// --- where am I ------------------------------------------------------------
// The place under a point: a landmark's own block, otherwise its district.
function placeAt(x, z) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  const d = DISTRICTS[cell(cx, cz)], lm = landmarkAt(cx, cz);
  return lm ? { name: lm.name, note: d.name } : { name: d.name, note: d.note };
}
// The name is announced once you have been somewhere new for a moment, so
// walking down a street between two districts does not flicker between them.
let place = null, placeNext = null, placeHold = 0, bannerTimer = 0;
const announced = new Map(); // name -> time last shown
function trackPlace(dt) {
  const p = placeAt(focus.x, focus.z);
  if (place && p.name === place.name) { placeNext = null; return; }
  if (!placeNext || placeNext.name !== p.name) { placeNext = p; placeHold = 0; }
  placeHold += dt;
  if (placeHold < (place ? 1.2 : 0.6)) return;
  place = p;
  placeNext = null;
  if (time - (announced.get(p.name) ?? -99) < 25) return; // just been here
  announced.set(p.name, time);
  $('place-name').textContent = p.name;
  $('place-note').textContent = p.note;
  $('place').classList.add('on');
  bannerTimer = 4.5;
}

// The car a walker could get into from here: their own, or a spare at the kerb.
function carInReach() {
  const d = player.pos.distanceTo(car.pos);
  return parked.nearest(player.pos, Math.min(d, 5)) || (d < 5 ? car : null);
}

function enterCar(target = car) {
  if (target !== car) { car.takeOver(target); parked.place(target); }
  mode = 'drive';
  car.occupied = true;
  car.camYaw = car.yaw;
  car.orbYaw = 0;
  car.orbPitch = 0;
  car.orbIdle = 9;
  car.camFrac = 1;
  toast('Space to lift off');
}

function exitCar() {
  const spot = car.exitSpot(city);
  if (!spot) { toast('No room to step out here'); return; }
  player.pos.copy(spot);
  player.vel.set(0, 0, 0);
  player.yaw = car.yaw;
  player.pitch = 0;
  player.onGround = true;
  car.occupied = false;
  mode = 'walk';
}

// --- rain on / off -----------------------------------------------------------
// Switches the rainfall itself: streaks, its sound, and most of the wet sheen.
function setRain(on) {
  rain.enabled = on;
  try { localStorage.setItem('drizzle.rain', on ? '1' : '0'); } catch { /* ignore */ }
  $('rain-state').textContent = on ? 'falling' : 'stopped';
  $('tog-weather').textContent = on ? 'stop rain' : 'start rain';
  return on;
}
$('tog-weather').addEventListener('click', () => setRain(!rain.enabled));
{
  let saved = null;
  try { saved = localStorage.getItem('drizzle.rain'); } catch { /* ignore */ }
  setRain(saved !== '0');
  if (!rain.enabled) rain.fade = 0; // start dry, no fade-out on load
}

// --- pace: how fast you walk and how fast the car flies ---------------------
const PACE = { walk: [0.6, 1, 1.6], car: [0.55, 1, 1.7] }, PACE_NAMES = ['slow', 'normal', 'fast'];
const pace = { walk: 1, car: 1 };
function setPace(kind, i) {
  pace[kind] = i;
  (kind === 'walk' ? player : car).pace = PACE[kind][i];
  try { localStorage.setItem('drizzle.pace', JSON.stringify(pace)); } catch { /* ignore */ }
  for (const b of $(`pace-${kind}`).children) b.setAttribute('aria-pressed', String(Number(b.dataset.v) === i));
  return i;
}
{
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('drizzle.pace')) || {}; } catch { /* ignore */ }
  for (const kind of ['walk', 'car']) {
    setPace(kind, [0, 1, 2].includes(saved[kind]) ? saved[kind] : 1);
    $(`pace-${kind}`).addEventListener('click', (e) => { if (e.target.dataset.v) setPace(kind, Number(e.target.dataset.v)); });
  }
}

// --- minimap in the corner: off unless switched on --------------------------
function setMinimap(on) {
  mini.toggle(on);
  try { localStorage.setItem('drizzle.minimap', on ? '1' : '0'); } catch { /* ignore */ }
  for (const b of $('opt-mini').children) b.setAttribute('aria-pressed', String((b.dataset.v === '1') === on));
  return on;
}
$('opt-mini').addEventListener('click', (e) => { if (e.target.dataset.v) setMinimap(e.target.dataset.v === '1'); });
{
  let saved = null;
  try { saved = localStorage.getItem('drizzle.minimap'); } catch { /* ignore */ }
  setMinimap(saved === '1');
}

// --- theme: the look of the sky and the light ------------------------------
const THEME_IDS = Object.keys(THEMES);
function setTheme(id) {
  sky.setTheme(id);
  try { localStorage.setItem('drizzle.theme', sky.theme); } catch { /* ignore */ }
  for (const b of $('theme').children) b.setAttribute('aria-pressed', String(b.dataset.v === sky.theme));
  return THEMES[sky.theme].name;
}
$('theme').innerHTML = THEME_IDS.map((id) => `<button type="button" data-v="${id}">${THEMES[id].name}</button>`).join('');
$('theme').addEventListener('click', (e) => { if (e.target.dataset.v) setTheme(e.target.dataset.v); });
setTheme(sky.theme);

// --- sound panel (on the title / pause screen) -----------------------------
function syncSound() {
  for (const kind of ['music', 'rain']) {
    $(`vol-${kind}`).value = Math.round(audio.vol[kind] * 100);
    $(`pct-${kind}`).textContent = audio.on[kind] ? `${Math.round(audio.vol[kind] * 100)}%` : 'off';
    $(`tog-${kind}`).textContent = audio.on[kind] ? 'mute' : 'unmute';
    $(`tog-${kind}`).setAttribute('aria-pressed', String(!audio.on[kind]));
  }
}
// Clicks in the panel adjust sound; they must not start or resume the game.
$('sound').addEventListener('click', (e) => e.stopPropagation());
for (const kind of ['music', 'rain']) {
  $(`vol-${kind}`).addEventListener('input', (e) => {
    audio.start(); // so changes can be heard while paused
    audio.setVolume(kind, e.target.value / 100);
    syncSound();
  });
  $(`tog-${kind}`).addEventListener('click', () => { audio.start(); audio.toggle(kind); syncSound(); });
}
syncSound();

// --- start / pause ---------------------------------------------------------
// Paused is its own state rather than "pointer not captured": browsers refuse
// to re-capture the mouse right after Esc, so resuming with Esc has to work
// without it. The game then runs with the keyboard, and a click captures the mouse.
let started = false, paused = true, pausedAt = 0;
const hasMouse = () => document.pointerLockElement === canvas;
const grabMouse = () => Promise.resolve(canvas.requestPointerLock()).catch(() => {});

function resume(viaEsc = false) {
  if (!paused) return;
  paused = false;
  overlay.classList.add('off');
  audio.start();
  const first = !started;
  started = true;
  if (first) toast('The car is parked just ahead', 5);
  if (viaEsc) escGrab = true; else grabMouse().then(hintLater);
}

function pause() {
  if (paused) return;
  paused = true;
  pausedAt = performance.now();
  map.toggle(false);
  $('go').textContent = 'click or press Esc to continue';
  overlay.classList.remove('off');
}

overlay.addEventListener('click', () => resume());
canvas.addEventListener('click', () => {
  if (paused && !auto) return;
  if (map.isOpen) closeMap(); // a click beside the map puts it away
  else if (!hasMouse()) grabMouse();
});

// --- the big map ------------------------------------------------------------
// The map needs a pointer to click with, so opening it lets go of the mouse
// without pausing; closing it takes the mouse back. The game runs on underneath.
function openMap() {
  map.toggle(true);
  if (hasMouse()) document.exitPointerLock();
}
function closeMap(viaEsc = false) {
  if (!map.isOpen) return;
  map.toggle(false);
  if (paused || auto) return;
  if (viaEsc) escGrab = true; else grabMouse().then(hintLater);
}

// Be somewhere else at once: the screen goes dark for a moment, move() puts you there.
let travelling = false;
function cut(move) {
  travelling = true;
  $('fade').classList.add('on');
  setTimeout(() => { // once the screen has gone dark
    move();
    const at = mode === 'walk' ? player.pos : car.pos;
    city.update(at.x, at.z, 9999); // build the surroundings now
    $('fade').classList.remove('on');
    travelling = false;
  }, 300);
}

// Travel: go straight to the street beside block (cx, cz). On foot you arrive
// on foot; in the car you arrive in the car, at the height you were flying.
// then() runs once you are there.
function travelTo(cx, cz, then) {
  if (travelling || (paused && !auto) || cell(cx, cz) === '~') return;
  tour.stop();
  closeMap();
  cut(() => {
    const z = cz * CELL + CELL / 2, lm = landmarkAt(cx, cz);
    if (mode === 'walk') {
      player.pos.set(cx * CELL + 2, 0, z);
      player.vel.set(0, 0, 0);
      player.onGround = true;
      // Face a landmark; otherwise look up the street.
      player.yaw = lm ? -Math.PI / 2 : 0;
      player.pitch = lm ? 0.25 : 0;
    } else {
      car.pos.set(cx * CELL + 2.6, Math.max(car.pos.y, car.r), z);
      car.vel.set(0, 0, 0);
      car.yaw = 0; car.yawVel = 0; car.camYaw = 0; car.orbYaw = 0; car.autopilot = false;
    }
    if (then) then();
  });
}

// --- routes -----------------------------------------------------------------
// A route is a list of places, planned on the map, that the game then walks or
// flies through by itself (src/tour.js). It uses whatever you are doing when it
// starts, and the pace, theme and weather that are set. Steering takes over again.
const tour = new Tour(player, car, city, input, {
  say: (text) => toast(text, 4),
  hop: (x, z) => cut(() => { player.pos.set(x, 0, z); player.vel.set(0, 0, 0); player.onGround = true; }),
  busy: (x, z) => roads.coming(x, z),
});
const TAKE_OVER = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
{
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('drizzle.route')) || {}; } catch { /* ignore */ }
  for (const s of Array.isArray(saved.stops) ? saved.stops : []) if (Array.isArray(s)) tour.add(s[0], s[1]);
  tour.loop = saved.loop === true;
}

function startRoute() {
  if (!tour.stops.length || travelling) return;
  const go = () => {
    tour.begin(mode);
    toast(`${mode === 'walk' ? 'Walking' : 'Flying'} the route. Steer to take over`, 5);
  };
  map.setAdding(false);
  // With several stops the first is where it begins; with one, where you are.
  if (tour.stops.length > 1) travelTo(tour.stops[0].cx, tour.stops[0].cz, go);
  else { closeMap(); go(); }
}

// A place chosen on the map: somewhere to go now, or a stop for the route.
function pickPlace(cx, cz) {
  if (!map.adding) { travelTo(cx, cz); return; }
  tour.add(cx, cz);
  syncRoute();
}

// The planner beside the map. Redrawn only when what it shows has changed, so
// that its buttons are not replaced under the pointer.
let routeShown = '';
function syncRoute() {
  const n = tour.stops.length;
  const next = tour.on ? tour.stops.indexOf(tour.run[tour.i]) : -1;
  const sig = JSON.stringify([tour.stops, tour.loop, tour.on, next, mode, map.adding]);
  if (sig === routeShown) return;
  routeShown = sig;
  try { localStorage.setItem('drizzle.route', JSON.stringify({ stops: tour.stops.map((s) => [s.cx, s.cz]), loop: tour.loop })); } catch { /* ignore */ }
  let say;
  if (tour.on) say = `${tour.kind === 'walk' ? 'Walking' : 'Flying'} to ${tour.next}. Steer to take over.`;
  else if (!n) say = 'Places to walk or fly through by itself. Choose "adds a stop", then click places.';
  else if (n === 1) say = `From where you are to ${stopName(tour.stops[0])}.`;
  else say = `Begins at ${stopName(tour.stops[0])}: you are taken there first.`;
  if (n === MAX_STOPS) say += ' The list is full.';
  $('route-say').textContent = say;
  $('route-stops').innerHTML = tour.stops.map((s, i) => `<li${i === next ? ' class="next"' : ''}><i>${i + 1}</i><span>${stopName(s)}</span>`
    + `<button type="button" data-i="${i}" aria-label="Remove stop ${i + 1}, ${stopName(s)}">×</button></li>`).join('');
  for (const b of $('route-pick').children) b.setAttribute('aria-pressed', String((b.dataset.v === '1') === map.adding));
  for (const b of $('route-end').children) b.setAttribute('aria-pressed', String((b.dataset.v === '1') === tour.loop));
  $('route-go').textContent = tour.on ? 'stop' : mode === 'walk' ? 'walk it' : 'fly it';
  $('route-go').disabled = !n;
  $('route-clear').disabled = !n;
}
$('route').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  b.blur(); // or Space, which lifts the car, would press it again
  if (b.parentElement.id === 'route-pick') map.setAdding(b.dataset.v === '1');
  else if (b.parentElement.id === 'route-end') tour.loop = b.dataset.v === '1';
  else if (b.dataset.i) tour.remove(Number(b.dataset.i));
  else if (b.id === 'route-clear') tour.clear();
  else if (tour.on) tour.stop();
  else startRoute();
  syncRoute();
});
syncRoute();
const MOUSE_HINT = 'Click to look around with the mouse';
// Esc and the mouse. To the browser Esc means "release the mouse", and it can
// apply that to the very press that closed a menu, taking back a capture the
// game was only just given: the menu would then open again at once. So after
// an Esc the mouse is only asked for once the key is up, and a capture lost
// right after that counts as "not given", not as a request to pause.
let escGrab = false, escGrace = 0;
const hintLater = () => setTimeout(() => { if (!paused && !map.isOpen && !hasMouse() && !auto) toast(MOUSE_HINT, 5); }, 200);
window.addEventListener('keyup', (e) => {
  if (e.code !== 'Escape' || !escGrab) return;
  escGrab = false;
  if (paused || map.isOpen || auto) return;
  escGrace = performance.now() + 500;
  grabMouse().then(hintLater);
});
document.addEventListener('pointerlockchange', () => {
  if (!hasMouse()) {
    if (map.isOpen) return;
    if (performance.now() < escGrace) { hintLater(); return; }
    pause();
  }
  else if ($('toast').textContent === MOUSE_HINT) $('toast').classList.remove('on'); // hint no longer needed
});
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Escape' || e.repeat || !started) return;
  // The Esc that released the mouse may also arrive here: do not let it undo its own pause.
  e.preventDefault(); // handled here: the browser need not act on it as well
  if (paused) { if (performance.now() - pausedAt > 400) resume(true); }
  else if (map.isOpen) closeMap(true);
  else if (!hasMouse()) pause();
});

// --- loop ------------------------------------------------------------------
const prevCam = new THREE.Vector3(), camVel = new THREE.Vector3(), focus = new THREE.Vector3();
let last = performance.now(), time = 0, hudClock = 0;
let perfAcc = 0, perfN = 0, perfWait = 4;
let wasAtSea = false;
let wet = rain.enabled ? 1 : 0;

function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000;
  last = now;
  const dt = Math.min(0.05, Math.max(0.001, raw));
  time += dt;
  U.uTime.value = time;

  const active = !paused || auto;
  if (!active) { input.keys.clear(); input.pressed.clear(); }

  if (active) {
    if (input.hit('KeyE')) {
      if (mode === 'walk') {
        const target = carInReach();
        if (target) enterCar(target);
      } else if (car.canExit(city)) exitCar();
      else toast('Land first: hold Shift to descend');
    }
    if (input.hit('KeyC') && mode === 'drive') {
      tour.stop();
      car.autopilot = !car.autopilot;
      toast(car.autopilot ? 'Cruise on' : 'Cruise off', 2);
    }
    if (input.hit('KeyM')) { if (map.isOpen) closeMap(); else openMap(); }
    if (input.hit('KeyG')) toast(setMinimap(!mini.on) ? 'Minimap on' : 'Minimap off', 2);
    if (input.hit('KeyL')) toast(`Theme: ${setTheme(THEME_IDS[(THEME_IDS.indexOf(sky.theme) + 1) % THEME_IDS.length])}`, 2.5);
    if (input.hit('KeyT') && sky.fixed) toast('Time stands still in this theme. L changes theme', 3.5);
    if (input.hit('KeyV')) {
      const kind = mode === 'walk' ? 'walk' : 'car';
      toast(`${kind === 'walk' ? 'Walking' : 'Car'}: ${PACE_NAMES[setPace(kind, (pace[kind] + 1) % 3)]}`, 2);
    }
    if (input.hit('Digit0')) toast(audio.toggleMute() ? 'Sound off' : 'Sound on', 2);
    if (input.hit('KeyN')) { toast(audio.toggle('music') ? 'Music on' : 'Music off', 2); syncSound(); }
    if (input.hit('KeyR')) toast(setRain(!rain.enabled) ? 'Rain on' : 'Rain off', 2);
    for (const [code, kind, step] of [['Digit1', 'music', -0.1], ['Digit2', 'music', 0.1], ['Digit3', 'rain', -0.1], ['Digit4', 'rain', 0.1]]) {
      if (!input.hit(code)) continue;
      audio.setVolume(kind, Math.round((audio.vol[kind] + step) * 10) / 10);
      toast(`${kind === 'music' ? 'Music' : 'Rain'} ${Math.round(audio.vol[kind] * 100)}%`, 1.5);
      syncSound();
    }
    if (input.hit('KeyH')) { hudHidden = !hudHidden; hud.classList.toggle('hidden', hudHidden); }
  }

  // A route in progress steers; it waits while paused, and ends when you steer
  // yourself or get in or out of the car.
  if (tour.on) {
    if (!active || travelling) tour.hold();
    else if (mode !== tour.kind) tour.stop();
    else if (input.down(...TAKE_OVER)) { tour.stop(); toast('Route off: you have the controls', 3); }
    else tour.update(dt);
  }

  sky.update(dt, camera, active && input.down('KeyT'));
  if (mode === 'walk') player.update(dt, input, city);
  car.update(dt, input, city, time);
  parked.update(focus);
  if (mode === 'drive') { parked.pushCar(car.pos, car.vel); roads.pushCar(car.pos, car.vel); }
  if (mode === 'walk') {
    parked.pushWalker(player.pos);
    roads.pushWalker(player.pos);
    // Do not walk through the parked car.
    const dx = player.pos.x - car.pos.x, dz = player.pos.z - car.pos.z, d = Math.hypot(dx, dz);
    if (d < 1.9 && d > 0.001 && Math.abs(player.pos.y - (car.pos.y - car.r)) < 2.2) {
      player.pos.x = car.pos.x + (dx / d) * 1.9;
      player.pos.z = car.pos.z + (dz / d) * 1.9;
    }
  }

  let fov = 72;
  if (mode === 'walk') {
    player.applyCamera(camera);
    focus.copy(player.pos);
  } else {
    fov = car.chase(dt, input, camera, city);
    focus.copy(car.pos);
  }
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 3);
  camera.updateProjectionMatrix();
  sky.dome.position.copy(camera.position);
  lantern.position.copy(camera.position);
  lantern.intensity = mode === 'walk' ? 4 + 6 * sky.night : 0;

  camVel.copy(camera.position).sub(prevCam).divideScalar(dt);
  if (camVel.lengthSq() > 200 * 200) camVel.set(0, 0, 0); // camera cut
  prevCam.copy(camera.position);

  city.update(focus.x, focus.z, city.queue.length > 20 ? 2 : 1);
  const walker = mode === 'walk' ? player.pos : null;
  traffic.update(dt, focus);
  roads.update(dt, focus, walker, car.pos, parked.cars);
  peds.update(dt, focus, walker, rain.fade);
  landmarks.update(dt, sky.night);
  boats.update(dt);
  if (active) trackPlace(dt);
  if (mode === 'drive' && car.atSea !== wasAtSea) {
    wasAtSea = car.atSea;
    if (wasAtSea) toast('Only open water out here. The island is behind you', 6);
  }
  if (map.isOpen || mini.on) {
    const you = mode === 'walk' ? { x: player.pos.x, z: player.pos.z, yaw: player.yaw } : { x: car.pos.x, z: car.pos.z, yaw: car.yaw };
    const left = mode === 'walk' ? car.pos : null;
    const plan = tour.stops.length ? { stops: tour.stops, loop: tour.loop, next: tour.on ? tour.stops.indexOf(tour.run[tour.i]) : -1, from: tour.stops.length === 1 ? you : null } : null;
    if (map.isOpen) map.draw(you, left, time, parked.cars, plan);
    mini.draw(you, left, parked.cars, plan);
  }
  rain.update(dt, camera, camVel, sky.night);
  // Puddles and the wet sheen follow the rain, and dry out a few seconds after it stops.
  wet += (rain.fade - wet) * Math.min(1, dt * 0.5);
  U.uWet.value = wet;
  audio.update({ inCar: mode === 'drive', rain: rain.amount });

  // HUD
  hudClock -= dt;
  if (hudClock <= 0) {
    hudClock = 0.2;
    $('clock').textContent = sky.clock();
    $('info').textContent = (place ? `${place.name} · ` : '') + (mode === 'walk'
      ? 'on foot'
      : `${Math.round(car.speed * 3.6)} km/h · alt ${Math.round(car.pos.y)} m${car.autopilot ? ' · cruise' : ''}`)
      + (tour.on ? ` · route to ${tour.next}` : '');
    if (map.isOpen) syncRoute();
    let p = '';
    if (mode === 'walk' && carInReach()) p = '<b>E</b>get in';
    else if (mode === 'drive' && car.canExit(city) && car.speed < 2) p = '<b>E</b>step out';
    const el = $('prompt');
    if (p) el.innerHTML = p;
    el.classList.toggle('on', !!p);
  }
  if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) $('toast').classList.remove('on'); }
  if (bannerTimer > 0) { bannerTimer -= dt; if (bannerTimer <= 0) $('place').classList.remove('on'); }

  post.render(scene, camera, time);
  input.endFrame();

  // If the machine cannot keep up, render fewer pixels.
  if (perfWait > 0) perfWait -= raw;
  else if (!document.hidden && raw < 0.25) {
    perfAcc += raw; perfN++;
    if (perfAcc > 2) {
      if (perfAcc / perfN > 1 / 40 && pixelRatio > 0.7) { pixelRatio = Math.max(0.7, pixelRatio * 0.85); resize(); }
      perfAcc = 0; perfN = 0;
    }
  }
}

city.update(player.pos.x, player.pos.z, 9999);
player.applyCamera(camera);
prevCam.copy(camera.position);
post.compile(scene, camera);
$('go').textContent = 'click to wander';
if (auto) overlay.classList.add('off');
window.__g = { scene, camera, renderer, post, city, sky, player, car, peds, traffic, roads, input, audio, rain, setRain, enterCar, exitCar, landmarks, boats, map, mini, parked, tour, startRoute, setTheme, setMinimap, travelTo, openMap, closeMap, pace, setPace, carInReach, get place() { return place; }, get mode() { return mode; }, get paused() { return paused; } };
requestAnimationFrame(frame);
