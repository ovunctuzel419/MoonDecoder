const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// The reference images have different margins. Keep only each glyph's ink and
// place it relative to its bottom edge, so neighboring glyphs can overlap.
export function prepareGlyphs(images, scale = 0.8) {
  const glyphs = {};
  for (const letter of LETTERS) {
    const image = images[letter];
    let left = image.width, bottom = 0;
    for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
      if (image.data[(y * image.width + x) * 4] < 100) {
        left = Math.min(left, x);
        bottom = Math.max(bottom, y);
      }
    }
    const points = [];
    for (let y = 0; y < Math.ceil(image.height * scale); y++) for (let x = 0; x < Math.ceil(image.width * scale); x++) {
      const sx = Math.min(image.width - 1, Math.floor(x / scale));
      const sy = Math.min(image.height - 1, Math.floor(y / scale));
      if (image.data[(sy * image.width + sx) * 4] < 100) {
        points.push([x - Math.round(left * scale), y - Math.round(bottom * scale) + (letter === 'O' ? -Math.round(16 * scale) : 0)]);
      }
    }
    glyphs[letter] = points;
  }
  return glyphs;
}

export function makeInkMask(image, mode = 'auto') {
  const { width, height, data } = image;
  const mask = new Uint8Array(width * height);
  const tops = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const values = [];
    for (let y = 0; y < height; y++) {
      const p = (y * width + x) * 4;
      values.push((data[p] * 0.3 + data[p + 1] * 0.59 + data[p + 2] * 0.11));
    }
    values.sort((a, b) => a - b);
    tops[x] = values[Math.floor(height * 0.82)];
  }
  let minX = width, maxX = -1, minY = height, maxY = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = (y * width + x) * 4;
    const light = data[p] * 0.3 + data[p + 1] * 0.59 + data[p + 2] * 0.11;
    const green = data[p + 1] - data[p] >= 4;
    const dark = light < tops[x] - 22;
    const on = mode === 'green' ? green : mode === 'dark' ? dark : (green || dark);
    if (on) {
      mask[y * width + x] = 1;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  return { mask, bounds: maxX < minX ? null : { minX, maxX, minY, maxY } };
}

const popcount = n => {
  n -= (n >>> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};

export function decodeLine(image, glyphs, options = {}) {
  const { width, height } = image;
  const { mask, bounds } = makeInkMask(image, options.mode || 'auto');
  if (!bounds) return { text: '', count: 0, message: 'No text found.' };
  const pitch = Number(options.pitch || 23.25);
  const startX = Number(options.startX ?? bounds.minX - 2);
  const baselineY = Number(options.baselineY ?? Math.min(height - 1, bounds.maxY + 1));
  const count = Math.max(1, Math.min(50, Number(options.count || Math.round((bounds.maxX - startX - 37) / pitch) + 1)));
  if (count < 3) return { text: '', count, message: 'Move closer to a full line of text.' };
  const metrics = { U:[-6,-3], N:[-1,-1], D:[-2,3], E:[1,1], R:[3,1], T:[8,-1], H:[-4,-1], P:[-3,2], A:[2,-2], L:[3,-4], M:[0,1], O:[0,3], W:[-2,-1], I:[1,2], V:[-2,-1], S:[2,-2] };
  const factors = [];
  for (let i = 0; i < count; i++) {
    const left = Math.round(startX + (i - 0.5) * pitch);
    const right = Math.round(startX + (i + 0.5) * pitch);
    const cellWidth = right - left, words = Math.ceil(cellWidth * height / 32);
    const target = new Uint32Array(words);
    for (let y = 0; y < height; y++) for (let x = Math.max(0, left); x < Math.min(width, right); x++) {
      if (mask[y * width + x]) {
        const bit = y * cellWidth + x - left;
        target[bit >>> 5] |= 1 << (bit & 31);
      }
    }
    const parts = [-1, 0, 1].map(relative => [...LETTERS].map(letter => {
      const bits = new Uint32Array(words);
      const origin = Math.round(startX + (i + relative) * pitch);
      const [dx, dy] = metrics[letter] || [0, 0];
      for (const [px, py] of glyphs[letter]) {
        const x = origin + px + dx, y = baselineY + py + dy;
        if (x >= left && x < right && y >= 0 && y < height) {
          const bit = y * cellWidth + x - left;
          bits[bit >>> 5] |= 1 << (bit & 31);
        }
      }
      return bits;
    }));
    const score = new Int16Array(26 * 26 * 26);
    for (let a = 0; a < 26; a++) for (let b = 0; b < 26; b++) for (let c = 0; c < 26; c++) {
      let value = 0;
      for (let w = 0; w < words; w++) {
        const union = parts[0][a][w] | parts[1][b][w] | parts[2][c][w];
        value += 2 * popcount(union & target[w]) - popcount(union);
      }
      score[(a * 26 + b) * 26 + c] = value;
    }
    factors.push(score);
  }
  const back = Array.from({ length: count }, () => new Int8Array(26 * 26));
  let state = new Float64Array(26 * 26).fill(-Infinity);
  for (let b = 0; b < 26; b++) for (let c = 0; c < 26; c++) {
    let best = -Infinity;
    for (let a = 0; a < 26; a++) best = Math.max(best, factors[0][(a * 26 + b) * 26 + c]);
    state[b * 26 + c] = best;
  }
  for (let i = 1; i < count - 1; i++) {
    const next = new Float64Array(26 * 26).fill(-Infinity);
    for (let a = 0; a < 26; a++) for (let b = 0; b < 26; b++) for (let c = 0; c < 26; c++) {
      const value = state[a * 26 + b] + factors[i][(a * 26 + b) * 26 + c];
      if (value > next[b * 26 + c]) { next[b * 26 + c] = value; back[i][b * 26 + c] = a; }
    }
    state = next;
  }
  let best = -Infinity, end = 0;
  for (let a = 0; a < 26; a++) for (let b = 0; b < 26; b++) {
    let tail = -Infinity;
    for (let c = 0; c < 26; c++) tail = Math.max(tail, factors[count - 1][(a * 26 + b) * 26 + c]);
    const value = state[a * 26 + b] + tail;
    if (value > best) { best = value; end = a * 26 + b; }
  }
  const sequence = Array(count);
  sequence[count - 2] = Math.floor(end / 26);
  sequence[count - 1] = end % 26;
  for (let i = count - 2; i >= 1; i--) sequence[i - 1] = back[i][sequence[i] * 26 + sequence[i + 1]];
  return { text: sequence.map(index => LETTERS[index]).join(''), count, pitch, startX, baselineY, bounds, score: best };
}
