// The records, the service, the MCP server and the command line, each as it is used: over HTTP, over stdio, as a process.
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const ROOT = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'rs-app-'));
process.env.RIGHTSMITH_HOME = join(dir, 'home');
process.env.RIGHTSMITH_EXPORT_DIR = join(dir, 'out');
const { makeExample } = await import('../app/example.ts');
const { makeServer } = await import('../app/server.ts');
const { Session } = await import('../app/session.ts');
const game = (n: string) => makeExample(join(dir, n), 'en');

let port = 0;
let server: ReturnType<typeof makeServer>;
before(async () => {
  // The port has to be known when the service is made
  const probe = makeServer(0);
  await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r));
  port = (probe.address() as AddressInfo).port;
  await new Promise((r) => probe.close(r));
  server = makeServer(port);
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
});
after(() => {
  server.closeAllConnections();
  server.close();
  rmSync(dir, { recursive: true, force: true });
});
const ask = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Promise<{ status: number; data: any; headers: any }>((ok, no) => {
    const q = request({ host: '127.0.0.1', port, path, method: body === undefined ? 'GET' : 'POST', headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers } }, (r) => {
      const p: Buffer[] = [];
      r.on('data', (c) => p.push(c)).on('end', () => { const s = Buffer.concat(p).toString(); let data: any = s; try { data = JSON.parse(s); } catch { /* text */ } ok({ status: r.statusCode!, data, headers: r.headers }); });
    });
    q.on('error', no);
    q.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  });
const cli = (...a: string[]) => new Promise<{ code: number; out: string }>((ok) => execFile(process.execPath, [join(ROOT, 'cli/main.ts'), ...a, '--lang', 'en'], { env: process.env }, (e, out, err) => ok({ code: e ? Number(e.code) : 0, out: out + err })));

test('the service answers only its own page', async () => {
  assert.equal((await ask('/api/info')).status, 200);
  for (const h of [{ Host: 'evil.example' }, { Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }] as Record<string, string>[]) assert.ok((await ask('/api/open', { folder: dir }, h)).status >= 400, JSON.stringify(h));
  assert.ok((await ask('/api/info', undefined, { Host: 'evil.example' })).status >= 400);
  assert.ok((await ask('/api/open', '{"folder":"/"}', { 'Content-Type': 'text/plain' })).status >= 400);
  assert.ok((await ask('/api/open', '{')).status >= 400);
});
test('the preview gives game files only', async () => {
  const g = game('preview');
  const S = (await ask('/api/open', { folder: g })).data;
  assert.equal(S.overview.release, 'no');
  const f = (p: string, h = {}) => ask(`/api/file?folder=${encodeURIComponent(g)}&path=${encodeURIComponent(p)}`, undefined, h);
  assert.equal((await f('assets/art/hero.png')).status, 200);
  assert.equal((await f('assets/music/village.wav', { Range: 'bytes=0-3' })).status, 206);
  for (const p of ['../home/recent.json', '/etc/passwd', 'package.json', 'rightsmith.json', 'assets/../../x.png']) assert.equal((await f(p)).status, 404, p);
});
test('a person records, settles and writes the credits; what must go cannot be talked away', async () => {
  const g = game('person');
  await ask('/api/open', { folder: g });
  const change = async (...ops: unknown[]) => ask('/api/change', { folder: g, ops });
  const v = (s: any, p: string) => s.verdicts.find((x: any) => x.asset.path === p);
  let r = await change({ op: 'add', records: [{ files: ['assets/art/hero.png'], kind: 'own' }] });
  assert.equal(v(r.data, 'assets/art/hero.png').state, 'ok');
  assert.equal((await change({ op: 'settle', rule: 'font-maker', path: 'assets/fonts/msyh.ttf', hash: v(r.data, 'assets/fonts/msyh.ttf').asset.hash, why: 'I want it' })).status, 400);
  assert.equal((await change({ op: 'add', by: 'person', records: [] })).status, 400);
  // Renaming the game must not forget that it is sold
  r = await change({ op: 'game', game: { name: 'New name' } });
  assert.deepEqual([r.data.ledger.game.name, r.data.ledger.game.commercial], ['New name', true]);
  assert.equal((await ask('/api/write-credits', { folder: g, lang: 'en' })).data.state.credits, 'current');
  assert.doesNotMatch(readFileSync(join(g, 'rightsmith-credits.txt'), 'utf8'), /Village Morning/, 'not confirmed yet');
  // The file changes: the question is open again
  appendFileSync(join(g, 'assets/art/hero.png'), 'x');
  assert.equal(v((await ask('/api/state', { folder: g, fresh: true })).data, 'assets/art/hero.png').state, 'check');
  for (const kind of ['credits', 'steam', 'report', 'csv']) assert.ok(existsSync((await ask('/api/save', { folder: g, kind, lang: 'zh' })).data.path), kind);
});
test('one record for thousands of files stays quick', async () => {
  const g = game('many');
  const png = readFileSync(join(g, 'assets/art/hero.png'));
  for (let i = 0; i < 4000; i++) writeFileSync(join(g, 'assets/art', `s${i}.png`), Buffer.concat([png, Buffer.from(String(i))]));
  await ask('/api/open', { folder: g });
  const t = Date.now();
  const r = await ask('/api/change', { folder: g, ops: [{ op: 'add', records: [{ files: ['assets/art/**'], kind: 'own' }] }] });
  assert.equal(r.status, 200);
  assert.ok(r.data.overview.counts.ok >= 4000);
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
});
test('a connection is never closed for being idle: the program may just have been busy', () => assert.equal(server.keepAliveTimeout, 0));
test('two programs change the records at once and nothing is lost', async () => {
  const g = game('race');
  const code = `import('${pathToFileURL(join(ROOT, 'app/session.ts')).href}').then(async({Session})=>{const s=new Session(process.argv[1]);for(let i=0;i<15;i++)s.change({op:'add',by:'person',records:[{files:['f'+process.argv[2]+'-'+i],kind:'own'}]})})`;
  await Promise.all([1, 2, 3].map((n) => new Promise<void>((ok, no) => spawn(process.execPath, ['-e', code, g, String(n)], { env: process.env, stdio: 'inherit' }).on('exit', (c) => (c ? no(new Error(String(c))) : ok())))));
  assert.equal(new Session(g).file.read().records.length, 45);
  assert.deepEqual(readdirSync(g).filter((x) => /lock|tmp|bak/.test(x)), []);
});
test('an assistant over MCP: suggests, cannot confirm, cannot loosen anything unseen', async () => {
  const g = game('mcp');
  const c = new Client({ name: 't', version: '1' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'mcp/main.ts')], env: process.env as Record<string, string>, stderr: 'ignore' }));
  try {
    const call = async (name: string, a: object = {}) => { const r: any = await c.callTool({ name, arguments: a as never }); const s = r.content[0].text; return { error: !!r.isError, text: s, data: (() => { try { return JSON.parse(s); } catch { return null; } })(), content: r.content }; };
    const names = (await c.listTools()).tools.map((t) => t.name);
    assert.equal(names.length, 12);
    assert.ok(!names.some((n) => /confirm|settle|agree/.test(n)));
    assert.match((await call('scan_game', { folder: g })).data.result, /Do not release/);
    assert.equal((await call('get_asset', { path: 'assets/art/hero.png', show: true })).content[1].type, 'image');
    assert.ok((await call('suggest_records', { records: [{ files: ['nothing/**'], kind: 'own' }] })).error);
    const r = await call('suggest_records', { records: [{ files: ['assets/music/battle.wav', 'assets/art/hero.png'], kind: 'own', evidence: 'e', confirmed: { at: 'x', files: {} } }] });
    // A confirmation smuggled into a suggestion is refused or dropped
    if (r.error) assert.ok(!(await call('suggest_records', { records: [{ files: ['assets/music/battle.wav', 'assets/art/hero.png'], kind: 'own', evidence: 'the user said so' }] })).error);
    assert.ok((await call('suggest_records', { records: [{ files: ['assets/art/hero.png'], kind: 'own' }] })).error, 'no evidence');
    const s = new Session(g);
    let v = await s.view(true);
    assert.ok(v.ledger.records.every((x) => !x.confirmed));
    assert.equal(v.verdicts.find((x) => x.asset.path === 'assets/music/battle.wav')!.state, 'block');
    await call('set_game', { commercial: false });
    await call('exclude_files', { patterns: ['assets', 'src', 'index.html'] });
    v = await s.view(true);
    assert.deepEqual([v.ledger.game.commercial, v.ledger.exclude, Object.keys(v.ledger.proposed).sort()], [true, [], ['commercial', 'exclude']]);
    assert.equal(v.overview.release, 'no');
    // Only a person can put them into effect
    s.change({ op: 'agree', yes: true });
    v = await s.view(true);
    assert.deepEqual([v.ledger.game.commercial, v.ledger.exclude.length, v.ledger.proposed], [false, 3, {}]);
    s.change({ op: 'game', game: { commercial: true }, by: 'person' });
    // What a person has confirmed is out of its reach
    await call('exclude_files', { patterns: [] });
    await s.view(true);
    const id = v.ledger.records[0].id;
    await s.confirm([id]);
    assert.ok((await call('withdraw_suggestions', { ids: [id] })).error);
    assert.ok((await call('list_assets', { state: ['unknown'], limit: 5 })).data.total >= 0);
    for (const n of ['licenses', 'list_records', 'steam_ai_disclosure', 'release_check', 'write_credits']) assert.ok(!(await call(n)).error, n);
  } finally {
    await c.close();
  }
});
test('command line: exit codes, report, and no confirmation without a person', async () => {
  const g = game('cli');
  assert.equal((await cli('check', g)).code, 1);
  const j = await cli('check', g, '--json');
  assert.equal(JSON.parse(j.out).result, 'no');
  const other = join(dir, 'elsewhere.json');
  new Session(g, other).change({ op: 'exclude', exclude: ['assets/fonts/msyh.ttf', 'assets/music/battle.wav'], by: 'person' });
  assert.equal((await cli('check', g, '--ledger', other)).code, 0);
  assert.equal((await cli('check', g, '--strict', '--ledger', other)).code, 2);
  assert.equal((await cli('report', g, '--out', join(dir, 'r.html'))).code, 0);
  assert.match(readFileSync(join(dir, 'r.html'), 'utf8'), /battle\.wav/);
  new Session(g).change({ op: 'add', by: 'ai', records: [{ files: ['assets/art/hero.png'], kind: 'own' }] });
  const c = await cli('confirm', g);
  assert.equal(c.code, 70);
  assert.match(c.out, /needs a person/);
  assert.equal((await cli('nonsense')).code, 64);
  assert.equal((await cli('check', join(dir, 'gone'))).code, 70);
});
test('a check leaves the game’s folder as it was', async () => {
  const g = game('clean');
  rmSync(join(g, 'rightsmith.json'));
  const list = () => readdirSync(g, { recursive: true }).sort().join();
  const before = list();
  await cli('check', g);
  assert.equal(list(), before);
  writeFileSync(join(g, 'rightsmith.json'), '{broken');
  assert.equal((await cli('check', g)).code, 70);
  assert.equal(readFileSync(join(g, 'rightsmith.json'), 'utf8'), '{broken', 'a damaged ledger is not overwritten');
});
