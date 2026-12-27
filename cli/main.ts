#!/usr/bin/env node
// The command line: for build scripts, and to confirm suggestions without the app.
import { createInterface } from 'node:readline/promises';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { APP_VERSION, UserError, type Lang } from '../core/model.ts';
import { KIND_NAMES, RELEASE, STATES } from '../core/output.ts';
import { Session } from '../app/session.ts';
import type { State } from '../core/judge.ts';

const argv = process.argv.slice(2);
const flag = (n: string) => { const i = argv.indexOf(`--${n}`); if (i < 0) return false; argv.splice(i, 1); return true; };
const opt = (n: string) => { const i = argv.findIndex((a) => a === `--${n}` || a.startsWith(`--${n}=`)); if (i < 0) return undefined; const [a] = argv.splice(i, 1); return a.includes('=') ? a.slice(a.indexOf('=') + 1) : argv.splice(i, 1)[0]; };
const lang: Lang = (opt('lang') ?? process.env.RIGHTSMITH_LANG ?? process.env.LC_ALL ?? process.env.LANG ?? Intl.DateTimeFormat().resolvedOptions().locale).toLowerCase().startsWith('zh') ? 'zh' : 'en';
const L = (en: string, zh: string) => (lang === 'zh' ? zh : en);
const HELP = L(
  `Rightsmith ${APP_VERSION}: where do the assets of a game come from, and may they be released?

  rightsmith check [folder]        result and open questions; exit code 1 if something must go,
                                   2 if something is still open (with --strict)
  rightsmith confirm [folder]      go through the records that wait for a person
  rightsmith credits [folder]      write rightsmith-credits.txt
  rightsmith report [folder]       write a report: --out report.html | report.csv
  rightsmith app                   open the app in the browser
  rightsmith mcp                   MCP server for AI assistants (stdio)

  --ledger <file>   keep the records somewhere else than in the game's folder
  --json            machine-readable result of check
  --lang en|zh`,
  `Rightsmith ${APP_VERSION}：游戏里的素材从哪里来，能不能发布？

  rightsmith check [文件夹]        给出结论和待办；有必须更换的素材时退出码为 1，
                                   加 --strict 时，只要还有没查清的就为 2
  rightsmith confirm [文件夹]      逐条核对等待确认的记录
  rightsmith credits [文件夹]      生成 rightsmith-credits.txt 致谢文件
  rightsmith report [文件夹]       生成报告：--out report.html | report.csv
  rightsmith app                   在浏览器里打开界面
  rightsmith mcp                   给 AI 助手用的 MCP 服务器（stdio）

  --ledger <文件>   把台账放在别处，而不是游戏文件夹里
  --json            check 输出机器可读的结果
  --lang en|zh`,
);

async function main(): Promise<number> {
  const strict = flag('strict');
  const json = flag('json');
  const ledger = opt('ledger');
  const out = opt('out');
  const [cmd = 'help', dir = '.'] = argv;
  if (cmd === '--version' || cmd === '-v' || cmd === 'version') return console.log(APP_VERSION), 0;
  if (cmd === 'mcp') return await import('../mcp/main.ts'), -1;
  if (cmd === 'app') return process.argv.push('--open'), await import('../app/main.ts'), -1;
  if (!['check', 'confirm', 'credits', 'report'].includes(cmd)) return console.log(HELP), cmd === 'help' || cmd === '--help' || cmd === '-h' ? 0 : 64;
  const s = new Session(resolve(dir), ledger);
  const v = await s.view();
  if (cmd === 'check') {
    if (json) console.log(JSON.stringify({ result: v.overview.release, counts: v.overview.counts, assets: v.verdicts.filter((x) => !['ok', 'out'].includes(x.state)).map((x) => ({ path: x.asset.path, type: x.asset.type, state: x.state, license: x.licenseName, author: x.author, source: x.source, findings: x.findings.filter((f) => f.level !== 'info').map((f) => ({ rule: f.rule, what: f.what[lang] })) })) }, null, 1));
    else {
      console.log(`${s.root}\n${RELEASE[v.overview.release][lang]}\n`);
      for (const k of ['block', 'unknown', 'check', 'ok'] as State[]) console.log(`  ${String(v.overview.counts[k]).padStart(5)}  ${STATES[k][lang]}`);
      for (const k of ['block', 'check', 'unknown'] as State[]) {
        const l = v.verdicts.filter((x) => x.state === k);
        if (!l.length) continue;
        console.log(`\n${STATES[k][lang]}`);
        for (const x of l.slice(0, 40)) console.log(`  ${x.asset.path}\n${x.findings.filter((f) => f.level !== 'info').map((f) => `      ${f.what[lang]}`).join('\n')}`);
        if (l.length > 40) console.log(L(`  … and ${l.length - 40} more; see the report`, `  ……另有 ${l.length - 40} 个，见报告`));
      }
      for (const n of v.overview.notes) console.log(`\n${n.what[lang]}${n.todo ? ` ${n.todo[lang]}` : ''}`);
    }
    return v.overview.release === 'no' ? 1 : strict && v.overview.release === 'open' ? 2 : 0;
  }
  if (cmd === 'credits') return console.log((await s.writeCredits(lang)).path), 0;
  if (cmd === 'report') {
    const file = resolve(out ?? 'rightsmith-report.html');
    const { data } = await s.output(/\.csv$/i.test(file) ? 'csv' : 'report', lang);
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, data);
    } catch {
      throw new UserError(`${file} cannot be written.`, `无法写入 ${file}。`);
    }
    return console.log(file), 0;
  }
  // confirm: only a person at a terminal can do it
  const open = v.ledger.records.filter((r) => !r.confirmed);
  if (!open.length && !Object.keys(v.ledger.proposed).length) return console.log(L('Nothing waits for confirmation.', '没有等待确认的记录。')), 0;
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new UserError('Confirming needs a person at a terminal. Run this command yourself, or use the app.', '确认需要由人在终端里操作。请自己运行这条命令，或使用界面。');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let n = 0;
  const set = v.overview.notes.find((x) => x.rule === 'assistant');
  if (set) {
    const a = (await rl.question(`\n${set.what[lang]}\n${L('Is this true? [y]es / [n]o / [s]kip ', '属实吗？[y] 是 / [n] 否 / [s] 跳过 ')}`)).trim().toLowerCase();
    if (a === 'y') s.change({ op: 'agree', yes: true }), n++;
    if (a === 'n') s.change({ op: 'agree', yes: false });
  }
  for (const r of open) {
    const of = v.verdicts.filter((x) => x.record?.id === r.id);
    console.log(`\n${r.files.slice(0, 6).join('\n')}${r.files.length > 6 ? `\n… +${r.files.length - 6}` : ''}\n  ${L('files', '文件数')}: ${of.length}\n  ${KIND_NAMES[r.kind][lang]}${r.title ? ` · ${r.title}` : ''}${r.author ? ` · ${r.author}` : ''}${r.license ? ` · ${r.license}` : ''}${r.aiTool ? ` · ${r.aiTool}` : ''}${r.source ? `\n  ${r.source}` : ''}${r.evidence ? `\n  ${r.evidence.replace(/\n/g, '\n  ')}` : ''}`);
    const a = (await rl.question(L('Is this true? [y]es / [n]o, delete / [s]kip / [q]uit ', '属实吗？[y] 是 / [n] 否，删除 / [s] 跳过 / [q] 结束 '))).trim().toLowerCase();
    if (a === 'q') break;
    if (a === 'y') await s.confirm([r.id]), n++;
    if (a === 'n') s.change({ op: 'remove', ids: [r.id], by: 'person' });
  }
  rl.close();
  console.log(L(`${n} confirmed.`, `已确认 ${n} 条。`));
  return 0;
}
main().then((c) => c >= 0 && (process.exitCode = c), (e) => {
  console.error(e instanceof UserError ? (lang === 'zh' ? (e.zh ?? e.message) : e.message) : e);
  process.exitCode = 70;
});
