const fs = require('node:fs');
const { PNG } = require('pngjs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const image = PNG.sync.read(fs.readFileSync(path.join(root, 'tests/assets/underthepalemoonweliveandloveasone.png')));
const width = image.width, height = image.height;
const dark = new Uint8Array(width * height);
const integral = new Uint32Array((width + 1) * (height + 1));
for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
  const i = (y * width + x) * 4;
  dark[y * width + x] = image.data[i] < 30 && image.data[i + 1] < 40 ? 1 : 0;
  integral[(y + 1) * (width + 1) + x + 1] = dark[y * width + x] + integral[y * (width + 1) + x + 1] + integral[(y + 1) * (width + 1) + x] - integral[y * (width + 1) + x];
}
function darkCount(x, y, w, h) {
  const stride = width + 1;
  return integral[(y + h) * stride + x + w] - integral[y * stride + x + w] - integral[(y + h) * stride + x] + integral[y * stride + x];
}
function template(letter, scale) {
  const png = PNG.sync.read(fs.readFileSync(path.join(root, 'glyphs', `${letter}.png`)));
  let x0 = png.width, y0 = png.height, x1 = 0, y1 = 0;
  for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) {
    if (png.data[(y * png.width + x) * 4] < 100) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  const sourceW = x1 - x0 + 1, sourceH = y1 - y0 + 1;
  const w = Math.round(sourceW * scale), h = Math.round(sourceH * scale);
  const points = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = x0 + Math.min(sourceW - 1, Math.floor(x / scale));
    const sy = y0 + Math.min(sourceH - 1, Math.floor(y / scale));
    if (png.data[(sy * png.width + sx) * 4] < 100) points.push(y * w + x);
  }
  return { letter, scale, w, h, points };
}
const results = [];
for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
  let best = { score: -1 };
  for (const scale of [0.45, 0.5, 0.55, 0.6, 0.65, 0.7]) {
    const t = template(letter, scale);
    for (let y = 8; y <= Math.min(40, height - t.h); y++) for (let x = 10; x <= width - t.w - 10; x++) {
      let hit = 0;
      for (const p of t.points) hit += dark[(y + Math.floor(p / t.w)) * width + x + p % t.w];
      const total = darkCount(x, y, t.w, t.h);
      const score = 2 * hit / (t.points.length + total || 1);
      if (score > best.score) best = { letter, scale, x, y, w: t.w, h: t.h, score: +score.toFixed(3), hit, total };
    }
  }
  results.push(best);
}
console.log(results);
