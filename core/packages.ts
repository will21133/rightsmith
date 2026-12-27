// Libraries that come along with the game, and their licences.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Asset, Fact } from './model.ts';
import type { Engine } from './scan.ts';
import { findLicense, recognise } from './licenses.ts';
import { text } from './formats/util.ts';

const json = (p: string): any => {
  try {
    return JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
};
function licenseFile(dir: string): { path: string; text: string } | null {
  try {
    const n = readdirSync(dir).filter((x) => /^(licen[sc]e|copying|unlicense)/i.test(x) && !/\.(js|ts|json)$/i.test(x)).sort((a, b) => a.length - b.length)[0];
    return n ? { path: n, text: text(readFileSync(join(dir, n)).subarray(0, 200_000)) } : null;
  } catch {
    return null;
  }
}
/** "(MIT OR GPL-3.0)" lets one choose: the first known and least demanding one counts. */
export function choose(expr: string): string {
  const parts = expr.replace(/[()]/g, '').split(/\s+OR\s+/i);
  if (parts.length < 2) return expr.replace(/[()]/g, '').trim();
  const rank = (s: string) => { const l = findLicense(s); return !l ? 3 : l.copyleft === 'strong' ? 2 : l.copyleft ? 1 : 0; };
  return [...parts].sort((a, b) => rank(a) - rank(b))[0].trim();
}

function lib(path: string, name: string, version: string, ecosystem: string, license: string | undefined, dir: string | null, more: Fact[] = []): Asset {
  const file = dir ? licenseFile(dir) : null;
  const known = file ? recognise(file.text) : null;
  const facts: Fact[] = [];
  if (license) facts.push({ key: 'license', value: license, where: 'file', from: ecosystem === 'npm' ? 'package.json' : 'manifest' });
  else if (known) facts.push({ key: 'license', value: known.id, where: 'file', from: file!.path });
  const c = file?.text.match(/^\s*(copyright[^\n]{4,150})/im)?.[1];
  if (c && !/copyright (notice|holder|owner|law|and|license)/i.test(c)) facts.push({ key: 'copyright', value: c.trim(), where: 'file', from: file!.path });
  return { path, type: 'library', bytes: 0, hash: `${name}@${version}`.slice(0, 80), facts: [...facts, ...more], ships: true, library: { name, version, ecosystem, ...(!dir && !license ? { absent: true } : {}), ...(file ? { licenseText: file.text.slice(0, 60_000) } : {}) } };
}

export function libraries(root: string, engine: Engine, ships: ((p: string) => boolean) | null): Asset[] {
  const out: Asset[] = [];
  const seen = new Set<string>();
  // ---------- npm: what the game needs to run, with everything below it
  const pkg = json(join(root, 'package.json'));
  if (pkg) {
    const lock = json(join(root, 'package-lock.json'));
    const add = (name: string, from: string[], optional = false) => {
      // Node looks in the nearest node_modules first
      for (let i = from.length; i >= 0; i--) {
        const dir = [...from.slice(0, i), name].map((x) => `node_modules/${x}`).join('/');
        const p = json(join(root, dir, 'package.json'));
        const l = lock?.packages?.[dir];
        if (!p && !l) continue;
        const version = String(p?.version ?? l?.version ?? '');
        if (seen.has(dir)) return;
        seen.add(dir);
        const raw = p?.license ?? p?.licenses ?? l?.license;
        const lic = typeof raw === 'string' ? raw : Array.isArray(raw) ? raw.map((x) => x?.type ?? x).join(' OR ') : raw?.type;
        const url = typeof p?.repository === 'string' ? p.repository : p?.repository?.url;
        const who = typeof p?.author === 'string' ? p.author : p?.author?.name;
        out.push(lib(dir, name, version, 'npm', typeof lic === 'string' ? choose(lic) : undefined, p ? join(root, dir) : null, [...(who ? [{ key: 'author' as const, value: String(who).slice(0, 200), where: 'file' as const, from: 'package.json' }] : []), ...(url ? [{ key: 'source' as const, value: String(url).replace(/^git\+/, '').replace(/\.git$/, '').slice(0, 300), where: 'file' as const, from: 'package.json' }] : [])]));
        const below = { ...(p?.dependencies ?? l?.dependencies ?? {}), ...(p?.optionalDependencies ?? l?.optionalDependencies ?? {}) };
        for (const n of Object.keys(below)) add(n, [...from.slice(0, i), name], n in (p?.optionalDependencies ?? l?.optionalDependencies ?? {}));
        return;
      }
      // Optional parts for other systems are simply not there
      if (!optional && !seen.has(name)) seen.add(name), out.push(lib(`node_modules/${name}`, name, String((pkg.dependencies ?? {})[name] ?? ''), 'npm', undefined, null));
    };
    for (const n of Object.keys(pkg.dependencies ?? {})) add(n, []);
    for (const n of Object.keys(pkg.optionalDependencies ?? {})) add(n, [], true);
    // Electron is listed for development but is the program that the player starts
    for (const n of ['electron', 'nw', '@tauri-apps/api', '@capacitor/core']) if (pkg.devDependencies?.[n] && !seen.has(`node_modules/${n}`)) {
      const dir = join(root, 'node_modules', n);
      const p = json(join(dir, 'package.json'));
      const l = lock?.packages?.[`node_modules/${n}`];
      out.push(lib(`node_modules/${n}`, n, String(p?.version ?? l?.version ?? pkg.devDependencies[n]), 'npm', p?.license ?? l?.license ?? (n === 'electron' ? 'MIT' : undefined), p ? dir : null, n === 'electron' ? [{ key: 'comment', value: 'also contains Chromium and Node.js; their licences are in LICENSES.chromium.html beside the program', where: 'list', from: 'Electron' }] : []));
      seen.add(`node_modules/${n}`);
    }
  }
  // ---------- Unity packages
  const unity = engine === 'unity' ? json(join(root, 'Packages/manifest.json')) : null;
  if (unity) {
    let cached: string[] = [];
    try {
      cached = readdirSync(join(root, 'Library/PackageCache'));
    } catch {
      /* the project was never opened here */
    }
    for (const [name, v] of Object.entries((unity.dependencies ?? {}) as Record<string, string>)) {
      if (name.startsWith('com.unity.modules.')) continue;
      const dir = [join(root, 'Packages', name), ...cached.filter((x) => x.startsWith(`${name}@`)).map((x) => join(root, 'Library/PackageCache', x))].find((x) => existsSync(x)) ?? null;
      const p = dir ? json(join(dir, 'package.json')) : null;
      out.push(lib(`Packages/${name}`, p?.displayName ?? name, String(p?.version ?? v), 'unity', /^com\.unity\./.test(name) ? 'Unity Companion License' : typeof p?.license === 'string' ? choose(p.license) : undefined, dir));
    }
  }
  // ---------- Godot add-ons and Unreal plugins
  for (const [base, find] of [['addons', 'plugin.cfg'], ['Plugins', '.uplugin']] as const) {
    if (engine !== (base === 'addons' ? 'godot' : 'unreal')) continue;
    let l: string[] = [];
    try {
      l = readdirSync(join(root, base), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    } catch {
      continue;
    }
    for (const n of l) {
      const dir = join(root, base, n);
      const names = readdirSync(dir);
      const f = names.find((x) => x.endsWith(find));
      const s = f ? readFileSync(join(dir, f), 'utf8') : '';
      const u = find === '.uplugin' && f ? json(join(dir, f)) : null;
      const cfg = (k: string) => s.match(new RegExp(`^${k}\\s*=\\s*"([^"]*)"`, 'm'))?.[1];
      const author = u?.CreatedBy ?? cfg('author');
      out.push(lib(`${base}/${n}`, u?.FriendlyName ?? cfg('name') ?? n, String(u?.VersionName ?? cfg('version') ?? ''), engine, undefined, dir, author ? [{ key: 'author', value: String(author), where: 'file', from: f! }] : []));
    }
  }
  // ---------- Single library files copied into the game: they introduce themselves in their first lines
  if (engine === 'web' || engine === 'electron' || engine === 'unknown') banners(root, '', ships, out, 0);
  return out;
}

function banners(root: string, dir: string, ships: ((p: string) => boolean) | null, out: Asset[], depth: number) {
  let l;
  try {
    l = readdirSync(join(root, dir), { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of l) {
    const path = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (depth < 7 && !/^(node_modules|dist|build|out|release|\..*)$/.test(e.name)) banners(root, path, ships, out, depth + 1);
      continue;
    }
    if (!e.isFile() || !/\.(m?js|cjs)$/.test(e.name) || (ships && !ships(path))) continue;
    let head: string;
    try {
      head = readFileSync(join(root, path)).subarray(0, 4000).toString('utf8');
    } catch {
      continue;
    }
    const c = head.match(/^\s*(?:["']use strict["'];?\s*)?\/\*[!*]?([\s\S]{10,3500}?)\*\//)?.[1] ?? head.match(/^(?:\s*\/\/[^\n]*\n){2,40}/)?.[0];
    const quiet = !c || !/(@license|licen[sc]ed? |\(c\)|copyright|jquery\.(org|com)\/license)/i.test(c);
    // Files that say nothing are still somebody's library when they lie where libraries lie
    if (quiet && !(/(^|\/)(libs?|vendors?|third[-_]?party|plugins|external)\//i.test(path) || /[.-]min\.(m?js|cjs)$/i.test(e.name))) continue;
    if (/^\s*\{/.test(head)) continue;
    const t = quiet ? '' : c!;
    const full = recognise(t);
    const lic = full ?? (/jquery\.(org|com)\/license/i.test(t) ? findLicense('MIT') : null) ?? findLicense(t.match(/@license\s+([^\n*]{2,60})/i)?.[1]?.trim()) ?? findLicense(t.match(/\b(MIT|Apache-2\.0|BSD-[23]-Clause|ISC|MPL-2\.0|GPL-[23]\.0|LGPL-[23]\.[01]|Zlib|0BSD|Unlicense|CC0)\b/)?.[1]);
    const line = t.replace(/^[\s*!/]+/, '').split(/[\n|]/)[0].replace(/@license|@preserve/gi, '').trim();
    const version = /licen[sc]e|creative commons|^(copyright|\(c\)|©)/i.test(line) ? '' : (line.match(/\bv?(\d+\.\d+(?:\.\d+)?)\b/)?.[1] ?? t.match(/(?:@version|\bversion:?)\s+v?(\d+\.\d+(?:\.\d+)?)/i)?.[1] ?? '');
    const said = (t.match(/@(?:name|module)\s+(\S+)/)?.[1] ?? line).replace(/[\s:,-]*(version\s+)?\bv?\d+\.\d+[\w.-]*.*$/i, '').trim();
    // A first line that only names the author, or is a whole sentence, is no title
    const name = !said || said.length > 60 || /^(copyright|\(c\)|©|@|licen[sc]e|permission)/i.test(said) ? e.name : said;
    const copy = t.match(/((?:copyright|\(c\)|©)[^\n*|]{3,150})/i)?.[1];
    out.push({ path, type: 'library', bytes: 0, hash: path.slice(0, 80), ships: true, library: { name, version, ecosystem: 'file', ...(full ? { licenseText: t.replace(/^[ \t]*\* ?/gm, '').trim() } : {}) }, facts: [...(lic ? [{ key: 'license' as const, value: lic.id, where: 'file' as const, from: 'first lines' }] : []), ...(copy ? [{ key: 'copyright' as const, value: copy.trim(), where: 'file' as const, from: 'first lines' }] : [])] });
  }
}
