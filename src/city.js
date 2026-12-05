import * as THREE from 'three';
import { CELL, HS, SLAB_H, VIEW_R, WORLD_SEED, WATER_Y } from './config.js';
import { hash2i, makeRng } from './rng.js';
import { SolidBuilder, GlowBuilder, DecalBuilder, lin, scale } from './geo.js';
import { SIGN_H, SIGN_V, WHITE_UV } from './materials.js';
import { cell, cellAt, coreDepth, isLand, landmarkAt, DISTRICTS } from './map.js';

const B0 = HS, B1 = CELL - HS; // block extent inside a chunk (local coords)

const ASPHALT = lin(0x23252c);
const GRASS = lin(0x2c4a3a);
const WOOD = lin(0x4a3628);
const METAL = lin(0x30343c);
const CHASSIS = lin(0x18181c);
const GLASS = lin(0x26323c);
// Window cell size in metres for each facade type.
const CELLS = { 1: [2.2, 3.2], 2: [4.0, 3.4], 3: [2.4, 3.3], 4: [1.4, 1.6] };
const SLAB_RECT = [B0, B0, B1, B1];

const STONE = lin(0x5a5c62);
const WATER = lin(0x0c1a26);
const RED_LIGHT = [4, 0.15, 0.12];
const QUAY_H = 0.62; // sea wall: too high to step over, low enough to see the bay

// What sets the districts apart. Pairs are [facing a street, facing an alley].
//   shop/blade: chance of a shopfront / hanging sign per wall; board: share of shopfronts with a sign
//   roof: chance of a sign on a roof; lit: how brightly signs glow (neon downtown, lit shop boards in the residential districts)
//   billboard: chance of a big wall sign; neon: [corner strips, top band]
//   plaza: chance a lot is left open; strings: chance of lanterns over a street
const STYLE = {
  centre: { types: [2, 2, 3, 3, 1], shop: [0.7, 0.2], board: 0.7, roof: 0.2, lit: 1, blade: [0.4, 0.15], billboard: 0.7, neon: [0.4, 0.3], plaza: 0.05, vending: 0.15, pad: 0.3, strings: 0.05 },
  night: { types: [1, 1, 4, 2, 1], shop: [0.92, 0.45], board: 0.7, roof: 0.2, lit: 1, blade: [0.8, 0.4], billboard: 0.55, neon: [0.45, 0.25], plaza: 0.16, vending: 0.35, pad: 0.15, strings: 0.85 },
  res: { types: [1, 1, 4, 1], shop: [0.35, 0.08], board: 0.4, roof: 0.07, lit: 0.6, blade: [0.08, 0.03], billboard: 0, neon: [0.05, 0.03], plaza: 0.22, vending: 0.12, pad: 0.1, strings: 0.25 },
};

// What each district is painted with, by its letter on the map. The differences are
// meant to be gentle: one city in the rain, where you can still tell which part you are in.
// Each list is picked from as a block is built, so the colours end up in the block's
// vertices and cost nothing afterwards.
//   walls, pave: buildings (sheds, in the working districts) and the pavement slab
//   tints: window light, one per building (WINDOW in materials.js)
//   zone: the street light that washes over the lowest storeys (SPILL in materials.js)
//   neon: strips, bands and vending machines; shop: lit shopfronts; awning: over them
//   signH, signV: the words on the signs here; signs: the colours they are lit in
//   lamps: street lamps (the first, or any of them in the old town) and the lights in trees
//   flood: floodlights in the working districts (optional, falls back to the street lamp)
//   lantern: strings over the street and round stalls; foliage: trees; boxes: containers
//   style: this district's own share of what STYLE gives its kind
const hex = (...list) => list.map(lin);
const PLAIN = {
  zone: 0, pave: lin(0x4a4c55), tints: [0, 0, 0, 0, 1],
  walls: hex(0x6a5548, 0x73604f, 0x5c4f58, 0x6a6258, 0x7a6a5a, 0x4f4640, 0x5f5a50),
  neon: hex(0xff2a6d, 0x05d9e8, 0xffd319, 0xff7a1a, 0xb967ff, 0x01ffc3, 0xff4d6d, 0x6aa8ff),
  shop: hex(0xffc98a, 0xffe2b0, 0x9fe8ff, 0xff9ad0, 0xb8ffe0, 0xffb060),
  awning: hex(0x8a2f3a, 0x2f5a6a, 0x6a5a2a, 0x3a3a6a, 0x2f6a4a, 0x7a4a2a),
  signH: Object.keys(SIGN_H), signV: Object.keys(SIGN_V),
  signs: hex(0xff2a6d, 0x05d9e8, 0xffd319, 0xff7a1a, 0xb967ff, 0x01ffc3, 0xff4d6d, 0xe8f6ff),
  lamps: hex(0xffb469, 0xffc890, 0x8fe6ff, 0xff8fc8),
  lantern: hex(0xff4a1a, 0xff7a2a, 0xffc040, 0xff3a6a, 0x40e0d0),
  foliage: hex(0xd9709a, 0xe89ab8, 0xf0a8c8, 0xd9709a, 0x3d7a5a),
  boxes: hex(0x8a3a2a, 0x2a4a7a, 0x2f6a4a, 0xb08a2a, 0x9a9aa0, 0x7a3a5a),
};
const PALETTE = {
  // Downtown: cool steel and glass under cyan and white light. The most neon.
  C: {
    zone: 1, pave: lin(0x464b58), tints: [1, 1, 2, 1, 1],
    walls: hex(0x2f3542, 0x39404f, 0x44505a, 0x3d4a55, 0x4a5266, 0x565a66),
    neon: hex(0x05d9e8, 0x6aa8ff, 0x01ffc3, 0xe8f6ff, 0xb967ff, 0x05d9e8),
    shop: hex(0x9fe8ff, 0xe8f6ff, 0xb8ffe0, 0xbfd0ff),
    awning: hex(0x2f5a6a, 0x3a3a6a, 0x2f4a5c, 0x464a5c),
    signH: ['HOTEL', 'KARAOKE', 'SYNTH', 'ARCADE', 'NOODLES'], signV: ['BAR', 'KOI', 'HOTEL', 'NEON', 'RAMEN', 'TEA', '24H', 'OPEN'],
    signs: hex(0x05d9e8, 0xb967ff, 0x01ffc3, 0xe8f6ff),
    lamps: hex(0x8fe6ff, 0xe8f6ff, 0xb8c8ff),
    lantern: hex(0x40e0d0, 0x8fe6ff, 0xe8f6ff),
    foliage: hex(0x2f6b5a, 0x3d7a6a, 0x356a72),
  },
  // Lantern Quarter: warm reds and pinks, lantern light. As colourful, but never cyan.
  N: {
    zone: 2, pave: lin(0x544a50), tints: [0, 3, 0, 3, 0],
    walls: hex(0x5c3f48, 0x6a4a4e, 0x4f3a44, 0x704c46, 0x5a4650, 0x47343e, 0x7a5552, 0x4a4048, 0x66504a, 0x55404a),
    neon: hex(0xff2a6d, 0xff7a1a, 0xffd319, 0xff4d6d, 0xff5a9a, 0xff9a3a),
    shop: hex(0xffc98a, 0xffb060, 0xff9ad0, 0xffe2b0, 0xff9a70),
    awning: hex(0x8a2f3a, 0x7a4a2a, 0x8a3a52, 0x6a5a2a, 0x7a2f2f),
    signH: ['NOODLES', 'SYNTH', 'DINER', 'ARCADE', 'KARAOKE'], signV: ['SUSHI', 'SAUNA', 'ZEN', 'JAZZ', 'DATA', 'CAFE', 'TAXI'],
    signs: hex(0xff2a6d, 0xff4d6d, 0xff7a1a, 0xffd319),
    lamps: hex(0xffb469, 0xffc890, 0xff9a5a, 0xff8fa8),
    lantern: hex(0xff4a1a, 0xff7a2a, 0xffc040, 0xff3a6a, 0xff6a4a),
    foliage: hex(0xd9709a, 0xe89ab8, 0xc9a04a, 0x3d7a5a, 0xd9709a),
  },
  // Misty Hollow: sage and blue-grey, soft white light.
  R: {
    zone: 3, pave: lin(0x4a5350), tints: [4, 4, 4, 4, 1],
    walls: hex(0x65766a, 0x728274, 0x5c6c7a, 0x6a7a88, 0x566660, 0x7a8a82, 0x60727e),
    neon: hex(0xbfe8e0, 0xd8ecff, 0xa8e0c8),
    shop: hex(0xf2f0e2, 0xe2f0f6, 0xd8f0e2),
    awning: hex(0x4a6a5a, 0x4a5a6a, 0x5a6a5c, 0x3f5a52),
    signH: ['TEA ROOM', 'BOOKS', 'FLORIST', 'BAKERY', 'TAILOR', 'VIDEO'], signV: ['TEA', 'BOOKS', 'CAFE', 'OPEN'],
    signs: hex(0xe8f6ff, 0x01ffc3, 0xf2e6c8, 0xf0b8c8, 0x9fd0ff, 0xa8e8b0),
    lamps: hex(0xdce8f0, 0xf0f0e2, 0xc8e8e0),
    lantern: hex(0xf0f0e0, 0xc8f0e0, 0xd8e8f8),
    foliage: hex(0x3d6a52, 0x4a7a5e, 0x35604e, 0x5a8068, 0x2f6b5a),
  },
  // Dawnside: peach and apricot, warm yellow light.
  E: {
    zone: 4, pave: lin(0x5c5148), tints: [5, 5, 5, 5, 0],
    walls: hex(0xa88478, 0xb48e7e, 0x9e7a70, 0xb89684, 0xa07e6e, 0xbc9a88, 0x987468),
    neon: hex(0xffc070, 0xffa070, 0xffd890),
    shop: hex(0xffc98a, 0xffe2b0, 0xffd090),
    awning: hex(0x9a5a3a, 0x9a7a3a, 0x8a4a3a, 0xa0683a),
    signH: ['BAKERY', 'DINER', 'LAUNDRY', 'PIZZA', 'GROCER', 'BARBER'], signV: ['CAFE', 'PIZZA', 'OPEN', '24H'],
    signs: hex(0xffd319, 0xff7a1a, 0xffc070, 0xff9a7a, 0xfff0c0, 0xff8fa8),
    lamps: hex(0xffc078, 0xffd890, 0xffb469),
    lantern: hex(0xffc040, 0xff9a4a, 0xffd890),
    foliage: hex(0xd9a04a, 0xe0b060, 0xd98a5a, 0x6a8a4a, 0xe8a888),
  },
  // Stillwater: pale stone and grey-teal, cool soft lamps. Almost no neon.
  S: {
    zone: 5, pave: lin(0x4c5657), tints: [0, 0, 0, 6, 0],
    walls: hex(0xa8a8a2, 0x9c9d98, 0x5f7a7a, 0xb2b1aa, 0x949693, 0x6a8482, 0xa2a29c),
    neon: hex(0xa8e0e0, 0xc8e8f0),
    shop: hex(0xffe2b0, 0xc8ece8, 0xe8f0e8),
    awning: hex(0x3a6a6a, 0x5a6a6a, 0x2f5a6a, 0x4a6260),
    signH: ['CLINIC', 'PHARMACY', 'BOOKS', 'TEA ROOM', 'GROCER', 'TAILOR'], signV: ['TEA', 'BOOKS', 'OPEN', 'CAFE'],
    signs: hex(0xe8f6ff, 0x05d9e8, 0xa8e0e0, 0xc8f0d8, 0xb8c8ff, 0xffe2b0),
    lamps: hex(0xa8dcd8, 0xc8ece8, 0xe8f0e8),
    lantern: hex(0xa8e8e0, 0xe8f0e8, 0xc8e0f0),
    foliage: hex(0x4a7a78, 0x5a8a80, 0x3d6a6a, 0x6a9088, 0x7aa098),
    style: { neon: [0.02, 0.01], blade: [0.05, 0.02], vending: 0.06 },
  },
  // Foundry District: concrete and dark brick, rust on one building in four, soft amber
  // street lamps and cold white floodlights.
  I: {
    zone: 6, pave: lin(0x4a4a48),
    walls: hex(0x5c5b57, 0x4a4946, 0x66645f, 0x3e3d3a, 0x4e4440, 0x443c38, 0x6a4c3a, 0x5e4638),
    lamps: hex(0xf0c08a), flood: lin(0xe6ecf2),
    boxes: hex(0x7a4a34, 0x4a6a6a, 0x4a5a72, 0x6a6a68, 0x8a6a3e, 0x56706a),
  },
  // Old Docks: navy and steel, faded containers, cold white floodlights.
  H: {
    zone: 7, pave: lin(0x444a55),
    walls: hex(0x323c50, 0x3a4658, 0x4a5462, 0x5a6470, 0x2c3444),
    lamps: hex(0xd8e4ff),
    boxes: hex(0x805a54, 0x485a74, 0x56705f, 0x94865c, 0x8e8e94, 0x705868),
  },
};
// How a district is built and what with: its kind's style, its own palette over it.
const LOOK = {};
for (const [letter, d] of Object.entries(DISTRICTS)) {
  const pal = { ...PLAIN, ...PALETTE[letter] };
  LOOK[letter] = { ...pal, st: { ...(STYLE[d.kind] || STYLE.res), ...pal.style } };
}
// A sign for this block: a word from the district's list that the block does not show
// yet, while any are left, lit in one of the district's sign colours.
function pickSign(B, atlas, words) {
  const free = words.filter((w) => !B.used.has(w));
  const word = B.rng.pick(free.length ? free : words);
  B.used.add(word);
  return { uv: atlas[word], col: scale(B.rng.pick(B.pal.signs), B.st.lit) };
}
const signH = (B) => pickSign(B, SIGN_H, B.pal.signH);
const signV = (B) => pickSign(B, SIGN_V, B.pal.signV);

// Typical building height by district letter; the centre uses its depth instead.
const HEIGHT = { N: 42, R: 22, E: 32, S: 16 };
const CORE_HEIGHT = [0, 75, 120, 170];

// A wall of the footprint, seen from outside: (ox,oz) is its left end, t runs
// along it to the right, n points away from the building.
function frame(x0, z0, x1, z1, f) {
  switch (f) {
    case 0: return { ox: x1, oz: z1, tx: 0, tz: -1, nx: 1, nz: 0, w: z1 - z0, street: B1 - x1 };
    case 1: return { ox: x0, oz: z0, tx: 0, tz: 1, nx: -1, nz: 0, w: z1 - z0, street: x0 - B0 };
    case 2: return { ox: x0, oz: z1, tx: 1, tz: 0, nx: 0, nz: 1, w: x1 - x0, street: B1 - z1 };
    default: return { ox: x1, oz: z0, tx: -1, tz: 0, nx: 0, nz: -1, w: x1 - x0, street: z0 - B0 };
  }
}
const fx = (fr, u, o) => fr.ox + fr.tx * u + fr.nx * o;
const fz = (fr, u, o) => fr.oz + fr.tz * u + fr.nz * o;
// Axis-aligned rect covering u0..u1 along the wall and o0..o1 out from it.
function frect(fr, u0, u1, o0, o1) {
  const ax = fx(fr, u0, o0), az = fz(fr, u0, o0), bx = fx(fr, u1, o1), bz = fz(fr, u1, o1);
  return [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)];
}

function solidOn(S, fr, u0, u1, y0, y1, o0, o1, col, opts) {
  const r = frect(fr, u0, u1, o0, o1);
  S.box(r[0], y0, r[1], r[2], y1, r[3], col, opts);
}
function glowOn(G, fr, u0, u1, y0, y1, o0, o1, col, fxv) {
  const r = frect(fr, u0, u1, o0, o1);
  G.box(r[0], y0, r[1], r[2], y1, r[3], col, fxv);
}
function decalOn(D, fr, u0, u1, o0, o1, y, col, clip) {
  const r = frect(fr, u0, u1, o0, o1);
  D.rect(r[0], r[1], r[2], r[3], y, col, clip);
}

// Sign mounted flat on a wall.
function wallSign(B, fr, u, y, w, h, sign, gain, flicker) {
  const { S, G } = B;
  solidOn(S, fr, u - w / 2 - 0.25, u + w / 2 + 0.25, y - h / 2 - 0.25, y + h / 2 + 0.25, 0, 0.2, METAL, { bottom: true });
  G.quad(fx(fr, u, 0.26), y, fz(fr, u, 0.26), fr.tx, fr.tz, w, h, sign.uv, scale(sign.col, gain), flicker);
}

// Vertical sign sticking out of a wall, readable from both directions.
function bladeSign(B, fr, u, y, h, sign, flicker) {
  const { S, G } = B;
  const w = h / 4, o = 0.4 + w / 2;
  solidOn(S, fr, u - 0.07, u + 0.07, y - h / 2 - 0.15, y + h / 2 + 0.15, 0, 0.5 + w, METAL, { bottom: true });
  const g = scale(sign.col, 1.2);
  // Faces n x up and -n x up, i.e. the two directions along the wall.
  G.quad(fx(fr, u + 0.09, o), y, fz(fr, u + 0.09, o), -fr.nx, -fr.nz, w, h, sign.uv, g, flicker);
  G.quad(fx(fr, u - 0.09, o), y, fz(fr, u - 0.09, o), fr.nx, fr.nz, w, h, sign.uv, g, flicker);
}

function lamp(B, x, z, dx, dz, baseY, col) {
  const { S, G, D } = B;
  S.box(x - 0.12, baseY, z - 0.12, x + 0.12, baseY + 5.6, z + 0.12, METAL);
  const hx = x + dx * 1.7, hz = z + dz * 1.7;
  S.box(Math.min(x, hx) - 0.1, baseY + 5.4, Math.min(z, hz) - 0.1, Math.max(x, hx) + 0.1, baseY + 5.6, Math.max(z, hz) + 0.1, METAL, { bottom: true });
  G.box(hx - 0.4, baseY + 5.2, hz - 0.4, hx + 0.4, baseY + 5.4, hz + 0.4, scale(col, 1.8));
  D.rect(hx - 8, hz - 8, hx + 8, hz + 8, 0.05, scale(col, 0.42));
  D.rect(hx - 6, hz - 6, hx + 6, hz + 6, SLAB_H + 0.05, scale(col, 0.3), SLAB_RECT);
}

function tree(B, x, z, baseY) {
  const { S, G, rng } = B;
  const th = rng.range(2.4, 4);
  S.box(x - 0.25, baseY, z - 0.25, x + 0.25, baseY + th, z + 0.25, WOOD);
  const fol = scale(rng.pick(B.pal.foliage), rng.range(0.8, 1.1));
  const n = rng.int(3, 5);
  for (let i = 0; i < n; i++) {
    const s = rng.range(0.8, 1.4);
    const px = x + rng.range(-1.1, 1.1), pz = z + rng.range(-1.1, 1.1), py = baseY + th + rng.range(-0.4, 1.4);
    S.box(px - s, py - s, pz - s, px + s, py + s, pz + s, fol, { bottom: true });
  }
  if (rng.chance(0.6)) {
    const lc = scale(rng.pick(B.pal.lamps), 2.4);
    for (let i = 0; i < 5; i++) {
      const px = x + rng.range(-2, 2), pz = z + rng.range(-2, 2), py = baseY + th + rng.range(-1.2, 0.2);
      G.box(px - 0.09, py - 0.09, pz - 0.09, px + 0.09, py + 0.09, pz + 0.09, lc);
    }
  }
}

// Row of lanterns hung across the street this chunk owns on its low side.
function lanternString(B, alongX, at) {
  const { S, G, rng } = B, LANTERN = B.pal.lantern;
  const col = rng.pick(LANTERN);
  const mixed = rng.chance(0.3);
  const a = -HS - 0.6, b = HS + 0.6, y = 6.8;
  const box = (builder, u0, u1, y0, y1, half, c, extra) => {
    if (alongX) builder.box(u0, y0, at - half, u1, y1, at + half, c, extra);
    else builder.box(at - half, y0, u0, at + half, y1, u1, c, extra);
  };
  box(S, a, b, y, y + 0.06, 0.03, METAL, { bottom: true });
  box(S, a - 0.1, a + 0.1, SLAB_H, y + 0.1, 0.1, METAL);
  box(S, b - 0.1, b + 0.1, SLAB_H, y + 0.1, 0.1, METAL);
  for (let i = 0; i < 7; i++) {
    const t = (i + 0.5) / 7;
    const u = a + (b - a) * t;
    const drop = 0.3 + 0.5 * (1 - (2 * t - 1) ** 2) + (i % 2) * 0.15;
    const c = scale(mixed ? rng.pick(LANTERN) : col, 2.2);
    box(S, u - 0.02, u + 0.02, y - drop, y, 0.02, METAL);
    box(G, u - 0.24, u + 0.24, y - drop - 0.6, y - drop, 0.24, c, 0);
  }
  const dc = scale(col, 0.3);
  if (alongX) B.D.rect(a, at - 5, b, at + 5, 0.05, dc);
  else B.D.rect(at - 5, a, at + 5, b, 0.05, dc);
}

// Shopfronts, signs and clutter on one ground-floor wall.
function faceDecor(B, fr, base, wallTop) {
  const { S, G, D, rng, st, pal } = B;
  const onStreet = fr.street < 6;
  const side = onStreet ? 0 : 1;
  if (fr.w < 5) return;

  if (rng.chance(st.shop[side])) {
    const sw = fr.w * rng.range(0.45, 0.85);
    const u0 = (fr.w - sw) * rng();
    const col = rng.pick(pal.shop);
    const panes = Math.max(1, Math.floor(sw / 2.3));
    const pw = sw / panes;
    const door = rng.int(0, panes - 1);
    for (let i = 0; i < panes; i++) {
      // Each pane: a dimmer lower half (counter, shelves) under a brighter top.
      const lowY = i === door ? base + 0.1 : base + 0.7;
      const k = i === door ? 0.3 : rng.range(0.4, 0.62);
      glowOn(G, fr, u0 + i * pw + 0.14, u0 + (i + 1) * pw - 0.14, lowY, base + 1.7, 0, 0.07, scale(col, k * 0.55));
      glowOn(G, fr, u0 + i * pw + 0.14, u0 + (i + 1) * pw - 0.14, base + 1.78, base + 3.0, 0, 0.07, scale(col, k));
    }
    solidOn(S, fr, u0 - 0.3, u0 + sw + 0.3, base + 3.25, base + 3.5, 0, 1.3, rng.pick(pal.awning), { bottom: true });
    decalOn(D, fr, u0 - 1.5, u0 + sw + 1.5, -1, 5.5, SLAB_H + 0.05, scale(col, 0.34), SLAB_RECT);
    if (rng.chance(st.board)) {
      const w = Math.min(sw, rng.range(4, 7));
      const sign = signH(B);
      wallSign(B, fr, u0 + sw / 2, base + 4.1 + w / 4, w, w / 2, sign, 1.15, rng.chance(0.12) ? rng() * 0.9 + 0.05 : 0);
    }
  }

  if (rng.chance(st.blade[side]) && wallTop > base + 14) {
    const h = rng.pick([5, 6.4, 8]);
    const u = rng.range(1, fr.w - 1);
    const y = base + rng.range(6 + h / 2, Math.min(wallTop - h / 2 - 1, 30));
    const sign = signV(B);
    bladeSign(B, fr, u, y, h, sign, rng.chance(0.15) ? rng() * 0.9 + 0.05 : 0);
    if (onStreet) decalOn(D, fr, u - 3, u + 3, fr.street - 1, fr.street + 11, 0.05, scale(sign.col, 0.45));
  }

  if (onStreet && rng.chance(st.vending)) {
    const u = rng.range(0.6, fr.w - 1.6);
    const col = rng.pick(pal.neon);
    solidOn(S, fr, u - 0.06, u + 1.06, base, base + 2.0, 0, 0.75, METAL);
    glowOn(G, fr, u, u + 1, base + 0.5, base + 1.9, 0.7, 0.8, scale(col, 0.9));
    decalOn(D, fr, u - 2, u + 3, -0.5, 4.5, SLAB_H + 0.05, scale(col, 0.3), SLAB_RECT);
  }

  const acs = rng.int(0, 3);
  for (let i = 0; i < acs; i++) {
    const u = rng.range(0.5, fr.w - 1.8);
    const y = base + rng.range(5, Math.max(6, Math.min(wallTop - 2, 40)));
    solidOn(S, fr, u, u + 1.2, y, y + 0.8, 0, 0.5, METAL, { bottom: true });
  }
}

function roofDecor(B, r, y, h, neon) {
  const { S, G, rng, cols } = B;
  const w = r.x1 - r.x0, d = r.z1 - r.z0;
  const pad = w >= 12 && d >= 12 && rng.chance(B.st.pad);
  if (pad) {
    // Landing pad: a lit square you can set the car down on.
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, s = 4.5, c = scale(lin(0x01ffc3), 1.6);
    G.box(cx - s, y, cz - s, cx + s, y + 0.07, cz - s + 0.25, c);
    G.box(cx - s, y, cz + s - 0.25, cx + s, y + 0.07, cz + s, c);
    G.box(cx - s, y, cz - s, cx - s + 0.25, y + 0.07, cz + s, c);
    G.box(cx + s - 0.25, y, cz - s, cx + s, y + 0.07, cz + s, c);
    for (const [ax, az] of [[r.x0 + 0.6, r.z0 + 0.6], [r.x1 - 0.6, r.z0 + 0.6], [r.x0 + 0.6, r.z1 - 0.6], [r.x1 - 0.6, r.z1 - 0.6]]) {
      S.box(ax - 0.1, y, az - 0.1, ax + 0.1, y + 1.2, az + 0.1, METAL);
      G.box(ax - 0.16, y + 1.2, az - 0.16, ax + 0.16, y + 1.5, az + 0.16, scale(lin(0xffb469), 2.2));
    }
    return;
  }
  const units = rng.int(1, 4);
  for (let i = 0; i < units; i++) {
    const sx = rng.range(1.2, Math.min(3.5, w * 0.3)), sz = rng.range(1.2, Math.min(3.5, d * 0.3)), sh = rng.range(1, 2.4);
    const px = rng.range(r.x0 + 0.8, r.x1 - 0.8 - sx), pz = rng.range(r.z0 + 0.8, r.z1 - 0.8 - sz);
    S.box(px, y, pz, px + sx, y + sh, pz + sz, METAL);
    cols.push({ x0: px, x1: px + sx, z0: pz, z1: pz + sz, y0: y, y1: y + sh });
  }
  if (h > 45 && rng.chance(0.55)) {
    const px = rng.range(r.x0 + 1, r.x1 - 1), pz = rng.range(r.z0 + 1, r.z1 - 1), ah = rng.range(8, 28);
    S.box(px - 0.18, y, pz - 0.18, px + 0.18, y + ah, pz + 0.18, METAL);
    G.box(px - 0.35, y + ah, pz - 0.35, px + 0.35, y + ah + 0.7, pz + 0.35, RED_LIGHT, 2 + rng());
  }
  if (w >= 9 && rng.chance(B.st.roof)) {
    const sw = Math.min(w * 0.85, 14), sh = sw / 2, cx = (r.x0 + r.x1) / 2, cz = rng.range(r.z0 + 1, r.z1 - 1);
    const sign = signH(B);
    S.box(cx - sw / 2, y, cz - 0.12, cx - sw / 2 + 0.3, y + 1.6, cz + 0.12, METAL);
    S.box(cx + sw / 2 - 0.3, y, cz - 0.12, cx + sw / 2, y + 1.6, cz + 0.12, METAL);
    S.box(cx - sw / 2 - 0.2, y + 1.4, cz - 0.1, cx + sw / 2 + 0.2, y + 1.9 + sh, cz + 0.1, METAL, { bottom: true });
    const fl = rng.chance(0.2) ? rng() * 0.9 + 0.05 : 0;
    const c = scale(sign.col, 1.15);
    G.quad(cx, y + 1.65 + sh / 2, cz + 0.13, 1, 0, sw, sh, sign.uv, c, fl);
    G.quad(cx, y + 1.65 + sh / 2, cz - 0.13, -1, 0, sw, sh, sign.uv, c, fl);
  } else if (rng.chance(0.25)) {
    // Neon bar along one roof edge.
    G.box(r.x0 + 0.5, y + 0.1, r.z0 + 0.3, r.x1 - 0.5, y + 0.3, r.z0 + 0.5, scale(neon, 2));
  }
}

function building(B, lot, hTarget) {
  const { S, G, rng, cols, st } = B;
  const x0 = lot.x0 + rng.range(0, 1.2), x1 = lot.x1 - rng.range(0, 1.2);
  const z0 = lot.z0 + rng.range(0, 1.2), z1 = lot.z1 - rng.range(0, 1.2);
  const minSide = Math.min(x1 - x0, z1 - z0);
  const h = Math.max(9, Math.min(hTarget, minSide * 7));
  const wall = scale(rng.pick(B.pal.walls), rng.range(0.75, 1.15));
  const dark = scale(wall, 0.6);
  const seed = rng();
  const type = rng.pick(st.types);
  const tint = rng.pick(B.pal.tints);
  const [cw, ch] = CELLS[type];
  const neon = rng.pick(B.pal.neon);
  const base = SLAB_H, podH = 4.2;

  S.box(x0, base, z0, x1, base + podH, z1, dark);
  cols.push({ x0, x1, z0, z1, y0: 0, y1: base + podH });

  const nT = h > 90 ? rng.int(2, 4) : h > 40 ? rng.int(1, 3) : rng.int(1, 2);
  let ty = base + podH, remaining = h - podH;
  let t = { x0: x0 + 0.3, x1: x1 - 0.3, z0: z0 + 0.3, z1: z1 - 0.3 };
  let first = null, last = null;
  for (let k = 0; k < nT; k++) {
    const th = k === nT - 1 ? remaining : remaining * rng.range(0.4, 0.65);
    remaining -= th;
    const y1 = ty + th;
    S.box(t.x0, ty, t.z0, t.x1, y1, t.z1, wall, { type, seed: seed + k * 0.17, tint, cw, ch, top: -1 });
    // Parapet; its top is the walkable roof.
    S.box(t.x0 - 0.35, y1 - 0.4, t.z0 - 0.35, t.x1 + 0.35, y1 + 0.3, t.z1 + 0.35, scale(wall, 0.85), { bottom: true });
    cols.push({ x0: t.x0, x1: t.x1, z0: t.z0, z1: t.z1, y0: ty, y1: y1 + 0.3 });
    if (th > 12 && rng.chance(st.neon[0])) {
      const c = scale(neon, 2.2), n = rng.pick([1, 2, 4]);
      const corners = [[t.x0, t.z0], [t.x1, t.z1], [t.x1, t.z0], [t.x0, t.z1]];
      for (let i = 0; i < n; i++) G.box(corners[i][0] - 0.16, ty + 1, corners[i][1] - 0.16, corners[i][0] + 0.16, y1 - 1, corners[i][1] + 0.16, c);
    }
    if (rng.chance(st.neon[1])) {
      const c = scale(neon, 1.8), by = y1 - 1.3, o = 0.1;
      G.box(t.x0 - o, by, t.z0 - o, t.x1 + o, by + 0.25, t.z0, c);
      G.box(t.x0 - o, by, t.z1, t.x1 + o, by + 0.25, t.z1 + o, c);
      G.box(t.x0 - o, by, t.z0, t.x0, by + 0.25, t.z1, c);
      G.box(t.x1, by, t.z0, t.x1 + o, by + 0.25, t.z1, c);
    }
    const tier = { ...t, y0: ty, y1 };
    if (!first) first = tier;
    last = tier;
    ty = y1;
    const sx = t.x1 - t.x0, sz = t.z1 - t.z0;
    const nt = { x0: t.x0 + sx * rng.range(0.04, 0.22), x1: t.x1 - sx * rng.range(0.04, 0.22), z0: t.z0 + sz * rng.range(0.04, 0.22), z1: t.z1 - sz * rng.range(0.04, 0.22) };
    if (nt.x1 - nt.x0 < 6 || nt.z1 - nt.z0 < 6) break;
    t = nt;
  }

  for (let f = 0; f < 4; f++) faceDecor(B, frame(x0, z0, x1, z1, f), base, first.y1);

  // Big billboard on the lower shaft of taller buildings.
  if (h > 32 && rng.chance(st.billboard)) {
    const fr = frame(first.x0, first.z0, first.x1, first.z1, rng.int(0, 3));
    const w = Math.min(fr.w * 0.8, rng.range(10, 22)), bh = w / 2;
    const lo = first.y0 + bh / 2 + 5, hi = first.y1 - bh / 2 - 2;
    if (hi > lo && w > 7) {
      wallSign(B, fr, fr.w / 2, rng.range(lo, Math.min(hi, lo + 50)), w, bh, signH(B), 1.0, rng.chance(0.15) ? rng() * 0.9 + 0.05 : 0);
    }
  }
  roofDecor(B, last, last.y1 + 0.3, h, neon);
}

// A small open lot: trees, a bench, sometimes a food stall.
function plazaLot(B, lot) {
  const { S, G, D, rng, cols } = B;
  const w = lot.x1 - lot.x0, d = lot.z1 - lot.z0;
  const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2;
  if (Math.min(w, d) > 9 && rng.chance(0.65)) {
    // Stall: counter window glowing warm under an awning, lanterns on the eaves.
    const sx = 2.2, sz = 1.5, y = SLAB_H;
    S.box(cx - sx, y, cz - sz, cx + sx, y + 2.7, cz + sz, WOOD);
    cols.push({ x0: cx - sx, x1: cx + sx, z0: cz - sz, z1: cz + sz, y0: 0, y1: y + 2.7 });
    const col = rng.pick(B.pal.shop);
    G.box(cx - sx + 0.3, y + 1.1, cz + sz, cx + sx - 0.3, y + 2.2, cz + sz + 0.06, scale(col, 0.6));
    S.box(cx - sx - 0.4, y + 2.7, cz - sz - 0.3, cx + sx + 0.4, y + 2.95, cz + sz + 1.4, rng.pick(B.pal.awning), { bottom: true });
    S.box(cx - sx + 0.2, y + 0.9, cz + sz, cx + sx - 0.2, y + 1.05, cz + sz + 0.6, WOOD, { bottom: true });
    for (let i = 0; i < 4; i++) {
      const lx = cx - sx + 0.2 + (i * (2 * sx - 0.4)) / 3;
      G.box(lx - 0.16, y + 2.15, cz + sz + 1.1, lx + 0.16, y + 2.6, cz + sz + 1.42, scale(rng.pick(B.pal.lantern), 2.2));
    }
    D.rect(cx - 5, cz - 2, cx + 5, cz + 8, SLAB_H + 0.05, scale(col, 0.4), SLAB_RECT);
    const sign = signH(B);
    const sc = scale(sign.col, 1.15);
    G.quad(cx, y + 3.7, cz + sz + 1.3, 1, 0, 3, 1.5, sign.uv, sc, 0);
    G.quad(cx, y + 3.7, cz + sz + 1.24, -1, 0, 3, 1.5, sign.uv, sc, 0);
  }
  const trees = rng.int(1, 3);
  for (let i = 0; i < trees; i++) tree(B, rng.range(lot.x0 + 2, lot.x1 - 2), rng.range(lot.z0 + 2, lot.z1 - 2), SLAB_H);
  const bx = rng.range(lot.x0 + 1.5, lot.x1 - 3.5), bz = lot.z0 + 1;
  S.box(bx, SLAB_H, bz, bx + 2, SLAB_H + 0.45, bz + 0.6, WOOD);
}

function splitLots(rng, r, depth, out) {
  const w = r.x1 - r.x0, d = r.z1 - r.z0;
  if (depth >= 3 || Math.max(w, d) < 26 || (depth > 0 && rng.chance(0.18))) { out.push({ ...r, depth }); return; }
  const gap = rng.pick([2.5, 3, 3, 4]);
  const k = rng.range(0.38, 0.62);
  if (w >= d) {
    const m = r.x0 + w * k;
    splitLots(rng, { ...r, x1: m - gap / 2 }, depth + 1, out);
    splitLots(rng, { ...r, x0: m + gap / 2 }, depth + 1, out);
  } else {
    const m = r.z0 + d * k;
    splitLots(rng, { ...r, z1: m - gap / 2 }, depth + 1, out);
    splitLots(rng, { ...r, z0: m + gap / 2 }, depth + 1, out);
  }
}

// o: { h1, neon, halo } pins the shaft height and colours for a landmark tower.
function megatower(B, o = {}) {
  const { S, G, rng, cols } = B;
  const neon = o.neon || rng.pick(B.pal.neon), wall = scale(rng.pick(B.pal.walls), 0.9), dark = scale(wall, 0.6);
  const seed = rng(), tint = rng.pick([1, 2, 3, 0]);
  const stage = (inset, y0, y1, type) => {
    const a = B0 + inset, b = B1 - inset;
    const [cw, ch] = CELLS[type];
    S.box(a, y0, a, b, y1, b, wall, { type, seed: seed + inset * 0.01, tint, cw, ch, top: -1 });
    S.box(a - 0.5, y1 - 0.6, a - 0.5, b + 0.5, y1 + 0.3, b + 0.5, dark, { bottom: true });
    cols.push({ x0: a, x1: b, z0: a, z1: b, y0: y0 === SLAB_H ? 0 : y0, y1: y1 + 0.3 });
    return { x0: a, x1: b, z0: a, z1: b, y0, y1 };
  };
  const podium = stage(5, SLAB_H, 14, 4);
  const h1 = o.h1 || rng.range(150, 205), h2 = h1 + rng.range(40, 54), h3 = h2 + 14;
  const shaft = stage(11, 14, h1, rng.pick([2, 3]));
  stage(18, h1, h2, 1);
  const crown = stage(23, h2, h3, 4);
  const mid = CELL / 2;
  S.box(mid - 0.6, h3, mid - 0.6, mid + 0.6, h3 + 34, mid + 0.6, METAL);
  G.box(mid - 0.9, h3 + 34, mid - 0.9, mid + 0.9, h3 + 36, mid + 0.9, [5, 0.2, 0.15], 2 + rng());
  if (o.halo) {
    // A bright ring under the crown, so this tower reads from across the island.
    const a = crown.x0 - 1.2, b = crown.x1 + 1.2, c2 = scale(o.halo, 3);
    G.box(a, h2 + 2, a, b, h2 + 4.5, a + 0.8, c2); G.box(a, h2 + 2, b - 0.8, b, h2 + 4.5, b, c2);
    G.box(a, h2 + 2, a, a + 0.8, h2 + 4.5, b, c2); G.box(b - 0.8, h2 + 2, a, b, h2 + 4.5, b, c2);
  }
  // Corner neon the full height of the shaft, light bands every 40 m.
  const c = scale(neon, 2.4);
  for (const [cx, cz] of [[shaft.x0, shaft.z0], [shaft.x1, shaft.z0], [shaft.x0, shaft.z1], [shaft.x1, shaft.z1]]) {
    G.box(cx - 0.3, 16, cz - 0.3, cx + 0.3, h1 - 1, cz + 0.3, c);
    G.box(cx - 0.5, h1 + 0.4, cz - 0.5, cx + 0.5, h1 + 1.4, cz + 0.5, RED_LIGHT, 2 + rng());
  }
  for (let y = 50; y < h1 - 10; y += 40) {
    const o = 0.15, a = shaft.x0, b = shaft.x1;
    G.box(a - o, y, a - o, b + o, y + 0.4, a, c);
    G.box(a - o, y, b, b + o, y + 0.4, b + o, c);
    G.box(a - o, y, a, a, y + 0.4, b, c);
    G.box(b, y, a, b + o, y + 0.4, b, c);
  }
  for (let f = 0; f < 4; f++) {
    const fr = frame(shaft.x0, shaft.z0, shaft.x1, shaft.z1, f);
    const n = rng.int(1, 2);
    for (let i = 0; i < n; i++) {
      const w = rng.range(20, 34);
      wallSign(B, fr, fr.w / 2 + rng.range(-3, 3), rng.range(30, h1 - 30), w, w / 2, signH(B), 1.0, rng.chance(0.2) ? rng() * 0.9 + 0.05 : 0);
    }
    const pf = frame(podium.x0, podium.z0, podium.x1, podium.z1, f);
    // Two shopfronts per podium wall, one on each half.
    const half = pf.w / 2;
    faceDecor(B, { ...pf, w: half }, SLAB_H, 14);
    faceDecor(B, { ...pf, ox: pf.ox + pf.tx * half, oz: pf.oz + pf.tz * half, w: half }, SLAB_H, 14);
  }
  roofDecor(B, crown, h3 + 0.3, 0, neon);
}

// Lawn covering the block. Returns its surface height.
function lawn(B) {
  const a = B0 + 4, b = B1 - 4, gy = SLAB_H + 0.12;
  B.S.box(a, SLAB_H, a, b, gy, b, GRASS);
  B.cols.push({ x0: a, x1: b, z0: a, z1: b, y0: 0, y1: gy });
  return gy;
}

// Trees and benches scattered over the lawn, keeping clear of rect `keep`.
function grove(B, gy, keep, trees) {
  const { S, rng } = B;
  const a = B0 + 6, b = B1 - 6;
  const clear = (x, z, pad) => x > keep[0] - pad && x < keep[2] + pad && z > keep[1] - pad && z < keep[3] + pad;
  for (let i = 0; i < trees; i++) {
    const tx = rng.range(a, b), tz = rng.range(a, b);
    if (!clear(tx, tz, 2.5)) tree(B, tx, tz, gy);
  }
  for (let i = 0; i < 5; i++) {
    const bx = rng.range(a, b - 2), bz = rng.range(a, b);
    if (!clear(bx, bz, 2.5)) S.box(bx, gy, bz, bx + 2, gy + 0.45, bz + 0.6, WOOD);
  }
}

function park(B) {
  const { S, G, D, rng, cols } = B;
  const gy = lawn(B), mid = CELL / 2;
  if (rng.chance(0.45)) {
    // Open grove: a ring of low lanterns around a clearing.
    for (let i = 0; i < 8; i++) {
      const lx = mid + Math.cos(i * Math.PI / 4) * 9, lz = mid + Math.sin(i * Math.PI / 4) * 9;
      S.box(lx - 0.15, gy, lz - 0.15, lx + 0.15, gy + 0.9, lz + 0.15, STONE);
      G.box(lx - 0.22, gy + 0.9, lz - 0.22, lx + 0.22, gy + 1.3, lz + 0.22, scale(lin(0xffb469), 2.2));
    }
    D.rect(mid - 14, mid - 14, mid + 14, mid + 14, gy + 0.05, scale(lin(0xffb469), 0.35));
    grove(B, gy, [mid - 8, mid - 8, mid + 8, mid + 8], rng.int(22, 30));
    return;
  }
  // Pond with a low glow, ringed with stone.
  const px0 = mid - 9, px1 = mid + 5, pz0 = mid - 6, pz1 = mid + 6;
  S.box(px0 - 0.5, gy, pz0 - 0.5, px1 + 0.5, gy + 0.25, pz1 + 0.5, B.pal.pave);
  G.box(px0, gy + 0.2, pz0, px1, gy + 0.27, pz1, [0.03, 0.22, 0.26]);
  D.rect(px0 - 6, pz0 - 6, px1 + 6, pz1 + 6, gy + 0.05, [0.02, 0.2, 0.22]);
  // Pavilion beside it.
  const vx = mid + 12, vz = mid, vs = 3.2;
  S.box(vx - vs, gy, vz - vs, vx + vs, gy + 0.3, vz + vs, WOOD);
  cols.push({ x0: vx - vs, x1: vx + vs, z0: vz - vs, z1: vz + vs, y0: 0, y1: gy + 0.3 });
  const roofCol = lin(0x6a2630);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const cx = vx + sx * (vs - 0.4), cz = vz + sz * (vs - 0.4);
    S.box(cx - 0.18, gy + 0.3, cz - 0.18, cx + 0.18, gy + 3.4, cz + 0.18, WOOD);
    const lx = vx + sx * (vs + 0.5), lz = vz + sz * (vs + 0.5);
    G.box(lx - 0.2, gy + 2.6, lz - 0.2, lx + 0.2, gy + 3.15, lz + 0.2, scale(lin(0xff7a2a), 2.4));
  }
  S.box(vx - vs - 0.9, gy + 3.4, vz - vs - 0.9, vx + vs + 0.9, gy + 3.75, vz + vs + 0.9, roofCol, { bottom: true });
  S.box(vx - vs + 0.6, gy + 3.75, vz - vs + 0.6, vx + vs - 0.6, gy + 4.4, vz + vs - 0.6, roofCol);
  S.box(vx - 1.2, gy + 4.4, vz - 1.2, vx + 1.2, gy + 5.0, vz + 1.2, roofCol);
  D.rect(vx - 8, vz - 8, vx + 8, vz + 8, gy + 0.05, scale(lin(0xff7a2a), 0.4));
  grove(B, gy, [px0, pz0, vx + vs, pz1], rng.int(16, 24));
}

// ---------------------------------------------------------------------------
// Industry and harbour

// Warehouse: a plain hall with a ribbed roof, a strip of high windows, and lit
// loading doors on the walls that face a street.
function shed(B, x0, z0, x1, z1, h) {
  const { S, rng, cols } = B;
  const wall = scale(rng.pick(B.pal.walls), rng.range(0.8, 1.1)), dark = scale(wall, 0.6);
  const top = SLAB_H + h;
  S.box(x0, SLAB_H, z0, x1, top - 3, z1, wall, { top: -1 });
  S.box(x0, top - 3, z0, x1, top, z1, wall, { type: 2, seed: rng(), tint: 0, cw: 5, ch: 3 });
  cols.push({ x0, x1, z0, z1, y0: 0, y1: top });
  for (let x = x0 + 0.5; x + 2 < x1; x += 5) S.box(x, top, z0 + 0.5, x + 2, top + 1.1, z1 - 0.5, dark);
  let lit = 0;
  for (let f = 0; f < 4; f++) {
    const fr = frame(x0, z0, x1, z1, f);
    if (fr.street < 5) lit += litWall(B, fr);
  }
  if (!lit) litWall(B, frame(x0, z0, x1, z1, rng.int(0, 3)));
}

// Flat glowing panel on a wall: two triangles, where a box would take twelve.
const WHITE_QUAD = [WHITE_UV[0], WHITE_UV[1], WHITE_UV[0], WHITE_UV[1]];
function glowFace(G, fr, u0, u1, y0, y1, col) {
  const u = (u0 + u1) / 2;
  G.quad(fx(fr, u, 0.05), (y0 + y1) / 2, fz(fr, u, 0.05), fr.tx, fr.tz, u1 - u0, y1 - y0, WHITE_QUAD, col);
}

// One or two roll-up doors glowing softly, each with a lamp over it, and a short
// row of lit office windows beside them. Returns 1 if the wall had room.
function litWall(B, fr) {
  const { G, D, rng } = B, light = B.lamp;
  const doors = fr.w > 24 ? 2 : 1;
  const wins = Math.min(rng.int(2, 4), Math.floor((fr.w - 4 - doors * 7) / 1.9));
  const len = doors * 7 + (wins >= 2 ? wins * 1.9 + 2 : 0);
  if (fr.w < len + 2) return 0;
  let u = rng.range(2, fr.w - len);
  const parts = Array(doors).fill(0);
  if (wins >= 2) rng.chance(0.5) ? parts.unshift(wins) : parts.push(wins);
  for (const n of parts) {
    if (n) {
      for (let i = 0; i < n; i++) glowFace(G, fr, u + i * 1.9, u + i * 1.9 + 1.4, SLAB_H + 2, SLAB_H + 3, scale(light, 0.5));
      u += n * 1.9 + 2;
    } else {
      glowFace(G, fr, u, u + 4, SLAB_H + 0.1, SLAB_H + 3.6, scale(light, 0.3));
      glowOn(G, fr, u + 1.6, u + 2.4, SLAB_H + 4.4, SLAB_H + 4.7, 0, 0.5, scale(light, 2.2));
      decalOn(D, fr, u - 3, u + 7, -1, 9, SLAB_H + 0.05, scale(light, 0.4), SLAB_RECT);
      u += 7;
    }
  }
  return 1;
}

function tank(B, x, z, r, h) {
  const { S, G, rng, cols } = B;
  const col = scale(rng.pick(B.pal.walls), 1.15);
  S.box(x - r, SLAB_H, z - r, x + r, SLAB_H + h, z + r, col);
  S.box(x - r * 0.7, SLAB_H + h, z - r * 0.7, x + r * 0.7, SLAB_H + h + 1, z + r * 0.7, scale(col, 0.6));
  cols.push({ x0: x - r, x1: x + r, z0: z - r, z1: z + r, y0: 0, y1: SLAB_H + h });
  G.box(x + r - 0.3, SLAB_H + h, z + r - 0.3, x + r, SLAB_H + h + 0.35, z + r, scale(B.lamp, 2));
}

// Chimney with red warning rings and a blinking top light.
function stack(B, x, z, w, h) {
  const { S, G, rng, cols } = B;
  const col = lin(0x5a5550);
  S.box(x - w, SLAB_H, z - w, x + w, h, z + w, col);
  S.box(x - w * 0.8, h, z - w * 0.8, x + w * 0.8, h + 3, z + w * 0.8, scale(col, 0.5));
  cols.push({ x0: x - w, x1: x + w, z0: z - w, z1: z + w, y0: 0, y1: h });
  for (const y of [h * 0.5, h * 0.8]) G.box(x - w - 0.1, y, z - w - 0.1, x + w + 0.1, y + 0.6, z + w + 0.1, [2.4, 0.12, 0.08]);
  G.box(x - 0.5, h + 3, z - 0.5, x + 0.5, h + 4, z + 0.5, RED_LIGHT, 2 + rng());
}

// Shipping containers in blocks of two rows by three, stacked maxH - 1 to maxH
// high, with lanes between the blocks, inside rect r = [x0, z0, x1, z1].
function containers(B, r, maxH) {
  const { S, rng, cols } = B, CONTAINER = B.pal.boxes;
  const alongX = r[2] - r[0] >= r[3] - r[1];
  const L = 6.2, W = 2.6, H = 2.6, LANE = 4;
  const [u0, u1, v0, v1] = alongX ? [r[0], r[2], r[1], r[3]] : [r[1], r[3], r[0], r[2]];
  for (let v = v0 + 0.5, row = 0; v + W <= v1; v += W + (row % 2 ? LANE : 0.25), row++) {
    for (let u = u0 + 0.5, slot = 0; u + L <= u1; u += L + (slot % 3 === 2 ? LANE : 0.4), slot++) {
      const n = rng.int(Math.max(1, maxH - 1), maxH);
      const [x0, z0, x1, z1] = alongX ? [u, v, u + L, v + W] : [v, u, v + W, u + L];
      // Faces hidden by the container above or below are left out.
      for (let k = 0; k < n; k++) S.box(x0, SLAB_H + k * H, z0, x1, SLAB_H + (k + 1) * H, z1, scale(rng.pick(CONTAINER), rng.range(0.7, 1.1)), { top: k < n - 1 ? -1 : 0 });
      cols.push({ x0, x1, z0, z1, y0: 0, y1: SLAB_H + n * H });
    }
  }
}

// A few small things left out in a yard: pallets, barrels or a parked truck.
// Each keeps 2 m from everything else, so alleys and doors stay clear.
function yard(B) {
  const { rng, cols } = B, a = B0 + 4, b = B1 - 4;
  for (let left = rng.int(2, 3), t = 0; left > 0 && t < 12; t++) {
    const kind = rng.int(0, 2), alongX = rng.chance(0.5);
    const [L, W] = [[2.6, 1.3], [2, 2], [11, 2.6]][kind];
    const w = alongX ? L : W, d = alongX ? W : L;
    const x0 = rng.range(a, b - w), z0 = rng.range(a, b - d), x1 = x0 + w, z1 = z0 + d;
    if (cols.some((c) => c.y1 > SLAB_H && x0 < c.x1 + 2 && x1 > c.x0 - 2 && z0 < c.z1 + 2 && z1 > c.z0 - 2)) continue;
    [pallets, barrels, truck][kind](B, x0, z0, x1, z1, alongX);
    left--;
  }
}

// Two stacks of pallets side by side.
function pallets(B, x0, z0, x1, z1, alongX) {
  const { S, rng, cols } = B, hs = [rng.range(0.4, 1.3), rng.range(0.4, 1.3)];
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  const stacks = alongX ? [[x0, z0, mx - 0.1, z1], [mx + 0.1, z0, x1, z1]] : [[x0, z0, x1, mz - 0.1], [x0, mz + 0.1, x1, z1]];
  stacks.forEach(([a0, b0, a1, b1], i) => S.box(a0, SLAB_H, b0, a1, SLAB_H + hs[i], b1, scale(WOOD, 1.4)));
  cols.push({ x0, x1, z0, z1, y0: 0, y1: SLAB_H + Math.max(...hs) });
}

function barrels(B, x0, z0, x1, z1) {
  const { S, rng, cols } = B, col = rng.pick(B.pal.boxes);
  for (const [dx, dz] of [[0, 0], [1.05, 0.15], [0.35, 1.1]]) S.box(x0 + dx, SLAB_H, z0 + dz, x0 + dx + 0.75, SLAB_H + 0.95, z0 + dz + 0.75, scale(col, rng.range(0.8, 1.1)));
  cols.push({ x0, x1, z0, z1, y0: 0, y1: SLAB_H + 0.95 });
}

// A truck parked with its trailer: a cab with dark glass round its top at one end,
// a tall box behind it, both on a dark chassis that stands in for the wheels.
function truck(B, x0, z0, x1, z1, alongX) {
  const { S, rng, cols } = B, front = rng.chance(0.5);
  const cab = rng.pick(B.pal.boxes), box = scale(rng.pick(B.pal.walls), 1.2);
  // Rect from s0 to s1 along the truck, inset by `side` from its sides.
  const rect = (s0, s1, side) => (alongX ? [x0 + s0, z0 + side, x0 + s1, z1 - side] : [x0 + side, z0 + s0, x1 - side, z0 + s1]);
  const slab = (r, y0, y1, col, o) => S.box(r[0], y0, r[1], r[2], y1, r[3], col, o);
  const BED = SLAB_H + 0.75;
  slab(rect(0.4, 10.6, 0.4), SLAB_H, BED, CHASSIS);
  const c = rect(front ? 0 : 8.6, front ? 2.4 : 11, 0.05), t = rect(front ? 2.8 : 0, front ? 11 : 8.2, 0.05);
  slab(c, BED, SLAB_H + 2.1, cab, { bottom: true });
  slab(rect(front ? 0.06 : 8.66, front ? 2.34 : 10.94, 0.11), SLAB_H + 2.1, SLAB_H + 2.9, GLASS);
  slab(t, BED, SLAB_H + 3.6, box, { bottom: true });
  cols.push({ x0: c[0], x1: c[2], z0: c[1], z1: c[3], y0: 0, y1: SLAB_H + 2.9 }, { x0: t[0], x1: t[2], z0: t[1], z1: t[3], y0: 0, y1: SLAB_H + 3.6 });
}

function floodlight(B, x, z, h = 16) {
  const { S, G, D } = B, c = B.pal.flood || B.lamp;
  S.box(x - 0.15, SLAB_H, z - 0.15, x + 0.15, SLAB_H + h, z + 0.15, METAL);
  G.box(x - 0.9, SLAB_H + h, z - 0.3, x + 0.9, SLAB_H + h + 0.5, z + 0.3, scale(c, 2.9));
  D.rect(x - 16, z - 16, x + 16, z + 16, SLAB_H + 0.05, scale(c, 0.36), SLAB_RECT);
}

// Gantry crane with its boom reaching out along (dx, dz).
function crane(B, x, z, dx, dz) {
  const { S, G, rng, cols } = B;
  const col = lin(0xb8791f), top = 30;
  for (const [sx, sz] of [[-5, -3.5], [5, -3.5], [-5, 3.5], [5, 3.5]]) {
    S.box(x + sx - 0.5, SLAB_H, z + sz - 0.5, x + sx + 0.5, top, z + sz + 0.5, col);
    cols.push({ x0: x + sx - 0.5, x1: x + sx + 0.5, z0: z + sz - 0.5, z1: z + sz + 0.5, y0: 0, y1: top });
  }
  S.box(x - 6.5, top, z - 5, x + 6.5, top + 1.6, z + 5, col, { bottom: true });
  S.box(x - 2, top + 1.6, z - 2, x + 2, top + 5, z + 2, scale(col, 0.7));
  // Boom, from a little behind the tower to far out in front.
  const a0 = -14, a1 = 40;
  const bx0 = x + Math.min(dx * a0, dx * a1) - (dx ? 0 : 1), bx1 = x + Math.max(dx * a0, dx * a1) + (dx ? 0 : 1);
  const bz0 = z + Math.min(dz * a0, dz * a1) - (dz ? 0 : 1), bz1 = z + Math.max(dz * a0, dz * a1) + (dz ? 0 : 1);
  S.box(bx0, top + 1.6, bz0, bx1, top + 3, bz1, col, { bottom: true });
  const tx = x + dx * a1, tz = z + dz * a1, hx = x + dx * 24, hz = z + dz * 24;
  G.box(tx - 0.5, top + 3, tz - 0.5, tx + 0.5, top + 3.8, tz + 0.5, RED_LIGHT, 2 + rng());
  G.box(x - 0.5, top + 5, z - 0.5, x + 0.5, top + 5.8, z + 0.5, RED_LIGHT, 2 + rng());
  // Cab, and the hook block hanging from the boom.
  G.box(x + dx * 7 - 1.2, top - 2.4, z + dz * 7 - 1.2, x + dx * 7 + 1.2, top - 0.2, z + dz * 7 + 1.2, [1.6, 1.2, 0.7]);
  S.box(hx - 0.1, top - 14, hz - 0.1, hx + 0.1, top + 1.6, hz + 0.1, METAL);
  S.box(hx - 1.5, top - 15, hz - 1.5, hx + 1.5, top - 14, hz + 1.5, METAL, { bottom: true });
  G.box(hx - 1.6, top + 1.2, hz - 1.6, hx + 1.6, top + 1.5, hz + 1.6, [2.4, 2.5, 2.7]);
}

// Lay a block out in two halves, either way round: R(u0, u1, v0, v1) gives a
// rect whose u axis is x or z depending on the flip.
function halves(rng) {
  const flip = rng.chance(0.5);
  return (u0, u1, v0, v1) => (flip ? [v0, u0, v1, u1] : [u0, v0, u1, v1]);
}

function industrial(B) {
  const { rng } = B;
  const a = B0 + 3, b = B1 - 3, m = CELL / 2, R = halves(rng);
  // Two or three sheds of their own heights, a service alley between each.
  const n = rng.int(2, 3), alley = 4.5, len = (b - a - alley * (n - 1)) / n;
  for (let i = 0; i < n; i++) {
    const v0 = a + i * (len + alley);
    const r = R(a, m - 2 - (rng.chance(0.35) ? 7 : 0), v0, v0 + len);
    shed(B, r[0], r[1], r[2], r[3], rng.range(7, 15));
  }
  const kind = rng.int(0, 2);
  if (kind === 0) {
    for (const u of [m + 9, m + 22]) for (const v of [a + 9, m, b - 9]) {
      if (rng.chance(0.15)) continue;
      const p = R(u, u, v, v);
      tank(B, p[0], p[1], rng.range(3.5, 5), rng.range(8, 16));
    }
  } else if (kind === 1) {
    const r = R(m + 2, b, a, m + 4);
    shed(B, r[0], r[1], r[2], r[3], rng.range(8, 12));
    const p = R(m + 15, m + 15, b - 10, b - 10);
    stack(B, p[0], p[1], 2.2, rng.range(38, 62));
  } else {
    containers(B, R(m + 3, b, a, b), 2);
    const p = R(m + 1, m + 1, m, m);
    floodlight(B, p[0], p[1]);
  }
  yard(B);
}

function harbour(B) {
  const { rng } = B;
  const a = B0 + 3, b = B1 - 3, m = CELL / 2, R = halves(rng);
  containers(B, R(a, m - 4, a, b), 4);
  const [dx, dz] = B.sea || rng.pick([[1, 0], [-1, 0], [0, 1], [0, -1]]);
  if (rng.chance(0.65)) {
    const p = R(m + 14, m + 14, m, m);
    crane(B, p[0], p[1], dx, dz);
    containers(B, R(m + 2, b, a, a + 14), 4);
  } else {
    const r = R(m + 2, b, a + 2, b - 14);
    shed(B, r[0], r[1], r[2], r[3], rng.range(10, 14));
  }
  const p = R(m - 1, m - 1, m, m);
  floodlight(B, p[0], p[1], 20);
}

// ---------------------------------------------------------------------------
// Landmarks: one block each, placed by map.js

// Sign standing on a roof, readable from both sides.
function roofSign(B, cx, cz, y, w, sign, alongX) {
  const { S, G } = B;
  const h = w / 2, rx = alongX ? 1 : 0, rz = alongX ? 0 : 1, o = 0.14;
  const ex = rx * (w / 2 + 0.2) + rz * 0.1, ez = rz * (w / 2 + 0.2) + rx * 0.1;
  S.box(cx - ex, y, cz - ez, cx + ex, y + 2.2 + h, cz + ez, METAL, { bottom: true });
  const c = scale(sign.col, 1.3);
  G.quad(cx + rz * o, y + 2 + h / 2, cz + rx * o, rx, -rz, w, h, sign.uv, c, 0);
  G.quad(cx - rz * o, y + 2 + h / 2, cz - rx * o, -rx, rz, w, h, sign.uv, c, 0);
}

const LANDMARK = {
  // The tallest tower on the island, gold-edged with a pink halo.
  tower(B) { megatower(B, { h1: 240, neon: lin(0xffd319), halo: lin(0xff2a6d) }); },

  // A big pink-lit hotel with its name on the roof.
  hotel(B) {
    const { S, G, cols, rng } = B;
    const wall = lin(0x4a3a52), dark = scale(wall, 0.6), pink = scale(lin(0xff2a6d), 2.4), seed = rng();
    const stage = (inset, y0, y1, type, tint) => {
      const a = B0 + inset, b = B1 - inset, [cw, ch] = CELLS[type];
      S.box(a, y0, a, b, y1, b, wall, { type, seed: seed + inset * 0.01, tint, cw, ch, top: -1 });
      S.box(a - 0.5, y1 - 0.6, a - 0.5, b + 0.5, y1 + 0.3, b + 0.5, dark, { bottom: true });
      cols.push({ x0: a, x1: b, z0: a, z1: b, y0: y0 === SLAB_H ? 0 : y0, y1: y1 + 0.3 });
      return { x0: a, x1: b, z0: a, z1: b };
    };
    const podium = stage(5, SLAB_H, 9, 4, 0);
    const shaft = stage(10, 9, 92, 1, 3);
    stage(17, 92, 112, 1, 0);
    for (const [cx, cz] of [[shaft.x0, shaft.z0], [shaft.x1, shaft.z0], [shaft.x0, shaft.z1], [shaft.x1, shaft.z1]]) {
      G.box(cx - 0.3, 10, cz - 0.3, cx + 0.3, 91, cz + 0.3, pink);
    }
    for (const y of [36, 64, 90.4]) {
      const o = 0.15, a = shaft.x0, b = shaft.x1;
      G.box(a - o, y, a - o, b + o, y + 0.4, a, pink); G.box(a - o, y, b, b + o, y + 0.4, b + o, pink);
      G.box(a - o, y, a, a, y + 0.4, b, pink); G.box(b, y, a, b + o, y + 0.4, b, pink);
    }
    const mid = CELL / 2, hotelSign = { uv: SIGN_H.HOTEL, col: lin(0x05d9e8) };
    roofSign(B, mid, mid - 6, 112.3, 26, hotelSign, true);
    roofSign(B, mid - 6, mid, 112.3, 26, hotelSign, false);
    for (let f = 0; f < 4; f++) {
      const pf = frame(podium.x0, podium.z0, podium.x1, podium.z1, f), half = pf.w / 2;
      faceDecor(B, { ...pf, w: half }, SLAB_H, 9);
      faceDecor(B, { ...pf, ox: pf.ox + pf.tx * half, oz: pf.oz + pf.tz * half, w: half }, SLAB_H, 9);
    }
  },

  // Lighthouse on the harbour shore. Its sweeping beam lives in landmarks.js.
  lighthouse(B) {
    const { S, G, cols } = B;
    const m = CELL / 2, white = lin(0xb8b4aa), red = lin(0x8a2a2a);
    S.box(m - 6, SLAB_H, m - 6, m + 6, 5, m + 6, STONE);
    cols.push({ x0: m - 6, x1: m + 6, z0: m - 6, z1: m + 6, y0: 0, y1: 5 });
    let y = 5;
    [4.2, 3.8, 3.4, 3.0].forEach((w, i) => {
      S.box(m - w, y, m - w, m + w, y + 9, m + w, i % 2 ? red : white, { top: i === 3 ? 0 : -1 });
      cols.push({ x0: m - w, x1: m + w, z0: m - w, z1: m + w, y0: y, y1: y + 9 });
      y += 9;
    });
    S.box(m - 4.4, y, m - 4.4, m + 4.4, y + 0.8, m + 4.4, METAL, { bottom: true });
    cols.push({ x0: m - 4.4, x1: m + 4.4, z0: m - 4.4, z1: m + 4.4, y0: y, y1: y + 0.8 });
    G.box(m - 2, y + 1.2, m - 2, m + 2, y + 5.2, m + 2, [3.2, 2.8, 1.8]);
    S.box(m - 2.6, y + 5.2, m - 2.6, m + 2.6, y + 6.4, m + 2.6, red, { bottom: true });
    S.box(m - 0.25, y + 6.4, m - 0.25, m + 0.25, y + 8.6, m + 0.25, METAL);
    containers(B, [B0 + 3, B0 + 3, B1 - 3, B0 + 15], 3);
    floodlight(B, B1 - 8, B1 - 8);
  },

  // Power station: one long hall and three tall chimneys.
  chimneys(B) {
    const a = B0 + 3, b = B1 - 3, m = CELL / 2;
    shed(B, a, a, b, m - 4, 18);
    stack(B, a + 12, m + 16, 3, 96);
    stack(B, m, m + 16, 3, 112);
    stack(B, b - 12, m + 16, 3, 100);
    tank(B, a + 8, b - 6, 4, 10);
    tank(B, b - 8, b - 6, 4, 12);
  },

  // Five-tier pagoda in the southern park.
  pagoda(B) {
    const { S, G, D, cols } = B;
    const m = CELL / 2, gy = lawn(B);
    const wood = lin(0x5a1e22), roof = lin(0x1f3a3a), lantern = scale(lin(0xff7a2a), 2.4);
    S.box(m - 9, gy, m - 9, m + 9, gy + 1.2, m + 9, STONE);
    cols.push({ x0: m - 9, x1: m + 9, z0: m - 9, z1: m + 9, y0: 0, y1: gy + 1.2 });
    let y = gy + 1.2;
    for (const w of [6, 5.2, 4.4, 3.6, 2.8]) {
      S.box(m - w, y, m - w, m + w, y + 5.2, m + w, wood, { top: -1 });
      cols.push({ x0: m - w, x1: m + w, z0: m - w, z1: m + w, y0: y, y1: y + 5.7 });
      // Paper-screen windows on all four sides.
      const k = w * 0.62, c = [1.1, 0.62, 0.25];
      G.box(m - k, y + 1.6, m - w - 0.06, m + k, y + 3.6, m - w, c); G.box(m - k, y + 1.6, m + w, m + k, y + 3.6, m + w + 0.06, c);
      G.box(m - w - 0.06, y + 1.6, m - k, m - w, y + 3.6, m + k, c); G.box(m + w, y + 1.6, m - k, m + w + 0.06, y + 3.6, m + k, c);
      const e = w + 2.2;
      S.box(m - e, y + 5.2, m - e, m + e, y + 5.7, m + e, roof, { bottom: true });
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        S.box(m + sx * e - 0.5, y + 5.7, m + sz * e - 0.5, m + sx * e + 0.5, y + 6.2, m + sz * e + 0.5, roof);
        G.box(m + sx * (e - 0.4) - 0.2, y + 4.4, m + sz * (e - 0.4) - 0.2, m + sx * (e - 0.4) + 0.2, y + 5.0, m + sz * (e - 0.4) + 0.2, lantern);
      }
      y += 5.7;
    }
    S.box(m - 0.2, y, m - 0.2, m + 0.2, y + 6, m + 0.2, METAL);
    G.box(m - 0.35, y + 6, m - 0.35, m + 0.35, y + 6.8, m + 0.35, [3, 2.2, 0.6]);
    D.rect(m - 22, m - 22, m + 22, m + 22, gy + 0.05, scale(lin(0xff7a2a), 0.5));
    grove(B, gy, [m - 11, m - 11, m + 11, m + 11], 26);
  },

  // Ferris wheel on the east shore. The wheel itself turns in landmarks.js;
  // this is the square it stands on and the two pylons that carry it.
  wheel(B) {
    const { S, G, cols } = B;
    const m = CELL / 2;
    for (const sx of [-3.6, 3.6]) {
      S.box(m + sx - 1, SLAB_H, m - 1, m + sx + 1, 39.5, m + 1, METAL);
      cols.push({ x0: m + sx - 1, x1: m + sx + 1, z0: m - 1, z1: m + 1, y0: 0, y1: 39.5 });
      S.box(m + sx - 0.6, SLAB_H, m - 9, m + sx + 0.6, 1.2, m + 9, METAL);
    }
    G.box(m - 4.6, 37.6, m - 0.5, m + 4.6, 38.4, m + 0.5, [2.6, 2.2, 1.2]);
    for (const [x, z] of [[B0 + 9, B0 + 9], [B1 - 9, B0 + 9], [B0 + 9, B1 - 9], [B1 - 9, B1 - 9]]) {
      plazaLot(B, { x0: x - 6, x1: x + 6, z0: z - 6, z1: z + 6 });
    }
  },
};

// Open water. Small boats lie moored where the block touches the harbour.
function seaBlock(B, cx, cz) {
  const { S, G, D, rng } = B;
  S.box(0, WATER_Y - 2, 0, CELL, WATER_Y, CELL, WATER, { top: 10, sides: false });
  const sides = [[-1, 0], [1, 0], [0, -1], [0, 1]].filter(([dx, dz]) => cell(cx + dx, cz + dz) === 'H');
  for (const [dx, dz] of sides) {
    const n = rng.int(1, 2);
    for (let i = 0; i < n; i++) {
      // Boat lying alongside the quay, 4 m off it.
      const along = rng.range(12, CELL - 22), len = rng.range(8, 13), wid = 3;
      const off = dx < 0 || dz < 0 ? 4 : CELL - 4 - wid;
      const [x0, z0, x1, z1] = dx ? [off, along, off + wid, along + len] : [along, off, along + len, off + wid];
      S.box(x0, WATER_Y - 0.4, z0, x1, WATER_Y + 1.1, z1, scale(rng.pick(B.pal.boxes), 0.6));
      const cabin = dx ? [x0 + 0.4, z0 + len * 0.55, x1 - 0.4, z1 - 1] : [x0 + len * 0.55, z0 + 0.4, x1 - 1, z1 - 0.4];
      S.box(cabin[0], WATER_Y + 1.1, cabin[1], cabin[2], WATER_Y + 2.9, cabin[3], lin(0x6a6a70));
      G.box(cabin[0] - 0.04, WATER_Y + 1.8, cabin[1] - 0.04, cabin[2] + 0.04, WATER_Y + 2.4, cabin[3] + 0.04, [1.3, 0.85, 0.4]);
      D.rect(x0 - 5, z0 - 5, x1 + 5, z1 + 5, WATER_Y + 0.05, [0.4, 0.26, 0.12]);
    }
  }
}

// Sea wall, mooring lights and the shimmer of the district on the water, on
// every side of a land block that faces the sea. Returns the seaward direction.
function quay(B, cx, cz, glow) {
  const { S, G, D, cols } = B;
  let sea = null;
  for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    if (cell(cx + dx, cz + dz) !== '~') continue;
    sea = [dx, dz];
    const lo = dx < 0 || dz < 0, e0 = lo ? 0 : CELL - 0.6, e1 = lo ? 0.6 : CELL;
    const [x0, z0, x1, z1] = dx ? [e0, 0, e1, CELL] : [0, e0, CELL, e1];
    S.box(x0, WATER_Y - 2, z0, x1, QUAY_H, z1, STONE);
    cols.push({ x0, x1, z0, z1, y0: WATER_Y - 2, y1: QUAY_H });
    for (let u = 5; u < CELL; u += 10) {
      const [bx, bz] = dx ? [(e0 + e1) / 2, u] : [u, (e0 + e1) / 2];
      G.box(bx - 0.15, QUAY_H, bz - 0.15, bx + 0.15, QUAY_H + 0.3, bz + 0.15, scale(glow, 2));
    }
    for (const u of [CELL * 0.25, CELL * 0.75]) {
      const out = lo ? -22 : CELL + 22;
      const [px, pz] = dx ? [out, u] : [u, out];
      D.rect(px - (dx ? 24 : 20), pz - (dz ? 24 : 20), px + (dx ? 24 : 20), pz + (dz ? 24 : 20), WATER_Y + 0.06, scale(glow, 0.3));
    }
  }
  return sea;
}

export function genChunk(cx, cz, mats) {
  const letter = cell(cx, cz), kind = DISTRICTS[letter].kind;
  const rng = makeRng(hash2i(cx, cz, WORLD_SEED));
  const S = new SolidBuilder(), G = new GlowBuilder(WHITE_UV), D = new DecalBuilder();
  const cols = [];
  const pal = LOOK[letter];
  const B = { S, G, D, rng, cols, pal, st: pal.st, lamp: pal.lamps[0], sea: null, used: new Set() };

  if (kind === 'water') {
    seaBlock(B, cx, cz);
  } else {
    // The street is shared with the block across it, so it keeps the island's own wash:
    // a district begins at its kerb.
    S.box(0, -1, 0, CELL, 0, CELL, ASPHALT, { top: 8, sides: false });
    S.zone = pal.zone;
    S.box(B0, 0, B0, B1, SLAB_H, B1, pal.pave, { top: 9 });
    cols.push({ x0: B0, x1: B1, z0: B0, z1: B1, y0: -1, y1: SLAB_H });

    const working = kind === 'industry' || kind === 'harbour';
    const lampCol = B.lamp = kind === 'night' ? rng.pick(pal.lamps) : pal.lamps[0];
    B.sea = quay(B, cx, cz, lampCol);

    const lm = landmarkAt(cx, cz);
    if (lm) {
      LANDMARK[lm.id](B);
    } else if (kind === 'industry') {
      industrial(B);
    } else if (kind === 'harbour') {
      harbour(B);
    } else if (kind === 'park') {
      park(B);
    } else if (kind === 'centre' && coreDepth(cx, cz) >= 2 && rng.chance(0.14)) {
      megatower(B);
    } else {
      const lots = [];
      splitLots(rng, { x0: B0 + 3, x1: B1 - 3, z0: B0 + 3, z1: B1 - 3 }, 0, lots);
      const hBase = kind === 'centre' ? CORE_HEIGHT[Math.min(3, coreDepth(cx, cz))] : HEIGHT[letter];
      for (const lot of lots) {
        if (lot.depth > 0 && rng.chance(B.st.plaza)) plazaLot(B, lot);
        else building(B, lot, hBase * rng.range(0.4, 1.5));
      }
    }

    // Street lamps on the kerb, arms out over the road. Fewer in working districts.
    for (const u of working ? [B0 + 11, B1 - 11] : [B0 + 11, CELL / 2, B1 - 11]) {
      lamp(B, B0 + 0.7, u, -1, 0, SLAB_H, lampCol);
      lamp(B, B1 - 0.7, u, 1, 0, SLAB_H, lampCol);
      lamp(B, u, B0 + 0.7, 0, -1, SLAB_H, lampCol);
      lamp(B, u, B1 - 0.7, 0, 1, SLAB_H, lampCol);
    }
    // Trees along the kerb in the residential districts.
    if (kind === 'res') {
      for (const u of [B0 + 22, B1 - 22]) {
        if (rng.chance(0.7)) tree(B, B0 + 1, u, SLAB_H);
        if (rng.chance(0.7)) tree(B, B1 - 1, u, SLAB_H);
        if (rng.chance(0.7)) tree(B, u, B0 + 1, SLAB_H);
        if (rng.chance(0.7)) tree(B, u, B1 - 1, SLAB_H);
      }
    }
    // Lantern strings span the streets on this block's west and north sides,
    // so they need land on the far side to hang from.
    const strings = working || kind === 'park' ? 0 : B.st.strings;
    if (cell(cx - 1, cz) !== '~' && rng.chance(strings)) { const n = rng.int(1, 3); for (let i = 0; i < n; i++) lanternString(B, true, rng.range(B0 + 6, B1 - 6)); }
    if (cell(cx, cz - 1) !== '~' && rng.chance(strings)) { const n = rng.int(1, 3); for (let i = 0; i < n; i++) lanternString(B, false, rng.range(B0 + 6, B1 - 6)); }
  }

  const ox = cx * CELL, oz = cz * CELL;
  for (const c of cols) { c.x0 += ox; c.x1 += ox; c.z0 += oz; c.z1 += oz; }
  const group = new THREE.Group();
  group.position.set(ox, 0, oz);
  const solid = new THREE.Mesh(S.build(), mats.solid);
  const glow = new THREE.Mesh(G.build(), mats.glow);
  const decal = new THREE.Mesh(D.build(), mats.decal);
  decal.renderOrder = 2;
  group.add(solid, glow, decal);
  group.updateMatrixWorld(true);
  group.matrixAutoUpdate = false;
  for (const m of group.children) m.matrixAutoUpdate = false;
  return { cx, cz, group, colliders: cols };
}

const key = (cx, cz) => (cx + 32768) * 65536 + (cz + 32768);

// Streams chunks in around a focus point and answers collision queries.
export class City {
  constructor(scene, mats) {
    this.scene = scene;
    this.mats = mats;
    this.chunks = new Map();
    this.queue = [];
    this.center = null;
  }

  update(px, pz, budget = 1) {
    const ccx = Math.floor(px / CELL), ccz = Math.floor(pz / CELL);
    if (!this.center || this.center[0] !== ccx || this.center[1] !== ccz) {
      this.center = [ccx, ccz];
      const keep = (VIEW_R + 1.5) ** 2;
      for (const [k, ch] of this.chunks) {
        if ((ch.cx - ccx) ** 2 + (ch.cz - ccz) ** 2 > keep) {
          this.scene.remove(ch.group);
          for (const m of ch.group.children) m.geometry.dispose();
          this.chunks.delete(k);
        }
      }
      this.queue.length = 0;
      const r2 = (VIEW_R + 0.5) ** 2;
      for (let dz = -VIEW_R; dz <= VIEW_R; dz++) {
        for (let dx = -VIEW_R; dx <= VIEW_R; dx++) {
          const d2 = dx * dx + dz * dz;
          if (d2 > r2 || this.chunks.has(key(ccx + dx, ccz + dz))) continue;
          this.queue.push([ccx + dx, ccz + dz, d2]);
        }
      }
      this.queue.sort((a, b) => b[2] - a[2]); // nearest last, popped first
    }
    while (budget-- > 0 && this.queue.length) {
      const [cx, cz] = this.queue.pop();
      const ch = genChunk(cx, cz, this.mats);
      this.chunks.set(key(cx, cz), ch);
      this.scene.add(ch.group);
    }
  }

  isLand(x, z) { return isLand(x, z); }

  // May a walker step to (x, z)? Anywhere on the island; the sea is the only edge.
  walkable(x, z) { return isLand(x, z); }

  // Buildings never reach into the street, so a point only needs its own chunk.
  boxesAt(x, z) {
    const ch = this.chunks.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    return ch ? ch.colliders : null;
  }

  // Highest surface under (x, z) that something standing at height y can use.
  surfaceAt(x, z, y, step = 0.55) {
    let s = 0;
    const boxes = this.boxesAt(x, z);
    if (boxes) {
      for (const b of boxes) {
        if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && b.y1 <= y + step && b.y1 > s) s = b.y1;
      }
    }
    return s;
  }

  inside(x, y, z) {
    const boxes = this.boxesAt(x, z);
    if (!boxes) return false;
    for (const b of boxes) {
      if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && y > b.y0 && y < b.y1) return true;
    }
    return false;
  }

  // Everything solid within pad metres of the straight line that starts at (x, z)
  // and runs len metres along the unit direction (ux, uz): visit(box, t) for each,
  // t being how far along the line it is first met.
  along(x, z, ux, uz, len, pad, visit) {
    const xe = x + ux * len, ze = z + uz * len;
    const c0 = Math.floor((Math.min(x, xe) - pad) / CELL), c1 = Math.floor((Math.max(x, xe) + pad) / CELL);
    const r0 = Math.floor((Math.min(z, ze) - pad) / CELL), r1 = Math.floor((Math.max(z, ze) + pad) / CELL);
    for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) {
      const ch = this.chunks.get(key(cx, cz));
      if (!ch) continue;
      for (const b of ch.colliders) {
        let t0 = 0, t1 = len;
        if (Math.abs(ux) < 1e-6) { if (x < b.x0 - pad || x > b.x1 + pad) continue; }
        else {
          const a = (b.x0 - pad - x) / ux, c = (b.x1 + pad - x) / ux;
          t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
        }
        if (Math.abs(uz) < 1e-6) { if (z < b.z0 - pad || z > b.z1 + pad) continue; }
        else {
          const a = (b.z0 - pad - z) / uz, c = (b.z1 + pad - z) / uz;
          t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
        }
        if (t0 <= t1) visit(b, t0);
      }
    }
  }

  // Push a standing cylinder (feet at pos.y) out of walls. Mutates pos.
  collideWalker(pos, radius, height, step = 0.55) {
    const boxes = this.boxesAt(pos.x, pos.z);
    if (!boxes) return;
    for (const b of boxes) {
      if (b.y1 <= pos.y + step || b.y0 >= pos.y + height) continue;
      const qx = Math.max(b.x0, Math.min(pos.x, b.x1)), qz = Math.max(b.z0, Math.min(pos.z, b.z1));
      const dx = pos.x - qx, dz = pos.z - qz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2), push = (radius - d) / d;
        pos.x += dx * push; pos.z += dz * push;
      } else {
        // Centre is inside the box: leave through the nearest side.
        const l = pos.x - b.x0, r = b.x1 - pos.x, n = pos.z - b.z0, f = b.z1 - pos.z;
        const m = Math.min(l, r, n, f);
        if (m === l) pos.x = b.x0 - radius; else if (m === r) pos.x = b.x1 + radius;
        else if (m === n) pos.z = b.z0 - radius; else pos.z = b.z1 + radius;
      }
    }
  }

  // Push a sphere out of boxes and the ground, and kill velocity into them.
  // Returns true if it is resting on something.
  collideSphere(pos, r, vel) {
    let grounded = false;
    const boxes = this.boxesAt(pos.x, pos.z);
    if (boxes) {
      for (const b of boxes) {
        const qx = Math.max(b.x0, Math.min(pos.x, b.x1));
        const qy = Math.max(b.y0, Math.min(pos.y, b.y1));
        const qz = Math.max(b.z0, Math.min(pos.z, b.z1));
        let nx = pos.x - qx, ny = pos.y - qy, nz = pos.z - qz;
        const d2 = nx * nx + ny * ny + nz * nz;
        if (d2 >= r * r) continue;
        let pen;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          nx /= d; ny /= d; nz /= d; pen = r - d;
        } else {
          const opts = [[pos.x - b.x0, -1, 0, 0], [b.x1 - pos.x, 1, 0, 0], [b.y1 - pos.y, 0, 1, 0], [pos.z - b.z0, 0, 0, -1], [b.z1 - pos.z, 0, 0, 1]];
          let best = opts[0];
          for (const o of opts) if (o[0] < best[0]) best = o;
          nx = best[1]; ny = best[2]; nz = best[3]; pen = best[0] + r;
        }
        pos.x += nx * pen; pos.y += ny * pen; pos.z += nz * pen;
        const vn = vel.x * nx + vel.y * ny + vel.z * nz;
        if (vn < 0) { vel.x -= vn * nx * 1.15; vel.y -= vn * ny * 1.15; vel.z -= vn * nz * 1.15; }
        if (ny > 0.7) grounded = true;
      }
    }
    // Over the sea a car can drop to just above the water.
    const floor = (cellAt(pos.x, pos.z) === '~' ? WATER_Y + 0.4 : 0) + r;
    if (pos.y < floor) { pos.y = floor; if (vel.y < 0) vel.y = 0; grounded = true; }
    return grounded;
  }
}
