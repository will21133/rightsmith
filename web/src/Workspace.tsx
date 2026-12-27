import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Box, Boxes, Check, FileMusic, Film, Globe, Image as ImageIcon, Languages, Package, RefreshCw, Search, Type, Plug } from 'lucide-react';
import type { AssetType } from '../../core/model.ts';
import type { State, Verdict } from '../../core/judge.ts';
import { RELEASE, STATES, TYPES } from '../../core/output.ts';
import { api, fileUrl, type Change, type GameState, type Info } from './api.ts';
import { errText, getLang, L, setLang, tt } from './i18n.ts';
import { toast, useCommand } from './ui.tsx';
import { AIDialog, Logo, savedToast } from './dialogs.tsx';
import { Detail } from './Detail.tsx';
import { Pending } from './Pending.tsx';
import { Papers } from './Papers.tsx';
import { Settings } from './Settings.tsx';

export type Tab = 'assets' | 'pending' | 'credits' | 'steam' | 'settings';
export interface Ctx {
  game: GameState;
  info: Info;
  /** Resolves to true when it was saved */
  change: (...ops: Change[]) => Promise<boolean>;
  setGame: (g: GameState) => void;
  go: (t: Tab) => void;
}
const ICON: Record<AssetType, typeof Box> = { font: Type, image: ImageIcon, audio: FileMusic, video: Film, model: Box, container: Package, library: Boxes, remote: Globe };
const PAGE = 250;

export function Thumb({ root, v, size = 34 }: { root: string; v: Verdict; size?: number }) {
  const I = ICON[v.asset.type];
  const pic = v.asset.type === 'image' && /\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i.test(v.asset.path) && !v.asset.broken && v.asset.bytes < 15_000_000;
  return <span className="thumb" style={{ width: size, height: size }}>{pic ? <img src={fileUrl(root, v.asset.path)} alt="" loading="lazy" decoding="async" /> : <I size={Math.round(size * 0.5)} strokeWidth={1.6} aria-hidden />}</span>;
}

export function Workspace({ game, setGame, info, onClose }: { game: GameState; setGame: (g: GameState) => void; info: Info; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('assets');
  const [ai, setAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const change = useCallback(
    async (...ops: Change[]) => {
      try {
        setGame(await api.change(game.root, ops));
        return true;
      } catch (e) {
        toast(errText(e), 'error');
        return false;
      }
    },
    [game.root, setGame],
  );
  const rescan = async () => {
    setBusy(true);
    try {
      setGame(await api.state(game.root, true));
      toast(L('Read again.', '已重新读取。'));
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  useCommand((c) => {
    if (c === 'connectAI') setAi(true);
    if (c === 'rescan' && !busy) void rescan();
    if (c === 'report') api.save(game.root, 'report', getLang()).then(savedToast, (e) => toast(errText(e), 'error'));
  });
  // An assistant may work on the same records: take over what it writes
  useEffect(() => {
    const t = setInterval(() => {
      if (document.hidden) return;
      void api.stamp(game.root).then(async (r) => {
        if (r.stamp === game.stamp) return;
        const g = await api.state(game.root);
        const more = g.ledger.records.filter((x) => !x.confirmed).length - game.ledger.records.filter((x) => !x.confirmed).length;
        setGame(g);
        if (more > 0) toast(L(`${more} new suggestions to confirm`, `有 ${more} 条新建议待确认`), 'info', { label: L('Look', '查看'), run: () => setTab('pending') });
      }, () => {});
    }, 2500);
    return () => clearInterval(t);
  }, [game, setGame]);

  const ctx: Ctx = { game, info, change, setGame, go: setTab };
  const pending = game.ledger.records.filter((r) => !r.confirmed).length + (Object.keys(game.ledger.proposed).length ? 1 : 0);
  const tabs: [Tab, string, number?][] = [['assets', L('Assets', '素材')], ['pending', L('To confirm', '待确认'), pending], ['credits', L('Credits', '致谢名单')], ['steam', L('AI statement', 'AI 申报')], ['settings', L('Settings', '设置')]];
  return (
    <div className="ws">
      <header className="top">
        <button type="button" className="icon-btn" onClick={onClose} title={L('All games', '所有游戏')} aria-label={L('All games', '所有游戏')}>
          <ArrowLeft size={16} />
        </button>
        <Logo small />
        <b className="game-name" title={game.root}>{game.ledger.game.name || game.root.split(/[\\/]/).pop()}</b>
        <nav role="tablist">
          {tabs.map(([k, n, c]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {n}
              {!!c && <span className="count">{c}</span>}
            </button>
          ))}
        </nav>
        <span className="spacer" />
        <button type="button" className="btn ghost" onClick={() => void rescan()} disabled={busy} title={L('After files were added or changed', '增改文件后点这里')}>
          <RefreshCw size={15} className={busy ? 'spin' : ''} /> <span className="wide">{L('Read again', '重新读取')}</span>
        </button>
        <button type="button" className="btn ghost" onClick={() => setAi(true)}>
          <Plug size={15} /> <span className="wide">{L('Connect AI', '连接 AI')}</span>
        </button>
        <button type="button" className="icon-btn" title="English / 中文" aria-label={L('Language', '语言')} onClick={() => setLang(getLang() === 'zh' ? 'en' : 'zh')}>
          <Languages size={16} />
        </button>
      </header>
      {tab === 'assets' && <Assets ctx={ctx} />}
      {tab === 'pending' && <Pending ctx={ctx} />}
      {(tab === 'credits' || tab === 'steam') && <Papers ctx={ctx} kind={tab} />}
      {tab === 'settings' && <Settings key={JSON.stringify([game.ledger.game.name, game.ledger.game.own, game.ledger.exclude])} ctx={ctx} />}
      {ai && <AIDialog info={info} onClose={() => setAi(false)} />}
    </div>
  );
}

function Assets({ ctx }: { ctx: Ctx }) {
  const { game } = ctx;
  const { counts, release, notes } = game.overview;
  const [state, setState] = useState<State | 'all'>(counts.block ? 'block' : counts.unknown ? 'unknown' : counts.check ? 'check' : 'all');
  const [type, setType] = useState<AssetType | 'all'>('all');
  const [find, setFind] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [at, setAt] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [state, type, find]);

  const list = useMemo(() => {
    const q = find.trim().toLowerCase();
    return game.verdicts.filter((v) => (state === 'all' ? v.state !== 'out' : v.state === state) && (type === 'all' || v.asset.type === type) && (!q || v.asset.path.toLowerCase().includes(q) || v.author.toLowerCase().includes(q) || v.licenseName.toLowerCase().includes(q) || (v.asset.family ?? '').toLowerCase().includes(q)));
  }, [game.verdicts, state, type, find]);
  const groups = useMemo(() => {
    const m = new Map<string, Verdict[]>();
    for (const v of list.slice(0, limit)) {
      const d = v.asset.type === 'remote' ? L('Loaded from the internet', '联网加载') : v.asset.type === 'library' ? L('Software libraries', '代码库') : v.asset.path.includes('/') ? v.asset.path.slice(0, v.asset.path.lastIndexOf('/')) : L('(top folder)', '（根目录）');
      m.set(d, [...(m.get(d) ?? []), v]);
    }
    return [...m];
  }, [list, limit]);
  const by = useMemo(() => new Map(game.verdicts.map((v) => [v.asset.path, v])), [game.verdicts]);
  const chosen = picked.length ? picked.map((p) => by.get(p)).filter((v): v is Verdict => !!v) : at && by.get(at) ? [by.get(at)!] : [];
  const types = [...new Set(game.verdicts.filter((v) => v.state !== 'out').map((v) => v.asset.type))];
  const toggle = (paths: string[], on: boolean) => setPicked((p) => (on ? [...new Set([...p, ...paths])] : p.filter((x) => !paths.includes(x))));
  const states: (State | 'all')[] = ['block', 'unknown', 'check', 'ok', 'all', 'out'];
  const total = game.verdicts.length - counts.out;
  return (
    <div className="assets">
      <aside className="side">
        <p className={`result ${release}`}>{tt(RELEASE[release])}</p>
        <ul className="states">
          {states.map((s) => (s === 'out' && !counts.out ? null : (
            <li key={s}>
              <button type="button" className={`${state === s ? 'on' : ''}`} aria-pressed={state === s} onClick={() => (setState(s), setAt(null))}>
                <i className={`dot ${s}`} />
                <span>{s === 'all' ? L('All of them', '全部素材') : tt(STATES[s])}</span>
                <b>{s === 'all' ? total : counts[s]}</b>
              </button>
            </li>
          )))}
        </ul>
        {notes.map((n) => (
          <p className="note" key={n.rule}>
            {tt(n.what)}{' '}
            <button type="button" className="text-btn" onClick={() => ctx.go(n.rule === 'commercial' || n.rule === 'project-license' ? 'settings' : n.rule === 'assistant' ? 'pending' : 'credits')}>
              {n.rule === 'commercial' || n.rule === 'project-license' ? L('Go to the settings', '去设置') : n.rule === 'assistant' ? L('Look at it', '去核对') : L('Go to the credits', '去生成')}
            </button>
          </p>
        ))}
      </aside>
      <section className="list-col">
        <div className="bar">
          <label className="search">
            <Search size={14} aria-hidden />
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={L('Find a file, author or licence', '查找文件、作者或许可')} aria-label={L('Find', '查找')} />
          </label>
          <select className="select" value={type} onChange={(e) => (setType(e.target.value as AssetType | 'all'), setAt(null))} aria-label={L('Kind of asset', '素材类型')}>
            <option value="all">{L('All kinds', '全部类型')}</option>
            {types.map((k) => (
              <option key={k} value={k}>
                {tt(TYPES[k])}
              </option>
            ))}
          </select>
        </div>
        <div className="list" role="list">
          {!list.length && (
            <div className="empty">
              {state !== 'all' && state !== 'out' && !find && type === 'all' ? <p><Check size={16} /> {L('Nothing here.', '这里没有东西。')}</p> : <p>{L('No asset matches.', '没有符合条件的素材。')}</p>}
              {!game.verdicts.length && <p className="muted">{L('No pictures, sounds, fonts, models or libraries were found in this folder.', '这个文件夹里没有找到图片、声音、字体、模型或代码库。')}</p>}
            </div>
          )}
          {groups.map(([dir, l]) => {
            const paths = l.map((v) => v.asset.path);
            const all = paths.every((p) => picked.includes(p));
            return (
              <div key={dir} className="group">
                <label className="dir">
                  <input type="checkbox" checked={all} onChange={(e) => toggle(paths, e.target.checked)} aria-label={L(`Select all in ${dir}`, `选中 ${dir} 里的全部`)} />
                  <span>{dir}</span>
                  <em>{l.length}</em>
                </label>
                {l.map((v) => {
                  const p = v.asset.path;
                  const name = v.asset.type === 'remote' ? p.replace(/^https?:\/\//, '') : v.asset.library ? `${v.asset.library.name} ${v.asset.library.version}` : p.slice(p.lastIndexOf('/') + 1);
                  const clues = [v.ai, v.author, v.licenseName, v.author || v.licenseName ? '' : v.source].filter(Boolean).join(' · ');
                  const say = v.findings.find((f) => f.level === v.state && f.rule !== 'unconfirmed' && f.rule !== 'unrecorded') ?? v.findings.find((f) => f.level === v.state) ?? v.findings.find((f) => f.level === 'block' || f.level === 'check');
                  return (
                    <div key={p} role="listitem" className={`item${at === p && !picked.length ? ' at' : ''}${picked.includes(p) ? ' picked' : ''}`}>
                      <input type="checkbox" checked={picked.includes(p)} onChange={(e) => toggle([p], e.target.checked)} aria-label={L(`Select ${name}`, `选中 ${name}`)} />
                      <button type="button" onClick={() => (setAt(p), setPicked([]))} title={p}>
                        <Thumb root={game.root} v={v} />
                        <span className="txt">
                          <b>{name}</b>
                          <span>{v.state === 'ok' || v.state === 'out' ? [v.author, v.licenseName || (v.record ? L('own work', '自己制作') : '')].filter(Boolean).join(' · ') : say?.rule === 'unrecorded' && clues ? L(`To confirm: ${clues}`, `待确认：${clues}`) : say ? tt(say.what) : ''}</span>
                        </span>
                        <i className={`dot ${v.state}`} title={tt(STATES[v.state])} />
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
          {list.length > limit && (
            <button type="button" className="btn more" onClick={() => setLimit(limit + PAGE * 2)}>
              {L(`Show more (${list.length - limit} left)`, `显示更多（还有 ${list.length - limit} 个）`)}
            </button>
          )}
        </div>
      </section>
      <section className="detail">
        {chosen.length ? (
          <Detail key={chosen.map((v) => v.asset.path).join('|')} ctx={ctx} items={chosen} onDone={() => setPicked([])} onClose={() => (setPicked([]), setAt(null))} />
        ) : (
          <div className="empty">
            <p>{L('Choose a file to see what is known about it. Tick several to record them together.', '点一个文件，看看已知的信息。勾选多个可以一起登记。')}</p>
          </div>
        )}
      </section>
    </div>
  );
}
