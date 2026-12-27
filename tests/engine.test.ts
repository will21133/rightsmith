// The files in fixtures/ were written by other programs (fontTools, Pillow, mutagen, afconvert), so the readers are not checked against themselves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { emptyLedger, ledgerSchema, matches, parseLedger, type Asset, type Fact, type Ledger, type RecordInput } from '../core/model.ts';
import { findLicense } from '../core/licenses.ts';
import { scan } from '../core/scan.ts';
import { judge, judgeAll, overview } from '../core/judge.ts';
import { aiDisclosure, creditsText, csv, reportHtml } from '../core/output.ts';
import { choose } from '../core/packages.ts';

const FIX = join(import.meta.dirname, 'fixtures');
const tmp = (files: Record<string, string | Buffer | null>) => {
  const d = mkdtempSync(join(tmpdir(), 'rs-'));
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(d, p)), { recursive: true });
    if (c === null) copyFileSync(join(FIX, p.split('/').pop()!), join(d, p));
    else writeFileSync(join(d, p), c);
  }
  return d;
};
const run = async <T,>(files: Record<string, string | Buffer | null>, f: (a: Map<string, Asset>, root: string) => T | Promise<T>) => {
  const d = tmp(files);
  try {
    const s = await scan(d, {});
    return await f(new Map(s.assets.map((a) => [a.path, a])), d);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
const val = (a: Asset | undefined, k: Fact['key']) => a?.facts.filter((f) => f.key === k).map((f) => f.value) ?? [];
const asset = (o: Partial<Asset> = {}, ...facts: [Fact['key'], string, Fact['where']?][]): Asset => ({ path: 'a/x.png', type: 'image', bytes: 9, hash: 'h1', ships: true, ...o, facts: facts.map(([key, value, where = 'file']) => ({ key, value, where, from: 't' })) });
const ledger = (game: Partial<Ledger['game']> = {}, rec?: Partial<RecordInput> & { confirmed?: unknown; by?: string }, more: object = {}): Ledger =>
  ledgerSchema.parse({ ...emptyLedger('G'), game: { name: 'G', commercial: true, ...game }, records: rec ? [{ files: ['a/**'], kind: 'licensed', id: 'r1', by: 'person', at: 'x', confirmed: { at: 'x', files: { 'a/x.png': 'h1', 'a/x.ttf': 'h1', 'a/x.mp3': 'h1' } }, ...rec }] : [], ...more });
const ctx = { exists: (p: string) => p === 'legal/ok.pdf' };
const rules = (a: Asset, l: Ledger) => { const v = judge(a, l, ctx); return { state: v.state, rules: v.findings.filter((f) => f.level !== 'info').map((f) => `${f.rule}:${f.level}`).sort() }; };

test('fonts: names, licence and embedding, in every packing', () =>
  run({ 'f/probe.ttf': null, 'g/probe.woff': null, 'h/probe.woff2': null }, (a) => {
    for (const p of ['f/probe.ttf', 'g/probe.woff', 'h/probe.woff2']) {
      const x = a.get(p);
      assert.equal(x?.family, 'Probe Sans', p);
      assert.match(val(x, 'copyright')[0], /^Copyright 2024 The Probe Authors/);
      assert.match(val(x, 'embedding')[0], /fsType 4/);
      assert.equal(judge(x!, ledger(), ctx).license?.id, 'OFL-1.1');
    }
  }));
test('pictures: text fields, EXIF, licence and AI sign in XMP', () =>
  run({ 'i/probe.png': null, 'i/probe.jpg': null, 'i/probe.webp': null, 'i/probe-ai.jpg': null }, (a) => {
    assert.deepEqual(val(a.get('i/probe.png'), 'copyright'), ['© 安娜']);
    assert.match(val(a.get('i/probe.png'), 'ai')[0], /probe-xl/);
    for (const p of ['i/probe.jpg', 'i/probe.webp']) {
      assert.ok(val(a.get(p), 'author').includes('Ana Probe'), p);
      assert.equal(judge(a.get(p)!, ledger(), ctx).state, 'block', `${p}: non-commercial`);
    }
    const ai = a.get('i/probe-ai.jpg')!;
    assert.equal(val(ai, 'ai').length > 0, true);
    assert.equal(judge(ai, ledger(), ctx).license?.id, 'CC-BY-NC-4.0');
  }));
test('sounds: ID3, WAV, MP4 and FLAC', () =>
  run({ 's/probe.mp3': null, 't/probe.wav': null, 'u/probe.m4a': null, 'v/probe.flac': null }, (a) => {
    for (const x of a.values()) assert.deepEqual(val(x, 'author'), ['Ana Probe'], x.path);
    for (const p of ['t/probe.wav', 'u/probe.m4a', 'v/probe.flac']) assert.deepEqual(val(a.get(p), 'title'), ['探针'], p);
    assert.equal(judge(a.get('s/probe.mp3')!, ledger(), ctx).license?.id, 'CC-BY-4.0');
    assert.equal(judge(a.get('v/probe.flac')!, ledger(), ctx).license?.id, 'CC-BY-SA-4.0');
  }));
test('damaged and wrongly named files are reported, not passed', () =>
  run({ 'x/a.png': 'not a picture', 'x/b.ttf': Buffer.concat([Buffer.from([0, 1, 0, 0, 255, 255]), Buffer.alloc(40, 255)]), 'x/c.mp3': '', 'x/d.glb': Buffer.from('glTF\x02\0\0\0\xff\xff\xff\x7f', 'latin1'), 'x/e.wav': Buffer.from('RIFF\xff\xff\xff\xffWAVELIST\xff\xff\xff\xffINFO', 'latin1') }, (a) => {
    assert.equal(a.size, 5);
    for (const x of a.values()) assert.notEqual(judge(x, ledger(), ctx).state, 'ok', x.path);
    assert.equal(a.get('x/a.png')!.broken, true);
  }));
test('licence files and readmes beside assets, and other formats of one file', () =>
  run({ 'pack/License.txt': 'Creative Commons Zero, CC0\nhttp://creativecommons.org/publicdomain/zero/1.0/', 'pack/a.png': PNG(1), 'README.md': '# Game\nCode is under the GPL 3.0. Sprites are CC-BY 4.0 by Foo.\nThe music is not under the MIT licence.\n', 'art/b.png': PNG(2), 'art/c.mid': 'MThd', 'fonts/probe.ttf': null, 'fonts/probe.eot': 'x' }, (a) => {
    assert.equal(val(a.get('pack/a.png'), 'license')[0], 'CC0-1.0');
    assert.deepEqual(val(a.get('art/b.png'), 'license'), ['CC-BY-4.0']);
    assert.deepEqual(val(a.get('art/c.mid'), 'license'), []);
    assert.equal(judge(a.get('art/b.png')!, ledger(), ctx).state, 'check', 'only a clue');
    assert.ok(val(a.get('fonts/probe.eot'), 'copyright').length);
  }, ));
test('Unity origin, Sketchfab model, embedded data, addresses, libraries', () =>
  run({
    'ProjectSettings/ProjectVersion.txt': 'm_EditorVersion: 6000.0.1f1', 'Assets/T/r.png': PNG(3),
    'Assets/T/r.png.meta': 'guid: 1\nAssetOrigin:\n  serializedVersion: 1\n  productId: 103349\n  packageName: Sunny Land\n  packageVersion: 1.2\n  assetPath: Assets/T/r.png\n  uploadId: 1\n',
    'Assets/m.gltf': JSON.stringify({ asset: { version: '2.0', extras: { author: 'Ren', license: 'CC-BY-NC-4.0 (http://creativecommons.org/licenses/by-nc/4.0/)', source: 'https://sketchfab.com/3d-models/x', title: 'Stool' } } }),
  }, (a) => {
    assert.equal(judge(a.get('Assets/T/r.png')!, ledger(), ctx).license?.id, 'Unity-Asset-Store');
    assert.equal(judge(a.get('Assets/m.gltf')!, ledger(), ctx).state, 'block');
    assert.deepEqual(val(a.get('Assets/m.gltf'), 'author'), ['Ren']);
  }));
test('npm: what the game needs, with licence; what is missing is said', () =>
  run({
    'index.html': '<img src="https://cdn.example.net/a.png"><!-- --><p>', 'package.json': JSON.stringify({ dependencies: { gpl: '1', two: '1', gone: '1' }, devDependencies: { dev: '1' } }),
    'node_modules/gpl/package.json': JSON.stringify({ version: '1.0.0', license: 'GPL-3.0-only' }), 'node_modules/two/package.json': JSON.stringify({ version: '1.0.0', license: '(GPL-3.0 OR MIT)' }), 'node_modules/dev/package.json': JSON.stringify({ license: 'GPL-3.0' }),
  }, (a) => {
    assert.equal(judge(a.get('node_modules/gpl')!, ledger(), ctx).state, 'block');
    assert.equal(judge(a.get('node_modules/gpl')!, ledger({ openSource: true }), ctx).state, 'ok');
    assert.equal(judge(a.get('node_modules/two')!, ledger(), ctx).state, 'ok');
    assert.equal(a.has('node_modules/dev'), false);
    assert.match(judge(a.get('node_modules/gone')!, ledger(), ctx).findings[0].what.en, /not installed/);
    assert.ok(a.has('https://cdn.example.net/a.png'));
    assert.equal(choose('(AGPL-3.0 OR Apache-2.0)'), 'Apache-2.0');
  }));

test('licence names in many spellings', () => {
  for (const [s, id] of [['http://creativecommons.org/licenses/by-nc-sa/3.0/', 'CC-BY-NC-SA-3.0'], ['CC BY 4.0', 'CC-BY-4.0'], ['Creative Commons Attribution-NonCommercial 4.0 International', 'CC-BY-NC-4.0'], ['知识共享 署名-非商业性使用 4.0', 'CC-BY-NC-4.0'], ['CC0', 'CC0-1.0'], ['GPL-3.0-or-later', 'GPL-3.0'], ['MIT License', 'MIT'], ['Apache License 2.0', 'Apache-2.0'], ['SIL Open Font License', 'OFL-1.1']]) assert.equal(findLicense(s)?.id, id, s);
  for (const s of ['', 'All rights reserved', 'free', 'Admittedly', 'permit']) assert.equal(findLicense(s), null, s);
});

test('without a stated source nothing passes', () => {
  assert.deepEqual(rules(asset(), ledger()), { state: 'unknown', rules: ['unknown:unknown'] });
  assert.equal(rules(asset({}, ['license', 'CC0-1.0']), ledger()).state, 'check');
  assert.equal(rules(asset(), ledger({}, { kind: 'own' })).state, 'ok');
});
test('a confirmed record holds only for the file as it was', () => {
  assert.deepEqual(rules(asset({ hash: 'h2' }), ledger({}, { kind: 'own' })).rules, ['changed:check']);
  assert.deepEqual(rules(asset({ path: 'a/new.png' }), ledger({}, { kind: 'own' })).rules, ['new-file:check']);
});
test('what the licence forbids', () => {
  const nc = { license: 'CC-BY-NC-4.0', author: 'X' };
  assert.equal(rules(asset(), ledger({}, nc)).state, 'block');
  assert.equal(rules(asset(), ledger({ commercial: null }, nc)).state, 'check');
  assert.equal(rules(asset(), ledger({ commercial: false }, nc)).state, 'ok');
  assert.equal(rules(asset(), ledger({}, { license: 'CC-BY-ND-4.0', author: 'X', modified: true })).state, 'block');
  assert.equal(rules(asset({ path: 'a/x.mp3', type: 'audio' }), ledger({}, { license: 'CC-BY-ND-4.0', author: 'X' })).state, 'check');
  assert.deepEqual(rules(asset(), ledger({}, { license: 'CC-BY-4.0' })).rules, ['no-author:check']);
  assert.deepEqual(rules(asset(), ledger({}, { license: 'House rules' })).rules, ['other-license:check']);
});
test('bought and commissioned works need their paper', () => {
  assert.deepEqual(rules(asset(), ledger({}, { kind: 'purchased' })).rules, ['proof:check']);
  assert.deepEqual(rules(asset(), ledger({}, { kind: 'purchased', proof: ['legal/gone.pdf'] })).rules, ['proof-missing:check']);
  assert.equal(rules(asset(), ledger({}, { kind: 'commissioned', author: 'X', proof: ['legal/ok.pdf'] })).state, 'ok');
});
test('fonts of system makers', () => {
  const f = asset({ path: 'a/x.ttf', type: 'font', family: 'Microsoft YaHei' }, ['copyright', '© Microsoft Corporation']);
  assert.equal(rules(f, ledger()).state, 'block');
  assert.equal(rules(f, ledger({}, { license: 'OFL-1.1' })).state, 'block', 'a wrong record does not help');
  assert.equal(rules(f, ledger({}, { kind: 'purchased', proof: ['legal/ok.pdf'] })).state, 'ok');
});
test('records that contradict the file', () => {
  const f = asset({}, ['copyright', '© Mika']);
  assert.deepEqual(rules(f, ledger({}, { kind: 'own' })).rules, ['contradiction:check']);
  assert.deepEqual(rules(f, ledger({}, { kind: 'own', author: 'Mika' })).rules, ['contradiction:check'], 'naming the stranger explains nothing');
  assert.equal(rules(asset({}, ['author', 'Mika']), ledger({}, { kind: 'own' })).state, 'check');
  assert.equal(rules(f, ledger({ own: ['mika'] }, { kind: 'own' })).state, 'ok');
  assert.deepEqual(rules(asset({}, ['ai', 'Midjourney']), ledger({}, { kind: 'own' })).rules, ['ai-unsaid:check']);
  assert.deepEqual(rules(asset({}, ['license', 'CC-BY-NC-4.0']), ledger({}, { license: 'CC0-1.0' })).rules, ['license-differs:check']);
});
test('AI services: the free plan', () => {
  const r = (aiTool: string, g = {}) => rules(asset(), ledger(g, { kind: 'ai', aiTool }));
  assert.equal(r('Suno').state, 'check');
  assert.equal(r('Suno, free plan').state, 'block');
  assert.equal(r('Suno，免费').state, 'block');
  assert.equal(r('Suno, Pro plan').state, 'ok');
  assert.equal(r('Suno', { commercial: false }).state, 'ok');
  assert.equal(r('').state, 'check');
});
test('an unconfirmed suggestion hides nothing', () => {
  const f = asset({}, ['license', 'CC-BY-NC-4.0']);
  assert.equal(rules(f, ledger()).state, 'block');
  assert.equal(rules(f, ledger({}, { kind: 'own', by: 'ai', confirmed: null })).state, 'block');
  assert.equal(rules(asset(), ledger({}, { kind: 'own', by: 'ai', confirmed: null })).state, 'check');
});
test('an assistant’s proposals have no effect until agreed to', () => {
  const l = ledger({}, { license: 'CC-BY-NC-4.0', author: 'X' }, { proposed: { commercial: false, exclude: ['a'] } });
  assert.equal(rules(asset(), l).state, 'block');
  assert.match(overview([], l, 'unneeded').notes.map((n) => n.what.en).join(), /no effect until you agree/);
});
test('the licence of the project itself', () => {
  const o = (g: object) => overview([], ledger(g), 'unneeded', { path: 'LICENSE', id: 'GPL-3.0' });
  assert.equal(o({}).release, 'open');
  assert.equal(o({ openSource: true }).release, 'ready');
  assert.equal(overview([], ledger(), 'unneeded', { path: 'LICENSE', id: 'MIT' }).release, 'ready');
});
test('a Chinese readme: each sentence speaks for itself', () =>
  run({ 'README.md': '所有美术均为程序生成。字体请换成开源字体（OFL 协议）。音乐使用 CC BY 4.0 许可；模型未注明。', 'art/a.png': PNG(5), 'm/a.mid': 'MThd', 'm/a.obj': 'v 0 0 0' }, (a) => {
    assert.deepEqual(val(a.get('art/a.png'), 'license'), []);
    assert.deepEqual(val(a.get('m/a.mid'), 'license'), ['CC-BY-4.0']);
    assert.deepEqual(val(a.get('m/a.obj'), 'license'), []);
  }));
test('lists that a project keeps about its own files', () =>
  run({
    'assets/ART_SOURCES.json': JSON.stringify({ tool: 'OpenAI ImageGen', method: 'cut out by hand', groups: [{ id: 'hero', assets: ['hero.png'], prompt: 'a ship' }, { tool: 'Blender', assets: ['x/two.png'] }], hulls: { asset: '../m/hull.obj', method: 'split in Blender' } }),
    'assets/hero.png': PNG(1), 'assets/x/two.png': PNG(2), 'assets/y/two.png': PNG(3), 'm/hull.obj': 'v 0 0 0', 's/a.ogg': 'x', 's/b.ogg': 'x', 's/c.ogg': 'x', 'icon.png': PNG(4),
    's/asset-list.csv': 'File,Author,License,URL\na.ogg,"Kim, Ada",CC BY 4.0,https://freesound.org/s/1/\n', 's/sources.md': '| File | Author | License |\n|---|---|---|\n| `b.ogg` | Ole | CC0 |\n',
    'manifest.json': '{"name":"G","icons":[{"src":"icon.png","type":"image/png"}]}',
  }, (a) => {
    assert.deepEqual(val(a.get('assets/hero.png'), 'ai'), ['OpenAI ImageGen']);
    assert.equal(judge(a.get('assets/hero.png')!, ledger(), ctx).state, 'check');
    assert.deepEqual([val(a.get('assets/x/two.png'), 'ai'), val(a.get('assets/x/two.png'), 'tool')], [[], ['Blender']]);
    assert.deepEqual(a.get('assets/y/two.png')!.facts, []);
    assert.deepEqual(val(a.get('m/hull.obj'), 'ai'), []);
    assert.deepEqual(['author', 'license', 'source'].map((k) => val(a.get('s/a.ogg'), k as 'author')[0]), ['Kim, Ada', 'CC-BY-4.0', 'https://freesound.org/s/1/']);
    assert.deepEqual([val(a.get('s/b.ogg'), 'author')[0], val(a.get('s/b.ogg'), 'license')[0]], ['Ole', 'CC0-1.0']);
    assert.deepEqual([a.get('s/c.ogg')!.facts, a.get('icon.png')!.facts], [[], []]);
  }));
test('a licence file that lists several works, and addresses that are no part of the game', () =>
  run({
    'audio/LICENSE': 'Licences\n\n*a.ogg*\nCreated by Ina and distributed under\nCreative Commons 3.0 Attribution 3.0 Unported license.\n\n*b.ogg*\nCreated by Ole and is released into Public Domain.\n', 'audio/a.ogg': 'x', 'audio/b.ogg': 'x', 'audio/c.ogg': 'x',
    'index.html': '<meta property="og:image" content="https://x.net/share.png"><a href="https://x.net/link.png">l</a><img src="https://x.net/real.png">', 'libs/quiet.js': 'var a=1', 'src/mine.js': 'var b=1',
    'geo/ship.js': '{ "metadata": { "formatVersion": 3.1, "vertices": 3, "faces": 1 }, "vertices": [] }',
  }, (a) => {
    assert.deepEqual([val(a.get('audio/a.ogg'), 'license')[0], val(a.get('audio/a.ogg'), 'author')[0]], ['CC-BY-3.0', 'Ina']);
    assert.deepEqual([val(a.get('audio/b.ogg'), 'license')[0], val(a.get('audio/b.ogg'), 'author')[0]], ['PDM-1.0', 'Ole']);
    assert.deepEqual(a.get('audio/c.ogg')!.facts, []);
    assert.deepEqual([...a.keys()].filter((k) => k.startsWith('http')), ['https://x.net/real.png']);
    assert.equal(judge(a.get('libs/quiet.js')!, ledger(), ctx).state, 'unknown');
    assert.ok(!a.has('src/mine.js'));
    assert.equal(a.get('geo/ship.js')!.type, 'model');
  }));
test('credits: only what is settled, with the author, the licence text and steady line ends', () => {
  const two = ledger({}, { files: ['a/x.png', 'a/y.png'], license: 'MIT', author: 'Thibaut', confirmed: { at: 'x', files: { 'a/x.png': 'h1', 'a/y.png': 'h1' } } });
  const c = creditsText(judgeAll([asset(), asset({ path: 'a/y.png' })], two, ctx), two, 'en');
  assert.match(c, /Thibaut/);
  assert.match(c, /Permission is hereby granted, free of charge/);
  const guess = ledger({}, { license: 'CC-BY-4.0', author: 'Guess', confirmed: null, by: 'ai' });
  assert.doesNotMatch(creditsText(judgeAll([asset()], guess, ctx), guess, 'en'), /Guess/);
  const bad = ledger({}, { license: 'CC-BY-NC-4.0', author: 'Blocked' });
  assert.doesNotMatch(creditsText(judgeAll([asset()], bad, ctx), bad, 'en'), /Blocked/);
  const lib = asset({ path: 'n/l', type: 'library', library: { name: 'l', version: '1', ecosystem: 'npm', licenseText: 'MIT\r\nCopyright L' } }, ['license', 'MIT']);
  assert.doesNotMatch(creditsText(judgeAll([lib], ledger(), ctx), ledger(), 'en'), /\r/);
  const mpl = asset({ path: 'n/m', type: 'library', library: { name: 'm', version: '1', ecosystem: 'npm' } }, ['license', 'MPL-2.0']);
  assert.match(creditsText(judgeAll([mpl], ledger(), ctx), ledger(), 'en'), /was not found/);
});
test('free of rights in the record, all rights reserved in the file', () => {
  const f = asset({}, ['copyright', '© Foundry. All rights reserved']);
  for (const r of [{ kind: 'public-domain' }, { license: 'CC0-1.0' }, { license: 'CC-BY-4.0', author: 'Y' }]) assert.deepEqual(rules(f, ledger({}, r as never)).rules, ['contradiction:check'], JSON.stringify(r));
});
test('settled findings reopen when the file changes', () => {
  const s = { settled: [{ rule: 'contradiction', path: 'a/x.png', hash: 'h1', why: 'our painter', at: 'x' }] };
  assert.equal(rules(asset({}, ['copyright', '© Mika']), ledger({}, { kind: 'own' }, s)).state, 'ok');
  assert.ok(rules(asset({ hash: 'h2' }, ['copyright', '© Mika']), ledger({}, { kind: 'own' }, s)).rules.includes('contradiction:check'));
});
test('exact copies share a confirmed record', () => {
  const l = ledger({}, { kind: 'own' });
  const v = judgeAll([asset({ copies: ['b/y.png'] }), asset({ path: 'b/y.png', copies: ['a/x.png'] })], l, ctx);
  assert.deepEqual(v.map((x) => x.state), ['ok', 'ok']);
});
test('credits, statement for Steam, report and table', () => {
  const l = ledger({}, { license: 'CC-BY-4.0', author: 'Ana <b>', title: '=1+1', source: 'https://x.org/a' });
  const a = [asset(), asset({ path: 'c/z.png' }, ['ai', 'Midjourney'])];
  const v = judgeAll(a, l, ctx);
  const c = creditsText(v, l, 'en');
  assert.match(c, /Ana <b>/);
  assert.match(c, /creativecommons\.org\/licenses\/by\/4\.0/);
  assert.match(aiDisclosure(v, 'en').text, /Midjourney/);
  const html = reportHtml({ root: '/g', engine: 'web', assets: a, skipped: [], shipping: { en: '', zh: '' }, files: 2, ms: 1, at: new Date().toISOString() } as never, v, overview(v, l, 'none'), l, 'zh');
  assert.ok(html.includes('Ana &lt;b&gt;') && !html.includes('Ana <b>'));
  assert.ok(!/(^|,|")=1\+1/m.test(csv(v, 'en')), 'no formulas in the table');
});
test('ledger files: damaged ones are refused, patterns match as written', () => {
  assert.throws(() => parseLedger('{'), /./);
  assert.throws(() => parseLedger('{"rightsmith":2}'), /./);
  assert.ok(matches('a/**', 'a/b/c.png') && matches('**/*.psd', 'x/y.psd') && matches('**/*.psd', 'y.psd') && !matches('*.psd', 'x/y.psd') && matches('docs', 'docs/a.png') && !matches('a/*', 'a/b/c.png') && !matches('doc', 'docs/a.png'));
});

function PNG(n: number) {
  const b = readFileSync(join(FIX, 'probe-plain.png'));
  return Buffer.concat([b, Buffer.from([n])]);
}
