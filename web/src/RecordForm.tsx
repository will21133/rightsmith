import { useState, type ReactNode } from 'react';
import type { Kind, RecordInput } from '../../core/model.ts';
import { KIND_NAMES } from '../../core/output.ts';
import type { License } from '../../core/licenses.ts';
import { L, tt } from './i18n.ts';

const KINDS: Kind[] = ['own', 'licensed', 'purchased', 'ai', 'commissioned', 'public-domain'];
const COMMON = ['CC0-1.0', 'CC-BY-4.0', 'CC-BY-3.0', 'CC-BY-SA-4.0', 'CC-BY-NC-4.0', 'OFL-1.1', 'MIT', 'Apache-2.0', 'Unsplash', 'Pexels', 'Pixabay', 'Unity-Asset-Store'];

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
/** Where something comes from. What a person saves here counts as confirmed by them. */
export function RecordForm({ start, licenses, onSave, onCancel, scope }: { start: RecordInput; licenses: License[]; onSave: (r: RecordInput) => Promise<boolean>; onCancel?: () => void; scope?: ReactNode }) {
  const [r, setR] = useState<RecordInput>(start);
  const [proof, setProof] = useState((start.proof ?? []).join('\n'));
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<RecordInput>) => setR({ ...r, ...p });
  const lic = licenses.find((l) => l.id.toLowerCase() === (r.license ?? '').toLowerCase());
  const [other, setOther] = useState(!!start.license && !licenses.some((l) => l.id.toLowerCase() === start.license!.toLowerCase()));
  const k = r.kind;
  const rest = licenses.filter((l) => !COMMON.includes(l.id) && !['Commissioned', 'Purchased', 'AI-terms'].includes(l.id));
  const save = async () => {
    setBusy(true);
    // Fields that this kind does not show must not travel along unseen
    const hidden: (keyof RecordInput)[] = k === 'own' ? ['author', 'source', 'license', 'aiTool', 'proof'] : k === 'ai' ? ['author', 'license'] : k === 'licensed' || k === start.kind ? ['aiTool'] : ['aiTool', 'license'];
    const shown = Object.fromEntries(Object.entries({ ...r, proof: proof.split('\n').map((x) => x.trim()).filter(Boolean) }).filter(([x]) => !hidden.includes(x as keyof RecordInput))) as RecordInput;
    const ok = await onSave({ ...shown, });
    if (!ok) setBusy(false);
  };
  const ready = k === 'own' || k === 'public-domain' || (k === 'licensed' ? !!r.license?.trim() : k === 'ai' ? !!r.aiTool?.trim() : true);
  const text = (key: 'title' | 'author' | 'source' | 'aiTool' | 'license', ph = '') => <input className="input" value={r[key] ?? ''} placeholder={ph} onChange={(e) => set({ [key]: e.target.value })} spellCheck={false} />;
  return (
    <form
      className="record"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) void save();
      }}
    >
      <div className="kinds" role="radiogroup" aria-label={L('Where does it come from?', '它从哪里来？')}>
        {KINDS.map((x) => (
          <button key={x} type="button" role="radio" aria-checked={k === x} className={k === x ? 'on' : ''} onClick={() => set({ kind: x })}>
            {tt(KIND_NAMES[x])}
          </button>
        ))}
      </div>
      {k === 'own' && <p className="muted">{L('Drawn, composed or modelled by you or somebody on your team, without AI and without somebody else’s material in it.', '由你或团队成员亲手绘制、作曲或建模，没有用 AI，也没有用别人的素材拼成。')}</p>}
      {k === 'ai' && <Field label={L('Tool and plan', '工具和套餐')} hint={L('The terms of the tool decide whether you may sell the result, often by the plan on the day it was made.', '能不能商用由工具的条款决定，往往要看生成当天的套餐。')}>{text('aiTool', L('e.g. Suno, Pro plan', '例如：Suno，Pro 套餐'))}</Field>}
      {k === 'licensed' && (
        <Field label={L('Licence', '许可')} hint={lic?.note ? tt(lic.note) : undefined}>
          <select className="select" value={other ? '?' : (lic?.id ?? '')} onChange={(e) => (e.target.value === '?' ? (setOther(true), set({ license: '' })) : (setOther(false), set({ license: e.target.value })))}>
            <option value="">{L('Choose', '请选择')}</option>
            {COMMON.map((id) => (
              <option key={id} value={id}>
                {licenses.find((l) => l.id === id)?.name}
              </option>
            ))}
            <option value="?">{L('Other terms…', '其他条款……')}</option>
            <optgroup label={L('More', '更多')}>
              {rest.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </optgroup>
          </select>
          {other && text('license', L('Name of the licence', '许可的名称'))}
        </Field>
      )}
      {k !== 'own' && k !== 'ai' && (
        <Field label={L('Author', '作者')}>{text('author')}</Field>
      )}
      {k !== 'own' && <Field label={k === 'purchased' ? L('Shop or page', '商店或页面') : L('Page it comes from', '来源页面')}>{text('source', 'https://')}</Field>}
      {(k === 'purchased' || k === 'commissioned' || k === 'ai') && (
        <Field label={k === 'commissioned' ? L('Contract', '合同') : k === 'ai' ? L('Proof, if there is any', '凭证（如果有）') : L('Receipt or licence', '收据或授权书')} hint={L('Path inside the game’s folder, one per line', '游戏文件夹里的路径，每行一个')}>
          <textarea className="input" rows={2} value={proof} placeholder={L('e.g. legal/receipt-2026-03.pdf', '例如：legal/收据-2026-03.pdf')} onChange={(e) => setProof(e.target.value)} spellCheck={false} />
        </Field>
      )}
      <details open={!!(start.title || start.attribution || start.note || start.modified)}>
        <summary>{L('Title, credit line, changes, note', '标题、署名原文、是否修改、备注')}</summary>
        <Field label={L('Title of the work', '作品标题')}>{text('title')}</Field>
        <Field label={L('Credit line, if its wording is prescribed', '署名原文（对方指定写法时）')}>
          <textarea className="input" rows={2} value={r.attribution ?? ''} onChange={(e) => set({ attribution: e.target.value })} />
        </Field>
        <label className="tick">
          <input type="checkbox" checked={!!r.modified} onChange={(e) => set({ modified: e.target.checked })} /> <span>{L('We changed it (cut, coloured, looped, reduced)', '我们改过它（裁剪、调色、循环、精简）')}</span>
        </label>
        <Field label={L('Note', '备注')}>
          <textarea className="input" rows={2} value={r.note ?? ''} onChange={(e) => set({ note: e.target.value })} />
        </Field>
      </details>
      {scope}
      <div className="row-end">
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            {L('Cancel', '取消')}
          </button>
        )}
        <button type="submit" className="btn primary" disabled={!ready || busy}>
          {L('This is true: save', '确认属实并保存')}
        </button>
      </div>
    </form>
  );
}
