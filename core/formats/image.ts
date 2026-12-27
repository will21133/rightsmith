// Pictures: PNG, JPEG, WebP, GIF, SVG, PSD, TIFF, BMP, TGA, DDS, HEIF. Only their descriptions are read, not the pixels.
import { inflateSync } from 'node:zlib';
import { Bytes, Facts, latin1, text } from './util.ts';
import { chinaLabel, noteTool } from './ai.ts';
import { prompt, readC2pa, readExif, readIptc, readXmp } from './xmp.ts';

const KEYS: Record<string, Parameters<Facts['add']>[0]> = { author: 'author', artist: 'author', copyright: 'copyright', license: 'license', source: 'source', title: 'title', comment: 'comment', description: 'comment' };

export function readImage(b: Uint8Array, ext: string, f: Facts): boolean {
  const d = new Bytes(b);
  if (d.u32(0) === 0x89504e47) return png(d, f), true;
  if (d.u16(0) === 0xffd8) return jpeg(d, f), true;
  if (d.ascii(0, 4) === 'RIFF' && d.ascii(8, 4) === 'WEBP') return webp(d, f), true;
  if (d.ascii(0, 3) === 'GIF') return gif(d, f), true;
  if (d.ascii(0, 4) === '8BPS') return psd(d, f), true;
  if (d.ascii(0, 4) === 'II*\0' || d.ascii(0, 4) === 'MM\0*') return readExif(b, f), true;
  if (d.ascii(4, 4) === 'ftyp') {
    // HEIC and AVIF: the packets stand in the open
    const s = latin1(b.subarray(0, 6_000_000));
    const x = s.match(/<x:xmpmeta[\s\S]*?<\/x:xmpmeta>/);
    if (x) readXmp(text(Uint8Array.from(x[0], (c) => c.charCodeAt(0))), f);
    readC2pa(b, f);
    const e = s.indexOf('Exif\0\0');
    if (e >= 0) readExif(b.subarray(e), f);
    return true;
  }
  if (ext === 'svg') return svg(text(b.subarray(0, 3_000_000)), f);
  if (d.ascii(0, 2) === 'BM' || d.ascii(0, 4) === 'DDS ' || d.ascii(0, 4) === '\x76\x2f\x31\x01' || d.ascii(0, 10) === '#?RADIANCE' || d.ascii(1, 7) === 'KTX 20\xbb' || d.ascii(0, 4) === '\0\0\x01\0' || d.ascii(0, 4) === 'icns') return true;
  return ext === 'tga' || ext === 'hdr' || ext === 'ktx';
}

function pngText(key: string, value: string, f: Facts) {
  const k = key.toLowerCase();
  if (k === 'xml:com.adobe.xmp') return readXmp(value, f);
  if (k === 'aigc') return chinaLabel(f, value, 'PNG AIGC');
  if (k === 'parameters' || k === 'sd-metadata' || k === 'dream') {
    if (/Steps: \d+/.test(value)) prompt(value, f, `PNG ${key}`);
    else f.add('ai', k === 'parameters' ? 'Stable Diffusion' : 'InvokeAI', `PNG ${key}`);
    return;
  }
  // ComfyUI saves its graph
  if ((k === 'prompt' || k === 'workflow') && /"(class_type|nodes)"/.test(value)) return f.add('ai', `ComfyUI${value.match(/"ckpt_name"\s*:\s*"([^"]{1,100})"/)?.[1] ? ` (${value.match(/"ckpt_name"\s*:\s*"([^"]{1,100})"/)![1]})` : ''}`, `PNG ${key}`);
  if (k === 'invokeai_metadata' || k === 'invokeai_graph') return f.add('ai', 'InvokeAI', `PNG ${key}`);
  if (k === 'software' || k === 'creation tool') return noteTool(f, value, `PNG ${key}`);
  if (k === 'description' || k === 'comment') {
    prompt(value, f, `PNG ${key}`);
    if (/"(uc|sampler|noise_schedule)"\s*:/.test(value)) f.add('ai', 'NovelAI', `PNG ${key}`);
  }
  if (KEYS[k] && value.length < 1500) f.add(KEYS[k], value, `PNG ${key}`);
}
function png(d: Bytes, f: Facts) {
  for (let o = 8; o + 12 <= d.length; ) {
    const n = d.u32(o);
    const type = d.ascii(o + 4, 4);
    const body = d.sub(o + 8, n);
    const zero = body.indexOf(0);
    const inflate = (x: Uint8Array) => {
      try {
        return inflateSync(x, { maxOutputLength: 20_000_000 });
      } catch {
        return new Uint8Array();
      }
    };
    if (type === 'tEXt' && zero > 0) pngText(latin1(body.subarray(0, zero)), text(body.subarray(zero + 1)), f);
    else if (type === 'zTXt' && zero > 0) pngText(latin1(body.subarray(0, zero)), text(inflate(body.subarray(zero + 2))), f);
    else if (type === 'iTXt' && zero > 0) {
      const packed = body[zero + 1] === 1;
      const a = body.indexOf(0, zero + 3);
      const e = a < 0 ? -1 : body.indexOf(0, a + 1);
      if (e >= 0) pngText(latin1(body.subarray(0, zero)), text(packed ? inflate(body.subarray(e + 1)) : body.subarray(e + 1)), f);
    } else if (type === 'eXIf') readExif(body, f);
    else if (type === 'caBX') readC2pa(body, f);
    else if (type === 'IEND') break;
    o += 12 + n;
  }
}

function jpeg(d: Bytes, f: Facts) {
  const jumb: Uint8Array[] = [];
  for (let o = 2; o + 4 <= d.length; ) {
    if (d.u8(o) !== 0xff) break;
    const m = d.u8(o + 1);
    if (m === 0xff) {
      o++;
      continue;
    }
    if (m === 0xda || m === 0xd9) break;
    const n = d.u16(o + 2);
    const body = d.sub(o + 4, n - 2);
    const head = latin1(body.subarray(0, 40));
    if (m === 0xe1 && head.startsWith('Exif\0\0')) readExif(body, f);
    else if (m === 0xe1 && head.startsWith('http://ns.adobe.com/xap/1.0/\0')) readXmp(text(body.subarray(29)), f);
    else if (m === 0xed && head.startsWith('Photoshop 3.0')) readIptc(body.subarray(14), f);
    else if (m === 0xeb) jumb.push(body.slice());
    else if (m === 0xfe) {
      const c = text(body);
      prompt(c, f, 'JPEG comment');
      f.add('comment', c, 'JPEG comment');
    }
    o += 2 + n;
  }
  if (jumb.length) {
    const all = new Uint8Array(jumb.reduce((n, x) => n + x.length, 0));
    let at = 0;
    for (const x of jumb) (all.set(x, at), (at += x.length));
    readC2pa(all, f);
  }
}

function webp(d: Bytes, f: Facts) {
  for (let o = 12; o + 8 <= d.length; ) {
    const n = d.u32(o + 4, true);
    const type = d.ascii(o, 4);
    const body = d.sub(o + 8, n);
    if (type === 'EXIF') readExif(body, f);
    if (type === 'XMP ') readXmp(text(body), f);
    if (type === 'C2PA') readC2pa(body, f);
    o += 8 + n + (n & 1);
  }
}

function gif(d: Bytes, f: Facts) {
  // Comments and XMP stand between the pictures; the pictures are skipped block by block
  let o = 13 + (d.u8(10) & 0x80 ? 3 * 2 ** ((d.u8(10) & 7) + 1) : 0);
  const blocks = () => {
    const from = o;
    while (o < d.length && d.u8(o)) o += d.u8(o) + 1;
    return d.sub(from, o++ - from);
  };
  while (o < d.length) {
    const t = d.u8(o);
    if (t === 0x21) {
      const label = d.u8(o + 1);
      if (label === 0xff && d.ascii(o + 3, 11) === 'XMP DataXMP') {
        o += 14;
        const s = latin1(d.sub(o, d.length));
        const e = s.indexOf('</x:xmpmeta>');
        readXmp(s.slice(0, Math.max(0, e)), f);
        blocks();
        continue;
      }
      o += 2;
      const at = o;
      const b = blocks();
      if (label === 0xfe) {
        const parts: number[] = [];
        for (let i = 0; i < b.length; i += b[i] + 1) parts.push(...b.subarray(i + 1, i + 1 + b[i]));
        f.add('comment', text(Uint8Array.from(parts)), 'GIF comment');
      }
      if (o <= at) break;
    } else if (t === 0x2c) {
      o += 10 + (d.u8(o + 9) & 0x80 ? 3 * 2 ** ((d.u8(o + 9) & 7) + 1) : 0) + 1;
      blocks();
    } else break;
  }
}

function psd(d: Bytes, f: Facts) {
  let o = 26;
  o += 4 + d.u32(o);
  const end = o + 4 + d.u32(o);
  for (o += 4; o + 12 <= Math.min(end, d.length) && d.ascii(o, 4) === '8BIM'; ) {
    const id = d.u16(o + 4);
    const name = d.u8(o + 6);
    o += 7 + name + ((name + 1) & 1);
    const n = d.u32(o);
    const body = d.sub(o + 4, n);
    if (id === 0x0404) readIptc(body, f);
    if (id === 0x0424) readXmp(text(body), f);
    if (id === 0x0422) readExif(body, f);
    if (id === 0x040a && body[0]) f.add('copyright', 'marked as copyrighted', 'Photoshop');
    o += 4 + n + (n & 1);
  }
}

function svg(s: string, f: Facts): boolean {
  if (!/<svg[\s>]/i.test(s)) return false;
  const meta = s.match(/<metadata[\s\S]*?<\/metadata>/i)?.[0];
  if (meta) {
    readXmp(meta, f);
    const agent = (tag: string) => meta.match(new RegExp(`<dc:${tag}>[\\s\\S]*?<dc:title>([\\s\\S]*?)</dc:title>`))?.[1];
    f.add('author', agent('creator'), 'SVG dc:creator');
    f.add('copyright', agent('rights'), 'SVG dc:rights');
    f.add('source', meta.match(/<dc:source>([^<]+)/)?.[1], 'SVG dc:source');
    f.add('licenseUrl', meta.match(/<cc:license\s+rdf:resource="([^"]+)"/)?.[1], 'SVG cc:license');
  }
  for (const m of s.slice(0, 60_000).matchAll(/<!--([\s\S]{1,1500}?)-->/g)) {
    if (/generator/i.test(m[1])) f.add('tool', m[1].replace(/^\s*Generator:\s*/i, ''), 'SVG comment');
    else if (/copyright|licen[sc]e|©|font awesome|flaticon|freepik/i.test(m[1])) f.add('comment', m[1], 'SVG comment');
  }
  return true;
}
