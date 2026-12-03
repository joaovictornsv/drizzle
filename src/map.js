// The city is a fixed island, drawn here one character per block.
// North is up; column 0 is the west shore. Each block is CELL metres square.
//   C centre      N old town     R, E, S residential (north-west, east, south)
//   I industry    H harbour      P, Q parks          ~ water
import { CELL } from './config.js';

const ROWS = [
  '~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~RRRRPPPP~~~~~~~~',
  '~~~~~~RRRRRRPPPPEE~~~~~~',
  '~~~~RRRRRRRRPPPPEEEE~~~~',
  '~~~RRRRRRNNNPPPPEEEEE~~~',
  '~~RRRRRRNNNNNCCEEEEEEE~~',
  '~~RRRRRNNNNNCCCCCEEEEE~~',
  '~HRRRRNNNNNCCCCCCCEEEEE~',
  '~HHRRNNNNNCCCCCCCCEEEEE~',
  '~HHHHNNNNCCCCCCCCCCEEEE~',
  '~HHHHINNNCCCCCCCCCCEEEE~',
  '~HHHIIINCCCCCCCCCCEEEEE~',
  '~HHHIIIICCCCCCCCCCEEEEE~',
  '~HHIIIIIICCCCCCCCEEEEEE~',
  '~HHIIIIIIICCCCCCEEEEEE~~',
  '~~HIIIIIIISSCCCSSEEEEE~~',
  '~~HIIIIIISSSSSSSSSSSEE~~',
  '~~~IIIIISSSSSQQSSSSSS~~~',
  '~~~~IIISSSSSSQQSSSSS~~~~',
  '~~~~~~SSSSSSSSSSSS~~~~~~',
  '~~~~~~~~SSSSSSSS~~~~~~~~',
  '~~~~~~~~~~SSSS~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~',
];

export const SIZE = ROWS.length; // blocks per side
export const HALF = SIZE / 2; // block (0, 0) is just south-east of the middle
for (const r of ROWS) if (r.length !== SIZE) throw new Error(`map row "${r}" is ${r.length} wide, expected ${SIZE}`);

// kind selects the generator; the rest is how the place is presented.
export const DISTRICTS = {
  C: { name: 'Downtown', note: 'city centre', kind: 'centre', color: '#4fd8e6' },
  N: { name: 'Lantern Quarter', note: 'old town', kind: 'night', color: '#ff4f93' },
  R: { name: 'Misty Hollow', note: 'residential', kind: 'res', color: '#e8b27a' },
  E: { name: 'Dawnside', note: 'residential', kind: 'res', color: '#f0c890' },
  S: { name: 'Stillwater', note: 'residential', kind: 'res', color: '#d8a070' },
  I: { name: 'Foundry District', note: 'industry', kind: 'industry', color: '#e07a34' },
  H: { name: 'Old Docks', note: 'harbour', kind: 'harbour', color: '#7fa6f0' },
  P: { name: 'Cherry Garden', note: 'park', kind: 'park', color: '#f08ab8' },
  Q: { name: 'Pagoda Square', note: 'park', kind: 'park', color: '#f08ab8' },
  '~': { name: 'Drizzle Bay', note: 'open water', kind: 'water', color: '#0d1626' },
};

// One-of-a-kind places, by block column/row in the grid above.
const LM = [
  { id: 'tower', name: 'Drizzle Tower', col: 13, row: 9 },
  { id: 'hotel', name: 'Lotus Hotel', col: 7, row: 7 },
  { id: 'lighthouse', name: 'Dock Lighthouse', col: 1, row: 10 },
  { id: 'chimneys', name: 'Three Chimneys', col: 5, row: 14 },
  { id: 'pagoda', name: 'The Pagoda', col: 13, row: 17 },
  { id: 'wheel', name: 'Dawn Wheel', col: 22, row: 9 },
];
export const LANDMARKS = LM.map((l) => ({
  ...l, cx: l.col - HALF, cz: l.row - HALF,
  x: (l.col - HALF + 0.5) * CELL, z: (l.row - HALF + 0.5) * CELL, // centre of the block, world metres
}));

// District letter of block (cx, cz); everything off the grid is water.
export function cell(cx, cz) {
  const col = cx + HALF, row = cz + HALF;
  if (col < 0 || row < 0 || col >= SIZE || row >= SIZE) return '~';
  return ROWS[row][col];
}
export const cellAt = (x, z) => cell(Math.floor(x / CELL), Math.floor(z / CELL));
export const isLand = (x, z) => cellAt(x, z) !== '~';
export const landmarkAt = (cx, cz) => LANDMARKS.find((l) => l.cx === cx && l.cz === cz) || null;

// How many blocks deep into the centre a block is (1 at its edge). Drives
// tower height, so the skyline rises toward the middle.
export function coreDepth(cx, cz) {
  if (cell(cx, cz) !== 'C') return 0;
  for (let d = 1; d < SIZE; d++) {
    for (let dz = -d; dz <= d; dz++) for (let dx = -d; dx <= d; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) === d && cell(cx + dx, cz + dz) !== 'C') return d;
    }
  }
  return SIZE;
}
