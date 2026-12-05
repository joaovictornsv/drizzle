// The chart of the village: the map screen and the small round map in the
// corner. They do for this map what mapview.js does for the island, and are
// used by main.js in the same way. A place here is a point, { x, z } in metres.
import { LIMIT, MID, LANES, DISTRICTS, LANDMARKS, districtAt, inland, shore, coastZ } from './land.js';
import { plan } from './town.js';

const FONT = 'ui-monospace, "JetBrains Mono", "SF Mono", Menlo, Consolas, monospace';
const CAR = '#ff9a3a', YOU = '#5fe6f0', INK = '#0a0d18', ROUTE = '#ff5c9a';
const DEEP = [8, 20, 36], SHOAL = [16, 44, 62], DARK = [22, 26, 34];
const X0 = -530, Z0 = -450, SPAN = 1010; // the square of the world the chart shows, in metres
const TEXEL = 3; // metres to a dot of the picture the land is first drawn into
const SIDES = 642, ROOMY = 882; // as in mapview.js: the room the columns beside the map take

// The name of what is at a point: a landmark if it is close, otherwise the district.
export function nameAt(x, z) {
  for (const l of LANDMARKS) if (Math.hypot(x - l.x, z - l.z) < l.r) return l.name;
  return DISTRICTS[districtAt(x, z)].name;
}
// A point to stand for each district: where a click on its name takes you, and where its name is written.
const SPOTS = { harbour: shore(0, 7.5), town: shore(-4, 106), cliffs: shore(-230, 28), beach: shore(300, 38), hills: shore(150, 215), bay: { x: 40, z: 230 } };
const LABELS = { harbour: [0, 22], town: [-6, -235], cliffs: [-418, 196], beach: [318, -18], hills: [-10, -400], bay: [90, 440] };

function arrow(g, x, y, yaw, r) {
  g.save();
  g.translate(x, y);
  g.rotate(-yaw);
  g.beginPath();
  g.moveTo(0, -r); g.lineTo(r * 0.65, r * 0.68); g.lineTo(0, r * 0.32); g.lineTo(-r * 0.65, r * 0.68);
  g.closePath();
  g.fillStyle = YOU;
  g.strokeStyle = INK;
  g.lineWidth = Math.max(1, r * 0.15);
  g.fill();
  g.stroke();
  g.restore();
}

// The seaplane you left (a diamond) and the spares (dots). ax, az map metres to pixels; u is a mark's size.
function planes(g, ax, az, u, left, spares) {
  g.fillStyle = CAR;
  g.strokeStyle = INK;
  g.lineWidth = Math.max(1, u * 0.14);
  for (const s of spares) {
    g.beginPath();
    g.arc(ax(s.pos.x), az(s.pos.z), u * 0.42, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  if (!left) return;
  g.save();
  g.translate(ax(left.x), az(left.z));
  g.rotate(Math.PI / 4);
  g.fillRect(-u * 0.6, -u * 0.6, u * 1.2, u * 1.2);
  g.strokeRect(-u * 0.6, -u * 0.6, u * 1.2, u * 1.2);
  g.restore();
}

// A planned route: a dashed line through its stops, each ringed and numbered.
// r: { stops: [{ x, z }], loop, next, from } as main.js hands it over.
function route(g, ax, az, u, r) {
  if (!r || !r.stops.length) return;
  g.save();
  g.strokeStyle = ROUTE;
  g.lineJoin = 'round';
  g.lineWidth = Math.max(1.5, u * 0.26);
  g.setLineDash([u * 0.8, u * 0.66]);
  g.beginPath();
  if (r.from) g.moveTo(ax(r.from.x), az(r.from.z));
  r.stops.forEach((s, i) => (i || r.from ? g.lineTo(ax(s.x), az(s.z)) : g.moveTo(ax(s.x), az(s.z))));
  if (r.loop && r.stops.length > 2) g.closePath();
  g.stroke();
  g.setLineDash([]);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${Math.round(u * 1.1)}px ${FONT}`;
  r.stops.forEach((s, i) => {
    const x = ax(s.x), y = az(s.z);
    g.beginPath();
    g.arc(x, y, u * 0.95, 0, Math.PI * 2);
    g.fillStyle = i === r.next ? '#ffffff' : ROUTE;
    g.fill();
    g.lineWidth = Math.max(1, u * 0.14);
    g.strokeStyle = INK;
    g.stroke();
    g.fillStyle = INK;
    g.fillText(String(i + 1), x, y + u * 0.07);
  });
  g.restore();
}

const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

export class Chart {
  // root, canvas, legend, tip: as for the island's MapView. onPick({ x, z }): a place was chosen.
  constructor(root, canvas, legend, tip, onPick) {
    Object.assign(this, { root, canvas, legend, tip });
    this.ctx = canvas.getContext('2d');
    this.adding = false;
    this.blocks = document.createElement('canvas'); // sea, land, lanes, houses, landmark numbers
    this.base = document.createElement('canvas'); // the same, plus names and north
    this.land = null; // the coarse picture of sea and land, made once
    this.isOpen = false;
    this.px = 0; // canvas pixels per metre; 0 = needs laying out
    this.css = 0; // CSS pixels per metre
    this.hover = null; // { x, z } under the pointer

    canvas.setAttribute('aria-label', 'Map of the village');
    const item = (mark, name, note, color, p) => `<li data-x="${p.x.toFixed(1)}" data-z="${p.z.toFixed(1)}" data-name="${name}">`
      + `<i style="${color ? `background:${color}` : ''}">${mark}</i><span>${name}</span><small>${note}</small></li>`;
    legend.innerHTML = `<h2>Places</h2><ol>${LANDMARKS.map((l, i) => item(i + 1, l.name, DISTRICTS[districtAt(l.x, l.z)].name, '', l)).join('')}</ol>`
      + `<h2>Districts</h2><ul>${Object.entries(DISTRICTS).map(([k, d]) => item('', d.name, d.note, d.color, SPOTS[k])).join('')}</ul>`;

    const pick = (e) => {
      const x = X0 + e.offsetX / this.css, z = Z0 + e.offsetY / this.css;
      return Math.hypot(x - MID.x, z - MID.z) < LIMIT ? { x, z } : null;
    };
    canvas.addEventListener('mousemove', (e) => this.point(pick(e)));
    canvas.addEventListener('mouseleave', () => this.point(null));
    canvas.addEventListener('click', (e) => { const p = pick(e); if (p) onPick(p); });
    legend.addEventListener('click', (e) => {
      const li = e.target.closest('li[data-x]');
      if (li) onPick({ x: Number(li.dataset.x), z: Number(li.dataset.z) });
    });
    window.addEventListener('resize', () => { this.px = 0; });
    this.setAdding(false);
  }

  setAdding(on) {
    this.adding = on;
    for (const li of this.legend.querySelectorAll('li')) li.title = this.say(li.dataset.name);
    this.point(this.hover);
  }

  say(name) { return this.adding ? `Add ${name} to the route` : `Travel to ${name}`; }

  point(p) {
    this.hover = p;
    this.canvas.style.cursor = p ? 'pointer' : 'default';
    this.tip.textContent = p ? this.say(nameAt(p.x, p.z)) : this.adding ? 'Click a place to add a stop' : 'Click a place to travel there';
  }

  toggle(on = !this.isOpen) {
    this.isOpen = on;
    this.root.classList.toggle('off', !on);
    if (!on) this.point(null);
    return on;
  }

  ensure() {
    if (!this.px) this.layout();
  }

  // Sea and land, a dot every few metres: stretched over the chart, its edges come out soft.
  coarse() {
    const n = Math.ceil(SPAN / TEXEL), c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d'), img = g.createImageData(n, n), d = img.data;
    const tones = {};
    for (const [k, v] of Object.entries(DISTRICTS)) tones[k] = rgb(v.color).map((ch, i) => DARK[i] + (ch - DARK[i]) * 0.5);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = X0 + (i + 0.5) * TEXEL, z = Z0 + (j + 0.5) * TEXEL, at = inland(x, z), o = (j * n + i) * 4;
      let c3;
      if (at < 0) { const t = Math.max(0, 1 + at / 90); c3 = [0, 1, 2].map((q) => DEEP[q] + (SHOAL[q] - DEEP[q]) * t * t); } else c3 = tones[districtAt(x, z)];
      d[o] = c3[0]; d[o + 1] = c3[1]; d[o + 2] = c3[2]; d[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  // Draw the parts that never change.
  layout() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const wide = innerWidth >= ROOMY ? innerWidth - SIDES : innerWidth * 0.56;
    const side = Math.max(240, Math.floor(Math.min(wide, innerHeight * 0.76)));
    this.css = side / SPAN;
    const size = Math.round(side * dpr), px = this.px = size / SPAN;
    for (const c of [this.canvas, this.blocks, this.base]) { c.width = size; c.height = size; }
    this.canvas.style.width = this.canvas.style.height = `${side}px`;
    const ax = (x) => (x - X0) * px, az = (z) => (z - Z0) * px, town = plan();

    let g = this.blocks.getContext('2d');
    g.imageSmoothingEnabled = true;
    g.drawImage(this.land || (this.land = this.coarse()), 0, 0, size, size);
    // The shoreline.
    g.beginPath();
    for (let x = X0; x <= X0 + SPAN; x += 4) g.lineTo(ax(x), az(coastZ(x)));
    g.strokeStyle = 'rgba(190, 226, 232, 0.5)';
    g.lineWidth = Math.max(1, px * 2);
    g.stroke();
    // Lanes, the pier and the breakwater.
    g.lineCap = 'round'; g.lineJoin = 'round';
    const INKS = { quay: '#c9c2b4', lane: '#d8d0c0', stairs: '#f0e8d8', path: '#b89870', boards: '#c8a070' };
    for (const L of LANES) {
      g.beginPath();
      for (let i = 0; i < L.n; i++) g.lineTo(ax(L.x[i]), az(L.z[i]));
      g.strokeStyle = INKS[L.kind];
      g.lineWidth = Math.max(1.2, L.w * px * (L.kind === 'quay' ? 1.3 : 1));
      g.stroke();
    }
    g.lineCap = 'butt';
    g.strokeStyle = '#c8a070';
    g.lineWidth = Math.max(1.5, 4.2 * px);
    g.beginPath(); g.moveTo(ax(town.pier.x), az(town.pier.z0)); g.lineTo(ax(town.pier.x), az(town.pier.z1)); g.stroke();
    g.strokeStyle = '#a8a290';
    g.lineWidth = Math.max(1.5, 6.4 * px);
    g.beginPath(); for (const [x, z] of town.mole) g.lineTo(ax(x), az(z)); g.stroke();
    // Houses.
    g.fillStyle = 'rgba(246, 214, 180, 0.85)';
    for (const h of town.houses) {
      g.save();
      g.translate(ax(h.x), az(h.z));
      g.transform(h.ux, h.uz, -h.uz, h.ux, 0, 0);
      g.fillRect(-h.hx * px, -h.hz * px, 2 * h.hx * px, 2 * h.hz * px);
      g.restore();
    }
    // Numbered landmarks.
    const u = size / 27; // the size marks are drawn at
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 ${Math.round(u * 0.52)}px ${FONT}`;
    LANDMARKS.forEach((l, i) => {
      const x = ax(l.x), y = az(l.z);
      g.beginPath();
      g.arc(x, y, u * 0.46, 0, Math.PI * 2);
      g.fillStyle = INK;
      g.fill();
      g.lineWidth = Math.max(1, u * 0.07);
      g.strokeStyle = '#ffffff';
      g.stroke();
      g.fillStyle = '#ffffff';
      g.fillText(String(i + 1), x, y + u * 0.03);
    });

    g = this.base.getContext('2d');
    g.drawImage(this.blocks, 0, 0);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `600 ${Math.round(u * 0.42)}px ${FONT}`;
    if ('letterSpacing' in g) g.letterSpacing = `${(u * 0.06).toFixed(1)}px`;
    g.lineJoin = 'round';
    for (const [k, [x, z]] of Object.entries(LABELS)) {
      const text = DISTRICTS[k].name.toUpperCase();
      g.lineWidth = u * 0.22;
      g.strokeStyle = 'rgba(7, 11, 22, 0.9)';
      g.strokeText(text, ax(x), az(z));
      g.fillStyle = '#f4f0ff';
      g.fillText(text, ax(x), az(z));
    }
    if ('letterSpacing' in g) g.letterSpacing = '0px';
    // North.
    g.font = `600 ${Math.round(u * 0.45)}px ${FONT}`;
    g.fillStyle = 'rgba(233, 228, 245, 0.6)';
    g.fillText('N', size - u * 1.1, u * 1.5);
    g.beginPath();
    g.moveTo(size - u * 1.1, u * 0.4); g.lineTo(size - u * 0.85, u * 0.95); g.lineTo(size - u * 1.35, u * 0.95);
    g.closePath();
    g.fill();
  }

  // As MapView.draw: you { x, z, yaw }; parked: the plane you left, or null; spares; plan: the route.
  draw(you, parked, time, spares = [], plan = null) {
    this.ensure();
    const g = this.ctx, px = this.px, size = this.canvas.width, u = size / 27;
    const lim = (v) => Math.max(u * 0.4, Math.min(size - u * 0.4, v));
    const ax = (x) => lim((x - X0) * px), az = (z) => lim((z - Z0) * px);
    g.drawImage(this.base, 0, 0);
    if (this.hover) {
      g.beginPath();
      g.arc(ax(this.hover.x), az(this.hover.z), u * 0.5, 0, Math.PI * 2);
      g.fillStyle = 'rgba(255, 255, 255, 0.22)';
      g.fill();
      g.strokeStyle = '#ffffff';
      g.lineWidth = Math.max(1, u * 0.08);
      g.stroke();
    }
    planes(g, ax, az, u * 0.4, parked, spares);
    route(g, ax, az, u * 0.4, plan);
    const x = ax(you.x), y = az(you.z), pulse = (time * 0.6) % 1;
    g.beginPath();
    g.arc(x, y, u * (0.5 + pulse * 0.9), 0, Math.PI * 2);
    g.strokeStyle = `rgba(95, 230, 240, ${(0.7 * (1 - pulse)).toFixed(3)})`;
    g.lineWidth = Math.max(1, u * 0.06);
    g.stroke();
    arrow(g, x, y, you.yaw, u * 0.62);
  }
}

const MINI_CSS = 156; // size on screen, CSS pixels
const MINI_SPAN = 300; // metres shown across

// The small round map for the corner of the screen: the chart around you, north up.
export class Mini {
  constructor(canvas, chart) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.map = chart;
    this.on = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = canvas.height = MINI_CSS * dpr;
    canvas.style.width = canvas.style.height = `${MINI_CSS}px`;
  }

  toggle(on = !this.on) {
    this.on = on;
    this.canvas.classList.toggle('off', !on);
    return on;
  }

  draw(you, parked, spares = [], plan = null) {
    if (!this.on) return;
    this.map.ensure();
    const g = this.ctx, W = this.canvas.width, px = this.map.px, size = this.map.canvas.width;
    const span = MINI_SPAN * px, k = W / span, u = W / 22;
    const sx = (you.x - X0) * px - span / 2, sy = (you.z - Z0) * px - span / 2;
    g.fillStyle = `rgb(${DEEP.join(',')})`;
    g.fillRect(0, 0, W, W);
    const x0 = Math.max(0, sx), y0 = Math.max(0, sy), x1 = Math.min(size, sx + span), y1 = Math.min(size, sy + span);
    if (x1 > x0 && y1 > y0) g.drawImage(this.map.blocks, x0, y0, x1 - x0, y1 - y0, (x0 - sx) * k, (y0 - sy) * k, (x1 - x0) * k, (y1 - y0) * k);
    const ax = (x) => ((x - X0) * px - sx) * k, az = (z) => ((z - Z0) * px - sy) * k;
    planes(g, ax, az, u, parked, spares);
    route(g, ax, az, u, plan);
    arrow(g, W / 2, W / 2, you.yaw, u * 1.25);
    g.font = `700 ${Math.round(W * 0.075)}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = W * 0.03;
    g.strokeStyle = INK;
    g.strokeText('N', W / 2, W * 0.085);
    g.fillStyle = '#ffffff';
    g.fillText('N', W / 2, W * 0.085);
  }
}
