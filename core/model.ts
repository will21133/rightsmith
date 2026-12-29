// The records about a game's assets: where each comes from and what its licence allows. Kept as one readable file in the game's folder.
import { z } from 'zod';

export const APP_VERSION = '0.1.3';
export const LEDGER = 'rightsmith.json';

/** A message in both languages. */
export interface Text {
  en: string;
  zh: string;
}
export const T = (en: string, zh: string): Text => ({ en, zh });
export type Lang = 'en' | 'zh';

/** An error the user can act on. */
export class UserError extends Error {
  zh?: string;
  constructor(en: string, zh?: string) {
    super(en);
    this.zh = zh;
  }
}

export type AssetType = 'font' | 'image' | 'audio' | 'video' | 'model' | 'container' | 'library' | 'remote';

/** Where a fact about a file was found. */
export type Where = 'file' | 'download' | 'nearby' | 'name' | 'git' | 'engine' | 'list';
export interface Fact {
  key: 'author' | 'copyright' | 'license' | 'licenseUrl' | 'source' | 'title' | 'tool' | 'ai' | 'vendor' | 'embedding' | 'added' | 'product' | 'comment';
  value: string;
  where: Where;
  /** The field or file it comes from */
  from: string;
}

export interface Asset {
  /** Path from the game's folder with forward slashes; embedded data has "#n" at the end */
  path: string;
  type: AssetType;
  bytes: number;
  /** First 16 hex digits of the SHA-256 */
  hash: string;
  facts: Fact[];
  /** Other paths with exactly the same content */
  copies?: string[];
  /** Font family, for fonts */
  family?: string;
  /** Goes into the released game, as far as can be told */
  ships: boolean;
  /** Name and version of a library */
  library?: { name: string; version: string; ecosystem: string; licenseText?: string; /** Named in a list, but not on this computer */ absent?: boolean };
  /** The file could not be read as what its name says */
  broken?: boolean;
}

// ---------- Records ----------

export const KINDS = ['own', 'commissioned', 'licensed', 'purchased', 'ai', 'public-domain'] as const;
export type Kind = (typeof KINDS)[number];

const short = z.string().trim().max(500);
export const recordInput = z.object({
  /** Paths or patterns: *, ** and ? */
  files: z.array(z.string().trim().min(1).max(1000)).min(1).max(5000),
  kind: z.enum(KINDS),
  title: short.optional(),
  author: short.optional(),
  source: short.optional(),
  /** Id of a known licence, an SPDX id, or the name of another licence */
  license: short.optional(),
  /** Text that the licence or the author asks for, word for word */
  attribution: z.string().trim().max(3000).optional(),
  modified: z.boolean().optional(),
  /** The tool or service, for AI material */
  aiTool: short.optional(),
  /** Receipts, contracts, saved licence pages: paths from the game's folder */
  proof: z.array(z.string().trim().min(1).max(1000)).max(50).optional(),
  /** What was read where, so that a person can check it */
  evidence: z.string().trim().max(3000).optional(),
  note: z.string().trim().max(3000).optional(),
});
export type RecordInput = z.infer<typeof recordInput>;

export const recordSchema = recordInput.extend({
  id: z.string().min(1).max(40),
  by: z.enum(['person', 'ai']),
  at: z.string(),
  /** Set by a person only. `files` holds the content the person looked at. */
  confirmed: z.object({ at: z.string(), files: z.record(z.string(), z.string()) }).nullable().default(null),
});
export type Rec = z.infer<typeof recordSchema>;

export const gameSchema = z.object({
  name: z.string().trim().max(200).default(''),
  /** Sold, or earns money in another way. null: not said yet */
  commercial: z.boolean().nullable().default(null),
  /** Is the game's own source code published under a free licence? */
  openSource: z.boolean().default(false),
  /** Own names: material that carries them counts as one's own hint, not as somebody else's */
  own: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
});
export type Game = z.infer<typeof gameSchema>;
/** For changes: only what is named changes. (partial() of the schema above would fill in the defaults and so reset the rest.) */
export const gameChange = z.strictObject({ name: z.string().trim().max(200), commercial: z.boolean().nullable(), openSource: z.boolean(), own: gameSchema.shape.own.unwrap() }).partial();

export const ledgerSchema = z.object({
  rightsmith: z.literal(1),
  game: gameSchema.prefault({}),
  /** Patterns of files that do not go into the game */
  exclude: z.array(z.string().trim().min(1).max(1000)).max(500).default([]),
  records: z.array(recordSchema).max(20000).default([]),
  /** Findings a person has settled, with the reason */
  settled: z.array(z.object({ rule: z.string(), path: z.string(), hash: z.string(), why: z.string().trim().min(3).max(1000), at: z.string() })).max(20000).default([]),
  /** Settings an assistant proposes that would make the check milder. They have no effect until a person agrees. */
  proposed: z.object({ commercial: z.literal(false), openSource: z.literal(true), own: gameSchema.shape.own.unwrap(), exclude: z.array(z.string().trim().min(1).max(1000)).max(500) }).partial().default({}),
});
export type Ledger = z.infer<typeof ledgerSchema>;

export const emptyLedger = (name = ''): Ledger => ledgerSchema.parse({ rightsmith: 1, game: { name } });

export function parseLedger(text: string): Ledger {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new UserError(`${LEDGER} is damaged and cannot be read. Restore it from version control or a backup; it was not changed.`, `${LEDGER} 已损坏，无法读取。请从版本库或备份恢复；程序没有改动它。`);
  }
  const v = (raw as { rightsmith?: unknown })?.rightsmith;
  if (typeof v === 'number' && v > 1) throw new UserError(`${LEDGER} was written by a newer version of Rightsmith.`, `${LEDGER} 由更新版本的 Rightsmith 写成。`);
  const r = ledgerSchema.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new UserError(`${LEDGER} is not valid (${i?.path.join('.')}: ${i?.message}).`, `${LEDGER} 内容无效（${i?.path.join('.')}：${i?.message}）。`);
  }
  return r.data;
}

// ---------- Patterns ----------

const cache = new Map<string, RegExp>();
/** Does a path match a pattern? A folder name alone means everything in it. */
export function matches(pattern: string, path: string): boolean {
  let re = cache.get(pattern);
  if (!re) {
    const p = pattern.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
    // An exact path may contain any character, also those that mean something in a pattern
    let s = '';
    for (let i = 0; i < p.length; i++) {
      const c = p[i];
      if (c === '*' && p[i + 1] === '*') {
        if (p[i + 2] === '/') (s += '(?:.*/)?'), (i += 2);
        else (s += '.*'), i++;
      } else if (c === '*') s += '[^/]*';
      else if (c === '?') s += '[^/]';
      else s += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
    // Only a plain name stands for a folder: "music/*" means the files in it, not those further down
    re = new RegExp(`^${s}(?:${/[*?]/.test(p.slice(p.lastIndexOf('/') + 1)) ? '' : '/.*|'}#\\d+)?$`, 'u');
    if (cache.size > 5000) cache.clear();
    cache.set(pattern, re);
  }
  return pattern === path || re.test(path);
}
export const isPattern = (s: string) => /[*?]/.test(s);
