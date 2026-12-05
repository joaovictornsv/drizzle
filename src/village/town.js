// What stands on the village's ground, worked out once: houses along the lanes,
// the quay, the pier and the breakwater, the chapel, the lighthouse, the fish
// market, trees and everything lying about. Each thing knows how to build
// itself; build.js calls on the ones in the block it is making.
import { CELL } from '../config.js';
import { QUAY, STEP, LANES, FRONT, ROWS, CHAPEL, LIGHT, PIER, MARKET, SQUARE, shore, groundY, lanesNear, inland } from './land.js';
import {
  makeRng, scale, roof, spire, awning, cypress, tree, lampPost, paint, FLOOR, WIN_W,
  WALLS, ROOFS, WOODWORK, STRIPES, FLOWERS, STONE, STONE_DARK, PAVING, WOOD, WOOD_DARK, WOOD_GREY, IRON, WHITE, CREAM,
  TERRACOTTA, ROPE, NET, NET_RED, LEAF, LAMP, WINDOW, ROCK,
} from './kit.js';
import { sign } from './signs.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const key = (cx, cz) => (cx + 512) * 1024 + cz + 512;
const SLATE = paint(0x5d6878, 0.8), RED = paint(0xb8342c, 0.85), FISH = paint(0xa8b8c4), ICE = paint(0xe8f0f4);
const KZ = 8.8; // half the depth of the quay: its paving, and the stone edge built out over the water
export const QTOP = QUAY + 0.06; // the level of its paving
export const MOLE_TOP = 2.3; // the top of the breakwater
export const DECK = 1.5; // height of the pier's boards above the sea
// The square's paving, and the town hall standing on its uphill (-z) side, east of the stairway.
const SQ = { x: SQUARE.x, z: SQUARE.z, ux: 1, uz: 0, hx: SQUARE.hx, hz: SQUARE.hz };
const HALL = { x: SQUARE.x + 8.5, z: SQUARE.z - SQUARE.hz - 4.5, ux: 1, uz: 0, hx: 7, hz: 4.5 };

let made = null;
export function plan() { return made || (made = lay()); }

function lay() {
  const rng = makeRng(8128);
  const items = new Map(); // block -> things to build with it
  const solids = new Map(); // block -> boxes that stop you, or that you can stand on
  const houses = [];
  const feet = []; // footprints nothing else may be built on
  const out = { items, solids, houses, moorings: [], planes: [], spots: [], lamps: [] };

  const add = (x, z, draw) => {
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
    if (!items.has(k)) items.set(k, []);
    items.get(k).push(draw);
  };
  // A box that stops you: centre (x, z), x axis along (ux, uz), half sizes hx and hz, from y0 up to y1.
  const solid = (x, z, ux, uz, hx, hz, y0, y1) => {
    const b = { x, z, ux, uz, hx, hz, y0, y1 };
    const ex = hx * Math.abs(ux) + hz * Math.abs(uz) + 3, ez = hx * Math.abs(uz) + hz * Math.abs(ux) + 3;
    for (let cz = Math.floor((z - ez) / CELL); cz <= Math.floor((z + ez) / CELL); cz++) {
      for (let cx = Math.floor((x - ex) / CELL); cx <= Math.floor((x + ex) / CELL); cx++) {
        const k = key(cx, cz);
        if (!solids.has(k)) solids.set(k, []);
        solids.get(k).push(b);
      }
    }
    return b;
  };

  // Where a lane is s metres along, and which way it runs there.
  const laneAt = (L, s) => {
    const f = clamp(s / STEP, 0, L.n - 1.001), i = f | 0, t = f - i, a = Math.max(0, i - 2), b = Math.min(L.n - 1, i + 3);
    const tx = L.x[b] - L.x[a], tz = L.z[b] - L.z[a], l = Math.hypot(tx, tz);
    return { x: L.x[i] + (L.x[i + 1] - L.x[i]) * t, z: L.z[i] + (L.z[i + 1] - L.z[i]) * t, y: L.y[i] + (L.y[i + 1] - L.y[i]) * t, tx: tx / l, tz: tz / l };
  };

  // Do two footprints overlap? pad < 0 lets them touch.
  const axes = [0, 0, 0, 0, 0, 0, 0, 0];
  const overlap = (a, b, pad) => {
    const dx = b.x - a.x, dz = b.z - a.z, reach = a.hx + a.hz + b.hx + b.hz;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) return false;
    axes[0] = a.ux; axes[1] = a.uz; axes[2] = -a.uz; axes[3] = a.ux; axes[4] = b.ux; axes[5] = b.uz; axes[6] = -b.uz; axes[7] = b.ux;
    for (let k = 0; k < 8; k += 2) {
      const nx = axes[k], nz = axes[k + 1];
      const ra = a.hx * Math.abs(a.ux * nx + a.uz * nz) + a.hz * Math.abs(-a.uz * nx + a.ux * nz);
      const rb = b.hx * Math.abs(b.ux * nx + b.uz * nz) + b.hz * Math.abs(-b.uz * nx + b.ux * nz);
      if (Math.abs(dx * nx + dz * nz) > ra + rb + pad) return false;
    }
    return true;
  };
  const inFoot = (f, x, z, pad) => {
    const dx = x - f.x, dz = z - f.z;
    return Math.abs(dx * f.ux + dz * f.uz) < f.hx + pad && Math.abs(-dx * f.uz + dz * f.ux) < f.hz + pad;
  };
  // Can something with this footprint stand here: on dry ground, clear of the lanes and of everything else?
  const fits = (f, spread = 9) => {
    let lo = Infinity, hi = -Infinity;
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
      const lx = sx * f.hx, lz = sz * f.hz, h = groundY(f.x + lx * f.ux - lz * f.uz, f.z + lx * f.uz + lz * f.ux);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    if (lo < 1 || hi - lo > spread) return false;
    let clear = true;
    lanesNear(f.x, f.z, 15.9, (L, i) => { if (inFoot(f, L.x[i], L.z[i], L.w * 0.45)) clear = false; });
    if (!clear) return false;
    for (const o of feet) if (overlap(f, o, -0.3)) return false;
    f.lo = lo; f.hi = hi;
    return true;
  };

  // --- houses ------------------------------------------------------------------
  const house = (f, y0, o) => {
    const down = clamp(Math.ceil((y0 - f.lo - 0.5) / FLOOR), 0, 3);
    const floors = rng.int(o.floors[0], o.floors[1]);
    const ridge = rng.chance(o.front) ? 'z' : 'x';
    let wall = rng.pick(WALLS);
    const last = houses[houses.length - 1];
    if (last && last.wall === wall) wall = rng.pick(WALLS);
    const h = {
      ...f, y0, down, floors, ridge, yb: Math.min(f.lo, y0 - down * FLOOR) - 0.8,
      rise: (ridge === 'x' ? f.hz : f.hx) * rng.range(0.55, 0.8), wall: scale(wall, rng.range(0.9, 1.05)),
      roof: scale(rng.chance(0.86) ? rng.pick(ROOFS) : SLATE, rng.range(0.85, 1.1)), trim: rng.pick(WOODWORK), shut: rng.chance(0.72) ? rng.pick(WOODWORK) : null,
      door: 0, seed: rng(), chimney: rng.chance(0.7), flowers: rng.chance(0.45) ? rng.pick(FLOWERS) : null, lantern: rng.chance(o.lantern ?? 0.3),
      climber: rng.chance(0.2) ? rng.pick([FLOWERS[0], FLOWERS[4], LEAF[1]]) : null, pots: rng.chance(0.5),
      shop: rng.chance(o.shop) ? rng.pick(['INN', 'CHANDLER', 'TAVERN', 'ICES', 'POST']) : null, awning: rng.chance(0.6) ? rng.pick(STRIPES) : null, row: o.name,
    };
    h.door = rng.int(0, Math.max(1, Math.round((2 * h.hx) / WIN_W)) - 1);
    feet.push(h);
    // A house where the square is goes unbuilt, but only once its numbers are drawn and with its
    // footprint kept, so that every other house stays as it was.
    if (overlap(h, SQ, 0) || overlap(h, HALL, 0)) return h;
    houses.push(h);
    solid(h.x, h.z, h.ux, h.uz, h.hx, h.hz, h.yb, y0 + floors * FLOOR + h.rise * 0.6);
    add(h.x, h.z, (B) => drawHouse(B, h));
    return h;
  };

  // A row of houses along one side of a lane. side: 1 to the right of the way it runs, -1 to the left.
  const row = (L, side, o) => {
    const len = (L.n - 1) * STEP;
    let s = o.from ?? 2;
    while (s < len - 4) {
      const w = rng.range(o.w[0], o.w[1]), dp = rng.range(o.d[0], o.d[1]), at = laneAt(L, s + w / 2);
      const px = -at.tz * side, pz = at.tx * side, off = L.w / 2 + o.back + dp / 2;
      // The front faces the lane: the house's z axis points back at it.
      const f = { x: at.x + px * off, z: at.z + pz * off, ux: -pz, uz: px, hx: w / 2, hz: dp / 2 };
      if (!fits(f)) { s += 2.5; continue; }
      house(f, at.y + 0.05, o);
      s += w + (rng.chance(o.gap) ? rng.range(1.5, 5) : 0.04);
    }
  };

  // --- the big things first, so the houses fit round them -----------------------
  // The fish market: an open hall on the quay.
  {
    const i = nearestOn(FRONT, MARKET.x, MARKET.z), at = laneAt(FRONT, i * STEP);
    const f = { x: MARKET.x, z: MARKET.z, ux: at.tx, uz: at.tz, hx: 10, hz: 5 };
    feet.push(f);
    const y = QUAY;
    solid(f.x - 4.8 * -f.uz, f.z - 4.8 * f.ux, f.ux, f.uz, 10, 0.25, y, y + 4.2); // the back wall
    add(f.x, f.z, (B) => drawMarket(B, f, y));
    out.market = f;
    for (const lx of [-6, 0, 6]) out.spots.push({ kind: 'stand', x: f.x + lx * f.ux - 2.4 * -f.uz, z: f.z + lx * f.uz - 2.4 * f.ux, y, yaw: Math.atan2(-f.uz, f.ux) });
  }
  // The chapel on its knoll, facing the sea.
  {
    const f = { x: CHAPEL.x, z: CHAPEL.z, ux: 1, uz: 0, hx: 4.6, hz: 8 }, y = groundY(f.x, f.z + 10) + 0.1;
    feet.push({ ...f, hz: 11.5, z: f.z + 2.2 });
    solid(f.x, f.z, 1, 0, 4.6, 8, y - 6, y + 9);
    solid(f.x, f.z + 10.3, 1, 0, 2.3, 2.3, y - 6, y + 20);
    add(f.x, f.z, (B) => drawChapel(B, f, y));
    for (const [dx, dz, h] of [[-9, 6, 9], [9, 5, 10], [-10, -6, 8], [10, -8, 9.5], [-8, 14, 7]]) {
      const tx = f.x + dx, tz = f.z + dz;
      add(tx, tz, (B) => cypress(B.S.at(0, 0, 0), tx, groundY(tx, tz), tz, h, makeRng(tx * 31 + tz)));
      feet.push({ x: tx, z: tz, ux: 1, uz: 0, hx: 1, hz: 1 });
    }
    out.chapel = { x: f.x, z: f.z, y };
  }
  // The lighthouse on the headland, and the keeper's cottage beside it.
  {
    const y = groundY(LIGHT.x, LIGHT.z);
    feet.push({ x: LIGHT.x, z: LIGHT.z, ux: 1, uz: 0, hx: 5, hz: 5 });
    solid(LIGHT.x, LIGHT.z, 1, 0, 3.1, 3.1, y - 6, y + 28);
    add(LIGHT.x, LIGHT.z, (B) => drawLighthouse(B, LIGHT.x, y, LIGHT.z));
    out.light = { x: LIGHT.x, y: y + 25.1, z: LIGHT.z };
    const f = { x: LIGHT.x - 4, z: LIGHT.z - 16, ux: 1, uz: 0, hx: 4.2, hz: 3.2 };
    // A lamp by the keeper's door, and a window lit towards the path.
    if (fits(f, 6)) house(f, groundY(f.x, f.z + 3.4) + 0.1, { floors: [1, 1], front: 0, shop: 0, lantern: 1, name: 'light' }).lit = true;
  }

  // --- the rows ------------------------------------------------------------------
  row(FRONT, -1, { name: 'front', w: [5.2, 7.4], d: [9, 11], floors: [3, 4], back: 0.5, gap: 0.05, front: 0.55, shop: 0.55, lantern: 0.5 });
  ROWS.forEach((r, i) => {
    const L = LANES.find((l) => l.id === `row${i + 1}`);
    row(L, -1, { name: L.id, w: [6, 9.4], d: [7, 9], floors: [2, 3], back: 0.3, gap: 0.2, front: 0.22, shop: i ? 0 : 0.12 });
    row(L, 1, { name: L.id, w: [6, 9.4], d: [7, 8.6], floors: [1, 2], back: 0.3, gap: 0.28, front: 0.22, shop: 0 });
  });
  // Named shops: the café on the quay, the bakery up the main steps.
  const nearestHouse = (p, name) => houses.filter((h) => h.row === name).reduce((a, b) => (Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a));
  const cafe = nearestHouse(shore(30, 20), 'front'), bakery = nearestHouse(shore(14, 50), 'row1');
  cafe.shop = 'CAFE'; cafe.awning = STRIPES[0]; cafe.terrace = true;
  bakery.shop = 'BAKERY'; bakery.awning = STRIPES[3];
  out.cafe = cafe; out.bakery = bakery;

  // Beach huts in a row behind the boards.
  {
    const L = LANES.find((l) => l.id === 'beach'), len = (L.n - 1) * STEP;
    for (let s = 74, k = 0; s < len - 6; s += 3.4, k++) {
      if (k % 9 > 5) continue;
      const at = laneAt(L, s), off = L.w / 2 + 0.5 + 1.6, px = at.tz, pz = -at.tx;
      const f = { x: at.x + px * off, z: at.z + pz * off, ux: -pz, uz: px, hx: 1.3, hz: 1.6 };
      if (!fits(f, 3)) continue;
      feet.push(f);
      const y = at.y + 0.1, a = STRIPES[k % STRIPES.length], seed = rng();
      solid(f.x, f.z, f.ux, f.uz, 1.3, 1.6, y - 2, y + 3.4);
      add(f.x, f.z, (B) => drawHut(B, f, y, a, seed));
    }
  }

  // --- the harbour's edge -----------------------------------------------------
  // The quay is built of stone, out over the water, with a kerb along its edge: a
  // row of short straight pieces following the bay.
  const edge = [];
  for (let i = 0; i + 2 < FRONT.n; i += 2) {
    const a = laneAt(FRONT, i * STEP), b = laneAt(FRONT, (i + 2) * STEP), m = laneAt(FRONT, (i + 1) * STEP);
    const tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz), ux = tx / l, uz = tz / l, off = KZ - FRONT.w / 2;
    const x = (a.x + b.x) / 2 - uz * off, z = (a.z + b.z) / 2 + ux * off;
    const atPier = Math.abs(x - PIER.x) < 5, end = i === 0 || i + 4 >= FRONT.n, hl = l / 2 + 0.2;
    edge.push({ x, z, ux, uz, l, i: m });
    solid(x, z, ux, uz, hl, KZ, -4, QTOP);
    if (!atPier) solid(x - uz * (KZ - 0.25), z + ux * (KZ - 0.25), ux, uz, hl, 0.25, -4, QTOP + 0.85);
    add(x, z, (B) => {
      B.at(x, 0, z, ux, uz);
      B.S.box(-hl, -4, -KZ, hl, QTOP, KZ, PAVING, { top: 11, sides: end });
      // Between its neighbours only the wall above the water shows.
      if (!end) B.S.face(-hl, -4, KZ, hl, -4, KZ, hl, QTOP, KZ, -hl, QTOP, KZ, 0, 0, 1, STONE, 0.6, 1, 1, 1, 0, 0, 0);
      if (!atPier) B.S.box(-hl, QTOP, KZ - 0.5, hl, QTOP + 0.85, KZ, STONE);
    });
  }
  // Along it: bollards, lamps, benches, and the fishermen's gear.
  edge.forEach((e, k) => {
    const at = (lx, lz) => [e.x + lx * e.ux - lz * e.uz, e.z + lx * e.uz + lz * e.ux];
    if (k % 3 === 1) add(e.x, e.z, (B) => { B.at(e.x, QTOP, e.z, e.ux, e.uz); B.T.box(-0.18, 0, KZ - 1.2, 0.18, 0.55, KZ - 0.84, IRON); B.T.box(-0.26, 0.55, KZ - 1.28, 0.26, 0.68, KZ - 0.76, IRON, { bottom: true }); });
    if (k % 6 === 3 && Math.abs(e.x - PIER.x) > 5) {
      add(e.x, e.z, (B) => { B.at(e.x, QTOP + 0.85, e.z, e.ux, e.uz); lampPost(B, 0, 0, KZ - 0.25, 3.2); });
      const [lx, lz] = at(0, KZ - 0.25);
      out.lamps.push({ x: lx, z: lz });
    }
    if (k % 8 === 6) add(e.x, e.z, (B) => { B.at(e.x, QTOP, e.z, e.ux, e.uz); bench(B.T, 0, 0, KZ - 1.6); });
    if (k % 4 === 2 && Math.abs(e.x - PIER.x) > 8) {
      // A boat moored below, stern to the wall.
      const [mx, mz] = at(rng.range(-0.6, 0.6), KZ + 4.2);
      out.moorings.push({ x: mx, z: mz, yaw: Math.atan2(-e.ux, -e.uz) + rng.range(-0.12, 0.12), kind: k % 12 === 2 ? 'smack' : 'dinghy', seed: rng() });
    }
  });
  // Gear stacked on the quay: lobster pots, crates, nets, barrels, drying racks.
  for (let k = 0; k < 26; k++) {
    const e = edge[rng.int(2, edge.length - 3)], kind = rng.pick(['pots', 'pots', 'crates', 'nets', 'barrels', 'rack']);
    const lz = rng.range(KZ - 4.6, KZ - 2.2), x = e.x - lz * e.uz, z = e.z + lz * e.ux, seed = rng();
    if (feet.some((f) => inFoot(f, x, z, 2.4)) || Math.abs(x - PIER.x) < 6) continue;
    const f = { x, z, ux: e.ux, uz: e.uz, hx: kind === 'rack' ? 2.2 : 1.1, hz: kind === 'rack' ? 0.3 : 0.8 };
    feet.push(f);
    solid(x, z, e.ux, e.uz, f.hx, f.hz, QUAY, QTOP + (kind === 'nets' ? 0.45 : 1.5));
    add(x, z, (B) => { B.at(x, QTOP, z, e.ux, e.uz); gear(B.T, kind, makeRng(Math.floor(seed * 1e9))); });
    if (kind === 'nets' || kind === 'pots') out.spots.push({ kind: 'cat', x: x + e.ux * 1.6, z: z + e.uz * 1.6, y: QTOP, yaw: seed * 6.28 });
  }
  // Fishermen at the kerb.
  for (const k of [5, 17, 30, 44, 58, 70]) {
    const e = edge[Math.min(edge.length - 1, k)];
    if (!e) continue;
    out.spots.push({ kind: 'angler', x: e.x - (KZ - 1.1) * e.uz, z: e.z + (KZ - 1.1) * e.ux, y: QTOP, yaw: Math.atan2(e.uz, -e.ux) });
  }

  // The café's tables on the quay.
  {
    const c = cafe, zf = c.hz + 1.2;
    for (let k = 0; k < 4; k++) {
      const lx = (k - 1.5) * 2.9, lz = zf + 1.6 + (k % 2) * 2.4, x = c.x + lx * c.ux - lz * c.uz, z = c.z + lx * c.uz + lz * c.ux, col = STRIPES[k % 2 ? 0 : 3];
      add(x, z, (B) => { B.at(x, QTOP, z, c.ux, c.uz); table(B.T, col); });
      solid(x, z, c.ux, c.uz, 0.5, 0.5, QUAY, QUAY + 1);
    }
  }

  // The pier: boards on posts, straight out to sea, with a wider head.
  {
    const x = PIER.x, z0 = edge.reduce((a, e) => (Math.abs(e.x - x) < Math.abs(a.x - x) ? e : a)).z + KZ - 0.4, z1 = z0 + PIER.len;
    out.pier = { x, z0, z1, y: DECK };
    for (let z = z0; z < z1 - 0.1; z += 6) {
      const za = z, zb = Math.min(z1, z + 6), head = zb > z1 - 12.5, hw = head ? 5 : 2.1;
      solid(x, (za + zb) / 2, 1, 0, hw, (zb - za) / 2, DECK - 0.35, DECK);
      add(x, (za + zb) / 2, (B) => {
        B.at(0, 0, 0);
        B.S.box(x - hw, DECK - 0.3, za, x + hw, DECK, zb, WOOD_GREY, { top: -1, bottom: true });
        // The deck's boards run across it.
        B.S.face(x - hw, DECK, zb, x + hw, DECK, zb, x + hw, DECK, za, x - hw, DECK, za, 0, 1, 0, WOOD_GREY, 1, 1, Math.round(hw), Math.round((zb - za) / 0.3), za * 0.013, 6, 0);
        for (const sx of [-1, 1]) B.S.box(x + sx * (hw - 0.3) - 0.16, -5, za + 0.2, x + sx * (hw - 0.3) + 0.16, DECK - 0.3, za + 0.52, WOOD_DARK, { top: -1 });
        // A rail along the west side, lamps every third span.
        if (!head) {
          B.T.box(x - hw, DECK + 0.95, za, x - hw + 0.1, DECK + 1.05, zb, WOOD);
          B.T.box(x - hw, DECK, za, x - hw + 0.1, DECK + 0.95, za + 0.1, WOOD);
        }
        if (Math.round((za - z0) / 6) % 3 === 1) { B.at(0, 0, 0); lampPost(B, x + hw - 0.25, DECK, za + 3, 3); }
      });
      if (Math.round((za - z0) / 6) % 3 === 1) out.lamps.push({ x: x + hw - 0.25, z: za + 3 });
    }
    add(x, z1 - 4, (B) => { B.at(x, DECK, z1 - 5, 1, 0); bench(B.T, -2.6, 0, 3.6); gear(B.T.at(x + 2.8, DECK, z1 - 3, 1, 0), 'crates', makeRng(5)); });
    out.spots.push({ kind: 'angler', x: x + 1.2, z: z1 - 0.7, y: DECK, yaw: Math.PI }, { kind: 'angler', x: x - 3.4, z: z1 - 0.7, y: DECK, yaw: Math.PI }, { kind: 'cat', x: x + 3.9, z: z1 - 6.5, y: DECK, yaw: 1 });
    // Where seaplanes tie up: beside the pier head, and others round the bay.
    out.planes.push({ x: x - 11.5, z: z1 - 7, yaw: Math.PI }, { x: x + 11.5, z: z1 - 8, yaw: Math.PI });
  }

  // The breakwater: a stone arm round the west of the harbour, with a light at its end.
  {
    const pts = [[-170, -16], [-178, 18], [-164, 54], [-128, 82], [-84, 97], [-44, 101]];
    let px = pts[0][0], pz = pts[0][1], n = 0;
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1], len = Math.hypot(dx, dz), steps = Math.ceil(len / 5);
      for (let k = 1; k <= steps; k++, n++) {
        const qx = pts[i - 1][0] + (dx * k) / steps, qz = pts[i - 1][1] + (dz * k) / steps;
        const l = Math.hypot(qx - px, qz - pz), ux = (qx - px) / l, uz = (qz - pz) / l, x = (px + qx) / 2, z = (pz + qz) / 2, seed = rng(), nn = n;
        solid(x, z, ux, uz, l / 2 + 0.3, 3.2, -6, 2.3);
        add(x, z, (B) => {
          B.at(x, 0, z, ux, uz);
          B.S.box(-l / 2 - 0.4, -6, -3.2, l / 2 + 0.4, 2.3, 3.2, STONE_DARK, { top: 11 });
          B.S.box(-l / 2 - 0.4, 2.3, 2.5, l / 2 + 0.4, 3.25, 3.2, STONE); // a wall along the seaward side
          // Rocks tipped along the outside.
          const r = makeRng(Math.floor(seed * 1e9));
          for (let j = 0; j < 3; j++) {
            const s = r.range(0.9, 1.8), rx = r.range(-l / 2, l / 2), rz = 3.2 + r.range(0.2, 2.2);
            B.S.box(rx - s, -3, rz - s, rx + s, r.range(0.2, 1.5), rz + s, scale(STONE_DARK, r.range(0.75, 1.05)));
          }
          if (nn % 4 === 2) lampPost(B, 0, 2.3, -2.6, 3);
        });
        solid(x - uz * 2.85, z + ux * 2.85, ux, uz, l / 2 + 0.3, 0.35, 2, 3.25);
        if (nn % 4 === 2) out.lamps.push({ x: x + uz * 2.6, z: z - ux * 2.6 });
        px = qx; pz = qz;
      }
    }
    const [ex, ez] = pts[pts.length - 1];
    solid(ex, ez, 1, 0, 1.1, 1.1, 2, 8);
    add(ex, ez, (B) => {
      B.at(ex, 2.3, ez, 1, 0);
      B.S.box(-1.1, 0, -1.1, 1.1, 3.4, 1.1, WHITE, { top: -1 });
      B.S.box(-0.9, 3.4, -0.9, 0.9, 4.6, 0.9, RED);
      B.G.box(-0.5, 4.6, -0.5, 0.5, 5.4, 0.5, [0.4, 3.2, 1.2], 2.3);
      spire(B.S, 0.75, 5.4, 0.8, RED);
    });
    out.mole = pts;
    out.spots.push({ kind: 'angler', x: ex - 3.4, z: ez + 0.6, y: 2.3, yaw: 0 }, { kind: 'cat', x: -150, z: 64, y: 2.3, yaw: 2 });
  }

  // More seaplane moorings: off the beach, and by the breakwater.
  { const p = shore(292, -24); out.planes.push({ x: p.x, z: p.z, yaw: -1.9 }); }
  out.planes.push({ x: -112, z: 68, yaw: -2.4 });

  // Boats swinging at buoys out in the harbour.
  for (const [x, z] of [[-70, -30], [-28, 2], [22, -12], [58, 18], [-104, 14], [-18, 46], [76, -22], [-60, 44]]) {
    out.moorings.push({ x, z, yaw: rng.range(0, 6.28), kind: rng.chance(0.4) ? 'smack' : 'dinghy', seed: rng(), buoy: true });
  }
  // Boats drawn up on the beach.
  for (const [cx, d] of [[236, 14], [262, 10], [316, 12], [344, 16]]) {
    const p = shore(cx, d), y = groundY(p.x, p.z), yaw = rng.range(0, 6.28), col = rng.pick(STRIPES);
    add(p.x, p.z, (B) => { B.at(p.x, y, p.z, Math.cos(yaw), -Math.sin(yaw)); B.S.box(-0.8, 0, -2, 0.8, 0.55, 2, col); B.S.box(-0.6, 0.55, -1.7, 0.6, 0.75, 1.7, scale(col, 0.7)); });
    solid(p.x, p.z, Math.cos(yaw), -Math.sin(yaw), 0.8, 2, y - 1, y + 0.75);
  }
  // Parasols on the sand.
  for (let k = 0; k < 9; k++) {
    const p = shore(rng.range(214, 364), rng.range(8, 24)), y = groundY(p.x, p.z), col = rng.pick(STRIPES);
    if (y < 0.5) continue;
    add(p.x, p.z, (B) => { B.at(p.x, y, p.z, 1, 0); B.T.box(-0.04, 0, -0.04, 0.04, 2.1, 0.04, WOOD); B.T.box(-1.2, 2.05, -1.2, 1.2, 2.2, 1.2, col, { bottom: true }); B.T.box(-0.5, 0, 0.7, 0.5, 0.22, 2.3, WHITE); });
  }

  // --- trees ---------------------------------------------------------------------
  for (let k = 0; k < 1500; k++) {
    const x = rng.range(-640, 640), z = rng.range(-620, 300), d = inland(x, z), r = rng();
    if (d < 8) continue;
    const y = groundY(x, z);
    if (y < 2.4) continue;
    const town = d > 30 && d < 226 && x > -210 && x < 215;
    // Thick in the gardens between the rows, in clumps on the hills, sparse on the cliffs and the dunes.
    const want = town ? 0.75 : x < -215 ? (d < 70 ? 0.04 : 0.3) : x > 190 && d < 120 ? 0.25 : 0.42;
    if (r > want) continue;
    let clear = true;
    lanesNear(x, z, 3.6, () => { clear = false; });
    if (!clear || feet.some((f) => inFoot(f, x, z, 1.7))) continue;
    const kind = rng.chance(town ? 0.35 : 0.18) ? 'cypress' : 'tree', size = rng.range(0.8, 1.25) * (x > 190 && d < 120 ? 0.75 : 1), seed = rng();
    if (x < -215 && d < 70) continue; // the cliff top has its own wind-bent pines (below); skipped here, not earlier, so every other tree stays where it was
    if (inFoot(SQ, x, z, 1.5) || inFoot(HALL, x, z, 1.5)) continue; // so has the square, for the same reason
    feet.push({ x, z, ux: 1, uz: 0, hx: 1.1, hz: 1.1 });
    solid(x, z, 1, 0, 0.22, 0.22, y - 1, y + 2.4);
    add(x, z, (B) => {
      const r2 = makeRng(Math.floor(seed * 1e9));
      if (kind === 'cypress') cypress(B.S.at(0, 0, 0), x, y, z, r2.range(6, 10) * size, r2); else tree(B.S.at(0, 0, 0), x, y, z, r2, size);
    });
  }

  // --- the cliff path -------------------------------------------------------------
  // A dry-stone wall along its seaward side, pines bent by the wind, gorse, a few
  // boulders on the grass, and sea stacks standing in the water below the cliff.
  // Its own random numbers, so that nothing laid out after it moves.
  {
    const r = makeRng(616), P = LANES.find((l) => l.id === 'cliff'), len = (P.n - 1) * STEP;
    // side: 1 if the sea is to the right of the way the path runs, -1 if to the left (as in row()).
    const m = laneAt(P, len / 2), side = inland(m.x - m.tz, m.z + m.tx) < inland(m.x + m.tz, m.z - m.tx) ? 1 : -1;
    const seaward = (at) => [-at.tz * side, at.tx * side];

    // The wall: a run of short pieces a metre off the path, each from the ground to a sloping top.
    const gaps = [len * 0.24, len * 0.72], look = len * 0.6; // the lookout, a little past halfway where the path levels out
    let run = [];
    const lay = () => {
      for (let k = 0; k + 1 < run.length; k++) wallPiece(run[k], run[k + 1], k === 0, k + 2 === run.length, r());
      run = [];
    };
    const wallPiece = (a, b, capA, capB, seed) => {
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l;
      const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
      solid(x, z, ux, uz, l / 2, WALL_T, Math.min(a.y, b.y) - 0.6, Math.max(a.y, b.y) + WALL_H);
      feet.push({ x, z, ux, uz, hx: l / 2, hz: WALL_T });
      add(x, z, (B) => { B.at(0, 0, 0); wall(B.S, a, b, capA, capB, seed); });
    };
    for (let s = 6; s < len - 18; s += STEP) {
      if (gaps.some((g) => Math.abs(s - g) < 2) || Math.abs(s - look) < 5) { lay(); continue; }
      const at = laneAt(P, s), [sx, sz] = seaward(at), off = P.w / 2 + 0.9, x = at.x + sx * off, z = at.z + sz * off;
      run.push({ x, z, y: groundY(x, z) });
    }
    lay();

    // The lookout: a paved spot out from the path with a low wall round it, and a bench looking
    // back at the harbour and the town.
    {
      const at = laneAt(P, look), [sx, sz] = seaward(at), off = P.w / 2 + 2.4, y = at.y + 0.08;
      // Its z axis points out to sea.
      const f = { x: at.x + sx * off, z: at.z + sz * off, ux: at.tx * side, uz: at.tz * side, hx: 3.6, hz: 2.4 };
      feet.push(f);
      solid(f.x, f.z, f.ux, f.uz, f.hx, f.hz, y - 5, y);
      // Its low wall, seaward and at the two ends: centre and half sizes in its own frame.
      const parts = [[0, f.hz - 0.3, f.hx, 0.3], [-f.hx + 0.3, 0, 0.3, f.hz], [f.hx - 0.3, 0, 0.3, f.hz]];
      for (const [lx, lz, hx, hz] of parts) solid(f.x + lx * f.ux - lz * f.uz, f.z + lx * f.uz + lz * f.ux, f.ux, f.uz, hx, hz, y, y + 0.7);
      const dx = MARKET.x - f.x, dz = MARKET.z - f.z, l = Math.hypot(dx, dz);
      add(f.x, f.z, (B) => {
        B.at(f.x, y, f.z, f.ux, f.uz);
        B.S.box(-f.hx, -5, -f.hz, f.hx, 0, f.hz, PAVING, { top: 11 });
        for (const [lx, lz, hx, hz] of parts) B.S.box(lx - hx, 0, lz - hz, lx + hx, 0.7, lz + hz, STONE);
        // The bench faces along its own z: turned to look at the fish market across the water.
        B.at(f.x, y, f.z, dz / l, -dx / l);
        bench(B.T, 0, 0, -0.3);
      });
    }

    // Short lantern posts on the landward side, the middle one at the lookout.
    for (const s of [len * 0.2, look + 4, len * 0.85]) {
      const at = laneAt(P, s), [sx, sz] = seaward(at), off = -(P.w / 2 + 0.5), x = at.x + sx * off, z = at.z + sz * off, y = groundY(x, z);
      solid(x, z, 1, 0, 0.12, 0.12, y, y + 2.6);
      add(x, z, (B) => { B.at(x, y, z); lampPost(B, 0, 0, 0, 2.2); });
    }

    // Pines leaning away from the sea, near the path on either side.
    for (const [f, off] of [[0.3, 7], [0.45, -6], [0.66, 9], [0.82, -5]]) {
      const at = laneAt(P, len * f), [sx, sz] = seaward(at), x = at.x + sx * off, z = at.z + sz * off, y = groundY(x, z);
      const h = r.range(6.5, 8.5), seed = r();
      feet.push({ x, z, ux: 1, uz: 0, hx: 1.2, hz: 1.2 });
      solid(x, z, 1, 0, 0.25, 0.25, y - 1, y + 3);
      add(x, z, (B) => { B.at(x, y, z, -sx, -sz); bentPine(B.S, h, makeRng(Math.floor(seed * 1e9))); });
    }
    // Gorse in low clumps, and boulders out on the grass.
    for (let k = 0; k < 40; k++) {
      const rock = k % 4 === 0, at = laneAt(P, r.range(10, len - 20)), [sx, sz] = seaward(at), off = (rock ? r.range(6, 22) : r.range(3, 10)) * (r.chance(0.6) ? 1 : -1);
      const s = rock ? r.range(1.2, 2.2) : r.range(0.7, 1.1), a = r.range(0, 3.14);
      const f = { x: at.x + sx * off, z: at.z + sz * off, ux: Math.cos(a), uz: Math.sin(a), hx: s, hz: s * 0.8 };
      if (!fits(f, rock ? 3 : 1.5)) continue;
      feet.push(f);
      const y = groundY(f.x, f.z), seed = r();
      solid(f.x, f.z, f.ux, f.uz, f.hx, f.hz, y - 1, y + s * (rock ? 1.1 : 0.8));
      add(f.x, f.z, (B) => { if (rock) boulder(B.S, f.x, y, f.z, s, makeRng(Math.floor(seed * 1e9))); else gorse(B.at(f.x, y, f.z, f.ux, f.uz).T, s, makeRng(Math.floor(seed * 1e9))); });
    }

    // Sea stacks off the cliff, foam round their feet.
    for (const [x0, d, h, w] of [[-262, -18, 26, 5.5], [-286, -40, 17, 4.2], [-305, -60, 11, 3.4]]) {
      const p = shore(x0, d), seed = r();
      solid(p.x, p.z, 1, 0, w, w, -6, h);
      add(p.x, p.z, (B) => stack(B.S, p.x, p.z, w, h, makeRng(Math.floor(seed * 1e9))));
    }
  }

  // --- the square -----------------------------------------------------------------
  // Paving on a stone wall where the hill falls away, a fountain, plane trees, three stalls,
  // and the town hall with its clock tower. Laid out in the square's own frame: x along the
  // row, z downhill; the row crosses at z = 0 and the stairway at x = STAIR.
  {
    const y = SQUARE.top, { hx, hz } = SQ, r = makeRng(5150), STAIR = -2.8;
    const sq = (lx, lz) => [SQ.x + lx, SQ.z + lz];
    feet.push(SQ, HALL);
    solid(SQ.x, SQ.z, 1, 0, hx, hz, y - 6, y);
    // A low wall where the square stands above the ground: along the downhill edge either side
    // of the stairway, and down the two ends as far as the row. Centre and half sizes.
    const parapet = [[(-hx + STAIR - 2.7) / 2, hz - 0.3, (hx + STAIR - 2.7) / 2, 0.3], [(hx + STAIR + 2.7) / 2, hz - 0.3, (hx - STAIR - 2.7) / 2, 0.3], [-hx + 0.3, 6.3, 0.3, 3.7], [hx - 0.3, 6.3, 0.3, 3.7]];
    for (const [lx, lz, ax, az] of parapet) solid(...sq(lx, lz), 1, 0, ax, az, y, y + 0.8);
    add(SQ.x, SQ.z, (B) => {
      B.at(SQ.x, y, SQ.z);
      B.S.box(-hx, -6, -hz, hx, 0, hz, STONE, { top: -1 });
      B.S.box(-hx, 0, -hz, hx, 0, hz, PAVING, { top: 11, sides: false });
      for (const [lx, lz, ax, az] of parapet) B.S.box(lx - ax, 0, lz - az, lx + ax, 0.8, lz + az, STONE);
    });
    // The fountain, downhill of the row and east of the stairway.
    {
      const [x, z] = sq(7, 5.6);
      solid(x, z, 1, 0, 2.6, 2.6, y, y + 0.6);
      add(x, z, (B) => fountain(B.S, x, y, z));
    }
    // Plane trees: two west of the stairway below the row, two in front of the town hall.
    for (const [lx, lz] of [[-12, 5.8], [-7.6, 6.6], [1.6, -6.4], [14, -6]]) {
      const [x, z] = sq(lx, lz), seed = r();
      solid(x, z, 1, 0, 0.3, 0.3, y, y + 4);
      add(x, z, (B) => plane(B.S, x, y, z, makeRng(Math.floor(seed * 1e9))));
    }
    // Benches under the trees, and one facing the fountain.
    for (const [lx, lz, ux, uz] of [[-9.8, 8.4, 1, 0], [-9.8, 4, -1, 0], [11.6, 5.6, 0, 1]]) {
      const [x, z] = sq(lx, lz);
      add(x, z, (B) => { B.at(x, y, z, ux, uz); bench(B.T, 0, 0, 0); });
    }
    // Lamps at the head of the stairway and where the row comes in at either end.
    for (const [lx, lz] of [[STAIR - 3.3, 9.2], [STAIR + 3.3, 9.2], [-hx + 0.8, -3], [hx - 0.8, -3]]) {
      const [x, z] = sq(lx, lz);
      solid(x, z, 1, 0, 0.12, 0.12, y, y + 3.6);
      add(x, z, (B) => { B.at(x, y, z); lampPost(B, 0, 0, 0, 3.2); });
    }
    // The stalls, above the row west of the stairway, facing it.
    ['fruit', 'bread', 'flowers'].forEach((kind, k) => {
      const [x, z] = sq(-13 + k * 3, -7), col = STRIPES[[0, 3, 1][k]], seed = r();
      solid(x, z, 1, 0, 1.3, 0.9, y, y + 2.6);
      add(x, z, (B) => { B.at(x, y, z); stall(B.S, B.T, kind, col, makeRng(Math.floor(seed * 1e9))); });
    });
    // The town hall, its front on the square's uphill edge and the clock tower standing out from it.
    {
      const roofCol = ROOFS[1];
      solid(HALL.x, HALL.z, 1, 0, HALL.hx, HALL.hz, y - 5, y + 10);
      solid(HALL.x, HALL.z + HALL.hz, 1, 0, TOWER, TOWER, y - 5, y + 19);
      add(HALL.x, HALL.z, (B) => drawHall(B, HALL, y, roofCol));
    }
    out.square = { x: SQ.x, z: SQ.z, y };
  }

  // Washing hung across the lanes, where houses face each other.
  for (const L of LANES.filter((l) => l.kind === 'lane' && l.id !== 'chapel')) {
    for (let s = rng.range(14, 40); s < (L.n - 1) * STEP - 10; s += rng.range(34, 70)) {
      const at = laneAt(L, s), reach = L.w / 2 + 0.8;
      const sides = [-1, 1].map((sd) => houses.some((h) => inFoot(h, at.x - at.tz * sd * (reach + 1.5), at.z + at.tx * sd * (reach + 1.5), 0)));
      if (!sides[0] || !sides[1]) continue;
      const seed = rng();
      add(at.x, at.z, (B) => { B.at(at.x, at.y + 5.1, at.z, -at.tz, at.tx); washing(B.T, reach, makeRng(Math.floor(seed * 1e9))); });
    }
  }
  // Somewhere for a cat on every stairway, and benches where the lanes look out.
  for (const L of LANES.filter((l) => l.kind === 'stairs')) {
    for (const s of [14, 52, 96]) { const at = laneAt(L, s); out.spots.push({ kind: 'cat', x: at.x - at.tz * (L.w / 2 - 0.4), z: at.z + at.tx * (L.w / 2 - 0.4), y: at.y + 0.2, yaw: s }); }
  }
  return out;
}

function nearestOn(L, x, z) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < L.n; i++) { const d = (L.x[i] - x) ** 2 + (L.z[i] - z) ** 2; if (d < bd) { bd = d; best = i; } }
  return best;
}

// --- how each thing is built ---------------------------------------------------
// B: { S (seen from any distance), T (small things, only drawn close by), G (lights), D (pools of light), at() }.

function drawHouse(B, h) {
  const { S, T, G, D } = B, { hx, hz, y0 } = h;
  const yl = y0 - h.down * FLOOR, y1 = y0 + h.floors * FLOOR, rows = h.down + h.floors;
  const n = Math.max(1, Math.round((2 * hx) / WIN_W)), cw = (2 * hx) / n, door = -hx + (h.door + 0.5) * cw;
  B.at(h.x, 0, h.z, h.ux, h.uz);
  S.box(-hx - 0.1, h.yb, -hz - 0.1, hx + 0.1, yl + 0.45, hz + 0.1, STONE);
  S.box(-hx, yl, -hz, hx, y1, hz, h.wall, { type: 5, seed: h.seed, tint: 0, cw: WIN_W, ch: FLOOR, top: -1 });
  roof(S, hx, hz, y1, h.rise, h.ridge, h.roof, h.wall, h.seed);
  if (h.chimney) {
    const cx = h.ridge === 'x' ? hx * 0.55 : hx * 0.3, cz = h.ridge === 'x' ? -hz * 0.3 : hz * 0.4;
    S.box(cx - 0.38, y1 + h.rise * 0.3, cz - 0.38, cx + 0.38, y1 + h.rise + 0.75, cz + 0.38, h.wall);
    T.box(cx - 0.46, y1 + h.rise + 0.75, cz - 0.46, cx + 0.46, y1 + h.rise + 0.9, cz + 0.46, TERRACOTTA, { bottom: true });
  }
  // The door, a step up to it, and whatever the house keeps beside it.
  S.box(door - 0.56, y0, hz, door + 0.56, y0 + 2.14, hz + 0.09, h.trim);
  T.box(door - 0.72, y0 + 2.14, hz, door + 0.72, y0 + 2.3, hz + 0.14, WHITE, { bottom: true });
  T.box(door - 0.8, y0 - 0.5, hz, door + 0.8, y0 + 0.04, hz + 0.45, STONE);
  T.box(door + 0.3, y0 + 1.0, hz + 0.09, door + 0.38, y0 + 1.1, hz + 0.15, [0.5, 0.42, 0.2]);
  if (h.pots) {
    for (const sx of [-1, 1]) {
      const px = door + sx * 0.95;
      T.box(px - 0.17, y0, hz + 0.1, px + 0.17, y0 + 0.36, hz + 0.44, TERRACOTTA);
      T.box(px - 0.21, y0 + 0.36, hz + 0.06, px + 0.21, y0 + 0.36 + (sx > 0 ? 0.3 : 0.55), hz + 0.48, LEAF[sx > 0 ? 1 : 2]);
    }
  }
  if (h.climber) {
    // Something growing up the wall beside the door.
    const sx = h.door < n / 2 ? 1 : -1, r = makeRng(Math.floor(h.seed * 1e6));
    for (let k = 0; k < 6; k++) {
      const px = door + sx * (0.9 + r.range(0, 1.3)), py = y0 + r.range(0.2, FLOOR * Math.min(2, h.floors) - 0.6), s = r.range(0.35, 0.75);
      T.box(px - s, py - s * 0.7, hz, px + s, py + s * 0.7, hz + 0.2, scale(h.climber, r.range(0.8, 1.1)));
    }
  }
  // Shutters beside the windows, front and back, and boxes of flowers under some.
  for (let r = 0; r < rows; r++) {
    const ya = yl + (r + 0.25) * FLOOR, yb = yl + (r + 0.77) * FLOOR, front = r >= h.down, shopRow = h.shop && r === h.down;
    for (let j = 0; j < n; j++) {
      const c = -hx + (j + 0.5) * cw, isDoor = r === h.down && j === h.door;
      if (h.shut) {
        for (const sd of [-1, 1]) {
          const xa = c + sd * 0.26 * cw, xb = c + sd * 0.41 * cw, x0 = Math.min(xa, xb), x1 = Math.max(xa, xb);
          if (front && !isDoor && !shopRow) T.face(x0, ya, hz + 0.05, x1, ya, hz + 0.05, x1, yb, hz + 0.05, x0, yb, hz + 0.05, 0, 0, 1, h.shut, 0.9, 1, 1, 6, h.seed, 6, 0);
          T.face(x1, ya, -hz - 0.05, x0, ya, -hz - 0.05, x0, yb, -hz - 0.05, x1, yb, -hz - 0.05, 0, 0, -1, h.shut, 0.9, 1, 1, 6, h.seed, 6, 0);
        }
      }
      if (h.flowers && front && !isDoor && !shopRow && (j * 7 + r * 3 + Math.floor(h.seed * 10)) % 3 === 0) {
        T.box(c - 0.24 * cw, ya - 0.3, hz, c + 0.24 * cw, ya - 0.04, hz + 0.3, TERRACOTTA, { bottom: true });
        T.box(c - 0.22 * cw, ya - 0.04, hz + 0.03, c + 0.22 * cw, ya + 0.18, hz + 0.27, h.flowers);
      }
    }
  }
  if (h.shop) {
    // A shop on the ground floor: lit windows, an awning or a board over them, a sign hung out.
    for (let j = 0; j < n; j++) {
      if (j === h.door) continue;
      const c = -hx + (j + 0.5) * cw;
      G.box(c - 0.42 * cw, y0 + 0.6, hz, c + 0.42 * cw, y0 + 2.1, hz + 0.06, scale(WINDOW, 0.5));
      T.box(c - 0.45 * cw, y0 + 0.3, hz, c + 0.45 * cw, y0 + 0.6, hz + 0.12, h.trim, { bottom: true });
    }
    const s = sign(h.shop);
    if (h.awning) {
      awning(T, -hx + 0.25, hx - 0.25, y0 + 2.75, hz, 1.5, h.awning);
      const sx = h.door < n / 2 ? hx - 0.5 : -hx + 0.5;
      T.box(sx - 0.03, y0 + 3.75, hz, sx + 0.03, y0 + 3.81, hz + 1.25, IRON);
      G.quad(sx + 0.04, y0 + 3.4, hz + 0.72, 0, -1, 1.0, 0.5, s.uv, [1, 1, 1], -1);
      G.quad(sx - 0.04, y0 + 3.4, hz + 0.72, 0, 1, 1.0, 0.5, s.uv, [1, 1, 1], -1);
    } else {
      T.box(-1.25, y0 + 2.28, hz, 1.25, y0 + 3.42, hz + 0.08, WOOD_DARK, { bottom: true });
      G.quad(0, y0 + 2.85, hz + 0.1, 1, 0, 2.2, 1.1, s.uv, [1, 1, 1], -1);
    }
    D.pool(h.x - (hz + 2) * h.uz, h.z + (hz + 2) * h.ux, 5.5, scale(WINDOW, 0.14));
  }
  if (h.lantern) {
    const lx = door + (h.door < n / 2 ? 1 : -1) * 1.05;
    T.box(lx - 0.03, y0 + 3.02, hz, lx + 0.03, y0 + 3.08, hz + 0.5, IRON);
    G.box(lx - 0.13, y0 + 2.62, hz + 0.32, lx + 0.13, y0 + 3.0, hz + 0.58, LAMP);
    D.pool(h.x + lx * h.ux - (hz + 1.6) * h.uz, h.z + lx * h.uz + (hz + 1.6) * h.ux, 5, scale(LAMP, 0.13));
  }
  if (h.lit) {
    // One window lit on the ground floor at the +x end, over the middle of its cells.
    const k = Math.max(1, Math.round((2 * hz) / WIN_W)), c = -hz + (Math.floor(k / 2) + 0.5) * ((2 * hz) / k), w = 0.19 * ((2 * hz) / k);
    G.box(hx, y0 + 0.27 * FLOOR, c - w, hx + 0.04, y0 + 0.75 * FLOOR, c + w, WINDOW);
  }
}

function drawHut(B, f, y, col, seed) {
  const { S, T } = B;
  B.at(f.x, 0, f.z, f.ux, f.uz);
  S.box(-1.3, y - 2, -1.6, 1.3, y + 2.3, 1.6, WHITE, { top: -1 });
  roof(S, 1.3, 1.6, y + 2.3, 1.0, 'z', col, WHITE, seed, 0.25);
  // Painted stripes down the front, and a door.
  for (let k = 0; k < 4; k++) T.box(-1.3 + k * 0.74, y, 1.6, -1.3 + k * 0.74 + 0.37, y + 2.3, 1.63, col);
  T.box(-0.45, y, 1.63, 0.45, y + 1.9, 1.67, scale(col, 0.6));
}

function drawMarket(B, f, y) {
  const { S, T, G, D } = B, hx = f.hx, hz = f.hz, eave = y + 4.2, red = ROOFS[0];
  B.at(f.x, 0, f.z, f.ux, f.uz);
  S.box(-hx - 0.4, y - 0.6, -hz - 0.4, hx + 0.4, y + 0.22, hz + 0.4, PAVING, { top: 9 });
  S.box(-hx, y, -hz, hx, eave, -hz + 0.5, CREAM, { top: -1 });
  for (let k = 0; k <= 5; k++) {
    const px = -hx + 0.3 + (k * (2 * hx - 0.6)) / 5;
    S.box(px - 0.2, y, hz - 0.5, px + 0.2, eave, hz - 0.1, WOOD_DARK, { top: -1 });
    if (k === 0 || k === 5) S.box(px - 0.2, y, -0.2, px + 0.2, eave, 0.2, WOOD_DARK, { top: -1 });
  }
  S.box(-hx, eave - 0.3, -hz, hx, eave, hz, WOOD_DARK, { bottom: true });
  roof(S, hx, hz, eave, 2.7, 'x', red, CREAM, 0.4, 0.7);
  // A raised vent along the ridge.
  S.box(-hx * 0.6, eave + 2.2, -0.8, hx * 0.6, eave + 3.0, 0.8, WOOD_DARK, { top: -1 });
  roof(S, hx * 0.6, 0.8, eave + 3.0, 0.6, 'x', red, WOOD_DARK, 0.7, 0.35);
  // Stalls: slabs of ice with the catch laid out, crates beside them.
  for (let k = 0; k < 5; k++) {
    const px = -hx + 2.2 + k * 3.9;
    T.box(px - 1.4, y + 0.22, 0.4, px + 1.4, y + 1.0, 2.2, WOOD);
    T.box(px - 1.3, y + 1.0, 0.5, px + 1.3, y + 1.12, 2.1, ICE);
    for (let j = 0; j < 5; j++) T.box(px - 1.1 + j * 0.46, y + 1.12, 0.7 + (j % 2) * 0.5, px - 0.78 + j * 0.46, y + 1.2, 1.5 + (j % 2) * 0.4, j % 3 ? FISH : paint(0xd88a6a));
    T.box(px - 1.4, y + 0.22, -2.6, px - 0.6, y + 0.7, -1.9, WOOD_GREY);
    T.box(px + 0.2, y + 0.22, -2.9, px + 1.0, y + 1.1, -2.2, WOOD_GREY);
    G.box(px - 0.14, eave - 1.0, 1.2, px + 0.14, eave - 0.62, 1.48, LAMP);
    T.box(px - 0.02, eave - 0.62, 1.32, px + 0.02, eave - 0.3, 1.36, IRON);
  }
  awning(T, -hx + 0.4, hx - 0.4, eave - 0.5, hz, 1.6, STRIPES[1]);
  const s = sign('FISH');
  for (const sx of [-1, 1]) G.quad(sx * (hx + 0.06), eave + 1.15, 0, 0, -sx, 3.4, 1.7, s.uv, [1, 1, 1], -1);
  D.pool(f.x, f.z, 13, scale(LAMP, 0.16), y);
}

function drawChapel(B, f, y) {
  const { S, T, G, D } = B, hx = f.hx, hz = f.hz, eave = y + 6.6, slate = paint(0x5d6878, 0.8);
  B.at(f.x, 0, f.z, 1, 0);
  S.box(-hx - 0.3, y - 6, -hz - 0.3, hx + 0.3, y + 0.5, hz + 0.3, STONE);
  S.box(-hx, y, -hz, hx, eave, hz, WHITE, { top: -1 });
  roof(S, hx, hz, eave, 4.4, 'z', slate, WHITE, 0.2, 0.5);
  // Tall coloured windows down each side.
  for (let k = 0; k < 4; k++) {
    const z = -hz + 2.2 + k * 3.8, col = k % 2 ? [0.45, 0.7, 1.1] : [1.2, 0.72, 0.3];
    for (const sx of [-1, 1]) {
      G.box(sx * hx - 0.04, y + 2.2, z - 0.4, sx * hx + 0.04, y + 5.0, z + 0.4, col);
      T.box(sx * (hx + 0.2) - 0.25, y, z + 1.7, sx * (hx + 0.2) + 0.25, y + 4.6, z + 2.1, WHITE); // buttress
    }
  }
  // The bell tower over the door, with a slate spire and a cross.
  const tz = hz + 2.3, top = y + 13.5;
  S.box(-2.3, y - 6, tz - 2.3, 2.3, top, tz + 2.3, WHITE, { top: -1 });
  S.box(-2.5, top, tz - 2.5, 2.5, top + 0.35, tz + 2.5, STONE, { bottom: true });
  B.at(f.x, 0, f.z + tz, 1, 0);
  spire(S, 2.45, top + 0.35, 6.2, slate, 0.5);
  S.box(-0.07, top + 6.4, -0.07, 0.07, top + 8.1, 0.07, IRON);
  S.box(-0.45, top + 7.4, -0.07, 0.45, top + 7.54, 0.07, IRON);
  for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    // Openings for the bell, dark, with slats.
    const px = nx * 2.31, pz = nz * 2.31, w = 0.8;
    S.box(px - (nz ? w : 0.02), top - 3.4, pz - (nx ? w : 0.02), px + (nz ? w : 0.02), top - 0.9, pz + (nx ? w : 0.02), [0.03, 0.035, 0.04]);
  }
  S.box(-0.85, y, 2.3, 0.85, y + 2.7, 2.42, WOOD_DARK);
  T.box(-1.05, y + 2.7, 2.3, 1.05, y + 2.95, 2.46, STONE, { bottom: true });
  G.box(-0.65, y + 5.6, 2.3, 0.65, y + 6.9, 2.36, [1.3, 0.8, 0.34]);
  G.box(-0.13, y + 3.05, 2.5, 0.13, y + 3.45, 2.76, LAMP);
  T.box(-1.6, y - 0.4, 2.3, 1.6, y + 0.02, 3.4, STONE);
  D.pool(f.x, f.z + tz + 4.5, 7, scale(LAMP, 0.16));
}

function drawLighthouse(B, x, y, z) {
  const { S, T, G } = B, white = WHITE, red = RED;
  // Eight-sided, near enough: each stage is two squares, one turned an eighth.
  const stage = (r, y0, y1, col, top = -1) => {
    for (const [ux, uz] of [[1, 0], [Math.SQRT1_2, Math.SQRT1_2]]) { B.at(x, 0, z, ux, uz); S.box(-r, y0, -r, r, y1, r, col, { top }); }
  };
  stage(4, y - 6, y + 1.2, STONE, 0);
  let at = y + 1.2;
  [[3.0, white], [2.75, red], [2.5, white], [2.25, white]].forEach(([r, col]) => { stage(r, at, at + 5, col); at += 5; });
  stage(2.9, at, at + 0.3, IRON, 0);
  B.at(x, 0, z, 1, 0);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) T.box(sx * 2.7 - 0.05, at + 0.3, sz * 2.7 - 0.05, sx * 2.7 + 0.05, at + 1.3, sz * 2.7 + 0.05, IRON);
  for (const [ax, az, bx, bz] of [[-2.7, -2.7, 2.7, -2.6], [-2.7, 2.6, 2.7, 2.7], [-2.7, -2.7, -2.6, 2.7], [2.6, -2.7, 2.7, 2.7]]) T.box(ax, at + 1.25, az, bx, at + 1.33, bz, IRON);
  stage(1.5, at + 0.3, at + 1.0, white);
  for (const [ux, uz] of [[1, 0], [Math.SQRT1_2, Math.SQRT1_2]]) { B.at(x, 0, z, ux, uz); G.box(-1.3, at + 1.0, -1.3, 1.3, at + 3.4, 1.3, [3.2, 2.8, 1.8]); }
  stage(1.75, at + 3.4, at + 3.7, red, 0);
  B.at(x, 0, z, 1, 0);
  spire(S, 1.6, at + 3.7, 1.7, red);
  S.box(-0.06, at + 5.3, -0.06, 0.06, at + 6.6, 0.06, IRON);
  // A door and two small windows up the tower.
  S.box(-0.6, y + 1.2, 3.0, 0.6, y + 3.3, 3.1, WOODWORK[2]);
  T.box(-1.2, y + 0.2, 3.0, 1.2, y + 1.22, 5.2, STONE);
  for (const wy of [y + 8, y + 14]) S.box(-0.35, wy, 2.74, 0.35, wy + 1.1, 2.8, [0.04, 0.05, 0.07]);
}

// The town hall about f, its front to +z, its floor at y; the clock tower stands half out of the middle of its front.
const HALL_WALL = paint(0xe6c08a), CLOCK = [1.15, 1.05, 0.8], TOWER = 1.9;
function drawHall(B, f, y, roofCol) {
  const { S, T, G, D } = B, { hx, hz } = f, eave = y + 7.3, tz = hz, th = y + 16, cy = th - 1.7;
  B.at(f.x, 0, f.z);
  S.box(-hx - 0.15, y - 5, -hz - 0.15, hx + 0.15, y + 0.5, hz + 0.15, STONE);
  S.box(-hx, y + 0.5, -hz, hx, eave, hz, HALL_WALL, { type: 5, seed: 0.37, tint: 0, cw: 2.4, ch: 3.4, top: -1 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) S.box(sx * hx - 0.3, y + 0.5, sz * hz - 0.3, sx * hx + 0.3, eave, sz * hz + 0.3, STONE, { top: -1 });
  S.box(-hx - 0.3, eave, -hz - 0.3, hx + 0.3, eave + 0.35, hz + 0.3, STONE, { bottom: true });
  roof(S, hx, hz, eave + 0.35, 2.6, 'x', roofCol, HALL_WALL, 0.52, 0.3);
  // The tower: plain walls, a stone band at the eaves and at the top, a clock on three sides, a tiled cap.
  S.box(-TOWER, y - 5, tz - TOWER, TOWER, th, tz + TOWER, CREAM, { top: -1 });
  for (const by of [eave, th]) S.box(-TOWER - 0.15, by, tz - TOWER - 0.15, TOWER + 0.15, by + 0.4, tz + TOWER + 0.15, STONE, { bottom: true });
  for (const [nx, nz] of [[0, 1], [1, 0], [-1, 0]]) {
    const px = nx * TOWER, pz = tz + nz * TOWER, ax = nz ? 0.75 : 0.03, az = nx ? 0.75 : 0.03;
    S.box(px - (nz ? 0.95 : 0.05), cy - 0.95, pz - (nx ? 0.95 : 0.05), px + (nz ? 0.95 : 0.05), cy + 0.95, pz + (nx ? 0.95 : 0.05), STONE);
    G.box(px + nx * 0.06 - ax, cy - 0.75, pz + nz * 0.06 - az, px + nx * 0.06 + ax, cy + 0.75, pz + nz * 0.06 + az, CLOCK);
    // The hands: nine o'clock, the short one out to the left as you face the clock, (-nz, nx).
    const hx0 = px + nx * 0.1, hz0 = pz + nz * 0.1, ex = -nz * 0.45, ez = nx * 0.45;
    T.box(hx0 - (nz ? 0.04 : 0.02), cy, hz0 - (nx ? 0.04 : 0.02), hx0 + (nz ? 0.04 : 0.02), cy + 0.6, hz0 + (nx ? 0.04 : 0.02), IRON);
    T.box(hx0 + Math.min(0, ex) - 0.02, cy - 0.04, hz0 + Math.min(0, ez) - 0.02, hx0 + Math.max(0, ex) + 0.02, cy + 0.04, hz0 + Math.max(0, ez) + 0.02, IRON);
  }
  B.at(f.x, 0, f.z + tz);
  spire(S, TOWER + 0.1, th + 0.4, 2.8, roofCol, 0.6);
  S.box(-0.05, th + 3.2, -0.05, 0.05, th + 4.4, 0.05, IRON);
  // The door at the foot of the tower, steps down to the square, a lamp over it.
  B.at(f.x, 0, f.z);
  S.box(-0.85, y, tz + TOWER, 0.85, y + 3, tz + TOWER + 0.08, WOOD_DARK);
  T.box(-1.1, y + 3, tz + TOWER, 1.1, y + 3.35, tz + TOWER + 0.16, STONE, { bottom: true });
  T.box(-1.4, y - 0.3, tz + TOWER, 1.4, y + 0.1, tz + TOWER + 0.9, STONE);
  G.box(-0.14, y + 3.5, tz + TOWER + 0.1, 0.14, y + 3.9, tz + TOWER + 0.38, LAMP);
  D.pool(f.x, f.z + tz + TOWER + 2.5, 6, scale(LAMP, 0.14));
}

// A fountain at (x, y, z): a round stone basin, and a bowl on a column in the middle.
const WATER = paint(0x4f8fa0, 0.8);
function fountain(S, x, y, z) {
  prism(S, x, z, y - 0.3, y + 0.55, 2.6, 12, STONE);
  prism(S, x, z, y + 0.55, y + 0.57, 2.3, 12, WATER);
  prism(S, x, z, y + 0.55, y + 1.55, 0.3, 6, STONE);
  prism(S, x, z, y + 1.55, y + 1.75, 0.55, 8, STONE);
  prism(S, x, z, y + 1.75, y + 1.95, 0.95, 12, STONE);
  prism(S, x, z, y + 1.95, y + 1.97, 0.8, 12, WATER);
  prism(S, x, z, y + 1.95, y + 2.6, 0.16, 6, STONE);
}

// An upright n-sided prism round (x, z) in the world's frame, r out to the middle of each side,
// from y0 up to y1, with a top.
function prism(S, x, z, y0, y1, r, n, col) {
  S.at(0, 0, 0);
  const R = r / Math.cos(Math.PI / n);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 2 * Math.PI, b = ((k + 1) / n) * 2 * Math.PI, m = (a + b) / 2;
    const ax = x + R * Math.cos(a), az = z + R * Math.sin(a), bx = x + R * Math.cos(b), bz = z + R * Math.sin(b);
    S.face(bx, y0, bz, ax, y0, az, ax, y1, az, bx, y1, bz, Math.cos(m), 0, Math.sin(m), col, 0.78, 1, 1, 1, 0, 0, 0);
    S.face(x, y1, z, bx, y1, bz, ax, y1, az, x, y1, z, 0, 1, 0, col, 1, 1, 1, 1, 0, 0, 0);
  }
}

// A plane tree at (x, y, z): a tall pale trunk and a broad, flat crown that shades the square.
const BARK = paint(0xb4ad92), PLANE = paint(0x6f8f42);
function plane(S, x, y, z, r) {
  S.at(0, 0, 0);
  S.box(x - 0.28, y - 0.6, z - 0.28, x + 0.28, y + 4.4, z + 0.28, BARK, { top: -1 });
  const c = scale(PLANE, r.range(0.85, 1.05));
  S.box(x - 3, y + 4.4, z - 3, x + 3, y + 6.4, z + 3, c, { bottom: true });
  for (let k = 0; k < 3; k++) {
    const s = r.range(1.4, 2), px = x + r.range(-1.6, 1.6), pz = z + r.range(-1.6, 1.6);
    S.box(px - s, y + 6, pz - s, px + s, y + 6 + s * 1.1, pz + s, scale(c, r.range(0.9, 1.12)));
  }
}

// A market stall about the origin, facing +z: a counter with its goods, under a striped canopy.
const FRUIT = [0xe8862a, 0xc83a2a, 0x8ab040, 0xe8c840].map((c) => paint(c, 0.85)), BREAD = paint(0xc8925a, 0.85);
function stall(S, T, kind, col, r) {
  for (const [sx, sz, h] of [[-1.25, -0.8, 2.55], [1.25, -0.8, 2.55], [-1.25, 1.05, 1.9], [1.25, 1.05, 1.9]]) T.box(sx - 0.05, 0, sz - 0.05, sx + 0.05, h, sz + 0.05, WOOD);
  awning(S, -1.4, 1.4, 2.6, -0.95, 2.2, col);
  S.box(-1.2, 0, -0.4, 1.2, 0.85, 0.6, WOOD);
  for (let i = 0; i < 4; i++) {
    const x = -0.9 + i * 0.6;
    if (kind === 'fruit') {
      T.box(x - 0.26, 0.85, -0.3, x + 0.26, 1.05, 0.5, WOOD_GREY);
      T.box(x - 0.22, 1.05, -0.26, x + 0.22, 1.12, 0.46, FRUIT[(i + r.int(0, 3)) % 4]);
    } else if (kind === 'bread') {
      for (let j = 0; j < 3; j++) T.box(x - 0.24, 0.85, -0.25 + j * 0.25, x + 0.2, 0.98, -0.08 + j * 0.25, scale(BREAD, r.range(0.8, 1.1)));
    } else {
      T.box(x - 0.18, 0.85, -0.1, x + 0.18, 1.15, 0.26, IRON);
      T.box(x - 0.24, 1.15, -0.16, x + 0.24, 1.45, 0.32, LEAF[1]);
      T.box(x - 0.2, 1.4, -0.12, x + 0.2, 1.55, 0.28, FLOWERS[(i + r.int(0, 5)) % 6], { bottom: true });
    }
  }
}

function bench(T, x, y, z) {
  T.box(x - 1, y + 0.4, z - 0.25, x + 1, y + 0.48, z + 0.25, WOOD);
  T.box(x - 1, y + 0.48, z - 0.25, x + 1, y + 0.95, z - 0.17, WOOD);
  for (const sx of [-0.85, 0.85]) T.box(x + sx - 0.05, y, z - 0.2, x + sx + 0.05, y + 0.4, z + 0.2, IRON);
}

// A piece of dry-stone wall from a to b ({ x, y, z }, y being the ground there), in the world's
// own frame: two sides and a top that follow the ground, and an end where the run stops.
const WALL_H = 0.85, WALL_T = 0.3; // its height, and half its thickness
function wall(S, a, b, capA, capB, seed) {
  const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz), tx = dx / l, tz = dz / l, nx = -tz * WALL_T, nz = tx * WALL_T;
  const a0 = a.y - 0.6, a1 = a.y + WALL_H, b0 = b.y - 0.6, b1 = b.y + WALL_H, col = scale(STONE, 0.85 + 0.2 * seed), cw = Math.round(l / 0.55);
  S.face(a.x + nx, a0, a.z + nz, b.x + nx, b0, b.z + nz, b.x + nx, b1, b.z + nz, a.x + nx, a1, a.z + nz, -tz, 0, tx, col, 0.78, 1, cw, 3, seed, 6, 0);
  S.face(b.x - nx, b0, b.z - nz, a.x - nx, a0, a.z - nz, a.x - nx, a1, a.z - nz, b.x - nx, b1, b.z - nz, tz, 0, -tx, col, 0.78, 1, cw, 3, seed + 0.3, 6, 0);
  S.face(a.x + nx, a1, a.z + nz, b.x + nx, b1, b.z + nz, b.x - nx, b1, b.z - nz, a.x - nx, a1, a.z - nz, 0, 1, 0, col, 1, 1, 1, 1, 0, 0, 0);
  if (capA) S.face(a.x - nx, a0, a.z - nz, a.x + nx, a0, a.z + nz, a.x + nx, a1, a.z + nz, a.x - nx, a1, a.z - nz, -tx, 0, -tz, col, 0.78, 1, 1, 3, seed, 6, 0);
  if (capB) S.face(b.x + nx, b0, b.z + nz, b.x - nx, b0, b.z - nz, b.x - nx, b1, b.z - nz, b.x + nx, b1, b.z + nz, tx, 0, tz, col, 0.78, 1, 1, 3, seed, 6, 0);
}

// A pine bent by the wind, about the origin, leaning along x: a trunk in two crooked lengths and a
// flat crown blown out to leeward.
const PINE = paint(0x3f5a34);
function bentPine(S, h, r) {
  const x1 = r.range(0.3, 0.6), x2 = x1 + h * r.range(0.22, 0.3), y1 = h * 0.35, y2 = h * 0.7;
  limb(S, 0, -1, x1, y1, 0.26);
  limb(S, x1, y1 - 0.1, x2, y2 + 0.2, 0.2);
  const c = scale(PINE, r.range(0.85, 1.1));
  S.box(x2 - 1.4, y2, -1.7, x2 + 2.8, y2 + 0.9, 1.7, c, { bottom: true });
  S.box(x2 - 0.6, y2 + 0.9, -1.2, x2 + 2.2, y2 + 1.6, 1.2, scale(c, 1.1));
  S.box(x1 - 0.6, h * 0.48, -1.2, x1 + 2.2, h * 0.48 + 0.7, 1.0, scale(c, 0.9), { bottom: true });
}
// A square post w either side of a line from (xa, ya) up to (xb, yb), leaning in x.
function limb(S, xa, ya, xb, yb, w) {
  const k = (xb - xa) / (yb - ya), l = Math.hypot(1, k), nx = 1 / l, ny = -k / l;
  S.face(xa - w, ya, w, xa + w, ya, w, xb + w, yb, w, xb - w, yb, w, 0, 0, 1, WOOD_DARK, 0.78, 1, 1, 1, 0, 0, 0);
  S.face(xa + w, ya, -w, xa - w, ya, -w, xb - w, yb, -w, xb + w, yb, -w, 0, 0, -1, WOOD_DARK, 0.78, 1, 1, 1, 0, 0, 0);
  S.face(xa + w, ya, w, xa + w, ya, -w, xb + w, yb, -w, xb + w, yb, w, nx, ny, 0, WOOD_DARK, 0.78, 1, 1, 1, 0, 0, 0);
  S.face(xa - w, ya, -w, xa - w, ya, w, xb - w, yb, w, xb - w, yb, -w, -nx, -ny, 0, WOOD_DARK, 0.78, 1, 1, 1, 0, 0, 0);
}

// A clump of gorse, s across, about the origin: dark and prickly, yellow on top.
const GORSE = paint(0xe2b420, 0.95);
function gorse(T, s, r) {
  const g = scale(LEAF[2], 0.75);
  T.box(-s, -0.3, -s * 0.8, s, s * 0.5, s * 0.8, g);
  T.box(-s * 0.7, s * 0.5, -s * 0.55, s * 0.6, s * 0.8, s * 0.5, g);
  for (let k = 0; k < 4; k++) {
    const w = r.range(0.25, 0.4), x = r.range(-s * 0.7, s * 0.6 - w), z = r.range(-s * 0.55, s * 0.5 - w);
    T.box(x, s * 0.8, z, x + w, s * 0.8 + 0.14, z + w, GORSE, { bottom: true });
  }
}

// Rock in the world's frame: an eight-sided prism near enough (two squares w across, one
// turned an eighth) round (x, z) from y0 up to y1, the first square turned by a.
function crag(S, x, z, y0, y1, w, col, a, top = 0) {
  for (const t of [a, a + Math.PI / 4]) {
    S.at(x, 0, z, Math.cos(t), Math.sin(t));
    S.box(-w, y0, -w, w, y1, w, col, { top });
  }
}

// A boulder, s across, at (x, y, z): low and rounded, with a smaller stone on its back.
function boulder(S, x, y, z, s, r) {
  const c = scale(ROCK, r.range(0.75, 0.95)), a = r.range(0, 0.8);
  crag(S, x, z, y - 0.6, y + s * 0.75, s, c, a);
  crag(S, x + r.range(-0.3, 0.3) * s, z + r.range(-0.3, 0.3) * s, y + s * 0.5, y + s * 1.05, s * 0.55, scale(c, 1.08), a + 0.3);
}

// A sea stack standing in the water at (px, pz): a column of rock in a few lengths, each a
// little off and wider or narrower than the one below, wet and dark at the foot, grass on
// top, and foam where it meets the sea.
const FOAM = paint(0xf6f8f6, 0.9);
function stack(S, px, pz, w, h, r) {
  const c = scale(ROCK, r.range(0.8, 0.9)), cuts = [-6, 1.2, h * r.range(0.35, 0.5), h * r.range(0.65, 0.8), h];
  let x = 0, z = 0, ww = w * 0.85;
  for (let k = 0; k + 1 < cuts.length; k++) {
    const last = k + 2 === cuts.length;
    crag(S, px + x, pz + z, cuts[k], cuts[k + 1], ww, k ? scale(c, r.range(0.92, 1.08)) : scale(c, 0.6), r.range(0, 0.8), last ? -1 : 0);
    if (last) crag(S, px + x, pz + z, h, h + 0.5, ww * 0.92, scale(PINE, 1.3), 0.2);
    // The foot is worn narrower by the sea; above it each length is w or a little less, then narrower again.
    x += r.range(-0.4, 0.4); z += r.range(-0.4, 0.4); ww = (k ? ww : w) * r.range(0.82, 1.02);
  }
  S.at(px, 0, pz);
  for (let k = 0; k < 12; k++) {
    const t = (k / 12) * 6.28 + r.range(0, 0.4), d = w + r.range(0.4, 1.6), s = r.range(0.9, 1.8);
    S.box(Math.cos(t) * d - s, -0.1, Math.sin(t) * d - s * 0.6, Math.cos(t) * d + s, 0.12, Math.sin(t) * d + s * 0.6, FOAM, { sides: false });
  }
}

function table(T, col) {
  T.box(-0.04, 0, -0.04, 0.04, 2.3, 0.04, IRON);
  T.box(-0.5, 0.7, -0.5, 0.5, 0.76, 0.5, WHITE, { bottom: true });
  T.box(-1.25, 2.2, -1.25, 1.25, 2.34, 1.25, col, { bottom: true });
  T.box(-0.7, 2.34, -0.7, 0.7, 2.5, 0.7, col);
  for (const [sx, sz] of [[-0.9, 0], [0.9, 0]]) {
    T.box(sx - 0.2, 0, sz - 0.2, sx + 0.2, 0.45, sz + 0.2, WOOD);
    T.box(sx + Math.sign(sx) * 0.16, 0.45, sz - 0.2, sx + Math.sign(sx) * 0.2, 0.9, sz + 0.2, WOOD);
  }
}

// The fishermen's gear, about the origin.
function gear(T, kind, r) {
  if (kind === 'pots') {
    // Lobster pots: slatted boxes, stacked.
    const wide = r.int(2, 3);
    for (let i = 0; i < wide; i++) for (let k = 0; k < r.int(1, 3); k++) {
      const x = (i - wide / 2) * 0.86, y = k * 0.5;
      T.box(x, y, -0.3, x + 0.8, y + 0.46, 0.3, scale(WOOD, r.range(0.8, 1.1)), { type: 6, cw: 0.16, ch: 0.12, seed: r(), bottom: k > 0 });
      T.box(x + 0.3, y + 0.46, -0.08, x + 0.5, y + 0.5, 0.08, ROPE);
    }
  } else if (kind === 'crates') {
    for (let i = 0; i < 3; i++) for (let k = 0; k < r.int(1, 2); k++) {
      const x = (i - 1.5) * 0.74 + r.range(-0.04, 0.04), y = k * 0.42;
      T.box(x, y, -0.34, x + 0.7, y + 0.4, 0.34, scale(i % 2 ? WOOD_GREY : STRIPES[1], r.range(0.8, 1.05)), { bottom: k > 0 });
    }
  } else if (kind === 'nets') {
    T.box(-1.0, 0, -0.7, 0.9, 0.3, 0.6, NET);
    T.box(-0.5, 0.3, -0.4, 0.5, 0.48, 0.3, scale(NET, 0.85));
    for (let i = 0; i < 6; i++) { const x = r.range(-0.9, 0.8), z = r.range(-0.6, 0.5); T.box(x, 0.3, z, x + 0.16, 0.44, z + 0.16, i % 2 ? paint(0xe07a30) : WHITE); }
  } else if (kind === 'barrels') {
    for (let i = 0; i < 3; i++) { const x = (i - 1) * 0.72, z = (i % 2) * 0.3; T.box(x - 0.3, 0, z - 0.3, x + 0.3, 0.9, z + 0.3, scale(WOOD_DARK, r.range(0.9, 1.2)), { type: 6, cw: 0.2, ch: 0.3, seed: r() }); }
  } else {
    // A drying rack: two posts, a rail, and a net hung over it.
    for (const sx of [-2, 2]) T.box(sx - 0.06, 0, -0.06, sx + 0.06, 2.1, 0.06, WOOD);
    T.box(-2.1, 2.05, -0.05, 2.1, 2.13, 0.05, WOOD);
    const col = r.chance(0.5) ? NET : NET_RED;
    T.box(-1.8, 0.5, -0.05, 1.7, 2.05, 0.05, col, { type: 6, cw: 0.3, ch: 0.22, seed: r(), bottom: true });
    for (let i = 0; i < 5; i++) T.box(-1.7 + i * 0.8, 0.38, -0.09, -1.54 + i * 0.8, 0.52, 0.09, i % 2 ? paint(0xe07a30) : WHITE);
  }
}

// A line across a lane (along x, from -reach to reach) with the washing on it.
function washing(T, reach, r) {
  T.box(-reach, 0, -0.012, reach, 0.025, 0.012, ROPE);
  const cloth = [WHITE, paint(0xa9cfe0), paint(0xeaa6a0), WHITE, paint(0xf4dd8a), paint(0x9a4a3a)];
  for (let x = -reach + 0.5; x < reach - 0.9;) {
    const w = r.range(0.45, 0.95), h = r.range(0.5, 1.0);
    T.box(x, -h, -0.015, x + w, 0, 0.015, r.pick(cloth), { bottom: true });
    x += w + r.range(0.08, 0.4);
  }
}
