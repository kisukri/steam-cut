export const canPack = typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

const through = (data, stream) => new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer();

export function pack(px) {
  const n = px.length / 4;
  const out = new Uint8Array(n * 3);
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    out[i] = px[p] - r;
    out[n + i] = px[p + 1] - g;
    out[n * 2 + i] = px[p + 2] - b;
    r = px[p];
    g = px[p + 1];
    b = px[p + 2];
  }
  return through(out, new CompressionStream('deflate-raw'));
}

export async function unpack(data) {
  const src = new Uint8Array(await through(data, new DecompressionStream('deflate-raw')));
  const n = src.length / 3;
  const px = new Uint8ClampedArray(n * 4);
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    px[p] = r = (r + src[i]) & 255;
    px[p + 1] = g = (g + src[n + i]) & 255;
    px[p + 2] = b = (b + src[n * 2 + i]) & 255;
    px[p + 3] = 255;
  }
  return px;
}
