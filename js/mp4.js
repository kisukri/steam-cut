const str = (d, o, n) => String.fromCharCode(...new Uint8Array(d.buffer, d.byteOffset + o, n));
const hex = (n, w = 2) => n.toString(16).toUpperCase().padStart(w, '0');

function boxes(d, from = 0, to = d.byteLength) {
  const out = [];
  for (let o = from; o + 8 <= to; ) {
    let size = d.getUint32(o);
    let head = 8;
    if (size === 1) {
      size = Number(d.getBigUint64(o + 8));
      head = 16;
    } else if (size === 0) size = to - o;
    if (size < head || o + size > to) break;
    out.push({ type: str(d, o + 4, 4), at: o + head, end: o + size });
    o += size;
  }
  return out;
}

function find(d, box, path) {
  for (const type of path) {
    box = box && boxes(d, box.at, box.end).find((b) => b.type === type);
  }
  return box;
}

async function readMoov(file) {
  for (let o = 0; o + 8 <= file.size; ) {
    const d = new DataView(await file.slice(o, o + 16).arrayBuffer());
    let size = d.getUint32(0);
    if (size === 1 && d.byteLength >= 16) size = Number(d.getBigUint64(8));
    else if (size === 0) size = file.size - o;
    if (size < 8) return null;
    if (str(d, 4, 4) === 'moov') return size < 64 * 1024 * 1024 ? new DataView(await file.slice(o, o + size).arrayBuffer()) : null;
    o += size;
  }
  return null;
}

function codecOf(d, entry) {
  const kind = { avc1: 'avcC', avc3: 'avcC', hvc1: 'hvcC', hev1: 'hvcC', vp09: 'vpcC', av01: 'av1C' }[entry.type];
  if (!kind) return null;
  const conf = boxes(d, entry.at + 78, entry.end).find((b) => b.type === kind);
  if (!conf) return null;
  const u8 = (i) => d.getUint8(conf.at + i);
  const description = new Uint8Array(d.buffer, d.byteOffset + conf.at, conf.end - conf.at).slice();
  if (kind === 'avcC') return { codec: `${entry.type}.${hex(u8(1))}${hex(u8(2))}${hex(u8(3))}`, description };
  if (kind === 'hvcC') {
    let compat = 0;
    const bits = d.getUint32(conf.at + 2);
    for (let i = 0; i < 32; i++) if (bits & (1 << i)) compat |= 1 << (31 - i);
    let tail = [6, 7, 8, 9, 10, 11].map(u8);
    while (tail.length && !tail[tail.length - 1]) tail.pop();
    const profile = ['', 'A', 'B', 'C'][u8(1) >> 6] + (u8(1) & 31);
    const parts = [entry.type, profile, (compat >>> 0).toString(16).toUpperCase(), (u8(1) & 32 ? 'H' : 'L') + u8(12), ...tail.map((v) => hex(v, 1))];
    return { codec: parts.join('.'), description };
  }
  const two = (n) => String(n).padStart(2, '0');
  if (kind === 'vpcC') return { codec: `vp09.${two(u8(4))}.${two(u8(5))}.${two(u8(6) >> 4)}` };
  const depth = u8(2) & 64 ? (u8(2) & 32 ? 12 : 10) : 8;
  return { codec: `av01.${u8(1) >> 5}.${two(u8(1) & 31)}${u8(2) & 128 ? 'H' : 'M'}.${two(depth)}` };
}

function readSamples(d, stbl) {
  const kids = Object.fromEntries(boxes(d, stbl.at, stbl.end).map((b) => [b.type, b]));
  const table = (type, width) => {
    const b = kids[type];
    if (!b) return null;
    const n = d.getUint32(b.at + 4);
    if (b.at + 8 + n * width > b.end) throw new Error(type);
    return { n, at: b.at + 8 };
  };
  const fixed = d.getUint32(kids.stsz.at + 4);
  const count = d.getUint32(kids.stsz.at + 8);
  const samples = new Array(count);
  for (let i = 0; i < count; i++) samples[i] = { size: fixed || d.getUint32(kids.stsz.at + 12 + i * 4), dts: 0, pts: 0, key: !kids.stss, at: 0 };

  const wide = !kids.stco;
  const chunks = table(wide ? 'co64' : 'stco', wide ? 8 : 4);
  const runs = table('stsc', 12);
  let s = 0;
  for (let r = 0; r < runs.n; r++) {
    const first = d.getUint32(runs.at + r * 12);
    const per = d.getUint32(runs.at + r * 12 + 4);
    const next = r + 1 < runs.n ? d.getUint32(runs.at + r * 12 + 12) : chunks.n + 1;
    for (let c = first; c < next; c++) {
      let at = wide ? Number(d.getBigUint64(chunks.at + (c - 1) * 8)) : d.getUint32(chunks.at + (c - 1) * 4);
      for (let k = 0; k < per && s < count; k++, s++) {
        samples[s].at = at;
        at += samples[s].size;
      }
    }
  }

  const stts = table('stts', 8);
  let time = 0;
  s = 0;
  for (let i = 0; i < stts.n; i++) {
    const n = d.getUint32(stts.at + i * 8);
    const gap = d.getUint32(stts.at + i * 8 + 4);
    for (let k = 0; k < n && s < count; k++, s++, time += gap) samples[s].dts = samples[s].pts = time;
  }
  const ctts = table('ctts', 8);
  s = 0;
  for (let i = 0; ctts && i < ctts.n; i++) {
    const n = d.getUint32(ctts.at + i * 8);
    const shift = d.getInt32(ctts.at + i * 8 + 4);
    for (let k = 0; k < n && s < count; k++, s++) samples[s].pts += shift;
  }
  const stss = table('stss', 4);
  for (let i = 0; stss && i < stss.n; i++) samples[d.getUint32(stss.at + i * 4) - 1].key = true;
  return samples;
}

function startShift(d, trak, scale) {
  const elst = find(d, trak, ['edts', 'elst']);
  if (!elst) return 0;
  const long = d.getUint8(elst.at) === 1;
  const n = d.getUint32(elst.at + 4);
  let shift = 0;
  for (let i = 0, o = elst.at + 8; i < n; i++, o += long ? 20 : 12) {
    const span = long ? Number(d.getBigUint64(o)) : d.getUint32(o);
    const media = long ? Number(d.getBigInt64(o + 8)) : d.getInt32(o + 4);
    if (d.getInt16(o + (long ? 16 : 8)) !== 1) return null;
    if (media < 0) shift += span / scale;
    else return i === n - 1 ? { media, shift } : null;
  }
  return null;
}

export async function openTrack(file, width, height) {
  if (typeof VideoDecoder === 'undefined') return null;
  const d = await readMoov(file);
  if (!d) return null;
  const moov = boxes(d)[0];
  const trak = boxes(d, moov.at, moov.end).find((b) => {
    if (b.type !== 'trak') return false;
    const h = find(d, b, ['mdia', 'hdlr']);
    return h && str(d, h.at + 8, 4) === 'vide';
  });
  if (!trak || find(d, moov, ['mvex'])) return null;

  const tkhd = find(d, trak, ['tkhd']);
  const matrix = tkhd.at + (d.getUint8(tkhd.at) === 1 ? 52 : 40);
  const plain = [65536, 0, 0, 0, 65536, 0].every((v, i) => d.getInt32(matrix + i * 4) === v);
  const mdhd = find(d, trak, ['mdia', 'mdhd']);
  const scale = d.getUint32(mdhd.at + (d.getUint8(mdhd.at) === 1 ? 20 : 12));
  const mvhd = find(d, moov, ['mvhd']);
  const edit = startShift(d, trak, d.getUint32(mvhd.at + (d.getUint8(mvhd.at) === 1 ? 20 : 12)));
  if (!plain || edit === null) return null;

  const stbl = find(d, trak, ['mdia', 'minf', 'stbl']);
  const stsd = find(d, stbl, ['stsd']);
  if (d.getUint32(stsd.at + 4) !== 1) return null;
  const entry = boxes(d, stsd.at + 8, stsd.end)[0];
  const conf = codecOf(d, entry);
  if (!conf || d.getUint16(entry.at + 24) !== width || d.getUint16(entry.at + 26) !== height) return null;
  const config = { ...conf, codedWidth: width, codedHeight: height };
  if (!(await VideoDecoder.isConfigSupported(config)).supported) return null;

  const samples = readSamples(d, stbl);
  if (!samples.length) return null;
  for (const s of samples) s.time = (s.pts - (edit ? edit.media : 0)) / scale + (edit ? edit.shift : 0);
  return new Track(file, config, samples);
}

const READ_AHEAD = 4 * 1024 * 1024;

class Track {
  constructor(file, config, samples) {
    this.file = file;
    this.config = config;
    this.samples = samples;
    this.order = samples.map((_, i) => i).sort((a, b) => samples[a].time - samples[b].time);
    const gaps = [];
    for (let i = 1; i < this.order.length; i++) gaps.push(samples[this.order[i]].time - samples[this.order[i - 1]].time);
    gaps.sort((a, b) => a - b);
    this.fps = gaps.length ? 1 / gaps[gaps.length >> 1] : 0;
  }

  indexAt(time) {
    let lo = 0;
    let hi = this.order.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.samples[this.order[mid]].time <= time + 1e-6) lo = mid;
      else hi = mid - 1;
    }
    return this.order[lo];
  }

  async *frames(times) {
    const { samples } = this;
    const picks = times.map((t) => this.indexAt(t));
    const wanted = new Set(picks);
    const ready = new Map();
    let failed = null;
    let wake = () => {};
    const decoder = new VideoDecoder({
      output: (frame) => {
        if (wanted.has(frame.timestamp)) ready.set(frame.timestamp, frame);
        else frame.close();
        wake();
      },
      error: (e) => {
        failed = e;
        wake();
      },
    });
    const pause = () =>
      new Promise((resolve) => {
        const timer = setTimeout(resolve, 200);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    let block = null;
    const read = async (s) => {
      if (!block || s.at < block.at || s.at + s.size > block.at + block.bytes.length) {
        const bytes = new Uint8Array(await this.file.slice(s.at, s.at + Math.max(READ_AHEAD, s.size)).arrayBuffer());
        block = { at: s.at, bytes };
      }
      return block.bytes.subarray(s.at - block.at, s.at - block.at + s.size);
    };
    decoder.ondequeue = () => wake();
    decoder.configure(this.config);
    let fed = -1;
    let flushing = false;
    let flushed = false;
    let current = null;
    let currentIndex = -1;
    try {
      for (let k = 0; k < picks.length; k++) {
        const pick = picks[k];
        if (pick !== currentIndex) {
          if (current) current.close();
          current = null;
          for (const [i, frame] of ready) {
            if (samples[i].time < samples[pick].time) {
              frame.close();
              ready.delete(i);
            }
          }
          const since = performance.now();
          while (!ready.size) {
            if (failed) throw failed;
            if (flushed) break;
            if (performance.now() - since > 20000) throw new Error('decode timeout');
            if (fed < pick) {
              let key = pick;
              while (key > 0 && !(samples[key].key && samples[key].time <= samples[pick].time)) key--;
              if (key > fed) fed = key - 1;
            }
            if (!flushing && fed + 1 < samples.length && decoder.decodeQueueSize < 6 && ready.size < 4) {
              const i = ++fed;
              const s = samples[i];
              const data = await read(s);
              if (failed) throw failed;
              decoder.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: i, data }));
              continue;
            }
            if (!flushing && fed + 1 >= samples.length) {
              flushing = true;
              decoder.flush().then(
                () => {
                  flushed = true;
                  wake();
                },
                (e) => {
                  failed = failed || e;
                  wake();
                }
              );
            }
            await pause();
          }
          const next = ready.has(pick) ? pick : [...ready.keys()].sort((a, b) => samples[a].time - samples[b].time)[0];
          if (next === undefined) throw new Error('frame missing');
          current = ready.get(next).clone();
          if (next === pick) {
            ready.get(pick).close();
            ready.delete(pick);
          }
          currentIndex = pick;
        }
        yield current;
      }
    } finally {
      if (current) current.close();
      for (const frame of ready.values()) frame.close();
      ready.clear();
      wanted.clear();
      if (decoder.state !== 'closed') decoder.close();
    }
  }
}
