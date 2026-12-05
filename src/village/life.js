// What moves in the village by itself: boats at their moorings and boats
// working in and out of the harbour, gulls, people in the lanes and on the
// quay, fishermen, cats, and the beam of the lighthouse.
//
// Everything of one kind is drawn in one go (instanced), whatever its number.
import * as THREE from 'three';
import { SolidBuilder, GlowBuilder, buildBeam, lin, scale } from '../geo.js';
import { makeBeamMaterial, WHITE_UV } from '../materials.js';
import { makeRng } from '../rng.js';
import { SEA, STEP, LANES, SQUARE, groundY } from './land.js';
import { QTOP } from './town.js';

const _m = new THREE.Matrix4(), _a = new THREE.Matrix4(), _b = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _s = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3(), _c = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const NEAR = 170; // metres within which boats rock and people are worth moving

function boxGeo(x0, y0, z0, x1, y1, z1) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}
// Many of one thing: n copies of a geometry, each with its own place and, if tinted, colour.
function many(scene, geo, mat, n, moving = true) {
  const m = new THREE.InstancedMesh(geo, mat, n);
  if (moving) m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  scene.add(m);
  return m;
}
const pose = (x, y, z, yaw, pitch = 0, roll = 0) => _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(pitch, yaw, roll)), _s);

// --- boats ----------------------------------------------------------------------
// They face -z, with the waterline at y = 0. A hull takes the paint of its boat;
// everything else aboard keeps its own colour.
const WOOD = scale(lin(0x8a6a48), 0.7), CREAM = scale(lin(0xf3ead6), 0.7), IRON = lin(0x30343c), TAN = scale(lin(0xc9a878), 0.7);
const HULLS = [0xc8483c, 0x2f6a9a, 0x3f8a6a, 0xf3ead6, 0xe0a030, 0x27405e, 0x8a3a3a].map((c) => scale(lin(c), 0.8));
function dinghy() {
  const H = new SolidBuilder(), R = new SolidBuilder(), w = [1, 1, 1];
  H.box(-0.8, -0.2, -1.7, 0.8, 0.42, 2.0, w, { top: -1 });
  H.box(-0.5, -0.2, -2.5, 0.5, 0.42, -1.7, w, { top: -1 });
  R.box(-0.68, 0.0, -1.6, 0.68, 0.06, 1.9, WOOD); // the boards she is floored with
  R.box(-0.8, 0.42, -1.7, -0.68, 0.48, 2.0, WOOD); R.box(0.68, 0.42, -1.7, 0.8, 0.48, 2.0, WOOD);
  for (const z of [-0.6, 0.9]) R.box(-0.7, 0.26, z, 0.7, 0.32, z + 0.3, WOOD, { bottom: true });
  R.box(-0.5, 0.42, -2.5, 0.5, 0.46, -1.7, WOOD);
  return [H.build(), R.build()];
}
function smack(G) {
  const H = new SolidBuilder(), R = new SolidBuilder(), w = [1, 1, 1];
  H.box(-1.55, -0.4, -3.2, 1.55, 0.85, 3.9, w, { top: -1 });
  H.box(-1.0, -0.4, -4.7, 1.0, 0.8, -3.2, w, { top: -1 });
  R.box(-1.45, 0.5, -3.1, 1.45, 0.56, 3.8, WOOD); // deck
  R.box(-1.0, 0.5, -4.6, 1.0, 0.56, -3.1, WOOD);
  R.box(-1.55, 0.85, -3.2, 1.55, 0.93, 3.9, CREAM, { sides: true }); // the rail's cap shows as a pale line
  R.box(-1.42, 0.56, -3.1, 1.42, 0.94, 3.8, WOOD, { top: 0 });
  R.box(-0.95, 0.56, 1.0, 0.95, 2.35, 3.0, CREAM, { type: 0 }); // wheelhouse
  R.box(-1.05, 2.35, 0.9, 1.05, 2.45, 3.1, WOOD, { bottom: true });
  R.box(-0.97, 1.5, 0.98, 0.97, 2.05, 2.2, [0.03, 0.04, 0.06]); // its windows
  R.box(-0.08, 0.56, -1.3, 0.08, 6.2, -1.14, WOOD); // mast
  R.box(-0.05, 1.9, -1.2, 0.05, 2.0, 0.9, WOOD); // boom
  R.box(-0.16, 2.0, -1.1, 0.16, 2.3, 0.8, TAN); // the sail, furled along it
  R.box(-0.5, 0.56, -2.6, 0.5, 0.95, -1.8, scale(lin(0x3f7a7a), 0.7)); // nets heaped forward
  if (G) {
    G.box(-0.14, 6.2, -1.36, 0.14, 6.5, -1.08, [3.2, 2.2, 0.8]); // a lantern at the masthead
    G.box(-0.99, 1.55, 1.2, 0.99, 2.0, 2.1, [0.9, 0.6, 0.3]);
    G.box(-1.75, 0.95, -2.0, -1.55, 1.2, -1.6, [4, 0.2, 0.15]); G.box(1.55, 0.95, -2.0, 1.75, 1.2, -1.6, [0.2, 4, 0.6]);
  }
  return [H.build(), R.build()];
}

// Where the working boats go: out through the harbour mouth, a turn at sea, and home.
const ROUNDS = [
  [[-58, 36], [4, 70], [44, 150], [150, 300], [40, 420], [-150, 380], [-170, 250], [-40, 150], [-8, 96], [-90, 62]],
  [[20, 8], [50, 84], [150, 190], [330, 250], [470, 330], [380, 440], [180, 360], [70, 200], [22, 110], [-20, 40]],
  [[-110, 40], [-30, 84], [-10, 170], [-190, 330], [-420, 420], [-560, 330], [-470, 270], [-250, 290], [-60, 190], [-34, 110]],
];

// --- people ---------------------------------------------------------------------
const CLOTHES = [0x3a5a7a, 0x8a3a3a, 0x2a3440, 0x7a6a4a, 0xc8b078, 0x2f5a48, 0xb8b0a0, 0x9a4a3a, 0xe0a030, 0x4a6a8a];
const SKIN = [0xe0b090, 0xc08a60, 0x8a5a3a, 0xf0c8a8, 0x6a4028];
const BROLLY = [0xc8483c, 0x2f6a9a, 0xe0a030, 0x3f8a6a, 0xf3ead6, 0x27405e];
const CATS = [0x1c1c20, 0xc8742c, 0x8a8a8c, 0xe8e2d4, 0x6a5038];
const WALKERS = 46;

export class Life {
  // town: what town.js laid out (moorings, spots, the lighthouse lamp).
  constructor(scene, mats, town) {
    const rng = makeRng(4711), lam = () => new THREE.MeshLambertMaterial(), pick = (arr) => arr[Math.floor(rng() * arr.length)];
    this.time = 0;

    // Boats at moorings: every hull of a kind in one go, and everything else aboard them in another.
    this.fleet = [];
    for (const [kind, parts] of [['dinghy', dinghy()], ['smack', smack(null)]]) {
      const at = town.moorings.filter((b) => b.kind === kind);
      const hull = many(scene, parts[0], mats.solid, at.length), rest = many(scene, parts[1], mats.solid, at.length);
      at.forEach((b, i) => {
        hull.setColorAt(i, _c.setRGB(...HULLS[Math.floor(b.seed * HULLS.length)]));
        rest.setColorAt(i, _c.setRGB(1, 1, 1));
        const boat = { ...b, hull, rest, i, sit: kind === 'smack' ? 0.05 : 0, phase: b.seed * 40 };
        this.fleet.push(boat);
        this.float(boat, 0);
      });
      hull.instanceColor.needsUpdate = rest.instanceColor.needsUpdate = true;
    }

    // Boats at work: three smacks, each on its own round.
    this.working = ROUNDS.map((pts, i) => {
      const G = new GlowBuilder(WHITE_UV), [hull, rest] = smack(G), g = new THREE.Group();
      const paint = new THREE.Mesh(hull, mats.solid.clone());
      paint.material.onBeforeCompile = mats.solid.onBeforeCompile;
      paint.material.color.setRGB(...HULLS[(i * 2 + 1) % HULLS.length]);
      g.add(paint, new THREE.Mesh(rest, mats.solid), new THREE.Mesh(G.build(), mats.glow));
      scene.add(g);
      const path = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
      path.arcLengthDivisions = 400;
      return { g, path, len: path.getLength(), s: rng() * 0.9, speed: 3.6 + i * 0.5, phase: i * 2.1, pos: new THREE.Vector3(), yaw: 0 };
    });

    // Gulls: a body and two wings each. Some keep to a spot, some follow the boats.
    const white = new THREE.MeshLambertMaterial({ color: 0xe8e6e0 });
    this.gullBody = many(scene, boxGeo(-0.09, -0.07, -0.34, 0.09, 0.07, 0.3), white, 30);
    this.gullL = many(scene, boxGeo(-0.82, -0.02, -0.17, 0, 0.02, 0.15), white, 30);
    this.gullR = many(scene, boxGeo(0, -0.02, -0.17, 0.82, 0.02, 0.15), white, 30);
    const haunts = [[118, town.pier.z1, 16], [20, 60, 22], [-92, -44, 18], [-44, 101, 14], [town.light.x + 10, town.light.z + 30, 34], [-330, 150, 30], [300, 110, 24], [-60, 10, 20]];
    this.gulls = [];
    for (let i = 0; i < 30; i++) {
      const h = haunts[i % haunts.length], boat = i < 9 ? this.working[i % 3] : null;
      this.gulls.push({ boat, cx: h[0] + rng.range(-10, 10), cz: h[1] + rng.range(-10, 10), r: rng.range(7, 26), y: boat ? rng.range(6, 13) : h[2] + rng.range(-5, 9), w: (rng.chance(0.5) ? 1 : -1) * rng.range(0.25, 0.55), a: rng() * 6.28, flap: rng() * 9, f: rng.range(5.5, 8) });
    }

    // People: walkers on the lanes and the quay, with umbrellas for the rain; and those
    // who stay where they are: fishermen with their rods, the fish sellers.
    const still = town.spots.filter((s) => s.kind === 'angler' || s.kind === 'stand');
    const n = WALKERS + still.length;
    this.body = many(scene, boxGeo(-0.25, 0.8, -0.14, 0.25, 1.45, 0.14), lam(), n);
    this.head = many(scene, boxGeo(-0.15, 1.47, -0.15, 0.15, 1.77, 0.15), lam(), n);
    this.legs = many(scene, boxGeo(-0.09, -0.8, -0.1, 0.09, 0, 0.1), lam(), n * 2);
    this.stick = many(scene, boxGeo(0.24, 1.1, -0.22, 0.28, 2.1, -0.18), lam(), WALKERS);
    this.canopy = many(scene, boxGeo(-0.5, 2.1, -0.95, 1.0, 2.18, 0.55), lam(), WALKERS);
    // Where they walk: the quay most of all, then the lower lanes, a few on the stairs and the beach.
    const ways = [];
    for (const L of LANES) {
      const share = L.kind === 'quay' ? 9 : L.id === 'row1' ? 4 : L.kind === 'lane' ? 2 : L.kind === 'stairs' ? 1.4 : L.kind === 'boards' ? 2 : 0.8;
      for (let k = 0; k < share * 10; k++) ways.push(L);
    }
    this.walkers = [];
    for (let i = 0; i < n; i++) {
      this.body.setColorAt(i, _c.set(pick(CLOTHES)));
      this.head.setColorAt(i, _c.set(pick(SKIN)));
      this.legs.setColorAt(i * 2, _c.set(0x23262e)); this.legs.setColorAt(i * 2 + 1, _c.set(0x23262e));
      if (i >= WALKERS) continue;
      const L = pick(ways), len = (L.n - 1) * STEP, span = Math.min(len - 6, rng.range(50, 150)), from = 3 + rng() * (len - 6 - span);
      const quay = L.kind === 'quay';
      this.walkers.push({
        L, from, to: from + span, s: from + rng() * span, dir: rng.chance(0.5) ? 1 : -1, speed: rng.range(0.8, 1.45), phase: rng() * 6.28,
        off: quay ? rng.range(-0.5, 5.4) : rng.range(-1, 1) * Math.max(0.2, L.w / 2 - 0.75), half: quay ? 5.6 : L.w / 2 - 0.55, y: quay ? QTOP : null,
        umbrella: rng.chance(0.5), brollyAt: rng.range(0.15, 0.85), aside: 0,
      });
      this.stick.setColorAt(i, _c.set(0x30343c));
      this.canopy.setColorAt(i, _c.set(pick(BROLLY)));
    }
    // The ones who stand: legs together, facing the water or the stall. A rod for each fisherman.
    const anglers = still.filter((s) => s.kind === 'angler');
    this.rods = many(scene, boxGeo(-0.015, 0, -0.015, 0.015, 3.4, 0.015), new THREE.MeshLambertMaterial({ color: 0x4a3a2a }), Math.max(1, anglers.length), false);
    still.forEach((s, k) => {
      const i = WALKERS + k;
      pose(s.x, s.y, s.z, s.yaw);
      this.body.setMatrixAt(i, _m); this.head.setMatrixAt(i, _m);
      for (let j = 0; j < 2; j++) { _b.copy(_m).multiply(_a.makeTranslation(j ? 0.13 : -0.13, 0.8, 0)); this.legs.setMatrixAt(i * 2 + j, _b); }
    });
    anglers.forEach((s, k) => {
      // Held out over the water, from the hands.
      _b.copy(pose(s.x, s.y, s.z, s.yaw)).multiply(_a.makeRotationX(-1.05).setPosition(0.2, 1.05, -0.2));
      this.rods.setMatrixAt(k, _b);
    });
    for (const m of [this.body, this.head, this.legs, this.stick, this.canopy]) m.instanceColor.needsUpdate = true;

    // Cats, sitting where cats sit: on the steps, by the nets, at the end of the pier.
    const cats = town.spots.filter((s) => s.kind === 'cat');
    const C = new SolidBuilder(), w = [1, 1, 1];
    C.box(-0.1, 0, -0.2, 0.1, 0.24, 0.22, w, { bottom: true }); C.box(-0.09, 0.2, -0.3, 0.09, 0.42, -0.1, w, { bottom: true });
    C.box(-0.09, 0.42, -0.26, -0.04, 0.5, -0.2, w); C.box(0.04, 0.42, -0.26, 0.09, 0.5, -0.2, w);
    C.box(-0.03, 0.02, 0.22, 0.03, 0.08, 0.5, w, { bottom: true });
    this.cats = many(scene, C.build(), mats.solid, Math.max(1, cats.length), false);
    cats.forEach((s, k) => { this.cats.setMatrixAt(k, pose(s.x, s.y, s.z, s.yaw)); this.cats.setColorAt(k, _c.set(pick(CATS)).multiplyScalar(0.7)); });
    if (this.cats.instanceColor) this.cats.instanceColor.needsUpdate = true;

    // The lighthouse beam.
    this.beamMat = makeBeamMaterial();
    this.beam = new THREE.Mesh(buildBeam(), this.beamMat);
    this.beam.position.set(town.light.x, town.light.y, town.light.z);
    scene.add(this.beam);
    this.sweep = 0;
  }

  // A moored boat riding the swell.
  float(b, t) {
    const y = SEA + b.sit + Math.sin(t * 1.1 + b.phase) * 0.06;
    pose(b.x, y, b.z, b.yaw + Math.sin(t * 0.21 + b.phase) * (b.buoy ? 0.16 : 0.03), Math.sin(t * 0.8 + b.phase) * 0.02, Math.sin(t * 0.95 + b.phase * 2) * 0.045);
    b.hull.setMatrixAt(b.i, _m); b.rest.setMatrixAt(b.i, _m);
  }

  // s: { focus, walker (where someone on foot is, or null), night, rain }
  update(dt, s) {
    const t = this.time += dt, f = s.focus;

    let rocked = false;
    for (const b of this.fleet) {
      if (Math.abs(b.x - f.x) > NEAR || Math.abs(b.z - f.z) > NEAR) continue;
      this.float(b, t);
      rocked = true;
    }
    if (rocked) for (const b of this.fleet) { b.hull.instanceMatrix.needsUpdate = true; b.rest.instanceMatrix.needsUpdate = true; }

    for (const w of this.working) {
      w.s = (w.s + (w.speed * dt) / w.len) % 1;
      w.path.getPointAt(w.s, w.pos);
      w.path.getTangentAt(w.s, _v);
      w.yaw = Math.atan2(-_v.x, -_v.z);
      w.g.position.set(w.pos.x, SEA + 0.05 + Math.sin(t * 0.9 + w.phase) * 0.1, w.pos.z);
      w.g.rotation.set(Math.sin(t * 0.7 + w.phase) * 0.03, w.yaw, Math.sin(t * 0.8 + w.phase * 2) * 0.05);
    }

    for (let i = 0; i < this.gulls.length; i++) {
      const g = this.gulls[i];
      g.a += g.w * dt;
      const cx = g.boat ? g.boat.pos.x : g.cx, cz = g.boat ? g.boat.pos.z : g.cz, r = g.boat ? 5 + g.r * 0.4 : g.r;
      const x = cx + Math.cos(g.a) * r, z = cz + Math.sin(g.a) * r, y = g.y + Math.sin(g.a * 1.7 + g.flap) * 1.6;
      // Heading along the circle; banked into it. They flap for a while, then glide.
      const yaw = Math.atan2(Math.sin(g.a) * g.w, -Math.cos(g.a) * g.w), beat = Math.sin(t * 0.35 + g.flap) > -0.2 ? Math.sin(t * g.f + g.flap) * 0.55 : 0.12;
      pose(x, y, z, yaw, 0, -Math.sign(g.w) * 0.3);
      this.gullBody.setMatrixAt(i, _m);
      this.gullL.setMatrixAt(i, _b.copy(_m).multiply(_a.makeRotationZ(-beat)));
      this.gullR.setMatrixAt(i, _b.copy(_m).multiply(_a.makeRotationZ(beat)));
    }
    this.gullBody.instanceMatrix.needsUpdate = this.gullL.instanceMatrix.needsUpdate = this.gullR.instanceMatrix.needsUpdate = true;

    const me = s.walker;
    for (let i = 0; i < WALKERS; i++) {
      const p = this.walkers[i], L = p.L;
      p.s += p.dir * p.speed * (L.kind === 'stairs' ? 0.6 : 1) * dt;
      if (p.s > p.to) { p.s = p.to; p.dir = -1; } else if (p.s < p.from) { p.s = p.from; p.dir = 1; }
      const fi = p.s / STEP, k = Math.min(L.n - 2, fi | 0), u = fi - k;
      let tx = L.x[k + 1] - L.x[k], tz = L.z[k + 1] - L.z[k];
      const tl = Math.hypot(tx, tz); tx /= tl; tz /= tl;
      let x = L.x[k] + (L.x[k + 1] - L.x[k]) * u, z = L.z[k] + (L.z[k + 1] - L.z[k]) * u;
      // Keeping to their own side of the way. For someone on foot coming along it they step aside.
      let aside = 0;
      if (me) {
        const dx = me.x - x, dz = me.z - z, along = Math.abs(dx * tx + dz * tz), across = dz * tx - dx * tz - p.off;
        if (along < 3 && Math.abs(across) < 0.9 && Math.abs(me.y - (p.y ?? L.y[k])) < 2) aside = (across < 0 ? 0.95 : -0.95) * Math.min(1, (3 - along) / 1.5);
      }
      p.aside += (aside - p.aside) * Math.min(1, dt * 6);
      const off = Math.max(-p.half, Math.min(p.half, p.off + p.aside));
      x -= tz * off; z += tx * off;
      const cyc = p.s * 2.4 + p.phase, swing = Math.sin(cyc * 2.2) * 0.55;
      const paved = Math.abs(x - SQUARE.x) < SQUARE.hx && Math.abs(z - SQUARE.z) < SQUARE.hz; // the square's paving lies over the ground
      const y = (p.y ?? (paved ? SQUARE.top : groundY(x, z))) + Math.abs(Math.cos(cyc * 2.2)) * 0.03;
      pose(x, y, z, Math.atan2(-tx * p.dir, -tz * p.dir));
      this.body.setMatrixAt(i, _m); this.head.setMatrixAt(i, _m);
      const brolly = p.umbrella && s.rain > p.brollyAt;
      this.stick.setMatrixAt(i, brolly ? _m : ZERO); this.canopy.setMatrixAt(i, brolly ? _m : ZERO);
      for (let j = 0; j < 2; j++) {
        _a.makeTranslation(j ? 0.13 : -0.13, 0.8, 0).multiply(_b.makeRotationX(j ? swing : -swing));
        this.legs.setMatrixAt(i * 2 + j, _b.copy(_m).multiply(_a));
      }
    }
    for (const m of [this.body, this.head, this.legs, this.stick, this.canopy]) m.instanceMatrix.needsUpdate = true;

    this.sweep += dt * 0.36;
    this.beam.rotation.y = this.sweep;
    this.beamMat.color.setScalar(0.05 + 0.95 * s.night);
  }

  // Keep the seaplane out of the boats at work.
  pushCar(pos, vel) {
    for (const w of this.working) {
      const dx = pos.x - w.pos.x, dz = pos.z - w.pos.z, d = Math.hypot(dx, dz);
      if (d > 7 || d < 0.001 || pos.y > 9) continue;
      const nx = dx / d, nz = dz / d, vn = vel.x * nx + vel.z * nz;
      pos.x = w.pos.x + nx * 7; pos.z = w.pos.z + nz * 7;
      if (vn < 0) { vel.x -= vn * nx; vel.z -= vn * nz; }
    }
  }
}
