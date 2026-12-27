import { captureFrames, estimateFrameBytes, exportAnimated, exportStatic, frameCap, grabClip, indexClip, limitMB, measureClip, sampleClip, sampleSource, sizeLimit, STEADY, thinClip } from './export.js';
import { guideFrameOpts, guideOpts, guidePaint, guidePlan, outSeconds, spinOn, stopSpin } from './guide-ui.js';
import { discFrames, evenFrameCounts } from './guide.js';
import { t } from './i18n.js';
import { LAYOUTS, outputGeometry } from './layout.js';
import { refresh, showAt, stopPlay } from './preview.js';
import { downloadZip, showResult } from './results.js';
import { $, isGuide, layout, options, state } from './state.js';
import { ask, formatSize, setProgress, setStatus, updateFab } from './ui.js';

export function bindOutput() {
  ['scale', 'fps', 'colors', 'removeGaps', 'bg', 'dither'].forEach((id) => $(id).addEventListener('change', refresh));
  $('gap').addEventListener('change', () => {
    const v = Number($('gap').value);
    state.gaps[state.layoutKey] = Number.isFinite(v) && v >= 0 ? v : LAYOUTS[state.layoutKey].gap;
    refresh();
  });
  $('go').addEventListener('click', generate);
  $('cancel').addEventListener('click', () => (state.cancelled = true));
  $('zip').addEventListener('click', downloadZip);
}

export function evenFpsList(srcFps) {
  const out = [];
  for (let k = 1; srcFps / k >= 5; k++) if (srcFps / k <= 50.5) out.push(srcFps / k);
  return out;
}
const isEvenFps = (fps, srcFps) => evenFpsList(srcFps).some((f) => Math.abs(f - fps) < 0.26);

export function currentFps() {
  const fps = Number($('fps').value);
  if (state.source.kind === 'gif') return fps;
  return fps || 15;
}

function roomyFps(fps, max) {
  const dur = state.end - state.start;
  if (!fps || Math.round(dur * fps) <= max) return fps;
  const sf = state.source.fps;
  return sf ? sf / Math.ceil((dur * sf) / max) : max / dur;
}

let grab = null;

function grabKey() {
  const c = state.crop;
  return JSON.stringify([state.layoutKey, state.gaps[state.layoutKey], c.x, c.y, c.w, c.h, state.start, state.end, ...['fps', 'scale', 'bg'].map((id) => $(id).value), $('removeGaps').checked]);
}

function dropGrab() {
  if (grab) grab.dropped = true;
  grab = null;
}

function startGrab(geo) {
  const key = grabKey();
  if (grab && grab.src === state.source && grab.key === key) return grab;
  dropGrab();
  const job = { src: state.source, key, dropped: false, at: [0, 0], watch: null };
  job.clip = grabClip(state.source, {
    crop: { ...state.crop },
    geo,
    start: state.start,
    end: state.end,
    fps: roomyFps(currentFps(), frameCap(geo)),
    bg: $('bg').value,
    maxFrames: frameCap(geo),
    isCancelled: () => job.dropped,
    onProgress: (i, n) => {
      job.at = [i, n];
      if (job.watch) job.watch(i, n);
    },
  });
  job.sample = job.clip.then(sampleClip);
  job.sample.catch(() => {
    if (grab === job) grab = null;
  });
  return (grab = job);
}

export function frameEstimate() {
  const src = state.source;
  if (isGuide()) return guidePlan().n;
  if (!src.animated) return 1;
  const fps = currentFps();
  if (fps) return Math.max(1, Math.round((state.end - state.start) * fps));
  let n = 0;
  for (let i = 0; i < src.starts.length; i++) {
    const s = src.starts[i];
    if (s + src.delays[i] > state.start * 1000 && s < state.end * 1000) n++;
  }
  return Math.max(1, n);
}

export function updateOutInfo() {
  if (!state.source) return;
  const geo = outputGeometry(layout(), options(), state.crop);
  const sizes = [...new Set(geo.panels.map((p) => `${p.w}×${geo.stripH}`))].join(' / ');
  const parts = [t('out.files', { n: geo.panels.length, size: sizes })];
  if (state.source.animated || (isGuide() && guidePlan().n > 1)) {
    const n = frameEstimate();
    const max = frameCap(geo);
    parts.push(t('out.frames', { n, s: outSeconds().toFixed(2) }));
    if (n > max && !isGuide() && currentFps()) parts.push('⚠️ ' + t('out.capFps', { max, fps: +roomyFps(currentFps(), max).toFixed(1) }));
    else if (n > max) parts.push('⚠️ ' + t('out.cap', { max }));
    else if (outSeconds() > 15) parts.push('⚠️ ' + t('out.long', { mb: limitMB(state.layoutKey) }));
    const sf = state.source.fps;
    if (sf && !isGuide() && !isEvenFps(currentFps(), sf)) {
      const have = [...$('fps').options].map((o) => Number(o.value));
      const good = evenFpsList(sf)
        .filter((f) => have.some((v) => Math.abs(v - f) < 0.26))
        .map((f) => Math.round(f))
        .join(' / ');
      parts.push('⚠️ ' + t('out.uneven', { src: +sf.toFixed(2), fps: currentFps(), good }));
    }
  }
  if (geo.stripH > 2000) parts.push('⚠️ ' + t('out.tall'));
  $('outInfo').textContent = parts.join(' · ');
}

export function settingsSignature() {
  const c = state.crop;
  return JSON.stringify({
    f: [state.file.name, state.file.size, state.file.lastModified],
    l: state.layoutKey,
    c: [c.x, c.y, c.w, c.h].map((v) => Math.round(v)),
    t: [state.start, state.end],
    fps: $('fps').value,
    scale: $('scale').value,
    colors: $('colors').value,
    bg: $('bg').value,
    sw: [$('removeGaps').checked, $('autoFit').checked, $('hexify').checked, $('dither').checked],
    fit: $('fitMode').value,
    gap: state.gaps[state.layoutKey],
    g: isGuide() ? state.guide : null,
  });
}

export async function generate() {
  if (state.busy || !state.source) return;
  const sig = settingsSignature();
  if (state.result) {
    if (sig === state.result.sig) {
      const ok = await ask('dlg.same.title', 'dlg.same.body', 'dlg.same.ok');
      if (!ok) {
        $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    } else if (!state.downloaded) {
      const ok = await ask('dlg.unsaved.title', 'dlg.unsaved.body', 'dlg.unsaved.ok');
      if (!ok) {
        $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    }
  }

  stopPlay();
  stopSpin();
  state.busy = true;
  state.cancelled = false;
  $('clearBtn').disabled = true;
  updateFab();
  $('go').disabled = true;
  $('cancel').hidden = false;
  setProgress(0);
  try {
    const src = state.source;
    const geo = outputGeometry(layout(), options(), state.crop);
    const hexify = $('hexify').checked;
    let out;
    if (isGuide()) {
      const plan = guidePlan();
      const limit = sizeLimit(state.layoutKey);
      const mb = limitMB(state.layoutKey);
      const autoFit = $('autoFit').checked;
      const still = !src.animated && spinOn();
      const period = state.guide.period;
      let n = plan.n;
      for (let tries = 0; ; tries++) {
        const cap = await captureFrames(src, {
          crop: state.crop,
          geo,
          start: state.start,
          end: state.end,
          colors: Number($('colors').value),
          maxFrames: frameCap(geo),
          frames: discFrames(src, { ...guideFrameOpts(), n }),
          expected: n,
          paint: guidePaint(),
          alpha: guideOpts().transparent,
          fixedPalette: !src.animated,
          globalPalette: src.animated,
          dither: src.animated && $('dither').checked,
          isCancelled: () => state.cancelled,
          onProgress: (i, total) => {
            setProgress(Math.min(0.7, (i / total) * 0.7));
            setStatus(t('st.capture', { i, n: total }));
          },
        });
        setProgress(0.75);
        out = await exportAnimated(cap, { autoFit: autoFit && !still, hexify, onStatus: setStatus, limit, mb });
        if (!still || !autoFit || tries >= 4) break;
        const max = Math.max(...out.files.map((f) => f.length));
        if (max <= limit) break;
        const target = Math.floor(n * (limit / max) * 0.95);
        const even = evenFrameCounts(period, target)[0];
        const next = even && even >= target * 0.85 ? even : target;
        if (next < 8 || next >= n) break;
        setStatus(t('st.reencode', { f: next, mb }));
        n = next;
      }
      out.originalFrames = plan.n;
    } else if (src.animated) {
      const limit = sizeLimit(state.layoutKey);
      const mb = limitMB(state.layoutKey);
      const autoFit = $('autoFit').checked;
      const wantFps = currentFps();
      const maxColors = Number($('colors').value);
      const wantDither = $('dither').checked;
      const looks = [{ colors: maxColors, dither: wantDither, still: STEADY, steps: [[1, 6], [2, 16], [2, 40]] }];
      const lean = $('fitMode').value === 'smooth' ? LEAN_LOOKS : LEAN_LOOKS.slice(0, 2);
      for (const l of lean) looks.push({ ...l, colors: Math.min(maxColors, l.colors), dither: wantDither && l.dither });
      const lowest = looks.length - 1;
      const isCancelled = () => state.cancelled;

      const job = startGrab(geo);
      job.watch = (i, n) => {
        if (state.cancelled) return dropGrab();
        setProgress((i / n) * 0.5);
        setStatus(t('st.capture', { i, n }));
      };
      if (job.at[1]) job.watch(...job.at);
      const clip = await job.clip;
      job.watch = null;
      const n = clip.frames.length;

      let done = 0.5;
      const advance = (to) => setProgress((done = Math.max(done, to)));
      let every = 1;
      let look = 0;
      let bias = 1;
      let thin = clip;
      let sample = await job.sample;
      let guess = [];
      if (lastGuess && lastGuess.sig === sig) guess[0] = lastGuess.size;
      const measure = async (i) => {
        if (guess[i]) return guess[i];
        const [tol, moveMin] = looks[i].steps[0];
        return (guess[i] = await measureClip(sample, { ...looks[i], geo, tol, moveMin, isCancelled }));
      };
      const fitsAt = async (i) => (await measure(i)) * bias <= limit * (i && i < lowest ? 1.07 : 1.12);
      const plan = async (from) => {
        setStatus(t('st.fitting', { mb }));
        while (from > lowest || !(await fitsAt(lowest))) {
          if (Math.ceil(n / every) <= 2) return lowest;
          const over = ((await measure(lowest)) * bias) / (limit * 0.96);
          every = Math.max(every + 1, Math.round(every * over));
          thin = thinClip(clip, every);
          sample = await sampleClip(thin);
          guess = [];
          from = 0;
        }
        let hi = lowest;
        while (from < hi) {
          const mid = (from + hi) >> 1;
          if (await fitsAt(mid)) hi = mid;
          else from = mid + 1;
        }
        return hi;
      };
      if (autoFit && !(await fitsAt(0))) look = await plan(1);
      let spare = null;
      for (let tries = 0; ; tries++) {
        const { colors, dither, still, steps } = looks[look];
        const base = done;
        const cap = await indexClip(thin, {
          geo,
          colors,
          dither,
          still,
          isCancelled,
          onProgress: (i, total) => {
            advance(base + (i / total) * (0.95 - base) * 0.6);
            setStatus(t(tries || look || every > 1 ? 'st.fitting' : 'st.encode', { mb, f: total }));
          },
        });
        const last = tries >= 5;
        let step = 0;
        for (let i = 0; i < steps.length; i++) {
          step = i;
          const end = i === steps.length - 1;
          out = await exportAnimated(cap, { hexify, limit, mb, tol: steps[i][0], moveMin: steps[i][1], autoFit: autoFit && last && end, stop: autoFit && !(last && end) ? limit : 0, onStatus: () => {} });
          if (!autoFit || out.size <= limit || state.cancelled) break;
        }
        if (!autoFit || last || state.cancelled) break;
        if (spare && out.size > limit) ({ out, look } = spare);
        if (spare) break;
        if (out.size <= limit) {
          if (!look || step) break;
          const real = out.size / (await measure(look));
          let better = look;
          while (better > 0 && (await measure(better - 1)) * real <= limit * 0.98) better--;
          if (better === look) break;
          spare = { out, look };
          look = better;
          continue;
        }
        bias = Math.max(bias, out.size / (await measure(look)));
        look = await plan(look + 1);
      }
      if (state.cancelled) throw new Error(t('st.cancelled'));
      const dur = clip.delays.reduce((a, b) => a + b, 0) / 1000;
      const wanted = Math.max(n, wantFps ? Math.round(dur * wantFps) : 0);
      out.softened = look > 0;
      if (looks[look].colors < maxColors) out.colors = looks[look].colors;
      if (wantFps && out.frameCount < wanted) out.trim = { fps: Math.round(wantFps), s: Math.max(1, Math.floor(out.frameCount / wantFps)) };
      out.originalFrames = wanted;
    } else {
      out = await exportStatic(src, { crop: state.crop, geo, bg: $('bg').value, hexify });
    }
    if (state.cancelled) throw new Error(t('st.cancelled'));
    setProgress(1);
    showResult(out, geo, sig);
    const mb = limitMB(state.layoutKey);
    const over = out.files.some((f) => f.length > sizeLimit(state.layoutKey));
    let msg = t('st.done');
    if (out.frameCount < out.originalFrames) msg += ' ' + t('st.reduced', { a: out.originalFrames, b: out.frameCount, mb });
    else if (out.softened && !out.colors) msg += ' ' + t('st.softened', { mb });
    if (out.colors) msg += (out.frameCount < out.originalFrames ? '，' : ' ') + t('st.colors', { c: out.colors });
    if (out.trim) msg += ' · ' + t('st.trim', out.trim);
    if (over) msg += ' ' + t('st.over', { mb });
    setStatus(msg, over ? 'err' : 'ok');
    if (src.animated) await showAt(state.start);
  } catch (err) {
    console.error(err);
    setStatus('❌ ' + (err.message || err), 'err');
  } finally {
    state.busy = false;
    $('clearBtn').disabled = false;
    updateFab();
    $('go').disabled = false;
    $('cancel').hidden = true;
    setTimeout(() => setProgress(null), 600);
  }
}

const LEAN_LOOKS = [
  { colors: 256, dither: true, still: { hold: 6, drift: 3, fresh: 2 }, steps: [[2, 16], [2, 40]] },
  { colors: 256, dither: true, still: { hold: 8, drift: 3, fresh: 3 }, steps: [[2, 40]] },
  { colors: 128, dither: true, still: { hold: 8, drift: 3, fresh: 3 }, steps: [[2, 40]] },
  { colors: 128, dither: true, still: { hold: 8, drift: 4, fresh: 3 }, steps: [[2, 40]] },
  { colors: 96, dither: true, still: { hold: 8, drift: 4, fresh: 3 }, steps: [[2, 40]] },
  { colors: 96, dither: true, still: { hold: 10, drift: 5, fresh: 3 }, steps: [[2, 40]] },
  { colors: 64, dither: true, still: { hold: 10, drift: 5, fresh: 3 }, steps: [[2, 40], [4, 40]] },
];

let lastGuess = null;

let estTimer;

let estToken = 0;

export function scheduleEstimate() {
  clearTimeout(estTimer);
  if (grab && !state.busy && (grab.src !== state.source || grab.key !== grabKey())) dropGrab();
  const el = $('estInfo');
  if (!state.source || (!state.source.animated && !isGuide())) {
    el.textContent = '';
    return;
  }
  estTimer = setTimeout(runEstimate, 500);
}

export async function runEstimate() {
  if (!state.source || state.busy || !state.lastDrawable) return;
  const token = ++estToken;
  const el = $('estInfo');
  el.className = 'meta est-info';
  el.textContent = t('est.calc');
  try {
    const geo = outputGeometry(layout(), options(), state.crop);
    if (!isGuide()) return await estimateShowcase(geo, token, el);
    const perFrame = await estimateFrameBytes(state.lastDrawable, {
      crop: state.crop,
      geo,
      bg: $('bg').value,
      colors: Number($('colors').value),
      paint: isGuide() ? guidePaint() : undefined,
      alpha: isGuide() && guideOpts().transparent,
      angles: isGuide() && guideOpts().spin ? [0.41, 1.13] : [0],
      shared: true,
      dither: state.source.animated && $('dither').checked,
    });
    if (token !== estToken) return;
    const frames = Math.min(frameEstimate(), frameCap(geo));
    const total = perFrame * frames + 1024;
    const limit = sizeLimit(state.layoutKey);
    const mb = limitMB(state.layoutKey);
    if (total <= limit) {
      el.textContent = t('est.size', { size: formatSize(total) });
    } else if ($('autoFit').checked) {
      let n = Math.max(2, Math.floor(frames * (limit / total) * 0.92));
      if (!state.source.animated && spinOn()) {
        const even = evenFrameCounts(state.guide.period, n)[0];
        if (even && even >= n * 0.85) n = even;
      }
      const dur = Math.max(0.05, outSeconds());
      el.textContent = t('est.over', { n, fps: Math.max(1, Math.round(n / dur)), mb });
      el.className = 'meta est-info warn';
    } else {
      el.textContent = t('est.overOff', { size: formatSize(total), mb });
      el.className = 'meta est-info bad';
    }
  } catch (e) {
    if (token === estToken) el.textContent = '';
  }
}

async function estimateShowcase(geo, token, el) {
  const max = frameCap(geo);
  const total = Math.min(frameEstimate(), max);
  const isCancelled = () => token !== estToken || state.busy;
  const sig = settingsSignature();
  const src = state.source;
  const quick = src.kind !== 'video' || src.track;
  const sample = quick ? await startGrab(geo).sample : await sampleSource(src, { crop: { ...state.crop }, geo, start: state.start, end: state.end, total, bg: $('bg').value, isCancelled });
  if (isCancelled()) return;
  const size = await measureClip(sample, { geo, colors: Number($('colors').value), dither: $('dither').checked, tol: 1, moveMin: 6, isCancelled });
  if (isCancelled()) return;
  lastGuess = { sig, size };
  const mb = limitMB(state.layoutKey);
  const over = size > sizeLimit(state.layoutKey);
  const key = !over ? 'est.about' : $('autoFit').checked ? 'est.fit' : 'est.overOff';
  el.textContent = t(key, { size: formatSize(size), mb });
  if (over) el.className = 'meta est-info ' + ($('autoFit').checked ? 'warn' : 'bad');
}

export function cancelEstimate() {
  estToken++;
  clearTimeout(estTimer);
  dropGrab();
}
