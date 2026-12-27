import { Copy } from 'lucide-react';
import { api, type Info, type Saved } from './api.ts';
import { L } from './i18n.ts';
import { Modal, toast } from './ui.tsx';

export function Logo({ small }: { small?: boolean }) {
  const n = small ? 20 : 26;
  return (
    <span className="logo">
      <img src="/favicon.svg" width={n} height={n} alt="" />
      {!small && <span>Rightsmith</span>}
    </span>
  );
}
export const savedToast = (r: Saved) => toast(L(`Saved: ${r.name}`, `已保存：${r.name}`), 'info', { label: L('Show', '显示'), run: () => void api.reveal({ path: r.path }) });

export function CopyBlock({ text }: { text: string }) {
  return (
    <div className="code">
      <pre>{text}</pre>
      <button type="button" className="icon-btn" title={L('Copy', '复制')} aria-label={L('Copy', '复制')} onClick={() => void copy(text)}>
        <Copy size={14} />
      </button>
    </div>
  );
}
export const copy = (s: string) => (navigator.clipboard?.writeText(s) ?? Promise.reject()).then(() => toast(L('Copied', '已复制')), () => toast(L('Could not copy. Select the text instead.', '复制失败，请手动选中文字。'), 'error'));

export function AIDialog({ info, onClose }: { info: Info; onClose: () => void }) {
  const q = (s: string) => (/[\s"'\\]/.test(s) ? `"${s.replace(/(["\\])/g, '\\$1')}"` : s);
  return (
    <Modal title={L('Let an AI assistant do the work', '让 AI 助手来做')} onClose={onClose} width={640}>
      <p>{L('Rightsmith has an MCP server. An assistant such as Claude can scan the game, look up source pages, fill in the records and write the credits. It cannot confirm anything: that a source is true stays for you to say, under “To confirm”.', 'Rightsmith 自带 MCP 服务器。Claude 等助手可以扫描游戏、查来源页面、填写记录、生成致谢。但它不能确认：来源是否属实，要由你在“待确认”里点头。')}</p>
      <h3>Claude Code</h3>
      <CopyBlock text={`claude mcp add --scope user rightsmith -- ${[info.mcp.command, ...info.mcp.args].map(q).join(' ')}`} />
      <h3>Claude Desktop, Cursor</h3>
      <CopyBlock text={JSON.stringify({ mcpServers: { rightsmith: { command: info.mcp.command, args: info.mcp.args } } }, null, 2)} />
      <h3>{L('Then say', '然后对它说')}</h3>
      <p className="quote">{L('“Check the assets of the game in ~/Projects/my-game with Rightsmith. Ask me what you cannot find out, and suggest the records.”', '“用 Rightsmith 检查 ~/Projects/my-game 这个游戏的素材。查不到的问我，然后把记录填好。”')}</p>
      <p className="muted">{L('The assistant sends what it reads to its AI service: file names, descriptions in files, and pictures it looks at.', '助手会把读到的内容发给它的 AI 服务，包括文件名、文件里的说明，以及它查看的图片。')}</p>
    </Modal>
  );
}
