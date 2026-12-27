import { GIFEncoder, quantize, applyPalette } from '../vendor/gifenc.esm.js';
import { pack } from './pack.js';

const GRAY_T = 14;
const luma = (r, g, b) => (r * 77 + g * 150 + b * 29 + 128) >> 8;

function buildPalette(smp, colors, alpha) {
  const room = colors - 1;
  const n = smp.length / 4;
  const odd = new Uint8ClampedArray(smp.length);
  let o = 0;
  for (let p = 0; p < smp.length; p += 4) {
    const r = smp[p];
    const g = smp[p + 1];
    const b = smp[p + 2];
    if (Math.max(r, g, b) - Math.min(r, g, b) > GRAY_T) {
      odd[o++] = r;
      odd[o++] = g;
      odd[o++] = b;
      odd[o++] = 255;
    }
  }
  const frac = n ? o / 4 / n : 1;
  let palette;
  let gray = 0;
  if (n && frac < 0.02) {
    const extra = frac > 0.0005 ? quantize(odd.slice(0, o), Math.max(2, Math.min(48, room >> 2))) : [];
    gray = Math.max(2, room - extra.length);
    palette = [];
    for (let i = 0; i < gray; i++) {
      const v = Math.round((i * 255) / (gray - 1));
      palette.push([v, v, v]);
    }
    palette.push(...extra);
  } else {
    palette = n ? quantize(smp, room) : [[0, 0, 0]];
  }
  if (alpha) palette.push([0, 0, 0, 0]);
  return { palette, gray };
}

function grayIndex(full, palette, gray, alpha) {
  const solid = alpha ? palette.length - 1 : palette.length;
  const index = new Uint8Array(full.length / 4);
  const k = (gray - 1) / 255;
  const cache = new Map();
  for (let i = 0, p = 0; i < index.length; i++, p += 4) {
    if (alpha && full[p + 3] < 128) {
      index[i] = solid;
      continue;
    }
    const r = full[p];
    const g = full[p + 1];
    const b = full[p + 2];
    const gi = Math.round(luma(r, g, b) * k);
    if (solid === gray || Math.max(r, g, b) - Math.min(r, g, b) <= GRAY_T) {
      index[i] = gi;
      continue;
    }
    const key = (r << 16) | (g << 8) | b;
    let best = cache.get(key);
    if (best === undefined) {
      const gv = palette[gi][0];
      let bd = (r - gv) ** 2 + (g - gv) ** 2 + (b - gv) ** 2;
      best = gi;
      for (let j = gray; j < solid; j++) {
        const c = palette[j];
        const dd = (r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2;
        if (dd < bd) {
          bd = dd;
          best = j;
        }
      }
      cache.set(key, best);
    }
    index[i] = best;
  }
  return index;
}

const BAYER = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
let mixPal = null;
let mixNN = null;
let mixCache = null;
function mixSetup(pal) {
  if (mixPal && mixPal.length === pal.length && mixPal.every((c, k) => c[0] === pal[k][0] && c[1] === pal[k][1] && c[2] === pal[k][2])) return;
  mixPal = pal;
  mixCache = new Map();
  const n = pal.length;
  mixNN = new Float64Array(n).fill(Infinity);
  for (let a = 0; a < n; a++) {
    for (let b = 0; b < n; b++) {
      if (a === b) continue;
      const dd = (pal[a][0] - pal[b][0]) ** 2 + (pal[a][1] - pal[b][1]) ** 2 + (pal[a][2] - pal[b][2]) ** 2;
      if (dd < mixNN[a]) mixNN[a] = dd;
    }
  }
}
function mixFor(r, g, b) {
  const pal = mixPal;
  const n = pal.length;
  let i1 = 0;
  let d1 = Infinity;
  for (let k = 0; k < n; k++) {
    const c = pal[k];
    const dd = (r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2;
    if (dd < d1) {
      d1 = dd;
      i1 = k;
    }
  }
  const c1 = pal[i1];
  let i2 = i1;
  let amt = 0;
  let best = d1;
  for (let k = 0; k < n; k++) {
    if (k === i1) continue;
    const c = pal[k];
    const vx = c[0] - c1[0];
    const vy = c[1] - c1[1];
    const vz = c[2] - c1[2];
    const len = vx * vx + vy * vy + vz * vz;
    if (len > 2.56 * Math.max(mixNN[i1], mixNN[k]) || len > 48 * 48) continue;
    const tt = ((r - c1[0]) * vx + (g - c1[1]) * vy + (b - c1[2]) * vz) / len;
    if (tt <= 0.03) continue;
    const t = Math.min(1, tt);
    const res = (r - c1[0] - t * vx) ** 2 + (g - c1[1] - t * vy) ** 2 + (b - c1[2] - t * vz) ** 2;
    if (res < best) {
      best = res;
      i2 = k;
      amt = Math.round(t * 64);
    }
  }
  return [i1, i2, amt];
}
function mixIndex(full, w, pal) {
  mixSetup(pal);
  const index = new Uint8Array(full.length / 4);
  for (let i = 0, p = 0; i < index.length; i++, p += 4) {
    const r = full[p];
    const g = full[p + 1];
    const b = full[p + 2];
    const fine = r < 64 && g < 64 && b < 64;
    const key = fine ? (1 << 18) | (r << 12) | (g << 6) | b : ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let e = mixCache.get(key);
    if (!e) {
      e = fine ? mixFor(r, g, b) : mixFor((r & 252) | (r >> 6), (g & 252) | (g >> 6), (b & 252) | (b >> 6));
      mixCache.set(key, e);
    }
    index[i] = e[2] > BAYER[(((i / w) | 0) & 7) * 8 + (i % w & 7)] ? e[1] : e[0];
  }
  return index;
}

function toIndex(full, w, h, step, colors, alpha, fixed, gray, dither) {
  if (fixed && gray) return { palette: fixed, index: grayIndex(full, fixed, gray, alpha) };
  if (fixed) {
    const solid = alpha ? fixed.slice(0, -1) : fixed;
    const index = dither ? mixIndex(full, w, solid) : applyPalette(full, solid);
    if (alpha) for (let i = 0, p = 3; i < index.length; i++, p += 4) if (full[p] < 128) index[i] = solid.length;
    return { palette: fixed, index };
  }
  if (!alpha) {
    const palette = quantize(subsample(full, w, h, step), colors);
    return { palette, index: applyPalette(full, palette) };
  }
  const smp = subsample(full, w, h, step, true);
  const palette = smp.length ? quantize(smp, colors - 1) : [[0, 0, 0]];
  const index = applyPalette(full, palette);
  const ti = palette.length;
  for (let i = 0, p = 3; i < index.length; i++, p += 4) if (full[p] < 128) index[i] = ti;
  palette.push([0, 0, 0, 0]);
  return { palette, index };
}

function sameMask(frames, palettes) {
  const tiOf = (pal) => pal.findIndex((c) => c[3] === 0);
  const t0 = tiOf(palettes[0]);
  const f0 = frames[0];
  for (let i = 1; i < frames.length; i++) {
    const ti = tiOf(palettes[i]);
    const f = frames[i];
    for (let p = 0; p < f.length; p++) if ((f[p] === ti) !== (f0[p] === t0)) return false;
  }
  return true;
}

function subsample(full, w, h, step, opaqueOnly) {
  const out = new Uint8ClampedArray(Math.ceil(w / step) * Math.ceil(h / step) * 4);
  let o = 0;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const s = (y * w + x) * 4;
      if (opaqueOnly && full[s + 3] < 128) continue;
      out[o++] = full[s];
      out[o++] = full[s + 1];
      out[o++] = full[s + 2];
      out[o++] = 255;
    }
  }
  return out.slice(0, o);
}

let grabCtx = null;

async function grabFrame({ id, frame, crop, w, h, bg, bands, band, packed }) {
  if (!grabCtx || grabCtx.canvas.width !== w || grabCtx.canvas.height !== h) grabCtx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  grabCtx.imageSmoothingQuality = 'high';
  grabCtx.fillStyle = bg;
  grabCtx.fillRect(0, 0, w, h);
  grabCtx.drawImage(frame, crop.x, crop.y, crop.w, crop.h, 0, 0, w, h);
  frame.close();
  const px = grabCtx.getImageData(0, 0, w, h).data;
  const size = w * band * 4;
  const strip = new Uint8ClampedArray(size * bands.length);
  bands.forEach((y, i) => strip.set(px.subarray(y * w * 4, y * w * 4 + size), i * size));
  const data = packed ? await pack(px) : px.buffer;
  self.postMessage({ id, data, strip }, [data, strip.buffer]);
}

self.onmessage = (e) => {
  const d = e.data;
  try {
    if (d.type === 'grab') {
      grabFrame(d).catch((err) => self.postMessage({ id: d.id, error: String((err && err.message) || err) }));
      return;
    }
    if (d.type === 'index') {
      const full = new Uint8ClampedArray(d.rgba);
      const { palette, index } = toIndex(full, d.w, d.h, d.step, d.colors, d.alpha, d.palette, d.gray, d.dither);
      const panels = d.panels.map((p) => {
        const out = new Uint8Array(p.w * d.h);
        for (let y = 0; y < d.h; y++) {
          const s = y * d.w + p.x;
          out.set(index.subarray(s, s + p.w), y * p.w);
        }
        return out;
      });
      self.postMessage({ id: d.id, palette, panels }, panels.map((p) => p.buffer));
      return;
    }
    if (d.type === 'palette') {
      self.postMessage({ id: d.id, ...buildPalette(new Uint8ClampedArray(d.samples), d.colors, d.alpha) });
      return;
    }
    if (d.type === 'estimate') {
      const full = new Uint8ClampedArray(d.rgba);
      let palette;
      let index;
      if (d.shared) {
        const bp = buildPalette(subsample(full, d.w, d.h, d.step, true), d.colors, d.alpha);
        ({ palette, index } = toIndex(full, d.w, d.h, d.step, d.colors, d.alpha, bp.palette, bp.gray, d.dither));
      } else ({ palette, index } = toIndex(full, d.w, d.h, d.step, d.colors, d.alpha));
      const sizes = d.panels.map((p) => {
        const out = new Uint8Array(p.w * d.h);
        for (let y = 0; y < d.h; y++) out.set(index.subarray(y * d.w + p.x, y * d.w + p.x + p.w), y * p.w);
        const gif = GIFEncoder();
        gif.writeFrame(out, p.w, d.h, { palette, delay: 100 });
        gif.writeFrame(out, p.w, d.h, { palette: d.shared ? undefined : palette, delay: 100 });
        gif.finish();
        return gif.bytes().length / 2;
      });
      self.postMessage({ id: d.id, sizes });
      return;
    }
    if (d.type === 'encode') {
      const gif = GIFEncoder();
      let dispose = d.alpha ? 2 : -1;
      if (d.alpha && sameMask(d.frames, d.palettes)) dispose = 1;
      const base = d.palettes[0];
      const delta = d.shared && !d.alpha && base.length < 256;
      const keepIdx = base.length;
      const first = delta ? [...base, [0, 0, 0]] : base;
      const tol = d.tol || 0;
      let close = null;
      if (delta && tol > 0) {
        const n = base.length;
        close = new Uint8Array(n * n);
        for (let a = 0; a < n; a++) {
          for (let b = 0; b < n; b++) {
            const x = base[a];
            const y = base[b];
            if (Math.abs(x[0] - y[0]) <= tol && Math.abs(x[1] - y[1]) <= tol && Math.abs(x[2] - y[2]) <= tol) close[a * n + b] = 1;
          }
        }
      }
      const avg = d.delays.reduce((a, b) => a + b, 0) / Math.max(1, d.delays.length);
      const HOLD = Math.max(2, Math.min(5, Math.round(100 / Math.max(1, avg))));
      let near = null;
      if (delta) {
        const n = base.length;
        const d2 = (x, y) => (x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2;
        const nn = new Float64Array(n).fill(Infinity);
        for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (a !== b) nn[a] = Math.min(nn[a], d2(base[a], base[b]));
        near = new Uint8Array(n * n);
        for (let a = 0; a < n; a++) {
          for (let b = 0; b < n; b++) {
            const dd = d2(base[a], base[b]);
            if (dd <= 2.56 * Math.max(nn[a], nn[b]) && dd <= 48 * 48) near[a * n + b] = 1;
          }
        }
      }
      const N = d.frames.length;
      const size = delta ? d.frames[0].length : 0;
      let shown = delta ? new Uint8Array(size) : null;
      const want = delta ? new Uint8Array(size) : null;
      const cnt = delta ? new Uint8Array(size) : null;
      const BW = Math.ceil(d.width / 8);
      const BH = Math.ceil(d.height / 8);
      const MOVE_MIN = d.moveMin || 6;
      const far = delta ? new Uint8Array(BW * BH) : null;
      const moving = delta ? new Uint8Array(BW * BH) : null;
      const findMotion = (frame) => {
        const n = base.length;
        far.fill(0);
        for (let y = 0, p = 0; y < d.height; y++) {
          const row = (y >> 3) * BW;
          for (let x = 0; x < d.width; x++, p++) {
            const a = frame[p];
            const b = shown[p];
            if (a !== b && !near[a * n + b] && far[row + (x >> 3)] < 255) far[row + (x >> 3)]++;
          }
        }
        moving.fill(0);
        for (let by = 0; by < BH; by++) {
          for (let bx = 0; bx < BW; bx++) {
            if (far[by * BW + bx] < MOVE_MIN) continue;
            for (let yy = Math.max(0, by - 1); yy <= Math.min(BH - 1, by + 1); yy++)
              for (let xx = Math.max(0, bx - 1); xx <= Math.min(BW - 1, bx + 1); xx++) moving[yy * BW + xx] = 1;
          }
        }
      };
      const settle = (frame, out) => {
        const n = base.length;
        const W = d.width;
        findMotion(frame);
        for (let p = 0; p < size; p++) {
          const a = frame[p];
          const b = shown[p];
          if (a === b || (close && close[a * n + b])) {
            cnt[p] = 0;
            if (out) out[p] = keepIdx;
            continue;
          }
          if (near[a * n + b] && !moving[(((p / W) | 0) >> 3) * BW + ((p % W) >> 3)]) {
            if (want[p] === a) cnt[p]++;
            else {
              want[p] = a;
              cnt[p] = 1;
            }
            if (cnt[p] < HOLD) {
              if (out) out[p] = keepIdx;
              continue;
            }
          }
          cnt[p] = 0;
          shown[p] = a;
          if (out) out[p] = a;
        }
      };
      let frame0 = null;
      if (delta && N > 1) {
        shown.set(d.frames[0]);
        for (let i = 1; i < N; i++) settle(d.frames[i], null);
        settle(d.frames[0], null);
        frame0 = shown.slice();
        cnt.fill(0);
      }
      const trace = [];
      for (let i = 0; i < N; i++) {
        const pal = d.palettes[i];
        const ti = d.alpha ? pal.findIndex((c) => c[3] === 0) : -1;
        let frame = d.frames[i];
        if (delta && i === 0) {
          if (frame0) frame = frame0;
          shown.set(frame);
        } else if (delta) {
          const out = new Uint8Array(size);
          settle(frame, out);
          frame = out;
        }
        gif.writeFrame(frame, d.width, d.height, {
          palette: d.shared && i > 0 ? undefined : delta ? first : pal,
          delay: d.delays[i],
          repeat: 0,
          transparent: delta ? i > 0 : ti >= 0,
          transparentIndex: delta ? keepIdx : ti >= 0 ? ti : 0,
          dispose: delta ? 1 : dispose,
        });
        if (d.trace) trace.push(gif.bytesView().length);
        if (d.stop && i % 8 === 7 && gif.bytesView().length > d.stop) {
          self.postMessage({ size: Math.round((gif.bytesView().length * N) / (i + 1)), bytes: null });
          return;
        }
      }
      gif.finish();
      if (d.trace) {
        self.postMessage({ trace });
        return;
      }
      const bytes = gif.bytes();
      self.postMessage({ bytes, size: bytes.length }, [bytes.buffer]);
      return;
    }
    throw new Error('unknown task: ' + d.type);
  } catch (err) {
    self.postMessage({ id: d.id, error: String((err && err.message) || err) });
  }
};
