# Project settings

Drizzle: a calm walking game in the browser, built with three.js and Vite. Everything is generated in code.

- **Base branch:** `main`
- **Checks before a PR:** `npm run build`, plus `/perf-check` (`npm run perf`) for any change that can touch what is drawn or built each frame. Neither is needed for a docs-only change.
- **Run the app:** `npm run dev` → http://localhost:5173.
- **Test login:** none.
- **Release:** none. The game is hosted on Cloudflare Workers at https://drizzle.joaovictornsv.workers.dev/. **Every push to `main` deploys it**: Cloudflare builds it ("Workers Builds: drizzle" check), set up in its dashboard, not in this repo. Pull requests get no check. The Docker image (`Dockerfile`, `nginx.conf`) is only for self-hosting. There are no tags or releases.
- **Models and Effort:**
  - Sonnet · medium: palette and value tuning, small fixes in one place.
  - Sonnet · high: a bigger rendering change with a clear plan (an atlas, a shader).
  - Opus · high: filling in a place (taste, under a perf budget), new systems shared by maps such as weather.
  - Fable · high for the plan and look of a new map; Opus · high (`xhigh` for indoor maps) to build it after the user approves the look.

## Testing a change

There is no test suite: the `(TEST)` item in `implement-issue` is skipped with that reason. The `(QA)` item is a look at the change in the running game: open it in the browser the agent has (in T3 Code, the `preview_*` tools), walk or click the map to the place, take screenshots, and read the console for errors. Add `auto` to the URL (`/?auto`): without it the game waits behind its start screen and nothing moves. In the page, `window.__g` is the game: `g.stand(x, y, z, yaw, pitch)` puts you somewhere, and `g.input.keys.add('KeyW')` walks. For fixed views to compare, `node tools/perf.mjs shots --at='__perf.foot(x, z, yaw, pitch)'` is quicker. Sound, and how the controls feel, need the user: list them in the PR's Test plan.

`qa`, `release` and `publish-safety-check` come with the shared install and are not used here (`publish-safety-check` is installed per user).

## Project skills

Not in `INDEX.md`, which the shared install overwrites:

| When the user asks to... | Read |
| --- | --- |
| check, profile or improve performance, or find out if a change made the game slower | `.ai/skills/perf-check/SKILL.md` |
| record a video of the game, a walk or a flight | `.ai/skills/record-video/SKILL.md` |

## Project rules

- **Performance first.** Every feature, map and issue keeps the game as fast as it is. Issues carry a performance plan and a budget measured with `tools/perf.mjs` (reference numbers in `perf-check`). Use instancing, merged meshes, fog instead of transparent layers, emissive glow instead of real lights, and shaders built at load. One map is loaded at a time. In reviews, performance means frame time, GPU time, draw calls, block building, stalls on first look and allocations per frame.
- **Plan in issues before code.** The user plans work in issues and decides separately when to build it. Asked to create or update an issue, do only that, then ask before writing code.
- **Keep places simple.** No overdetailed places: a few big shapes and some light over many small props. For "fill it in" work, offer a short list of options, let the user pick, and say in the issue what is left out.
- **New maps must look different.** A map that reuses Cybercity's buildings, signs, palette and streets reads as Cybercity again (the Stack map was discarded for this). For a new map or a large visual feature, get a rough version on screen and show screenshots before building the systems around it. If it does not look clearly unlike what the game has, stop and ask.
- **Weather is per map.** Rain only in Cybercity. No flying vehicles on new maps; rides on rails or cables are fine.
