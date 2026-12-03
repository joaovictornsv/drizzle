// World layout. Streets run along multiples of CELL on both axes; each chunk
// is one CELL x CELL square with a city block in its centre.
export const CELL = 80;
export const STREET = 14;
export const HS = STREET / 2; // half street
export const SLAB_H = 0.3; // sidewalk height
export const VIEW_R = 6; // chunk radius kept loaded around the player
export const WORLD_SEED = 20261203;
export const MAX_ALT = 440;
export const WATER_Y = -1.6; // sea level; streets are at 0
export const SEA_LIMIT = 1350; // metres from the middle of the island a car may fly
