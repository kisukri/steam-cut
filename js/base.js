import { baseCode } from './codes.js';
import { t } from './i18n.js';
import { setMode } from './mode.js';
import { readPrefs, savePrefs } from './prefs.js';
import { openFile } from './source.js';
import { selectLayout } from './stage.js';
import { $, state } from './state.js';
import { ask, copyText, toast } from './ui.js';
const COLUMN = 976;
const FRAME_W = 652;
const PAD_X = 11;
const PAD_TOP = 16;
const PAD_BOTTOM = 16;
const IMG_W = 630;
const HEADER_H = 240;
const DEFAULT_Y = HEADER_H + PAD_TOP;
const MIN_H = 50;
const MAX_H = 6000;

const base = { bg: null, name: '', url: '', w: 0, h: 0, y: DEFAULT_Y, height: 0, design: null };

const frameX = () => Math.round((base.w - COLUMN) / 2) + 12;
const imageX = () => frameX() + PAD_X;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const setPct = (el, x, y, w, h, H) => {
  el.style.left = (x / base.w) * 100 + '%';
  el.style.width = (w / base.w) * 100 + '%';
  el.style.top = (y / H) * 100 + '%';
  el.style.height = (h / H) * 100 + '%';
};

function setRect(y, height) {
  base.y = clamp(Number.isFinite(y) ? y : base.y, 0, MAX_H);
  base.height = clamp(Number.isFinite(height) ? height : base.height, MIN_H, MAX_H);
  draw();
}

const toBottom = () => setRect(base.y, base.h - base.y);

function draw() {
  if (!base.bg) return;
  const H = Math.max(base.h, base.y + base.height + PAD_BOTTOM + 24);
  const stage = $('baseStage');
  stage.style.aspectRatio = `${base.w} / ${H}`;
  const fx = frameX();
  setPct($('baseBg'), 0, 0, base.w, base.h, H);
  setPct($('baseAvatar'), fx + 12, 34, 166, 166, H);
  setPct($('baseSide'), fx + FRAME_W + 12, HEADER_H, 288, 420, H);
  setPct($('baseFrame'), fx, base.y - PAD_TOP, FRAME_W, base.height + PAD_TOP + PAD_BOTTOM, H);
  setPct($('baseCrop'), imageX(), base.y, IMG_W, base.height, H);
  $('baseFrame').style.backdropFilter = `blur(${(20 * stage.clientWidth) / base.w}px)`;

  const cut = $('baseCut');
  cut.hidden = !!base.design;
  if (!base.design) {
    cut.width = IMG_W;
    cut.height = base.height;
    paint(cut.getContext('2d'));
  }
  for (const [id, v] of [['baseY', base.y], ['baseH', base.height]]) if (document.activeElement !== $(id)) $(id).value = v;
  $('baseInfo').textContent = t('b.info', { w: IMG_W, h: base.height, x: imageX(), y: base.y });
  const over = base.y + base.height - base.h;
  $('baseWarn').hidden = over <= 0;
  $('baseWarn').textContent = over > 0 ? t('b.over', { n: over, h: base.h }) : '';
}

function paint(ctx) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, IMG_W, base.height);
  ctx.drawImage(base.bg, -imageX(), -base.y);
}

async function loadImage(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

async function openBg(file) {
  const url = URL.createObjectURL(file);
  let img;
  try {
    if (/^video\//.test(file.type)) throw new Error(t('b.errVideo'));
    img = await loadImage(url).catch(() => {
      throw new Error(t('err.image'));
    });
    if (img.naturalWidth < COLUMN) throw new Error(t('b.errSmall', { w: img.naturalWidth }));
  } catch (err) {
    URL.revokeObjectURL(url);
    toast('❌ ' + err.message, 5000);
    return;
  }
  if (base.url) URL.revokeObjectURL(base.url);
  clearDesign();
  Object.assign(base, { bg: img, url, name: file.name, w: img.naturalWidth, h: img.naturalHeight });
  $('baseBg').src = url;
  $('baseWork').hidden = false;
  $('baseDrop').hidden = true;
  if (base.y > base.h - MIN_H) base.y = Math.min(DEFAULT_Y, base.h - MIN_H);
  toBottom();
  labels();
}

function clearDesign() {
  if (base.design) URL.revokeObjectURL(base.design.url);
  base.design = null;
  $('baseDesign').innerHTML = '';
  $('baseDesignFile').value = '';
  $('baseUse').hidden = $('baseUndesign').hidden = true;
}

async function openDesign(file) {
  const url = URL.createObjectURL(file);
  const video = /^video\//.test(file.type);
  let el;
  let w;
  let h;
  try {
    if (video) {
      el = document.createElement('video');
      Object.assign(el, { muted: true, loop: true, autoplay: true, playsInline: true });
      await new Promise((ok, fail) => {
        el.onloadedmetadata = ok;
        el.onerror = fail;
        el.src = url;
      });
      [w, h] = [el.videoWidth, el.videoHeight];
    } else {
      el = await loadImage(url);
      [w, h] = [el.naturalWidth, el.naturalHeight];
    }
    if (!w || !h) throw new Error('size');
  } catch (err) {
    URL.revokeObjectURL(url);
    toast('❌ ' + t(video ? 'err.video' : 'err.image'), 5000);
    return;
  }
  clearDesign();
  base.design = { file, url };
  $('baseDesign').appendChild(el);
  $('baseUse').hidden = $('baseUndesign').hidden = false;
  const want = (IMG_W * h) / w;
  if (Math.abs(want - base.height) > 1) toast(t('b.resized', { w, h }), 4500);
  setRect(base.y, want);
}

async function useDesign() {
  if (!base.design) return;
  if (state.busy) return toast(t('b.busy'));
  if (state.result && !state.downloaded && !(await ask('dlg.unsaved.title', 'b.unsaved', 'b.use'))) return;
  const { file } = base.design;
  await openFile(file);
  if (state.file !== file) return;
  setMode('make');
  selectLayout('featured');
  $('scale').value = '1';
  $('scale').dispatchEvent(new Event('change', { bubbles: true }));
  $('stepLayout').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function download() {
  const c = document.createElement('canvas');
  c.width = IMG_W;
  c.height = base.height;
  paint(c.getContext('2d'));
  c.toBlob((blob) => {
    if (!blob) return toast('❌ ' + t('b.errSave'), 5000);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `steam-bg-${IMG_W}x${base.height}-y${base.y}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }, 'image/png');
}

function bindDrag() {
  const crop = $('baseCrop');
  let drag = null;
  crop.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    crop.focus({ preventScroll: true });
    crop.setPointerCapture(e.pointerId);
    drag = { size: !!e.target.dataset.size, y0: e.clientY, y: base.y, h: base.height, k: base.w / $('baseStage').clientWidth };
  });
  crop.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const d = (e.clientY - drag.y0) * drag.k;
    if (drag.size) setRect(base.y, drag.h + d);
    else setRect(drag.y + d, base.height);
  });
  const end = () => {
    if (drag) savePrefs();
    drag = null;
  };
  crop.addEventListener('pointerup', end);
  crop.addEventListener('pointercancel', end);
  crop.addEventListener('keydown', (e) => {
    const d = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!d) return;
    e.preventDefault();
    setRect(base.y + d * (e.shiftKey ? 10 : 1), base.height);
    savePrefs();
  });
}

export const baseY = () => base.y;

export function labels() {
  $('baseCode').textContent = baseCode();
  if (base.bg) $('baseName').textContent = `${base.name}\u2003${base.w}×${base.h}`;
  draw();
}

export function bindBase() {
  const saved = readPrefs().baseY;
  if (Number.isFinite(saved)) base.y = clamp(saved, 0, MAX_H);

  const pick = (id, fn) =>
    $(id).addEventListener('change', (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (f) fn(f);
    });
  pick('baseFile', openBg);
  pick('baseDesignFile', openDesign);

  const box = $('stepBase');
  box.addEventListener('dragover', (e) => {
    e.preventDefault();
    box.classList.add('over');
  });
  box.addEventListener('dragleave', (e) => !box.contains(e.relatedTarget) && box.classList.remove('over'));
  box.addEventListener('drop', (e) => {
    e.preventDefault();
    box.classList.remove('over');
    const f = e.dataTransfer.files[0];
    if (f) (base.bg && e.target.closest('#baseStage') ? openDesign : openBg)(f);
  });

  const typed = (id, apply) => {
    $(id).addEventListener('input', () => $(id).value !== '' && apply(Number($(id).value)));
    $(id).addEventListener('change', draw);
    $(id).addEventListener('blur', draw);
  };
  typed('baseY', (v) => setRect(v, base.height));
  typed('baseH', (v) => setRect(base.y, v));
  $('baseReset').addEventListener('click', () => setRect(DEFAULT_Y, base.height));
  $('baseBottom').addEventListener('click', toBottom);
  $('baseSave').addEventListener('click', download);
  $('baseUse').addEventListener('click', useDesign);
  $('baseUndesign').addEventListener('click', () => {
    clearDesign();
    draw();
  });
  $('baseCopy').addEventListener('click', () => copyText(baseCode()));
  bindDrag();
  new ResizeObserver(draw).observe($('baseStage'));
}
