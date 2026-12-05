---
name: perf-check
description: Run a performance check on the Drizzle game - measure frame time, GPU time, block building and first-look stalls with tools/perf.mjs, find what costs most, fix it and prove the fix. Use when asked to check, profile, benchmark or improve the game's performance or frame rate, or to find out whether a change made the game slower.
---

# Performance check

`tools/perf.mjs` runs the real game in headless Chrome and measures it. It starts its
own server and browser and removes everything it made when it ends, so it needs no
setup and can run while `npm run dev` is open.

```sh
node tools/perf.mjs --help                  # every command and option
node tools/perf.mjs                         # frames: the overall picture
node tools/perf.mjs frames --ref=HEAD       # the same, for the last commit
node tools/perf.mjs frames --map=village    # the village instead of the island
```

Every command takes `--map=village`. Each map has its own views, scenes and default
theme; a change to code both maps share (`src/main.js`, `src/materials.js`,
`src/geo.js`, `src/sky.js`, `src/audio.js`, `src/post.js`) is checked on both.

Needs Chrome (`CHROME=/path/to/chrome` if it is not `google-chrome`). A run takes
10 to 80 seconds.

## The steps

1. **Measure before changing anything.** Run `frames`, `gpu`, `gen` and `firstlook`
   and keep the output. Guesses about where the time goes are usually wrong here:
   the CPU side of a frame is about 3 ms, nearly all the rest is the GPU.
2. **Find what costs most.**
   - GPU: `gpu` splits a frame into scene, glow and final pass. `toggle --gpu`
     switches one thing off at a time (rain, neon, buildings, antialiasing, the
     facade shader) and shows what each is worth.
   - CPU: `frames --profile` lists the functions with the most self time per frame,
     `gen --profile` the same for building blocks.
   - Interface: `toggle` without `--gpu` measures the whole frame, which is the only
     way to see what HTML and CSS over the canvas cost (minimap, map, pause screen).
   - Something not in the list: `toggle --on='<js>' --off='<js>'`, where the code
     runs in the page and `g` is the game's debug handle (`window.__g` in `src/main.js`).
3. **Fix the largest thing first**, one change at a time, and measure after each.
4. **Prove the picture and the city did not change**, unless they were meant to:
   - `hash` must print the same fingerprint before and after any change to how
     blocks are built (`src/geo.js`, `src/city.js`, `src/map.js`; with `--map=village`,
     `src/village/land.js`, `town.js`, `build.js`, `kit.js`).
   - `shots --out=<dir>` before and after, then look at the pairs. Rain is hidden in
     them because it is random. Also try `--theme=sunny`: it is the brightest theme
     and shows mistakes in tone mapping and bloom that the dark ones hide. On the island
     there is a street view for each district and one where two meet (`border`);
     `--theme=cycle --hour=23` holds the day and night theme at night, and
     `--at='__perf.foot(x, z, yaw, pitch)'` adds a view of your own.
5. **Compare against the commit you started from** with `--ref=<commit>`, run right
   after the same command without it, and repeat the pair two or three times.
6. Run `npm run build`, then report: what was slow, what changed, the before and
   after numbers, what was measured and left alone, and what was not tested.

## Reading the numbers

- `frames` times are whole frames with the frame rate uncapped: CPU, GPU and the
  browser putting the canvas on the page. About 8 ms of each is the browser and the
  measurement itself, so a 17 ms frame here is a game comfortably over 60 fps.
  Compare runs with each other; do not read the fps as what a player sees.
- `gpu` times are the GPU's own, from timer queries, with no such overhead. They are
  the ones to trust for shader and resolution work.
- The game lowers its resolution by itself when frames are slow. The tool turns that
  off so runs can be compared, and measures at pixel ratio 1 unless `--dpr` says
  otherwise. Use `--dpr=1.5` for the heaviest case the game allows.
- This is a shared machine and single runs move by 10 to 20 %. Trust a difference
  only when it repeats. `toggle` already alternates with and without; for two
  commits, alternate the runs yourself.
- In a `--profile` list, `readPixels` and `uniformMatrix4fv` are the CPU waiting for
  the GPU to finish, not work of their own: read them as GPU time. `(program)` and
  `(idle)` are the browser.
- `blocks built` in `frames` is the time spent building city blocks in the frames
  that built any. Only `flight` streams blocks; its `max` is the hitch a player
  feels when flying fast.
- `firstlook` turns round three times on a fresh page. Only the first turn can meet
  a shader or a mesh for the first time, so a worst frame much above the other two
  turns is a stall on first sight.

## Rules

- Never `git stash`, `git checkout` or otherwise move the working tree to measure
  older code: other work may be going on in it. `--ref` checks the commit out in a
  temporary folder instead.
- Do not start a second copy of the tool while one is running: they share the GPU
  and both sets of numbers will be wrong.
- Pushing to `main` deploys the game. Measure and check the pictures first.
- A faster frame that looks different is a design change, not an optimisation. Say
  so and let the owner of the game choose.

## What the code already does, and why

Keep these when changing nearby code; each was measured.

- `src/post.js` draws the scene once into an antialiased HDR buffer, makes the glow
  from it, and puts the picture on screen in one last pass. Only the scene is
  multisampled and its depth is never copied out. The stock three.js chain
  (EffectComposer, bloom, output and lens passes) did the same work in about twice
  the GPU time.
- `Post.compile` builds every shader while the game loads. Without it each one is
  built when its object first comes into view and a frame takes 50 to 115 ms.
- The builders in `src/geo.js` write into typed arrays that are reused from block to
  block. Plain arrays made block building about twice as slow and left more for the
  garbage collector.
- A district's colours are chosen when its blocks are built (`PALETTE` in `src/city.js`)
  and go into the vertices. The two that the facade shader needs, window light and the
  street light on the lowest storeys, are looked up from its tables once a corner, in the
  vertex shader, and handed on flat. Looked up for every pixel they cost 0.3 ms a frame.

## Measured and left alone

- The map screen's `backdrop-filter: blur` costs about 1.5 ms a frame while the map
  is open, and the map itself about 3.5 ms. Removing the blur changes the look.
- The minimap and the pause screen cost about 1.5 ms a frame each, the HUD next to nothing.
- A depth pre-pass for the city gave no gain: the facade shader is not where
  overdraw hurts.
- What is left of the GPU time is spread over the facade shader and 4x
  antialiasing. Both are quality trade-offs.

- The village builds the heights of a block's ground when the block is first built, and
  only that block's: the slope at a block's edge takes single samples from next door
  (`edgeY` in `src/village/land.js`). Building the neighbours' heights too made the
  first block of a new row cost 5 to 7 ms.
- The village builds a block in steps and gives building about 2 ms a frame
  (`start`, `step` and `Village.update` in `src/village/build.js`). A block of the Old
  Town has twenty thousand corners and took 6 to 10 ms in one go; whole blocks a frame,
  as the island does it, was a hitch every time the town came into view.
- A block of open sea is told from nine points (`openSea`), not by working out its heights.
- The village's sea is one sheet drawn after the land (`renderOrder`), so its shader
  only runs where water shows. Lanes are painted on the ground by the ground's own
  shader from one small texture, not laid on it as more geometry.

## Reference numbers

Laptop with integrated Intel graphics, Chrome, 1920x993 at pixel ratio 1,
December 2026. Use them to judge whether a run looks sane, not as targets.

| Check | Result |
| --- | --- |
| `frames` street / downtown / skyline | 17 to 19 ms a frame |
| `frames` flight | 20 ms a frame; blocks built in 2 ms on average, 4 ms at worst |
| `gpu` street | 5.3 ms: scene 3.6, glow 0.9, final pass 0.9 |
| `gen` | 0.25 ms a block |
| `firstlook` | no frame over 35 ms on the first turn |
| `hash` | `d99e91a1` (changes whenever the city is meant to change) |
| Foundry / Docks blocks | about 950 / 2000 triangles a block (#19: +15% / +12% on 829 / 1774) |

The village (`--map=village`), same machine. A new map is expected to measure about
the same as the island.

| Check | Result |
| --- | --- |
| `frames` street / lane / high | 14 to 19 ms a frame |
| `frames` flight | 16 to 19 ms a frame; blocks built in 1.8 ms on average, under 4 ms at worst |
| `gpu` street | 5.2 to 5.7 ms, measured in turn with the island's street at 5.6 |
| `gen` | 0.12 ms a block |
| `firstlook` | no frame over 35 ms on the first turn that the later turns do not also have |
| `hash` | `7927310f` (neighbours never share a wall colour, #33) |

## Adding to the tool

Views (where to stand), scenes (what `frames` measures) and toggles are three
tables near the middle of `tools/perf.mjs`: `VIEWS`, `SCENES`, `TOGGLES`. Each entry
is a line of JavaScript that runs in the page. A new kind of measurement is a new
entry in `commands`.
