// Local service for the interface. Listens on 127.0.0.1 only.
// - Checks the Host header (DNS rebinding) and the Origin of every request.
// - Changes must be JSON, which forms of other websites cannot send.
// - Files are served only if the last scan of an opened game lists them.
import { updates } from './update.ts';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { basename, dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { APP_VERSION, gameChange, recordInput, UserError, type Lang } from '../core/model.ts';
import { addedBy } from '../core/scan.ts';
import { LICENSES } from '../core/licenses.ts';
import { aiDisclosure, creditsText, leftOut } from '../core/output.ts';
import { Session, home } from './session.ts';
import { forget, recent, remember } from './recent.ts';
import { makeExample } from './example.ts';

const SELF = fileURLToPath(import.meta.url);
export const APP_ROOT = process.env.RIGHTSMITH_APP_ROOT || join(dirname(SELF), '..');
const MCP_ENTRY = SELF.endsWith('.mjs') ? join(dirname(SELF), 'mcp.mjs') : join(APP_ROOT, 'mcp', 'main.ts');
const DIST = join(APP_ROOT, 'dist');
const MAX_BODY = 20_000_000;
const exportDir = () => process.env.RIGHTSMITH_EXPORT_DIR || join(homedir(), 'Downloads');

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif', svg: 'image/svg+xml', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' };

const opSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add'), records: z.array(recordInput).min(1).max(1000) }),
  z.strictObject({ op: z.literal('edit'), id: z.string(), record: recordInput }),
  z.strictObject({ op: z.literal('remove'), ids: z.array(z.string()).min(1).max(20000) }),
  z.strictObject({ op: z.literal('confirm'), ids: z.array(z.string()).min(1).max(20000) }),
  z.strictObject({ op: z.literal('game'), game: gameChange }),
  z.strictObject({ op: z.literal('exclude'), exclude: z.array(z.string().max(1000)).max(500) }),
  z.strictObject({ op: z.literal('agree'), yes: z.boolean() }),
  z.strictObject({ op: z.literal('settle'), rule: z.string(), path: z.string(), hash: z.string(), why: z.string().trim().min(3).max(1000) }),
  z.strictObject({ op: z.literal('unsettle'), rule: z.string(), path: z.string() }),
]);
/** Findings that a person may settle with a reason. Whatever must go stays, and a missing source needs a record. */
const FIXED = new Set(['unknown', 'unrecorded', 'unconfirmed', 'new-file', 'changed', 'non-commercial', 'copyleft', 'no-changes', 'font-maker', 'ai-plan', 'library-license', 'container', 'remote']);

export function makeServer(port: number) {
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const origins = new Set([...[...hosts].map((h) => `http://${h}`), 'http://127.0.0.1:5173', 'http://localhost:5173']);
  const sessions = new Map<string, Session>();
  const saved = new Set<string>();
  const get = (folder: unknown): Session => {
    if (typeof folder !== 'string' || !folder.trim()) throw new UserError('Which folder?', '请指定文件夹。');
    const old = sessions.get(folder);
    if (old && existsSync(old.root)) return old;
    const s = new Session(folder);
    const same = sessions.get(s.root) ?? s;
    sessions.set(s.root, same);
    return same;
  };

  const send = (res: ServerResponse, code: number, body: unknown, type = 'application/json; charset=utf-8') => {
    // Made first: if this fails, an error can still be sent
    const data = typeof body === 'string' || body instanceof Buffer ? body : JSON.stringify(body);
    if (res.headersSent) return void res.destroy();
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
    res.end(data);
  };
  const readBody = (req: IncomingMessage) =>
    new Promise<any>((ok, no) => {
      const parts: Buffer[] = [];
      let n = 0;
      req.on('data', (c: Buffer) => {
        n += c.length;
        if (n > MAX_BODY) return no(new UserError('The request is too large.', '请求太大。')), req.destroy();
        parts.push(c);
      });
      req.on('end', () => {
        try {
          ok(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {});
        } catch {
          no(new UserError('Malformed request.', '请求格式不正确。'));
        }
      });
      req.on('error', no);
    });
  const page = (res: ServerResponse, path: string) => {
    if (!existsSync(DIST)) return send(res, 200, '<h1>Interface not built</h1><p>Run <code>npm run build</code> first.</p>', 'text/html; charset=utf-8');
    const p = path === '/' || !extname(path) ? '/index.html' : decodeURIComponent(path);
    const file = normalize(join(DIST, p));
    if (!file.startsWith(DIST + sep) || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, 'Not found', 'text/plain');
    const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' }[extname(file)] ?? 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'", 'Cache-Control': p === '/index.html' ? 'no-store' : 'public, max-age=31536000, immutable' });
    res.end(readFileSync(file));
  };

  /** A file of the game, for the preview. */
  const preview = async (req: IncomingMessage, res: ServerResponse, url: URL) => {
    const s = get(url.searchParams.get('folder'));
    const path = url.searchParams.get('path') ?? '';
    const v = await s.view();
    const known = v.scan.assets.find((a) => a.path === path);
    const type = MIME[extname(path).slice(1).toLowerCase()];
    const file = known && type && !path.includes('#') ? s.inside(path) : null;
    if (!file) return send(res, 404, { error: 'No preview' });
    const size = statSync(file).size;
    const r = String(req.headers.range ?? '').match(/^bytes=(\d*)-(\d*)$/);
    const from = r ? (r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2]))) : 0;
    const to = r && r[1] && r[2] ? Math.min(size - 1, Number(r[2])) : size - 1;
    if (from > to && size) return send(res, 416, { error: 'Range' });
    // A picture of the game must not run scripts here
    res.writeHead(r ? 206 : 200, { 'Content-Type': type, 'Content-Length': Math.max(0, to - from + 1), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", ...(r ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}) });
    if (req.method === 'HEAD' || !size) return res.end();
    createReadStream(file, { start: from, end: to }).on('error', () => res.destroy()).pipe(res);
  };

  const state = async (s: Session, fresh = false) => {
    const v = await s.view(fresh);
    // Licence texts are long and only needed in the credits
    // One record may cover thousands of files: it is sent once, and the files name it
    const verdicts = v.verdicts.map(({ record, ...x }) => ({ ...x, ...(record ? { recordId: record.id } : {}), ...(x.asset.library?.licenseText ? { asset: { ...x.asset, library: { ...x.asset.library, licenseText: undefined } } } : {}) }));
    const ledger = { ...v.ledger, records: v.ledger.records.map((r) => (r.confirmed ? { ...r, confirmed: { at: r.confirmed.at, files: {} } } : r)) };
    return { root: s.root, stamp: s.file.stamp(), engine: v.scan.engine, scannedAt: v.scan.at, files: v.scan.files, shipping: v.scan.shipping, skipped: v.scan.skipped, ledger, verdicts, overview: v.overview, credits: v.credits };
  };
  const lang = (b: any): Lang => (b?.lang === 'zh' ? 'zh' : 'en');

  const open = (p: string, select = false) => {
    const [cmd, a] = process.platform === 'darwin' ? ['open', select ? ['-R', p] : [p]] : process.platform === 'win32' ? ['explorer', [select ? `/select,${p}` : p]] : ['xdg-open', [select ? dirname(p) : p]];
    spawn(cmd as string, a as string[], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  };
  /** The folder dialog of the system; empty when it was closed. */
  const choose = () =>
    new Promise<string>((ok, no) => {
      const zh = Intl.DateTimeFormat().resolvedOptions().locale.startsWith('zh');
      const title = zh ? '选择游戏项目的文件夹' : 'Choose the folder of the game';
      const [cmd, a] =
        process.platform === 'darwin'
          ? ['osascript', ['-e', 'activate', '-e', `POSIX path of (choose folder with prompt "${title}")`]]
          : process.platform === 'win32'
            ? ['powershell', ['-NoProfile', '-STA', '-Command', `Add-Type -AssemblyName System.Windows.Forms; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $d=New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description='${title}'; if($d.ShowDialog() -eq 'OK'){$d.SelectedPath}`]]
            : ['zenity', ['--file-selection', '--directory', `--title=${title}`]];
      execFile(cmd as string, a as string[], { timeout: 600_000 }, (e, out) => {
        if (e && (e as NodeJS.ErrnoException).code === 'ENOENT') no(new UserError('There is no folder dialog on this system. Type the path instead.', '这个系统没有文件夹选择窗口，请直接输入路径。'));
        else ok(String(out ?? '').trim());
      });
    });

  const update = updates('rightsmith', APP_VERSION, home());
  type Handler = (b: any) => Promise<unknown> | unknown;
  const POST: Record<string, Handler> = {
    '/api/update': (b) => (typeof b.auto === 'boolean' ? update.setAuto(b.auto) : b.open === true ? (open(update.page), update.get()) : update.check()),
    '/api/open': async (b) => {
      const s = get(b.folder);
      const r = await state(s, true);
      remember(s.root);
      return r;
    },
    '/api/state': async (b) => state(get(b.folder), b.fresh === true),
    '/api/progress': (b) => get(b.folder).progress ?? {},
    '/api/stamp': (b) => ({ stamp: get(b.folder).file.stamp() }),
    '/api/change': async (b) => {
      const s = get(b.folder);
      const p = z.array(opSchema).min(1).max(500).safeParse(b.ops);
      if (!p.success) {
        const i = p.error.issues[0];
        throw new UserError(`Invalid change (${i?.path.join('.')}: ${i?.message}).`, `修改无效（${i?.path.join('.')}：${i?.message}）。`);
      }
      for (const o of p.data) {
        if (o.op === 'confirm') await s.confirm(o.ids);
        else if (o.op === 'add') {
          // What a person fills in here is confirmed at once: it is their own statement
          const { ids } = s.change({ ...o, by: 'person' });
          await s.confirm(ids);
        } else if (o.op === 'edit') {
          s.change({ ...o, by: 'person' });
          await s.confirm([o.id]);
        } else if (o.op === 'remove') s.change({ ...o, by: 'person' });
        else if (o.op === 'settle' && FIXED.has(o.rule)) throw new UserError('This cannot be settled with a note.', '这一项不能只靠说明来处理。');
        else if (o.op === 'game' || o.op === 'exclude') s.change({ ...o, by: 'person' });
        else s.change(o);
      }
      return state(s, p.data.some((o) => o.op === 'exclude' || o.op === 'agree'));
    },
    '/api/history': async (b) => ({ facts: await addedBy(get(b.folder).root, String(b.path ?? '')) }),
    '/api/credits': async (b) => {
      const v = await get(b.folder).view();
      return { text: creditsText(v.verdicts, v.ledger, lang(b)), leftOut: leftOut(v.verdicts), steam: aiDisclosure(v.verdicts, lang(b)) };
    },
    '/api/write-credits': async (b) => {
      const s = get(b.folder);
      const r = await s.writeCredits(lang(b));
      saved.add(r.path);
      return { path: r.path, name: basename(r.path), state: await state(s) };
    },
    '/api/save': async (b) => {
      const kind = z.enum(['credits', 'steam', 'report', 'csv']).parse(b.kind);
      const r = await get(b.folder).output(kind, lang(b));
      const dir = exportDir();
      mkdirSync(dir, { recursive: true });
      const ext = extname(r.name);
      let path = join(dir, r.name);
      for (let k = 2; existsSync(path); k++) path = join(dir, `${basename(r.name, ext)} (${k})${ext}`);
      writeFileSync(path, r.data, { flag: 'wx' });
      saved.add(path);
      return { path, name: basename(path) };
    },
    '/api/reveal': (b) => {
      const p = saved.has(b.path) ? String(b.path) : typeof b.asset === 'string' ? get(b.folder).inside(b.asset) : null;
      if (!p) throw new UserError('File not found.', '找不到这个文件。');
      open(p, true);
      return { ok: true };
    },
    '/api/choose': async () => ({ folder: await choose() }),
    '/api/example': async (b) => ({ folder: makeExample(join(home(), 'example'), lang(b)) }),
    '/api/forget': (b) => (forget(String(b.folder ?? '')), { recent: recent() }),
    // The window of the desktop app does not open other pages itself
    '/api/browse': (b) => {
      if (typeof b.url !== 'string' || !/^https?:\/\/[^\s"'<>]+$/.test(b.url) || !URL.canParse(b.url)) throw new UserError('This is no web address.', '这不是网址。');
      open(new URL(b.url).href);
      return { ok: true };
    },
    '/api/selftest': (b) => {
      if (process.env.RIGHTSMITH_SELFTEST !== '1') throw new UserError('Not found.', '找不到。');
      const line = JSON.stringify({ at: new Date().toISOString(), ...b });
      console.log(`[selftest] ${line}`);
      mkdirSync(home(), { recursive: true });
      appendFileSync(join(home(), 'selftest.log'), `${line}\n`);
      return { ok: true };
    },
  };

  const server = createServer(async (req, res) => {
    try {
      const host = req.headers.host ?? '';
      if (!hosts.has(host)) return send(res, 403, { error: 'Forbidden host' });
      const url = new URL(req.url ?? '/', `http://${host}`);
      const get_ = req.method === 'GET' || req.method === 'HEAD';
      const origin = req.headers.origin;
      if (origin && !origins.has(origin)) return send(res, 403, { error: 'Forbidden origin' });
      const site = req.headers['sec-fetch-site'];
      if (url.pathname.startsWith('/api/') && (site === 'cross-site' || site === 'same-site')) return send(res, 403, { error: 'Forbidden origin' });
      if (get_) {
        if (url.pathname === '/api/update') return send(res, 200, await update.get());
        if (url.pathname === '/api/info') return send(res, 200, { version: APP_VERSION, desktop: process.env.RIGHTSMITH_DESKTOP === '1', recent: recent(), licenses: LICENSES, mcp: { command: process.execPath, args: [MCP_ENTRY] } });
        if (url.pathname === '/api/file') return await preview(req, res, url);
        if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'Not found' });
        return page(res, url.pathname);
      }
      const h = req.method === 'POST' ? POST[url.pathname] : undefined;
      if (!h) return send(res, 404, { error: 'Not found' });
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return send(res, 415, { error: 'JSON required' });
      send(res, 200, await h(await readBody(req)));
    } catch (e: any) {
      if (e instanceof UserError) return send(res, 400, { error: e.message, zh: e.zh });
      console.error(e);
      send(res, 500, { error: `Unexpected error: ${e?.message ?? e}`, zh: `意外错误：${e?.message ?? e}` });
    }
  });
  // A large game can keep this program busy for longer than the usual 5 seconds. It must not take the connection
  // for idle then and drop a request that has just come in.
  server.keepAliveTimeout = 0;
  return server;
}
