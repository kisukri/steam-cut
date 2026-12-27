import { hexifyGif, hexifyPng } from './hexify.js';
import { t } from './i18n.js';
import { canPack, pack, unpack } from './pack.js';

export const STEAM_LIMIT = 5 * 1024 * 1024;
export const GUIDE_LIMIT = 2000000;
export const sizeLimit = (key) => (key === 'guide' ? GUIDE_LIMIT : STEAM_LIMIT);
export const limitMB = (key) => (key === 'guide' ? 2 : 5);
const MEMORY_BUDGET = 700 * 1024 * 1024;
const SAMPLE_PIXELS = 20000;
const POOL = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));

export function frameCap(geo) {
  return Math.max(100, Math.min(3000, Math.floor(MEMORY_BUDGET / (geo.stripW * geo.stripH))));
}

const WORKER_URL = new URL('./gif-worker.js', import.meta.url);

function makeWorker() {
  return new Worker(WORKER_URL, { type: 'module' });
}

function runOnce(msg, transfer = []) {
  return new Promise((resolve, reject) => {
    const w = makeWorker();
    w.onmessage = (e) => {
      w.terminate();
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data);
    };
    w.onerror = (e) => {
      w.terminate();
      reject(new Error(e.message || t('err.worker')));
    };
    w.postMessage(msg, transfer);
  });
}

class IndexPool {
  constructor(n) {
    this.workers = [];
    this.pending = new Map();
    this.next = 0;
    this.seq = 0;
    for (let i = 0; i < n; i++) {
      const w = makeWorker();
      w.onmessage = (e) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        this.pending.delete(e.data.id);
        e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data);
      };
      w.onerror = (e) => {
        for (const p of this.pending.values()) p.reject(new Error(e.message || t('err.worker')));
        this.pending.clear();
      };
      this.workers.push(w);
    }
  }
  run(msg, transfer) {
    const id = ++this.seq;
    const w = this.workers[this.next++ % this.workers.length];
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      w.postMessage({ ...msg, id }, transfer);
    });
  }
  get inflight() {
    return this.pending.size;
  }
  close() {
    this.workers.forEach((w) => w.terminate());
  }
}

function samplePixels(data, w, h, step) {
  const out = new Uint8ClampedArray(Math.ceil(w / step) * Math.ceil(h / step) * 4);
  let o = 0;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const s = (y * w + x) * 4;
      if (data[s + 3] < 128) continue;
      out[o++] = data[s];
      out[o++] = data[s + 1];
      out[o++] = data[s + 2];
      out[o++] = 255;
    }
  }
  return out.slice(0, o);
}

export const STEADY = { hold: 4, drift: 3, fresh: 2 };
const CELL = 8;
const CALM_FRAMES = 10;
const CALM_DRIFT = 1;
const DARK = 8;

function findDrift(px, held, w, h, limit) {
  const cols = Math.ceil(w / CELL);
  const drifted = new Uint8Array(cols * Math.ceil(h / CELL));
  for (let top = 0, cell = 0; top < h; top += CELL) {
    const bottom = Math.min(h, top + CELL);
    for (let left = 0; left < w; left += CELL, cell++) {
      const right = Math.min(w, left + CELL);
      let r = 0;
      let g = 0;
      let b = 0;
      for (let y = top; y < bottom; y++) {
        for (let p = (y * w + left) * 4, end = (y * w + right) * 4; p < end; p += 4) {
          r += px[p] - held[p];
          g += px[p + 1] - held[p + 1];
          b += px[p + 2] - held[p + 2];
        }
      }
      if (Math.max(Math.abs(r), Math.abs(g), Math.abs(b)) > limit * (bottom - top) * (right - left)) drifted[cell] = 1;
    }
  }
  return drifted;
}

function startHold(px) {
  return { held: px.slice(), anchor: px.slice(), calm: new Uint8Array(px.length / 4) };
}

const within = (a, b, p, tol) => Math.abs(a[p] - b[p]) <= tol && Math.abs(a[p + 1] - b[p + 1]) <= tol && Math.abs(a[p + 2] - b[p + 2]) <= tol;

function steady(px, { held, anchor, calm }, w, h, { hold, drift, fresh }) {
  const drifted = findDrift(px, held, w, h, drift);
  const cols = Math.ceil(w / CELL);
  for (let y = 0, p = 0, i = 0; y < h; y++) {
    const row = Math.floor(y / CELL) * cols;
    for (let x = 0; x < w; x++, p += 4, i++) {
      let tol = drifted[row + (x >> 3)] ? fresh : hold;
      if (within(px, anchor, p, CALM_DRIFT)) {
        if (calm[i] < CALM_FRAMES) calm[i]++;
        else if (Math.max(px[p], px[p + 1], px[p + 2]) <= DARK) tol = 0;
      } else {
        calm[i] = 0;
        anchor[p] = px[p];
        anchor[p + 1] = px[p + 1];
        anchor[p + 2] = px[p + 2];
      }
      if (within(px, held, p, tol) && px[p + 3] === held[p + 3]) {
        px[p] = held[p];
        px[p + 1] = held[p + 1];
        px[p + 2] = held[p + 2];
      } else {
        held[p] = px[p];
        held[p + 1] = px[p + 1];
        held[p + 2] = px[p + 2];
        held[p + 3] = px[p + 3];
      }
    }
  }
}

function defaultPaint(crop, bg) {
  return (ctx, w, h, drawable) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(drawable, crop.x, crop.y, crop.w, crop.h, 0, 0, w, h);
  };
}

export async function captureFrames(source, { crop, geo, start, end, fps, bg, colors, maxFrames, onProgress, isCancelled, frames, paint, expected: exp, alpha = false, fixedPalette = false, globalPalette = false, dither = 0, still = STEADY }) {
  const w = geo.stripW;
  const h = geo.stripH;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const step = Math.max(1, Math.round(Math.sqrt((w * h) / SAMPLE_PIXELS)));
  const expected = Math.min(maxFrames, exp || (source.animated ? estimateFrames(source, start, end, fps) : 1));
  const draw = paint || defaultPaint(crop, bg);
  const pixels = (drawable, f) => {
    if (drawable instanceof ImageData) return drawable.data.slice();
    draw(ctx, w, h, drawable, f);
    return ctx.getImageData(0, 0, w, h).data;
  };
  const panelGeo = geo.panels.map((p) => ({ x: p.x, w: p.w }));
  const pool = new IndexPool(POOL);
  const jobs = [];
  const live = new Set();
  const delays = [];
  let done = 0;
  let shared = null;
  let held = null;

  try {
    if (globalPalette && source.animated) {
      const K = 12;
      const st = start || 0;
      const len = Math.max(0, (end || source.duration || 0) - st);
      const parts = [];
      const spots = Array.from({ length: K }, (_, k) => st + ((k + 0.5) / K) * len);
      const picks = source.pick && source.pick(spots)[Symbol.asyncIterator]();
      for (const spot of spots) {
        if (isCancelled && isCancelled()) throw new Error(t('st.cancelled'));
        const drawable = picks ? (await picks.next()).value : await source.renderAt(spot);
        parts.push(samplePixels(pixels(drawable, { angle: 0 }), w, h, step));
      }
      if (picks) await picks.return();
      const samples = new Uint8ClampedArray(parts.reduce((a, b) => a + b.length, 0));
      let o = 0;
      for (const part of parts) {
        samples.set(part, o);
        o += part.length;
      }
      const r = await runOnce({ type: 'palette', samples: samples.buffer, colors, alpha }, [samples.buffer]);
      shared = { palette: r.palette, gray: r.gray };
    }
    for await (const f of frames || source.iterate(start, end, fps)) {
      if (isCancelled && isCancelled()) throw new Error(t('st.cancelled'));
      const { drawable, delay } = f;
      const px = pixels(drawable, f);
      if (globalPalette && source.animated) {
        if (held) steady(px, held, w, h, still);
        else held = startHold(px);
      }
      const rgba = px.buffer;
      const job = pool.run({ type: 'index', rgba, w, h, step, colors, alpha, panels: panelGeo, palette: shared && shared.palette, gray: shared ? shared.gray : 0, dither }, [rgba]).then((r) => {
        done++;
        if (onProgress) onProgress(done, expected);
        return r;
      });
      if (fixedPalette && !shared) shared = { palette: (await job).palette, gray: 0 };
      jobs.push(job);
      live.add(job);
      job.then(() => live.delete(job), () => live.delete(job));
      delays.push(delay);
      while (live.size > POOL * 3) await Promise.race(live);
      if (delays.length >= maxFrames) break;
    }
    const results = await Promise.all(jobs);
    return {
      panels: geo.panels.map((_, i) => results.map((r) => r.panels[i])),
      palettes: results.map((r) => r.palette),
      delays,
      widths: geo.panels.map((p) => p.w),
      height: h,
      alpha,
      shared: !!shared,
      gray: shared ? shared.gray : 0,
    };
  } finally {
    pool.close();
  }
}

function estimateFrames(source, start, end, fps) {
  if (fps) return Math.max(1, Math.round((end - start) * fps));
  if (source.kind === 'gif') {
    let n = 0;
    for (let i = 0; i < source.starts.length; i++) {
      const s = source.starts[i];
      if (s + source.delays[i] > start * 1000 && s < end * 1000) n++;
    }
    return Math.max(1, n);
  }
  return 1;
}

function pickFrames(delays, keep) {
  const n = delays.length;
  if (keep >= n) return { idx: delays.map((_, i) => i), delays: delays.slice() };
  const idx = [];
  for (let j = 0; j < keep; j++) idx.push(Math.floor((j * n) / keep));
  const merged = idx.map((s, j) => {
    const stop = j + 1 < idx.length ? idx[j + 1] : n;
    let sum = 0;
    for (let k = s; k < stop; k++) sum += delays[k];
    return sum;
  });
  return { idx, delays: merged };
}

function toCentiseconds(delays) {
  let acc = 0;
  let used = 0;
  return delays.map((d) => {
    acc += d;
    const target = Math.round(acc / 10) * 10;
    const r = Math.max(20, target - used);
    used += r;
    return r;
  });
}

async function encodeGifs(cap, keep, tol = 0, moveMin = 0, stop = 0) {
  const { idx, delays } = pickFrames(cap.delays, keep);
  const cs = toCentiseconds(delays);
  const pals = idx.map((i) => cap.palettes[i]);
  const results = await Promise.all(
    cap.panels.map((frames, p) =>
      runOnce({ type: 'encode', frames: idx.map((i) => frames[i]), palettes: pals, delays: cs, width: cap.widths[p], height: cap.height, alpha: cap.alpha, shared: cap.shared, tol, moveMin, stop })
    )
  );
  return { files: results.map((r) => r.bytes), sizes: results.map((r) => r.size), frameCount: idx.length };
}

export async function exportAnimated(cap, { autoFit, hexify, onStatus, limit = STEAM_LIMIT, mb = 5, tol = 0, moveMin = 0, stop = 0 }) {
  let keep = cap.delays.length;
  let out;
  for (let attempt = 0; attempt < 6; attempt++) {
    onStatus(attempt === 0 ? t('st.encode', { n: cap.panels.length, f: keep }) : t('st.reencode', { f: keep, mb }));
    out = await encodeGifs(cap, keep, tol, moveMin, stop);
    const max = Math.max(...out.sizes);
    if (!autoFit || max <= limit || keep <= 2) break;
    keep = Math.max(2, Math.floor(keep * (limit / max) * 0.92));
  }
  const size = Math.max(...out.sizes);
  if (stop && size > stop) return { size };
  const files = out.files.map((b) => (hexify ? hexifyGif(b) : b));
  return { files, size, ext: 'gif', mime: 'image/gif', frameCount: out.frameCount, originalFrames: cap.delays.length };
}

export async function exportStatic(source, { crop, geo, bg, hexify }) {
  const c = document.createElement('canvas');
  c.width = geo.stripW;
  c.height = geo.stripH;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(await source.renderAt(0), crop.x, crop.y, crop.w, crop.h, 0, 0, c.width, c.height);
  const files = [];
  for (const p of geo.panels) {
    const pc = document.createElement('canvas');
    pc.width = p.w;
    pc.height = geo.stripH;
    pc.getContext('2d').drawImage(c, p.x, 0, p.w, geo.stripH, 0, 0, p.w, geo.stripH);
    const blob = await new Promise((r) => pc.toBlob(r, 'image/png'));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    files.push(hexify ? hexifyPng(bytes) : bytes);
  }
  return { files, ext: 'png', mime: 'image/png', frameCount: 1, originalFrames: 1 };
}

const EST_SPOTS = 8;
const EST_RUN = 8;
const EST_WARM = 3;

const EST_FRAMES = EST_SPOTS * EST_RUN;
const BAND = 16;
const RAW_BUDGET = 700 * 1024 * 1024;
const STRIP_BUDGET = 160 * 1024 * 1024;

function pickBands(w, h, frames) {
  const all = Math.max(1, Math.floor(h / BAND));
  const room = Math.floor(STRIP_BUDGET / (w * BAND * 4 * frames));
  const n = Math.max(1, Math.min(all, Math.max(8, Math.ceil(all / 4)), room));
  return Array.from({ length: n }, (_, i) => Math.floor(((i + 0.5) * all) / n) * BAND);
}

function cutBands(px, w, bands) {
  const size = w * BAND * 4;
  const out = new Uint8ClampedArray(size * bands.length);
  bands.forEach((y, i) => out.set(px.subarray(y * w * 4, y * w * 4 + size), i * size));
  return out;
}

export async function grabClip(source, { crop, geo, start, end, fps, bg, maxFrames, onProgress, isCancelled }) {
  const w = geo.stripW;
  const h = geo.stripH;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  const draw = defaultPaint(crop, bg);
  const expected = Math.min(maxFrames, estimateFrames(source, start, end, fps));
  const bands = pickBands(w, h, expected);
  const packed = canPack && w * h * 4 * expected > RAW_BUDGET;
  const jobs = [];
  const delays = [];
  const live = new Set();
  const pool = new IndexPool(POOL);
  let rested = performance.now();
  let done = 0;
  try {
    for await (const { drawable, delay } of source.iterate(start, end, fps)) {
      if (isCancelled()) throw new Error(t('st.cancelled'));
      if (typeof VideoFrame !== 'undefined' && drawable instanceof VideoFrame && typeof OffscreenCanvas !== 'undefined') {
        const frame = drawable.clone();
        const job = pool.run({ type: 'grab', frame, crop, w, h, bg, bands, band: BAND, packed }, [frame]).then((r) => {
          onProgress(++done, expected);
          return r;
        });
        live.add(job);
        job.then(() => live.delete(job), () => live.delete(job));
        jobs.push(job);
        while (live.size >= POOL + 2) await Promise.race(live);
      } else {
        draw(ctx, w, h, drawable);
        const px = ctx.getImageData(0, 0, w, h).data;
        jobs.push({ data: packed ? await pack(px) : px.buffer, strip: cutBands(px, w, bands) });
        onProgress(++done, expected);
        if (performance.now() - rested > 30) {
          await new Promise((r) => setTimeout(r));
          rested = performance.now();
        }
      }
      delays.push(delay);
      if (jobs.length >= maxFrames) break;
    }
    const got = await Promise.all(jobs);
    if (isCancelled()) throw new Error(t('st.cancelled'));
    return thinClip({ frames: got.map((g) => g.data), strips: got.map((g) => g.strip), delays, w, h, bands, packed }, 1);
  } finally {
    pool.close();
  }
}

export function thinClip({ frames, strips, delays, w, h, bands, packed }, every) {
  if (every > 1) {
    const sums = [];
    delays.forEach((d, i) => (i % every ? (sums[sums.length - 1] += d) : sums.push(d)));
    delays = sums;
    frames = frames.filter((_, i) => i % every === 0);
    strips = strips.filter((_, i) => i % every === 0);
  }
  const read = async (i) => new ImageData(packed ? await unpack(frames[i]) : new Uint8ClampedArray(frames[i]), w, h);
  return { frames, strips, delays, w, h, bands, packed, read };
}

export function indexClip(clip, opts) {
  const { frames, delays, read } = clip;
  const n = frames.length;
  async function* list() {
    let next = read(0);
    for (let i = 0; i < n; i++) {
      const drawable = await next;
      if (i + 1 < n) next = read(i + 1);
      yield { drawable, delay: delays[i] };
    }
  }
  const source = { animated: true, renderAt: (k) => read(Math.min(n - 1, Math.floor(k * n))) };
  return captureFrames(source, { ...opts, start: 0, end: 1, frames: list(), expected: n, maxFrames: n, globalPalette: true });
}

export function sampleClip({ strips, delays, w, h, bands }) {
  const total = strips.length;
  const height = bands.length * BAND;
  const frames = strips.map((px) => new ImageData(px, w, height));
  return { frames, spots: 1, run: total, total, scale: h / height, delay: delays.reduce((x, y) => x + y, 0) / total };
}

export async function sampleSource(source, { crop, geo, start, end, total, bg, isCancelled }) {
  const src = await source.fork();
  const len = end - start;
  const whole = total <= EST_FRAMES;
  const spots = whole ? 1 : EST_SPOTS;
  const run = whole ? total : EST_RUN;
  const step = len / total;
  const canvas = document.createElement('canvas');
  canvas.width = geo.stripW;
  canvas.height = geo.stripH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  const draw = defaultPaint(crop, bg);
  const frames = [];
  for (let s = 0; s < spots; s++) {
    const at = whole ? start : start + ((s + 0.5) / spots) * len - (run / 2) * step;
    for (let i = 0; i < run; i++) {
      if (isCancelled && isCancelled()) throw new Error(t('st.cancelled'));
      const time = at + i * step;
      draw(ctx, canvas.width, canvas.height, await src.renderAt(src.frameTime ? src.frameTime(time) : time + step / 2));
      frames.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    }
  }
  return { frames, spots, run, total, delay: step * 1000 };
}

export async function measureClip(sample, { geo, colors, dither, still, tol, moveMin, isCancelled }) {
  const { frames, spots, run, total, delay, scale = 1 } = sample;
  const warm = Math.max(1, Math.min(EST_WARM, run - 1));
  geo = { ...geo, stripH: frames[0].height };
  const cap = await indexClip({ frames, delays: frames.map(() => delay), read: async (i) => frames[i] }, { geo, colors, dither, still, isCancelled });
  const trace = (panel, from) =>
    runOnce({
      type: 'encode',
      frames: cap.panels[panel].slice(from, from + run),
      palettes: cap.palettes.slice(from, from + run),
      delays: cap.delays.slice(from, from + run),
      width: cap.widths[panel],
      height: cap.height,
      alpha: false,
      shared: true,
      tol,
      moveMin,
      trace: true,
    }).then((r) => r.trace);
  let worst = 0;
  for (let p = 0; p < cap.panels.length; p++) {
    if (isCancelled && isCancelled()) throw new Error(t('st.cancelled'));
    const traces = await Promise.all(Array.from({ length: spots }, (_, s) => trace(p, s * run)));
    let first = 0;
    let rest = 0;
    for (const sizes of traces) {
      first += sizes[0] / spots;
      if (run > 1) rest += (sizes[run - 1] - sizes[warm - 1]) / Math.max(1, run - warm) / spots;
    }
    worst = Math.max(worst, spots === 1 ? traces[0][run - 1] : first + rest * (total - 1));
  }
  return worst * scale;
}

export async function estimateFrameBytes(drawable, { crop, geo, bg, colors, paint, alpha = false, angles = [0], shared = false, dither = false }) {
  const w = geo.stripW;
  const h = geo.stripH;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  const step = Math.max(1, Math.round(Math.sqrt((w * h) / SAMPLE_PIXELS)));
  let worst = 0;
  for (const angle of angles) {
    ctx.clearRect(0, 0, w, h);
    (paint || defaultPaint(crop, bg))(ctx, w, h, drawable, { angle });
    const rgba = ctx.getImageData(0, 0, w, h).data.buffer;
    const { sizes } = await runOnce(
      { type: 'estimate', rgba, w, h, step, colors, alpha, shared, dither, panels: geo.panels.map((p) => ({ x: p.x, w: p.w })) },
      [rgba]
    );
    worst = Math.max(worst, ...sizes);
  }
  return worst;
}
