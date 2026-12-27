// One game folder: its last scan, its records, and everything that can be done with them. Used by the app, the command line and the MCP server.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve, sep } from 'node:path';
import { LEDGER, UserError, matches, type Ledger, type Lang } from '../core/model.ts';
import { scan, type Remembered, type Scan } from '../core/scan.ts';
import { judgeAll, overview, type Overview, type Verdict } from '../core/judge.ts';
import { aiDisclosure, creditsText, csv, leftOut, needsCredits, reportHtml } from '../core/output.ts';
import { LedgerFile, type Op } from './ledger.ts';

export const home = () => resolve(process.env.RIGHTSMITH_HOME || join(homedir(), '.rightsmith'));
export const CREDITS = 'rightsmith-credits.txt';

/** What was read from files before, so that a second look is quick. */
class Memory {
  private map: Map<string, [number, number, Remembered]>;
  private next = new Map<string, [number, number, Remembered]>();
  private file: string;
  constructor(root: string) {
    this.file = join(home(), 'cache', `${createHash('sha256').update(root).digest('hex').slice(0, 20)}.json`);
    try {
      this.map = new Map(JSON.parse(readFileSync(this.file, 'utf8')));
    } catch {
      this.map = new Map();
    }
  }
  get(path: string, size: number, mtime: number) {
    const x = this.map.get(path);
    if (!x || x[0] !== size || x[1] !== mtime) return undefined;
    this.next.set(path, x);
    return x[2];
  }
  set(path: string, size: number, mtime: number, r: Remembered) {
    if (r.v) this.next.set(path, [size, mtime, r]);
  }
  save() {
    try {
      mkdirSync(join(home(), 'cache'), { recursive: true });
      writeFileSync(`${this.file}.tmp`, JSON.stringify([...this.next]));
      renameSync(`${this.file}.tmp`, this.file);
    } catch {
      /* only slower next time */
    }
    this.map = this.next;
    this.next = new Map();
  }
}

export interface View {
  scan: Scan;
  ledger: Ledger;
  verdicts: Verdict[];
  overview: Overview;
  credits: 'none' | 'old' | 'current' | 'unneeded';
}

export class Session {
  root: string;
  file: LedgerFile;
  private last: Scan | null = null;
  private memory: Memory;
  private made: { stamp: string; scan: Scan; view: View } | null = null;
  private running: Promise<Scan> | null = null;
  progress: { done: number; of: number } | null = null;
  constructor(folder: string, ledger?: string) {
    const p = folder.replace(/^~(?=$|[\\/])/, homedir()).replace(/^["']|["']$/g, '').trim();
    if (!isAbsolute(p)) throw new UserError('Give the full path of the game’s folder.', '请给出游戏文件夹的完整路径。');
    this.root = resolve(p);
    try {
      if (!statSync(this.root).isDirectory()) throw new Error();
    } catch {
      throw new UserError(`There is no folder ${this.root}.`, `找不到文件夹 ${this.root}。`);
    }
    if (this.root === homedir() || this.root === resolve('/') || /^[A-Z]:\\?$/i.test(this.root)) throw new UserError('That is not the folder of one game. Choose the project’s own folder.', '这不是某个游戏的文件夹，请选择项目自己的文件夹。');
    this.file = new LedgerFile(ledger ? resolve(ledger) : join(this.root, LEDGER), basename(this.root));
    this.memory = new Memory(this.root);
  }
  async rescan(): Promise<Scan> {
    this.running ??= (async () => {
      this.progress = { done: 0, of: 0 };
      try {
        const s = await scan(this.root, { exclude: this.file.read().exclude, cache: this.memory, progress: (done, of) => (this.progress = { done, of }) });
        this.memory.save();
        this.last = s;
        this.made = null;
        return s;
      } finally {
        this.running = null;
        this.progress = null;
      }
    })();
    return this.running;
  }
  async view(fresh = false): Promise<View> {
    const s = fresh || !this.last ? await this.rescan() : this.last;
    const stamp = `${this.file.stamp()}|${this.creditsStamp()}`;
    if (this.made && this.made.scan === s && this.made.stamp === stamp) return this.made.view;
    const ledger = this.file.read();
    const verdicts = judgeAll(s.assets, ledger, { exists: (p) => this.inside(p) !== null });
    const credits = !needsCredits(verdicts) ? 'unneeded' : this.creditsState(verdicts, ledger);
    const view = { scan: s, ledger, verdicts, overview: overview(verdicts, ledger, credits, s.license), credits } as View;
    this.made = { stamp, scan: s, view };
    return view;
  }
  /** A path of the project as it is on disk; null if there is no such file or it lies outside. */
  inside(p: string): string | null {
    const f = resolve(this.root, p.replace(/#\d+$/, ''));
    return f.startsWith(this.root + sep) && existsSync(f) ? f : null;
  }
  private creditsStamp() {
    try {
      return statSync(join(this.root, CREDITS)).mtimeMs;
    } catch {
      return 0;
    }
  }
  private creditsState(v: Verdict[], l: Ledger): 'none' | 'old' | 'current' {
    let s: string;
    try {
      s = readFileSync(join(this.root, CREDITS), 'utf8').replace(/\r/g, '');
    } catch {
      return 'none';
    }
    return s === creditsText(v, l, 'en') || s === creditsText(v, l, 'zh') ? 'current' : 'old';
  }
  change(...ops: Op[]) {
    // Patterns that match nothing are mostly typing errors
    for (const o of ops)
      if ((o.op === 'add' || o.op === 'edit') && this.last) {
        const rs = o.op === 'add' ? o.records : [o.record];
        const all = this.last.assets;
        for (const r of rs) for (const f of r.files) if (!all.some((a) => a.path === f || matches(f, a.path))) throw new UserError(`No asset matches “${f}”. Nothing was saved.`, `没有素材匹配“${f}”，什么都没保存。`);
      }
    if (ops.some((o) => o.op === 'exclude' || o.op === 'agree')) this.last = null;
    this.made = null;
    return this.file.change(ops);
  }
  /** A person has looked at the files of these records as they are now. */
  async confirm(ids: string[]) {
    const v = await this.view(true);
    const files: Record<string, Record<string, string>> = {};
    for (const id of ids) {
      const r = v.ledger.records.find((x) => x.id === id);
      if (!r) throw new UserError(`There is no record ${id}.`, `没有编号为 ${id} 的记录。`);
      files[id] = Object.fromEntries(v.scan.assets.filter((a) => a.type !== 'library' && a.type !== 'remote' && r.files.some((f) => f === a.path || matches(f, a.path))).map((a) => [a.path, a.hash]));
    }
    return this.change({ op: 'confirm', ids, files });
  }
  async writeCredits(lang: Lang) {
    const v = await this.view();
    const path = join(this.root, CREDITS);
    const text = creditsText(v.verdicts, v.ledger, lang);
    try {
      writeFileSync(path, text);
    } catch {
      throw new UserError(`${path} cannot be written.`, `无法写入 ${path}。`);
    }
    this.made = null;
    return { path, text, left: leftOut(v.verdicts) };
  }
  async output(kind: 'credits' | 'steam' | 'report' | 'csv', lang: Lang): Promise<{ name: string; data: string }> {
    const v = await this.view();
    if (kind === 'credits') return { name: CREDITS, data: creditsText(v.verdicts, v.ledger, lang) };
    if (kind === 'steam') return { name: 'rightsmith-steam-ai.txt', data: aiDisclosure(v.verdicts, lang).text };
    if (kind === 'csv') return { name: 'rightsmith-report.csv', data: csv(v.verdicts, lang) };
    return { name: 'rightsmith-report.html', data: reportHtml(v.scan, v.verdicts, v.overview, v.ledger, lang) };
  }
}
