// Lists that a project keeps about its own files, such as ART_SOURCES.json or a table of downloads: what they say about a file is a clue to
// its source. Reads only what stands next to the file's name; a person still has to confirm it.
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Asset, Fact } from './model.ts';
import { aiTool } from './formats/ai.ts';
import { Facts, text } from './formats/util.ts';
import { findLicense } from './licenses.ts';

/** Names of such lists: sources, prompts, manifest, asset list, 素材来源 … */
export const LIST_FILE = /(source|prompt|manifest|provenance|origin|asset|credit|attribution|generat|素材|来源|出处|提示词|清单)[^/]*\.(json|csv|tsv|md|txt)$/i;

const KEY: [RegExp, Fact['key']][] = [
  [/^(tool|generator|generated[_ -]?(by|with)|made[_ -]?with|software|model|service|工具|软件)$/i, 'tool'],
  [/^(licen[sc]e|许可|许可证|授权)$/i, 'license'],
  [/^(author|artist|creator|composer|by|作者|作曲)$/i, 'author'],
  [/^(url|link|page|source|source[_ -]?(url|page)|homepage|来源|网址|链接|出处)$/i, 'source'],
];
type Said = Partial<Record<Fact['key'], string>>;
const read = (k: string, v: unknown): Said => {
  if (typeof v !== 'string' || !v.trim() || v.length > 400) return {};
  const key = KEY.find(([r]) => r.test(k.trim()))?.[1];
  // "source" often names a working file; only an address leads anywhere
  if (!key || (key === 'source' && !/^https?:\/\//i.test(v.trim()))) return {};
  return { [key]: v.trim() };
};
const tail = (s: string) => basename(s.trim().replace(/\\/g, '/')).toLowerCase();

export function lists(root: string, assets: Asset[], files: string[]) {
  const by = new Map<string, Asset[]>();
  for (const a of assets) if (!['library', 'remote'].includes(a.type) && !a.path.includes('#')) by.set(tail(a.path), [...(by.get(tail(a.path)) ?? []), a]);
  for (const path of files) {
    let s: string;
    try {
      const b = readFileSync(join(root, path));
      if (b.length > 3_000_000) continue;
      s = text(b);
    } catch {
      continue;
    }
    const tell = (name: string, said: Said) => {
      const all = by.get(tail(name)) ?? [];
      // Two files of one name: only the path says which one is meant
      const l = all.length > 1 ? all.filter((a) => a.path.toLowerCase().endsWith(name.trim().replace(/\\/g, '/').replace(/^(\.\.?\/)+|^\w+:\/\//, '').toLowerCase()) && name.includes('/')) : all;
      for (const a of l) {
        if (a.path === path) continue;
        const f = new Facts('nearby');
        const ai = said.tool ? aiTool(said.tool) : undefined;
        if (ai) f.add('ai', said.tool!.length < 80 ? said.tool! : ai, path);
        else if (said.tool) f.add('tool', said.tool, path);
        if (said.license) f.add('license', findLicense(said.license)?.id ?? said.license, path);
        f.add('author', said.author, path);
        f.add('source', said.source, path);
        for (const x of f.list) if (!a.facts.some((y) => y.key === x.key && (y.value === x.value || y.where === 'file'))) a.facts.push(x);
      }
    };
    if (/\.json$/i.test(path)) {
      let j: unknown;
      try {
        j = JSON.parse(s);
      } catch {
        continue;
      }
      const walk = (n: unknown, said: Said, depth: number) => {
        if (depth > 12) return;
        if (typeof n === 'string') {
          if (n.length < 300 && by.has(tail(n))) tell(n, said);
        } else if (Array.isArray(n)) for (const x of n) walk(x, said, depth + 1);
        else if (n && typeof n === 'object') {
          const own = Object.entries(n).reduce<Said>((o, [k, v]) => ({ ...o, ...read(k, v) }), {});
          // A part that says how it was made in its own way was not made with the tool named further up
          const other = depth > 0 && !own.tool && Object.keys(n).some((k) => /^(method|made|how|.*script)$/i.test(k));
          const here: Said = { ...said, ...(other ? { tool: undefined } : {}), ...own };
          for (const [k, v] of Object.entries(n)) {
            if (by.has(tail(k))) tell(k, v && typeof v === 'object' ? Object.entries(v).reduce((o, [x, y]) => ({ ...o, ...read(x, y) }), here) : here);
            walk(v, here, depth + 1);
          }
        }
      };
      walk(j, {}, 0);
    } else {
      // Tables: CSV, TSV and Markdown with a line of headings
      const lines = s.split(/\r?\n/);
      const cells = (l: string) => (/\.csv$/i.test(path) ? [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1].replace(/^"|"$/g, '').replace(/""/g, '"')) : l.includes('\t') ? l.split('\t') : /^\s*\|/.test(l) ? l.trim().replace(/^\||\|$/g, '').split('|') : []).map((c) => c.trim().replace(/^[`*]+|[`*]+$/g, ''));
      let head: string[] = [];
      for (const l of lines) {
        const c = cells(l);
        if (c.length < 2) {
          head = [];
          continue;
        }
        if (!head.length) head = c;
        else for (const x of c) if (x.length < 300 && by.has(tail(x))) tell(x, c.reduce<Said>((o, v, i) => ({ ...o, ...read(head[i] ?? '', v) }), {}));
      }
    }
  }
}
