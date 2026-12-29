import { UpdateNote } from './UpdateNote.tsx';
import { useState } from 'react';
import { FolderOpen, Languages, X, Plug } from 'lucide-react';
import { api, type Info } from './api.ts';
import { errText, getLang, L, setLang } from './i18n.ts';
import { toast, useCommand } from './ui.tsx';
import { AIDialog, Logo } from './dialogs.tsx';
import exampleEn from './images/example-en.png';
import exampleZh from './images/example-zh.png';

export function Home({ info, busy, progress, onOpen, onForget }: { info: Info | null; busy: string | null; progress: { done?: number; of?: number }; onOpen: (f: string) => void; onForget: (f: string) => void }) {
  const [path, setPath] = useState('');
  const [ai, setAi] = useState(false);
  const [asking, setAsking] = useState(false);
  useCommand((c) => c === 'connectAI' && setAi(true));
  const pick = async () => {
    setAsking(true);
    try {
      const { folder } = await api.choose();
      if (folder) onOpen(folder);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setAsking(false);
    }
  };
  return (
    <div className="home">
      <header className="top">
        <Logo />
        <span className="spacer" />
        <button type="button" className="btn ghost" onClick={() => setAi(true)}>
          <Plug size={15} /> {L('Connect AI', '连接 AI')}
        </button>
        <button type="button" className="icon-btn" title="English / 中文" aria-label={L('Language', '语言')} onClick={() => setLang(getLang() === 'zh' ? 'en' : 'zh')}>
          <Languages size={16} />
        </button>
      </header>
      <main>
        <h1>{L('Check where a game’s assets come from', '检查游戏素材的来源和许可')}</h1>
        <p className="lead">{L('Choose the folder of a game. Rightsmith lists its pictures, sounds, fonts, models and libraries, and says which must not be released and which have no known source.', '选择一个游戏的文件夹，Rightsmith 会列出里面的图片、声音、字体、模型和代码库，指出哪些不能发布、哪些来源不明。')}</p>
        {busy ? (
          <p className="working" role="status">
            {L('Reading', '正在读取')} {busy.split(/[\\/]/).pop()} {progress.of ? `${progress.done} / ${progress.of}` : '…'}
          </p>
        ) : (
          <>
            <form
              className="open-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (path.trim()) onOpen(path.trim());
              }}
            >
              <button type="button" className="btn primary big" onClick={() => void pick()} disabled={asking}>
                <FolderOpen size={16} /> {L('Choose the game’s folder', '选择游戏文件夹')}
              </button>
              <input className="input" value={path} onChange={(e) => setPath(e.target.value)} placeholder={L('or paste its path', '或粘贴它的路径')} aria-label={L('Path of the folder', '文件夹路径')} spellCheck={false} />
              {path.trim() && (
                <button type="submit" className="btn">
                  {L('Check', '检查')}
                </button>
              )}
            </form>
            <p className="muted">
              {L('Your files stay on this computer; nothing is sent anywhere.', '文件只在这台电脑上读取，不会上传。')}{' '}
              <button type="button" className="text-btn" onClick={() => void api.example(getLang()).then((r) => onOpen(r.folder), (e) => toast(errText(e), 'error'))}>
                {L('Try an invented game', '先用示例游戏试试')}
              </button>
            </p>
          </>
        )}
        {info && !info.recent.length && !busy && (
          <figure className="home-example">
            <button type="button" onClick={() => void api.example(getLang()).then((r) => onOpen(r.folder), (e) => toast(errText(e), 'error'))}>
              <img src={getLang() === 'zh' ? exampleZh : exampleEn} width={1140} height={696} alt="" />
              <span>{L('Example: an invented game with a system font, music that must not be sold and a picture of unknown source. Click to open it.', '示例：一个虚构的游戏，里面有系统自带字体、不能商用的音乐和来源不明的图片。点图片打开。')}</span>
            </button>
          </figure>
        )}
        {!!info?.recent.length && !busy && (
          <section>
            <h2>{L('Opened before', '最近打开')}</h2>
            <ul className="recent">
              {info.recent.map((r) => (
                <li key={r.folder}>
                  <button type="button" onClick={() => onOpen(r.folder)}>
                    <b>{r.folder.split(/[\\/]/).pop()}</b>
                    <span>{r.folder}</span>
                  </button>
                  <button type="button" className="icon-btn" aria-label={L('Remove from this list', '从列表移除')} title={L('Remove from this list', '从列表移除')} onClick={() => onForget(r.folder)}>
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
      <footer className="update-foot">
        <UpdateNote app="Rightsmith" />
      </footer>
      {ai && info && <AIDialog info={info} onClose={() => setAi(false)} />}
    </div>
  );
}
