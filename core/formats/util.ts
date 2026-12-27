// Reading binary files without trusting them: every read outside the data gives 0 or an empty text instead of an error.
import type { Fact, Where } from '../model.ts';

export class Bytes {
  b: Uint8Array;
  v: DataView;
  constructor(b: Uint8Array) {
    this.b = b;
    this.v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }
  get length() {
    return this.b.length;
  }
  u8 = (o: number) => this.b[o] ?? 0;
  u16 = (o: number, le = false) => (o >= 0 && o + 2 <= this.b.length ? this.v.getUint16(o, le) : 0);
  u32 = (o: number, le = false) => (o >= 0 && o + 4 <= this.b.length ? this.v.getUint32(o, le) : 0);
  u64 = (o: number) => this.u32(o) * 2 ** 32 + this.u32(o + 4);
  sub = (o: number, n: number) => this.b.subarray(Math.max(0, o), Math.max(0, Math.min(this.b.length, o + n)));
  ascii = (o: number, n: number) => latin1(this.sub(o, n));
}
export const latin1 = (b: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
};
const strict = new TextDecoder('utf-8', { fatal: true });
/** UTF-8, or the old encodings that Chinese and Western programs leave in tags. */
export function text(b: Uint8Array): string {
  try {
    return clean(strict.decode(b));
  } catch {
    const gb = new TextDecoder('gb18030').decode(b);
    // Real Chinese text gives common characters; Western text read as GB gives rare ones or errors
    const cjk = (gb.match(/[\u4e00-\u9fff]/g) ?? []).length;
    const odd = (gb.match(/[\uFFFD\u0080-\u00ff\u3400-\u4dbf\ue000-\uf8ff]/g) ?? []).length;
    return clean(cjk > 1 && odd === 0 ? gb : new TextDecoder('windows-1252').decode(b));
  }
}
export const utf16 = (b: Uint8Array, le: boolean) => clean(new TextDecoder(le ? 'utf-16le' : 'utf-16be').decode(b.subarray(0, b.length & ~1)));
export const clean = (s: string) => s.replace(/\u0000+$/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]+/g, ' ').trim();

/** Collects facts, without empty ones and repeats. */
export class Facts {
  list: Fact[] = [];
  where: Where;
  constructor(where: Where = 'file') {
    this.where = where;
  }
  add(key: Fact['key'], value: string | undefined | null, from: string) {
    const v = clean(value ?? '').slice(0, 1500);
    if (!v || /^(unknown|none|n\/a|untitled|null|undefined|0)$/i.test(v)) return;
    if (!this.list.some((f) => f.key === key && f.value === v)) this.list.push({ key, value: v, where: this.where, from });
  }
}
