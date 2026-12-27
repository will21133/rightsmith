import { useState } from 'react';
import type { Rec } from '../../core/model.ts';
import { KIND_NAMES } from '../../core/output.ts';
import { L, tt } from './i18n.ts';
import { toast } from './ui.tsx';
import { Thumb, type Ctx } from './Workspace.tsx';
import { RecordForm } from './RecordForm.tsx';

/** What an assistant has filled in. Each one is looked at by itself: there is no button for all of them on purpose. */
export function Pending({ ctx }: { ctx: Ctx }) {
  const l = ctx.game.ledger.records.filter((r) => !r.confirmed);
  const set = ctx.game.overview.notes.find((n) => n.rule === 'assistant');
  return (
    <main className="page">
      <h2>{L('To confirm', '待确认')}</h2>
      {l.length || set ? (
        <p className="muted">{L('Compare each one with its source page. You stand for it with your name, not the assistant.', '请逐条对照来源页面。为它负责的是你，不是助手。')}</p>
      ) : (
        <p className="muted">{L('Nothing waits for you. Suggestions of an AI assistant appear here.', '没有等你确认的内容。AI 助手的建议会出现在这里。')}</p>
      )}
      {set && (
        <article className="card">
          <h3>{L('Settings', '设置')}</h3>
          <p>{tt(set.what)}</p>
          <div className="row-end">
            <button type="button" className="btn" onClick={() => void ctx.change({ op: 'agree', yes: false })}>
              {L('Not true: decline', '不属实，拒绝')}
            </button>
            <button type="button" className="btn primary" onClick={() => void ctx.change({ op: 'agree', yes: true }).then((ok) => ok && toast(L('Confirmed.', '已确认。')))}>
              {L('This is true: confirm', '确认属实')}
            </button>
          </div>
        </article>
      )}
      {l.map((r) => (
        <Card key={r.id} ctx={ctx} r={r} />
      ))}
    </main>
  );
}
function Card({ ctx, r }: { ctx: Ctx; r: Rec }) {
  const [edit, setEdit] = useState(false);
  const of = ctx.game.verdicts.filter((v) => v.record?.id === r.id);
  const more = [...new Set(of.flatMap((v) => v.findings.filter((f) => f.level !== 'info' && f.rule !== 'unconfirmed').map((f) => tt(f.what))))];
  const { id, by, at, confirmed, ...input } = r;
  const rows: [string, string | undefined][] = [[L('Tool', '工具'), r.aiTool], [L('Licence', '许可'), r.license], [L('Author', '作者'), r.author], [L('From', '来源'), r.source], [L('Proof', '凭证'), r.proof?.join('\n')], [L('What it read', '它查到的依据'), r.evidence], [L('Note', '备注'), r.note]];
  return (
    <article className="card">
      <div className="thumbs">
        {of.slice(0, 8).map((v) => (
          <Thumb key={v.asset.path} root={ctx.game.root} v={v} size={48} />
        ))}
        {of.length > 8 && <span className="muted">+{of.length - 8}</span>}
      </div>
      <h3>
        {tt(KIND_NAMES[r.kind])}
        {r.title ? ` · ${r.title}` : ''}
      </h3>
      <p className="path">{r.files.slice(0, 4).join('\n')}{r.files.length > 4 ? `\n${L(`and ${r.files.length - 4} more`, `另有 ${r.files.length - 4} 个`)}` : ''}</p>
      {!of.length && <p className="muted">{L('Another record already covers these files.', '这些文件已由另一条记录覆盖。')}</p>}
      {edit ? (
        <RecordForm start={input} licenses={ctx.info.licenses} onCancel={() => setEdit(false)} onSave={(x) => ctx.change({ op: 'edit', id, record: { ...x, files: r.files } })} />
      ) : (
        <>
          <dl className="facts">
            {rows.filter(([, v]) => v).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{/^https?:\/\/\S+$/.test(v!) ? <a href={v} target="_blank" rel="noreferrer noopener">{v}</a> : v}</dd>
              </div>
            ))}
          </dl>
          {more.map((m) => (
            <p key={m} className="warn">
              {m}
            </p>
          ))}
          <div className="row-end">
            <button type="button" className="btn" onClick={() => void ctx.change({ op: 'remove', ids: [id] })}>
              {L('Not true: remove', '不属实，删除')}
            </button>
            <button type="button" className="btn" onClick={() => setEdit(true)}>
              {L('Correct it', '修改')}
            </button>
            <button type="button" className="btn primary" onClick={() => void ctx.change({ op: 'confirm', ids: [id] }).then((ok) => ok && toast(L('Confirmed.', '已确认。')))}>
              {L('This is true: confirm', '确认属实')}
            </button>
          </div>
        </>
      )}
    </article>
  );
}
