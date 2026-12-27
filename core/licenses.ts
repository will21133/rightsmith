// What licences allow, as far as it matters for a game. Facts were read on the official pages in December 2026 (see docs/SOURCES.md).
import { T, type Text } from './model.ts';

export interface License {
  id: string;
  name: string;
  url?: string;
  /** null: not said in general, read the terms */
  commercial: boolean | null;
  /** May it be changed? */
  changes: boolean | null;
  /** Must the author be named? */
  credit: boolean;
  /** Must the text of the licence come with the game? */
  text?: boolean;
  /** Changed versions must keep the same licence */
  shareAlike?: boolean;
  /** For code: the whole program (strong), or the library itself (weak) must stay free */
  copyleft?: 'strong' | 'weak';
  /** Terms differ from item to item: a proof is needed */
  own?: boolean;
  note?: Text;
}

const cc = (id: string, v: string, o: Partial<License>): License => ({ id: `CC-${id}-${v}`, name: `Creative Commons ${id} ${v}`, url: `https://creativecommons.org/licenses/${id.toLowerCase()}/${v}/`, commercial: !id.includes('NC'), changes: !id.includes('ND'), credit: true, shareAlike: id.includes('SA'), ...o });
const code = (id: string, name: string, o: Partial<License> = {}): License => ({ id, name, url: `https://spdx.org/licenses/${id}.html`, commercial: true, changes: true, credit: true, text: true, ...o });

const NO_STANDALONE = T('Fine inside a game. Selling or passing on the bare file is not allowed.', '放进游戏可以，但不能单独出售或转发这个文件。');

export const LICENSES: License[] = [
  { id: 'CC0-1.0', name: 'CC0 (public domain)', url: 'https://creativecommons.org/publicdomain/zero/1.0/', commercial: true, changes: true, credit: false },
  { id: 'PDM-1.0', name: 'Public Domain Mark', url: 'https://creativecommons.org/publicdomain/mark/1.0/', commercial: true, changes: true, credit: false, note: T('The mark only says that somebody believes the work is free of copyright. Keep the page that says why.', '这个标记只表示有人认为它没有版权。请保存说明理由的页面。') },
  ...['4.0', '3.0', '2.5', '2.0', '1.0'].flatMap((v) => ['BY', 'BY-SA', 'BY-NC', 'BY-NC-SA', 'BY-ND', 'BY-NC-ND'].map((k) => cc(k, v, {}))),
  { id: 'CC-Sampling-Plus-1.0', name: 'Creative Commons Sampling Plus 1.0', url: 'https://creativecommons.org/licenses/sampling+/1.0/', commercial: null, changes: true, credit: true, note: T('Parts may be used in a new work, but not for advertising.', '可以把片段用进新作品，但不能用于广告。') },
  { id: 'OFL-1.1', name: 'SIL Open Font License 1.1', url: 'https://openfontlicense.org', commercial: true, changes: true, credit: true, text: true, note: T('A font under this licence may come with a game that is sold. Its copyright line and the licence text must come along. A changed font must not carry a reserved name.', '可以随收费游戏分发。必须附上版权声明和许可全文；改过的字体不能继续使用保留名称。') },
  code('MIT', 'MIT License'),
  code('MIT-0', 'MIT No Attribution', { credit: false, text: false }),
  code('ISC', 'ISC License'),
  code('0BSD', 'BSD Zero Clause License', { credit: false, text: false }),
  code('BSD-2-Clause', 'BSD 2-Clause License'),
  code('BSD-3-Clause', 'BSD 3-Clause License'),
  code('Apache-2.0', 'Apache License 2.0'),
  code('Zlib', 'zlib License', { text: false, credit: false }),
  code('BSL-1.0', 'Boost Software License 1.0', { text: false, credit: false }),
  code('Unlicense', 'The Unlicense', { credit: false, text: false }),
  code('WTFPL', 'WTFPL', { credit: false, text: false }),
  code('BlueOak-1.0.0', 'Blue Oak Model License 1.0.0'),
  code('Python-2.0', 'Python License 2.0'),
  code('Artistic-2.0', 'Artistic License 2.0'),
  code('MPL-2.0', 'Mozilla Public License 2.0', { copyleft: 'weak' }),
  code('EPL-2.0', 'Eclipse Public License 2.0', { copyleft: 'weak' }),
  ...['2.0', '2.1', '3.0'].map((v) => code(`LGPL-${v}`, `GNU LGPL ${v}`, { copyleft: 'weak' as const })),
  ...['2.0', '3.0'].map((v) => code(`GPL-${v}`, `GNU GPL ${v}`, { copyleft: 'strong' as const })),
  code('AGPL-3.0', 'GNU AGPL 3.0', { copyleft: 'strong' }),
  { id: 'Unsplash', name: 'Unsplash License', url: 'https://unsplash.com/license', commercial: true, changes: true, credit: false, note: NO_STANDALONE },
  { id: 'Pexels', name: 'Pexels License', url: 'https://www.pexels.com/license/', commercial: true, changes: true, credit: false, note: T('Fine inside a game. Not as the bare file, not in a logo or brand name, and people who can be recognised must not appear in a bad light.', '放进游戏可以。不能单独出售，不能用作商标，能认出的人不能以负面形象出现。') },
  { id: 'Pixabay', name: 'Pixabay Content License', url: 'https://pixabay.com/service/license-summary/', commercial: true, changes: true, credit: false, note: T('Fine inside a game. Not as the bare file; brands and people in the picture have rights of their own.', '放进游戏可以，不能单独分发；画面里的商标和人物另有权利。') },
  { id: 'Unity-Asset-Store', name: 'Unity Asset Store EULA', url: 'https://unity.com/legal/as-terms', commercial: true, changes: true, credit: false, own: true, note: T('Fine as a built-in part of a game with substantial content of its own. The files must not be passed on by themselves, nor used to train AI. Items marked as restricted have their own terms.', '可以作为组成部分放进有自己实质内容的游戏；不能单独转发，也不能用来训练 AI。标为受限的素材另有条款。') },
  { id: 'Commissioned', name: 'Made for this game under a contract', commercial: null, changes: null, credit: false, own: true, note: T('What you may do is what the contract says. Without a written transfer or licence the author keeps the rights.', '能做什么取决于合同。没有书面转让或许可，权利仍归作者。') },
  { id: 'Purchased', name: 'Bought licence', commercial: null, changes: null, credit: false, own: true, note: T('Keep the receipt and the terms. Check that they cover games, the number of copies, and embedding the file.', '请保存收据和条款，确认包含游戏用途、发行数量和内嵌文件。') },
  { id: 'AI-terms', name: 'Terms of the AI service', commercial: null, changes: true, credit: false, own: true, note: T('Whether you may sell the result depends on the service and often on your plan on the day it was made.', '能不能商用取决于服务条款，往往还取决于生成当天的套餐。') },
];
const BY_ID = new Map(LICENSES.map((l) => [l.id.toLowerCase(), l]));

/** The known licence behind an id, a name, an address or a sentence; null when it is not one of them. */
export function findLicense(s: string | undefined): License | null {
  if (!s) return null;
  const x = s.trim();
  const hit = BY_ID.get(x.toLowerCase()) ?? BY_ID.get(x.toLowerCase().replace(/-(only|or-later)$|\+$/, ''));
  if (hit) return hit;
  // Creative Commons in all its spellings
  const u = x.match(/creativecommons\.org\/(licenses\/([a-z-]+|sampling\+)|publicdomain\/(zero|mark))\/?(\d\.\d)?/i);
  if (u) {
    if (u[3]) return BY_ID.get(u[3].toLowerCase() === 'zero' ? 'cc0-1.0' : 'pdm-1.0')!;
    if (/sampling/i.test(u[2])) return BY_ID.get('cc-sampling-plus-1.0')!;
    return ccOf(u[2], u[4]);
  }
  if (/\bCC[\s-]?0\b|creative commons zero/i.test(x)) return BY_ID.get('cc0-1.0')!;
  if (/^(public domain|公有领域|公共领域)\.?$/i.test(x)) return BY_ID.get('pdm-1.0')!;
  const c = x.match(/\bCC[\s-]?(BY(?:[\s-]?(?:NC|ND|SA)){0,2})[\s-]*(?:v?(\d\.\d))?/i);
  if (c) return ccOf(c[1], c[2]);
  if (/creative commons|知识共享/i.test(x) && /attribution|署名/i.test(x)) {
    const k = ['BY', /non-?\s?commercial|非商业/i.test(x) && 'NC', /no-?\s?deriv|禁止演绎/i.test(x) && 'ND', /share-?\s?alike|相同方式/i.test(x) && 'SA'].filter(Boolean).join('-');
    return ccOf(k, x.match(/\b([1-4]\.\d)\b/)?.[1]);
  }
  if (/SIL Open Font|\bOFL\b|scripts\.sil\.org\/OFL|openfontlicense/i.test(x)) return BY_ID.get('ofl-1.1')!;
  if (/^(the )?(MIT|expat)( licen[sc]e)?$/i.test(x) || /opensource\.org\/licen[sc]es?\/mit/i.test(x)) return BY_ID.get('mit')!;
  if (/apache/i.test(x) && /2(\.0)?\b/.test(x)) return BY_ID.get('apache-2.0')!;
  if (/^(new|modified|3-clause) bsd|bsd[\s-]3/i.test(x)) return BY_ID.get('bsd-3-clause')!;
  if (/^(simplified|2-clause) bsd|bsd[\s-]2/i.test(x)) return BY_ID.get('bsd-2-clause')!;
  const g = x.match(/\b(A|L)?GPL(?:[\s-]?v?|.*?version )(\d)(?:\.(\d))?/i) ?? x.match(/GNU (Affero|Lesser|Library)? ?General Public Licen[sc]e.*?(\d)(?:\.(\d))?/i);
  if (g) {
    const k = /^a/i.test(g[1] ?? '') ? 'agpl' : /^l/i.test(g[1] ?? '') ? 'lgpl' : 'gpl';
    return BY_ID.get(`${k}-${g[2]}.${g[3] ?? 0}`) ?? null;
  }
  if (/unsplash\.com\/licen|unsplash licen/i.test(x)) return BY_ID.get('unsplash')!;
  if (/pexels\.com\/licen|pexels licen/i.test(x)) return BY_ID.get('pexels')!;
  if (/pixabay.*licen/i.test(x)) return BY_ID.get('pixabay')!;
  if (/asset store/i.test(x) && /unity|eula/i.test(x)) return BY_ID.get('unity-asset-store')!;
  return null;
}
function ccOf(kind: string, version?: string): License {
  const parts = kind.toUpperCase().split(/[\s-]+/);
  const k = ['BY', parts.includes('NC') && 'NC', parts.includes('ND') ? 'ND' : parts.includes('SA') && 'SA'].filter(Boolean).join('-');
  return BY_ID.get(`cc-${k}-${version ?? '4.0'}`.toLowerCase()) ?? BY_ID.get(`cc-${k}-4.0`.toLowerCase())!;
}

/** Which licence is this text? Only when its characteristic sentences are there. */
export function recognise(t: string): License | null {
  const s = t.replace(/\s+/g, ' ').slice(0, 60_000);
  const g = (id: string) => BY_ID.get(id.toLowerCase())!;
  if (/SIL OPEN FONT LICENSE Version 1\.1/i.test(s)) return g('OFL-1.1');
  if (/GNU AFFERO GENERAL PUBLIC LICENSE Version 3/i.test(s)) return g('AGPL-3.0');
  if (/GNU LESSER GENERAL PUBLIC LICENSE Version (2\.1|3)/i.test(s)) return g(/Version 2\.1/i.test(s) ? 'LGPL-2.1' : 'LGPL-3.0');
  if (/GNU GENERAL PUBLIC LICENSE Version (2|3)/i.test(s)) return g(`GPL-${s.match(/GNU GENERAL PUBLIC LICENSE Version (2|3)/i)![1]}.0`);
  if (/Mozilla Public License,? Version 2\.0/i.test(s)) return g('MPL-2.0');
  if (/Apache License,? Version 2\.0/i.test(s)) return g('Apache-2.0');
  if (/CC0 1\.0 Universal/i.test(s)) return g('CC0-1.0');
  const c = s.match(/Creative Commons (Attribution[\w -]*?) (\d\.\d)/i);
  if (c) return findLicense(`Creative Commons ${c[1]} ${c[2]}`);
  if (/This is free and unencumbered software released into the public domain/i.test(s)) return g('Unlicense');
  if (/Permission is hereby granted, free of charge, to any person obtaining a copy/i.test(s)) return /The above copyright notice and this permission notice/i.test(s) ? g('MIT') : g('MIT-0');
  if (/Permission to use, copy, modify, and(\/or)? distribute this software for any purpose with or without fee is hereby granted/i.test(s)) return /provided that the above copyright notice/i.test(s) ? g('ISC') : g('0BSD');
  if (/Redistributions of source code must retain the above copyright notice/i.test(s)) return /Neither the name|may not be used to endorse|names? of (its|the) contributors/i.test(s) ? g('BSD-3-Clause') : g('BSD-2-Clause');
  if (/This software is provided 'as-is', without any express or implied warranty.*altered source versions must be plainly marked/i.test(s)) return g('Zlib');
  if (/Boost Software License - Version 1\.0/i.test(s)) return g('BSL-1.0');
  if (/Blue Oak Model License/i.test(s)) return g('BlueOak-1.0.0');
  // One line in a readme or a credits file
  const l = s.match(/licen[sc]e[d]?\b[^.\n]{0,60}?\b(CC[\s-]?0|CC[\s-]?BY(?:[\s-](?:NC|ND|SA)){0,2}(?:[\s-]*\d\.\d)?|OFL)\b/i) ?? s.match(/creativecommons\.org\/[^\s"')]+/i);
  return l ? findLicense(l[1] ?? l[0]) : null;
}
