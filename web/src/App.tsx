import { useCallback, useEffect, useState } from 'react';
import { api, type GameState, type Info } from './api.ts';
import { errText, getLang, useLang } from './i18n.ts';
import { toast, Toasts } from './ui.tsx';
import { Home } from './Home.tsx';
import { Workspace } from './Workspace.tsx';

/** The open folder stands in the address, so that a reload keeps it. */
const fromHash = () => { const m = location.hash.match(/^#\/game\?(.+)$/); return m ? decodeURIComponent(m[1]) : null; };

export function App() {
  useLang();
  const [info, setInfo] = useState<Info | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done?: number; of?: number }>({});
  const load = useCallback(() => api.info().then(setInfo, (e) => toast(errText(e), 'error')), []);
  const open = useCallback(async (folder: string) => {
    setBusy(folder);
    setProgress({});
    const t = setInterval(() => void api.progress(folder).then(setProgress, () => {}), 400);
    try {
      const g = await api.open(folder);
      location.hash = `#/game?${encodeURIComponent(g.root)}`;
      setGame(g);
    } catch (e) {
      toast(errText(e), 'error');
      location.hash = '';
      setGame(null);
    } finally {
      clearInterval(t);
      setBusy(null);
    }
  }, []);
  useEffect(() => {
    void load();
    const f = fromHash();
    if (f) void open(f);
    if (new URLSearchParams(location.search).get('selftest') === '1') void selftest();
  }, [load, open]);
  const close = () => {
    location.hash = '';
    setGame(null);
    void load();
  };
  // Commands from the menu of the desktop app
  useEffect(() => {
    (window as any).__rightsmith = { command: (c: string) => (c === 'home' ? close() : window.dispatchEvent(new CustomEvent('command', { detail: c }))) };
  });
  useEffect(() => {
    if (!info?.desktop) return;
    const f = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.('a[target=_blank]') as HTMLAnchorElement | null;
      if (a) e.preventDefault(), void api.browse(a.href).catch((x) => toast(errText(x), 'error'));
    };
    document.addEventListener('click', f);
    return () => document.removeEventListener('click', f);
  }, [info?.desktop]);
  return (
    <>
      {game && info ? <Workspace key={game.root} game={game} setGame={setGame} info={info} onClose={close} /> : <Home info={info} busy={busy} progress={progress} onOpen={open} onForget={(f) => void api.forget(f).then((r) => info && setInfo({ ...info, recent: r.recent }))} />}
      <Toasts />
    </>
  );
}

/** Check of an installed app: the example, a judgement, a record, the credits. */
async function selftest() {
  const out: Record<string, unknown> = {};
  try {
    const { folder } = await api.example(getLang());
    let g = await api.open(folder);
    out.before = g.overview.counts;
    const v = g.verdicts.find((x) => x.asset.path === 'assets/models/stool.glb')!;
    g = await api.change(folder, [{ op: 'add', records: [v.proposal!] }]);
    out.after = g.overview.counts;
    out.credits = (await api.credits(folder, 'en')).text.includes('Wooden Stool');
    out.report = (await api.save(folder, 'report', 'en')).name;
    out.ok = g.overview.release === 'no' && g.overview.counts.ok === (out.before as { ok: number }).ok + 1 && out.credits === true;
    out.step = 'done';
  } catch (e) {
    out.ok = false;
    out.step = 'error';
    out.error = String((e as Error)?.message ?? e);
  }
  await api.selftest(out).catch(() => {});
}
