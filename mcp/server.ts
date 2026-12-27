// The MCP server: an assistant can scan a game, read what is known, look things up, suggest records and write the credits.
// It cannot confirm: that a source is true is for a person to say.
import { readFileSync, statSync } from 'node:fs';
import { extname } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { APP_VERSION, KINDS, UserError, matches, recordInput, type Rec, type RecordInput } from '../core/model.ts';
import { addedBy } from '../core/scan.ts';
import { LICENSES, findLicense } from '../core/licenses.ts';
import { Session } from '../app/session.ts';
import { LIMITS, RELEASE, STATES } from '../core/output.ts';
import { remember } from '../app/recent.ts';
import type { Verdict } from '../core/judge.ts';

const SHAPE = recordInput.shape;
const recordShape = {
  files: SHAPE.files.describe('Paths as list_assets gives them, or patterns such as assets/music/*.ogg or assets/kenney/**. One record may cover many files of the same origin.'),
  kind: z.enum(KINDS).describe('own: made by the game’s team; commissioned: made for the game by somebody else; licensed: free licence of somebody else; purchased: bought licence; ai: made with generative AI; public-domain'),
  title: SHAPE.title,
  author: SHAPE.author,
  source: SHAPE.source.describe('Address of the page it was got from'),
  license: SHAPE.license.describe('Licence id such as CC-BY-4.0, CC0-1.0, OFL-1.1, MIT, Unsplash; see licenses. Another name for other terms.'),
  attribution: SHAPE.attribution.describe('The credit line, if the author or licence prescribes its wording'),
  modified: SHAPE.modified.describe('Was the file changed (cut, coloured, converted to a loop, reduced to some characters)?'),
  aiTool: SHAPE.aiTool.describe('For kind ai: the tool and, if known, the plan, e.g. “Suno, Pro plan”'),
  proof: SHAPE.proof.describe('Receipts, contracts or saved licence pages: paths inside the game’s folder'),
  evidence: SHAPE.evidence.describe('What you read, where and when, so that the person can check it: address and the decisive sentence. Never fill in what you did not see.'),
  note: SHAPE.note,
};

const shortRecord = ({ confirmed, files, ...r }: Rec) => ({ ...r, files: files.slice(0, 10), ...(files.length > 10 ? { more_files: files.length - 10 } : {}), confirmed: confirmed?.at ?? false });

export function createMcpServer(): McpServer {
  const server = new McpServer(
    { name: 'rightsmith', version: APP_VERSION },
    {
      instructions: [
        'Rightsmith checks the rights to a game’s assets before release: pictures, music, fonts, 3D models and libraries. It reads what files say about themselves, keeps a record of where everything comes from, and compares licences with the game.',
        'Order: scan_game → set_game (does it earn money? ask the user) → list_assets with state block, unknown, check → get_asset for the clues → suggest_records → tell the user what waits for their confirmation → write_credits → release_check.',
        'You suggest, a person confirms, in the Rightsmith app or with “rightsmith confirm”. Never say that something is cleared because you suggested it. Do not edit rightsmith.json yourself.',
        'Never guess a source. If nobody knows where a file comes from, say so: the honest record is none, and the file should be replaced. Ask the user which files they made themselves and which were made with AI; no program can see that reliably.',
        'Rightsmith reads only the game’s folder. For files of unknown source, look beside it with your own tools: scripts that write these files, lists of prompts, working folders such as art_src, notes. Many sources turn up there. Name the script or list in evidence.',
        'You may open the source page with your own tools to read its licence. Put the address and the decisive sentence into evidence.',
        'Nothing here is legal advice, and a clean result does not prove that no right is infringed: likeness to other works is not checked.',
      ].join('\n'),
    },
  );
  let current: Session | null = null;
  const open = (folder?: string): Session => {
    if (folder) {
      const s = new Session(folder, process.env.RIGHTSMITH_LEDGER);
      if (!current || current.root !== s.root) current = s;
    }
    if (!current) throw new UserError('Give the folder of the game once, with scan_game.');
    return current;
  };
  const folder = z.string().optional().describe('Full path of the game’s folder; default: the one used last');
  const args = <T extends z.ZodRawShape>(s: T) => z.strictObject(s);
  const wrap = <A,>(f: (a: A) => Promise<unknown> | unknown) => async (a: A) => {
    try {
      const r = await f(a);
      const content = Array.isArray(r) && r[0]?.type ? r : [{ type: 'text' as const, text: typeof r === 'string' ? r : JSON.stringify(r, null, 1) }];
      return { content } as never;
    } catch (e) {
      if (!(e instanceof UserError)) console.error(e);
      return { content: [{ type: 'text' as const, text: e instanceof UserError ? e.message : `Unexpected error: ${(e as Error)?.message ?? e}` }], isError: true } as never;
    }
  };
  const brief = (v: Verdict) => ({
    path: v.asset.path,
    type: v.asset.type,
    state: v.state,
    ...(v.asset.family ? { font: v.asset.family } : {}),
    ...(v.author ? { author: v.author.slice(0, 160) } : {}),
    ...(v.licenseName ? { license: v.licenseName.slice(0, 160) } : {}),
    ...(v.source ? { source: v.source.slice(0, 300) } : {}),
    ...(v.ai ? { made_with_ai: v.ai } : {}),
    ...(v.record ? { record: v.record.id, confirmed: !!v.record.confirmed } : {}),
    ...(v.findings.some((f) => f.level !== 'info') ? { findings: v.findings.filter((f) => f.level !== 'info').map((f) => f.what.en) } : {}),
  });
  const summary = async (s: Session, fresh = false) => {
    const v = await s.view(fresh);
    const folders = new Map<string, number>();
    for (const x of v.verdicts) if (x.state === 'unknown') { const d = x.asset.path.split('/').slice(0, -1).join('/') || '.'; folders.set(d, (folders.get(d) ?? 0) + 1); }
    return {
      folder: s.root,
      engine: v.scan.engine,
      result: RELEASE[v.overview.release].en,
      counts: Object.fromEntries(Object.entries(v.overview.counts).map(([k, n]) => [`${k} (${STATES[k as keyof typeof STATES].en})`, n])),
      waiting_for_a_person: v.ledger.records.filter((r) => !r.confirmed).length + (Object.keys(v.ledger.proposed).length ? 1 : 0),
      ...(v.overview.notes.length ? { also: v.overview.notes.map((n) => `${n.what.en}${n.todo ? ` ${n.todo.en}` : ''}`) } : {}),
      ...(folders.size ? { unknown_by_folder: Object.fromEntries([...folders].sort((a, b) => b[1] - a[1]).slice(0, 25)) } : {}),
      game: v.ledger.game,
      counted_as_part_of_the_game: v.scan.shipping.en,
      ...(v.scan.skipped.length ? { not_looked_at: v.scan.skipped.slice(0, 20).map((x) => `${x.path}: ${x.why.en}`) } : {}),
      limits: LIMITS.en,
    };
  };

  server.registerTool('scan_game', { description: 'Read all assets of a game folder and give the overall result: how many are fine, unknown, to be checked, or must go. Reads only. Call it again after files were added or changed.', inputSchema: args({ folder: z.string().describe('Full path of the game’s folder') }) }, wrap(async ({ folder: f }: { folder: string }) => { const s = open(f); const r = await summary(s, true); remember(s.root); return r; }));

  server.registerTool(
    'list_assets',
    { description: 'Assets with their state, licence and findings. States: block (must go or be licensed), unknown (no source), check (open question), ok, out (not part of the game).', inputSchema: args({ folder, state: z.array(z.enum(['block', 'unknown', 'check', 'ok', 'out'])).optional(), type: z.array(z.enum(['font', 'image', 'audio', 'video', 'model', 'container', 'library', 'remote'])).optional(), path: z.string().optional().describe('Pattern or part of the path'), offset: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(300).optional().describe('Default 60') }), annotations: { readOnlyHint: true } },
    wrap(async (a: { folder?: string; state?: string[]; type?: string[]; path?: string; offset?: number; limit?: number }) => {
      const v = await open(a.folder).view();
      const l = v.verdicts.filter((x) => (a.state ? a.state.includes(x.state) : x.state !== 'out') && (!a.type || a.type.includes(x.asset.type)) && (!a.path || x.asset.path.toLowerCase().includes(a.path.toLowerCase()) || matches(a.path, x.asset.path)));
      const [from, n] = [a.offset ?? 0, a.limit ?? 60];
      return { total: l.length, ...(l.length > from + n ? { shown: `${from + 1} to ${from + n}; more with offset ${from + n}` } : {}), assets: l.slice(from, from + n).map(brief) };
    }),
  );

  server.registerTool(
    'get_asset',
    { description: 'Everything known about one asset: what the file says, where it was downloaded from, licence files beside it, who added it to the repository, exact copies, the record and a suggestion made of these facts. Pictures up to 4 MB can be looked at with show.', inputSchema: args({ folder, path: z.string(), show: z.boolean().optional().describe('Also return the picture') }), annotations: { readOnlyHint: true } },
    wrap(async (a: { folder?: string; path: string; show?: boolean }) => {
      const s = open(a.folder);
      const v = (await s.view()).verdicts.find((x) => x.asset.path === a.path);
      if (!v) throw new UserError(`No asset “${a.path}”. Use a path from list_assets.`);
      const { asset } = v;
      const body = {
        ...brief(v),
        bytes: asset.bytes,
        ...(asset.copies?.length ? { exact_copies: asset.copies.slice(0, 20) } : {}),
        ...(asset.library ? { library: { name: asset.library.name, version: asset.library.version, from: asset.library.ecosystem } } : {}),
        facts: [...asset.facts, ...(await addedBy(s.root, asset.path))].map((f) => ({ [f.key]: f.value, found_in: { file: 'the file itself', download: 'download record', nearby: 'file beside it', name: 'file name', git: 'repository', engine: 'engine', list: 'program' }[f.where] + ` (${f.from})` })),
        findings: v.findings.map((f) => ({ rule: f.rule, level: f.level, what: f.what.en, ...(f.todo ? { do: f.todo.en } : {}), ...(f.settled ? { settled: f.settled } : {}) })),
        ...(v.record ? { record: shortRecord(v.record) } : {}),
        ...(v.proposal ? { suggestion: v.proposal } : {}),
        ...(v.license ? { [v.record && !v.record.confirmed ? 'licence_allows_if_the_unconfirmed_record_is_true' : 'licence_allows']: allows(v.license.id) } : {}),
      };
      const text = { type: 'text' as const, text: JSON.stringify(body, null, 1) };
      const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }[extname(asset.path).toLowerCase()];
      const file = s.inside(asset.path);
      if (!a.show || !mime || !file || asset.path.includes('#') || statSync(file).size > 4_000_000) return [text];
      return [text, { type: 'image' as const, data: readFileSync(file).toString('base64'), mimeType: mime }];
    }),
  );

  const allows = (id: string) => {
    const l = findLicense(id)!;
    return { license: l.name, id: l.id, commercial_use: l.commercial ?? 'depends on the terms', changes: l.changes ?? 'depends on the terms', credit_required: l.credit, ...(l.text ? { licence_text_must_come_along: true } : {}), ...(l.shareAlike ? { changed_versions_under_same_licence: true } : {}), ...(l.copyleft ? { copyleft: l.copyleft } : {}), ...(l.note ? { note: l.note.en } : {}), ...(l.url ? { url: l.url } : {}) };
  };
  server.registerTool('licenses', { description: 'What a licence allows for a game. Without a name: the ids that Rightsmith knows.', inputSchema: args({ name: z.string().optional().describe('Id, name, address or sentence') }), annotations: { readOnlyHint: true } }, wrap(({ name }: { name?: string }) => {
    if (!name) return { ids: LICENSES.map((l) => l.id) };
    const l = findLicense(name);
    if (!l) throw new UserError(`“${name}” is not among the licences Rightsmith knows. Read its terms, record it under its own name, and let the person decide.`);
    return allows(l.id);
  }));

  server.registerTool('set_game', { description: 'Facts about the game that decide which licences fit. Ask the user, do not assume. What makes the check milder (earns no money, open source, own names) is only proposed: it has no effect until a person agrees in Rightsmith.', inputSchema: args({ folder, name: z.string().max(200).optional(), commercial: z.boolean().optional().describe('Is it sold, or does it earn money with advertising, donations or items?'), open_source: z.boolean().optional().describe('Is its source code published under a free licence?'), own_names: z.array(z.string().min(1).max(200)).max(50).optional().describe('Names of the team in file metadata, so that they are not taken for strangers') }) }, wrap(async (a: { folder?: string; name?: string; commercial?: boolean; open_source?: boolean; own_names?: string[] }) => {
    const s = open(a.folder);
    s.change({ op: 'game', game: { ...(a.name !== undefined ? { name: a.name } : {}), ...(a.commercial !== undefined ? { commercial: a.commercial } : {}), ...(a.open_source !== undefined ? { openSource: a.open_source } : {}), ...(a.own_names ? { own: a.own_names } : {}) }, by: 'ai' });
    return summary(s);
  }));

  server.registerTool('exclude_files', { description: 'Say which files or folders do not go into the released game (drafts, references, tests). Replaces the earlier list. Only with the user’s agreement: what is excluded is not checked. New entries are only proposed and have no effect until a person agrees in Rightsmith.', inputSchema: args({ folder, patterns: z.array(z.string().min(1).max(1000)).max(500) }) }, wrap(async (a: { folder?: string; patterns: string[] }) => { const s = open(a.folder); s.change({ op: 'exclude', exclude: a.patterns, by: 'ai' }); return summary(s, true); }));

  server.registerTool('suggest_records', { description: 'Suggest where assets come from. The records wait until a person confirms them; until then the assets stay “to be checked”. A new suggestion for the same files replaces your earlier one.', inputSchema: args({ folder, records: z.array(z.strictObject(recordShape)).min(1).max(200) }) }, wrap(async (a: { folder?: string; records: RecordInput[] }) => {
    const s = open(a.folder);
    const bare = a.records.find((r) => !r.evidence?.trim());
    if (bare) throw new UserError(`Say in “evidence” what shows the source of ${bare.files[0]}: the sentence you read and where, or what the user told you. Nothing was saved.`);
    await s.view();
    const { ids } = s.change({ op: 'add', records: a.records, by: 'ai' });
    const v = await s.view();
    return {
      saved: ids.map((id, i) => {
        const of = v.verdicts.filter((x) => x.record?.id === id);
        const more = [...new Set(of.flatMap((x) => x.findings.filter((f) => !['info'].includes(f.level) && f.rule !== 'unconfirmed').map((f) => f.what.en)))];
        return { id, covers: of.length, files: a.records[i].files.slice(0, 5), ...(of.length ? {} : { note: 'All these files already have a confirmed or more exact record, which goes first.' }), ...(more.length ? { still_open: more.slice(0, 6) } : {}) };
      }),
      next: 'Tell the user to look at them in Rightsmith under “To confirm”, or to run: rightsmith confirm',
    };
  }));

  server.registerTool('list_records', { description: 'The records, those waiting for confirmation first.', inputSchema: args({ folder, waiting: z.boolean().optional().describe('Only those that a person has not confirmed') }), annotations: { readOnlyHint: true } }, wrap(async (a: { folder?: string; waiting?: boolean }) => {
    const v = await open(a.folder).view();
    return v.ledger.records.filter((r) => !a.waiting || !r.confirmed).sort((x, y) => Number(!!x.confirmed) - Number(!!y.confirmed)).slice(0, 300).map(shortRecord);
  }));

  server.registerTool('withdraw_suggestions', { description: 'Take back suggestions of an assistant that nobody has confirmed yet.', inputSchema: args({ folder, ids: z.array(z.string()).min(1).max(500) }) }, wrap(async (a: { folder?: string; ids: string[] }) => { open(a.folder).change({ op: 'remove', ids: a.ids, by: 'ai' }); return { withdrawn: a.ids.length }; }));

  server.registerTool('write_credits', { description: 'Write rightsmith-credits.txt into the game’s folder: names, licences, sources and the licence texts that have to come along. Only what is settled is written: files of unknown source, unconfirmed records and blocked files are left out and counted.', inputSchema: args({ folder, language: z.enum(['en', 'zh']).optional() }) }, wrap(async (a: { folder?: string; language?: 'en' | 'zh' }) => { const r = await open(a.folder).writeCredits(a.language ?? 'en'); return { file: r.path, ...(r.left ? { left_out: `${r.left} files, because their source is not confirmed or they must not be released` } : {}), begins: r.text.slice(0, 3000), next: 'Show it in the game’s credits, or put the file beside the program.' }; }));

  server.registerTool('steam_ai_disclosure', { description: 'Draft for the question about AI-generated content in Steam’s content survey, from what is recorded and found. The brackets are for the user to fill in.', inputSchema: args({ folder, language: z.enum(['en', 'zh']).optional() }), annotations: { readOnlyHint: true } }, wrap(async (a: { folder?: string; language?: 'en' | 'zh' }) => (await open(a.folder).output('steam', a.language ?? 'en')).data));

  server.registerTool('release_check', { description: 'The final question: may this be released as far as its assets go? Lists what stands in the way.', inputSchema: args({ folder }), annotations: { readOnlyHint: true } }, wrap(async (a: { folder?: string }) => {
    const s = open(a.folder);
    const r = await summary(s, true);
    const v = await s.view();
    const bad = v.verdicts.filter((x) => x.state === 'block');
    return { result: r.result, counts: r.counts, ...(bad.length ? { must_go_or_be_licensed: bad.slice(0, 50).map(brief) } : {}), ...(r.also ? { also: r.also } : {}), waiting_for_a_person: r.waiting_for_a_person, limits: LIMITS.en };
  }));

  return server;
}
