// The free background videos page. It only reads videos.json: it must not import three or
// anything from ../src, so the game never ends up in this page's bundle.
import videos from './videos.json';

const SITE = 'https://drizzle.joaovictornsv.dev';
const CREDIT = `Footage: Drizzle (${SITE})`;
const MAPS = { island: 'The Island', village: 'The Village' };
const FILTERS = [
  { key: 'map', label: 'Map', name: (v) => MAPS[v] || v },
  { key: 'kind', label: 'Kind' },
  { key: 'weather', label: 'Weather' },
  { key: 'time', label: 'Time of day' },
];

const $ = (id) => document.getElementById(id);
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

// `download` is a Google Drive file id, or a full URL once a file moves to another host.
function downloadLinks(v) {
  if (/^https?:/.test(v.download)) return { direct: v.download };
  const id = encodeURIComponent(v.download);
  return {
    direct: `https://drive.google.com/uc?export=download&id=${id}`,
    share: `https://drive.google.com/file/d/${id}/view`,
  };
}

function copyButton() {
  const b = el('button', { type: 'button', className: 'btn', textContent: 'Copy credit' });
  b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(CREDIT);
      b.textContent = 'Copied';
    } catch {
      b.textContent = 'Select it to copy';
    }
    setTimeout(() => { b.textContent = 'Copy credit'; }, 1800);
  });
  return b;
}

function terms() {
  return [
    el('p', {}, el('strong', { textContent: 'Free to use' }), ', including in monetised work. Credit is welcome but not required.'),
    el('div', { className: 'credit' }, el('code', { textContent: CREDIT }), copyButton()),
  ];
}

$('terms').append(...terms());

// ---- Filters -------------------------------------------------------------

const chosen = Object.fromEntries(FILTERS.map((f) => [f.key, null]));

function renderFilters() {
  const box = $('filters');
  box.replaceChildren();
  for (const f of FILTERS) {
    const values = [...new Set(videos.map((v) => v[f.key]).filter(Boolean))];
    if (values.length < 2) continue; // nothing to choose between
    const chips = el('div', { className: 'chips', role: 'group' });
    chips.setAttribute('aria-label', f.label);
    for (const value of [null, ...values]) {
      const chip = el('button', { type: 'button', className: 'chip', textContent: value == null ? 'all' : (f.name ? f.name(value) : value) });
      chip.setAttribute('aria-pressed', String(chosen[f.key] === value));
      chip.addEventListener('click', () => { chosen[f.key] = value; renderFilters(); renderGrid(); });
      chips.append(chip);
    }
    box.append(el('span', { textContent: f.label }), chips);
  }
  box.hidden = !box.children.length;
}

// ---- Grid ----------------------------------------------------------------

const metaLine = (v) => [MAPS[v.map] || v.map, v.kind, v.resolution].filter(Boolean).join(' · ');

function card(v) {
  const img = el('img', { src: `https://img.youtube.com/vi/${encodeURIComponent(v.youtube)}/hqdefault.jpg`, alt: '', loading: 'lazy', decoding: 'async' });
  const b = el('button', { type: 'button', className: 'card' },
    el('div', { className: 'thumb' }, img, el('span', { className: 'dur', textContent: v.duration })),
    el('div', { className: 'body' }, el('h2', { textContent: v.title }), el('p', { className: 'meta', textContent: metaLine(v) })));
  b.addEventListener('click', () => openVideo(v));
  return b;
}

function renderGrid() {
  const shown = videos.filter((v) => FILTERS.every((f) => chosen[f.key] == null || v[f.key] === chosen[f.key]));
  $('grid').replaceChildren(...shown.map(card));
  const empty = $('empty');
  empty.hidden = shown.length > 0;
  empty.textContent = videos.length ? 'No video matches these filters yet.' : 'The first videos are being recorded. Check back soon.';
}

// ---- The open video -------------------------------------------------------

const dialog = $('open');

function openVideo(v) {
  const links = downloadLinks(v);
  const row = (label, value) => value ? [el('div', {}, el('dt', { textContent: label }), el('dd', { textContent: value }))] : [];
  const close = el('button', { type: 'button', className: 'close', textContent: '×', ariaLabel: 'Close' });
  close.addEventListener('click', () => dialog.close());

  const download = el('a', { className: 'btn main', href: links.direct, textContent: `Download${v.size ? ` (${v.size})` : ''}`, rel: 'noopener' });
  const play = el('a', { className: 'btn', href: `/?map=${encodeURIComponent(v.map)}`, textContent: 'Play this map' });
  const note = links.share
    ? el('p', { className: 'note' }, 'The file is on Google Drive. For big files Drive first shows a page saying it can\'t scan it for viruses; choose "Download anyway". If the download doesn\'t start, ',
      el('a', { href: links.share, target: '_blank', rel: 'noopener', textContent: 'open it on Drive' }), '.')
    : null;

  dialog.replaceChildren(
    close,
    el('div', { className: 'player' }, el('iframe', {
      src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.youtube)}?rel=0`,
      title: v.title,
      allow: 'encrypted-media; picture-in-picture; fullscreen',
      allowFullscreen: true,
      referrerPolicy: 'strict-origin-when-cross-origin',
    })),
    el('div', { className: 'detail' },
      el('h2', { id: 'open-title', textContent: v.title }),
      el('dl', {}, ...[
        ...row('Map', MAPS[v.map] || v.map), ...row('Kind', v.kind), ...row('Duration', v.duration),
        ...row('Resolution', v.resolution), ...row('Frame rate', v.fps && `${v.fps} fps`), ...row('Weather', v.weather),
        ...row('Time of day', v.time), ...row('Size', v.size), ...row('Added', v.added),
      ]),
      el('div', { className: 'actions' }, download, play),
      note,
      el('div', { className: 'terms' }, ...terms())));

  if (location.hash !== `#${v.id}`) history.replaceState(null, '', `#${v.id}`);
  dialog.showModal();
}

// Closing removes the player, so the video stops.
dialog.addEventListener('close', () => {
  dialog.replaceChildren();
  history.replaceState(null, '', location.pathname + location.search);
});
// A click on the backdrop closes it.
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

function openFromHash() {
  const v = videos.find((x) => `#${x.id}` === location.hash);
  if (v && !dialog.open) openVideo(v);
}
window.addEventListener('hashchange', openFromHash);

renderFilters();
renderGrid();
openFromHash();
