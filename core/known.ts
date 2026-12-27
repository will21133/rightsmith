// Signs of where something comes from: websites, file names and makers of fonts.
import { T, type Text } from './model.ts';

export interface Site {
  name: string;
  /** In an address */
  host: RegExp;
  /** In a file name */
  file?: RegExp;
  /** Licence of everything on the site; left out where every item has its own */
  license?: string;
  /** A preview or watermarked file is likely unless it was bought */
  paid?: boolean;
}
/** AI services whose own terms (read in December 2026, see docs/SOURCES.md) limit the free plan to non-commercial use. */
export const FREE_PLAN = [
  { name: 'Suno', test: /\bsuno\b/i, url: 'https://suno.com/terms' },
  { name: 'ElevenLabs', test: /eleven\s?labs/i, url: 'https://elevenlabs.io/terms-of-use' },
];
export const paidPlan = (s: string) => /\b(paid|pro|premier|premium|starter|creator|scale|business|enterprise|subscri\w*)\b|付费|会员|订阅|专业版|企业版/i.test(s) && !freePlan(s);
export const freePlan = (s: string) => /\bfree\b|\bbasic\b|免费|未付费/i.test(s);

export const SITES: Site[] = [
  { name: 'Unsplash', host: /(^|\.)unsplash\.com/, file: /^[\w-]+-[\w-]{11}-unsplash\b/i, license: 'Unsplash' },
  { name: 'Pexels', host: /(^|\.)pexels\.com/, file: /^pexels-/i, license: 'Pexels' },
  { name: 'Pixabay', host: /(^|\.)pixabay\.com/, license: 'Pixabay' },
  { name: 'Kenney', host: /(^|\.)kenney\.nl/, file: /^kenney[_-]/i },
  { name: 'ambientCG', host: /(^|\.)ambientcg\.com/, license: 'CC0-1.0' },
  { name: 'Poly Haven', host: /(^|\.)polyhaven\.(com|org)/, license: 'CC0-1.0' },
  { name: 'Google Fonts', host: /fonts\.(google|googleapis|gstatic)\.com/ },
  { name: 'Freesound', host: /(^|\.)freesound\.org/, file: /^\d{3,7}__[\w-]+__/ },
  { name: 'OpenGameArt', host: /(^|\.)opengameart\.org/ },
  { name: 'itch.io', host: /(^|\.)itch\.(io|zone)/ },
  { name: 'Sketchfab', host: /(^|\.)sketchfab\.com/ },
  { name: 'Mixamo', host: /(^|\.)mixamo\.com/ },
  { name: 'Unity Asset Store', host: /assetstore\.unity(3d)?\.com/, license: 'Unity-Asset-Store' },
  { name: 'Fab / Unreal Marketplace', host: /(^|\.)fab\.com|unrealengine\.com\/marketplace/ },
  { name: 'Flaticon', host: /(^|\.)flaticon\.com/ },
  { name: 'Freepik', host: /(^|\.)freepik\.com/, file: /freepik/i },
  { name: 'Shutterstock', host: /(^|\.)shutterstock\.com/, file: /shutterstock_?\d*/i, paid: true },
  { name: 'Getty Images / iStock', host: /(^|\.)(gettyimages|istockphoto)\./, file: /^(gettyimages|istock(photo)?)-?\d+/i, paid: true },
  { name: 'Adobe Stock', host: /stock\.adobe\.com|(^|\.)ftcdn\.net/, file: /^AdobeStock_\d+/i, paid: true },
  { name: 'Depositphotos', host: /(^|\.)depositphotos\.com/, file: /^depositphotos_\d+/i, paid: true },
  { name: 'Dreamstime', host: /(^|\.)dreamstime\.com/, file: /^dreamstime/i, paid: true },
  { name: '123RF', host: /(^|\.)123rf\.com/, file: /^\d+_(s|m|l|xl|preview)?_?123rf|123rf/i, paid: true },
  { name: 'Alamy', host: /(^|\.)alamy\.com/, paid: true },
  { name: 'Pond5', host: /(^|\.)pond5\.com/, file: /^pond5/i, paid: true },
  { name: 'AudioJungle / Envato', host: /(^|\.)(audiojungle|graphicriver|envato)\./, file: /audiojungle|envato/i, paid: true },
  { name: 'Epidemic Sound', host: /(^|\.)epidemicsound\.com/, file: /epidemic ?sound/i, paid: true },
  { name: 'Artlist', host: /(^|\.)artlist\.io/, paid: true },
  { name: 'Pngtree', host: /(^|\.)pngtree\.com/, file: /pngtree/i, paid: true },
  { name: '站酷海洛', host: /(^|\.)hellorf\.com/, paid: true },
  { name: '视觉中国', host: /(^|\.)vcg\.com/, file: /^VCG\d+/, paid: true },
  { name: '千图网', host: /(^|\.)58pic\.com/, file: /千图网|58pic/i, paid: true },
  { name: '包图网', host: /(^|\.)ibaotu\.com/, file: /包图网|ibaotu/i, paid: true },
  { name: '摄图网', host: /(^|\.)699pic\.com/, file: /摄图网|699pic/i, paid: true },
  { name: '爱给网', host: /(^|\.)aigei\.com/, file: /爱给网|aigei/i },
  { name: '花瓣网', host: /(^|\.)huaban\.com/ },
  { name: 'Pinterest', host: /(^|\.)pin(terest|img)\./ },
  { name: 'YouTube', host: /(^|\.)(youtube\.com|youtu\.be|ytimg\.com)/, file: /\by2mate|yt1s|ssyoutube/i },
  { name: '哔哩哔哩', host: /(^|\.)(bilibili\.com|hdslb\.com)/ },
  { name: 'Suno', host: /(^|\.)suno\.(com|ai)/ },
  { name: 'Udio', host: /(^|\.)udio\.com/ },
  { name: 'Midjourney', host: /(^|\.)midjourney\.com/ },
  { name: 'ElevenLabs', host: /(^|\.)elevenlabs\.io/ },
];
const host = (u: string) => u.match(/^[a-z]+:\/\/([^/?#]+)/i)?.[1]?.toLowerCase() ?? '';
export const siteOf = (url: string): Site | undefined => {
  const h = host(url);
  return h ? SITES.find((s) => s.host.test(h) || s.host.test(`${h}${url.slice(url.indexOf(h) + h.length)}`)) : undefined;
};
export const siteByFile = (name: string): Site | undefined => SITES.find((s) => s.file?.test(name));

// ---------- Fonts ----------

export interface Maker {
  /** Family names or copyright lines */
  test: RegExp;
  maker: string;
  /** no: may not come with a game, says the maker; ask: only with a licence of the maker */
  use: 'no' | 'ask';
  why: Text;
}
const WINDOWS = T('It comes with Windows or Office. Microsoft’s font FAQ says that its fonts may not be passed on and answers “No” to embedding them in a game. A picture of a text set in the font is fine.', '这是 Windows 或 Office 自带字体。微软的字体说明写明不得再分发，对“能否嵌入游戏”的回答是“不能”。用它做成图片的文字可以用。');
const APPLE = T('It comes with macOS or iOS. For its San Francisco fonts Apple writes “You may not embed the Apple Font in any software programs or other products”; for the other system fonts no permission to pass them on is known.', '这是 macOS 或 iOS 自带字体。苹果对 San Francisco 系列写明不得嵌入任何软件或产品；其他系统字体也没有允许再分发的说明。');
const SHOP = T('This maker sells its fonts. A game needs a licence that names games or embedding; a licence for documents or for private use is not enough.', '这家厂商的字体需要购买授权。游戏要有写明“游戏”或“嵌入式”的授权，个人使用或办公授权不够。');
export const MAKERS: Maker[] = [
  { test: /^(Microsoft (YaHei|JhengHei|Sans Serif)|微软(雅黑|正黑)|Segoe|Calibri|Cambria|Candara|Consolas|Constantia|Corbel|DengXian|等线|SimSun|NSimSun|宋体|新宋体|SimHei|黑体|KaiTi|楷体|FangSong|仿宋|MingLiU|PMingLiU|Malgun|Meiryo|MS (Gothic|Mincho|PGothic|PMincho|UI Gothic)|Yu (Gothic|Mincho)|Arial|Times New Roman|Courier New|Verdana|Georgia|Tahoma|Trebuchet|Comic Sans|Impact|Webdings|Wingdings|Bahnschrift|STXihei|STKaiti|STSong|STZhongsong|STFangsong|STXingkai|STXinwei|STLiti|STHupo|STCaiyun|LiSu|YouYuan|隶书|幼圆|华文)/i, maker: 'Microsoft / Windows', use: 'no', why: WINDOWS },
  { test: /^(PingFang|苹方|\.?SF (Pro|Compact|Mono|UI|NS)|San Francisco|New York$|Hiragino|ヒラギノ|冬青黑|Heiti (SC|TC)|Songti|Helvetica Neue$|Menlo|Monaco|Apple (Color Emoji|SD Gothic|Chancery)|Geneva|Lucida Grande|Chalkboard|Marker Felt|Noteworthy)/i, maker: 'Apple', use: 'no', why: APPLE },
  { test: /方正|^FZ[A-Z]|Founder ?Type|Beijing Founder/i, maker: '方正字库 (FounderType)', use: 'ask', why: SHOP },
  { test: /汉仪|^HY[A-Z]|Hanyi/i, maker: '汉仪字库 (Hanyi)', use: 'ask', why: SHOP },
  { test: /华康|DynaComware|^DF(P|G)?[A-Z][a-z]+/i, maker: '华康 (DynaComware)', use: 'ask', why: SHOP },
  { test: /造字工房|MakeFont/i, maker: '造字工房', use: 'ask', why: SHOP },
  { test: /蒙纳|Monotype|Linotype|\bITC\b|Letraset/i, maker: 'Monotype', use: 'ask', why: SHOP },
  { test: /Morisawa|モリサワ|Fontworks|フォントワークス|^FOT-/i, maker: 'Morisawa / Fontworks', use: 'ask', why: SHOP },
  { test: /文鼎|Arphic/i, maker: '文鼎 (Arphic)', use: 'ask', why: SHOP },
  { test: /字魂|字语|锐字|庞门正道|字体管家|叶根友|站酷|优设|胡晓波|包图|演示|沐瑶|千图|也字工厂|字制区/i, maker: '国内字体作者', use: 'ask', why: T('Many fonts of Chinese designers are free only for some uses, and some have changed their terms. Save the page with the terms on the day you download it.', '国内很多字体只对部分用途免费，有的后来改过条款。请在下载当天保存授权页面。') },
];
export function fontMaker(family: string, ...lines: string[]): Maker | undefined {
  return MAKERS.find((m) => m.test.test(family)) ?? MAKERS.slice(2).find((m) => lines.some((l) => m.test.test(l)));
}
