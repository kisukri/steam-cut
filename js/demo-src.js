export const LOOP = 4;
const TAU = Math.PI * 2;

const PUFFS = [[-1.5, 0, 0.42], [-1.05, -0.3, 0.52], [-0.5, -0.72, 0.62], [0.1, -1.15, 0.66], [0.62, -0.62, 0.62], [1.1, -0.22, 0.5], [1.55, 0.02, 0.36], [0, -0.3, 0.8]];
function cloud(ctx, x, y, s, lit, shade) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - s * 3, y - s * 3, s * 6, s * 3.2);
  ctx.clip();
  for (const [c, dx, dy, k] of [[shade, 0, 0, 1], [lit, 0.1, -0.12, 0.86]]) {
    ctx.fillStyle = c;
    for (const [px, py, r] of PUFFS) {
      ctx.beginPath();
      ctx.arc(x + (px + dx) * s, y + (py + dy) * s, r * s * k, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

function girl(ctx, x, y, s, p) {
  const sway = (k, off = 0) => Math.sin(p * TAU * k + off);
  const X = (u) => x + u * s;
  const Y = (v) => y - v * s;
  const poly = (c, ...pts) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    pts.forEach(([u, v], i) => (i ? ctx.lineTo(X(u), Y(v)) : ctx.moveTo(X(u), Y(v))));
    ctx.fill();
  };
  const leg = (u) => {
    poly('#f6c6cf', [u - 0.024, 0.42], [u + 0.024, 0.42], [u + 0.018, 0], [u - 0.018, 0]);
    poly('#d995b4', [u - 0.024, 0.42], [u - 0.006, 0.42], [u - 0.006, 0.2], [u - 0.02, 0.2]);
    poly('#1a0d33', [u - 0.022, 0.24], [u + 0.022, 0.24], [u + 0.018, 0], [u - 0.018, 0]);
    poly('#0c0518', [u - 0.024, 0.03], [u + 0.024, 0.03], [u + 0.026, 0], [u - 0.026, 0]);
  };
  leg(-0.034);
  leg(0.036);
  poly('#d995b4', [-0.088, 0.7], [-0.064, 0.7], [-0.078, 0.47], [-0.098, 0.47]);
  poly('#f6c6cf', [0.064, 0.7], [0.09, 0.7], [0.1, 0.47], [0.08, 0.47]);
  poly('#fff4fb', [-0.05, 0.815], [0.05, 0.815], [0.102, 0.665], [0.068, 0.655], [0.062, 0.53], [-0.062, 0.53], [-0.068, 0.655], [-0.102, 0.665]);
  poly('#c3a8e6', [-0.05, 0.815], [-0.02, 0.815], [-0.03, 0.53], [-0.062, 0.53], [-0.068, 0.655], [-0.102, 0.665]);
  const k = sway(2) * 0.014 - 0.02;
  poly('#3a2380', [-0.062, 0.56], [0.062, 0.56], [0.118 + k, 0.36], [0.05 + k, 0.35], [-0.03 + k, 0.352], [-0.135 + k, 0.37]);
  poly('#241356', [-0.062, 0.56], [-0.02, 0.56], [-0.05 + k, 0.352], [-0.135 + k, 0.37]);
  [-0.02, 0.018, 0.045].forEach((u) => poly('#1c0f45', [u, 0.55], [u + 0.004, 0.55], [u * 1.9 + k + 0.012, 0.353], [u * 1.9 + k, 0.353]));
  const a = sway(1) * 0.03;
  const b = sway(2, 1) * 0.02;
  const mass = (dx) => {
    ctx.beginPath();
    ctx.moveTo(X(0.07 + dx), Y(0.93));
    ctx.bezierCurveTo(X(0.08 + dx), Y(1.02), X(-0.09), Y(1.03), X(-0.088), Y(0.92));
    ctx.bezierCurveTo(X(-0.1), Y(0.84), X(-0.13), Y(0.78), X(-0.25 + a), Y(0.7 + b));
    ctx.bezierCurveTo(X(-0.18), Y(0.71), X(-0.17), Y(0.7), X(-0.15), Y(0.69));
    ctx.bezierCurveTo(X(-0.17), Y(0.63), X(-0.21), Y(0.6), X(-0.27 + a * 1.3), Y(0.56 + b));
    ctx.bezierCurveTo(X(-0.17), Y(0.57), X(-0.12), Y(0.58), X(-0.09), Y(0.61));
    ctx.bezierCurveTo(X(-0.09), Y(0.56), X(-0.11), Y(0.53), X(-0.15 + a), Y(0.5 + b));
    ctx.bezierCurveTo(X(-0.05), Y(0.52), X(0.02), Y(0.58), X(0.045 + dx), Y(0.68));
    ctx.bezierCurveTo(X(0.06 + dx), Y(0.76), X(0.078 + dx), Y(0.84), X(0.07 + dx), Y(0.93));
  };
  ctx.fillStyle = '#ff9ec8';
  mass(0.012);
  ctx.fill();
  ctx.fillStyle = '#2c1457';
  mass(0);
  ctx.fill();
  poly('#5a35a0', [-0.066, 0.925], [-0.03, 0.945], [0.03, 0.945], [0.056, 0.925], [0.03, 0.932], [0.012, 0.915], [-0.006, 0.932], [-0.03, 0.915], [-0.046, 0.93]);
  poly('#ff5f9e', [0, 0.965], [-0.07, 1.01], [-0.075, 0.935]);
  poly('#ff86b6', [0, 0.965], [0.062, 1.008], [0.066, 0.94]);
  poly('#e23f83', [-0.004, 0.96], [-0.06 + b, 0.86], [-0.03 + b, 0.86], [0.004, 0.955]);
  poly('#c92f72', [-0.014, 0.978], [0.014, 0.978], [0.014, 0.95], [-0.014, 0.95]);
}

export function drawDemo(ctx, w, h, time, lean = 0) {
  const p = (time % LOOP) / LOOP;
  const wide = Math.max(h, w * 0.45);
  let dx = 0;
  const layer = (depth) => (dx = lean * depth * w);
  const rect = (x, y, rw, rh, c) => {
    ctx.fillStyle = c;
    ctx.fillRect(x * w + dx, y * h, rw * w, rh * h);
  };

  layer(0);
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.8);
  ['#0b0524', '#2b0f63', '#6c2bb0', '#d957a8', '#ffb0a0'].forEach((c, i) => sky.addColorStop(i / 4, c));
  rect(0, 0, 1, 1, sky);
  for (let i = 0; i < 70; i++) {
    const r = wide * (i % 6 ? 0.0024 : 0.0045) * (0.6 + 0.4 * Math.sin(p * TAU + i * 1.7));
    const sx = ((i * 0.618) % 1) * w;
    const sy = ((i * 0.377) % 1) * h * 0.45;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(sx, sy - r * 2);
    ctx.lineTo(sx + r * 0.5, sy - r * 0.5);
    ctx.lineTo(sx + r * 2, sy);
    ctx.lineTo(sx + r * 0.5, sy + r * 0.5);
    ctx.lineTo(sx, sy + r * 2);
    ctx.lineTo(sx - r * 0.5, sy + r * 0.5);
    ctx.lineTo(sx - r * 2, sy);
    ctx.lineTo(sx - r * 0.5, sy - r * 0.5);
    ctx.fill();
  }
  const f = (p - 0.15) / 0.18;
  if (f > 0 && f < 1) {
    const hx = w * (0.55 - f * 0.4);
    const hy = h * (0.04 + f * 0.24);
    const tail = ctx.createLinearGradient(hx, hy, hx + w * 0.13, hy - h * 0.078);
    tail.addColorStop(0, `rgba(255,255,255,${1 - f * f})`);
    tail.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = tail;
    ctx.lineWidth = wide * 0.006;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx + w * 0.13, hy - h * 0.078);
    ctx.stroke();
  }

  layer(0.006);
  const mx = w * 0.7 + dx;
  const my = h * 0.3;
  const mr = wide * 0.16;
  [[1.5, 0.1], [1.25, 0.16]].forEach(([k, o]) => {
    ctx.fillStyle = `rgba(255,220,240,${o})`;
    ctx.beginPath();
    ctx.arc(mx, my, mr * k, 0, TAU);
    ctx.fill();
  });
  ctx.fillStyle = '#fff3e2';
  ctx.beginPath();
  ctx.arc(mx, my, mr, 0, TAU);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#ffd9dc';
  [[-0.4, -0.2, 0.22], [0.25, 0.3, 0.3], [0.35, -0.4, 0.14], [-0.2, 0.55, 0.16]].forEach(([cx, cy, r]) => {
    ctx.beginPath();
    ctx.arc(mx + cx * mr, my + cy * mr, r * mr, 0, TAU);
    ctx.fill();
  });
  ctx.restore();

  layer(0.012);
  const bob = Math.sin(p * TAU) * 0.004 * w;
  cloud(ctx, w * 0.08 + dx + bob, h * 0.7, wide * 0.2, '#ffd3e6', '#b861b8');
  cloud(ctx, w * 0.93 + dx + bob, h * 0.7, wide * 0.17, '#ffe0e4', '#cf6fb4');
  layer(0.018);
  cloud(ctx, w * 0.5 + dx - bob, h * 0.73, wide * 0.13, '#ffb9d6', '#9a4cae');

  layer(0.026);
  for (let i = -3; i < 44; i++) {
    const n = (i * 7919 + 9999) % 13;
    const top = 0.7 - n * 0.006 - (i % 9 === 0 ? 0.05 : 0);
    rect(i * 0.025, top, 0.026, 0.4, n % 2 ? '#3a1b6e' : '#331661');
    for (let k = 0; k < 3; k++) if ((i * 5 + k * 3 + 30) % 4 === 0) rect(i * 0.025 + 0.007, top + 0.012 + k * 0.018, 0.005, 0.008, '#ffd77a');
  }

  layer(0.04);
  const len = 1.05;
  const x = ((p + 0.55) % 1) * (1 + len) - len;
  const y = 0.672;
  for (let i = 0; i < 4; i++) {
    const cx = x + i * 0.265;
    rect(cx, y, 0.255, 0.09, '#fff7ff');
    rect(cx, y + 0.05, 0.255, 0.04, '#cdb4ee');
    rect(cx, y + 0.062, 0.255, 0.01, '#ff5f9e');
    rect(cx + 0.02, y + 0.09, 0.215, 0.012, '#0c0518');
    for (let k = 0; k < 4; k++) {
      rect(cx + 0.02 + k * 0.057, y + 0.014, 0.044, 0.034, '#ffc24f');
      rect(cx + 0.02 + k * 0.057, y + 0.014, 0.044, 0.014, '#ffe79a');
    }
  }
  rect(-0.1, 0.772, 1.2, 0.036, '#1d0c3d');
  rect(-0.1, 0.772, 1.2, 0.006, '#8b5bd0');
  for (let i = -1; i < 9; i++) rect(0.02 + i * 0.14, 0.8, 0.026, 0.2, '#1d0c3d');

  layer(0.06);
  const hill = (u) => 0.9 - 0.075 * Math.exp(-(((u - 0.24) / 0.2) ** 2)) + 0.05 * Math.max(0, u - 0.4);
  ctx.fillStyle = '#120629';
  ctx.beginPath();
  ctx.moveTo(-0.1 * w, h);
  for (let i = -20; i <= 220; i++) {
    const u = i / 200;
    const tip = i % 2 ? 0.016 + 0.012 * Math.abs(Math.sin(i * 1.9)) : 0;
    ctx.lineTo(u * w + dx + (i % 2 ? Math.sin(p * TAU * 2 + i * 0.35) * 0.0025 * w : 0), h * (hill(u) - tip));
  }
  ctx.lineTo(1.1 * w, h);
  ctx.fill();
  const px = 0.9 * w + dx;
  const u = wide * 0.01;
  ctx.fillStyle = '#120629';
  ctx.fillRect(px - u * 0.7, h * 0.1, u * 1.4, h * 0.9);
  ctx.fillRect(px - u * 7, h * 0.17, u * 14, u);
  ctx.fillRect(px - u * 5, h * 0.235, u * 10, u);
  ctx.fillRect(px + u * 1.6, h * 0.29, u * 2.6, u * 5);
  ctx.strokeStyle = '#120629';
  ctx.lineWidth = Math.max(1, wide * 0.0028);
  [[-6.5, 0.17, 0.02], [6.5, 0.17, 0.05], [-4.5, 0.235, 0.12]].forEach(([o, py, end]) => {
    ctx.beginPath();
    ctx.moveTo(px + o * u, h * py);
    ctx.quadraticCurveTo(px * 0.45, h * (py + 0.16), -0.1 * w, h * end);
    ctx.moveTo(px + o * u, h * py);
    ctx.quadraticCurveTo(px + w * 0.1, h * (py + 0.06), px + w * 0.25, h * (py + 0.04));
    ctx.stroke();
  });
  girl(ctx, 0.27 * w + dx, h * (hill(0.27) + 0.004), h * 0.5, p);
  for (let i = 0; i < 16; i++) {
    const q = (p + i * 0.137) % 1;
    const qx = (1.1 - q * 1.2 + Math.sin(i * 3.3) * 0.1) * w;
    const qy = (((i * 0.29) % 0.8) + q * 0.3 + Math.sin(q * TAU * 2 + i) * 0.02) * h;
    ctx.save();
    ctx.translate(qx, qy);
    ctx.rotate(q * TAU * 2 + i);
    ctx.fillStyle = i % 3 ? '#ff9ec8' : '#ffd3e6';
    ctx.beginPath();
    ctx.ellipse(0, 0, wide * 0.008, wide * 0.004, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

export class DemoSource {
  constructor() {
    this.kind = 'demo';
    this.animated = true;
    this.width = 960;
    this.height = 960;
    this.duration = 4;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.ctx = this.canvas.getContext('2d');
  }

  async renderAt(time) {
    drawDemo(this.ctx, this.width, this.height, time);
    return this.canvas;
  }

  async *iterate(start, end, fps) {
    const n = Math.max(1, Math.round((end - start) * fps));
    for (let i = 0; i < n; i++) {
      drawDemo(this.ctx, this.width, this.height, start + i / fps);
      yield { drawable: this.canvas, delay: 1000 / fps };
    }
  }

  async fork() {
    return new DemoSource();
  }

  dispose() {}
}
