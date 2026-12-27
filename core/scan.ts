// Walks through a game's folder and lists everything that may belong to somebody: files, data embedded in code, addresses that the game
// loads from, and libraries. Reads only; nothing is sent anywhere.
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { closeSync, createReadStream, existsSync, lstatSync, openSync, readFileSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join, relative, sep, basename, dirname } from 'node:path';
import { promisify } from 'node:util';
import { matches, T, UserError, type Asset, type AssetType, type Fact, type Text } from './model.ts';
import { Bytes, Facts, text } from './formats/util.ts';
import { readImage } from './formats/image.ts';
import { readAudio } from './formats/audio.ts';
import { readFont } from './formats/font.ts';
import { readModel } from './formats/model3d.ts';
import { findLicense, recognise, type License } from './licenses.ts';
import { siteByFile, siteOf } from './known.ts';
import { libraries } from './packages.ts';
import { LIST_FILE, lists } from './lists.ts';

const run = promisify(execFile);
/** Goes up when the readers change, so that remembered results are read again. */
const READERS = 2;

const EXT: Record<Exclude<AssetType, 'library' | 'remote'>, string[]> = {
  font: ['ttf', 'otf', 'ttc', 'otc', 'woff', 'woff2', 'fnt', 'fon', 'eot'],
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'tga', 'tif', 'tiff', 'psd', 'psb', 'dds', 'ktx', 'ktx2', 'exr', 'hdr', 'heic', 'heif', 'avif', 'ico', 'icns', 'kra', 'xcf', 'clip', 'aseprite', 'ase', 'ai', 'eps'],
  audio: ['mp3', 'wav', 'ogg', 'oga', 'opus', 'flac', 'm4a', 'aac', 'aif', 'aiff', 'wma', 'mid', 'midi', 'xm', 'it', 'mod', 's3m', 'sf2', 'sfz', 'bank', 'wem'],
  video: ['mp4', 'mov', 'webm', 'mkv', 'avi', 'ogv', 'bik', 'bk2', 'm4v', 'wmv'],
  model: ['gltf', 'glb', 'vrm', 'fbx', 'obj', 'dae', 'stl', 'ply', '3ds', 'blend', 'usd', 'usdz', 'usdc', 'usda', 'vox', 'skel', 'spine', 'ma', 'mb', 'max', 'c4d'],
  container: ['pak', 'pck', 'unitypackage', 'unity3d', 'assets', 'bundle', 'rpa', 'rgssad', 'rgss3a', 'rpgmvp', 'rpgmvo', 'rpgmvm', 'png_', 'ogg_', 'm4a_', 'uasset', 'xnb', 'wad', 'zip', '7z', 'rar'],
};
const TYPE = new Map(Object.entries(EXT).flatMap(([t, l]) => l.map((e) => [e, t as AssetType] as const)));
/** Working files of drawing programs: games use what is exported from them. */
const WORKING = new Set(['psd', 'psb', 'kra', 'xcf', 'clip', 'ai', 'eps', 'ase', 'aseprite', 'blend', 'ma', 'mb', 'max', 'c4d']);
const CODE = new Set(['js', 'mjs', 'cjs', 'ts', 'jsx', 'tsx', 'html', 'htm', 'css', 'scss', 'json', 'svg', 'vue', 'svelte', 'lua', 'gd', 'cs', 'py', 'rpy', 'xml', 'tres', 'tscn', 'atlas']);
const SKIP = new Set(['node_modules', '.git', '.svn', '.hg', '.idea', '.vscode', '.vs', '.godot', '.import', '.cache', '.parcel-cache', '.next', '.turbo', '.claude', '__pycache__', '.venv', 'venv', 'bower_components', '.trash', '.DS_Store']);
const ENGINE_SKIP: Record<string, string[]> = {
  unity: ['Library', 'Temp', 'Logs', 'obj', 'UserSettings', 'MemoryCaptures', 'Build', 'Builds'],
  unreal: ['Binaries', 'Intermediate', 'Saved', 'DerivedDataCache'],
};
const RIGHTS_FILE = /^(licen[sc]es?|copying|unlicense|ofl|credits?|attributions?|eula|terms|notice|read[\s_-]?me|about|版权|授权|许可|说明|声明|使用说明|来源)([ ._-].*)?$|licen[sc]e|授权|版权/i;
const TEXTY = /\.(txt|md|markdown|html?|rtf|json|ya?ml|url|webloc)$|^[^.]+$/i;

export type Engine = 'unity' | 'godot' | 'unreal' | 'renpy' | 'rpgmaker' | 'gamemaker' | 'web' | 'electron' | 'love' | 'unknown';
export interface Scan {
  /** Licence file of the project itself */
  license?: { path: string; id: string };
  root: string;
  engine: Engine;
  assets: Asset[];
  /** Folders and files that were not looked at, with the reason */
  skipped: { path: string; why: Text }[];
  /** How the program knows what goes into the game */
  shipping: Text;
  files: number;
  ms: number;
  at: string;
}
export interface ScanOptions {
  exclude?: string[];
  /** File that remembers what was read before */
  cache?: { get(path: string, size: number, mtime: number): Remembered | undefined; set(path: string, size: number, mtime: number, r: Remembered): void };
  progress?: (done: number, of: number) => void;
  signal?: AbortSignal;
}
export interface Remembered {
  /** Code that is really a 3D model */
  model?: boolean;
  v: number;
  hash: string;
  facts: Fact[];
  family?: string;
  broken?: boolean;
  embedded?: { type: AssetType; bytes: number; hash: string; facts: Fact[]; family?: string }[];
  remote?: string[];
}

export function detectEngine(root: string): Engine {
  const has = (p: string) => existsSync(join(root, p));
  const names = readdirSync(root);
  if (has('ProjectSettings/ProjectVersion.txt') || (has('Assets') && has('ProjectSettings'))) return 'unity';
  if (has('project.godot')) return 'godot';
  if (names.some((n) => n.endsWith('.uproject'))) return 'unreal';
  if (names.some((n) => n.endsWith('.yyp'))) return 'gamemaker';
  if (has('game/script.rpy') || has('renpy')) return 'renpy';
  if (names.some((n) => /\.(rmmzproject|rpgproject|rvproj2)$/.test(n)) || has('data/System.json')) return 'rpgmaker';
  if (has('main.lua')) return 'love';
  if (has('package.json')) {
    try {
      const p = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
      if (p.devDependencies?.electron || p.dependencies?.electron) return 'electron';
    } catch {
      /* not readable: a web project all the same */
    }
    return 'web';
  }
  if (has('index.html')) return 'web';
  return 'unknown';
}

/** What electron-builder packs, when the project says so. */
function packed(root: string): { has: (path: string) => boolean; names: string[] } | null {
  let p: { build?: { files?: unknown; extraResources?: unknown; extraFiles?: unknown }; main?: string };
  try {
    p = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
  const f = p.build?.files;
  if (!Array.isArray(f)) return null;
  const more = [p.build?.extraResources, p.build?.extraFiles].flat().filter(Boolean);
  const flat = [...f, ...more].flatMap((x) => (typeof x === 'string' ? [x] : x && typeof x === 'object' && typeof (x as { from?: unknown }).from === 'string' ? [(x as { from: string }).from] : [])).map((x) => x.replace(/^\.\//, ''));
  const [no, yes] = [flat.filter((x) => x.startsWith('!')).map((x) => x.slice(1)), flat.filter((x) => !x.startsWith('!'))];
  if (!yes.length) return null;
  const braces = (x: string): string[] => { const m = x.match(/^(.*?)\{([^}]*)\}(.*)$/); return m ? m[2].split(',').flatMap((v) => braces(m[1] + v + m[3])) : [x]; };
  const [y, n] = [yes.flatMap(braces), no.flatMap(braces)];
  return { has: (path) => y.some((x) => matches(x, path)) && !n.some((x) => matches(x, path)), names: y };
}

interface Found {
  path: string;
  size: number;
  mtime: number;
  type: AssetType | null;
  ext: string;
}
export async function scan(folder: string, o: ScanOptions = {}): Promise<Scan> {
  const t0 = Date.now();
  let root: string;
  try {
    root = realpathSync(folder);
    if (!statSync(root).isDirectory()) throw new Error();
  } catch {
    throw new UserError(`There is no folder ${folder}.`, `找不到文件夹 ${folder}。`);
  }
  const engine = detectEngine(root);
  const inApp = engine === 'electron' || engine === 'web' ? packed(root) : null;
  const skipNames = new Set([...SKIP, ...(ENGINE_SKIP[engine] ?? [])]);
  const skipped: Scan['skipped'] = [];
  const files: Found[] = [];
  const rights = new Map<string, string[]>();
  const named: string[] = [];
  let count = 0;
  const walk = (dir: string) => {
    if (o.signal?.aborted) throw new UserError('Stopped.', '已停止。');
    let list;
    try {
      list = readdirSync(join(root, dir), { withFileTypes: true });
    } catch {
      return void skipped.push({ path: dir, why: T('cannot be read', '无法读取') });
    }
    if (list.some((e) => e.name === '.gdignore')) return void skipped.push({ path: dir, why: T('Godot ignores it (.gdignore)', 'Godot 会忽略它（.gdignore）') });
    for (const e of list) {
      const path = dir ? `${dir}/${e.name}` : e.name;
      if (e.isSymbolicLink()) {
        skipped.push({ path, why: T('a link to another place', '指向别处的链接') });
        continue;
      }
      if (e.isDirectory()) {
        if (skipNames.has(e.name) || (e.name.startsWith('.') && e.name !== '.')) continue;
        // Results of a build repeat the sources
        if (/^(dist|build|out|release|releases|export|exports|builds)$/i.test(e.name) && !dir && hasSources(root, e.name) && !inApp?.names.some((x) => x.startsWith(`${e.name}/`))) {
          skipped.push({ path, why: T('looks like the result of a build', '像是构建结果') });
          continue;
        }
        if (engine === 'unity' && e.name.endsWith('~')) continue;
        if (existsSync(join(root, path, '.git'))) {
          skipped.push({ path, why: T('a repository of its own', '独立的代码仓库') });
          continue;
        }
        if (o.exclude?.some((x) => matches(x, path))) {
          skipped.push({ path, why: T('left out by you', '你设置为不包含') });
          continue;
        }
        walk(path);
      } else if (e.isFile()) {
        count++;
        if (e.name.startsWith('._') || e.name === 'rightsmith.json' || /^rightsmith-(credits|report)/.test(e.name)) continue;
        const ext = e.name.includes('.') ? e.name.split('.').pop()!.toLowerCase() : '';
        if (RIGHTS_FILE.test(e.name.replace(/\.[^.]*$/, '')) && TEXTY.test(e.name)) rights.set(dir, [...(rights.get(dir) ?? []), path]);
        if (LIST_FILE.test(e.name) && named.length < 200) named.push(path);
        let type = TYPE.get(ext) ?? null;
        if (type === 'container' && ext === 'assets' && engine !== 'unknown') type = null;
        if (!type && !CODE.has(ext)) continue;
        if (o.exclude?.some((x) => matches(x, path))) continue;
        let st;
        try {
          st = lstatSync(join(root, path));
        } catch {
          continue;
        }
        files.push({ path, size: st.size, mtime: Math.floor(st.mtimeMs), type, ext });
      }
    }
  };
  walk('');

  const ships = (f: { path: string; ext?: string }) => {
    if (inApp && !inApp.has(f.path)) return false;
    if (engine === 'unity') return /^Assets\//.test(f.path) && !/(^|\/)Editor\//.test(f.path);
    if (engine === 'unreal') return /^(Content|Plugins)\//.test(f.path);
    if (engine === 'godot' && /^addons\/[^/]+\/(docs|demo|examples)\//.test(f.path)) return false;
    return !WORKING.has(f.ext ?? '');
  };
  const shipping = inApp
    ? T('Only what “build.files” in package.json packs counts as part of the game.', '以 package.json 里 build.files 打包的文件为准。')
    : engine === 'unity'
      ? T('Everything in Assets counts as part of the game, except Editor folders. Unity leaves out what no scene uses; exclude it here if that matters.', 'Assets 里除 Editor 文件夹外都算游戏内容。Unity 不会打包没用到的素材，介意的话可以在这里排除。')
      : T('Everything counts as part of the game, except working files of drawing programs. Exclude folders that do not go into it.', '除绘图软件的工程文件外，都算游戏内容。不会进游戏的文件夹请排除。');

  // Read the files, a few at a time
  const results = new Map<string, Remembered>();
  let done = 0;
  const todo = files.filter((f) => f.type || (f.size < 60_000_000 && ships(f)));
  const next = async () => {
    for (let f = todo.pop(); f; f = todo.pop()) {
      if (o.signal?.aborted) throw new UserError('Stopped.', '已停止。');
      const old = o.cache?.get(f.path, f.size, f.mtime);
      let r = old?.v === READERS ? old : undefined;
      if (!r) {
        r = f.type ? await readAsset(join(root, f.path), f) : readCode(join(root, f.path), f.ext);
        o.cache?.set(f.path, f.size, f.mtime, r);
      }
      results.set(f.path, r);
      if (++done % 25 === 0) o.progress?.(done, done + todo.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, next));

  const assets: Asset[] = [];
  for (const f of files) {
    const r = results.get(f.path);
    if (!r) continue;
    if (f.type) assets.push({ path: f.path, type: f.type, bytes: f.size, hash: r.hash, facts: [...r.facts, ...byName(f.path)], ships: ships(f), ...(r.family ? { family: r.family } : {}), ...(r.broken ? { broken: true } : {}) });
    if (r.model) assets.push({ path: f.path, type: 'model', bytes: f.size, hash: r.hash, facts: [], ships: ships(f) });
    r.embedded?.forEach((e, i) => assets.push({ path: `${f.path}#${i + 1}`, type: e.type, bytes: e.bytes, hash: e.hash, facts: e.facts, ships: ships(f), ...(e.family ? { family: e.family } : {}) }));
  }
  // An address is one thing, however many files name it
  const urls = new Map<string, string[]>();
  for (const f of files) for (const u of results.get(f.path)?.remote ?? []) if (ships(f)) urls.set(u, [...(urls.get(u) ?? []), f.path]);
  for (const [u, at] of urls) assets.push({ path: u, type: 'remote', bytes: 0, hash: sha(Buffer.from(u)), ships: true, facts: [{ key: 'source', value: at.slice(0, 5).join(', '), where: 'list', from: 'used in' }] });

  nearby(root, assets, rights);
  lists(root, assets, named);
  siblings(assets);
  stated(root, assets, (rights.get('.') ?? rights.get('') ?? []).filter((p) => /read[\s_-]?me|credit|attribution|about|说明|致谢/i.test(p)));
  await downloads(root, assets);
  if (engine === 'unity') unityOrigin(root, assets);
  assets.push(...libraries(root, engine, inApp?.has ?? null));

  // Exact copies
  const same = new Map<string, Asset[]>();
  for (const a of assets) if (a.type !== 'library' && a.type !== 'remote') same.set(a.hash, [...(same.get(a.hash) ?? []), a]);
  for (const l of same.values()) if (l.length > 1) for (const a of l) a.copies = l.filter((x) => x !== a).map((x) => x.path);

  const order = new Intl.Collator(undefined, { numeric: true });
  assets.sort((a, b) => order.compare(a.path, b.path));
  const own = top(root);
  return { root, engine, assets, skipped, shipping, ...(own?.license ? { license: { path: own.path, id: own.license.id } } : {}), files: count, ms: Date.now() - t0, at: new Date().toISOString() };
}
const hasSources = (root: string, name: string) => ['src', 'Assets', 'package.json', 'project.godot', 'assets', 'game'].some((x) => x !== name && existsSync(join(root, x)));
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex').slice(0, 16);

export function facts(type: AssetType, b: Uint8Array, ext: string): { facts: Fact[]; family?: string; broken?: boolean } {
  const f = new Facts();
  let ok = true;
  let family: string | undefined;
  try {
    if (type === 'image') ok = ['kra', 'xcf', 'clip', 'ase', 'aseprite', 'ai', 'eps'].includes(ext) || readImage(b, ext, f);
    else if (type === 'audio' || type === 'video') ok = ['sf2', 'sfz', 'bank', 'wem', 'wma', 'wmv', 'avi', 'bik', 'bk2', 'aac'].includes(ext) || readAudio(b, f);
    else if (type === 'model') ok = ['ma', 'mb', 'max', 'c4d'].includes(ext) || readModel(b, ext, f);
    else if (type === 'font' && !['fnt', 'fon', 'eot'].includes(ext)) {
      const i = readFont(b, f);
      ok = !!i;
      family = i?.family || undefined;
    } else if (type === 'font' && ext === 'fnt') {
      // Bitmap fonts of games name the font they were drawn from
      const s = text(b.subarray(0, 2000));
      family = s.match(/\bface="([^"]+)"/)?.[1];
    }
  } catch {
    ok = false;
  }
  return { facts: f.list, ...(family ? { family } : {}), ...(ok ? {} : { broken: true }) };
}

const BIG = 40_000_000;
async function readAsset(path: string, f: Found): Promise<Remembered> {
  try {
    if (f.size <= BIG) {
      const b = readFileSync(path);
      return { v: READERS, hash: sha(b), ...facts(f.type!, b, f.ext) };
    }
    const h = createHash('sha256');
    for await (const c of createReadStream(path, { highWaterMark: 1 << 20 })) h.update(c as Buffer);
    return { v: READERS, hash: h.digest('hex').slice(0, 16), ...(f.type === 'container' ? { facts: [] } : facts(f.type!, compact(path, f.size), f.ext)) };
  } catch {
    return { v: 0, hash: '', facts: [], broken: true };
  }
}
/** A long file without its sound or pictures: for WAV and MP4 the parts with the descriptions, else its beginning. */
function compact(path: string, size: number): Uint8Array {
  const fd = openSync(path, 'r');
  try {
    const at = (o: number, n: number) => {
      const b = Buffer.alloc(Math.max(0, Math.min(n, size - o)));
      readSync(fd, b, 0, b.length, o);
      return b;
    };
    const head = new Bytes(at(0, 16));
    const riff = head.ascii(0, 4) === 'RIFF' || head.ascii(0, 4) === 'RF64';
    const iso = head.ascii(4, 4) === 'ftyp';
    if (!riff && !iso) return at(0, 16_000_000);
    const out: Buffer[] = riff ? [at(0, 12)] : [];
    for (let o = riff ? 12 : 0, i = 0; o + 8 <= size && i < 1000; i++) {
      const h = new Bytes(at(o, 16));
      let n = riff ? h.u32(4, true) + 8 : h.u32(0);
      if (!riff && n === 1) n = h.u64(8);
      if (n < 8) break;
      const type = h.ascii(riff ? 0 : 4, 4);
      if (n < 30_000_000 && type !== 'data' && type !== 'mdat') out.push(at(o, n));
      o += n + (riff ? n & 1 : 0);
    }
    return Buffer.concat(out);
  } finally {
    closeSync(fd);
  }
}

const MIME: [RegExp, AssetType, string][] = [
  [/^image\/svg/, 'image', 'svg'],
  [/^image\//, 'image', ''],
  [/^audio\//, 'audio', ''],
  [/^video\//, 'video', ''],
  [/^(font\/|application\/(x-)?font|application\/vnd\.ms-fontobject)/, 'font', ''],
  [/^model\//, 'model', 'glb'],
];
/** Data and addresses inside code. Only assets count: links that a player may click are no part of the game. */
function readCode(path: string, ext: string): Remembered {
  const s = readFileSync(path, 'utf8');
  const embedded: NonNullable<Remembered['embedded']> = [];
  for (const m of s.matchAll(/data:([\w.+-]+\/[\w.+-]+)(?:;[\w=-]+)*;base64,([A-Za-z0-9+/=\s\\]{200,})/g)) {
    const t = MIME.find(([re]) => re.test(m[1]));
    if (!t || embedded.length >= 5000) continue;
    const b = Buffer.from(m[2].replace(/\\n|\\|\s/g, ''), 'base64');
    if (b.length < 150) continue;
    const r = facts(t[1], b, t[2]);
    embedded.push({ type: t[1], bytes: b.length, hash: sha(b), facts: r.facts, ...(r.family ? { family: r.family } : {}) });
  }
  // Models of older three.js versions are data in a .js or .json file
  const model = /^\s*\{/.test(s.slice(0, 200)) && /"(formatVersion|type)"\s*:/.test(s.slice(0, 600)) && /"(vertices|geometries|faces)"\s*:/.test(s.slice(0, 3000));
  const remote = new Set<string>();
  if (ext !== 'json' || s.length < 2_000_000)
    for (const m of s.matchAll(/https?:\/\/[^\s"'`<>()\\,;{}|^]+/g)) {
      const u = m[0].replace(/[.:]+$/, '');
      if (/^https?:\/\/(localhost|127\.|0\.0\.0\.0|192\.168\.|example\.|www\.w3\.org|schemas?\.)/.test(u)) continue;
      const before = s.slice(Math.max(0, m.index - 60), m.index);
      if (/^\s*(\/\/|\*|#)/.test(before.slice(before.lastIndexOf('\n') + 1)) || /(@see|@license|@author|sourceMappingURL=)\s*$/.test(before)) continue;
      // Pictures for link previews and share buttons are shown by other websites, not by the game
      const near = s.slice(Math.max(0, m.index - 160), m.index);
      if (/<meta\b[^<>]*$/i.test(near) || /<a\b[^<>]*$/i.test(near) || /encodeURIComponent\(\s*["'`]$/.test(near) || (ext === 'json' && /["'](logo|homepage|repository|website|url|bugs|\$schema)["']\s*:\s*["']$/.test(near))) continue;
      if (/fonts\.googleapis\.com\/css|use\.typekit\.net/.test(u) || /\.(png|jpe?g|webp|gif|svg|mp3|ogg|wav|m4a|mp4|webm|woff2?|ttf|otf|glb|gltf)(\?|#|$)/i.test(u) || (/\.m?js(\?|$)/i.test(u) && /(src\s*=\s*|from\s*|import\s*\(?\s*)["'`]?$/.test(before))) remote.add(u.slice(0, 500));
      if (remote.size >= 2000) break;
    }
  return { v: READERS, hash: model ? sha(Buffer.from(s)) : '', facts: [], ...(model ? { model } : {}), ...(embedded.length ? { embedded } : {}), ...(remote.size ? { remote: [...remote] } : {}) };
}

function byName(path: string): Fact[] {
  const name = basename(path);
  const s = siteByFile(name);
  return s ? [{ key: 'source', value: s.name, where: 'name', from: name }] : [];
}

/** Licence and readme files next to the assets. The one at the top belongs to the game itself. */
function nearby(root: string, assets: Asset[], rights: Map<string, string[]>) {
  const read = new Map<string, Fact[]>();
  const of = (path: string): Fact[] => {
    let l = read.get(path);
    if (l) return l;
    const f = new Facts('nearby');
    try {
      const s = text(readFileSync(join(root, path)).subarray(0, 300_000));
      const lic = recognise(s);
      if (lic) f.add('license', lic.id, path);
      const c = [...s.matchAll(/(?:copyright|©|\(c\))[ \t]*(?:\(c\)|©)?[ \t]*[^\n]{2,120}/gi)].map((m) => m[0]).find((x) => /\d{4}|©|\(c\)/i.test(x) && !/copyright[ \t]+(notice|holder|owner|law|statement|and|license|or)\b/i.test(x));
      if (c) f.add('copyright', c, path);
      const site = [...s.matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0]).find((u) => siteOf(u));
      if (site) f.add('source', site, path);
      if (!f.list.length && !/read[\s_-]?me|about|说明/i.test(basename(path))) f.add('comment', path, path);
    } catch {
      /* cannot be read */
    }
    read.set(path, (l = f.list));
    return l;
  };
  // Some files list one work after another: then only the passage that names this file counts for it
  const lists = new Map<string, Map<string, string> | null>();
  const single = (path: string, dir: string, a: Asset): Fact[] | null => {
    let m = lists.get(path);
    if (m === undefined) {
      m = null;
      try {
        const s = text(readFileSync(join(root, path)).subarray(0, 300_000));
        const names = assets.filter((x) => x.path.startsWith(`${dir}/`) && !x.path.includes('#') && x.type !== 'library').map((x) => basename(x.path));
        const at = [...new Set(names)].map((n) => [n, s.search(new RegExp(`(^|[^\\w-])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i'))] as const).filter(([, i]) => i >= 0).sort((x, y) => x[1] - y[1]);
        if (at.length > 1) m = new Map(at.map(([n, i], k) => [n, s.slice(i, at[k + 1]?.[1] ?? i + 1500)]));
      } catch {
        /* cannot be read */
      }
      lists.set(path, m);
    }
    if (!m) return null;
    const part = m.get(basename(a.path));
    if (!part) return [];
    const f = new Facts('nearby');
    const lic = findLicense(part.replace(/\s+/g, ' ').slice(0, 600)) ?? recognise(part) ?? (/\bpublic domain\b|公有领域/i.test(part) ? findLicense('Public Domain') : null);
    if (lic) f.add('license', lic.id, path);
    const who = part.match(/\b(?:created|made|composed|drawn|recorded|written|music|art|sound)?\s*by:?\s+([^\n,;(]{2,60}?)(?=\s+(?:and|is|are|under|from|for|licen|distributed|released|published|using|via)\b|[\n,;(.]|$)/i)?.[1] ?? part.match(/(?:作者|作曲)[:：]?\s*([^\n，,；;]{1,40})/)?.[1];
    if (who) f.add('author', who, path);
    const url = part.match(/https?:\/\/[^\s"'<>)]+/g)?.find((u) => !/creativecommons\.org|opensource\.org/.test(u));
    if (url) f.add('source', url, path);
    if (!f.list.length) f.add('comment', part.replace(/\s+/g, ' ').slice(0, 300), path);
    return f.list;
  };
  for (const a of assets) {
    if (a.type === 'remote' || a.type === 'library' || a.path.includes('#')) continue;
    for (let d = dirname(a.path); d && d !== '.'; d = dirname(d)) {
      const l = rights.get(d);
      if (!l) continue;
      // A file about this very asset comes first, e.g. Lato-OFL.txt beside Lato-Regular.ttf
      const stem = basename(a.path).replace(/[-_.].*$/, '').toLowerCase();
      const best = [...l].sort((x, y) => Number(basename(y).toLowerCase().startsWith(stem)) - Number(basename(x).toLowerCase().startsWith(stem)));
      for (const p of best.slice(0, 3)) for (const f of single(p, d, a) ?? of(p)) if (!a.facts.some((x) => x.key === f.key && x.value === f.value)) a.facts.push(f);
      break;
    }
  }
}

/** The licence file at the top: it speaks about the project itself. */
export function top(root: string): { path: string; license: License | null; copyright?: string } | null {
  try {
    const path = readdirSync(root).filter((x) => /^(licen[sc]e|copying|unlicense)([._-].*)?$/i.test(x) && TEXTY.test(x)).sort((a, b) => a.length - b.length)[0];
    if (!path) return null;
    const s = text(readFileSync(join(root, path)).subarray(0, 200_000));
    const copyright = s.slice(0, 3000).match(/^\s*((?:copyright|©|\(c\))[^\n]{0,20}\d{4}[^\n]{2,120})/im)?.[1].trim();
    return { path, license: recognise(s), ...(copyright && !/free software foundation/i.test(copyright) ? { copyright } : {}) };
  } catch {
    return null;
  }
}

const ABOUT: [RegExp, Asset['type'][]][] = [
  [/\b(assets?|content|resources?|art(work)?s?)\b|素材|资源|美术/i, ['image', 'audio', 'video', 'model', 'font']],
  [/\b(sprites?|images?|graphics?|textures?|pictures?|icons?|tiles?(et)?s?|illustrations?|backgrounds?)\b|图片|图标|贴图|插画|背景图/i, ['image']],
  [/\b(music|sounds?|audio|sfx|songs?|tracks?|soundtrack)\b|音乐|音效|配乐/i, ['audio']],
  [/\b(models?|mesh(es)?)\b|模型/i, ['model']],
  [/\b(fonts?|typefaces?)\b|字体/i, ['font']],
];
/** Sentences of the readme or credits at the top, such as "Sprites and models are CC0": a clue for files that say nothing themselves. */
function stated(root: string, assets: Asset[], files: string[]) {
  const said: { types: Set<string>; fact: Fact }[] = [];
  for (const path of files) {
    let s: string;
    try {
      s = text(readFileSync(join(root, path)).subarray(0, 300_000));
    } catch {
      continue;
    }
    for (const line of s.split(/\n+|(?<=[.!])\s+(?=[A-Z\u4e00-\u9fff])|(?<=[。！；])/)) {
      if (line.length > 600) continue;
      // Addresses contain words that say nothing about the sentence
      const words = line.replace(/https?:\/\/[^\s"'<>)\]]+/g, ' ');
      const types = new Set(ABOUT.filter(([r]) => r.test(words)).flatMap(([, t]) => t));
      if (!types.size) continue;
      const lic = /licen[sc]|public domain|creative commons|\bCC[- ]?(0|BY)|许可|协议|授权|公有领域/i.test(line) && !/\bnot\b|n’t|n't|\bexcept|\bexcluding\b|不|除外/i.test(line) ? findLicense(line.trim()) ?? recognise(line) ?? findLicense(line.match(/\bMIT\b(?=\W*licen[sc]e)|\bpublic domain\b|公有领域/i)?.[0]) : null;
      const url = [...line.matchAll(/https?:\/\/[^\s"'<>)\]]+/g)].map((m) => m[0].replace(/[.,;]+$/, '')).find((u) => siteOf(u));
      const from = `${path}: ${line.trim().slice(0, 240)}`;
      if (lic) said.push({ types, fact: { key: 'license', value: lic.id, where: 'nearby', from } });
      if (url) said.push({ types, fact: { key: 'source', value: url, where: 'nearby', from } });
    }
  }
  const own = top(root);
  for (const key of ['license', 'source'] as const)
    for (const a of assets) {
      if (a.path.includes('#') || a.facts.some((f) => ['license', 'licenseUrl', 'source', 'copyright', 'author', 'ai'].includes(f.key) && f.where !== 'git' && !said.some((x) => x.fact === f))) continue;
      const l = said.filter((x) => x.fact.key === key && x.types.has(a.type));
      // Several different statements: nobody can tell which one means this file
      if (!l.length || new Set(l.map((x) => x.fact.value)).size !== 1) continue;
      a.facts.push(l[0].fact);
      if (key === 'license' && own?.license?.id === l[0].fact.value && own.copyright) a.facts.push({ key: 'copyright', value: own.copyright, where: 'nearby', from: own.path });
    }
}
/** The same sound or font in another format, lying beside it, tells where this one comes from. */
function siblings(assets: Asset[]) {
  const by = new Map<string, Asset[]>();
  for (const a of assets) if (['font', 'audio', 'video'].includes(a.type) && !a.path.includes('#')) { const k = `${a.type}|${a.path.replace(/\.[^./]+$/, '').toLowerCase()}`; by.set(k, [...(by.get(k) ?? []), a]); }
  // An .svg font is taken for a picture by its name
  for (const a of assets) if (a.type === 'image' && /\.svg$/i.test(a.path)) { const k = `font|${a.path.slice(0, -4).toLowerCase()}`; if (by.has(k)) by.get(k)!.push(a); }
  for (const l of by.values()) {
    const tells = (a: Asset) => a.facts.some((f) => f.where === 'file' && ['license', 'licenseUrl', 'copyright', 'author'].includes(f.key));
    const full = l.find(tells);
    if (full) for (const a of l) if (!tells(a)) for (const f of full.facts) if (f.where === 'file' && ['license', 'licenseUrl', 'copyright', 'author', 'vendor'].includes(f.key)) a.facts.push({ ...f, where: 'nearby', from: full.path });
  }
}

/** Where files were downloaded from: macOS and Windows remember it. */
async function downloads(root: string, assets: Asset[]) {
  const files = assets.filter((a) => !['remote', 'library'].includes(a.type) && !a.path.includes('#'));
  if (process.platform === 'win32') {
    for (const a of files) {
      try {
        const s = readFileSync(join(root, a.path) + ':Zone.Identifier', 'utf8');
        for (const k of ['HostUrl', 'ReferrerUrl']) {
          const u = s.match(new RegExp(`${k}=(https?:\\S+)`))?.[1];
          if (u && !a.facts.some((f) => f.value === u)) a.facts.push({ key: 'source', value: u, where: 'download', from: `Windows ${k}` });
        }
      } catch {
        /* not downloaded */
      }
    }
    return;
  }
  if (process.platform !== 'darwin') return;
  const by = new Map(files.map((a) => [join(root, a.path), a]));
  const all = [...by.keys()];
  for (let i = 0; i < all.length; i += 150) {
    const l = all.slice(i, i + 150);
    // With one file the name is left out, so there are always two
    const out = await run('/usr/bin/xattr', ['-px', 'com.apple.metadata:kMDItemWhereFroms', ...l, l[0]], { maxBuffer: 50_000_000 }).then((r) => r.stdout, (e) => String(e.stdout ?? ''));
    let cur: Asset | undefined;
    let hex = '';
    const flush = () => {
      if (cur && hex) for (const u of plist(Buffer.from(hex, 'hex'))) if (/^https?:/.test(u) && !/^https?:\/\/(127\.|localhost)/.test(u) && !cur.facts.some((f) => f.value === u)) cur.facts.push({ key: 'source', value: u.slice(0, 500), where: 'download', from: 'macOS' });
      hex = '';
    };
    for (const line of out.split('\n')) {
      if (/^([0-9A-F]{2} )*[0-9A-F]{2} ?$/.test(line)) hex += line.replace(/\s/g, '');
      else if (line.trim()) flush(), (cur = by.get(line.replace(/: ?$/, '')));
    }
    flush();
  }
}
/** The texts in a small binary property list. */
function plist(b: Buffer): string[] {
  const out: string[] = [];
  if (b.toString('latin1', 0, 6) !== 'bplist') return out;
  for (let o = 8; o < b.length - 32; ) {
    const m = b[o++];
    let n = m & 15;
    const kind = m >> 4;
    if (n === 15 && [4, 5, 6, 10, 12, 13].includes(kind)) {
      const size = 1 << (b[o++] & 15);
      n = size > 4 ? 0 : b.readUIntBE(o, size);
      o += size;
    }
    if (kind === 5) out.push(b.toString('latin1', o, (o += n)));
    else if (kind === 6) out.push(new TextDecoder('utf-16be').decode(b.subarray(o, (o += n * 2))));
    else if (kind === 10) o += n;
    else break;
  }
  return out;
}

/** Unity writes into its .meta files which package of the Asset Store a file came with. */
function unityOrigin(root: string, assets: Asset[]) {
  for (const a of assets) {
    if (a.path.includes('#') || a.type === 'remote') continue;
    try {
      const s = readFileSync(join(root, a.path + '.meta'), 'utf8');
      const o = s.match(/AssetOrigin:[\s\S]*?productId: (\d+)[\s\S]*?packageName: ([^\n]+)/);
      if (!o || o[1] === '0') continue;
      a.facts.push({ key: 'product', value: o[2].trim(), where: 'engine', from: 'Unity .meta' }, { key: 'source', value: `https://assetstore.unity.com/packages/slug/${o[1]}`, where: 'engine', from: 'Unity .meta' }, { key: 'license', value: 'Unity-Asset-Store', where: 'engine', from: 'Unity .meta' });
    } catch {
      /* no .meta file */
    }
  }
}

/** Who put a file into the repository, when, and with which words. */
export async function addedBy(root: string, path: string): Promise<Fact[]> {
  if (/^https?:/.test(path)) return [];
  try {
    const { stdout } = await run('git', ['-C', root, 'log', '--diff-filter=A', '--follow', '--format=%ad%x09%an%x09%s', '--date=short', '--', path.replace(/#\d+$/, '')], { timeout: 15_000, maxBuffer: 2_000_000 });
    const l = stdout.trim().split('\n').pop();
    return l ? [{ key: 'added', value: l.split('\t').join(' · '), where: 'git', from: 'git' }] : [];
  } catch {
    return [];
  }
}
export const rel = (root: string, p: string) => relative(root, p).split(sep).join('/');
