// Fonts: TTF, OTF, TTC, WOFF, WOFF2. Every font carries its maker, its licence and its embedding permission.
import { brotliDecompressSync, inflateSync } from 'node:zlib';
import { Bytes, Facts, text, utf16 } from './util.ts';

export interface FontInfo {
  family: string;
  full: string;
  glyphs: number;
  /** fsType of the OS/2 table; null: not found */
  embedding: number | null;
}
const W2 = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];

function tables(d: Bytes): Map<string, Uint8Array> | null {
  const out = new Map<string, Uint8Array>();
  const sig = d.ascii(0, 4);
  if (sig === 'wOFF') {
    for (let i = 0; i < Math.min(d.u16(12), 200); i++) {
      const o = 44 + i * 20;
      const [at, comp, orig] = [d.u32(o + 4), d.u32(o + 8), d.u32(o + 12)];
      const raw = d.sub(at, comp);
      const name = d.ascii(o, 4);
      if (!['name', 'OS/2', 'maxp'].includes(name)) continue;
      try {
        out.set(name, comp < orig ? inflateSync(raw, { maxOutputLength: 50_000_000 }) : raw);
      } catch {
        /* damaged table */
      }
    }
    return out;
  }
  if (sig === 'wOF2') {
    let o = 48;
    const num = Math.min(d.u16(12), 200);
    const b128 = () => {
      let v = 0;
      for (let i = 0; i < 5; i++) {
        const c = d.u8(o++);
        v = v * 128 + (c & 127);
        if (!(c & 128)) break;
      }
      return v;
    };
    const dir: { tag: string; len: number }[] = [];
    for (let i = 0; i < num; i++) {
      const flag = d.u8(o++);
      let tag = W2[flag & 63];
      if ((flag & 63) === 63) (tag = d.ascii(o, 4)), (o += 4);
      const orig = b128();
      const changed = tag === 'glyf' || tag === 'loca' ? flag >> 6 !== 3 : flag >> 6 !== 0;
      dir.push({ tag, len: changed ? b128() : orig });
    }
    // Collections have a further directory before the data
    if (d.u32(4) === 0x74746366) return out;
    let raw: Uint8Array;
    try {
      raw = brotliDecompressSync(d.sub(o, d.u32(20)), { maxOutputLength: 200_000_000 });
    } catch {
      return null;
    }
    let at = 0;
    for (const t of dir) {
      if (['name', 'OS/2', 'maxp'].includes(t.tag)) out.set(t.tag, raw.subarray(at, at + t.len));
      at += t.len;
    }
    return out;
  }
  const base = sig === 'ttcf' ? d.u32(12) : 0;
  const v = d.ascii(base, 4);
  if (v !== 'OTTO' && v !== 'true' && v !== 'typ1' && d.u32(base) !== 0x10000) return null;
  for (let i = 0; i < Math.min(d.u16(base + 4), 200); i++) {
    const o = base + 12 + i * 16;
    out.set(d.ascii(o, 4), d.sub(d.u32(o + 8), d.u32(o + 12)));
  }
  return out;
}

export function readFont(b: Uint8Array, f: Facts): FontInfo | null {
  const t = tables(new Bytes(b));
  if (!t) return null;
  const names = new Map<number, { s: string; rank: number }>();
  const nt = t.get('name');
  if (nt) {
    const n = new Bytes(nt);
    const store = n.u16(4);
    for (let i = 0; i < Math.min(n.u16(2), 3000); i++) {
      const o = 6 + i * 12;
      const [plat, lang, id, len, at] = [n.u16(o), n.u16(o + 4), n.u16(o + 6), n.u16(o + 8), n.u16(o + 10)];
      const raw = n.sub(store + at, len);
      const s = plat === 1 ? text(raw) : utf16(raw, false);
      // English names first: they are the ones that can be compared
      const rank = plat === 3 && lang === 0x409 ? 3 : plat === 0 ? 2 : plat === 1 && lang === 0 ? 1 : 0;
      const old = names.get(id);
      if (s && (!old || rank > old.rank)) names.set(id, { s, rank });
    }
  }
  const g = (id: number) => names.get(id)?.s ?? '';
  f.add('copyright', g(0), 'font copyright');
  f.add('vendor', g(8), 'font manufacturer');
  f.add('author', g(9), 'font designer');
  f.add('license', g(13), 'font licence');
  f.add('licenseUrl', g(14), 'font licence address');
  f.add('source', g(11) || g(12), 'font website');
  f.add('comment', g(7), 'font trademark');
  const os2 = t.get('OS/2');
  const type = os2 && os2.length >= 10 ? new Bytes(os2).u16(8) : null;
  if (type !== null) {
    const level = type & 2 ? 'restricted: no embedding without permission' : type & 4 ? 'preview and print only' : type & 8 ? 'editable documents' : 'installable';
    f.add('embedding', `${level}${type & 0x100 ? ', no subsetting' : ''}${type & 0x200 ? ', bitmaps only' : ''} (fsType ${type})`, 'font OS/2');
  }
  return { family: g(16) || g(1), full: g(4), glyphs: t.has('maxp') ? new Bytes(t.get('maxp')!).u16(4) : 0, embedding: type };
}
