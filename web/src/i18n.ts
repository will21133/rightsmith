// Interface language: English or Simplified Chinese. Texts stand where they are used: L('English', '中文').
import { useSyncExternalStore } from 'react';
import type { Lang, Text } from '../../core/model.ts';

function initial(): Lang {
  try {
    const s = localStorage.getItem('rightsmith.lang');
    if (s === 'en' || s === 'zh') return s;
  } catch {
    /* storage may be unavailable */
  }
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}
let lang: Lang = initial();
const listeners = new Set<() => void>();
export const getLang = () => lang;
export function setLang(l: Lang) {
  lang = l;
  document.documentElement.lang = l === 'zh' ? 'zh-CN' : 'en';
  try {
    localStorage.setItem('rightsmith.lang', l);
  } catch {
    /* not remembered */
  }
  listeners.forEach((f) => f());
}
export const useLang = () => useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), getLang);
export const L = (en: string, zh: string) => (lang === 'zh' ? zh : en);
export const tt = (t: Text) => t[lang];
export function errText(e: unknown): string {
  const x = e as { message?: string; zh?: string };
  return (lang === 'zh' && x?.zh) || x?.message || String(e);
}
const WORDS = { close: ['Close', '关闭'], cancel: ['Cancel', '取消'], confirm: ['Confirm', '确定'], delete: ['Delete', '删除'] } as const;
export const t = (k: keyof typeof WORDS) => WORDS[k][lang === 'zh' ? 1 : 0];
