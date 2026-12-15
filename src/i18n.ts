/**
 * Two languages. Each text sits next to its translation at the place it is used: tr("中文", "English"). Text kept in a
 * table that is built once (a list of options, a category name) is stored as a pair and resolved when it is shown: say(pair).
 */
export type Lang = "zh" | "en";
export interface Text { zh: string; en: string }

let current: Lang = "zh";
export const lang = (): Lang => current;
export function setLang(l: Lang) { current = l; }

/** The text for the language in use. Works for strings and for JSX. */
export const tr = <T,>(zh: T, en: T): T => (current === "en" ? en : zh);
export const say = (t: Text): string => (current === "en" ? t.en : t.zh);
/** A message that may have been stored before there were two languages. */
export const told = (t: string | Text | undefined): string => (!t ? "" : typeof t === "string" ? t : say(t));

/** Run `work` in one language, whatever the page is showing. */
export function inLang<T>(l: Lang, work: () => T): T {
  const before = current;
  current = l;
  try { return work(); } finally { current = before; }
}

const KEY = "taxwork.lang";
/** The language chosen last time; otherwise Chinese for a Chinese browser and English for any other. */
export function startLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "zh" || saved === "en") return saved;
  } catch { /* storage is blocked: fall through to the browser's language */ }
  return typeof navigator !== "undefined" && !/^zh\b/i.test(navigator.language ?? "zh") ? "en" : "zh";
}
export function rememberLang(l: Lang) {
  try { localStorage.setItem(KEY, l); } catch { /* not remembered, still switched */ }
}
