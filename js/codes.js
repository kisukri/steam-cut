import { t } from './i18n.js';

export const UPLOAD_URL = 'https://steamcommunity.com/sharedfiles/edititem/767/3/';
export const GUIDE_URL = 'https://steamcommunity.com/sharedfiles/editguide/?appid=760';
export const GUIDE_URL_STEAM = 'https://steamcommunity.com/sharedfiles/editguide/?appid=753';

export const CHAT_URL = 'https://steamcommunity.com/chat/';
export const SCRIPT_URL = new URL('../workshop-upload.user.js', import.meta.url).href;
export const MANAGER_URL = 'https://www.tampermonkey.net/';

const BASE = {
  artwork: `$J('#image_width').val(1000),$J('#image_height').val(1)`,
  screenshot: `$J('#image_width').val(1000),$J('#image_height').val(1),$J('[name=file_type]').val(5)`,
  featured: `$J('#image_width').val(1000),$J('#image_height').val(1)`,
};

const CHECK = {
  artwork: `$J('#image_width').val()=='1000'&&$J('#image_height').val()=='1'`,
  screenshot: `$J('#image_width').val()=='1000'&&$J('#image_height').val()=='1'&&$J('[name=file_type]').val()=='5'`,
  featured: `$J('#image_width').val()=='1000'&&$J('#image_height').val()=='1'`,
};

const TITLE = `$J('[name=title]').val('\\u200E ')`;
const TITLE_CHECK = `$J('[name=title]').length`;

const REPEAT = { artwork: 'code.repeat.two', screenshot: 'code.repeat.two', featured: 'code.repeat.one', guide: 'code.repeat.one' };

export const LAYOUT_TARGETS = {
  workshop: ['workshop'],
  artwork: ['artwork', 'screenshot'],
  featured: ['featured'],
  guide: ['guide'],
};

const q = (s) => JSON.stringify(s);

export function mainCode(key) {
  return `${BASE[key]};console.log(${CHECK[key]}?${q(t('con.ok'))}:${q(t('con.fail'))});`;
}

export function blankCode() {
  return `${TITLE};console.log(${TITLE_CHECK}?${q(t('con.blankOk'))}:${q(t('con.blankFail'))});`;
}

export function mergedCode(key) {
  return `${BASE[key]},${TITLE};console.log(!(${CHECK[key]})?${q(t('con.fail'))}:${TITLE_CHECK}?${q(t('con.ok'))}:${q(t('con.blankFail'))});`;
}

export function showcaseInfo(key) {
  return {
    name: t('show.' + key),
    what: t('code.what.' + key),
    repeat: REPEAT[key] ? t(REPEAT[key]) : '',
    place: t('code.place.' + key),
  };
}
export function baseCode() {
  return `(()=>{const q=s=>[...document.querySelectorAll(s)],r=e=>e.getBoundingClientRect(),p=q('div.profile_page')[0],i=q('.profile_customization img,.profile_customization video').find(e=>r(e).width>600),f=q('.profile_customization')[0];if(!p||!(i||f))return ${JSON.stringify(t('b.conFail'))};return 'Y = '+Math.round(r(i||f).top-r(p).top+(i?0:16))})()`;
}
