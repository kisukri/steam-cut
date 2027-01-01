import { refresh, stopPlay } from './preview.js';
import { sizeStage } from './stage.js';
import { $, state } from './state.js';
import { syncCodeTab } from './upload-panel.js';
export function setMode(mode) {
  const base = mode === 'base';
  if (base === !$('stepBase').hidden) return;
  $('stepBase').hidden = !base;
  $('drop').hidden = $('make').hidden = base;
  $('modes').querySelectorAll('button').forEach((b) => {
    const on = b.dataset.mode === mode;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  syncCodeTab();
  if (base) stopPlay();
  else if (state.source) {
    sizeStage();
    refresh();
  }
  window.scrollTo(0, 0);
}

export function bindModes() {
  $('modes').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  document.querySelectorAll('a[href="#top"]').forEach((a) => a.addEventListener('click', () => setMode('make')));
}
