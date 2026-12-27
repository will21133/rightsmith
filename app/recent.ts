// The games that were opened last.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { home } from './session.ts';

const file = () => join(home(), 'recent.json');
export interface Recent {
  folder: string;
  at: string;
}
export function recent(): Recent[] {
  try {
    return (JSON.parse(readFileSync(file(), 'utf8')) as Recent[]).filter((r) => typeof r?.folder === 'string' && existsSync(r.folder)).slice(0, 20);
  } catch {
    return [];
  }
}
export function remember(folder: string) {
  save([{ folder, at: new Date().toISOString() }, ...recent().filter((r) => r.folder !== folder)]);
}
export const forget = (folder: string) => save(recent().filter((r) => r.folder !== folder));
function save(l: Recent[]) {
  try {
    mkdirSync(home(), { recursive: true });
    writeFileSync(file(), JSON.stringify(l.slice(0, 20), null, 1));
  } catch {
    /* only a convenience */
  }
}
