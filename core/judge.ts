// From facts and records to a judgement. The rule behind all rules: without a stated source and licence nothing passes.
import { T, isPattern, matches, type Asset, type Fact, type Ledger, type Rec, type RecordInput, type Text } from './model.ts';
import { findLicense, recognise, type License } from './licenses.ts';
import { fontMaker, FREE_PLAN, freePlan, paidPlan, siteOf, SITES } from './known.ts';

export type State = 'block' | 'unknown' | 'check' | 'ok' | 'out';
export interface Finding {
  rule: string;
  level: 'block' | 'unknown' | 'check' | 'info';
  what: Text;
  todo?: Text;
  /** A person has settled it, with this reason */
  settled?: string;
}
export interface Verdict {
  asset: Asset;
  state: State;
  record?: Rec;
  license: License | null;
  /** As written, when it is no known licence */
  licenseName: string;
  author: string;
  source: string;
  findings: Finding[];
  /** Ready to be confirmed, made of what the file says */
  proposal?: RecordInput;
  ai?: string;
}
export interface Context {
  /** Is there such a file in the game's folder? */
  exists(path: string): boolean;
}

const RANK: Record<string, number> = { engine: 0, file: 1, nearby: 2, list: 3, download: 4, name: 5, git: 6 };
export const best = (a: Asset, key: Fact['key'], ...where: Fact['where'][]): Fact | undefined => a.facts.filter((f) => f.key === key && (!where.length || where.includes(f.where))).sort((x, y) => RANK[x.where] - RANK[y.where])[0];

/** The licence a file names itself, with the sentence it was read from. */
export function statedLicense(a: Asset): { license: License | null; raw: string; fact: Fact } | null {
  const l = a.facts.filter((f) => f.key === 'license' || f.key === 'licenseUrl').sort((x, y) => RANK[x.where] - RANK[y.where]);
  for (const f of l) {
    const x = findLicense(f.value) ?? recognise(f.value);
    if (x) return { license: x, raw: f.value, fact: f };
  }
  const c = a.facts.filter((f) => f.key === 'copyright' || f.key === 'comment');
  for (const f of c) {
    const x = /creativecommons\.org|\bCC[\s-](BY|0)|SIL Open Font/i.test(f.value) ? findLicense(f.value) : null;
    if (x) return { license: x, raw: f.value, fact: f };
  }
  return l[0] ? { license: null, raw: l[0].value, fact: l[0] } : null;
}

/** The record that speaks about an asset: an exact path before a pattern, a longer pattern before a shorter one, a person before an assistant. */
export function recordOf(path: string, records: Rec[], also: string[] = []): Rec | undefined {
  let hit: { r: Rec; s: number } | undefined;
  for (const r of records) {
    for (const f of r.files) {
      const exact = f === path || also.includes(f);
      if (!exact && !matches(f, path)) continue;
      const s = (exact && !isPattern(f) ? 1e6 : f.length) + (r.confirmed ? 2e6 : 0) + (r.by === 'person' ? 0.5 : 0);
      // Of two equal ones the later one counts
      if (!hit || s >= hit.s) hit = { r, s };
    }
  }
  return hit?.r;
}

export function judge(a: Asset, ledger: Ledger, ctx: Context): Verdict {
  const { game } = ledger;
  const stated = statedLicense(a);
  const aiFact = best(a, 'ai');
  const r = recordOf(a.path, ledger.records, []);
  const findings: Finding[] = [];
  const add = (rule: string, level: Finding['level'], what: Text, todo?: Text) => {
    const s = ledger.settled.find((x) => x.rule === rule && x.path === a.path && x.hash === a.hash);
    findings.push(s ? { rule, level: 'info', what, settled: s.why } : { rule, level, what, ...(todo ? { todo } : {}) });
  };
  const srcFact = best(a, 'source', 'engine') ?? a.facts.find((f) => f.key === 'source' && /^https?:/.test(f.value) && siteOf(f.value)) ?? best(a, 'source');
  const site = srcFact ? siteOf(srcFact.value) ?? SITES.find((s) => s.name === srcFact.value) : undefined;
  const own = (s: string) => game.own.some((n) => s.toLowerCase().includes(n.toLowerCase()));
  const copy = best(a, 'copyright', 'file', 'nearby');
  const author = r?.author || best(a, 'author')?.value || (copy && !own(copy.value) ? copy.value : '') || '';

  // ---------- Which licence counts
  let license: License | null = null;
  let name = '';
  if (r) {
    license = findLicense(r.license) ?? (r.license ? null : r.kind === 'ai' ? findLicense('AI-terms') : r.kind === 'commissioned' ? findLicense('Commissioned') : r.kind === 'purchased' ? findLicense('Purchased') : r.kind === 'public-domain' ? findLicense('PDM-1.0') : null);
    name = license?.name ?? r.license ?? '';
  } else if (stated) {
    license = stated.license;
    name = license?.name ?? stated.raw.slice(0, 120);
  } else if (site?.license && a.type !== 'library') {
    license = findLicense(site.license);
    name = license?.name ?? '';
  }

  const out: Verdict = { asset: a, state: 'ok', license, licenseName: name, author, source: r?.source || srcFact?.value || '', findings, ...(r ? { record: r } : {}), ...(aiFact ? { ai: aiFact.value } : r?.kind === 'ai' ? { ai: r.aiTool || 'AI' } : {}) };
  if (!a.ships) return { ...out, state: 'out' };

  // ---------- Where does it come from?
  const selfEvident = !r && license && stated && ((a.type === 'library' && stated.fact.where !== 'nearby') || (a.type === 'font' && stated.fact.where === 'file' && (license.id === 'OFL-1.1' || license.id === 'Apache-2.0' || license.id === 'CC0-1.0')));
  if (!r && !selfEvident) {
    if (a.type === 'remote') {
      add('remote', 'check', T(`The game loads this from another website (named in ${srcFact?.value ?? 'its code'}).`, `游戏会从别的网站加载它（写在 ${srcFact?.value ?? '代码'} 里）。`), T('Say whose it is and what its licence allows. Better still, bring the file along: a website can change or vanish.', '请登记它属于谁、许可允许什么。最好把文件放进游戏：网站随时可能变动或消失。'));
    } else if (a.type === 'container') {
      add('container', 'check', T('This is a package. Rightsmith cannot look inside.', '这是打包文件，Rightsmith 看不到里面的内容。'), T('Record where it comes from, or check the folder with its sources instead.', '请登记来源，或者改为检查打包前的素材文件夹。'));
    } else if (a.type === 'library') {
      if (a.library?.absent) add('library-license', 'unknown', T('This library is not installed here, so its licence could not be read.', '这个库没有安装在这台电脑上，读不到许可证。'), T('Install the game’s libraries (npm install), then read again.', '请先安装游戏的依赖（npm install），再重新读取。'));
      else add('library-license', 'unknown', T('No licence was found for this library. Without one, nobody may use it.', '没有找到这个库的许可证。没有许可证就等于不允许使用。'), T('Look at its project page. If there is really no licence, ask the author or replace it.', '请查看它的项目主页。如果确实没有许可证，请联系作者或换掉它。'));
    } else {
      const clue = stated || srcFact || aiFact || copy;
      out.proposal = propose(a, stated, site?.license, srcFact?.value, own);
      if (clue) add('unrecorded', 'check', T('There are clues to its source, but nobody has confirmed them.', '有来源线索，但还没有人确认。'), T('Compare the clues with the page you got it from, then confirm.', '请对照当时下载的页面核实这些线索，然后确认。'));
      else add('unknown', 'unknown', T('Nothing says where this comes from.', '查不到它从哪里来。'), T('Record the source. If nobody remembers, replace it: what you cannot prove you should not publish.', '请登记来源。如果没人记得，就换掉它：说不清来源的素材不该发布。'));
    }
  }

  // ---------- The record itself
  if (r) {
    if (!r.confirmed) add('unconfirmed', 'check', r.by === 'ai' ? T('An AI assistant filled this in. A person has not confirmed it yet.', '这条是 AI 助手填的，还没有人确认。') : T('This record is not confirmed yet.', '这条记录还没有确认。'), T('Check it against the source and confirm it.', '请对照来源核实后确认。'));
    else if (a.hash && a.type !== 'remote' && a.type !== 'library') {
      const then = r.confirmed.files[a.path];
      if (then === undefined) add('new-file', 'check', T('This file came after the record was confirmed. The record covers it only because its path matches.', '这个文件是在记录确认之后才出现的，只是路径恰好匹配。'), T('Check that the record is true for this file as well, and confirm again.', '请确认这条记录对它也成立，再确认一次。'));
      else if (then !== a.hash) add('changed', 'check', T('The file has changed since it was confirmed.', '文件在确认之后被改过。'), T('Look whether it is still the same material, and confirm again.', '请看看是不是还是同一份素材，再确认一次。'));
    }
    const need = r.kind === 'purchased' || r.kind === 'commissioned';
    const there = (r.proof ?? []).filter((p) => ctx.exists(p));
    const gone = (r.proof ?? []).filter((p) => !ctx.exists(p));
    if (gone.length) add('proof-missing', 'check', T(`The proof is not where the record says: ${gone.join(', ')}.`, `找不到记录里写的凭证：${gone.join('、')}。`), T('Put the file back or correct the path.', '请放回文件或改正路径。'));
    else if (need && !there.length) add('proof', 'check', r.kind === 'purchased' ? T('Bought, but there is no receipt or licence on file.', '写的是购买，但没有留收据或授权书。') : T('Made on commission, but there is no contract on file.', '写的是委托制作，但没有留合同。'), T('Save it into a folder of the project and name it here. If somebody complains, this is what you need.', '请把它存进项目文件夹并在这里登记。万一有人投诉，需要的就是它。'));
    if (r.kind !== 'own' && !r.license && !license) add('no-license', 'check', T('The record does not say which licence applies.', '记录里没有写许可。'), T('Add the licence.', '请补上许可。'));
    if (r.kind === 'licensed' && r.license && !license) add('other-license', 'check', T(`“${r.license}” is no licence that Rightsmith knows, so its terms were not checked.`, `Rightsmith 不认识“${r.license}”，没有检查它的条款。`), T('Read the terms: does it allow use in a game that is sold, and must the author be named? Then settle this with a note.', '请读一遍条款：能不能用于收费游戏？要不要署名？然后写明结论，标为已处理。'));
    if (r.kind === 'ai' && !r.aiTool) add('ai-tool', 'check', T('Made with AI, but the tool is not named.', '写的是 AI 生成，但没写用的什么工具。'), T('Name the tool. Its terms decide whether you may sell the result.', '请写明工具：能不能商用由它的条款决定。'));
    const svc = r.kind === 'ai' && game.commercial !== false ? FREE_PLAN.find((x) => x.test.test(`${r.aiTool ?? ''} ${aiFact?.value ?? ''}`)) : undefined;
    const plan = `${r.aiTool ?? ''} ${r.note ?? ''}`;
    if (svc && freePlan(plan)) add('ai-plan', game.commercial ? 'block' : 'check', T(`${svc.name} allows only non-commercial use of what its free plan makes (${svc.url}).`, `${svc.name} 的条款规定，免费套餐生成的内容只能非商用（${svc.url}）。`), T('Make it again under a paid plan, or replace it.', '请用付费套餐重新生成，或换掉它。'));
    else if (svc && !paidPlan(plan)) add('ai-plan', 'check', T(`The plan is not named. ${svc.name} allows only non-commercial use of what its free plan makes (${svc.url}).`, `没写生成时用的套餐。${svc.name} 的条款规定，免费套餐生成的内容只能非商用（${svc.url}）。`), T('Add the plan of that day to the tool, e.g. “Pro plan”.', '请在“工具和套餐”里补上当时的套餐，例如“Pro 套餐”。'));
    // Does the file itself say something else?
    if (r.kind === 'own' || r.kind === 'commissioned') {
      const down = a.facts.find((f) => f.key === 'source' && (f.where === 'download' || f.where === 'name') && (siteOf(f.value) || f.where === 'name'));
      // Naming the stranger as the author of one's own work explains nothing: whose names are one's own is said once, in the settings
      const known = (s: string) => own(s) || (r.kind === 'commissioned' && !!r.author && s.toLowerCase().includes(r.author.toLowerCase()));
      const other = [copy?.where === 'file' ? copy.value : '', best(a, 'author', 'file')?.value ?? ''].find((s) => s && !known(s)) ?? (stated && stated.fact.where !== 'nearby' ? stated.raw : '');
      if (down) add('contradiction', 'check', T(`Recorded as ${r.kind === 'own' ? 'your own' : 'commissioned'}, but it seems to come from ${down.value}.`, `登记为${r.kind === 'own' ? '自己做的' : '委托制作'}，但它看起来来自 ${down.value}。`), T('Correct the record, or settle this with the explanation.', '请改正记录，或写明原因后标为已处理。'));
      else if (other) add('contradiction', 'check', T(`Recorded as ${r.kind === 'own' ? 'your own' : 'commissioned'}, but the file says: ${other.slice(0, 160)}`, `登记为${r.kind === 'own' ? '自己做的' : '委托制作'}，但文件里写着：${other.slice(0, 160)}`), T('Correct the record, or settle this with the explanation. If the name is yours, add it to your own names.', '请改正记录，或写明原因后标为已处理。如果这是你自己的名字，请加到“自己的名称”里。'));
    } else if (stated?.license && license && stated.fact.where === 'file' && stated.license.id !== license.id && !license.own) {
      add('license-differs', 'check', T(`The record says ${license.name}, the file says ${stated.license.name}.`, `记录写的是 ${license.name}，文件里写的是 ${stated.license.name}。`), T('Find out which one is right.', '请查清哪一个是对的。'));
    }
    // "All rights reserved" in the file and a free licence in the record do not go together
    const free = r.kind === 'public-domain' || (r.kind === 'licensed' && license?.credit === false && /^(CC0|PDM|Unlicense)/.test(license.id));
    const reserved = copy?.where === 'file' && !own(copy.value) && !stated?.license ? copy.value : '';
    if (reserved && (free || (r.kind === 'licensed' && /all rights reserved/i.test(reserved)))) add('contradiction', 'check', T(`Recorded as ${free ? 'free of rights' : license?.name ?? 'licensed'}, but the file says: ${reserved.slice(0, 160)}`, `登记为${free ? '没有版权限制' : license?.name ?? '已获许可'}，但文件里写着：${reserved.slice(0, 160)}`), T('Correct the record, or settle this with what you found out.', '请改正记录，或写明查到的情况后标为已处理。'));
    if (aiFact && r.kind !== 'ai') add('ai-unsaid', 'check', T(`The file carries signs of AI: ${aiFact.value}. The record does not mention it.`, `文件带有 AI 标记：${aiFact.value}，但记录里没有提。`), T('Record it as made with AI: Steam asks for it, and the terms of the tool apply.', '请登记为 AI 生成：Steam 要求申报，也要看工具的条款。'));
  }

  // ---------- What the licence allows
  const L = license;
  const proven = !!r?.confirmed && (r.kind === 'purchased' || r.kind === 'commissioned') && (r.proof ?? []).some((p) => ctx.exists(p));
  if (L && r?.kind !== 'own') {
    if (L.commercial === false) {
      if (game.commercial === true) add('non-commercial', 'block', T(`${L.name} forbids commercial use, and this game earns money.`, `${L.name} 禁止商业用途，而这个游戏要赚钱。`), T('Replace it, or ask the author for another licence in writing.', '请换掉它，或向作者索取书面的商用授权。'));
      else if (game.commercial === null) add('non-commercial', 'check', T(`${L.name} forbids commercial use.`, `${L.name} 禁止商业用途。`), T('Say in the settings whether the game earns money. Donations and advertising count as well.', '请在设置里说明游戏是否赚钱。打赏和广告也算。'));
      else add('non-commercial', 'info', T(`${L.name} forbids commercial use. This stops being fine on the day the game earns money.`, `${L.name} 禁止商业用途。游戏一旦开始赚钱就不能再用。`));
    }
    if (L.changes === false) {
      if (r?.modified) add('no-changes', 'block', T(`${L.name} forbids passing on changed versions, and this file was changed.`, `${L.name} 禁止分发修改版，而这个文件改过。`), T('Use the original, or ask the author.', '请用原版，或征得作者同意。'));
      else add('no-changes', a.type === 'audio' ? 'check' : 'info', a.type === 'audio' ? T(`${L.name} forbids changed versions. Music set to moving pictures counts as one under Creative Commons.`, `${L.name} 禁止演绎。按知识共享协议，给动态画面配乐也算演绎。`) : T(`${L.name}: use it exactly as it is, without cutting or colouring.`, `${L.name}：只能原样使用，不能裁剪或调色。`), a.type === 'audio' ? T('Ask the author, or choose other music.', '请征得作者同意，或换别的音乐。') : undefined);
    }
    if (L.shareAlike) add('share-alike', 'info', T(`${L.name}: if you change it, your version must be offered under the same licence.`, `${L.name}：如果你修改了它，修改后的版本也要用同样的许可公开。`));
    if (L.copyleft === 'strong' && !game.openSource) add('copyleft', 'block', a.type === 'library' ? T(`${L.name}: a game that contains this library must publish its own source code under the same licence. This game is not open source.`, `${L.name}：包含这个库的游戏必须用同样的许可公开源代码，而这个游戏不开源。`) : T(`${L.name} is meant for code and asks for the sources of everything it is combined with. For a closed game that is a risk.`, `${L.name} 是为代码设计的，要求公开与它组合的全部源码，对不开源的游戏有风险。`), T('Replace it, or ask the author for another licence.', '请换掉它，或向作者索取别的授权。'));
    if (L.copyleft === 'weak') add('copyleft-weak', a.type === 'library' ? 'info' : 'check', T(`${L.name}: changes to the library itself must be published, and players must be able to exchange it.`, `${L.name}：对这个库本身的修改要公开，并要让玩家能替换它。`));
    if (L.credit && !author && a.type !== 'library') add('no-author', 'check', T(`${L.name} asks for the author’s name, and none is known.`, `${L.name} 要求署名，但不知道作者是谁。`), T('Find the name on the page you got it from.', '请到下载页面查作者名。'));
    if (r?.kind === 'purchased' || L.own) if (L.note && !proven) add('terms', 'info', L.note);
  }

  // ---------- Fonts
  if (a.type === 'font') {
    const m = fontMaker(a.family ?? '', ...['copyright', 'vendor', 'comment', 'license'].map((k) => best(a, k as Fact['key'], 'file')?.value ?? ''));
    const free = L && ['OFL-1.1', 'Apache-2.0', 'CC0-1.0', 'MIT', 'Unlicense'].includes(L.id) && (stated?.license?.id === L.id || !m);
    if (m && !free && !proven) add('font-maker', m.use === 'no' ? 'block' : r?.confirmed ? 'check' : 'block', T(`Font of ${m.maker}. ${m.why.en}`, `${m.maker} 的字体。${m.why.zh}`), T('Replace it with a free font (for Chinese: Source Han Sans or Noto Sans SC, both OFL), or buy a licence for games and record the proof.', '请换成免费字体（中文可用思源黑体或 Noto Sans SC，都是 OFL），或购买游戏授权并登记凭证。'));
    const e = best(a, 'embedding')?.value ?? '';
    if (/^(restricted|preview)/.test(e) && !free && !proven && !m) add('embedding', 'check', T(`The font itself does not permit embedding: ${e}.`, `字体自身标记为不允许嵌入：${e}。`), T('Look for a licence that names games or embedding, and record it as bought with the proof.', '请找到写明“游戏”或“嵌入”的授权，登记为购买并附上凭证。'));
    const reserved = [best(a, 'copyright', 'file')?.value ?? '', best(a, 'license', 'file')?.value ?? ''].join(' ').match(/Reserved Font Name[s]?:?\s+["'“”]?([^"'“”.,;\n]{2,60})/i)?.[1]?.trim();
    if (reserved && r?.modified && a.family?.toLowerCase().includes(reserved.toLowerCase())) add('reserved-name', 'check', T(`The font was changed but still carries the reserved name “${reserved}”.`, `字体改过，但仍在使用保留名称“${reserved}”。`), T('Rename the changed font. Cutting it down to the characters in use counts as a change.', '请给改过的字体改名。只保留用到的字（子集化）也算修改。'));
  }

  // ---------- Anything
  if (a.broken) add('broken', 'check', T('The file cannot be read as what its name says. Its contents are unknown.', '文件内容和扩展名对不上，读不出来。'), T('Open it in a program that knows it. It may be damaged, encrypted, or have the wrong name.', '请用对应的软件打开看看，可能是损坏、加密或扩展名写错。'));
  if (site?.paid && !proven && !(r?.confirmed && r.kind === 'licensed')) add('paid-source', 'check', T(`${site.name} sells licences. A file from there may be an unpaid preview.`, `${site.name} 是付费素材站，这个文件可能是没付费的预览图。`), T('Record the purchase with its receipt, or replace the file.', '请登记购买并附上收据，或换掉它。'));
  const video = site && ['YouTube', '哔哩哔哩', 'Pinterest', '花瓣网'].includes(site.name);
  if (video && !(r?.confirmed && r.source && r.source !== srcFact?.value)) add('not-a-source', 'check', T(`${site!.name} only shows other people’s works. It gives no right to use them.`, `${site!.name} 只是展示别人作品的地方，不提供使用权。`), T('Find the author and ask, or replace it.', '请找到原作者取得许可，或换掉它。'));
  if (out.ai && a.type !== 'library') add('ai', 'info', T(`Made with AI (${out.ai}). Players see or hear it, so Steam wants it in the content survey.`, `AI 生成（${out.ai}）。玩家会看到或听到，按 Steam 要求要在内容调查里申报。`));

  // A record nobody has confirmed cannot talk away what the file itself says
  if (r && !r.confirmed) for (const f of judge(a, { ...ledger, records: [] }, ctx).findings) if (f.level === 'block' && !findings.some((x) => x.rule === f.rule)) findings.push(f);

  const levels = findings.map((f) => f.level);
  out.state = levels.includes('block') ? 'block' : levels.includes('unknown') ? 'unknown' : levels.includes('check') ? 'check' : 'ok';
  return out;
}

/** A record made of what the file says. A person still has to look. */
function propose(a: Asset, stated: ReturnType<typeof statedLicense>, siteLicense: string | undefined, source: string | undefined, own: (s: string) => boolean): RecordInput | undefined {
  const ai = best(a, 'ai');
  const author = best(a, 'author')?.value;
  const copy = best(a, 'copyright')?.value;
  const license = stated?.license?.id ?? (stated ? stated.raw.slice(0, 200) : siteLicense);
  if (!ai && !license && !source && !author && !copy) return undefined;
  const mine = [author, copy].some((x) => x && own(x));
  const evidence = a.facts.filter((f) => ['ai', 'license', 'licenseUrl', 'source', 'author', 'copyright', 'product'].includes(f.key)).slice(0, 8).map((f) => `${f.from}: ${f.value.slice(0, 200)}`).join('\n');
  return { files: [a.path], kind: ai ? 'ai' : mine && !license ? 'own' : 'licensed', ...(best(a, 'title') ? { title: best(a, 'title')!.value.slice(0, 200) } : {}), ...(author ? { author: author.slice(0, 200) } : copy ? { author: copy.slice(0, 200) } : {}), ...(source ? { source: source.slice(0, 500) } : {}), ...(license && !ai ? { license } : {}), ...(ai ? { aiTool: ai.value.slice(0, 200) } : {}), ...(evidence ? { evidence } : {}) };
}

export interface Overview {
  /** no: something must go; open: not settled yet; ready: everything is recorded and nothing speaks against it */
  release: 'no' | 'open' | 'ready';
  counts: Record<State, number>;
  notes: Finding[];
}
export function judgeAll(assets: Asset[], ledger: Ledger, ctx: Context): Verdict[] {
  // Exact copies share a record
  const by = new Map(assets.map((a) => [a.path, a]));
  return assets.map((a) => {
    const v = judge(a, ledger, ctx);
    if (v.record || !a.copies?.length || !a.ships) return v;
    const twin = a.copies.map((p) => by.get(p)).find((t) => t && ledger.records.some((r) => r.confirmed?.files[t.path] === t.hash && recordOf(t.path, [r])));
    if (!twin) return v;
    const r = recordOf(twin.path, ledger.records)!;
    const w = judge(a, { ...ledger, records: [{ ...r, files: [a.path], confirmed: r.confirmed && { at: r.confirmed.at, files: { [a.path]: a.hash } } }] }, ctx);
    return { ...w, record: r };
  });
}
export function overview(v: Verdict[], ledger: Ledger, creditsState: 'none' | 'old' | 'current' | 'unneeded', project?: { path: string; id: string }): Overview {
  const counts: Record<State, number> = { block: 0, unknown: 0, check: 0, ok: 0, out: 0 };
  for (const x of v) counts[x.state]++;
  const notes: Finding[] = [];
  if (ledger.game.commercial === null) notes.push({ rule: 'commercial', level: 'check', what: T('Nobody has said yet whether the game earns money. Many licences depend on it.', '还没有说明游戏是否赚钱，很多许可取决于这一点。'), todo: T('Choose it in the settings.', '请在设置里选择。') });
  if (creditsState === 'none') notes.push({ rule: 'credits', level: 'check', what: T('Some licences ask for names or licence texts, and the game has no credits file yet.', '有些许可要求署名或附上许可全文，而游戏还没有致谢文件。'), todo: T('Write the credits file and show it in the game or put it beside the program.', '请生成致谢文件，在游戏里显示或放在程序旁边。') });
  if (creditsState === 'old') notes.push({ rule: 'credits', level: 'check', what: T('The credits file no longer matches the records.', '致谢文件和现在的记录对不上了。'), todo: T('Write it again.', '请重新生成。') });
  const mine = project && findLicense(project.id);
  if (mine?.copyleft === 'strong' && !ledger.game.openSource) notes.push({ rule: 'project-license', level: 'check', what: T(`The project itself carries the ${mine.name} (${project!.path}), and the game is not recorded as open source. If any of the code is somebody else’s, you must publish the source of your game.`, `项目自带的许可是 ${mine.name}（${project!.path}），而游戏没有登记为开源。只要里面有别人的代码，你的游戏就必须公开源代码。`), todo: T('Say in the settings that the game is open source, or, if all of it is yours, remove that licence.', '请在设置里标为开源；如果代码全是你自己的，就换掉这份许可。') });
  const p = ledger.proposed;
  const said: Text[] = [...(p.commercial === false ? [T('the game earns no money', '游戏不赚钱')] : []), ...(p.openSource ? [T('the game is open source', '游戏开源')] : []), ...(p.own ? [T(`these names are yours: ${p.own.join(', ')}`, `这些是你们自己的名称：${p.own.join('、')}`)] : []), ...(p.exclude ? [T(`these files are not part of the game: ${p.exclude.join(', ')}`, `这些文件不进游戏：${p.exclude.join('、')}`)] : [])];
  if (said.length) notes.push({ rule: 'assistant', level: 'info', what: T(`An AI assistant says: ${said.map((x) => x.en).join('; ')}. This has no effect until you agree.`, `AI 助手提出：${said.map((x) => x.zh).join('；')}。你同意之前不生效。`), todo: T('Agree or decline.', '请同意或拒绝。') });
  const open = counts.unknown + counts.check + notes.filter((n) => n.level === 'check').length;
  return { release: counts.block ? 'no' : open ? 'open' : 'ready', counts, notes };
}
