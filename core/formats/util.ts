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
/**
 * Whether bytes that are no UTF-8 are Chinese (GB18030) rather than Western European (Windows-1252).
 * Chinese characters are pairs of high bytes, often several in a row; in European words a high byte mostly stands alone among ASCII letters.
 */
export function looksChinese(b: Uint8Array): boolean {
  const letter = (c: number | undefined) => c !== undefined && ((c >= 65 && c <= 90) || (c >= 97 && c <= 122));
  let chinese = 0;
  let western = 0;
  const n = Math.min(b.length, 200_000);
  for (let i = 0; i < n; i++) {
    if (b[i] < 0x80) continue;
    let j = i;
    while (j < b.length && b[j] >= 0x80) j++;
    const [x, y] = [b[i], b[i + 1]];
    const before = letter(b[i - 1]);
    const after = letter(b[j]);
    // Three and more in a row do not occur in European words
    if (j - i > 2) chinese += (j - i) >> 1;
    // One alone: é. Before a sign such as _ it may also be the first half of a rare Chinese character
    else if (j - i === 1) western += b[j] >= 0x40 && b[j] <= 0x7e && !after ? 0 : 1;
    // Two accented letters inside a word, a doubled one at its end, "¡Él" or "©Åse": HÄÄT, SÄÄ
    else if ((before && after) || ((before || after) && x === y) || (x === 0xa1 && after && [0xc1, 0xc9, 0xcd, 0xd3, 0xda].includes(y)) || (x === 0xa9 && after && y >= 0xc0)) western++;
    // Punctuation, Greek and the 3755 common characters
    else if (y >= 0xa1 && ((x >= 0xa1 && x <= 0xa9) || (x >= 0xb0 && x <= 0xd7))) chinese++;
    // Rare characters next to a letter look like two accented letters: pää
    else if (before || after) western++;
    else chinese++;
    i = j;
  }
  // A tie speaks for Chinese: a column of European words gives far more single letters
  return chinese > 0 && chinese >= western && !new TextDecoder('gb18030').decode(b.subarray(0, n)).slice(0, -2).includes('\ufffd');
}

/** How many bytes at the end begin a UTF-8 character without finishing it. */
function unfinished(b: Uint8Array): number {
  for (let k = 1; k <= 3 && k <= b.length; k++) {
    const c = b[b.length - k];
    if (c >= 0x80 && c < 0xc0) continue;
    return k < (c >= 0xf0 ? 4 : c >= 0xe0 ? 3 : c >= 0xc2 ? 2 : 1) ? k : 0;
  }
  return 0;
}
/** UTF-8, or the old encodings that Chinese and Western programs leave in tags. */
export function text(b: Uint8Array): string {
  try {
    return clean(strict.decode(b));
  } catch {
    // Fields of fixed length and the first part of a long file may end in the middle of a character
    const cut = b.length - unfinished(b);
    if (cut < b.length) {
      try {
        const s = strict.decode(b.subarray(0, cut));
        // One such character may be chance: two Chinese characters in GB18030 can look like one and a half here
        if (/[^\x00-\x7f][^]*[^\x00-\x7f]/.test(s)) return clean(s);
      } catch {
        // Not UTF-8 either
      }
    }
    return clean(new TextDecoder(looksChinese(b) ? 'gb18030' : 'windows-1252').decode(b));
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
