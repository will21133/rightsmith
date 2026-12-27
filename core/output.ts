// What comes out: the credits for the game, a draft for Steam's question about AI, and a report to keep.
import { APP_VERSION, isPattern, type Asset, type Lang, type Ledger, type Text } from './model.ts';
import { best, type Overview, type State, type Verdict } from './judge.ts';
import { escapeXml } from './xml.ts';
import { OFL } from './ofl.ts';
import { TEXTS } from './texts.ts';
import type { Scan } from './scan.ts';

const pick = (t: Text, l: Lang) => t[l];
export const TYPES: Record<Asset['type'], Text> = {
  font: { en: 'Fonts', zh: '字体' },
  image: { en: 'Pictures', zh: '图片' },
  audio: { en: 'Music and sound', zh: '音乐和音效' },
  video: { en: 'Video', zh: '视频' },
  model: { en: '3D models', zh: '3D 模型' },
  container: { en: 'Packages', zh: '打包文件' },
  library: { en: 'Software libraries', zh: '代码库' },
  remote: { en: 'Loaded from the internet', zh: '联网加载' },
};
export const STATES: Record<State, Text> = {
  block: { en: 'Must not be released', zh: '不能发布' },
  unknown: { en: 'Source unknown', zh: '来源不明' },
  check: { en: 'To be checked', zh: '待核实' },
  ok: { en: 'Recorded, no objection', zh: '已登记，未见问题' },
  out: { en: 'Not part of the game', zh: '不进游戏' },
};
export const RELEASE: Record<Overview['release'], Text> = {
  no: { en: 'Do not release yet: something must be replaced or licensed.', zh: '现在不能发布：有素材必须更换或取得授权。' },
  open: { en: 'Not settled yet: some sources or licences are open.', zh: '还没查清：有素材的来源或许可没有落实。' },
  ready: { en: 'Everything is recorded, and none of the checks found an objection.', zh: '全部已登记，各项检查没有发现问题。' },
};
const LIMITS: Text = {
  en: 'This report compares records and file contents with known licences. It cannot tell whether a picture or a melody resembles somebody else’s work, whether a record is true, or how a court would decide. It is no legal advice.',
  zh: '本报告只是把登记内容、文件内容与已知许可条款对照。它判断不了图像或旋律是否与别人的作品相似、登记是否属实，也不能预测法院怎么判。它不是法律意见。',
};

/** Works that have to be named, or whose licence text has to come along. */
interface Credit {
  type: Asset['type'];
  title: string;
  author: string;
  license: string;
  url: string;
  source: string;
  modified: boolean;
  attribution: string;
  text: string;
  copyright: string;
  /** The licence text has to come along, and is not here */
  missing: boolean;
}
const OPEN = new Set(['unknown', 'unrecorded', 'unconfirmed', 'library-license', 'container', 'remote', 'contradiction']);
/** Only what is settled goes into the credits: a guess printed there would look like a fact. */
const settled = (x: Verdict) => x.state !== 'out' && x.state !== 'block' && !x.findings.some((f) => f.level !== 'info' && OPEN.has(f.rule));
export const leftOut = (v: Verdict[]) => v.filter((x) => x.state !== 'out' && !settled(x)).length;
function credits(v: Verdict[]): Credit[] {
  const out = new Map<string, Credit>();
  for (const x of v) {
    const { asset: a, record: r, license: L } = x;
    if (!settled(x) || (!L && !r)) continue;
    if (r?.kind === 'own' || (!L?.credit && !r?.attribution && !(r && r.kind === 'licensed' && r.author))) continue;
    const copyright = best(a, 'copyright', 'file', 'nearby')?.value.split('\n')[0] ?? '';
    const title = r?.title || a.library?.name || a.family || best(a, 'title')?.value || (r && r.files.length === 1 && !isPattern(r.files[0]) ? a.path.split('/').pop()!.replace(/\.[^.]*$/, '') : '') || '';
    const c: Credit = {
      type: a.type === 'remote' ? 'image' : a.type,
      title: a.library?.version ? `${title} ${a.library.version}` : title,
      author: (a.type === 'library' || a.type === 'font') && copyright ? copyright : x.author,
      license: L?.id.startsWith('CC-') || !L ? L?.name ?? x.licenseName : L.name,
      url: L?.url ?? '',
      source: /^https?:/.test(x.source) ? x.source : '',
      modified: !!r?.modified,
      attribution: r?.attribution ?? '',
      text: a.library?.licenseText ?? (L?.id === 'OFL-1.1' ? OFL : L?.text ? (TEXTS[L.id] ?? '') : ''),
      missing: !!L?.text && !a.library?.licenseText && L.id !== 'OFL-1.1' && !TEXTS[L.id],
      copyright,
    };
    const key = r?.attribution || [c.type, r ? r.id : c.title, c.author, c.license].join('|');
    if (!out.has(key)) out.set(key, c);
  }
  return [...out.values()];
}
export const needsCredits = (v: Verdict[]) => credits(v).length > 0;

export function creditsText(v: Verdict[], ledger: Ledger, lang: Lang): string {
  const l = credits(v);
  const zh = lang === 'zh';
  const out: string[] = [`${ledger.game.name || (zh ? '本游戏' : 'This game')}${zh ? '：致谢与许可' : ': credits and licences'}`, ''];
  if (!l.length) return [...out, zh ? '没有需要署名的素材。' : 'Nothing in this game requires a credit.', ''].join('\n');
  const texts = new Map<string, string[]>();
  for (const type of ['image', 'model', 'audio', 'video', 'font', 'container', 'library'] as const) {
    const part = l.filter((c) => c.type === type).sort((a, b) => a.title.localeCompare(b.title));
    if (!part.length) continue;
    out.push(pick(TYPES[type], lang), '-'.repeat(32), '');
    for (const c of part) {
      if (c.attribution) out.push(c.attribution);
      else {
        const by = c.author && !c.author.startsWith(c.title) ? c.author : '';
        out.push(`${c.title ? (type === 'library' || type === 'font' ? c.title : zh ? `《${c.title}》` : `“${c.title}”`) : ''}${by ? `${c.title ? (type === 'library' || type === 'font' ? ' · ' : zh ? '，作者 ' : ' by ') : ''}${by}` : ''}`.trim() || c.license);
        out.push(`  ${zh ? '许可：' : 'Licence: '}${c.license}${c.url ? ` (${c.url})` : ''}`);
        if (c.source) out.push(`  ${zh ? '来源：' : 'Source: '}${c.source}`);
        if (c.modified) out.push(zh ? '  为本游戏做过修改。' : '  Changed for this game.');
      }
      out.push('');
      if (c.text) {
        // A standard text says nothing about whose work it is: the copyright line belongs to it
        const mine = c.copyright && !c.text.includes(c.copyright) ? c.copyright : '';
        const who = [c.title || c.author, mine && mine !== c.title ? mine : ''].filter(Boolean).join('\n');
        texts.set(c.text, [...(texts.get(c.text) ?? []), who]);
      }
    }
  }
  if (texts.size) {
    out.push('', zh ? '许可全文' : 'Licence texts', '='.repeat(32), '');
    for (const [t, who] of texts) out.push([...new Set(who)].join('\n'), '', t.trim(), '', '-'.repeat(32), '');
  }
  const missing = [...new Set(l.filter((c) => c.missing).map((c) => `${c.title || c.author || c.license}: ${c.license} ${c.url}`))];
  if (missing.length) out.push('', zh ? '【以下许可要求附上全文，但没有找到，请从链接取得后补在这里】' : '[These licences ask for their full text, which was not found. Get it from the address and add it here]', ...missing, '');
  // Windows line ends inside a licence text must not make the file look changed
  return `${out.join('\n').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trimEnd()}\n`;
}

/** For the content survey of Steam. What only a person can know stays open. */
export function aiDisclosure(v: Verdict[], lang: Lang): { text: string; items: { type: string; tool: string; files: number }[] } {
  const m = new Map<string, { type: Asset['type']; tool: string; files: number }>();
  for (const x of v) {
    if (x.state === 'out' || !x.ai || x.asset.type === 'library') continue;
    const tool = x.record?.aiTool || x.ai;
    const k = `${x.asset.type}|${tool}`;
    const o = m.get(k) ?? { type: x.asset.type, tool, files: 0 };
    o.files++;
    m.set(k, o);
  }
  const items = [...m.values()].map((x) => ({ type: pick(TYPES[x.type], lang), tool: x.tool, files: x.files }));
  const zh = lang === 'zh';
  if (!items.length) return { items, text: zh ? '没有登记为 AI 生成的素材，文件里也没发现 AI 标记。注意：很多工具不留标记，只有做的人知道。如果用过 AI，请先登记再填表。' : 'No material is recorded as made with AI, and no file carries a sign of it. Most tools leave no sign: only the people who made the material know. If AI was used, record it before you answer the survey.' };
  return {
    items,
    text: zh
      ? `预先生成的 AI 内容（Pre-Generated）\n\n本游戏随附的部分内容借助 AI 工具制作：\n${items.map((i) => `- ${i.type}：${i.tool}（${i.files} 个文件）`).join('\n')}\n\n【请补充：由谁、怎样审核和修改过；是否确认没有侵犯他人权利】\n\n实时生成的 AI 内容（Live-Generated）\n\n【请回答：游戏运行时会不会用 AI 生成内容？会的话，用了哪些防护措施】`
      : `Pre-generated AI content\n\nPart of the content that ships with this game was made with the help of AI tools:\n${items.map((i) => `- ${i.type}: ${i.tool} (${i.files} ${i.files === 1 ? 'file' : 'files'})`).join('\n')}\n\n[Add: who reviewed and edited it and how, and that it does not infringe the rights of others]\n\nLive-generated AI content\n\n[Answer: does the game create content with AI while it runs? If so, which guardrails are in place?]`,
  };
}

const csvCell = (s: string) => { const t = /^[=+\-@\t]/.test(s) ? `'${s}` : s; return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
export function csv(v: Verdict[], lang: Lang): string {
  const zh = lang === 'zh';
  const head = zh ? ['文件', '类型', '结论', '作者', '来源', '许可', '登记方式', '已确认', '问题'] : ['File', 'Type', 'Result', 'Author', 'Source', 'Licence', 'Kind', 'Confirmed', 'Findings'];
  const kinds: Record<string, Text> = KIND_NAMES;
  return `\uFEFF${[head, ...v.map((x) => [x.asset.path, pick(TYPES[x.asset.type], lang), pick(STATES[x.state], lang), x.author, x.source, x.licenseName, x.record ? pick(kinds[x.record.kind], lang) : '', x.record?.confirmed?.at.slice(0, 10) ?? '', x.findings.filter((f) => f.level !== 'info').map((f) => pick(f.what, lang)).join(' / ')])].map((r) => r.map((c) => csvCell(c.replace(/\r?\n/g, ' '))).join(',')).join('\r\n')}\r\n`;
}
export const KIND_NAMES: Record<string, Text> = {
  own: { en: 'Our own work', zh: '自己制作' },
  commissioned: { en: 'Made for us', zh: '委托制作' },
  licensed: { en: 'Under a free licence', zh: '免费许可' },
  purchased: { en: 'Bought', zh: '购买授权' },
  ai: { en: 'Made with AI', zh: 'AI 生成' },
  'public-domain': { en: 'Public domain', zh: '公有领域' },
};

export function reportHtml(scan: Scan, v: Verdict[], o: Overview, ledger: Ledger, lang: Lang): string {
  const zh = lang === 'zh';
  const e = escapeXml;
  const L = (en: string, cn: string) => (zh ? cn : en);
  const day = new Date(scan.at).toLocaleString(zh ? 'zh-CN' : 'en-GB');
  const row = (x: Verdict) => `<tr><td class="p">${e(x.asset.path)}</td><td>${e([x.author, x.licenseName].filter(Boolean).join(' · ').slice(0, 220))}${/^https?:/.test(x.source) ? `<br><a href="${e(x.source)}">${e(x.source.slice(0, 90))}</a>` : ''}</td><td>${x.findings.filter((f) => f.level !== 'info' || f.settled).map((f) => `<p>${e(pick(f.what, lang))}${f.settled ? ` <b>${L('Settled:', '已处理：')}</b> ${e(f.settled)}` : ''}</p>`).join('')}</td></tr>`;
  const part = (s: State) => {
    const l = v.filter((x) => x.state === s);
    if (!l.length) return '';
    return `<h2 id="${s}">${e(pick(STATES[s], lang))} <span>${l.length}</span></h2><table><thead><tr><th>${L('File', '文件')}</th><th>${L('Author, licence, source', '作者、许可、来源')}</th><th>${L('Findings', '说明')}</th></tr></thead><tbody>${l.slice(0, 5000).map(row).join('')}</tbody></table>`;
  };
  return `<!DOCTYPE html><html lang="${zh ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${e(ledger.game.name || scan.root.split(/[\\/]/).pop()!)} · ${L('asset rights', '素材版权')}</title><style>
body{font:14px/1.55 -apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:#20242a;max-width:1040px;margin:40px auto;padding:0 24px}h1{font-size:26px;margin:0 0 4px}h2{font-size:18px;margin:36px 0 8px}h2 span{color:#6b7280;font-weight:400}.m{color:#5b6472}.r{font-size:17px;margin:20px 0;padding:14px 18px;border:1px solid #d5d9e0;border-radius:8px}.no{border-color:#b3372f;color:#8f2a23}.ready{border-color:#2f7d4f;color:#20613b}table{border-collapse:collapse;width:100%;table-layout:fixed}th,td{text-align:left;vertical-align:top;padding:7px 12px 7px 0;border-bottom:1px solid #e6e9ee;overflow-wrap:anywhere}th{color:#5b6472;font-weight:600}td p{margin:0 0 4px}.p{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px}a{color:#28518f}@media print{body{margin:0;max-width:none}}
</style></head><body><h1>${e(ledger.game.name || scan.root.split(/[\\/]/).pop()!)}</h1><p class="m">${L('Rights to the assets', '素材版权检查')} · ${e(day)} · Rightsmith ${APP_VERSION}</p>
<p class="r ${o.release}">${e(pick(RELEASE[o.release], lang))}</p>
<p>${(['block', 'unknown', 'check', 'ok', 'out'] as State[]).map((s) => `${e(pick(STATES[s], lang))}: <b>${o.counts[s]}</b>`).join(' &nbsp; ')}</p>
<p>${L('The game earns money', '游戏是否赚钱')}: <b>${ledger.game.commercial === null ? L('not said', '未说明') : ledger.game.commercial ? L('yes', '是') : L('no', '否')}</b>. ${e(pick(scan.shipping, lang))}</p>
${o.notes.map((n) => `<p>${e(pick(n.what, lang))}</p>`).join('')}
${part('block')}${part('unknown')}${part('check')}${part('ok')}
${scan.skipped.length || ledger.exclude.length ? `<h2>${L('Not looked at', '没有检查的部分')}</h2><table><tbody>${[...scan.skipped.map((s) => [s.path, pick(s.why, lang)]), ...ledger.exclude.map((s) => [s, L('left out by you', '你设置为不包含')])].slice(0, 500).map(([a, b]) => `<tr><td class="p">${e(a)}</td><td>${e(b)}</td></tr>`).join('')}</tbody></table>` : ''}
<h2>${L('What this report cannot say', '这份报告不能说明什么')}</h2><p>${e(pick(LIMITS, lang))}</p></body></html>`;
}
export { LIMITS };
