#!/usr/bin/env node
// Performance checks for Drizzle, run in headless Chrome against the real game.
//
//   node tools/perf.mjs [command] [options]        (or: npm run perf -- [command] [options])
//
// Commands
//   frames      (default) whole-frame time, draw calls and block streaming in a set of scenes
//   gpu         GPU time of each stage of a frame, from timer queries
//   toggle      what something costs: measured with it on and off, alternating
//   gen         how long city blocks take to build (--profile lists the hot functions)
//   hash        fingerprint of the whole generated city, to prove a change left it identical
//   firstlook   stalls while first looking round a fresh page (shaders, uploads)
//   shots       screenshots of the standard views, for comparing before and after
//
// Options
//   --ref=<git ref>   measure that commit instead of the working tree (in a temporary worktree)
//   --url=<url>       measure a server that is already running; the URL must end in ?auto
//   --dpr=<n>         device pixel ratio (default 1); the game itself never goes above 1.5
//   --map=<id>        which map: island (default) or village. Each has its own views and scenes
//   --only=a,b        only these scenes, views or toggles
//   --theme=<id>      theme to measure in (default: cyberpunk on the island, golden in the village)
//   --hour=<n>        with --theme=cycle: the hour the clock is held at (23 is deep night, 12 midday)
//   --profile         frames, gen: add a CPU profile, self time per function
//   --gpu             toggle: compare GPU time of the render instead of whole-frame time
//   --view=<name>     toggle: where to stand (island: street, downtown, skyline; village: street, lane, high; default street)
//   --repeat=<n>      toggle: on/off pairs per item (default 3)
//   --on=<js> --off=<js>   toggle: your own switch, JavaScript run in the page (g is window.__g)
//   --at=<js>         shots: one more view, called `at`, as JavaScript run in the page (e.g. --at='__perf.foot(x, z, yaw, pitch)')
//   --out=<dir>       where screenshots and --json go (default: a new temporary folder)
//   --json            frames: also save the results as JSON
//
// Needs Chrome. Set CHROME to its binary if it is not `google-chrome`.
// How to read the numbers, and how to run a whole check: .claude/skills/perf-check/SKILL.md
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const COMMANDS = ['frames', 'gpu', 'toggle', 'gen', 'hash', 'firstlook', 'shots'];
const args = process.argv.slice(2);
const command = args.find((a) => !a.startsWith('--')) || 'frames';
const has = (k) => args.includes(`--${k}`);
const opt = (k, d = '') => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const MAP = opt('map', 'island');
const only = opt('only') ? opt('only').split(',') : null;
const wanted = (name) => !only || only.includes(name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (v, n) => String(v).padStart(n);

if (has('help') || !COMMANDS.includes(command) || !['island', 'village'].includes(MAP)) {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1).filter((l, i, all) => all.slice(0, i + 1).every((x) => x.startsWith('//'))).map((l) => l.slice(3)).join('\n'));
  process.exit(has('help') ? 0 : 1);
}

// Everything this makes lives in one temporary folder, removed however the run ends.
const tmp = mkdtempSync(join(tmpdir(), 'drizzle-perf-'));
let chrome = null, server = null, tree = null;
const quietly = (fn) => { try { fn(); } catch (e) { if (process.env.PERF_DEBUG) console.error('cleanup:', e.message); } };

// The last of it, done at once. Runs when the process exits, whatever ended it
// (Vite, for one, exits by itself when the process is asked to terminate).
function sweep() {
  if (chrome) quietly(() => process.kill(-chrome.pid, 'SIGKILL')); // Chrome and its helpers: one process group
  if (tree) quietly(() => execFileSync('git', ['worktree', 'remove', '--force', tree], { cwd: ROOT, stdio: 'ignore' }));
  quietly(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  chrome = tree = null;
}
process.on('exit', sweep);

// The tidy way out: Chrome is asked to quit and given time to, so nothing is still writing to the folder.
async function cleanup() {
  if (chrome) {
    const gone = chrome.exitCode !== null || chrome.signalCode !== null ? true : new Promise((r) => chrome.once('exit', r));
    if (ws?.readyState === 1) ws.send(JSON.stringify({ id: ++seq, method: 'Browser.close' }));
    await Promise.race([gone, sleep(3000)]);
  }
  if (server) await server.close().catch(() => {});
  sweep();
}
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) process.on(signal, async () => { await cleanup(); process.exit(code); });

// --- the game, served ------------------------------------------------------
async function serve() {
  if (opt('url')) return opt('url');
  let root = ROOT;
  if (opt('ref')) {
    // Another commit, checked out beside this one: the working tree is not touched.
    root = join(tmp, 'tree');
    execFileSync('git', ['worktree', 'add', '--detach', root, opt('ref')], { cwd: ROOT, stdio: 'ignore' });
    tree = root;
    symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'));
  }
  const { createServer } = await import('vite');
  // No file watching: an edit made during a run must not reload the page under it.
  server = await createServer({
    root, configFile: false, logLevel: 'silent', cacheDir: join(tmp, 'vite'),
    server: { host: '127.0.0.1', port: 5199, hmr: false, watch: null, fs: { strict: false } },
  });
  await server.listen();
  return `http://127.0.0.1:${server.httpServer.address().port}/?auto${MAP === 'island' ? '' : `&map=${MAP}`}`;
}

// --- Chrome, driven over its debugging protocol ------------------------------
let ws, seq = 0;
const pending = new Map();
function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res, rej) => pending.set(id, { res, rej }));
}
async function page(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails));
  return r.result.value;
}
// Run statements in the page as an async function; g is the game's debug handle.
const run = (body) => page(`(async () => { const g = window.__g; ${body} })()`);

async function openChrome(url) {
  const profile = join(tmp, 'chrome');
  chrome = spawn(process.env.CHROME || 'google-chrome', [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--window-size=1920,1080', `--force-device-scale-factor=${opt('dpr', '1')}`,
    // Frames as fast as they can be made, so their length is their cost; GPU timer queries on.
    '--disable-gpu-vsync', '--disable-frame-rate-limit', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl-draft-extensions',
    '--no-first-run', '--no-default-browser-check', '--mute-audio', 'about:blank',
  ], { stdio: 'ignore', detached: true }); // its own process group, so its helpers can be stopped with it
  chrome.on('error', async (e) => { console.error(`Could not start Chrome (${e.message}). Set CHROME to its binary.`); chrome = null; await cleanup(); process.exit(1); });

  let port = 0;
  for (let i = 0; i < 100 && !port; i++) {
    const file = join(profile, 'DevToolsActivePort');
    if (existsSync(file)) port = Number(readFileSync(file, 'utf8').split('\n')[0]);
    else await sleep(100);
  }
  if (!port) throw new Error('Chrome did not start');
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
    if (!target) await sleep(100);
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') console.log('PAGE ERROR:', m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.log('PAGE ERROR:', m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 600));
    const p = m.id && pending.get(m.id);
    if (p) { pending.delete(m.id); if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result); }
  });
  await send('Page.enable'); await send('Runtime.enable'); await send('Profiler.enable');
  // The game lowers its resolution when frames are slow, but not while the tab is
  // hidden. Saying it is hidden keeps the resolution fixed, so runs can be compared.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(Document.prototype, 'hidden', { get: () => true });" });
  const t0 = Date.now();
  await send('Page.navigate', { url });
  for (let i = 0; ; i++) {
    if (await page('!!window.__g').catch(() => false)) break;
    if (i > 300) throw new Error(`The game did not start at ${url}`);
    await sleep(100);
  }
  const loadMs = Date.now() - t0;
  await page(PAGE_LIB);
  await run(`g.setTheme('${opt('theme', MAP === 'island' ? 'cyberpunk' : 'golden')}'); g.setRain(true);`);
  // The cycle's clock runs by itself: hold it, so two runs show the same hour.
  if (opt('hour')) await run(`Object.defineProperty(g.sky, 'hour', { get: () => ${Number(opt('hour'))}, set() {} });`);
  await sleep(4000); // the theme eases in, shaders finish building
  return loadMs;
}

// --- helpers that live in the page -------------------------------------------
const PAGE_LIB = `window.__perf = {
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),

  // One readback makes the GPU finish the frame, so the time between two of
  // these is what the frame really cost: CPU, GPU and the browser putting it on the page.
  finish() {
    const r = window.__g.renderer, gl = r.getContext();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.px || (this.px = new Uint8Array(4)));
    r.resetState();
  },

  // Call each(now, elapsed) once per frame, after the game has drawn it, for sec seconds.
  frames(sec, each) {
    return new Promise((done) => {
      const t0 = performance.now();
      const tick = () => {
        this.finish();
        const now = performance.now();
        each(now, now - t0);
        if (now - t0 < sec * 1000) requestAnimationFrame(tick); else done();
      };
      requestAnimationFrame(tick);
    });
  },

  stats(list) {
    const s = [...list].sort((a, b) => a - b), at = (p) => (s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : 0);
    const avg = s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0, f = (v) => +v.toFixed(2);
    return { n: s.length, avg: f(avg), p50: f(at(0.5)), p95: f(at(0.95)), max: f(at(1)) };
  },

  // Frame times, draw calls and the cost of building blocks, over sec seconds.
  async sample(sec) {
    const g = window.__g, info = g.renderer.info, dts = [], calls = [], tris = [], build = [];
    info.autoReset = false; info.reset();
    const update = g.city.update.bind(g.city);
    g.city.update = (x, z, budget) => {
      const queued = g.city.queue.length, t = performance.now();
      update(x, z, budget);
      if (queued || g.city.queue.length) build.push(performance.now() - t);
    };
    let last = 0;
    await this.frames(sec, (now) => {
      if (last) { dts.push(now - last); calls.push(info.render.calls); tris.push(info.render.triangles); }
      info.reset(); last = now;
    });
    delete g.city.update; info.autoReset = true;
    const frame = this.stats(dts);
    return {
      ...frame, fps: +(1000 / frame.avg).toFixed(1), slow: dts.filter((d) => d > 33.4).length,
      calls: Math.round(this.stats(calls).avg), tris: Math.round(this.stats(tris).avg),
      build: this.stats(build), pixelRatio: g.renderer.getPixelRatio(),
    };
  },

  // GPU time spent inside obj[name], per call, over sec seconds. Null without timer queries.
  async gpuTime(obj, name, sec) {
    const gl = window.__g.renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (!ext || !obj || !obj[name]) return null;
    const orig = obj[name], waiting = [], ms = [];
    obj[name] = function (...a) {
      const q = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      const r = orig.apply(this, a);
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      waiting.push(q);
      return r;
    };
    await this.frames(sec, () => {
      while (waiting.length && gl.getQueryParameter(waiting[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = waiting.shift();
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) ms.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(q);
      }
    });
    if (obj.hasOwnProperty(name) && orig === Object.getPrototypeOf(obj)[name]) delete obj[name]; else obj[name] = orig;
    return this.stats(ms);
  },

  machine() {
    const gl = window.__g.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info');
    return (e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown GPU') + ', ' + gl.drawingBufferWidth + 'x' + gl.drawingBufferHeight;
  },

  // Stand somewhere on foot. If flying, the car is set down beside the spot first.
  foot(x, z, yaw, pitch) {
    const g = window.__g;
    if (g.mode === 'drive') { g.car.pos.set(x - 6.7, 2, z - 9); g.car.vel.set(0, 0, 0); g.car.yaw = 0; g.city.update(x, z, 9999); g.exitCar(); }
    if (g.mode === 'drive' && g.stand) g.stand(x, 0, z); // no room beside the spot: newer commits can simply be put there
    if (g.mode === 'drive') throw new Error('could not leave the car');
    g.input.keys.clear();
    g.player.pos.set(x, 0, z); g.player.vel.set(0, 0, 0); g.player.yaw = yaw; g.player.pitch = pitch; g.player.onGround = true;
    g.city.update(x, z, 9999);
  },

  // Sit in the car at a point in the air, facing yaw.
  car(x, y, z, yaw) {
    const g = window.__g;
    if (g.mode !== 'drive') g.enterCar();
    g.input.keys.clear();
    g.car.pos.set(x, y, z); g.car.vel.set(0, 0, 0);
    g.car.yaw = yaw; g.car.yawVel = 0; g.car.camYaw = yaw; g.car.orbYaw = 0; g.car.orbPitch = 0; g.car.autopilot = false;
    g.city.update(x, z, 9999);
  },

  // The same two for any map, which need the game's own stand() (newer commits only).
  // On foot at a point; y is the ground's own height there unless given. With no point: where the game begins.
  at(x, z, yaw = 0, pitch = 0, y) {
    const g = window.__g;
    g.view();
    if (g.mode === 'drive') { g.car.pos.copy(this.home.pos); g.car.yaw = this.home.yaw; g.car.vel.set(0, 0, 0); g.car.thr = 0; g.car.afloat = true; }
    g.input.keys.clear();
    if (x === undefined) { g.stand(0, 0, 0); g.world.begin(g.player); } else g.stand(x, y ?? g.city.groundY(x, z), z, yaw, pitch);
    g.city.update(g.player.pos.x, g.player.pos.z, 9999);
  },

  // In the seaplane, in the air at a point, under way along yaw.
  fly(x, y, z, yaw) {
    const g = window.__g, c = g.car;
    g.view();
    if (g.mode !== 'drive') g.enterCar();
    g.input.keys.clear();
    c.pos.set(x, y, z); c.vel.set(-Math.sin(yaw) * 40, 0, -Math.cos(yaw) * 40);
    c.yaw = yaw; c.yawVel = 0; c.camYaw = yaw; c.orbYaw = 0; c.orbPitch = 0; c.autopilot = false; c.afloat = false; c.thr = 1;
    g.city.update(x, z, 9999);
  },

  // The camera held at a point, with you on foot where the game begins.
  hold(x, y, z, yaw, pitch) {
    this.at();
    window.__g.view(x, y, z, yaw, pitch);
    window.__g.city.update(x, z, 9999);
  },

  // Draw the city with a plain material in place of the facade shader (or put it back).
  plainCity(material) {
    const g = window.__g, solid = g.city.mats.solid;
    g.scene.traverse((o) => {
      if (!o.isMesh || (o.material !== solid && !o.wasSolid)) return;
      o.wasSolid = true;
      o.material = material || solid;
    });
  },
};
window.__perf.home = { pos: window.__g.car.pos.clone(), yaw: window.__g.car.yaw };`;

// Where to stand, for each map. Each is JavaScript run in the page.
const VIEWS = MAP === 'village' ? {
  street: '__perf.at()', // where the game begins: on the quay, looking along the harbour front
  lane: '__perf.at(-50.1, -144.3, -1.4, 0.05)', // up in the Old Town, looking along a lane of houses
  high: '__perf.hold(-60, 170, 330, -0.1, -0.5)', // high over the bay, the whole hillside in view
  pier: '__perf.at(118, 70, 0.55, 0.06, 1.5)', // near the end of the pier, looking back at the town
} : {
  street: '__perf.foot(5.4, 40, 0, 0)', // the spawn point, looking up the street
  downtown: '__perf.foot(82, -200, -Math.PI / 2, 0.25)', // at the foot of Drizzle Tower, looking up
  skyline: '__perf.car(3, 260, 300, 0)', // hovering high over the centre
  harbour: '__perf.foot(-880, -100, Math.PI / 2, 0.1)', // on the quay by the lighthouse
  // A street in each of the other districts, looking north along it with the district on both sides.
  lantern: '__perf.foot(-317, -90, 0, 0.08)',
  misty: '__perf.foot(-557, -330, 0, 0.08)',
  dawnside: '__perf.foot(643, 70, 0, 0.08)',
  stillwater: '__perf.foot(-77, 710, 0, 0.08)',
  foundry: '__perf.foot(-477, 470, 0, 0.08)',
  docks: '__perf.foot(-717, 70, 0, 0.08)',
  border: '__perf.foot(-477, -322, 0, 0.08)', // where two meet: Misty Hollow on the left of the street, the Lantern Quarter on the right
  garden: '__perf.foot(163, -570, 0, 0.08)',
};
const SHOTS_ONLY = ['harbour', 'pier', 'lantern', 'misty', 'dawnside', 'stillwater', 'foundry', 'docks', 'border', 'garden', 'at']; // views that are only for pictures

// What to measure in `frames`: [set up, seconds to sample, tidy up].
const SCENES = MAP === 'village' ? {
  street: [VIEWS.street, 6, ''],
  lane: [VIEWS.lane, 6, ''],
  high: [VIEWS.high, 6, 'g.view()'],
  // Flat out along the coast in the seaplane, from one end of the map to the other, so blocks stream in the whole time.
  flight: [`__perf.fly(-700, 70, 150, -Math.PI / 2); g.setPace('car', 2); await __perf.wait(800); g.input.keys.add('KeyW'); await __perf.wait(1000)`, 12, `g.input.keys.clear(); g.setPace('car', 1)`],
  minimap: [`${VIEWS.street}; g.setMinimap(true)`, 6, 'g.setMinimap(false)'],
  bigmap: [`${VIEWS.street}; g.openMap()`, 6, 'g.closeMap()'],
} : {
  street: [VIEWS.street, 6, ''],
  downtown: [VIEWS.downtown, 6, ''],
  skyline: [VIEWS.skyline, 6, ''],
  // Flat out along a street, so blocks stream in the whole time.
  flight: [`__perf.car(3, 60, 700, 0); g.setPace('car', 2); await __perf.wait(800); g.input.keys.add('KeyW'); await __perf.wait(1000)`, 12, `g.input.keys.clear(); g.setPace('car', 1)`],
  minimap: [`${VIEWS.street}; g.setMinimap(true)`, 6, 'g.setMinimap(false)'],
  bigmap: [`${VIEWS.street}; g.openMap()`, 6, 'g.closeMap()'],
};
// How a map's blocks are built, for `gen` and `hash`: [module, function, blocks each way from the middle].
const GEN = MAP === 'village' ? ['/src/village/build.js', 'genBlock', 17] : ['/src/city.js', 'genChunk', 12];

// Things to switch for `toggle`: [on, off]. The picture may change; only the cost matters.
const samples = (n) => `g.post.target.samples = ${n}; g.post.target.dispose()`;
const el = (id) => `document.getElementById('${id}')`;
const TOGGLES = {
  minimap: ['g.setMinimap(true)', 'g.setMinimap(false)'],
  bigmap: ['g.openMap()', 'g.closeMap()'],
  'bigmap-no-blur': [`g.openMap(); ${el('map')}.style.backdropFilter = 'none'`, `g.closeMap(); ${el('map')}.style.backdropFilter = ''`],
  'pause-screen': [`${el('overlay')}.classList.remove('off')`, `${el('overlay')}.classList.add('off')`],
  'no-hud': [`${el('hud')}.style.display = 'none'`, `${el('hud')}.style.display = ''`],
  'no-antialiasing': [samples(0), samples(4)],
  'antialiasing-2x': [samples(2), samples(4)],
  'no-rain': ['g.rain.mesh.material.visible = false', 'g.rain.mesh.material.visible = true'],
  'no-light-pools': ['g.city.mats.decal.visible = false', 'g.city.mats.decal.visible = true'],
  'no-neon': ['g.city.mats.glow.visible = false', 'g.city.mats.glow.visible = true'],
  'no-buildings': ['g.city.mats.solid.visible = false', 'g.city.mats.solid.visible = true'],
  // The facade shader against plain lighting, and against no lighting at all.
  'plain-lit-city': ['__perf.plainCity(new g.city.mats.solid.constructor({ vertexColors: true }))', '__perf.plainCity(null)'],
  'unlit-city': ['__perf.plainCity(new g.city.mats.decal.constructor({ vertexColors: true }))', '__perf.plainCity(null)'],
  'empty-scene': ['g.scene.visible = false', 'g.scene.visible = true'],
};

// Self time per function from a CPU profile, heaviest first.
function hottest(profile, per, unit) {
  const self = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n]));
  profile.samples.forEach((id, i) => {
    const f = byId.get(id).callFrame;
    const key = `${f.functionName || '(anonymous)'}  ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`;
    self.set(key, (self.get(key) || 0) + (profile.timeDeltas[i] || 0) / 1000);
  });
  return [...self].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, ms]) => `  ${pad((ms / per).toFixed(3), 8)} ms/${unit}  ${k}`).join('\n');
}

// --- the commands -----------------------------------------------------------
const commands = {
  async frames(head) {
    // Building every block in view from nothing: what starting up and map travel cost.
    const fullBuild = await run(`const p = g.player.pos, t = performance.now(); g.city.update(p.x + 4000, p.z + 4000, 9999); g.city.update(p.x, p.z, 9999); return +(performance.now() - t).toFixed(1);`);
    await sleep(1000);
    console.log(`${head}\nall blocks in view built in ${fullBuild} ms`);
    console.log('scene       fps    avg    p50    p95    max  >33ms  calls    tris | blocks built: n   avg   max ms');
    const results = { fullBuild };
    for (const [name, [setup, sec, tidy]] of Object.entries(SCENES)) {
      if (!wanted(name)) continue;
      if (has('profile')) await send('Profiler.start');
      const r = results[name] = await run(`${setup}; await __perf.wait(1500); const r = await __perf.sample(${sec}); ${tidy}; return r;`);
      console.log(`${name.padEnd(9)} ${pad(r.fps, 5)} ${pad(r.avg, 6)} ${pad(r.p50, 6)} ${pad(r.p95, 6)} ${pad(r.max, 6)} ${pad(r.slow, 6)} ${pad(r.calls, 6)} ${pad(r.tris, 7)} | ${pad(r.build.n, 15)} ${pad(r.build.avg, 5)} ${pad(r.build.max, 5)}`);
      if (has('profile')) console.log(hottest((await send('Profiler.stop')).profile, r.n, 'frame'));
    }
    if (has('json')) { const file = join(outDir(), 'frames.json'); writeFileSync(file, JSON.stringify({ head, results }, null, 2)); console.log(`saved ${file}`); }
  },

  async gpu(head) {
    if (!(await page('!!(window.__g.post && window.__perf && window.__g.renderer.getContext().getExtension("EXT_disjoint_timer_query_webgl2"))'))) {
      throw new Error('GPU timing needs src/post.js (not in this commit?) and timer queries (not offered by this Chrome/GPU).');
    }
    console.log(`${head}\nGPU ms per frame, median (95th percentile)`);
    console.log('view         whole frame          scene           glow    final pass');
    const cell = (r) => pad(`${r.p50} (${r.p95})`, 15);
    for (const [name, setup] of Object.entries(VIEWS)) {
      if (!wanted(name) || SHOTS_ONLY.includes(name)) continue;
      await run(`${setup}; await __perf.wait(1500);`);
      const all = await run(`return __perf.gpuTime(g.post, 'render', 3);`);
      const glow = await run(`return __perf.gpuTime(g.post.bloom, 'glow', 3);`);
      const last = await run(`return __perf.gpuTime(g.post.screen, 'render', 3);`);
      const scene = { p50: +(all.p50 - glow.p50 - last.p50).toFixed(2), p95: +(all.p95 - glow.p95 - last.p95).toFixed(2) };
      console.log(`${name.padEnd(9)} ${cell(all)} ${cell(scene)} ${cell(glow)} ${cell(last)}`);
    }
  },

  async toggle(head) {
    const custom = opt('on') ? { custom: [opt('on'), opt('off')] } : null;
    const view = VIEWS[opt('view', 'street')];
    if (!view) throw new Error(`No view called ${opt('view')}`);
    const what = has('gpu') ? `(await __perf.gpuTime(g.post, 'render', 2.5)).p50` : `(await __perf.sample(2.5)).p50`;
    await run(`${view}; await __perf.wait(1500);`);
    console.log(`${head}\n${has('gpu') ? 'GPU time of the render' : 'whole-frame time'}, median ms, at ${opt('view', 'street')}; pairs are without/with`);
    for (const [name, [on, off]] of Object.entries(custom || TOGGLES)) {
      if (!wanted(name)) continue;
      const pairs = [];
      for (let k = 0; k < Number(opt('repeat', '3')); k++) {
        const without = await run(`await __perf.wait(400); return ${what};`);
        const withIt = await run(`${on}; await __perf.wait(600); const r = ${what}; ${off}; return r;`);
        pairs.push([without, withIt]);
      }
      const mean = (i) => pairs.reduce((a, p) => a + p[i], 0) / pairs.length, d = mean(1) - mean(0);
      console.log(`${name.padEnd(16)} without ${pad(mean(0).toFixed(2), 6)}  with ${pad(mean(1).toFixed(2), 6)}  ${d < 0 ? '-' : '+'}${Math.abs(d).toFixed(2)} ms   [${pairs.map((p) => p.join('/')).join('  ')}]`);
    }
  },

  async gen(head) {
    // Every block of the map, several rounds; the middle round is reported.
    const body = `const genChunk = (await import('${GEN[0]}')).${GEN[1]};
      const round = () => {
        const per = []; let verts = 0;
        for (let cz = -${GEN[2]}; cz < ${GEN[2]}; cz++) for (let cx = -${GEN[2]}; cx < ${GEN[2]}; cx++) {
          const t = performance.now(), ch = genChunk(cx, cz, g.city.mats);
          per.push(performance.now() - t);
          for (const m of ch.group.children) { verts += m.geometry.attributes.position.count; m.geometry.dispose(); }
        }
        return { ...__perf.stats(per), total: per.reduce((a, b) => a + b, 0), verts };
      };
      const rounds = [];
      for (let i = 0; i < 7; i++) { rounds.push(round()); await __perf.wait(50); }
      return rounds.slice(2).sort((a, b) => a.total - b.total)[2];`;
    if (has('profile')) await send('Profiler.start');
    const r = await run(body);
    console.log(`${head}\n${r.n} blocks, ${r.verts} vertices: ${r.total.toFixed(0)} ms in all; per block avg ${r.avg}, median ${r.p50}, p95 ${r.p95}, worst ${r.max} ms`);
    console.log('(the code is hot here; in play, one block per frame on an idle CPU takes several times longer: see "blocks built" in frames)');
    if (has('profile')) console.log(hottest((await send('Profiler.stop')).profile, r.n * 7, 'block'));
  },

  async hash(head) {
    const span = GEN[2] + (MAP === 'island' ? 1 : 0);
    const r = await run(`const genChunk = (await import('${GEN[0]}')).${GEN[1]};
      let h = 2166136261, bytes = 0, verts = 0, colliders = 0;
      const eat = (arr) => { const b = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength); for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 16777619) >>> 0; } bytes += b.length; };
      for (let cz = -${span}; cz < ${span}; cz++) for (let cx = -${span}; cx < ${span}; cx++) {
        const ch = genChunk(cx, cz, g.city.mats);
        for (const m of ch.group.children) {
          const geo = m.geometry, s = geo.boundingSphere;
          for (const k of Object.keys(geo.attributes).sort()) { const a = geo.attributes[k]; eat(a.array); eat(new Float32Array([a.itemSize, a.count])); }
          eat(geo.index.array); eat(new Float32Array([s.radius, s.center.x, s.center.y, s.center.z]));
          verts += geo.attributes.position.count; geo.dispose();
        }
        for (const c of ch.colliders || []) { eat(new Float64Array([c.x0, c.x1, c.z0, c.z1, c.y0, c.y1])); colliders++; }
      }
      // The village keeps what stops you apart from its blocks: each box is counted once.
      const boxes = new Set();
      if (g.city.solids) for (const k of [...g.city.solids.keys()].sort((a, b) => a - b)) for (const c of g.city.solids.get(k)) {
        if (boxes.has(c)) continue;
        boxes.add(c); eat(new Float64Array([c.x, c.z, c.ux, c.uz, c.hx, c.hz, c.y0, c.y1])); colliders++;
      }
      return { hash: h.toString(16), bytes, verts, colliders };`);
    console.log(`${head}\ncity ${r.hash}  (${r.verts} vertices, ${r.colliders} colliders, ${r.bytes} bytes)`);
  },

  async firstlook(head) {
    // Turn once round on the spot, three times. Only the first turn meets anything new.
    console.log(`${head}\nturn    shaders    geometries on GPU    frame ms: median   p95   worst three`);
    for (const turn of ['first', 'second', 'third']) {
      const r = await run(`const info = g.renderer.info, before = [info.programs.length, info.memory.geometries], dts = []; let last = 0;
        await __perf.frames(4, (now, t) => { if (last) dts.push(now - last); last = now; g.player.yaw = (t / 4000) * Math.PI * 2; });
        const s = __perf.stats(dts);
        return { programs: before[0] + ' > ' + info.programs.length, geos: before[1] + ' > ' + info.memory.geometries, p50: s.p50, p95: s.p95, worst: dts.sort((a, b) => b - a).slice(0, 3).map((d) => d.toFixed(1)).join(' ') };`);
      console.log(`${turn.padEnd(7)} ${pad(r.programs, 8)} ${pad(r.geos, 20)} ${pad(r.p50, 18)} ${pad(r.p95, 6)}   ${r.worst}`);
    }
  },

  async shots(head) {
    console.log(head);
    for (const [name, setup] of Object.entries({ ...VIEWS, ...(opt('at') && { at: opt('at') }) })) {
      if (!wanted(name)) continue;
      // Rain streaks are random, so they are left out: the rest can be compared.
      await run(`${setup}; g.rain.mesh.material.visible = false; await __perf.wait(2500);`);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      const file = join(outDir(), `${name}.png`);
      writeFileSync(file, Buffer.from(data, 'base64'));
      console.log(`saved ${file}`);
    }
  },
};

function outDir() {
  const dir = opt('out') ? resolve(opt('out')) : mkdtempSync(join(tmpdir(), 'drizzle-perf-out-'));
  mkdirSync(dir, { recursive: true });
  return dir;
}

try {
  const url = await serve();
  const loadMs = await openChrome(url);
  const source = opt('url') || (opt('ref') ? `commit ${opt('ref')}` : 'working tree');
  await commands[command](`# ${command}: ${source}, ${await page('__perf.machine()')}, pixel ratio ${await run('return g.renderer.getPixelRatio()')}, loaded in ${loadMs} ms`);
} catch (e) {
  console.error(`perf: ${e.message}`);
  process.exitCode = 1;
} finally {
  await cleanup();
}
