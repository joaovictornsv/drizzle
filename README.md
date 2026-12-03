# Drizzle

A quiet cyberpunk island city in the rain. Walk the streets in first person, or take
the hover car up between the towers and out over the bay. There is nothing to win; it
is a place to look at.

"Drizzle" is a working title: change it in `index.html`.

## Run

```
npm install
npm run dev
```

Open the address Vite prints, click, and wander. `npm run build` writes a static
site to `dist/`.

## The island

The city is one fixed island, 24 x 24 blocks, the same every time. Press `M` for the map.

| District | What it is |
| --- | --- |
| Downtown | The towers in the middle, tallest at the core |
| Lantern Quarter | The old town: neon, shopfronts, lanterns over the streets |
| Misty Hollow, Dawnside, Stillwater | Residential: lower, warmer, tree-lined |
| Foundry District | Industry: sheds, tanks, chimneys |
| Old Docks | The harbour: containers, cranes, moored boats |
| Cherry Garden, Pagoda Square | Parks |

Six landmarks are marked on the map: Drizzle Tower, the Lotus Hotel, the Dock
Lighthouse, Three Chimneys, the Pagoda and the Dawn Wheel (a ferris wheel). The name of
a district or landmark appears when you arrive.

Spare cars are parked at the kerb about every three blocks (dots on the map). If you
lose yours, take any of them; the one you leave stays where you left it.

You cannot walk into the water or step out of the car over it, and far out over the
bay the car is pushed back toward the island.

## Controls

| On foot | |
| --- | --- |
| Move / look | W A S D / mouse |
| Run / jump | Shift / Space |
| Get in a car | E (when next to yours, or any car parked at the kerb) |

| Flying | |
| --- | --- |
| Thrust / turn | W S / A D |
| Up / down | Space / Shift |
| Look around | Mouse |
| Cruise along the street | C |
| Step out | E (when landed: street, rooftop or terrace) |

Any time: `V` switches speed (slow / normal / fast) for whichever you are doing, walking
or flying; `M` map of the island, hold `T` to let time pass, `H` hide the display, `Esc` pause and `Esc` again (or a click) to continue.

Rain: `R` switches the rainfall on or off (the streaks and their sound).

Sound: `1` / `2` music quieter / louder, `N` mute music; `3` / `4` rain sound quieter /
louder; `0` everything off. The pause screen has the same controls as sliders and
buttons, and the settings are remembered.

## How it is put together

Everything is generated in code: there are no models, textures or audio files.

| File | What it does |
| --- | --- |
| `src/map.js` | The island: one letter per block, district names, landmark positions |
| `src/city.js` | Builds each block in the style of its district, streams blocks in around you, answers collision queries |
| `src/landmarks.js`, `src/boats.js` | The moving parts: lighthouse beam, ferris wheel, boats circling the island |
| `src/mapview.js` | The map screen |
| `src/materials.js` | Shaders for windows, wet streets and neon; draws the pixel-art sign atlas |
| `src/geo.js` | Builds box geometry for the three kinds of mesh: lit, glowing, ground light pools |
| `src/sky.js` | Day/night cycle: sky, fog, light and how many windows are lit |
| `src/rain.js` | Rain streaks around the camera |
| `src/player.js`, `src/car.js` | Walking and flying, and the chase camera |
| `src/parked.js` | Spare cars parked around the island |
| `src/traffic.js`, `src/peds.js` | Sky-lane traffic, airships, pedestrians |
| `src/audio.js` | Rain and the generative music (Web Audio) |
| `src/main.js` | Renderer, bloom, HUD and the game loop |

Things to tweak first: the layout and the place names in `src/map.js` (redraw the grid
of letters to reshape the island; rename anything in the two tables below it);
the `STYLE` table in `src/city.js` for how each district looks; `WORLD_SEED`, street
width and view distance in `src/config.js`;
the hour-by-hour look in the `KEYS` table in `src/sky.js`; sign words and colours at the
bottom of `src/materials.js`.
