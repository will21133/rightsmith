// Draws the 1024×1024 app icon (PNG) without any graphics library:
// a sheet of paper with a tick on a blue rounded square.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const N = 1024, SS = 3;
const px = new Uint8Array(N * N * 4);
const inRound = (x, y, x0, y0, x1, y1, r) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r), cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const seg = (x, y, x0, y0, x1, y1) => {
  const dx = x1 - x0, dy = y1 - y0;
  const t = Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - x0 - t * dx, y - y0 - t * dy);
};
const COLORS = { bg: [40, 69, 122], paper: [244, 241, 232], fold: [190, 199, 216], tick: [194, 86, 44] };
const at = (x, y) => {
  if (Math.min(seg(x, y, 398, 566, 486, 654), seg(x, y, 486, 654, 646, 478)) < 38) return 'tick';
  if (x < 304 || x > 728 || y < 254 || y > 770) return 'bg';
  // The folded corner: cut off above the diagonal, darker below it
  if (x - 584 > y - 254) return 'bg';
  return x > 584 && y < 398 ? 'fold' : 'paper';
};
for (let y = 0; y < N; y++)
  for (let x = 0; x < N; x++) {
    let n = 0;
    const sum = [0, 0, 0];
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const X = x + (sx + 0.5) / SS, Y = y + (sy + 0.5) / SS;
      if (!inRound(X, Y, 100, 100, 924, 924, 190)) continue;
      n++;
      COLORS[at(X, Y)].forEach((c, i) => (sum[i] += c));
    }
    if (n) px.set([...sum.map((c) => Math.round(c / n)), Math.round((255 * n) / (SS * SS))], (y * N + x) * 4);
  }
const crc = (buf) => { let c, tb = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tb[n] = c >>> 0; } let r = 0xffffffff; for (const b of buf) r = tb[(r ^ b) & 0xff] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const raw = Buffer.alloc(N * (N * 4 + 1));
for (let y = 0; y < N; y++) { raw[y * (N * 4 + 1)] = 0; Buffer.from(px.buffer, y * N * 4, N * 4).copy(raw, y * (N * 4 + 1) + 1); }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
writeFileSync(process.argv[2] ?? 'icon.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
