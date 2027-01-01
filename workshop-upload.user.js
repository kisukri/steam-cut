// ==UserScript==
// @name         Steam 创意工坊展柜上传
// @name:en      Steam Workshop showcase uploader
// @name:ja      Steam ワークショップ ショーケース アップローダー
// @namespace    steam-cut
// @version      1.3.2
// @license      MIT
// @homepageURL  https://github.com/kisukri/steam-cut
// @match        https://steamcommunity.com/chat*
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      storage.googleapis.com
// @connect      amazonaws.com
// @connect      blob.core.windows.net
// @noframes
// ==/UserScript==

// 协议与存储校验部分改自 https://github.com/ZZZ-Phaethon-666/steam-showcase-uploader
/*
MIT License

Copyright (c) 2026 ZZZ-Phaethon-666

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

(() => {
async function steamCall(op, args) {
  const PROTO_FLAG = 0x80000000;
  const EMSG_MULTI = 1;
  const EMSG_SERVICE_CALL = 151;
  const EMSG_UCM_PUBLISH = 7311;
  const EMSG_UCM_PUBLISH_REPLY = 7312;
  const CLOUD_APP = 767;
  const WORKSHOP_APP = 480;
  const WORKSHOP_FILE_TYPE = 0;
  const TIMEOUT_MS = 45000;

  const T = { U: 'u', I: 'i', B: 'b', S: 's', BYTES: 'y', F64: 'f' };
  const Header = { steamid: [1, T.F64], client_sessionid: [2, T.I], jobid_source: [10, T.F64], jobid_target: [11, T.F64], target_job_name: [12, T.S], eresult: [13, T.I] };
  const Multi = { size_unzipped: [1, T.U], message_body: [2, T.BYTES] };
  const BeginRequest = { appid: [1, T.U], file_size: [2, T.U], filename: [3, T.S], file_sha: [4, T.S], is_public: [5, T.B] };
  const HeaderPair = { name: [1, T.S], value: [2, T.S] };
  const BeginReply = { url_host: [3, T.S], url_path: [4, T.S], use_https: [5, T.B], request_headers: [6, HeaderPair, true] };
  const CommitRequest = { transfer_succeeded: [1, T.B], appid: [2, T.U], file_sha: [3, T.S], filename: [4, T.S] };
  const CommitReply = { file_committed: [1, T.B] };
  const PublishRequest = { app_id: [1, T.U], file_name: [2, T.S], preview_file_name: [3, T.S], consumer_app_id: [4, T.U], title: [5, T.S], description: [6, T.S], workshop_file: [9, T.B], visibility: [10, T.I], file_type: [11, T.U] };
  const PublishReply = { eresult: [1, T.I], published_file_id: [2, T.F64], needs_workshop_legal_agreement_acceptance: [3, T.B] };

  const utf8 = new TextEncoder();
  const utf8Strict = new TextDecoder('utf-8', { fatal: true });
  const wireOf = type => (type === T.F64 ? 1 : type === T.S || type === T.BYTES || typeof type === 'object' ? 2 : 0);
  const putVarint = (out, value) => {
    let n = BigInt.asUintN(64, BigInt(value));
    while (n > 127n) { out.push(Number(n & 127n) | 128); n >>= 7n; }
    out.push(Number(n));
  };
  const encode = (schema, message) => {
    const out = [];
    for (const [name, [number, type, repeated]] of Object.entries(schema)) {
      if (message[name] === undefined) continue;
      for (const value of repeated ? message[name] : [message[name]]) {
        const wire = wireOf(type);
        putVarint(out, number * 8 + wire);
        if (wire === 0) putVarint(out, type === T.B ? (value ? 1 : 0) : value);
        else if (wire === 1) { const n = BigInt.asUintN(64, BigInt(value)); for (let s = 0n; s < 64n; s += 8n) out.push(Number((n >> s) & 255n)); }
        else {
          const bytes = type === T.S ? utf8.encode(value) : type === T.BYTES ? value : encode(type, value);
          putVarint(out, bytes.length);
          for (const b of bytes) out.push(b);
        }
      }
    }
    return Uint8Array.from(out);
  };
  const decode = (schema, buf) => {
    const byNumber = new Map(Object.entries(schema).map(([name, [number, type, repeated]]) => [number, { name, type, repeated }]));
    const message = {};
    let pos = 0;
    const take = count => {
      if (count < 0 || count > buf.length - pos) throw new RangeError('message cut short');
      pos += count;
      return buf.subarray(pos - count, pos);
    };
    const varint = () => {
      let n = 0n;
      for (let shift = 0n; shift < 70n; shift += 7n) { const b = take(1)[0]; n |= BigInt(b & 127) << shift; if (b < 128) return n; }
      throw new RangeError('number too long');
    };
    const littleEndian = bytes => bytes.reduceRight((n, b) => (n << 8n) | BigInt(b), 0n);
    while (pos < buf.length) {
      const tag = varint();
      if (tag > 0xffffffffn || tag >> 3n === 0n) throw new RangeError('bad field number');
      const wire = Number(tag & 7n), field = byNumber.get(Number(tag >> 3n));
      let raw;
      if (wire === 0) raw = varint();
      else if (wire === 1) raw = littleEndian(take(8));
      else if (wire === 5) raw = littleEndian(take(4));
      else if (wire === 2) raw = take(Number(varint()));
      else throw new RangeError('unsupported wire type ' + wire);
      if (!field) continue;
      let value;
      if (wire === 2) {
        if (field.type === T.S) value = utf8Strict.decode(raw);
        else if (field.type === T.BYTES) value = raw;
        else if (typeof field.type === 'object') value = decode(field.type, raw);
        else continue;
      } else if (field.type === T.B) value = raw !== 0n;
      else if (field.type === T.F64) value = raw.toString();
      else if (field.type === T.I) value = Number(BigInt.asIntN(64, raw));
      else if (field.type === T.U) value = Number(raw);
      else continue;
      if (field.repeated) (message[field.name] ||= []).push(value); else message[field.name] = value;
    }
    return message;
  };
  const u32 = (bytes, at) => new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0, true);
  const gunzip = async bytes => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());

  const W = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const cm = W.g_FriendsUIApp?.m_CMInterface;
  const socket = cm?.m_Socket;
  const ready = !!(cm && typeof cm.BIsConnected === 'function' && cm.BIsConnected() && cm.m_bLoggedOn
    && socket instanceof W.WebSocket && socket.readyState === 1
    && cm.m_steamid && typeof cm.m_steamid.ConvertTo64BitString === 'function' && cm.m_Session);
  if (op === 'status') return { ready };
  if (!ready) return { error: 'not_ready' };

  const isSha = v => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);
  const isName = v => typeof v === 'string' && /^upload_[0-9a-f]{16}\.(gif|png|jpg)$/.test(v);
  const a = args || {};
  if (op === 'begin') {
    if (!Number.isInteger(a.size) || a.size < 1 || a.size > 50 * 1024 * 1024 || !isSha(a.sha) || !isName(a.name)) return { error: 'bad_request' };
  } else if (op === 'commit') {
    if (!isSha(a.sha) || !isName(a.name) || typeof a.ok !== 'boolean') return { error: 'bad_request' };
  } else if (op === 'publish') {
    if (!isName(a.name) || typeof a.title !== 'string' || a.title.length > 128 || ![0, 1, 2].includes(a.visibility)) return { error: 'bad_request' };
  } else {
    return { error: 'unknown_op' };
  }

  const call = (emsg, schema, body, methodName) => new Promise((resolve, reject) => {
    const jobId = (crypto.getRandomValues(new BigUint64Array(1))[0] >> 1n).toString();
    const head = encode(Header, {
      steamid: cm.m_steamid.ConvertTo64BitString(),
      client_sessionid: cm.m_Session.m_nSessionID,
      jobid_source: jobId,
      target_job_name: methodName,
    });
    const payload = encode(schema, body);
    const frame = new Uint8Array(8 + head.length + payload.length);
    const view = new DataView(frame.buffer);
    view.setUint32(0, (emsg | PROTO_FLAG) >>> 0, true);
    view.setUint32(4, head.length, true);
    frame.set(head, 8);
    frame.set(payload, 8 + head.length);

    let done = false;
    const finish = (fn, value) => { if (done) return; done = true; clearTimeout(timer); socket.removeEventListener('message', onMessage); fn(value); };
    const scan = async (bytes, depth) => {
      if (done || depth > 4 || bytes.length < 8) return;
      const emsgIn = (u32(bytes, 0) & ~PROTO_FLAG) >>> 0;
      const headEnd = 8 + u32(bytes, 4);
      if (headEnd > bytes.length) return;
      if (emsgIn === EMSG_MULTI) {
        const multi = decode(Multi, bytes.subarray(headEnd));
        if (!multi.message_body) return;
        const packed = multi.size_unzipped ? await gunzip(multi.message_body) : multi.message_body;
        for (let at = 0; at + 4 <= packed.length;) {
          const n = u32(packed, at); at += 4;
          if (n > packed.length - at) break;
          await scan(packed.subarray(at, at + n), depth + 1).catch(() => {});
          at += n;
        }
        return;
      }
      const h = decode(Header, bytes.subarray(8, headEnd));
      if (h.jobid_target === jobId) finish(resolve, { emsg: emsgIn, eresult: h.eresult ?? 0, body: bytes.subarray(headEnd) });
    };
    const onMessage = async event => {
      if (!event.isTrusted) return;
      try {
        const data = typeof event.data?.arrayBuffer === 'function' ? await event.data.arrayBuffer() : event.data;
        if (Object.prototype.toString.call(data) === '[object ArrayBuffer]') await scan(new Uint8Array(data), 0);
      } catch {  }
    };
    const timer = setTimeout(() => finish(reject, new Error('timeout')), TIMEOUT_MS);
    socket.addEventListener('message', onMessage);
    socket.send(frame);
  });

  try {
    if (op === 'begin') {
      const r = await call(EMSG_SERVICE_CALL, BeginRequest, { appid: CLOUD_APP, file_size: a.size, filename: a.name, file_sha: a.sha, is_public: false }, 'Cloud.BeginHTTPUpload#1');
      if (r.eresult !== 1) return { eresult: r.eresult };
      const b = decode(BeginReply, r.body);
      return { eresult: 1, https: b.use_https === true, host: b.url_host || '', path: b.url_path || '', headers: (b.request_headers || []).map(p => [p.name || '', p.value || '']) };
    }
    if (op === 'commit') {
      const r = await call(EMSG_SERVICE_CALL, CommitRequest, { transfer_succeeded: a.ok, appid: CLOUD_APP, file_sha: a.sha, filename: a.name }, 'Cloud.CommitHTTPUpload#1');
      return { eresult: r.eresult, committed: r.eresult === 1 && decode(CommitReply, r.body).file_committed === true };
    }
    const r = await call(EMSG_UCM_PUBLISH, PublishRequest, {
      app_id: CLOUD_APP, file_name: a.name, preview_file_name: a.name, consumer_app_id: WORKSHOP_APP,
      title: a.title, description: '', workshop_file: false, visibility: a.visibility, file_type: WORKSHOP_FILE_TYPE,
    });
    if (r.emsg !== EMSG_UCM_PUBLISH_REPLY) return { error: 'unexpected_reply' };
    const p = decode(PublishReply, r.body);
    return { eresult: p.eresult ?? 0, id: p.published_file_id || '', needsAgreement: p.needs_workshop_legal_agreement_acceptance === true };
  } catch (e) {
    return { error: e && e.message === 'timeout' ? 'timeout' : 'failed' };
  }
}

const GOOGLE = /^steamcloud-[a-z0-9]+(-[a-z0-9]+)*\.storage\.googleapis\.com$/;
const AMAZON = /^steamcloud-[a-z0-9]+(-[a-z0-9]+)*\.s3(\.dualstack)?\.[a-z]{2}(-[a-z]+)+-[0-9]\.amazonaws\.com$/;
const AZURE = /^steamcloud[a-z0-9]{2,20}\.blob\.core\.windows\.net$/;

const AZURE_HEADERS = /^(authorization|content-type|content-disposition|x-ms-blob-content-disposition|x-ms-blob-type|x-ms-date|x-ms-version|x-ms-meta-[a-z0-9-]+)$/i;
const OTHER_HEADERS = /^(content-type|content-disposition|cache-control|x-goog-[a-z0-9-]+|x-amz-[a-z0-9-]+)$/i;
const NEVER = /acl|grant|copy|source|rename|redirect|tagging|storage-class|object-lock|legal-hold|encryption|security-token|user-project|public-access/i;
const BROWSER_SETS = /^(content-length|host)$/i;

function storageKind(hostname) {
  if (GOOGLE.test(hostname)) return 'google';
  if (AMAZON.test(hostname)) return 'amazon';
  if (AZURE.test(hostname)) return 'azure';
  return null;
}

function buildUpload(begin) {
  if (!begin || begin.https !== true) throw new Error('upload address is not https');
  if (typeof begin.host !== 'string' || typeof begin.path !== 'string' || !begin.path.startsWith('/')) throw new Error('upload address is malformed');
  const url = new URL('https://' + begin.host + begin.path);
  if (url.host !== begin.host || url.username || url.password || url.port) throw new Error('upload address is malformed');
  const kind = storageKind(url.hostname);
  if (!kind) throw new Error('upload address is not Steam storage: ' + url.hostname);
  const headers = {};
  for (const pair of begin.headers || []) {
    const [name, value] = pair;
    if (typeof name !== 'string' || typeof value !== 'string' || /[\r\n]/.test(name + value)) throw new Error('bad header');
    if (BROWSER_SETS.test(name)) continue;
    const allowed = kind === 'azure' ? AZURE_HEADERS.test(name) : OTHER_HEADERS.test(name) && !NEVER.test(name);
    if (!allowed) throw new Error('unexpected header: ' + name);
    headers[name] = value;
  }
  return { url: url.toString(), headers };
}

function preventResize(bytes, type) {
  const out = new Uint8Array(bytes);
  const last = out.length - 1;
  if (last < 0) return { bytes: out, changed: false };
  const expected = type === 'gif' ? 0x3b : type === 'png' ? 0x82 : null;
  if (expected === null || out[last] !== expected) return { bytes: out, changed: false };
  out[last] = 0x21;
  return { bytes: out, changed: true };
}

function sniffType(bytes) {
  const b = bytes;
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'gif';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  return null;
}

async function sha1Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
}

function uploadName(type) {
  const hex = [...crypto.getRandomValues(new Uint8Array(8))].map(x => x.toString(16).padStart(2, '0')).join('');
  return 'upload_' + hex + '.' + type;
}

const TEXT = {
  zh: {
    title: '创意工坊上传', on: '已连接', off: '未连接', min: '收起', open: '展开',
    drop: '选择或拖入切好的图片', dropSub: 'GIF / PNG / JPG，每张不超过 5MB', again: '重新选择',
    visibility: '可见性', v2: '仅自己', v1: '仅好友', v0: '公开', titles: '标题', t0: '编号', t1: '自定义', t2: '空白', blankShown: '（空白）',
    nameHint: '输入名字', numbered: '名字后加编号', needName: '请先输入名字', longName: '名字太长：最多 128 字节，约 40 个汉字',
    go: '上传 {n} 张', none: '上传', busy: '上传中 {i} / {n}', cancel: '取消', yes: '确认发布',
    confirm: '将发布 {n} 个创意工坊物品，可见性：{v}', wait: '等待上传', uploading: '上传中…', view: '查看物品',
    notReady: '连接不可用：等聊天页加载完，并确认已登录', allDone: '全部上传完成', checkRest: '其余已传完，请处理上面标黄的提示',
    stopped: '已停止。再点一次「上传」只会传还没成功的', stoppedAll: '已停止，请先处理上面的提示',
    badType: '不是 GIF / PNG / JPG', tooBig: '超过 5MB', failed: '{step}失败：{e}',
    begin: '申请上传', put: '传文件', commit: '确认上传', publish: '发布',
    blocked: '文件没传出去（没有发布任何东西），可能是网络问题，也可能是浏览器拦截。重试还不行，就改用油猴安装本脚本',
    unknown: '没收到发布结果，物品可能已经建好。先检查自己的创意工坊物品，确认没有再重新选择这张上传',
    agreement: '请先在 Steam 上同意创意工坊协议', agreementMade: '已创建，但要先在 Steam 上同意创意工坊协议',
    order: '上传顺序：{list}', twice: '⚠️ 编号 {n} 有多个文件，可能混进了之前下载的', missing: '⚠️ 缺少编号 {n}，只补传的话可以忽略', byName: '⚠️ 有文件名不带编号，已按文件名排序，请核对列表里的顺序',
  },
  en: {
    title: 'Workshop upload', on: 'Connected', off: 'Not connected', min: 'Minimize', open: 'Expand',
    drop: 'Pick or drop your sliced images', dropSub: 'GIF / PNG / JPG, up to 5MB each', again: 'Pick again',
    visibility: 'Visibility', v2: 'Only me', v1: 'Friends', v0: 'Public', titles: 'Title', t0: 'Number', t1: 'Custom', t2: 'Blank', blankShown: '(blank)',
    nameHint: 'Enter a name', numbered: 'Add number after name', needName: 'Enter a name first', longName: 'Name too long: 128 bytes at most',
    go: 'Upload {n}', none: 'Upload', busy: 'Uploading {i} / {n}', cancel: 'Cancel', yes: 'Publish',
    confirm: 'This publishes {n} Workshop item(s). Visibility: {v}', wait: 'Waiting', uploading: 'Uploading…', view: 'View item',
    notReady: 'No connection: let the chat page finish loading and make sure you are signed in', allDone: 'All uploaded', checkRest: 'The rest are uploaded. See the highlighted message above',
    stopped: 'Stopped. Click Upload again to send only what has not succeeded', stoppedAll: 'Stopped. See the message above first',
    badType: 'Not a GIF / PNG / JPG', tooBig: 'Over 5MB', failed: '{step} failed: {e}',
    begin: 'Upload request', put: 'File transfer', commit: 'Upload confirmation', publish: 'Publishing',
    blocked: 'The file did not go through (nothing was published): a network problem, or the browser blocked it. If a retry fails too, install this script in Tampermonkey instead',
    unknown: 'No publish result came back, so the item may already exist. Check your Workshop items; if it is not there, pick this image again',
    agreement: 'Accept the Workshop agreement on Steam first', agreementMade: 'Created, but you need to accept the Workshop agreement on Steam',
    order: 'Upload order: {list}', twice: '⚠️ More than one file is numbered {n}; an older download may be mixed in', missing: '⚠️ Number {n} is missing. Ignore this if you are only uploading the rest', byName: '⚠️ Some names have no number, so files are sorted by name. Check the order in the list',
  },
  ja: {
    title: 'ワークショップ投稿', on: '接続済み', off: '未接続', min: 'たたむ', open: '開く',
    drop: '分割した画像を選択 / ドロップ', dropSub: 'GIF / PNG / JPG、1 枚 5MB まで', again: '選び直す',
    visibility: '公開範囲', v2: '自分のみ', v1: 'フレンド', v0: '公開', titles: 'タイトル', t0: '番号', t1: '自由入力', t2: '空白', blankShown: '（空白）',
    nameHint: '名前を入力', numbered: '名前の後に番号を付ける', needName: '先に名前を入力してください', longName: '名前が長すぎます：最大 128 バイト（かな・漢字で約 40 文字）',
    go: '{n} 枚をアップロード', none: 'アップロード', busy: 'アップロード中 {i} / {n}', cancel: 'キャンセル', yes: '公開する',
    confirm: 'ワークショップアイテムを {n} 個作成します。公開範囲：{v}', wait: '待機中', uploading: 'アップロード中…', view: 'アイテムを見る',
    notReady: '接続できません：チャットページの読み込みとログインを確認してください', allDone: 'すべて完了しました', checkRest: '残りは完了しました。上の色付きメッセージを確認してください',
    stopped: '停止しました。もう一度「アップロード」を押すと、未完了のものだけを送ります', stoppedAll: '停止しました。先に上のメッセージを確認してください',
    badType: 'GIF / PNG / JPG ではありません', tooBig: '5MB を超えています', failed: '{step}に失敗：{e}',
    begin: 'アップロード申請', put: 'ファイル送信', commit: 'アップロード確認', publish: '公開',
    blocked: 'ファイルを送信できませんでした（何も公開されていません）。通信の問題か、ブラウザのブロックです。再試行してもだめなら、Tampermonkey に本スクリプトを入れてください',
    unknown: '結果が届かず、アイテムは作成済みかもしれません。自分のアイテムを確認し、なければこの画像を選び直してください',
    agreement: '先に Steam でワークショップの規約に同意してください', agreementMade: '作成済みですが、Steam でワークショップの規約への同意が必要です',
    order: 'アップロード順：{list}', twice: '⚠️ 番号 {n} のファイルが複数あります。以前のダウンロードが混ざっているかもしれません', missing: '⚠️ 番号 {n} がありません。残りだけ送る場合は無視してください', byName: '⚠️ 番号のないファイル名があるため、名前順に並べました。一覧の順番を確認してください',
  },
};
const LANG = (navigator.languages || [navigator.language]).map((l) => String(l).toLowerCase().slice(0, 2)).find((l) => TEXT[l]) || 'zh';
const tr = (key, vars = {}) => TEXT[LANG][key].replace(/\{(\w+)\}/g, (_, k) => vars[k]);

const HAS_GM = typeof GM_xmlhttpRequest === 'function';
function put(url, headers, bytes) {
  const body = new Blob([bytes]);
  if (!HAS_GM) {
    return fetch(url, { method: 'PUT', headers, body, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(180000) })
      .then((r) => r.status, () => 0);
  }
  return new Promise((resolve) => {
    GM_xmlhttpRequest({
      method: 'PUT', url, headers, data: body, anonymous: true, redirect: 'error', timeout: 180000,
      onload: (r) => resolve(r.status),
      onerror: () => resolve(0), ontimeout: () => resolve(0), onabort: () => resolve(0),
    });
  });
}

const BLANK_TITLE = '\u200E ';

const numberOf = (name) => Number(/-(\d{1,2})(?: ?\(\d+\))?\.[^.]+$/.exec(name)?.[1] || 0);
function arrange(files) {
  const list = files.map((file) => ({ file, n: numberOf(file.name) }))
    .sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true }));
  if (list.some((x) => !x.n)) return { list: list.map((x, i) => ({ file: x.file, n: i + 1 })), warn: list.length > 1 ? tr('byName') : '' };
  list.sort((a, b) => a.n - b.n);
  const have = new Set(list.map((x) => x.n));
  const twice = [...have].filter((n) => list.filter((x) => x.n === n).length > 1);
  const missing = Array.from({ length: Math.max(...have) }, (_, i) => i + 1).filter((n) => !have.has(n));
  return { list, warn: [twice.length && tr('twice', { n: twice.join(', ') }), missing.length && tr('missing', { n: missing.join(', ') })].filter(Boolean).join('\n') };
}

async function uploadOne(file, title, visibility) {
  const original = new Uint8Array(await file.arrayBuffer());
  const type = sniffType(original);
  if (!type) throw new Error(tr('badType'));
  if (original.length > 5 * 1024 * 1024) throw new Error(tr('tooBig'));
  const { bytes } = preventResize(original, type);
  const sha = await sha1Hex(bytes);
  const name = uploadName(type);
  const fail = (step, r) => new Error(tr('failed', { step: tr(step), e: r.error || 'eresult ' + r.eresult }));

  const begin = await steamCall('begin', { size: bytes.length, sha, name });
  if (begin.error || begin.eresult !== 1) throw fail('begin', begin);
  let req;
  try { req = buildUpload(begin); } catch (e) {
    await steamCall('commit', { sha, name, ok: false });
    throw e;
  }
  const status = await put(req.url, req.headers, bytes);
  const stored = status >= 200 && status < 300;
  const commit = await steamCall('commit', { sha, name, ok: stored });
  if (!stored && !status && !HAS_GM) throw new Error(tr('blocked') + ' [' + new URL(req.url).hostname + ']');
  if (!stored) throw new Error(tr('failed', { step: tr('put'), e: 'HTTP ' + status }));
  if (commit.error || !commit.committed) throw fail('commit', commit);

  const pub = await steamCall('publish', { name, title, visibility });
  if (pub.error === 'not_ready' || pub.error === 'bad_request') throw fail('publish', pub);
  const unknown = () => Object.assign(new Error(tr('unknown')), { maybePublished: true });
  if (pub.error) throw unknown();
  const id = pub.id && pub.id !== '0' ? pub.id : '';
  if (id && (pub.eresult === 1 || pub.needsAgreement)) return { id, needsAgreement: pub.needsAgreement };
  if (pub.needsAgreement) throw new Error(tr('agreement'));
  if (pub.eresult === 1) throw unknown();
  throw fail('publish', pub);
}

const HOST_ID = 'steam-cut-workshop';
const old = document.getElementById(HOST_ID);
if (old && old.dataset.busy) return;
if (old) old.remove();

const CSS = `
:host { all: initial; position: fixed; right: 20px; bottom: 20px; z-index: 99999; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
.card { width: 340px; max-height: calc(100vh - 40px); display: flex; flex-direction: column; color: #ffffff; background: linear-gradient(160deg, #0b0711 20%, #35135f 100%);
  border: 2px solid #fff; box-shadow: 4px 4px 0 #7a2ff0; overflow: hidden;
  font: 13px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif; }
.card.min { width: auto; }
.card.min .body, .card.min .foot { display: none; }
button { font: inherit; color: inherit; border: 0; background: none; cursor: pointer; }
button:focus-visible, .seg input:focus-visible + span, .toggle input:focus-visible + i { outline: 2px solid #c99cff; outline-offset: 2px; }
.head { display: flex; align-items: center; gap: 10px; padding: 14px 10px 14px 18px; }
.logo { flex: none; display: block; }
.name { font-size: 14px; font-weight: 600; }
.state { margin-left: auto; display: flex; align-items: center; gap: 6px; color: #b9abc9; font-size: 12px; white-space: nowrap; }
.state::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: #ff7a8a; }
.state.on::before { background: #8fe3bd; }
.fold { width: 30px; height: 30px; color: #b9abc9; }
.fold:hover { background: #08050d; color: #ffffff; }
.fold svg { display: block; margin: auto; transition: transform .2s; }
.min .fold svg { transform: rotate(180deg); }
.body { padding: 2px 18px 0; overflow: auto; }
.drop { width: 100%; padding: 24px 12px; border: 1px dashed rgba(255,255,255,.2); background: rgba(255,255,255,.07); text-align: center; transition: border-color .15s, background .15s; }
.drop:hover, .over .drop { border-color: #c99cff; background: rgba(255,255,255,.12); }
.drop b { display: block; font-weight: 500; font-size: 14px; }
.drop small { color: #b9abc9; font-size: 12px; }
.drop.slim { padding: 8px; }
.drop.slim small { display: none; }
.drop.slim b { font-size: 13px; color: #d5c9e3; }
ul { list-style: none; margin: 0 0 12px; padding: 0; display: grid; gap: 6px; }
li { display: flex; align-items: center; gap: 12px; padding: 8px 12px 8px 8px; background: rgba(255,255,255,.07); }
.thumb { position: relative; flex: none; width: 34px; height: 44px; overflow: hidden; background: rgba(255,255,255,.12); display: grid; place-items: center; color: #b9abc9; }
.thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.info { flex: 1; min-width: 0; }
.file { display: flex; justify-content: space-between; gap: 8px; }
.file span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.file span:first-child { flex: none; max-width: 60%; }
.file span:last-child { color: #b9abc9; font-size: 12px; }
.msg { color: #b9abc9; font-size: 12px; overflow-wrap: anywhere; }
.busy .msg { color: #c99cff; }
.fail .msg, .hold .msg, .warn .msg { color: #ffb36b; }
.msg a { color: #8fe3bd; text-decoration: none; }
.msg a:hover { text-decoration: underline; }
fieldset { border: 0; margin: 16px 0 0; padding: 0; min-width: 0; }
fieldset:disabled { opacity: .5; }
.row { display: flex; align-items: center; justify-content: space-between; margin-top: 12px; color: #d5c9e3; }
.seg { display: flex; padding: 3px; background: #08050d; }
.seg input, .toggle input { position: absolute; opacity: 0; pointer-events: none; }
.seg span { display: block; padding: 3px 11px; cursor: pointer; font-size: 12px; white-space: nowrap; }
.seg input:checked + span { background: #c99cff; color: #1a0a2e; font-weight: 600; }
.text { width: 100%; margin-top: 12px; padding: 9px 14px; font: inherit; color: #ffffff; background: #08050d; border: 1px solid rgba(255,255,255,.12); outline: none; }
.text:focus { border-color: #c99cff; }
.text::placeholder { color: #b9abc9; }
.toggle { cursor: pointer; }
.toggle i { display: block; width: 36px; height: 20px; background: #5b4875; transition: background .15s; }
.toggle i::after { content: ''; display: block; width: 14px; height: 14px; margin: 3px; border-radius: 50%; background: #fff; transition: transform .15s; }
.toggle i { padding: .01px; }
.toggle input:checked + i { background: #c99cff; }
.toggle input:checked + i::after { transform: translateX(16px); background: #1a0a2e; }
.foot { padding: 16px 18px 18px; }
.note { margin: 0 0 10px; color: #d5c9e3; white-space: pre-line; overflow-wrap: anywhere; }
.note.alert { color: #ffb36b; }
.acts { display: flex; gap: 8px; }
.acts button { flex: 1; padding: 10px; font-weight: 600; background: rgba(255,255,255,.12); }
.acts .main { color: #1a0a2e; background: #c99cff; }
.acts button:hover:not(:disabled) { filter: brightness(1.08); }
.acts button:disabled { cursor: default; opacity: .45; }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
.toggle i::after { border-radius: 0; }
.acts { gap: 14px; padding: 0 6px 4px 4px; }
.acts button { position: relative; isolation: isolate; background: none; }
.acts button::before { content: ""; position: absolute; inset: 0; z-index: -1; background: #24163a; border: 2px solid #6b4a99; box-shadow: 3px 3px 0 #050308; }
.acts .main { background: none; }
.acts .main::before { transform: skewX(-12deg); background: linear-gradient(180deg, #e9d5ff 50%, #c793ff 50%); border-color: #fff; box-shadow: 3px 3px 0 #7a2ff0; }
`;
const host = document.createElement('div');
host.id = HOST_ID;
const root = host.attachShadow({ mode: 'open' });
root.innerHTML = `<div class="card">
  <div class="head"><svg class="logo" width="24" height="24" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="6" fill="#7a2ff0"/><path fill="#fff" d="M2 4h4v20H2zM8 8h4v20H8zM14 4h4v20h-4zM20 8h4v20h-4zM26 4h4v20h-4z"/></svg><span class="name">${tr('title')}</span><span class="state" role="status"></span>
    <button type="button" class="fold"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5l4 4 4-4"/></svg></button></div>
  <div class="body">
    <ul hidden></ul>
    <button type="button" class="drop"><b></b><small>${tr('dropSub')}</small></button>
    <input type="file" multiple accept=".gif,.png,.jpg,.jpeg" hidden>
    <fieldset>
      <div class="row"><span>${tr('visibility')}</span><div class="seg" role="radiogroup" aria-label="${tr('visibility')}">
        ${[2, 1, 0].map((v) => `<label><input type="radio" name="vis" value="${v}"${v === 2 ? ' checked' : ''}><span>${tr('v' + v)}</span></label>`).join('')}</div></div>
      <div class="row"><span>${tr('titles')}</span><div class="seg" role="radiogroup" aria-label="${tr('titles')}">
        ${[0, 1, 2].map((v) => `<label><input type="radio" name="title" value="${v}"${v === 0 ? ' checked' : ''}><span>${tr('t' + v)}</span></label>`).join('')}</div></div>
      <div class="custom" hidden><input type="text" class="text" maxlength="128" placeholder="${tr('nameHint')}" aria-label="${tr('nameHint')}">
        <label class="row toggle"><span>${tr('numbered')}</span><input type="checkbox" checked><i></i></label></div>
    </fieldset>
  </div>
  <div class="foot"><p class="note" role="status" hidden></p><div class="acts"><button type="button" class="cancel" hidden>${tr('cancel')}</button><button type="button" class="main"></button></div></div>
</div>`;
try {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS);
  root.adoptedStyleSheets = [sheet];
} catch {
  const style = document.createElement('style');
  style.textContent = CSS;
  root.appendChild(style);
}
document.body.appendChild(host);

const $ = (s) => root.querySelector(s);
const card = $('.card'), list = $('ul'), drop = $('.drop'), input = $('input[type=file]'), opts = $('fieldset');
const note = $('.note'), main = $('.main'), cancel = $('.cancel'), fold = $('.fold'), state = $('.state');
let items = [];
let orderWarn = '';
let busy = false, asking = false;
const queue = () => items.filter((it) => it.status === 'wait' || it.status === 'fail');
const say = (s, warn = false) => { note.textContent = s; note.hidden = !s; note.classList.toggle('alert', warn); };
const visibility = () => $('input[name=vis]:checked');
const custom = $('.custom'), nameBox = $('.text'), numbered = $('.custom input[type=checkbox]');
const titleMode = () => $('input[name=title]:checked').value;
function titleOf(it) {
  if (titleMode() === '2') return BLANK_TITLE;
  if (titleMode() === '0') return String(it.n);
  const name = nameBox.value.trim();
  return numbered.checked ? `${name} ${it.n}`.trim() : name;
}
function titleProblem() {
  if (titleMode() !== '1') return '';
  if (!nameBox.value.trim()) return tr('needName');
  return queue().some((it) => new TextEncoder().encode(titleOf(it)).length > 128) ? tr('longName') : '';
}
function showTitles() {
  custom.hidden = titleMode() !== '1';
  for (const it of queue()) {
    const title = titleOf(it);
    it.titleEl.textContent = it.titleEl.title = title === BLANK_TITLE ? tr('blankShown') : title;
  }
}

function paint(it) {
  it.li.className = it.status;
  const msg = it.li.querySelector('.msg');
  msg.textContent = it.msg || '';
  if (it.id) {
    const a = document.createElement('a');
    a.href = 'https://steamcommunity.com/sharedfiles/filedetails/?id=' + it.id;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = '✓ ' + tr('view');
    if (it.msg) msg.append(' ');
    msg.append(a);
  }
}

function refresh() {
  const n = queue().length;
  const total = items.length;
  list.hidden = !total;
  drop.hidden = busy;
  drop.classList.toggle('slim', !!total);
  $('.drop b').textContent = tr(total ? 'again' : 'drop');
  drop.disabled = opts.disabled = busy || asking;
  cancel.hidden = !asking;
  main.disabled = busy || !n;
  main.textContent = busy ? tr('busy', { i: items.findIndex((it) => it.status === 'busy') + 1 || total, n: total }) : asking ? tr('yes') : n ? tr('go', { n }) : tr('none');
  if (busy) host.dataset.busy = '1'; else delete host.dataset.busy;
}

function pick(files) {
  if (busy || asking || !files.length) return;
  items.forEach((it) => URL.revokeObjectURL(it.url));
  list.textContent = '';
  const { list: ordered, warn } = arrange([...files]);
  orderWarn = warn;
  items = ordered.map(({ file, n }) => {
    const it = { file, n, status: 'wait', msg: tr('wait'), url: URL.createObjectURL(file), li: document.createElement('li') };
    it.li.innerHTML = '<span class="thumb"><span></span><img alt=""></span><div class="info"><div class="file"><span></span><span></span></div><div class="msg"></div></div>';
    const [name, title] = it.li.querySelectorAll('.file span');
    name.textContent = name.title = file.name;
    it.titleEl = title;
    it.li.querySelector('.thumb span').textContent = n;
    const img = it.li.querySelector('img');
    img.onerror = () => img.remove();
    img.src = it.url;
    list.appendChild(it.li);
    paint(it);
    return it;
  });
  say(orderWarn, true);
  showTitles();
  refresh();
}

async function run() {
  const vis = Number(visibility().value);
  let stopped = false;
  for (const it of queue()) {
    Object.assign(it, { status: 'busy', msg: tr('uploading') });
    paint(it);
    refresh();
    it.li.scrollIntoView({ block: 'nearest' });
    try {
      const { id, needsAgreement } = await uploadOne(it.file, titleOf(it), vis);
      Object.assign(it, { id, status: needsAgreement ? 'warn' : 'done', msg: needsAgreement ? tr('agreementMade') : '' });
      stopped = needsAgreement;
    } catch (e) {
      Object.assign(it, { status: e.maybePublished ? 'hold' : 'fail', msg: e.message });
      stopped = true;
    }
    paint(it);
    if (stopped) break;
    if (queue().length) await new Promise((r) => setTimeout(r, 1500));
  }
  say(tr(!stopped ? (items.every((it) => it.status === 'done') ? 'allDone' : 'checkRest') : queue().length ? 'stopped' : 'stoppedAll'));
}

main.addEventListener('click', async () => {
  if (busy) return;
  if (!asking) {
    const problem = titleProblem();
    if (problem) { nameBox.focus(); return say(problem, true); }
    if (!(await steamCall('status', {})).ready) return say(tr('notReady'));
    if (busy || !queue().length) return;
    asking = true;
    say([orderWarn, tr('confirm', { n: queue().length, v: visibility().nextElementSibling.textContent }), tr('order', { list: queue().map((it) => it.n).join(' → ') })].filter(Boolean).join('\n'), !!orderWarn);
    return refresh();
  }
  asking = false;
  busy = true;
  say('');
  refresh();
  try { await run(); } finally { busy = false; refresh(); }
});
cancel.addEventListener('click', () => { asking = false; say(orderWarn, true); refresh(); });
drop.addEventListener('click', () => input.click());
input.addEventListener('change', () => { pick([...input.files]); input.value = ''; });
opts.addEventListener('input', (e) => { showTitles(); if (e.target.name === 'title' || e.target === nameBox) say(orderWarn, true); if (e.target.name === 'title' && e.target.value === '1') nameBox.focus(); });
for (const type of ['keydown', 'keypress', 'keyup', 'paste']) host.addEventListener(type, (e) => e.stopPropagation());
for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
  host.addEventListener(type, (e) => {
    e.preventDefault();
    e.stopPropagation();
    card.classList.toggle('over', type === 'dragenter' || type === 'dragover');
    if (type === 'drop') pick([...e.dataTransfer.files]);
  });
}
const setFold = (min) => { card.classList.toggle('min', min); fold.title = tr(min ? 'open' : 'min'); fold.setAttribute('aria-label', fold.title); fold.setAttribute('aria-expanded', String(!min)); };
fold.addEventListener('click', () => setFold(!card.classList.contains('min')));
setFold(false);

async function poll() {
  if (!host.isConnected) return;
  const { ready } = await steamCall('status', {}).catch(() => ({ ready: false }));
  const text = tr(ready ? 'on' : 'off');
  if (state.textContent !== text) state.textContent = text;
  state.classList.toggle('on', ready);
  setTimeout(poll, 2000);
}
poll();
refresh();
})();
