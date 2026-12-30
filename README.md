# Drizzle

Cybercity: a quiet cyberpunk city on an island, in the rain. Walk the streets in first
person, or take the hover car up between the towers and out over the bay. There is
nothing to win; it is a place to look at.

Play it at <https://drizzle.joaovictornsv.workers.dev/>.

"Drizzle" is a working title: change it in `index.html`.

## Run

```
npm install
npm run dev
```

Open the address Vite prints, click, and wander. `npm run build` writes a static
site to `dist/`.

## Cybercity

The city is one fixed island, 24 x 24 blocks, the same every time. Press `M` for the map.
Click any block on it, or a landmark or district in its list, to travel straight there
(on foot if you are walking, in the car if you are flying). `G` shows or hides a small
minimap in the top-right corner; it is off to begin with.

| District | What it is |
| --- | --- |
| Downtown | The towers in the middle, tallest at the core: cool steel and glass, cyan and white light |
| Lantern Quarter | The old town: neon, shopfronts, lanterns over the streets, all in warm reds and pinks |
| Misty Hollow | Residential, lower and tree-lined: sage and blue-grey walls, soft white light |
| Dawnside | Residential: peach and apricot walls, warm yellow light, golden trees |
| Stillwater | Residential: pale stone and grey-teal, cool lamps, hardly any neon |
| Foundry District | Industry: sheds, tanks, chimneys, in rust and soot under orange lamps |
| Old Docks | The harbour: containers, cranes, moored boats, navy sheds under cold white lamps |
| Cherry Garden, Pagoda Square | Parks |

Each district has its own soft palette (`PALETTE` in `src/city.js`), so a street tells you
where you are.

Six landmarks are marked on the map: Drizzle Tower, the Lotus Hotel, the Dock
Lighthouse, Three Chimneys, the Pagoda and the Dawn Wheel (a ferris wheel). The name of
a district or landmark appears when you arrive.

Spare cars are parked at the kerb about every three blocks (dots on the map). If you
lose yours, take any of them; the one you leave stays where you left it.

Most of the traffic flies, but a few cars and trucks keep to the streets. They drive on
the right, take turns at the crossings and stop for you. Stay in their lane, or leave a
car in it, and after a moment they lift over and carry on.

You cannot walk into the water or step out of the car over it, and far out over the
bay the car is pushed back toward the island.

## Routes

The game can walk or fly for you. Open the map (`M`); the Route column beside it plans
a list of places to pass through:

1. Switch "A click on a place" to **adds a stop**, then click blocks on the map, or
   places and districts in the list. Up to eight stops; `×` takes one out.
2. Choose what happens after the last stop: **stay there**, or **go round** (back to the
   first stop and through them all again, until you stop it).
3. Press **walk it** if you are on foot, **fly it** if you are in the car.

With several stops the first one is where the route begins, and you are taken there
first. With a single stop you set off from where you are. On foot the route keeps to
the pavements, crosses the streets at the corners and lets traffic go by before it steps
off the kerb. In the car it goes straight from stop to stop, about 55 m up (or as high
as you were flying when it began), and climbs over whatever is in the way.

It uses the settings that are already there: the walking pace or car speed (`V`), the
theme, the rain, the hidden display (`H`). While it runs the mouse still looks around,
on foot Shift still runs, and in the car Space and Shift raise and lower the height it
holds. The stop being headed for is named at the bottom of the screen, and the route is
drawn on the map and the minimap.

To take over, steer: `W` `A` `S` `D` or the arrow keys end the route at once, as does
**stop** in the Route column, travelling by map, or getting in or out of the car. Pausing
only holds it. The stops are remembered for next time.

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

Themes: `L` switches the look of the sky and light: Day & night (the clock runs, neon
nights and misty days), Cyberpunk, Mist, Dark, Sunny and Sunset. In every theme but the
first, time stands still. Rain is separate: any theme can be wet or dry, and the puddles dry up a few seconds after the rain stops.

Any time: `V` switches speed (slow / normal / fast) for whichever you are doing, walking
or flying; `M` map of Cybercity, hold `T` to let time pass (day & night theme only), `H` hide the display, `Esc` pause and `Esc` again (or a click) to continue.

Rain: `R` switches the rainfall on or off (the streaks and their sound).

Sound: `1` / `2` music quieter / louder, `N` mute music; `3` / `4` rain sound quieter /
louder; `0` everything off. The pause screen has the same controls as sliders and
buttons, and the settings are remembered.

## Deploy

The game is a static site: `npm run build` writes it to `dist`. It is hosted on
Cloudflare Workers at <https://drizzle.joaovictornsv.workers.dev/>. If the address
changes, update the `og:` and `twitter:` links in `index.html` too.

To host it yourself, `Dockerfile` builds the site and serves it with nginx on port
8080, so it runs anywhere a container does:

```sh
docker build -t drizzle . && docker run --rm -p 8080:8080 drizzle
```

## Performance

`npm run perf` runs the game in headless Chrome and measures it: frame times in a set
of scenes, GPU time per stage, how long blocks take to build, stalls on first look.
It can measure any commit without touching the working tree, which is how to tell
whether a change made things faster or slower:

```sh
npm run perf                      # frame times, working tree
npm run perf -- frames --ref=HEAD # the same for the last commit
npm run perf -- --help            # everything else
```

It needs Chrome (`CHROME=/path/to/chrome` if it is not `google-chrome`).
`.ai/skills/perf-check/SKILL.md` describes how to run a whole check and read the
numbers; Claude Code picks it up as the `perf-check` skill.

## How it is put together

Everything is generated in code: there are no models, textures or audio files.

`src/main.js` talks to the city through the object `makeWorld` in `src/cybercity.js` returns:
the ground and buildings, the vehicle, the chart, the route finder, its sky, words and
sound.

| File | What it does |
| --- | --- |
| `src/cybercity.js` | Cybercity as a map: puts the files below together for `main.js` |
| `src/map.js` | The island Cybercity stands on: one letter per block, district names, landmark positions |
| `src/city.js` | Builds each block in the style of its district, streams blocks in around you, answers collision queries |
| `src/landmarks.js`, `src/boats.js` | The moving parts: lighthouse beam, ferris wheel, boats circling the island |
| `src/mapview.js` | The map screen (click to travel, or to plan a route) and the minimap |
| `src/tour.js` | Routes: finds the way along the pavements, steers the walker and the car through the stops |
| `src/materials.js` | Shaders for windows, wet streets and neon; draws the pixel-art sign atlas |
| `src/geo.js` | Builds box geometry for the three kinds of mesh: lit, glowing, ground light pools |
| `src/sky.js` | Day/night cycle: sky, fog, light and how many windows are lit |
| `src/rain.js` | Rain streaks around the camera |
| `src/player.js`, `src/car.js` | Walking and flying, and the chase camera |
| `src/parked.js` | Spare cars parked around the island |
| `src/traffic.js`, `src/peds.js` | Sky-lane traffic, airships, pedestrians |
| `src/roads.js` | The cars and trucks that drive the streets |
| `src/audio.js` | Rain and the generative music (Web Audio) |
| `src/post.js` | From the scene to the screen: bloom, tone mapping and the lens (fringing, vignette, grain) |
| `src/main.js` | Renderer, HUD and the game loop |
| `tools/perf.mjs` | Performance checks, run in headless Chrome (not part of the game) |

Things to tweak first: the layout and the place names in `src/map.js` (redraw the grid
of letters to reshape the island; rename anything in the two tables below it);
the `STYLE` table in `src/city.js` for how each district looks; `WORLD_SEED`, street
width and view distance in `src/config.js`;
the hour-by-hour look in the `KEYS` table and the `THEMES` table in `src/sky.js`; sign words and colours at the
bottom of `src/materials.js`.
