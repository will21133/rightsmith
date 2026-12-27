import { useState } from 'react';
import { L, tt } from './i18n.ts';
import { Segmented, toast } from './ui.tsx';
import type { Ctx } from './Workspace.tsx';

export function Settings({ ctx }: { ctx: Ctx }) {
  const { game, change } = ctx;
  const g = game.ledger.game;
  const [name, setName] = useState(g.name);
  const [own, setOwn] = useState(g.own.join('\n'));
  const [ex, setEx] = useState(game.ledger.exclude.join('\n'));
  const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
  const say = (ok: boolean) => ok && toast(L('Saved.', '已保存。'));
  return (
    <main className="page settings">
      <h2>{L('Settings', '设置')}</h2>
      <label className="field">
        <span>{L('Name of the game', '游戏名称')}</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() !== g.name && void change({ op: 'game', game: { name } }).then(say)} />
      </label>
      <div className="field">
        <span>{L('Does the game earn money?', '游戏赚钱吗？')}</span>
        <Segmented value={g.commercial === null ? '' : String(g.commercial)} options={[{ value: 'true', label: L('Yes', '是') }, { value: 'false', label: L('No', '否') }]} onChange={(v) => void change({ op: 'game', game: { commercial: v === 'true' } }).then(say)} />
        <small>{L('Sales, items, advertising and donations all count.', '售卖、内购、广告和打赏都算。')}</small>
      </div>
      <div className="field">
        <span>{L('Is its source code published under a free licence?', '游戏的源代码开源吗？')}</span>
        <Segmented value={String(g.openSource)} options={[{ value: 'true', label: L('Yes', '是') }, { value: 'false', label: L('No', '否') }]} onChange={(v) => void change({ op: 'game', game: { openSource: v === 'true' } }).then(say)} />
        <small>{L('Libraries under the GPL are only allowed if it is.', 'GPL 许可的库只能用于开源游戏。')}</small>
      </div>
      <label className="field">
        <span>{L('Your own names', '自己的名称')}</span>
        <textarea className="input" rows={3} value={own} onChange={(e) => setOwn(e.target.value)} onBlur={() => lines(own).join('\n') !== g.own.join('\n') && void change({ op: 'game', game: { own: lines(own) } }).then(say)} />
        <small>{L('People and studios, one per line. Files that carry these names are not taken for somebody else’s.', '个人或工作室的名字，每行一个。文件里出现这些名字时，不会当成别人的。')}</small>
      </label>
      <label className="field">
        <span>{L('Not part of the game', '不进游戏的文件')}</span>
        <textarea className="input mono" rows={5} value={ex} placeholder={'docs\nreferences\n**/*.psd'} onChange={(e) => setEx(e.target.value)} onBlur={() => lines(ex).join('\n') !== game.ledger.exclude.join('\n') && void change({ op: 'exclude', exclude: lines(ex) }).then(say)} spellCheck={false} />
        <small>{L('Folders or patterns, one per line. What stands here is not checked at all.', '文件夹或通配符，每行一个。写在这里的完全不检查。')}</small>
      </label>
      <section>
        <h3>{L('What was read', '读取范围')}</h3>
        <p>
          {game.root} · {L(`${game.files} files`, `${game.files} 个文件`)}
        </p>
        <p className="muted">{tt(game.shipping)}</p>
        {!!game.skipped.length && (
          <ul className="skipped">
            {game.skipped.slice(0, 60).map((s) => (
              <li key={s.path}>
                <code>{s.path}</code> {tt(s.why)}
              </li>
            ))}
          </ul>
        )}
        <p className="muted">{L('The records are in rightsmith.json in the game’s folder. Keep it in version control together with the game.', '台账保存在游戏文件夹的 rightsmith.json 里，请和游戏一起纳入版本管理。')}</p>
      </section>
    </main>
  );
}
