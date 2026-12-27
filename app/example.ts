// An invented game to try things out: small files that carry typical descriptions. All of them are made here; nothing belongs to anybody.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { dirname, join } from 'node:path';
import { LEDGER, type Lang } from '../core/model.ts';

const u32 = (n: number, le = false) => { const b = Buffer.alloc(4); le ? b.writeUInt32LE(n >>> 0) : b.writeUInt32BE(n >>> 0); return b; };
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16BE(n & 0xffff); return b; };
const S = (s: string) => Buffer.from(s, 'latin1');

/** A small picture: stripes of two colours, with text fields. */
export function png(w: number, h: number, a: [number, number, number], b: [number, number, number], texts: Record<string, string> = {}): Buffer {
  const rows = Buffer.concat(Array.from({ length: h }, (_, y) => Buffer.from([0, ...Array.from({ length: w }, (_, x) => ((x + y) >> 4) % 2 ? a : b).flat()])));
  const chunk = (t: string, d: Buffer) => { const body = Buffer.concat([S(t), d]); return Buffer.concat([u32(d.length), body, u32(crc32(body))]); };
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', Buffer.concat([u32(w), u32(h), Buffer.from([8, 2, 0, 0, 0])])), ...Object.entries(texts).map(([k, v]) => chunk('iTXt', Buffer.concat([S(k), Buffer.from([0, 0, 0, 0, 0]), Buffer.from(v, 'utf8')]))), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
/** A short tone with descriptions. */
export function wav(seconds: number, hz: number, info: Record<string, string> = {}): Buffer {
  const n = Math.floor(8000 * seconds);
  const data = Buffer.from(Array.from({ length: n }, (_, i) => 128 + Math.round(50 * Math.sin((2 * Math.PI * hz * i) / 8000) * (1 - i / n))));
  const chunk = (t: string, d: Buffer) => Buffer.concat([S(t), u32(d.length, true), d, Buffer.alloc(d.length & 1)]);
  const list = Buffer.concat([S('INFO'), ...Object.entries(info).map(([k, v]) => chunk(k, Buffer.concat([Buffer.from(v, 'utf8'), Buffer.from([0])])))]);
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0), fmt.writeUInt16LE(1, 2), fmt.writeUInt32LE(8000, 4), fmt.writeUInt32LE(8000, 8), fmt.writeUInt16LE(1, 12), fmt.writeUInt16LE(8, 14);
  const body = Buffer.concat([S('WAVE'), chunk('fmt ', fmt), chunk('data', data), ...(Object.keys(info).length ? [chunk('LIST', list)] : [])]);
  return Buffer.concat([S('RIFF'), u32(body.length, true), body]);
}
/** The naming part of a font, without any letters. */
export function font(names: Record<number, string>, fsType: number): Buffer {
  const e = Object.entries(names).map(([id, s]) => ({ id: Number(id), b: Buffer.from(s, 'utf16le').swap16() }));
  let at = 0;
  const name = Buffer.concat([u16(0), u16(e.length), u16(6 + e.length * 12), ...e.map((x) => { const r = Buffer.concat([u16(3), u16(1), u16(0x409), u16(x.id), u16(x.b.length), u16(at)]); at += x.b.length; return r; }), ...e.map((x) => x.b)]);
  const os2 = Buffer.alloc(96);
  os2.writeUInt16BE(4, 0), os2.writeUInt16BE(fsType, 8);
  const tables: [string, Buffer][] = [['OS/2', os2], ['name', name]];
  let o = 12 + tables.length * 16;
  const dir = tables.map(([t, b]) => { const r = Buffer.concat([S(t), u32(0), u32(o), u32(b.length)]); o += (b.length + 3) & ~3; return r; });
  return Buffer.concat([u32(0x10000), u16(tables.length), u16(0), u16(0), u16(0), ...dir, ...tables.map(([, b]) => Buffer.concat([b, Buffer.alloc((4 - (b.length & 3)) & 3)]))]);
}
export function glb(asset: object): Buffer {
  let j = Buffer.from(JSON.stringify({ asset: { version: '2.0', ...asset } }), 'utf8');
  j = Buffer.concat([j, Buffer.alloc((4 - (j.length & 3)) & 3, 0x20)]);
  return Buffer.concat([S('glTF'), u32(2, true), u32(20 + j.length, true), u32(j.length, true), S('JSON'), j]);
}

export function makeExample(root: string, lang: Lang): string {
  // Only ever replaces the example that was made here before
  if (existsSync(join(root, '.rightsmith-example'))) rmSync(root, { recursive: true, force: true });
  const put = (p: string, b: Buffer | string) => { const f = join(root, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, b); };
  put('.rightsmith-example', '');
  put('package.json', JSON.stringify({ name: 'paper-lantern', version: '0.1.0', private: true }, null, 2));
  put('index.html', '<!doctype html><title>Paper Lantern</title>\n<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Serif+SC">\n<script src="src/tween.min.js"></script>\n');
  put('src/tween.min.js', '/*! tinytween v1.4.0 | (c) 2024 Example Author | MIT License */\n(()=>{})();\n');
  put('assets/art/hero.png', png(160, 160, [214, 92, 60], [246, 214, 160]));
  put('assets/art/lantern.png', png(160, 160, [196, 60, 48], [250, 230, 190], { Author: 'Mika Example', Copyright: 'Mika Example' }));
  put('assets/art/background-forest.png', png(256, 144, [44, 92, 74], [120, 160, 120], { parameters: 'misty forest, paper cut style\nSteps: 28, Sampler: DPM++ 2M, CFG scale: 6, Seed: 1187, Size: 1024x576, Model: sdxl-base-1.0' }));
  put('assets/art/shutterstock_184467.png', png(200, 130, [90, 100, 120], [190, 196, 206]));
  put('assets/music/village.wav', wav(1.4, 330, { INAM: 'Village Morning', IART: 'Sam Example', ICOP: 'CC BY 4.0 https://creativecommons.org/licenses/by/4.0/' }));
  put('assets/music/battle.wav', wav(1.2, 196, { INAM: 'Red Drums', IART: 'Noa Example', ICOP: '© Noa Example, CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/' }));
  put('assets/models/stool.glb', glb({ generator: 'Sketchfab-12.66.0', extras: { author: 'Ren Example (https://sketchfab.com/example)', license: 'CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)', source: 'https://sketchfab.com/3d-models/example', title: 'Wooden Stool' } }));
  put('assets/fonts/msyh.ttf', font({ 0: '© Example data. No real font.', 1: 'Microsoft YaHei', 4: 'Microsoft YaHei', 8: 'Example' }, 8));
  put('assets/fonts/Lantern-Regular.ttf', font({ 0: 'Copyright 2024 The Lantern Font Authors (https://example.org/lantern)', 1: 'Lantern Sans', 4: 'Lantern Sans', 9: 'Example Designer', 13: 'This Font Software is licensed under the SIL Open Font License, Version 1.1.', 14: 'https://openfontlicense.org' }, 0));
  put(LEDGER, `${JSON.stringify({ rightsmith: 1, game: { name: lang === 'zh' ? '纸灯笼（示例）' : 'Paper Lantern (example)', commercial: true, openSource: false, own: [] } }, null, 2)}\n`);
  return root;
}
