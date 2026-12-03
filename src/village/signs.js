import * as THREE from 'three';

// The village's signs: painted boards, drawn at low resolution like the city's
// neon ones and laid out the same way, so both go through the same material.
// Top half: eight boards, 128 x 64. Bottom half: a white square for plain
// glowing boxes (where materials.js's WHITE_UV expects it).
const WORDS = ['BAKERY', 'CAFE', 'FISH', 'INN', 'CHANDLER', 'TAVERN', 'ICES', 'POST'];
const BOARD = [['#f1e6c8', '#27405e'], ['#27405e', '#f1e6c8'], ['#f1e6c8', '#8a2f2a'], ['#2f5a48', '#f1e6c8'], ['#f1e6c8', '#2f5a48'], ['#7a2a2a', '#f4dca0'], ['#f6d8dc', '#27405e'], ['#b8342c', '#f1e6c8']];

export const SIGNS = [];

export function makeVillageAtlas() {
  const W = 512, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const tmp = document.createElement('canvas');
  tmp.width = 128; tmp.height = 64;
  const t = tmp.getContext('2d', { willReadFrequently: true });
  const FONT = 'Georgia, "DejaVu Serif", "Times New Roman", serif';

  SIGNS.length = 0;
  WORDS.forEach((word, i) => {
    const x = (i % 4) * 128, y = Math.floor(i / 4) * 64, [bg, fg] = BOARD[i];
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, 128, 64);
    ctx.fillStyle = fg;
    ctx.fillRect(x + 3, y + 3, 122, 2); ctx.fillRect(x + 3, y + 59, 122, 2);
    ctx.fillRect(x + 3, y + 3, 2, 58); ctx.fillRect(x + 123, y + 3, 2, 58);
    // The word, with its edges made hard: threshold the alpha.
    t.clearRect(0, 0, 128, 64);
    t.fillStyle = '#fff';
    t.textAlign = 'center';
    t.textBaseline = 'middle';
    let size = 40;
    do { t.font = `700 ${size}px ${FONT}`; size -= 1; } while (t.measureText(word).width > 104 && size > 8);
    t.fillText(word, 64, 34);
    const img = t.getImageData(0, 0, 128, 64), d = img.data, c = parseInt(fg.slice(1), 16);
    for (let k = 0; k < d.length; k += 4) {
      if (d[k + 3] > 110) { d[k] = (c >> 16) & 255; d[k + 1] = (c >> 8) & 255; d[k + 2] = c & 255; d[k + 3] = 255; } else d[k + 3] = 0;
    }
    t.putImageData(img, 0, 0);
    ctx.drawImage(tmp, x, y);
    SIGNS.push({ word, uv: [x / W, 1 - (y + 64) / H, (x + 128) / W, 1 - y / H] });
  });

  ctx.fillStyle = '#fff';
  ctx.fillRect(480, 128, 32, 128);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  return tex;
}

// uv of each board is known before the picture is drawn: the layout is fixed.
WORDS.forEach((word, i) => {
  const x = (i % 4) * 128, y = Math.floor(i / 4) * 64;
  SIGNS.push({ word, uv: [x / 512, 1 - (y + 64) / 256, (x + 128) / 512, 1 - y / 256] });
});
export const sign = (word) => SIGNS.find((s) => s.word === word);
