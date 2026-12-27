import { drawDemo, DemoSource } from './demo-src.js';
import { t } from './i18n.js';
import { stopPlay } from './preview.js';
import { openSource } from './source.js';
import { $, state } from './state.js';

const N = 5;
const SLANT = Math.tan((6 * Math.PI) / 180);

export function bindDemo() {
  $('tryDemo').addEventListener('click', async () => {
    stopPlay();
    await openSource(new DemoSource(), { name: 'sample', size: 0, lastModified: 0 });
    $('stepLayout').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const screen = $('screen');
  const strips = Array.from({ length: N }, (_, i) => {
    const el = document.createElement('span');
    el.className = 'strip';
    el.style.setProperty('--i', i);
    el.style.setProperty('--s', i % 2 ? 1 : -1);
    const c = document.createElement('canvas');
    el.appendChild(c);
    screen.appendChild(el);
    return c;
  });
  const src = document.createElement('canvas');
  const sctx = src.getContext('2d');
  let blade = calm ? 1 : 0;
  let time = 0;
  let lean = 0;
  let playing = false;

  const draw = () => {
    const box = strips[0].parentElement.clientWidth * N;
    if (!box) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const h = Math.round(box < 640 ? box * 0.86 : box * 0.4);
    const m = Math.ceil((h * SLANT) / 2) + 1;
    const slot = box / N;
    const W = Math.round((box + m * 2) * dpr);
    const H = Math.round(h * dpr);
    const cw = Math.round((slot + m * 2) * dpr);
    if (src.width !== W || src.height !== H) {
      src.width = W;
      src.height = H;
      strips.forEach((c) => {
        c.width = cw;
        c.height = H;
        c.style.width = slot + m * 2 + 'px';
        c.style.height = h + 'px';
        c.parentElement.style.setProperty('--m', m);
      });
    }
    drawDemo(sctx, W, H, time, lean);
    strips.forEach((c, i) => {
      const ctx = c.getContext('2d');
      ctx.drawImage(src, -Math.round(i * slot * dpr), 0);
      if (blade >= 1 || !i) return;
      const k = Math.min(1, Math.max(0, blade * 2 - (i - 1) / 3));
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 8 * dpr;
      ctx.beginPath();
      ctx.moveTo((m + (h * SLANT) / 2) * dpr, 0);
      ctx.lineTo((m + (h * SLANT) / 2 - h * SLANT * k) * dpr, H * k);
      ctx.stroke();
    });
  };

  if (calm) screen.classList.add('cut');
  else {
    const t0 = performance.now() + 350;
    const step = (now) => {
      blade = Math.min(1, Math.max(0, (now - t0) / 650));
      draw();
      if (blade < 1) return requestAnimationFrame(step);
      screen.classList.add('cut');
    };
    requestAnimationFrame(step);
    let queued = false;
    $('drop').addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || blade < 1 || document.body.classList.contains('loaded')) return;
      lean = 1 - (e.clientX / innerWidth) * 2;
      if (queued || playing) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        draw();
      });
    });
  }

  const setPlaying = (on) => {
    playing = on;
    $('demoPlay').textContent = t(on ? 's2.pause' : 's2.play');
    if (!on) return;
    let last = performance.now();
    const loop = (now) => {
      if (!playing) return;
      time += Math.max(0, now - last) / 1000;
      last = now;
      draw();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  };
  state.updateDemoLabel = () => ($('demoPlay').textContent = t(playing ? 's2.pause' : 's2.play'));
  $('demoPlay').addEventListener('click', () => setPlaying(!playing));
  new IntersectionObserver((es) => !es[0].isIntersecting && playing && setPlaying(false)).observe(screen);
  new ResizeObserver(() => !playing && draw()).observe(screen);
  setPlaying(false);
}
