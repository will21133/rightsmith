// The ledger file: read, and changed one step at a time on the latest version, so that the app and an assistant never overwrite each other.
import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, statSync, writeFileSync, rmSync, copyFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { emptyLedger, ledgerSchema, parseLedger, UserError, type Game, type Ledger, type Rec, type RecordInput } from '../core/model.ts';

/** Windows says this while a virus scanner or another program still holds the file for a moment. */
const held = (e: unknown) => ['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '');
const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export type Op =
  | { op: 'add'; records: RecordInput[]; by: 'person' | 'ai' }
  | { op: 'edit'; id: string; record: RecordInput; by: 'person' | 'ai' }
  | { op: 'remove'; ids: string[]; by: 'person' | 'ai' }
  | { op: 'confirm'; ids: string[]; files: Record<string, Record<string, string>> }
  | { op: 'game'; game: Partial<Game>; by: 'person' | 'ai' }
  | { op: 'exclude'; exclude: string[]; by: 'person' | 'ai' }
  /** A person answers what an assistant has proposed */
  | { op: 'agree'; yes: boolean }
  | { op: 'settle'; rule: string; path: string; hash: string; why: string }
  | { op: 'unsettle'; rule: string; path: string };

export class LedgerFile {
  path: string;
  name: string;
  constructor(path: string, name: string) {
    this.path = path;
    this.name = name;
  }
  exists() {
    return existsSync(this.path);
  }
  read(): Ledger {
    let s: string;
    try {
      s = readFileSync(this.path, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return emptyLedger(this.name);
      throw new UserError(`${this.path} cannot be read.`, `无法读取 ${this.path}。`);
    }
    return parseLedger(s);
  }
  /** Changes with the time or size of the file */
  stamp(): string {
    try {
      const s = statSync(this.path);
      return `${s.mtimeMs}.${s.size}`;
    } catch {
      return '0';
    }
  }
  private locked<T>(f: () => T): T {
    const lock = `${this.path}.lock`;
    mkdirSync(dirname(this.path), { recursive: true });
    for (let t0 = Date.now(); ; ) {
      try {
        mkdirSync(lock);
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST' && !(held(e) && process.platform === 'win32' && Date.now() - t0 < 3000)) throw new UserError(`The records cannot be saved in ${dirname(this.path)}: no permission to write there.`, `无法在 ${dirname(this.path)} 保存台账：没有写入权限。`);
        try {
          if (Date.now() - statSync(lock).mtimeMs > 10_000) rmdirSync(lock);
        } catch {
          /* gone already */
        }
        if (Date.now() - t0 > 12_000) throw new UserError('Another program keeps the records locked.', '另一个程序一直占用着台账文件。');
        pause(25);
      }
    }
    try {
      return f();
    } finally {
      try {
        rmdirSync(lock);
      } catch {
        /* gone already */
      }
    }
  }
  change(ops: Op[]): { ledger: Ledger; ids: string[] } {
    return this.locked(() => {
      const before = this.read();
      const ids: string[] = [];
      let l = structuredClone(before);
      for (const o of ops) l = apply(l, o, ids);
      const ledger = ledgerSchema.parse(l);
      const tmp = `${this.path}.${randomBytes(4).toString('hex')}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(ledger, null, 2)}\n`);
      if (this.exists()) copyFileSync(this.path, `${this.path}.bak`);
      for (let n = 0; ; n++)
        try {
          renameSync(tmp, this.path);
          break;
        } catch (e) {
          if (held(e) && process.platform === 'win32' && n < 60) {
            pause(50);
            continue;
          }
          rmSync(tmp, { force: true });
          throw e;
        }
      rmSync(`${this.path}.bak`, { force: true });
      return { ledger, ids };
    });
  }
}

const find = (l: Ledger, id: string): Rec => {
  const r = l.records.find((x) => x.id === id);
  if (!r) throw new UserError(`There is no record ${id}.`, `没有编号为 ${id} 的记录。`);
  return r;
};
const tidy = (r: RecordInput): RecordInput => Object.fromEntries(Object.entries({ ...r, files: [...new Set(r.files.map((f) => f.replace(/^\.\//, '')))] }).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))) as RecordInput;

/** A person who sets something has answered what an assistant proposed about it. */
const without = (p: Ledger['proposed'], keys: string[]): Ledger['proposed'] => Object.fromEntries(Object.entries(p).filter(([k]) => !keys.includes(k)));

function apply(l: Ledger, o: Op, ids: string[]): Ledger {
  const now = new Date().toISOString();
  switch (o.op) {
    case 'add':
      for (const r of o.records) {
        const id = `r${randomBytes(4).toString('hex')}`;
        ids.push(id);
        // Suggestions of an assistant for the same files replace its earlier ones
        const files = new Set(tidy(r).files);
        if (o.by === 'ai') l.records = l.records.filter((x) => !(x.by === 'ai' && !x.confirmed && x.files.length === files.size && x.files.every((f) => files.has(f))));
        // An exact path belongs to one record of a person
        else l.records = l.records.map((x) => (x.files.some((f) => files.has(f)) ? { ...x, files: x.files.filter((f) => !files.has(f)) } : x)).filter((x) => x.files.length);
        l.records.push({ ...tidy(r), id, by: o.by, at: now, confirmed: null });
      }
      return l;
    case 'edit': {
      const r = find(l, o.id);
      if (o.by === 'ai' && r.confirmed) throw new UserError(`A person has confirmed record ${o.id}. An assistant cannot change it; suggest a new one instead.`, `记录 ${o.id} 已由人确认，AI 不能修改，可以另外提一条建议。`);
      l.records = l.records.map((x) => (x === r ? { ...tidy(o.record), id: r.id, by: r.by, at: now, confirmed: null } : x));
      ids.push(o.id);
      return l;
    }
    case 'remove':
      for (const id of o.ids) {
        const r = find(l, id);
        if (o.by === 'ai' && (r.confirmed || r.by === 'person')) throw new UserError(`Record ${id} was made or confirmed by a person. An assistant cannot remove it.`, `记录 ${id} 由人创建或确认，AI 不能删除。`);
        l.records = l.records.filter((x) => x !== r);
      }
      return l;
    case 'confirm':
      for (const id of o.ids) {
        const r = find(l, id);
        l.records = l.records.map((x) => (x === r ? { ...x, confirmed: { at: now, files: o.files[id] ?? {} } } : x));
      }
      return l;
    case 'game': {
      if (o.by === 'person') return { ...l, game: { ...l.game, ...o.game }, proposed: without(l.proposed, Object.keys(o.game)) };
      const { commercial, openSource, own, ...rest } = o.game;
      const proposed = without(l.proposed, Object.keys(o.game));
      const game = { ...l.game, ...rest };
      if (commercial === false && l.game.commercial !== false) proposed.commercial = false;
      else if (commercial !== undefined) game.commercial = commercial;
      if (openSource && !l.game.openSource) proposed.openSource = true;
      else if (openSource !== undefined) game.openSource = openSource;
      if (own) {
        game.own = l.game.own.filter((x) => own.includes(x));
        const more = own.filter((x) => !l.game.own.includes(x));
        if (more.length) proposed.own = more;
      }
      return { ...l, game, proposed };
    }
    case 'exclude': {
      const exclude = [...new Set(o.exclude.map((x) => x.trim()).filter(Boolean))];
      const proposed = without(l.proposed, ['exclude']);
      if (o.by === 'person') return { ...l, exclude, proposed };
      const more = exclude.filter((x) => !l.exclude.includes(x));
      if (more.length) proposed.exclude = more;
      return { ...l, exclude: l.exclude.filter((x) => exclude.includes(x)), proposed };
    }
    case 'agree': {
      const p = o.yes ? l.proposed : {};
      return { ...l, game: { ...l.game, ...(p.commercial === false ? { commercial: false } : {}), ...(p.openSource ? { openSource: true } : {}), own: [...l.game.own, ...(p.own ?? [])] }, exclude: [...l.exclude, ...(p.exclude ?? [])], proposed: {} };
    }
    case 'settle':
      l.settled = [...l.settled.filter((x) => !(x.rule === o.rule && x.path === o.path)), { rule: o.rule, path: o.path, hash: o.hash, why: o.why, at: now }];
      return l;
    case 'unsettle':
      l.settled = l.settled.filter((x) => !(x.rule === o.rule && x.path === o.path));
      return l;
  }
}
