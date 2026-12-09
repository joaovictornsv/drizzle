import { CELL } from './config.js';
import { SIZE, HALF, DISTRICTS, LANDMARKS, cell, coreDepth, landmarkAt } from './map.js';

const FONT = 'ui-monospace, "JetBrains Mono", "SF Mono", Menlo, Consolas, monospace';
const SEA = '#070b16', STREET = '#141a2c', CAR = '#ff9a3a', YOU = '#5fe6f0', INK = '#0a0d18', ROUTE = '#ff5c9a';
// CSS pixels the two columns beside the map, the gaps and the padding take up,
// the narrowest window all three fit in, and the width below which they stack (as in index.html).
const SIDES = 642, ROOMY = 882, NARROW = 600;

// "You are here": an arrow pointing the way you face. Yaw 0 looks north and
// positive yaw turns left, hence the minus.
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

// The car you left (a diamond) and the spare cars (dots). at(v) maps world
// metres to canvas pixels; u is the size of one block in pixels.
function cars(g, at, u, parked, spares) {
  g.fillStyle = CAR;
  g.strokeStyle = INK;
  g.lineWidth = Math.max(1, u * 0.06);
  for (const s of spares) {
    g.beginPath();
    g.arc(at(s.pos.x), at(s.pos.z), u * 0.17, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  if (!parked) return;
  const r = u * 0.3;
  g.save();
  g.translate(at(parked.x), at(parked.z));
  g.rotate(Math.PI / 4);
  g.lineWidth = Math.max(1, u * 0.08);
  g.fillRect(-r, -r, 2 * r, 2 * r);
  g.strokeRect(-r, -r, 2 * r, 2 * r);
  g.restore();
}

// A planned route: a dashed line through its stops in order, each stop's block
// ringed and numbered. at(c) maps a block column or row (fractions allowed) to
// canvas pixels; u is the size of one block in pixels.
// r: { stops: [{ cx, cz }], loop, next: index of the stop being headed for or -1,
// from: where a route with a single stop sets off from (world metres), or null }.
function route(g, at, u, r) {
  if (!r || !r.stops.length) return;
  const mid = (s) => [at(s.cx + HALF + 0.5), at(s.cz + HALF + 0.5)];
  g.save();
  g.strokeStyle = ROUTE;
  g.lineJoin = 'round';
  g.lineWidth = Math.max(1.5, u * 0.11);
  g.setLineDash([u * 0.34, u * 0.28]);
  g.beginPath();
  if (r.from) g.moveTo(at(r.from.x / CELL + HALF), at(r.from.z / CELL + HALF));
  r.stops.forEach((s, i) => (i || r.from ? g.lineTo(...mid(s)) : g.moveTo(...mid(s))));
  if (r.loop && r.stops.length > 2) g.closePath();
  g.stroke();
  g.setLineDash([]);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${Math.round(u * 0.46)}px ${FONT}`;
  r.stops.forEach((s, i) => {
    const x = at(s.cx + HALF), y = at(s.cz + HALF);
    g.lineWidth = Math.max(1.5, u * 0.1);
    g.strokeStyle = ROUTE;
    g.strokeRect(x, y, u, u);
    // The number sits on the block's corner, clear of a landmark's own number.
    g.beginPath();
    g.arc(x, y, u * 0.4, 0, Math.PI * 2);
    g.fillStyle = i === r.next ? '#ffffff' : ROUTE;
    g.fill();
    g.lineWidth = Math.max(1, u * 0.06);
    g.strokeStyle = INK;
    g.stroke();
    g.fillStyle = INK;
    g.fillText(String(i + 1), x, y + u * 0.03);
  });
  g.restore();
}

// The city map: a fixed drawing of the blocks, with "you are here" on top.
// Blocks, landmarks and district names can be clicked: to travel there, or,
// while a route is being planned, to add them to it as stops.
export class MapView {
  // root: the panel to show and hide; canvas: where the city is drawn;
  // legend: an element that gets the lists of landmarks and districts;
  // tip: a line of text describing what is under the pointer;
  // onPick(cx, cz): called when a land block is chosen.
  constructor(root, canvas, legend, tip, onPick) {
    this.root = root;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tip = tip;
    this.legend = legend;
    this.adding = false; // a click adds a stop to the route instead of travelling
    this.blocks = document.createElement('canvas'); // sea, blocks and landmark numbers
    this.base = document.createElement('canvas'); // the same, plus names and north
    this.isOpen = false;
    this.px = 0; // canvas pixels per block; 0 = needs laying out
    this.css = 0; // CSS pixels per block
    this.hover = null; // [col, row] of the land block under the pointer

    // One block to stand for each district: the one nearest its middle.
    const sums = {};
    for (let row = 0; row < SIZE; row++) for (let col = 0; col < SIZE; col++) {
      const k = cell(col - HALF, row - HALF);
      if (k === '~') continue;
      const s = sums[k] || (sums[k] = { n: 0, col: 0, row: 0, list: [] });
      s.n++; s.col += col; s.row += row; s.list.push([col, row]);
    }
    const item = (mark, name, note, color, col, row) => `<li data-col="${col}" data-row="${row}" data-name="${name}">`
      + `<i style="${color ? `background:${color}` : ''}">${mark}</i><span>${name}</span><small>${note}</small></li>`;
    const districts = Object.entries(sums).map(([k, s]) => {
      const mx = s.col / s.n, my = s.row / s.n;
      const [col, row] = s.list.reduce((a, b) => (Math.hypot(b[0] - mx, b[1] - my) < Math.hypot(a[0] - mx, a[1] - my) ? b : a));
      return item('', DISTRICTS[k].name, DISTRICTS[k].note, DISTRICTS[k].color, col, row);
    });
    legend.innerHTML = `<h2>Places</h2><ol>${LANDMARKS.map((l, i) => item(i + 1, l.name, DISTRICTS[cell(l.cx, l.cz)].name, '', l.col, l.row)).join('')}</ol>`
      + `<h2>Districts</h2><ul>${districts.join('')}</ul>`;

    const pick = (e) => {
      const col = Math.floor(e.offsetX / this.css), row = Math.floor(e.offsetY / this.css);
      return cell(col - HALF, row - HALF) === '~' ? null : [col, row];
    };
    canvas.addEventListener('mousemove', (e) => this.point(pick(e)));
    canvas.addEventListener('mouseleave', () => this.point(null));
    canvas.addEventListener('click', (e) => { const p = pick(e); if (p) onPick(p[0] - HALF, p[1] - HALF); });
    legend.addEventListener('click', (e) => {
      const li = e.target.closest('li[data-col]');
      if (li) onPick(Number(li.dataset.col) - HALF, Number(li.dataset.row) - HALF);
    });
    window.addEventListener('resize', () => { this.px = 0; });
    this.setAdding(false);
  }

  // What a click on a place does: travel there, or add it to the route.
  setAdding(on) {
    this.adding = on;
    for (const li of this.legend.querySelectorAll('li')) li.title = this.say(li.dataset.name);
    this.point(this.hover);
  }

  say(name) { return this.adding ? `Add ${name} to the route` : `Travel to ${name}`; }

  // Note which block the pointer is over and say where a click would lead.
  point(p) {
    this.hover = p;
    this.canvas.style.cursor = p ? 'pointer' : 'default';
    if (!p) {
      const verb = document.body.classList.contains('touch') ? 'Tap' : 'Click'; // a phone, see main.js
      this.tip.textContent = this.adding ? `${verb} a place to add a stop` : `${verb} a place to travel there`;
      return;
    }
    const lm = landmarkAt(p[0] - HALF, p[1] - HALF);
    this.tip.textContent = this.say(lm ? lm.name : DISTRICTS[cell(p[0] - HALF, p[1] - HALF)].name);
  }

  toggle(on = !this.isOpen) {
    this.isOpen = on;
    this.root.classList.toggle('off', !on);
    if (!on) this.point(null);
    return on;
  }

  // Make sure the fixed layers exist at the current window size.
  ensure() {
    if (!this.px) this.layout();
  }

  // Draw the parts that never change.
  layout() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // As wide as the columns beside it leave room for. A narrower window has
    // no route planner (but on touch), and the map takes a good half of the
    // width; a phone held upright stacks the lists below a map as wide as it is.
    const wide = innerWidth >= ROOMY ? innerWidth - SIDES : innerWidth >= NARROW ? innerWidth * 0.56 : innerWidth - 40;
    const css = this.css = Math.max(10, Math.floor(Math.min(wide, innerHeight * 0.76) / SIZE));
    const px = this.px = css * dpr, size = SIZE * px;
    for (const c of [this.canvas, this.blocks, this.base]) { c.width = size; c.height = size; }
    this.canvas.style.width = this.canvas.style.height = `${SIZE * css}px`;

    let g = this.blocks.getContext('2d');
    g.fillStyle = SEA;
    g.fillRect(0, 0, size, size);
    // Land first as one dark mass, so the streets show as lines between blocks.
    const land = [];
    for (let row = 0; row < SIZE; row++) for (let col = 0; col < SIZE; col++) {
      const k = cell(col - HALF, row - HALF);
      if (k !== '~') land.push([col, row, k]);
    }
    g.fillStyle = STREET;
    g.shadowColor = 'rgba(120, 170, 255, 0.35)';
    g.shadowBlur = px * 0.9;
    for (const [col, row] of land) g.fillRect(col * px, row * px, px, px);
    g.shadowBlur = 0;
    const gap = Math.max(1, px * 0.1);
    for (const [col, row, k] of land) {
      const depth = coreDepth(col - HALF, row - HALF);
      g.globalAlpha = landmarkAt(col - HALF, row - HALF) ? 0.95 : 0.55 + 0.1 * depth;
      g.fillStyle = DISTRICTS[k].color;
      g.fillRect(col * px + gap, row * px + gap, px - 2 * gap, px - 2 * gap);
    }
    g.globalAlpha = 1;

    // Numbered landmarks.
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 ${Math.round(px * 0.5)}px ${FONT}`;
    LANDMARKS.forEach((l, i) => {
      const x = (l.col + 0.5) * px, y = (l.row + 0.5) * px;
      g.beginPath();
      g.arc(x, y, px * 0.46, 0, Math.PI * 2);
      g.fillStyle = INK;
      g.fill();
      g.lineWidth = Math.max(1, px * 0.07);
      g.strokeStyle = '#ffffff';
      g.stroke();
      g.fillStyle = '#ffffff';
      g.fillText(String(i + 1), x, y + px * 0.03);
    });

    g = this.base.getContext('2d');
    g.drawImage(this.blocks, 0, 0);
    // District names over the middle of each district.
    const sums = {};
    for (const [col, row, k] of land) {
      const s = sums[k] || (sums[k] = [0, 0, 0]);
      s[0] += col + 0.5; s[1] += row + 0.5; s[2]++;
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `600 ${Math.round(px * 0.42)}px ${FONT}`;
    if ('letterSpacing' in g) g.letterSpacing = `${(px * 0.06).toFixed(1)}px`;
    g.lineJoin = 'round';
    for (const [k, s] of Object.entries(sums)) {
      if (s[2] < 12) continue; // too small to carry a label; it is in the list
      const text = DISTRICTS[k].name.toUpperCase(), half = g.measureText(text).width / 2 + px * 0.2;
      const x = Math.max(half, Math.min(size - half, (s[0] / s[2]) * px));
      let y = (s[1] / s[2]) * px;
      // Keep clear of the numbered markers.
      for (const l of LANDMARKS) if (Math.abs((l.col + 0.5) * px - x) < half && Math.abs((l.row + 0.5) * px - y) < px * 0.8) y += px * 1.1;
      g.lineWidth = px * 0.22;
      g.strokeStyle = 'rgba(7, 11, 22, 0.9)';
      g.strokeText(text, x, y);
      g.fillStyle = '#f4f0ff';
      g.fillText(text, x, y);
    }
    if ('letterSpacing' in g) g.letterSpacing = '0px';

    // North.
    g.font = `600 ${Math.round(px * 0.45)}px ${FONT}`;
    g.fillStyle = 'rgba(233, 228, 245, 0.6)';
    g.fillText('N', size - px * 1.1, px * 1.5);
    g.beginPath();
    g.moveTo(size - px * 1.1, px * 0.4); g.lineTo(size - px * 0.85, px * 0.95); g.lineTo(size - px * 1.35, px * 0.95);
    g.closePath();
    g.fill();
  }

  // you: { x, z, yaw } of the walker or the car being flown.
  // parked: { x, z } of the car when it has been left somewhere, else null.
  // spares: the other cars standing around the island, each with a pos.
  // plan: the route to show, as route() above takes it; or null.
  draw(you, parked, time, spares = [], plan = null) {
    this.ensure();
    const g = this.ctx, px = this.px, size = SIZE * px;
    const at = (v) => Math.max(px * 0.4, Math.min(size - px * 0.4, (v / CELL + HALF) * px));
    g.drawImage(this.base, 0, 0);

    if (this.hover) {
      const [col, row] = this.hover;
      g.fillStyle = 'rgba(255, 255, 255, 0.22)';
      g.fillRect(col * px, row * px, px, px);
      g.strokeStyle = '#ffffff';
      g.lineWidth = Math.max(1, px * 0.08);
      g.strokeRect(col * px, row * px, px, px);
    }
    cars(g, at, px, parked, spares);
    route(g, (c) => c * px, px, plan);

    const x = at(you.x), y = at(you.z);
    const pulse = (time * 0.6) % 1;
    g.beginPath();
    g.arc(x, y, px * (0.5 + pulse * 0.9), 0, Math.PI * 2);
    g.strokeStyle = `rgba(95, 230, 240, ${(0.7 * (1 - pulse)).toFixed(3)})`;
    g.lineWidth = Math.max(1, px * 0.06);
    g.stroke();
    arrow(g, x, y, you.yaw, px * 0.62);
  }
}

const MINI_CSS = 156; // size on screen, CSS pixels
const MINI_SPAN = 7; // blocks shown across

// A small round map of the streets around you for the corner of the screen.
// North is up; it borrows the block drawing from the big map.
export class MiniMap {
  constructor(canvas, map) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.map = map;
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
    const g = this.ctx, W = this.canvas.width, px = this.map.px;
    const span = MINI_SPAN * px, k = W / span, u = px * k; // u: one block, in minimap pixels
    const sx = (you.x / CELL + HALF) * px - span / 2, sy = (you.z / CELL + HALF) * px - span / 2;
    g.fillStyle = SEA;
    g.fillRect(0, 0, W, W);
    // Only the part of the window that lies on the drawing can be copied.
    const size = SIZE * px;
    const x0 = Math.max(0, sx), y0 = Math.max(0, sy), x1 = Math.min(size, sx + span), y1 = Math.min(size, sy + span);
    if (x1 > x0 && y1 > y0) g.drawImage(this.map.blocks, x0, y0, x1 - x0, y1 - y0, (x0 - sx) * k, (y0 - sy) * k, (x1 - x0) * k, (y1 - y0) * k);
    const at = (v) => (v / CELL + HALF) * px * k;
    g.save();
    g.translate(-sx * k, -sy * k);
    cars(g, at, u, parked, spares);
    route(g, (c) => c * u, u, plan);
    g.restore();
    arrow(g, W / 2, W / 2, you.yaw, u * 0.5);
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
