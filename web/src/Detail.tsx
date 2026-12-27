import { useEffect, useMemo, useState } from 'react';
import { FolderSearch, X } from 'lucide-react';
import type { Fact, RecordInput } from '../../core/model.ts';
import type { Finding, Verdict } from '../../core/judge.ts';
import { KIND_NAMES, STATES, TYPES } from '../../core/output.ts';
import { api, fileUrl } from './api.ts';
import { errText, getLang, L, tt } from './i18n.ts';
import { toast } from './ui.tsx';
import type { Ctx } from './Workspace.tsx';
import { RecordForm } from './RecordForm.tsx';

const KEY: Record<Fact['key'], [string, string]> = { author: ['Author', '作者'], copyright: ['Copyright', '版权声明'], license: ['Licence', '许可'], licenseUrl: ['Licence page', '许可网址'], source: ['From', '来源'], title: ['Title', '标题'], tool: ['Made with', '制作软件'], ai: ['Sign of AI', 'AI 标记'], vendor: ['Maker', '厂商'], embedding: ['Embedding', '嵌入许可'], added: ['Added', '加入时间'], product: ['Product', '商品'], comment: ['Remark', '附注'] };
const WHERE: Record<Fact['where'], [string, string]> = { file: ['in the file', '文件里写的'], download: ['download record', '下载记录'], nearby: ['file beside it', '旁边的文件'], name: ['file name', '文件名'], git: ['repository', '代码仓库'], engine: ['engine', '引擎记录'], list: ['', ''] };
const FIXED = new Set(['unknown', 'unrecorded', 'unconfirmed', 'new-file', 'changed', 'non-commercial', 'copyleft', 'no-changes', 'font-maker', 'ai-plan', 'library-license', 'container', 'remote']);
const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n > 1000 ? `${Math.round(n / 1000)} KB` : `${n} B`);

function Preview({ root, v }: { root: string; v: Verdict }) {
  const { path, type, broken } = v.asset;
  const url = fileUrl(root, path);
  const [css, setCss] = useState('');
  useEffect(() => {
    if (type !== 'font' || !/\.(ttf|otf|woff2?)$/i.test(path) || path.includes('#')) return;
    const f = new FontFace('rs-preview', `url("${url}")`);
    let on = true;
    f.load().then((x) => (document.fonts.add(x), on && setCss('rs-preview')), () => {});
    return () => {
      on = false;
      document.fonts.delete(f);
    };
  }, [type, path, url]);
  if (broken || path.includes('#')) return null;
  if (type === 'image' && /\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i.test(path)) return <div className="preview"><img src={url} alt="" /></div>;
  if (type === 'audio' && /\.(mp3|wav|ogg|oga|opus|flac|m4a|aac)$/i.test(path)) return <audio controls preload="metadata" src={url} />;
  if (type === 'video' && /\.(mp4|webm|mov)$/i.test(path)) return <video controls preload="metadata" src={url} />;
  if (type === 'font' && css) return <p className="specimen" style={{ fontFamily: css }}>{L('Ag 123 The quick brown fox', '永 Ag 123 天地玄黄')}</p>;
  return null;
}

function Problem({ ctx, v, f }: { ctx: Ctx; v: Verdict; f: Finding }) {
  const [why, setWhy] = useState<string | null>(null);
  const key = { rule: f.rule, path: v.asset.path };
  const names = [...new Set(v.asset.facts.filter((x) => x.key === 'author' && x.where === 'file' && x.value.length < 60).map((x) => x.value))];
  return (
    <li className={f.settled ? 'settled' : f.level}>
      <p>{tt(f.what)}</p>
      {f.todo && <p className="todo">{tt(f.todo)}</p>}
      {f.settled && (
        <p className="todo">
          {L('Settled: ', '已处理：')}
          {f.settled}{' '}
          <button type="button" className="text-btn" onClick={() => void ctx.change({ op: 'unsettle', ...key })}>
            {L('Take back', '撤回')}
          </button>
        </p>
      )}
      {f.rule === 'contradiction' && !f.settled && names.map((n) => (
        <button key={n} type="button" className="text-btn" onClick={() => void ctx.change({ op: 'game', game: { own: [...ctx.game.ledger.game.own, n] } })}>
          {L(`“${n}” is one of us`, `“${n}”是我们自己人`)}
        </button>
      ))}
      {f.level === 'check' && !FIXED.has(f.rule) && (why === null ? (
        <button type="button" className="text-btn" onClick={() => setWhy('')}>
          {L('Settle with an explanation', '写明原因，标为已处理')}
        </button>
      ) : (
        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault();
            if (why.trim().length > 2) void ctx.change({ op: 'settle', ...key, hash: v.asset.hash, why });
          }}
        >
          <input className="input" autoFocus value={why} onChange={(e) => setWhy(e.target.value)} placeholder={L('Why is this fine?', '为什么没有问题？')} />
          <button type="submit" className="btn" disabled={why.trim().length < 3}>
            {L('Settle', '确定')}
          </button>
        </form>
      ))}
    </li>
  );
}

export function Detail({ ctx, items, onDone, onClose }: { ctx: Ctx; items: Verdict[]; onDone: () => void; onClose: () => void }) {
  const { game, info } = ctx;
  const one = items.length === 1 ? items[0] : null;
  const [git, setGit] = useState<Fact[]>([]);
  const [edit, setEdit] = useState(false);
  const [whole, setWhole] = useState(false);
  useEffect(() => {
    if (one && one.asset.type !== 'remote') api.history(game.root, one.asset.path).then((r) => setGit(r.facts), () => {});
  }, [game.root, one]);
  // The whole folder can be recorded at once, also for files that come later
  const dir = useMemo(() => {
    const d = items.map((v) => (v.asset.type === 'remote' || !v.asset.path.includes('/') ? '' : v.asset.path.slice(0, v.asset.path.lastIndexOf('/'))));
    return d[0] && d.every((x) => x === d[0]) ? d[0] : '';
  }, [items]);
  const inDir = dir ? game.verdicts.filter((v) => v.asset.path.startsWith(`${dir}/`) && v.state !== 'out').length : 0;

  const r = one?.record;
  // The facts of several files count only where they agree
  const same = items.every((v) => v.proposal && ['kind', 'author', 'license', 'source', 'aiTool'].every((k) => (v.proposal as any)[k] === (items[0].proposal as any)?.[k]));
  const start: RecordInput = r ? { files: r.files, kind: r.kind, title: r.title, author: r.author, source: r.source, license: r.license, attribution: r.attribution, modified: r.modified, aiTool: r.aiTool, proof: r.proof, evidence: r.evidence, note: r.note } : { ...(same && items[0].proposal ? items[0].proposal : { kind: 'own' as const }), files: items.map((v) => v.asset.path) };
  if (!one && start.title) delete start.title;
  const save = async (x: RecordInput) => {
    const ok = await ctx.change(r ? { op: 'edit', id: r.id, record: x } : { op: 'add', records: [{ ...x, files: whole ? [`${dir}/**`] : items.map((v) => v.asset.path) }] });
    if (ok) {
      setEdit(false);
      toast(L('Saved.', '已保存。'));
      onDone();
    }
    return ok;
  };
  const facts = one ? [...one.asset.facts, ...git].filter((f) => f.where !== 'list' || f.key !== 'source') : [];
  const problems = one ? one.findings : [];
  const form = !one || !r || edit;
  const remote = one?.asset.type === 'remote';
  return (
    <div className="d">
      <header>
        <div>
          <h2>{one ? (one.asset.library ? `${one.asset.library.name} ${one.asset.library.version}` : remote ? one.asset.path : one.asset.path.split('/').pop()) : L(`${items.length} files`, `${items.length} 个文件`)}</h2>
          <p className="muted">
            {one ? (
              <>
                {tt(TYPES[one.asset.type])}
                {one.asset.bytes ? ` · ${size(one.asset.bytes)}` : ''}
                {one.asset.family ? ` · ${one.asset.family}` : ''} · <i className={`dot ${one.state}`} /> {tt(STATES[one.state])}
              </>
            ) : (
              dir || L('from several folders', '来自多个文件夹')
            )}
          </p>
        </div>
        {one && !remote && (
          <button type="button" className="icon-btn" title={L('Show in folder', '在文件夹中显示')} aria-label={L('Show in folder', '在文件夹中显示')} onClick={() => api.reveal({ folder: game.root, asset: one.asset.path }).catch((e) => toast(errText(e), 'error'))}>
            <FolderSearch size={16} />
          </button>
        )}
        <button type="button" className="icon-btn" title={L('Close', '关闭')} aria-label={L('Close', '关闭')} onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      {one && <Preview root={game.root} v={one} />}
      {one && !!problems.length && (
        <ul className="problems">
          {problems.map((f, i) => (
            <Problem key={`${f.rule}${i}`} ctx={ctx} v={one} f={f} />
          ))}
        </ul>
      )}
      {!!facts.length && (
        <section>
          <h3>{L('What is known', '已知线索')}</h3>
          <dl className="facts">
            {facts.map((f, i) => (
              <div key={i}>
                <dt>{KEY[f.key][getLang() === 'zh' ? 1 : 0]}</dt>
                <dd>
                  {/^https?:\/\/\S+$/.test(f.value) ? <a href={f.value} target="_blank" rel="noreferrer noopener">{f.value}</a> : f.value.length > 320 ? `${f.value.slice(0, 320)}…` : f.value}
                  <small title={f.from}>{WHERE[f.where][getLang() === 'zh' ? 1 : 0]}{f.where === 'nearby' ? ` ${f.from}` : ''}</small>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {one?.asset.copies && (
        <p className="muted">
          {L(`The same file also lies at: ${one.asset.copies.slice(0, 4).join(', ')}`, `完全相同的文件还在：${one.asset.copies.slice(0, 4).join('、')}`)}
        </p>
      )}
      <section>
        <h3>{r && !edit ? L('Record', '登记内容') : L('Where does it come from?', '它从哪里来？')}</h3>
        {r && !edit && (
          <>
            <dl className="facts">
              {([[L('Kind', '方式'), tt(KIND_NAMES[r.kind])], [L('Tool', '工具'), r.aiTool], [L('Licence', '许可'), one!.licenseName], [L('Author', '作者'), r.author], [L('From', '来源'), r.source], [L('Proof', '凭证'), r.proof?.join('\n')], [L('Credit line', '署名原文'), r.attribution], [L('Checked', '核实依据'), r.evidence], [L('Note', '备注'), r.note], [L('Covers', '范围'), r.files.length > 3 ? L(`${r.files.length} files`, `${r.files.length} 个文件`) : r.files.join('\n')], [L('Confirmed', '确认时间'), r.confirmed ? new Date(r.confirmed.at).toLocaleString(getLang() === 'zh' ? 'zh-CN' : 'en-GB') : L('not yet', '还没有')]] as [string, string | undefined][]).filter(([, x]) => x).map(([a, b]) => (
                <div key={a}>
                  <dt>{a}</dt>
                  <dd>{b}</dd>
                </div>
              ))}
            </dl>
            <div className="row-end">
              <button type="button" className="btn" onClick={() => void ctx.change({ op: 'remove', ids: [r.id] })}>
                {L('Remove', '删除')}
              </button>
              <button type="button" className="btn" onClick={() => setEdit(true)}>
                {L('Edit', '修改')}
              </button>
              {(!r.confirmed || problems.some((f) => f.rule === 'changed' || f.rule === 'new-file')) && (
                <button type="button" className="btn primary" onClick={() => void ctx.change({ op: 'confirm', ids: [r.id] }).then((ok) => ok && toast(L('Confirmed.', '已确认。')))}>
                  {L('This is true: confirm', '确认属实')}
                </button>
              )}
            </div>
          </>
        )}
        {form && (
          <RecordForm
            start={start}
            licenses={info.licenses}
            onSave={save}
            onCancel={edit ? () => setEdit(false) : undefined}
            scope={
              !r && dir && inDir > items.length ? (
                <label className="tick">
                  <input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} />{' '}
                  <span>{L(`The same is true for all ${inDir} files in ${dir}`, `${dir} 里的全部 ${inDir} 个文件都是这样`)}</span>
                </label>
              ) : undefined
            }
          />
        )}
      </section>
    </div>
  );
}
