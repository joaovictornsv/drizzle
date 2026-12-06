// The ground the fishing village stands on: where the shore runs, how high the
// land is at every point, and the lanes laid over it. North is up (-z) and the
// sea lies to the south. Heights are metres above the sea.
//
// The shore is one curve, coastZ(x): a bay in the middle, a tall headland to
// the west and a low point to the east. The land rises behind it in one of
// three ways, by how far along the shore you are: cliffs in the west, the town
// on its hillside round the bay, a beach in the east.
import { CELL } from '../config.js';
import { valueNoise } from '../rng.js';

export const SEA = 0;
export const QUAY = 1.8; // the harbour front, above the water
export const NODE = 4; // metres between two height samples
export const N = CELL / NODE; // squares along one side of a block
export const LIMIT = 780; // metres from the middle of the bay a walker or the seaplane may go
export const MID = { x: 0, z: 60 }; // the middle of the bay

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const bump = (x, c, s) => Math.exp(-(((x - c) / s) ** 2));

// --- the shore ---------------------------------------------------------------
const C0 = -2400, CN = 4801; // coastZ is kept as a table, a metre apart
const coast = new Float32Array(CN);
for (let i = 0; i < CN; i++) {
  const x = C0 + i;
  coast[i] = 40 - 120 * bump(x, 0, 190) + 230 * bump(x, -400, 120) + 90 * bump(x, 430, 130) + 12 * (valueNoise(x / 70, 3.1, 11) - 0.5);
}
// z of the shoreline at x.
export function coastZ(x) {
  const f = clamp(x - C0, 0, CN - 1.001), i = f | 0;
  return coast[i] + (coast[i + 1] - coast[i]) * (f - i);
}
const slope = (x) => (coastZ(x + 3) - coastZ(x - 3)) / 6;
// How far inland of the shore a point is; negative out at sea. Near enough, not exact.
export function inland(x, z) {
  return (coastZ(x) - z) / Math.hypot(1, slope(x));
}
// The point d metres inland of where the shore is at x.
export function shore(x, d) {
  const s = slope(x), k = d / Math.hypot(1, s);
  return { x: x + s * k, z: coastZ(x) - k };
}

// Rocks standing in the sea off the two headlands.
const STACKS = [[-462, 322, 15, 17], [-500, 286, 10, 11], [-352, 318, 9, 7], [-428, 352, 7, 5], [478, 176, 11, 8], [506, 150, 7, 5]];
const KNOLL = { ...shore(-14, 236), r: 46, h: 9 }; // the rise the chapel stands on

// How much of each kind of shore there is at x: [cliffs, beach]; the rest is town.
export function kinds(x) {
  const wc = clamp(1 - smooth(-272, -196, x) + 0.8 * smooth(396, 482, x), 0, 1);
  const wb = smooth(172, 238, x) * (1 - smooth(386, 446, x));
  return [wc, Math.min(wb, 1 - wc)];
}

// The land as it would be with nothing built on it.
function wild(x, z) {
  let rock = -14;
  for (const [sx, sz, r, h] of STACKS) {
    const dx = x - sx, dz = z - sz;
    if (Math.abs(dx) < r && Math.abs(dz) < r) rock = Math.max(rock, -14 + (h + 14) * (1 - smooth(r * 0.3, r, Math.hypot(dx, dz))));
  }
  const d = inland(x, z);
  if (d < -110) return rock;
  const [wc, wb] = kinds(x), wt = 1 - wc - wb;
  let h;
  if (d < 0) {
    h = wt * Math.max(-14, -1.4 + d * 0.2) + wb * Math.max(-9, d * 0.05) + wc * Math.max(-14, -3 + d * 0.5);
  } else {
    const town = QUAY + 62 * (1 - Math.exp(-Math.max(0, d - 30) / 150));
    const beach = Math.min(d, 44) * 0.055 + 52 * (1 - Math.exp(-Math.max(0, d - 44) / 170));
    const top = 30 + 13 * valueNoise(x / 110, 7.7, 5);
    const cliff = top * smooth(-1, 11, d) ** 0.8 + 30 * (1 - Math.exp(-Math.max(0, d - 11) / 260));
    h = wt * town + wb * beach + wc * cliff;
    // Rolling ground behind the shore, and higher hills further back.
    h += 6 * (valueNoise(x / 120, z / 120, 21) - 0.5) * smooth(45, 170, d) * (1 - 0.6 * wt);
    h += 0.07 * Math.max(0, d - 270) + 26 * valueNoise(x / 320, z / 320, 33) * smooth(240, 520, d);
    h += KNOLL.h * Math.exp(-((x - KNOLL.x) ** 2 + (z - KNOLL.z) ** 2) / KNOLL.r ** 2);
    h += wc * 2.4 * (valueNoise(x / 13, z / 13, 9) - 0.5) * smooth(3, 18, d);
  }
  return Math.max(h, rock);
}

// --- lanes -------------------------------------------------------------------
// A lane is a line of points two metres apart, each with the height the lane
// has there. kind: quay, lane, stairs, path (earth), boards (the beach walk).
// The ground is levelled across every lane, so they are flat to walk on.
export const STEP = 2;
export const LANES = [];

function lane(id, kind, w, pts) {
  // Points an even distance apart along the line through pts.
  const x = [pts[0].x], z = [pts[0].z];
  let left = STEP;
  for (let i = 1; i < pts.length; i++) {
    let ax = pts[i - 1].x, az = pts[i - 1].z;
    let len = Math.hypot(pts[i].x - ax, pts[i].z - az);
    const ux = (pts[i].x - ax) / len, uz = (pts[i].z - az) / len;
    while (len >= left) {
      ax += ux * left; az += uz * left; len -= left; left = STEP;
      x.push(ax); z.push(az);
    }
    left -= len;
  }
  // soft: metres over which the ground eases from the lane's level back to its own. The quay ends at a wall.
  const L = { id, kind, w, soft: kind === 'quay' ? 2 : 6, n: x.length, x: Float32Array.from(x), z: Float32Array.from(z), y: new Float32Array(x.length), index: LANES.length };
  for (let i = 0; i < L.n; i++) L.y[i] = wild(L.x[i], L.z[i]);
  LANES.push(L);
  return L;
}
// Even out a lane's heights, so it climbs steadily instead of following every bump.
function ease(L, passes = 3, r = 6) {
  const t = new Float32Array(L.n);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < L.n; i++) {
      let s = 0, n = 0;
      for (let k = Math.max(0, i - r); k <= Math.min(L.n - 1, i + r); k++) { s += L.y[k]; n++; }
      t[i] = s / n;
    }
    L.y.set(t);
  }
}
// The point of a lane nearest (x, z).
function nearest(L, x, z) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < L.n; i++) {
    const d = (L.x[i] - x) ** 2 + (L.z[i] - z) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
// Make a lane begin at the height of the lane it leaves from.
function join(L, y) {
  const off = y - L.y[0], n = Math.min(L.n, 14);
  for (let i = 0; i < n; i++) L.y[i] += off * (1 - i / n);
}
const line = (x0, x1, d, step = 5) => {
  const pts = [];
  for (let x = x0; x < x1; x += step) pts.push(shore(x, d));
  pts.push(shore(x1, d));
  return pts;
};

// The quay along the harbour, and five lanes round the hill above it, each
// following the shape of the bay a little higher up.
export const ROWS = [[42, -174, 172, 5.2], [74, -168, 170, 4.6], [106, -150, 158, 4.6], [138, -128, 138, 4.4], [170, -100, 112, 4.4]];
export const FRONT = lane('front', 'quay', 13, line(-160, 158, 7.5));
FRONT.y.fill(QUAY);
const rows = ROWS.map(([d, x0, x1, w], i) => { const L = lane(`row${i + 1}`, 'lane', w, line(x0, x1, d)); ease(L); return L; });
// The square in the middle of the Old Town: one level terrace across the middle row, where
// the main stairway crosses it. Half sizes along x and z (the shore runs along x here).
export const SQUARE = { ...shore(-2, ROWS[2][0]), hx: 15, hz: 10 };
SQUARE.y = rows[2].y[nearest(rows[2], SQUARE.x, SQUARE.z)];
SQUARE.top = SQUARE.y + 0.08; // its paving, laid over the ground
// Stairways straight up the hill from the quay, a landing at every lane they cross.
export const STAIRS = [[-124, 3], [-66, 4], [-4, 4], [58, 4], [122, 3]].map(([x, top], k) => {
  const pts = [], d1 = ROWS[top][0];
  for (let d = 13; d <= d1; d += 3) pts.push(shore(x, d));
  const L = lane(`stairs${k + 1}`, 'stairs', x === -4 ? 5 : 3.4, pts);
  // Height is pinned at the quay and at each lane, with an even flight between.
  const pins = [[0, QUAY]];
  for (let r = 0; r <= top; r++) {
    const at = shore(x, ROWS[r][0]), y = rows[r].y[nearest(rows[r], at.x, at.z)];
    // Across the square the landing is as deep as the square.
    if (r === 2 && Math.abs(at.x - SQUARE.x) < SQUARE.hx) pins.push([nearest(L, at.x, SQUARE.z + SQUARE.hz), y], [nearest(L, at.x, SQUARE.z - SQUARE.hz), y]);
    else pins.push([nearest(L, at.x, at.z), y]);
  }
  pins[pins.length - 1][0] = L.n - 1;
  for (let p = 1; p < pins.length; p++) {
    const [i0, y0] = pins[p - 1], [i1, y1] = pins[p];
    // A flat landing where a lane crosses, then the flight.
    for (let i = i0; i <= i1; i++) L.y[i] = y0 + (y1 - y0) * smooth(i0 + 1.5, i1 - 1.5, i);
  }
  return L;
});
// Up from the top lane to the chapel on its knoll.
export const CHAPEL = shore(-14, 240);
{
  const from = shore(-4, 170);
  const L = lane('chapel', 'lane', 3.6, [from, shore(-34, 190), shore(-40, 212), shore(-20, 226), { x: CHAPEL.x + 4, z: CHAPEL.z + 15 }]);
  ease(L, 2, 4);
  join(L, rows[4].y[nearest(rows[4], from.x, from.z)]);
}
// Along the cliff tops to the lighthouse on the headland.
export const LIGHT = shore(-290, 44);
{
  const from = shore(-174, 42); // the west end of the lowest row
  const L = lane('cliff', 'path', 2.6, [from, shore(-200, 34), shore(-230, 28), shore(-260, 26), { x: LIGHT.x + 9, z: LIGHT.z - 8 }]);
  ease(L, 2, 5);
  join(L, rows[0].y[nearest(rows[0], from.x, from.z)]);
}
// Along the top of the beach.
{
  const L = lane('beach', 'boards', 3, [shore(158, 7.5), shore(176, 16), shore(196, 30), ...line(214, 372, 38, 8)]);
  ease(L, 2, 4);
  join(L, QUAY);
}

// Every lane point, sorted into squares 16 m across, to find the lanes near a spot.
const BIN = 16;
const bins = new Map();
const binKey = (bx, bz) => (bx + 512) * 1024 + bz + 512;
for (const L of LANES) {
  for (let i = 0; i < L.n; i++) {
    const k = binKey(Math.floor(L.x[i] / BIN), Math.floor(L.z[i] / BIN));
    let b = bins.get(k);
    if (!b) bins.set(k, b = []);
    b.push(L.index, i);
  }
}
// visit(lane, index of the point, its distance) for every lane point within r of (x, z); r up to 16.
export function lanesNear(x, z, r, visit) {
  const bx = Math.floor(x / BIN), bz = Math.floor(z / BIN);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const b = bins.get(binKey(bx + dx, bz + dz));
    if (!b) continue;
    for (let k = 0; k < b.length; k += 2) {
      const L = LANES[b[k]], i = b[k + 1], d = Math.hypot(L.x[i] - x, L.z[i] - z);
      if (d <= r) visit(L, i, d);
    }
  }
}

// --- the height of the ground ------------------------------------------------
const near = new Float32Array(64), nearY = new Float32Array(64), nearI = new Int32Array(64);
function height(x, z) {
  const h = wild(x, z);
  // The nearest point of each lane close by pulls the ground to its level.
  near.fill(Infinity, 0, LANES.length);
  let any = false;
  lanesNear(x, z, 15, (L, i, d) => {
    if (d < near[L.index]) { near[L.index] = d; nearI[L.index] = i; any = true; }
  });
  if (!any) return cut(h, x, z);
  for (let k = 0; k < LANES.length; k++) {
    if (near[k] === Infinity) continue;
    // The lane's own height beside this spot: between its two nearest points, not at one of them,
    // so that a stairway is an even slope and not a row of ledges.
    const L = LANES[k], i = nearI[k], j = i + 1 < L.n && (i === 0 || (L.x[i + 1] - x) ** 2 + (L.z[i + 1] - z) ** 2 < (L.x[i - 1] - x) ** 2 + (L.z[i - 1] - z) ** 2) ? i + 1 : i - 1;
    const sx = L.x[j] - L.x[i], sz = L.z[j] - L.z[i], t = clamp(((x - L.x[i]) * sx + (z - L.z[i]) * sz) / (sx * sx + sz * sz), 0, 1);
    nearY[k] = L.y[i] + (L.y[j] - L.y[i]) * t;
    near[k] = Math.hypot(x - L.x[i] - sx * t, z - L.z[i] - sz * t) - L.w / 2 - 0.8;
  }
  let sw = 0, sy = 0, most = 0;
  for (let k = 0; k < LANES.length; k++) {
    if (near[k] >= LANES[k].soft) continue;
    const w = 1 - smooth(0, LANES[k].soft, near[k]);
    sw += w * w; sy += w * w * nearY[k];
    if (w > most) most = w;
  }
  return cut(sw ? h + (sy / sw - h) * most : h, x, z);
}
// The hill is cut down to the square's level, a height sample (NODE) past its edge so that
// no slope of the ground crosses its paving, then eases back to its own. It is never raised:
// downhill the square stands on its own wall.
function cut(h, x, z) {
  if (h <= SQUARE.y) return h;
  const d = Math.max(Math.abs(x - SQUARE.x) - SQUARE.hx, Math.abs(z - SQUARE.z) - SQUARE.hz);
  return SQUARE.y + (h - SQUARE.y) * smooth(NODE, NODE + 6, d);
}

// Heights are worked out a block at a time, when first asked for, and kept.
const SPAN = 30; // blocks from the middle, each way, that have ground at all
const tiles = new Array(4 * SPAN * SPAN).fill(null);
function tile(cx, cz) {
  if (cx < -SPAN || cz < -SPAN || cx >= SPAN || cz >= SPAN) return null;
  const k = (cz + SPAN) * 2 * SPAN + cx + SPAN;
  if (tiles[k]) return tiles[k];
  const t = tiles[k] = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) t[j * (N + 1) + i] = height(cx * CELL + i * NODE, cz * CELL + j * NODE);
  return t;
}
// The heights of block (cx, cz): (N + 1) x (N + 1) samples, a row at a time. Null far out at sea.
export const heights = tile;

// Is block (cx, cz) nothing but deep water? Told from a few points, without working its
// heights out: well beyond where the sea bed stops falling, and clear of the rocks.
export function openSea(cx, cz) {
  if (cx < -SPAN || cz < -SPAN || cx >= SPAN || cz >= SPAN) return true;
  const x0 = cx * CELL, z0 = cz * CELL;
  for (const [sx, sz, r] of STACKS) if (sx + r > x0 && sx - r < x0 + CELL && sz + r > z0 && sz - r < z0 + CELL) return false;
  for (let j = 0; j <= 2; j++) for (let i = 0; i <= 2; i++) if (inland(x0 + i * CELL / 2, z0 + j * CELL / 2) > -200) return false;
  return true;
}

// Height at one sample; gx, gz count samples from the origin.
export function nodeY(gx, gz) {
  const cx = Math.floor(gx / N), cz = Math.floor(gz / N), t = tile(cx, cz);
  return t ? t[(gz - cz * N) * (N + 1) + gx - cx * N] : -14;
}

// The same, without working out a whole block's heights for the sake of one sample: the slope
// at the edge of a block needs one sample from the block beside it, which may not be there yet.
export function edgeY(gx, gz) {
  const cx = Math.floor(gx / N), cz = Math.floor(gz / N);
  if (cx < -SPAN || cz < -SPAN || cx >= SPAN || cz >= SPAN) return -14;
  const t = tiles[(cz + SPAN) * 2 * SPAN + cx + SPAN];
  return t ? t[(gz - cz * N) * (N + 1) + gx - cx * N] : Math.fround(height(gx * NODE, gz * NODE)); // rounded as a kept one is
}

// Height of the ground at any point: on the same triangles the ground is drawn with.
export function groundY(x, z) {
  const fx = x / NODE, fz = z / NODE, gx = Math.floor(fx), gz = Math.floor(fz);
  const cx = Math.floor(gx / N), cz = Math.floor(gz / N), t = tile(cx, cz);
  if (!t) return -14;
  const k = (gz - cz * N) * (N + 1) + gx - cx * N, u = fx - gx, v = fz - gz;
  const a = t[k], b = t[k + 1], c = t[k + N + 1], d = t[k + N + 2];
  return v >= u ? a + (d - c) * u + (c - a) * v : a + (b - a) * u + (d - b) * v;
}

// --- places ------------------------------------------------------------------
export const DISTRICTS = {
  harbour: { name: 'The Harbour', note: 'quay and boats', color: '#6fb6c8' },
  town: { name: 'Old Town', note: 'on the hill', color: '#e8a878' },
  cliffs: { name: 'The Cliffs', note: 'west headland', color: '#a8a290' },
  beach: { name: 'The Beach', note: 'sand and huts', color: '#e8d6a0' },
  hills: { name: 'The Heights', note: 'open hillside', color: '#8fae6a' },
  bay: { name: 'Gull Bay', note: 'open water', color: '#143a52' },
};
export const PIER = { ...shore(118, 0), len: 126 }; // where the pier leaves the quay; it runs straight out to sea
export const MARKET = shore(-92, 20);
export const LANDMARKS = [
  { id: 'lighthouse', name: 'Gull Point Light', x: LIGHT.x, z: LIGHT.z, r: 34 },
  { id: 'pier', name: 'The Long Pier', x: PIER.x, z: PIER.z + PIER.len * 0.6, r: 46 },
  { id: 'chapel', name: 'Sailors\' Chapel', x: CHAPEL.x, z: CHAPEL.z, r: 26 },
  { id: 'market', name: 'Fish Market', x: MARKET.x, z: MARKET.z, r: 17 },
  { id: 'square', name: 'Town Square', x: SQUARE.x, z: SQUARE.z, r: 16 },
];

// Which district a point is in. The Old Town is a rounded dome over its rows of
// houses and the chapel, between where the shore turns to cliffs and to beach
// (kinds), so on the map it has soft edges like the land around it. It stops
// short of the sand, so the beach walk goes from the harbour to the beach.
export function districtAt(x, z) {
  const d = inland(x, z);
  if (d < -1) return x > -190 && x < 150 && z < 104 ? 'harbour' : 'bay';
  const sand = d < 50 && kinds(x)[1] > 0.5; // the beach walk by the shore
  if (!sand && Math.abs((x - 4) / 228) ** 3 + (Math.max(0, d - 30) / 232) ** 3 < 1) return d < 30 ? 'harbour' : 'town';
  if (x < 0) return d < 150 ? 'cliffs' : 'hills';
  return d < 110 ? 'beach' : 'hills';
}
