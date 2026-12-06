#!/usr/bin/env node
// Records a video of Drizzle: the game walks or flies a route by itself while
// ffmpeg records the laptop screen and the game's own sound.
//
//   node tools/record.mjs [options]          (or: npm run record -- [options])
//
// Options
//   --map=<id>          island (default) or village
//   --mode=<m>          walk (default) or fly
//   --stops=a,b,c       the route, 1 to 8 stops. Each is a landmark id (hotel, tower, pier...),
//                       a district (Downtown, lantern, harbour...: any word of its name), or a
//                       point: cx:cz blocks on the island, x:z metres in the village. --list shows them
//   --loop              go round the route again and again (needs 3 stops or more)
//   --theme=<id>        sky and light (default: the map's own). --list shows them
//   --duration=<t>      length of the video, as seconds or m:ss / h:mm:ss. Without it the
//                       recording ends a few seconds after the last stop (at most 30 minutes)
//   --pace=<p>          slow (default), normal or fast: walking and flying alike
//   --rain              let it rain (default: dry)
//   --hud               keep the HUD and on-screen messages (default: hidden)
//   --music=<0-100>     music volume in percent (default 40)
//   --ambient=<0-100>   the map's ambient sound: rain on the island, the harbour in the village (default 5)
//   --fps=<n>           frames per second (default 60)
//   --out=<file>        where the video goes (default: ~/Videos/drizzle-<map>-<mode>-<theme>-<date>.mp4)
//   --test=<seconds>    a short test take instead (default 10), saved to a temporary file; reports the frame rate
//   --igpu              render on the built-in graphics instead of the NVIDIA card
//   --list              print the stops and themes of --map, and quit
//
// Needs an unlocked X11 session (it records what is on screen), Chrome (CHROME=/path
// if it is not `google-chrome`), ffmpeg and pactl. While it records, the game's sound
// goes to a private output, so it is not heard on the speakers; leave the screen alone.
// The whole flow, from asking what to record to handing over the file: .ai/skills/record-video/SKILL.md
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const has = (k) => args.includes(`--${k}`) || args.some((a) => a.startsWith(`--${k}=`));
const opt = (k, d = '') => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const die = (msg) => { console.error(msg); process.exit(1); };

const MAP = opt('map', 'island'), MODE = opt('mode', 'walk');
const PACES = ['slow', 'normal', 'fast'], PACE = PACES.indexOf(opt('pace', 'slow'));
if (has('help') || !['island', 'village'].includes(MAP) || !['walk', 'fly'].includes(MODE) || PACE < 0) {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1).filter((l, i, all) => all.slice(0, i + 1).every((x) => x.startsWith('//'))).map((l) => l.slice(3)).join('\n'));
  process.exit(has('help') ? 0 : 1);
}

// --- what the map offers -----------------------------------------------------
// Read from the game's own files, so the list never falls behind them.
const themesOf = (map) => {
  const src = readFileSync(join(ROOT, map === 'island' ? 'src/sky.js' : 'src/village/index.js'), 'utf8');
  const block = src.slice(src.indexOf('THEMES = {'), src.indexOf('\n};', src.indexOf('THEMES = {')));
  return [...block.matchAll(/^ {2}(\w+): \{\s*name: '([^']+)'/gm)].map((m) => ({ id: m[1], name: m[2] }));
};
const DEFAULT_THEME = MAP === 'island' ? 'cycle' : 'golden';
async function places(map) {
  if (map === 'island') {
    const M = await import(join(ROOT, 'src/map.js'));
    const landmarks = M.LANDMARKS.map((l) => ({ id: l.id, name: l.name, at: [l.cx, l.cz] }));
    const districts = Object.entries(M.DISTRICTS).filter(([k]) => k !== '~').map(([k, d]) => {
      const cells = [];
      for (let r = 0; r < M.SIZE; r++) for (let c = 0; c < M.SIZE; c++) if (M.cell(c - M.HALF, r - M.HALF) === k) cells.push([c - M.HALF, r - M.HALF]);
      const mx = cells.reduce((s, p) => s + p[0], 0) / cells.length, mz = cells.reduce((s, p) => s + p[1], 0) / cells.length;
      const at = cells.reduce((b, p) => (Math.hypot(p[0] - mx, p[1] - mz) < Math.hypot(b[0] - mx, b[1] - mz) ? p : b));
      return { id: d.name.toLowerCase(), name: d.name, note: d.note, at };
    });
    return { landmarks, districts };
  }
  const L = await import(join(ROOT, 'src/village/land.js'));
  const landmarks = L.LANDMARKS.map((l) => ({ id: l.id, name: l.name, at: [Math.round(l.x), Math.round(l.z)] }));
  const districts = Object.entries(L.DISTRICTS).filter(([k]) => k !== 'bay').map(([k, d]) => {
    let sx = 0, sz = 0, n = 0;
    for (let x = -L.LIMIT; x <= L.LIMIT; x += 10) for (let z = L.MID.z - L.LIMIT; z <= L.MID.z + L.LIMIT; z += 10)
      if (Math.hypot(x - L.MID.x, z - L.MID.z) < L.LIMIT - 80 && L.districtAt(x, z) === k) { sx += x; sz += z; n++; }
    return { id: k, name: d.name, note: d.note, at: [Math.round(sx / n), Math.round(sz / n)] };
  });
  return { landmarks, districts };
}

const P = await places(MAP), THEMES = themesOf(MAP);
if (has('list')) {
  console.log(`${MAP}\n\nLandmarks (id: name)`);
  for (const l of P.landmarks) console.log(`  ${l.id.padEnd(12)} ${l.name}`);
  console.log('\nDistricts (any word of the name)');
  for (const d of P.districts) console.log(`  ${d.name.padEnd(18)} ${d.note}`);
  console.log(`\nThemes (default ${DEFAULT_THEME})`);
  for (const t of THEMES) console.log(`  ${t.id.padEnd(12)} ${t.name}`);
  process.exit(0);
}

const find = (word) => {
  const w = word.trim().toLowerCase();
  const pt = w.match(/^(-?\d+(?:\.\d+)?):(-?\d+(?:\.\d+)?)$/);
  if (pt) return { name: w, at: [Number(pt[1]), Number(pt[2])] };
  return P.landmarks.find((l) => l.id === w || l.name.toLowerCase() === w)
    || P.districts.find((d) => d.id === w || d.name.toLowerCase() === w)
    || P.landmarks.find((l) => l.name.toLowerCase().includes(w))
    || P.districts.find((d) => d.name.toLowerCase().split(/\s+/).includes(w))
    || die(`No stop called "${word}" on the ${MAP}. node tools/record.mjs --map=${MAP} --list`);
};
const STOPS = opt('stops').split(',').filter(Boolean).map(find);
if (!STOPS.length || STOPS.length > 8) die('Give the route as --stops=a,b,c (1 to 8 stops)');
const THEME = opt('theme', DEFAULT_THEME);
if (!THEMES.some((t) => t.id === THEME)) die(`No theme "${THEME}" on the ${MAP}: ${THEMES.map((t) => t.id).join(', ')}`);
const LOOP = has('loop');
if (LOOP && STOPS.length < 3) die('--loop needs 3 stops or more');

const secs = (t) => (/^\d+(\.\d+)?$/.test(t) ? Number(t) : t.split(':').reduce((s, p) => s * 60 + Number(p), 0));
const TEST = has('test') ? Number(opt('test', '10')) : 0;
const DURATION = TEST || (opt('duration') ? secs(opt('duration')) : 0);
const CAP = 30 * 60;
const FPS = Number(opt('fps', '60'));
const pct = (k, d) => Math.max(0, Math.min(100, Number(opt(k, d)))) / 100;
const MUSIC = pct('music', '40'), AMBIENT = pct('ambient', '5'), RAIN = has('rain'), HUD = has('hud');

const tmp = mkdtempSync(join(tmpdir(), 'drizzle-rec-'));
const stamp = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
const OUT = TEST ? join(tmp, 'test.mp4') : resolve(opt('out', join(homedir(), 'Videos', `drizzle-${MAP}-${MODE}-${THEME}-${stamp}.mp4`)));

// --- the screen to record ------------------------------------------------------
// The laptop's own screen (eDP), or the first 1920x1080 one; the game fills it.
const monitors = execFileSync('xrandr', ['--listmonitors'], { env: { DISPLAY: ':0', ...process.env } }).toString()
  .split('\n').map((l) => l.match(/(\d+)\/\d+x(\d+)\/\d+\+(\d+)\+(\d+)\s+(\S+)$/)).filter(Boolean)
  .map((m) => ({ w: +m[1], h: +m[2], x: +m[3], y: +m[4], name: m[5] }));
const screen = monitors.find((m) => m.name.startsWith('eDP') && m.w === 1920 && m.h === 1080) || monitors.find((m) => m.w === 1920 && m.h === 1080);
if (!screen) die(`No 1920x1080 screen to record: ${monitors.map((m) => `${m.name} ${m.w}x${m.h}`).join(', ')}`);
try {
  if (/\bis active\b/.test(execFileSync('cinnamon-screensaver-command', ['-q']).toString())) die('The screen is locked: unlock it first, it records what is on screen.');
} catch { /* no screensaver command: carry on */ }

// --- everything this starts, stopped however it ends -------------------------------
let chrome = null, server = null, sinkModule = null, rec = null;
const quietly = (fn) => { try { fn(); } catch { /* already gone */ } };
function sweep() {
  if (rec) quietly(() => rec.kill('SIGKILL'));
  if (chrome) quietly(() => process.kill(-chrome.pid, 'SIGKILL'));
  if (sinkModule) quietly(() => execFileSync('pactl', ['unload-module', sinkModule]));
  quietly(() => rmSync(join(tmp, 'chrome'), { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  if (!TEST) quietly(() => rmSync(tmp, { recursive: true, force: true }));
  chrome = sinkModule = rec = null;
}
process.on('exit', sweep);
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) process.on(signal, () => { if (rec) rec.stdin.write('q'); setTimeout(() => process.exit(code), 1500); });

// The game's sound goes to a sink of its own, so nothing else on the machine is recorded.
const SINK = `drizzle_rec_${process.pid}`;
sinkModule = execFileSync('pactl', ['load-module', 'module-null-sink', `sink_name=${SINK}`, 'sink_properties=device.description=DrizzleRecording']).toString().trim();

const { createServer } = await import('vite');
server = await createServer({
  root: ROOT, configFile: false, logLevel: 'silent', cacheDir: join(tmp, 'vite'),
  server: { host: '127.0.0.1', port: 5198, hmr: false, watch: null, fs: { strict: false } },
});
await server.listen();
const URL_ = `http://127.0.0.1:${server.httpServer.address().port}/?auto&map=${MAP}`;

// Render on the NVIDIA card when there is one (PRIME offload); the Intel one draws the game at 40 fps or less.
// Chrome only finds it through NVIDIA's EGL driver with ANGLE on EGL. --igpu keeps the built-in one.
const NV_EGL = '/usr/share/glvnd/egl_vendor.d/10_nvidia.json';
const NVIDIA = !has('igpu') && existsSync(NV_EGL) && existsSync('/dev/nvidia0') ? NV_EGL : '';
const profile = join(tmp, 'chrome');
chrome = spawn(process.env.CHROME || 'google-chrome', [
  `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
  '--autoplay-policy=no-user-gesture-required', '--ignore-gpu-blocklist', '--enable-gpu-rasterization',
  ...(NVIDIA ? ['--use-angle=gl-egl'] : []),
  `--window-position=${screen.x},${screen.y}`, `--window-size=${screen.w},${screen.h}`, '--kiosk', 'about:blank',
], { stdio: 'ignore', detached: true, env: { DISPLAY: ':0', ...process.env, PULSE_SINK: SINK, ...(NVIDIA && { __NV_PRIME_RENDER_OFFLOAD: '1', __GLX_VENDOR_LIBRARY_NAME: 'nvidia', __EGL_VENDOR_LIBRARY_FILENAMES: NVIDIA }) } });
chrome.on('error', (e) => die(`Could not start Chrome (${e.message}). Set CHROME to its binary.`));

let port = 0;
for (let i = 0; i < 100 && !port; i++) {
  const file = join(profile, 'DevToolsActivePort');
  if (existsSync(file)) port = Number(readFileSync(file, 'utf8').split('\n')[0]); else await sleep(100);
}
if (!port) die('Chrome did not start');
let target;
for (let i = 0; i < 50 && !target; i++) {
  target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
  if (!target) await sleep(100);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') console.log('PAGE ERROR:', m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  const p = m.id && pending.get(m.id);
  if (p) { pending.delete(m.id); if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result); }
});
const send = (method, params = {}) => { const id = ++seq; ws.send(JSON.stringify({ id, method, params })); return new Promise((res, rej) => pending.set(id, { res, rej })); };
async function page(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails));
  return r.result.value;
}
await send('Page.enable'); await send('Runtime.enable');

// Settings go in before the game loads, as if a player had chosen them before.
const routeKey = MAP === 'island' ? 'drizzle.route' : `drizzle.route.${MAP}`;
const bed = MAP === 'village' ? 'sea' : null;
const sound = { vol: { music: MUSIC, rain: AMBIENT, ...(bed && { [bed]: AMBIENT }) }, on: { music: MUSIC > 0, rain: AMBIENT > 0, ...(bed && { [bed]: AMBIENT > 0 }) } };
const store = {
  'drizzle.map': MAP, 'drizzle.theme': THEME, 'drizzle.rain': RAIN ? '1' : '0', 'drizzle.minimap': '0',
  'drizzle.pace': JSON.stringify({ walk: PACE, car: PACE }), 'drizzle.sound': JSON.stringify(sound),
  [routeKey]: JSON.stringify({ stops: STOPS.map((s) => s.at), loop: LOOP }),
};
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `try { const s = ${JSON.stringify(store)}; if (!sessionStorage.getItem('rec')) { for (const k in s) localStorage.setItem(k, s[k]); sessionStorage.setItem('rec', '1'); } } catch {}
    // Frames the game actually draws, to tell whether it keeps up with the recording.
    window.__rec = { frames: 0, worst: 0 }; { let last = 0; const tick = (t) => { if (last) window.__rec.worst = Math.max(window.__rec.worst, t - last); last = t; window.__rec.frames++; requestAnimationFrame(tick); }; requestAnimationFrame(tick); }`,
});
await send('Page.navigate', { url: URL_ });
for (let i = 0; !(await page('!!window.__g').catch(() => false)); i++) { if (i > 240) die('The game did not start'); await sleep(250); }

const state = await page(`(async () => {
  const g = __g;
  g.setTheme(${JSON.stringify(THEME)}, false);
  g.setRain(${RAIN});
  g.setPace('walk', ${PACE}); g.setPace('car', ${PACE});
  g.audio.start();
  ${HUD ? '' : "const css = document.createElement('style'); css.textContent = '#hud, #map { display: none !important; }'; document.head.append(css);"}
  ${MODE === 'fly' ? 'g.enterCar();' : ''}
  await new Promise((r) => setTimeout(r, 1500));
  g.startRoute();
  await new Promise((r) => setTimeout(r, 3000)); // the cut to the first stop, and the blocks round it
  return { mode: g.mode, on: g.tour.on, stops: g.tour.stops.length, next: g.tour.next, theme: g.sky.theme, rain: g.rain.enabled, audio: g.audio.ctx?.state,
    gpu: (() => { const gl = g.renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : '?'; })() };
})()`);
console.log('ready', JSON.stringify(state));
if (!state.on) die(`The route did not start (${state.stops} of ${STOPS.length} stops taken). In the village a walk's stops must be near a path.`);
if (state.stops < STOPS.length) console.log(`Only ${state.stops} of ${STOPS.length} stops were taken: the rest are out of reach for a ${MODE}.`);

// --- the recording -------------------------------------------------------------
rec = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-nostats', '-progress', 'pipe:2',
  '-thread_queue_size', '1024', '-f', 'x11grab', '-draw_mouse', '0', '-framerate', String(FPS), '-video_size', `${screen.w}x${screen.h}`, '-i', `:0.0+${screen.x},${screen.y}`,
  '-thread_queue_size', '1024', '-f', 'pulse', '-i', `${SINK}.monitor`,
  ...(DURATION ? ['-t', String(DURATION)] : ['-t', String(CAP)]),
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-g', String(FPS * 2),
  '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', OUT], { stdio: ['pipe', 'inherit', 'pipe'] });
const progress = {};
rec.stderr.on('data', (d) => { for (const [, k, v] of String(d).matchAll(/^(\w+)=(.*)$/gm)) progress[k] = v; if (/error/i.test(d) && !/=/.test(d)) process.stderr.write(d); });
const done = new Promise((r) => rec.on('exit', r));
const t0 = Date.now();
await page('__rec.frames = 0; __rec.worst = 0; true');

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
let finished = 0, report = 0, frames = 0, worst = 0;
while (rec.exitCode === null) {
  await Promise.race([done, sleep(1000)]);
  if (rec.exitCode !== null) break;
  const s = await page(`({ on: __g.tour.on, next: __g.tour.next, frames: __rec.frames, worst: __rec.worst })`).catch(() => null);
  if (!s) continue;
  frames = s.frames; worst = Math.max(worst, s.worst);
  const t = (Date.now() - t0) / 1000;
  if (t - report >= 15) { report = t; console.log(`${clock(t)} ${s.on ? `to ${s.next}` : 'route done'}, game ${Math.round(frames / t)} fps`); }
  // No length asked for: stop a few seconds after the last stop.
  if (!DURATION && !s.on && !finished) finished = Date.now();
  if (finished && Date.now() - finished > 4000) { rec.stdin.write('q'); await done; }
}
const length = (Date.now() - t0) / 1000;
ws.send(JSON.stringify({ id: ++seq, method: 'Browser.close' }));
await sleep(500);
await server.close().catch(() => {});
sweep();

if (!existsSync(OUT)) die('ffmpeg wrote no file');
const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,avg_frame_rate', '-of', 'json', OUT]).toString());
const v = probe.streams.find((x) => x.codec_type === 'video');
const gameFps = Math.round(frames / length);
console.log(JSON.stringify({
  file: OUT, duration: clock(Number(probe.format.duration)), seconds: Math.round(Number(probe.format.duration)),
  resolution: `${v.width}x${v.height}`, fps: FPS, size: `${(statSync(OUT).size / 2 ** 20).toFixed(0)} MB`,
  audio: probe.streams.some((x) => x.codec_type === 'audio'),
  map: MAP, mode: MODE, theme: THEME, rain: RAIN, pace: PACES[PACE], stops: STOPS.map((s) => s.name), loop: LOOP,
  gameFps, worstFrameMs: Math.round(worst), dupFrames: Number(progress.dup_frames || 0), dropFrames: Number(progress.drop_frames || 0),
  keptUp: gameFps >= FPS * 0.9,
}, null, 2));
process.exit(0);
