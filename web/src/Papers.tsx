import { useEffect, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { api } from './api.ts';
import { errText, getLang, L, useLang } from './i18n.ts';
import { Segmented, toast } from './ui.tsx';
import { copy, savedToast } from './dialogs.tsx';
import type { Ctx } from './Workspace.tsx';

export function Papers({ ctx, kind }: { ctx: Ctx; kind: 'credits' | 'steam' }) {
  useLang();
  const { game } = ctx;
  const [lang, setLang] = useState(getLang());
  const [d, setD] = useState<Awaited<ReturnType<typeof api.credits>> | null>(null);
  useEffect(() => {
    let on = true;
    api.credits(game.root, lang).then((x) => on && setD(x), (e) => toast(errText(e), 'error'));
    return () => {
      on = false;
    };
  }, [game, lang]);
  const text = kind === 'credits' ? d?.text : d?.steam.text;
  const file = (k: 'credits' | 'steam' | 'report' | 'csv') => api.save(game.root, k, lang).then(savedToast, (e) => toast(errText(e), 'error'));
  return (
    <main className="page">
      <div className="head">
        <h2>{kind === 'credits' ? L('Credits', '致谢名单') : L('Statement on AI for Steam', 'Steam 的 AI 内容申报')}</h2>
        <Segmented value={lang} options={[{ value: 'en', label: 'English' }, { value: 'zh', label: '中文' }]} onChange={setLang} />
      </div>
      <p className="muted">
        {kind === 'credits'
          ? L('Names, licences and the licence texts that have to come along. Show it in the game or put the file beside the program.', '需要署名的作者、许可，以及必须附上的许可全文。请在游戏里显示，或把文件放在程序旁边。')
          : L('Draft for the question about generative AI in the content survey of Steamworks. Fill in the brackets: only you know the answers.', '用于 Steamworks 内容调查里关于生成式 AI 的问题。方括号里的内容只有你知道，请自己补上。')}
        {kind === 'credits' && !!d?.leftOut && ` ${L(`${d.leftOut} files are not listed yet, because their source is not confirmed or they must not be released.`, `还有 ${d.leftOut} 个文件没有列入：来源没确认，或不能发布。`)}`}
      </p>
      <div className="row-start">
        {kind === 'credits' ? (
          <button type="button" className="btn primary" disabled={!text} onClick={() => void api.writeCredits(game.root, lang).then((r) => (ctx.setGame(r.state), savedToast(r)), (e) => toast(errText(e), 'error'))}>
            {game.credits === 'current' ? L('Written into the game’s folder', '已写入游戏文件夹') : L('Write into the game’s folder', '写入游戏文件夹')}
          </button>
        ) : (
          <button type="button" className="btn primary" disabled={!text} onClick={() => void copy(text!)}>
            <Copy size={14} /> {L('Copy', '复制')}
          </button>
        )}
        <button type="button" className="btn" onClick={() => void file(kind)}>
          <Download size={14} /> {L('Save as a file', '另存为文件')}
        </button>
        {kind === 'credits' && (
          <>
            <button type="button" className="btn" onClick={() => void file('report')}>
              <Download size={14} /> {L('Report (HTML)', '检查报告（HTML）')}
            </button>
            <button type="button" className="btn" onClick={() => void file('csv')}>
              <Download size={14} /> {L('Table (CSV)', '表格（CSV）')}
            </button>
          </>
        )}
      </div>
      <pre className="paper">{text ?? '…'}</pre>
    </main>
  );
}
