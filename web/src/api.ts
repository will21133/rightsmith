// Calls to the local service.
import type { Fact, Game, Ledger, RecordInput, Text } from '../../core/model.ts';
import type { Overview, Verdict } from '../../core/judge.ts';
import type { License } from '../../core/licenses.ts';
import type { Op } from '../../app/ledger.ts';

export class ApiError extends Error {
  zh?: string;
  constructor(message: string, zh?: string) {
    super(message);
    this.zh = zh;
  }
}
async function post<T>(path: string, body: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new ApiError('Rightsmith’s local service does not answer. Start the app again.', 'Rightsmith 的本地服务没有响应，请重新启动。');
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(d.error ?? `HTTP ${r.status}`, d.zh);
  return d as T;
}

export interface Info {
  version: string;
  desktop: boolean;
  recent: { folder: string; at: string }[];
  licenses: License[];
  mcp: { command: string; args: string[] };
}
export interface GameState {
  root: string;
  stamp: string;
  engine: string;
  scannedAt: string;
  files: number;
  shipping: Text;
  skipped: { path: string; why: Text }[];
  ledger: Ledger;
  verdicts: Verdict[];
  overview: Overview;
  credits: 'none' | 'old' | 'current' | 'unneeded';
}
export interface Saved {
  path: string;
  name: string;
}
/** As the service takes it: who made a change is not for the page to say. */
export type Change = { op: 'add'; records: RecordInput[] } | { op: 'edit'; id: string; record: RecordInput } | { op: 'remove'; ids: string[] } | { op: 'confirm'; ids: string[] } | Extract<Op, { op: 'settle' | 'unsettle' | 'agree' }> | { op: 'game'; game: Partial<Game> } | { op: 'exclude'; exclude: string[] };

type Sent = Omit<GameState, 'verdicts'> & { verdicts: (Verdict & { recordId?: string })[] };
/** The service sends each record once; here every file gets its own back. */
function whole(g: Sent): GameState {
  const by = new Map(g.ledger.records.map((r) => [r.id, r]));
  for (const v of g.verdicts) if (v.recordId) v.record = by.get(v.recordId);
  return g;
}
const game = (path: string, body: unknown) => post<Sent>(path, body).then(whole);

export const api = {
  info: async (): Promise<Info> => (await fetch('/api/info')).json(),
  open: (folder: string) => game('/api/open', { folder }),
  state: (folder: string, fresh = false) => game('/api/state', { folder, fresh }),
  progress: (folder: string) => post<{ done?: number; of?: number }>('/api/progress', { folder }),
  stamp: (folder: string) => post<{ stamp: string }>('/api/stamp', { folder }),
  change: (folder: string, ops: Change[]) => game('/api/change', { folder, ops }),
  history: (folder: string, path: string) => post<{ facts: Fact[] }>('/api/history', { folder, path }),
  credits: (folder: string, lang: string) => post<{ text: string; leftOut: number; steam: { text: string; items: { type: string; tool: string; files: number }[] } }>('/api/credits', { folder, lang }),
  writeCredits: (folder: string, lang: string) => post<Saved & { state: Sent }>('/api/write-credits', { folder, lang }).then((r) => ({ ...r, state: whole(r.state) })),
  save: (folder: string, kind: 'credits' | 'steam' | 'report' | 'csv', lang: string) => post<Saved>('/api/save', { folder, kind, lang }),
  reveal: (b: { path?: string; folder?: string; asset?: string }) => post<{ ok: boolean }>('/api/reveal', b),
  choose: () => post<{ folder: string }>('/api/choose', {}),
  example: (lang: string) => post<{ folder: string }>('/api/example', { lang }),
  forget: (folder: string) => post<{ recent: Info['recent'] }>('/api/forget', { folder }),
  browse: (url: string) => post<{ ok: boolean }>('/api/browse', { url }),
  selftest: (b: unknown) => post<{ ok: boolean }>('/api/selftest', b),
};
export const fileUrl = (folder: string, path: string) => `/api/file?folder=${encodeURIComponent(folder)}&path=${encodeURIComponent(path)}`;
