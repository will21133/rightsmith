// 3D models: glTF, GLB, FBX, OBJ, Blender.
import { Bytes, Facts, latin1, text } from './util.ts';
import { noteTool } from './ai.ts';

export function readModel(b: Uint8Array, ext: string, f: Facts): boolean {
  const d = new Bytes(b);
  if (d.ascii(0, 4) === 'glTF') return gltf(text(d.sub(20, d.u32(12, true))), f);
  if (ext === 'gltf' || ext === 'vrm') return gltf(text(b), f);
  if (d.ascii(0, 18) === 'Kaydara FBX Binary') {
    const s = latin1(b.subarray(0, 200_000));
    // Property lists: name, type, type, flag, value; the value has a length in front
    const val = (k: string) => {
      const i = s.indexOf(k);
      if (i < 0) return '';
      const m = s.slice(i + k.length, i + k.length + 400).match(/S[\s\S]{4}S[\s\S]{4}S[\s\S]{4}S([\s\S]{4})/) ?? s.slice(i + k.length, i + k.length + 400).match(/KString[\s\S]{0,24}?S([\s\S]{4})/);
      if (!m) return '';
      const n = new Bytes(Uint8Array.from(m[1], (c) => c.charCodeAt(0))).u32(0, true);
      const at = i + k.length + m.index! + m[0].length;
      return n && n < 300 ? s.slice(at, at + n) : '';
    };
    f.add('tool', val('Original|ApplicationName'), 'FBX application');
    f.add('author', val('Original|ApplicationVendor') ? '' : val('Author'), 'FBX author');
    return true;
  }
  if (ext === 'fbx') return /^;\s*FBX/.test(d.ascii(0, 40));
  if (ext === 'obj' || ext === 'mtl') {
    const s = text(b.subarray(0, 4000));
    for (const l of s.split(/\r?\n/).filter((x) => x.startsWith('#')).slice(0, 25)) if (/copyright|licen[sc]e|created|author|by |http|www\./i.test(l)) f.add('comment', l.replace(/^#+\s*/, ''), 'OBJ comment');
    return true;
  }
  if (ext === 'blend') return d.ascii(0, 7) === 'BLENDER' || d.u16(0) === 0x1f8b || d.u32(0) === 0x28b52ffd;
  return ['dae', 'stl', 'ply', '3ds', 'usdz', 'usd', 'usdc', 'usda', 'vox', 'ase', 'aseprite', 'spine', 'skel'].includes(ext);
}
function gltf(json: string, f: Facts): boolean {
  let g: { asset?: { copyright?: unknown; generator?: unknown; extras?: Record<string, unknown> } };
  try {
    g = JSON.parse(json);
  } catch {
    return false;
  }
  const a = g?.asset;
  if (!a) return false;
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  f.add('copyright', s(a.copyright), 'glTF copyright');
  noteTool(f, s(a.generator), 'glTF generator');
  // Sketchfab writes these four
  const e = a.extras ?? {};
  f.add('author', s(e.author), 'glTF extras');
  f.add('license', s(e.license), 'glTF extras');
  f.add('source', s(e.source), 'glTF extras');
  f.add('title', s(e.title), 'glTF extras');
  return true;
}
