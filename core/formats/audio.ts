// Sound and video: tags of MP3, WAV, AIFF, OGG, Opus, FLAC, M4A, MP4, MOV, WebM and tracker modules.
import { Bytes, Facts, latin1, text, utf16 } from './util.ts';
import { aiTool, chinaLabel, noteTool } from './ai.ts';
import { readC2pa, readXmp } from './xmp.ts';

/** Fields that mean the same in every format. */
function tag(f: Facts, key: string, value: string, from: string) {
  const k = key.toLowerCase();
  if (!value) return;
  if (k === 'aigc') return chinaLabel(f, value, from);
  if (/^(artist|author|composer|performer|albumartist|album_artist|creator)$/.test(k)) f.add('author', value, from);
  else if (/^(copyright|rights)$/.test(k)) f.add('copyright', value, from);
  else if (/^(license|licence)$/.test(k)) f.add(/^https?:/.test(value) ? 'licenseUrl' : 'license', value, from);
  else if (/^(title)$/.test(k)) f.add('title', value, from);
  else if (/^(contact|url|website|www|purl|source|wwwaudiofile|wwwartist|wwwaudiosource)$/.test(k)) f.add('source', value, from);
  else if (/^(encoder|encoded_by|encodedby|software|tool)$/.test(k)) noteTool(f, value, from);
  else if (/^(comment|description|publisher|organization|album|synopsis)$/.test(k)) f.add('comment', value, from);
  // Generators name themselves in any field
  if (!/^(title|album)$/.test(k)) {
    const ai = aiTool(value);
    if (ai && /made with|generated|created (by|with)|^(suno|udio|elevenlabs)/i.test(value)) f.add('ai', ai, from);
  }
}

export function readAudio(b: Uint8Array, f: Facts): boolean {
  const d = new Bytes(b);
  const m4 = d.ascii(0, 4);
  if (d.ascii(0, 3) === 'ID3') return id3(d, 0, f), id3v1(d, f), true;
  if (m4 === 'RIFF' || m4 === 'RF64') return riff(d, f), true;
  if (m4 === 'FORM') return aiff(d, f), true;
  if (m4 === 'OggS') return ogg(d, f), true;
  if (m4 === 'fLaC') return flac(d, f), true;
  if (d.ascii(4, 4) === 'ftyp' || d.ascii(4, 4) === 'moov' || d.ascii(4, 4) === 'wide' || d.ascii(4, 4) === 'mdat') return mp4(d, f), true;
  if (d.u32(0) === 0x1a45dfa3) return true; // Matroska, WebM
  if (d.u8(0) === 0xff && (d.u8(1) & 0xe0) === 0xe0) return id3v1(d, f), true;
  if (d.ascii(0, 17) === 'Extended Module: ') return f.add('title', d.ascii(17, 20), 'XM name'), f.add('tool', d.ascii(38, 20), 'XM tracker'), true;
  if (m4 === 'IMPM') return f.add('title', d.ascii(4, 26), 'IT name'), true;
  if (d.ascii(44, 4) === 'SCRM') return f.add('title', d.ascii(0, 28), 'S3M name'), true;
  if (/^(M\.K\.|4CHN|6CHN|8CHN|FLT4)$/.test(d.ascii(1080, 4))) return f.add('title', d.ascii(0, 20), 'MOD name'), true;
  if (m4 === 'MThd') {
    midi(d, f);
    return true;
  }
  return false;
}

const ID3: Record<string, string> = { TPE1: 'artist', TPE2: 'albumartist', TCOM: 'composer', TCOP: 'copyright', TIT2: 'title', TALB: 'album', TENC: 'encodedby', TSSE: 'encoder', TPUB: 'publisher', TP1: 'artist', TT2: 'title', TCR: 'copyright', TEN: 'encodedby', TAL: 'album' };
function id3(d: Bytes, at: number, f: Facts) {
  const ver = d.u8(at + 3);
  const safe = (o: number) => (d.u8(o) << 21) | (d.u8(o + 1) << 14) | (d.u8(o + 2) << 7) | d.u8(o + 3);
  const end = Math.min(d.length, at + 10 + safe(at + 6));
  let o = at + 10;
  if (d.u8(at + 5) & 0x40) o += ver === 4 ? safe(o) : 4 + d.u32(o);
  const dec = (b: Uint8Array): string => {
    const enc = b[0];
    const s = b.subarray(1);
    if (enc === 1) return utf16(s[0] === 0xff || s[0] === 0xfe ? s.subarray(2) : s, s[0] !== 0xfe);
    if (enc === 2) return utf16(s, false);
    return text(s);
  };
  while (o + 10 < end) {
    const v2 = ver === 2;
    const id = d.ascii(o, v2 ? 3 : 4);
    if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
    const n = v2 ? (d.u8(o + 3) << 16) | (d.u8(o + 4) << 8) | d.u8(o + 5) : ver === 4 ? safe(o + 4) : d.u32(o + 4);
    const body = d.sub(o + (v2 ? 6 : 10), Math.min(n, 5_000_000));
    if (ID3[id]) tag(f, ID3[id], dec(body).replace(/\0/g, ' / '), `ID3 ${id}`);
    else if (id[0] === 'W' && id !== 'WXXX') {
      const u = latin1(body).split('\0')[0];
      if (id === 'WCOP') f.add('licenseUrl', u, 'ID3 WCOP');
      else f.add('source', u, `ID3 ${id}`);
    } else if (id === 'WXXX') f.add('source', latin1(body.subarray(1)).split('\0').filter((x) => /^https?:/.test(x)).join(' '), 'ID3 WXXX');
    else if (id === 'TXXX') {
      const s = split(body, dec);
      tag(f, s[0], s[1], `ID3 ${s[0]}`);
    } else if (id === 'COMM' || id === 'COM' || id === 'USER') {
      const c = split(Uint8Array.from([body[0], ...body.subarray(4)]), dec);
      const v = c[1] || c[0];
      if (!/^(iTun|eng?$)/.test(c[0]) && !/^[0-9A-F ]{40,}$/.test(v)) tag(f, id === 'USER' ? 'license' : 'comment', v, `ID3 ${id}`);
    } else if (id === 'GEOB') readC2pa(body, f);
    else if (id === 'PRIV' && latin1(body.subarray(0, 3)) === 'XMP') readXmp(text(body.subarray(4)), f);
    o += (v2 ? 6 : 10) + n;
    if (n <= 0) break;
  }
}
/** Two texts in one frame. */
function split(b: Uint8Array, dec: (b: Uint8Array) => string): [string, string] {
  const wide = b[0] === 1 || b[0] === 2;
  let i = 1;
  if (wide) while (i + 1 < b.length && (b[i] || b[i + 1])) i += 2;
  else while (i < b.length && b[i]) i++;
  return [dec(b.subarray(0, i)), dec(Uint8Array.from([b[0], ...b.subarray(i + (wide ? 2 : 1))]))];
}
function id3v1(d: Bytes, f: Facts) {
  const o = d.length - 128;
  if (o < 0 || d.ascii(o, 3) !== 'TAG') return;
  const s = (a: number, n: number) => text(d.sub(o + a, n)).replace(/\0.*$/s, '').trim();
  const has = (k: string) => f.list.some((x) => x.key === k);
  if (!has('title')) f.add('title', s(3, 30), 'ID3v1');
  if (!has('author')) f.add('author', s(33, 30), 'ID3v1');
  if (!has('comment')) f.add('comment', s(97, 28), 'ID3v1');
}

function riff(d: Bytes, f: Facts) {
  const INFO: Record<string, string> = { IART: 'artist', ICOP: 'copyright', INAM: 'title', ICMT: 'comment', ISFT: 'software', IENG: 'comment' };
  const list = (o: number, end: number) => {
    while (o + 8 <= Math.min(end, d.length)) {
      const id = d.ascii(o, 4);
      const n = d.u32(o + 4, true);
      const body = d.sub(o + 8, Math.min(n, 5_000_000));
      if (id === 'LIST' && d.ascii(o + 8, 4) === 'INFO') list(o + 12, o + 8 + n);
      else if (INFO[id]) tag(f, INFO[id], text(body), `WAV ${id}`);
      else if (id === 'AIGC') chinaLabel(f, text(body), 'WAV AIGC');
      else if (id === 'bext') {
        tag(f, 'comment', text(body.subarray(0, 256)).replace(/\0[\s\S]*$/, ''), 'WAV bext description');
        tag(f, 'artist', text(body.subarray(256, 288)).replace(/\0[\s\S]*$/, ''), 'WAV bext originator');
      } else if (id === 'id3 ' || id === 'ID3 ') id3(new Bytes(body), 0, f);
      else if (id === '_PMX') readXmp(text(body), f);
      else if (id === 'C2PA') readC2pa(body, f);
      if (!/^[ -~]{4}$/.test(id)) break;
      o += 8 + n + (n & 1);
    }
  };
  list(12, d.length);
}
function aiff(d: Bytes, f: Facts) {
  for (let o = 12; o + 8 <= d.length; ) {
    const id = d.ascii(o, 4);
    const n = d.u32(o + 4);
    const v = () => text(d.sub(o + 8, Math.min(n, 100_000)));
    if (id === 'AUTH') tag(f, 'artist', v(), 'AIFF AUTH');
    if (id === '(c) ') tag(f, 'copyright', v(), 'AIFF (c)');
    if (id === 'NAME') tag(f, 'title', v(), 'AIFF NAME');
    if (id === 'ANNO') tag(f, 'comment', v(), 'AIFF ANNO');
    if (id === 'ID3 ') id3(new Bytes(d.sub(o + 8, n)), 0, f);
    o += 8 + n + (n & 1);
  }
}

function vorbis(b: Uint8Array, f: Facts, name: string) {
  const d = new Bytes(b);
  let o = 4 + d.u32(0, true);
  const n = Math.min(d.u32(o, true), 2000);
  o += 4;
  for (let i = 0; i < n && o + 4 <= d.length; i++) {
    const len = d.u32(o, true);
    const s = text(d.sub(o + 4, Math.min(len, 200_000)));
    const at = s.indexOf('=');
    if (at > 0 && !/^METADATA_BLOCK_PICTURE/i.test(s)) tag(f, s.slice(0, at), s.slice(at + 1), `${name} ${s.slice(0, at)}`);
    o += 4 + len;
  }
}
function ogg(d: Bytes, f: Facts) {
  // The comment is the second packet; it may run over several pages
  const parts: number[] = [];
  let packet = 0;
  for (let o = 0; o + 27 <= d.length && d.ascii(o, 4) === 'OggS' && packet < 2; ) {
    const n = d.u8(o + 26);
    let at = o + 27 + n;
    for (let i = 0; i < n && packet < 2; i++) {
      const len = d.u8(o + 27 + i);
      if (packet === 1 && parts.length < 3_000_000) for (const v of d.sub(at, len)) parts.push(v);
      at += len;
      if (len < 255) packet++;
    }
    if (packet < 2 && at <= o) break;
    o = at;
  }
  const b = Uint8Array.from(parts);
  const head = latin1(b.subarray(0, 8));
  if (head === 'OpusTags') vorbis(b.subarray(8), f, 'Opus');
  else if (head.slice(1, 7) === 'vorbis') vorbis(b.subarray(7), f, 'Vorbis');
}
function flac(d: Bytes, f: Facts) {
  for (let o = 4; o + 4 <= d.length; ) {
    const h = d.u8(o);
    const n = (d.u8(o + 1) << 16) | (d.u8(o + 2) << 8) | d.u8(o + 3);
    if ((h & 127) === 4) vorbis(d.sub(o + 4, n), f, 'FLAC');
    o += 4 + n;
    if (h & 128) break;
  }
}

function mp4(d: Bytes, f: Facts) {
  const NAMES: Record<string, string> = { '\xa9ART': 'artist', '\xa9nam': 'title', cprt: 'copyright', '\xa9too': 'encoder', '\xa9cmt': 'comment', '\xa9wrt': 'composer', desc: 'description', '\xa9cpy': 'copyright', '\xa9swr': 'software', '\xa9alb': 'album' };
  let keys: string[] = [];
  const walk = (o: number, end: number, depth: number, path: string) => {
    let guard = 0;
    while (o + 8 <= Math.min(end, d.length) && guard++ < 5000) {
      let n = d.u32(o);
      const type = d.ascii(o + 4, 4);
      let head = 8;
      if (n === 1) (n = d.u64(o + 8)), (head = 16);
      if (n === 0) n = end - o;
      if (n < head) break;
      const from = o + head;
      const to = o + n;
      if (/^(moov|udta|trak|mdia)$/.test(type) && depth < 6) walk(from, to, depth + 1, type);
      else if (type === 'meta') walk(from + (d.ascii(from + 4, 4) === 'hdlr' ? 0 : 4), to, depth + 1, 'meta');
      else if (type === 'keys') {
        keys = [];
        for (let p = from + 8, i = 0; i < Math.min(d.u32(from + 4), 500) && p + 8 <= to; i++) {
          const len = d.u32(p);
          if (len < 8) break;
          keys.push(d.ascii(p + 8, len - 8).replace(/^com\.apple\.quicktime\./, ''));
          p += len;
        }
      } else if (type === 'ilst') walk(from, to, depth + 1, 'ilst');
      else if (type === 'uuid' && d.u32(from) === 0xbe7acfcb) readXmp(text(d.sub(from + 16, Math.min(to - from, 3_000_000))), f);
      else if (type === 'uuid') readC2pa(d.sub(from, Math.min(to - from, 8_000_000)), f);
      else if (path === 'ilst') {
        const key = keys[d.u32(o + 4) - 1] ?? NAMES[type];
        const own = type === '----' ? latin1(d.sub(from, to - from)).match(/name[\s\S]{4}([\w .-]+)[\s\S]{4}data/)?.[1] : undefined;
        const s = latin1(d.sub(from, Math.min(to - from, 400))).indexOf('data');
        if ((key || own) && s >= 0) tag(f, key ?? own!, text(d.sub(from + s + 12, Math.min(to - from - s - 12, 100_000))), `MP4 ${(key ?? own)!}`);
      } else if (path === 'udta' && NAMES[type]) {
        // QuickTime: length, language, text; 3GPP: version, language, text
        const b = d.sub(from, Math.min(to - from, 100_000));
        tag(f, NAMES[type], text(b.subarray(type === 'cprt' ? 6 : 4)), `MP4 ${NAMES[type]}`);
      }
      o = to;
    }
  };
  walk(0, d.length, 0, '');
}

function midi(d: Bytes, f: Facts) {
  // Text events of the first track: 01 text, 02 copyright, 03 name
  for (let o = 22; o < Math.min(d.length, 6000); o++) {
    if (d.u8(o) !== 0xff) continue;
    const t = d.u8(o + 1);
    const n = d.u8(o + 2);
    if ((t === 2 || t === 3 || t === 1) && n && n < 128) f.add(t === 2 ? 'copyright' : t === 3 ? 'title' : 'comment', text(d.sub(o + 3, n)), 'MIDI text');
  }
}
