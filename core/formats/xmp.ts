// XMP, EXIF, IPTC and Content Credentials (C2PA): who made a picture, with what, and under which terms.
import { Bytes, Facts, clean, latin1, text, utf16 } from './util.ts';
import { aiTool, chinaLabel, noteTool } from './ai.ts';
import { unescapeXml } from '../xml.ts';

/** Value of a property, written as an attribute, as text, or as a list (its first or all entries). */
function prop(x: string, name: string): string {
  const a = x.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
  if (a) return unescapeXml(a[1] ?? a[2]);
  const e = x.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  if (!e) return '';
  const li = [...e[1].matchAll(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/g)].map((m) => m[1]);
  return clean(unescapeXml((li.length ? li.join(', ') : e[1]).replace(/<[^>]+>/g, ' ')));
}

export function readXmp(x: string, f: Facts) {
  const s = x.slice(0, 4_000_000);
  f.add('author', prop(s, 'dc:creator'), 'XMP dc:creator');
  f.add('copyright', prop(s, 'dc:rights'), 'XMP dc:rights');
  f.add('license', prop(s, 'xmpRights:UsageTerms'), 'XMP xmpRights:UsageTerms');
  f.add('licenseUrl', prop(s, 'xmpRights:WebStatement'), 'XMP xmpRights:WebStatement');
  f.add('licenseUrl', prop(s, 'cc:license') || (s.match(/<cc:license[^>]*rdf:resource="([^"]+)"/)?.[1] ?? ''), 'XMP cc:license');
  f.add('author', prop(s, 'cc:attributionName'), 'XMP cc:attributionName');
  f.add('source', prop(s, 'cc:attributionURL') || prop(s, 'photoshop:Source'), 'XMP source');
  f.add('comment', prop(s, 'photoshop:Credit'), 'XMP photoshop:Credit');
  noteTool(f, prop(s, 'xmp:CreatorTool'), 'XMP xmp:CreatorTool');
  const type = prop(s, 'Iptc4xmpExt:DigitalSourceType') || prop(s, 'iptcExt:DigitalSourceType');
  if (/trainedAlgorithmicMedia/i.test(type)) f.add('ai', /composite/i.test(type) ? 'contains AI-generated parts' : 'AI-generated', 'XMP DigitalSourceType');
  const label = prop(s, 'TC260:AIGC');
  if (label) chinaLabel(f, label, 'XMP AIGC');
}

/** TIFF structure of EXIF data: maker, program, copyright. */
export function readExif(data: Uint8Array, f: Facts) {
  const start = latin1(data.subarray(0, 6)) === 'Exif\0\0' ? 6 : 0;
  const d = new Bytes(data.subarray(start));
  const le = d.ascii(0, 2) === 'II';
  if (!le && d.ascii(0, 2) !== 'MM') return;
  const seen = new Set<number>();
  const ifd = (o: number) => {
    if (!o || o >= d.length || seen.has(o) || seen.size > 8) return;
    seen.add(o);
    const n = Math.min(d.u16(o, le), 400);
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12;
      const tag = d.u16(e, le);
      const type = d.u16(e + 2, le);
      const count = d.u32(e + 4, le);
      const size = count * ([0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8][type] ?? 1);
      const at = size <= 4 ? e + 8 : d.u32(e + 8, le);
      const raw = d.sub(at, Math.min(size, 200_000));
      if (tag === 0x8769) ifd(d.u32(e + 8, le));
      else if (tag === 0x13b) f.add('author', text(raw), 'EXIF Artist');
      else if (tag === 0x8298) f.add('copyright', text(raw).replace(/\0/g, ' '), 'EXIF Copyright');
      else if (tag === 0x131) noteTool(f, text(raw), 'EXIF Software');
      else if (tag === 0x9c9d) f.add('author', utf16(raw, true), 'EXIF XPAuthor');
      else if (tag === 0x10e || tag === 0x9286) {
        const u = tag === 0x9286 ? comment(raw, le) : text(raw);
        prompt(u, f, tag === 0x9286 ? 'EXIF UserComment' : 'EXIF ImageDescription');
        chinaLabel(f, u, 'EXIF AIGC');
      }
    }
  };
  ifd(d.u32(4, le));
}
function comment(raw: Uint8Array, le: boolean): string {
  const head = latin1(raw.subarray(0, 8));
  const rest = raw.subarray(8);
  if (head.startsWith('UNICODE')) {
    // The byte order is often not the one of the file; the zero bytes tell
    const even = rest.filter((v, i) => i % 2 === 0 && v === 0).length;
    const odd = rest.filter((v, i) => i % 2 === 1 && v === 0).length;
    return utf16(rest, even === odd ? le : odd > even);
  }
  return text(/^(ASCII|\0{8})/.test(head) ? rest : raw);
}

/** Generation settings that Stable Diffusion programs write as plain text. */
export function prompt(s: string, f: Facts, from: string) {
  if (/Steps: \d+.*(Sampler|CFG scale|Seed): /s.test(s)) f.add('ai', `Stable Diffusion (${s.match(/Model: ([^,\n]{1,80})/)?.[1] ?? 'settings found'})`, from);
  else if (/\bJob ID: [0-9a-f-]{36}/i.test(s) || /--(v|ar|niji|stylize) \d/.test(s)) f.add('ai', 'Midjourney', from);
}

/** IPTC records in a Photoshop block. */
export function readIptc(data: Uint8Array, f: Facts) {
  const d = new Bytes(data);
  for (let o = 0; o + 5 <= d.length && o < 200_000; ) {
    if (d.u8(o) !== 0x1c) {
      o++;
      continue;
    }
    const [rec, ds, len] = [d.u8(o + 1), d.u8(o + 2), d.u16(o + 3)];
    const v = text(d.sub(o + 5, len));
    if (rec === 2 && ds === 80) f.add('author', v, 'IPTC By-line');
    if (rec === 2 && ds === 116) f.add('copyright', v, 'IPTC CopyrightNotice');
    if (rec === 2 && ds === 110) f.add('comment', v, 'IPTC Credit');
    if (rec === 2 && ds === 115) f.add('comment', v, 'IPTC Source');
    if (rec === 2 && ds === 40) f.add('license', v, 'IPTC Instructions');
    o += 5 + len;
  }
}

/** Content Credentials. Only what they say is read; their signature is not checked. */
export function readC2pa(data: Uint8Array, f: Facts) {
  const s = latin1(data.subarray(0, 8_000_000));
  if (!/c2pa/.test(s)) return;
  // CBOR text: the name follows its key, one length byte apart
  const gen = s.match(/claim_generator(?:_info)?[\s\S]{1,12}?([A-Z][\w .\-/()·]{2,80})/)?.[1];
  const agents = [...s.matchAll(/softwareAgent[\s\S]{1,14}?([A-Z][\w .\-/·]{2,60})/g)].map((m) => m[1]);
  const trained = /trainedAlgorithmicMedia/.test(s);
  const composite = /compositeWithTrainedAlgorithmicMedia/.test(s);
  const tool = [...agents, gen ?? ''].map(aiTool).find(Boolean);
  if (trained) f.add('ai', `${composite && !/[^h]trainedAlgorithmicMedia/.test(s) ? 'contains AI-generated parts' : 'AI-generated'}${tool ? ` (${tool})` : ''}`, 'Content Credentials');
  else if (gen) f.add('tool', clean(gen), 'Content Credentials');
}
