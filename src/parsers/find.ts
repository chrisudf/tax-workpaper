import { tr } from "../i18n.ts";

/** First capture group, or a named failure the user can act on. */
export function need(text: string, re: RegExp, what: string): string {
  const m = text.match(re);
  if (!m) throw new Error(tr(`找不到 ${what}`, `Could not find ${what}`));
  return m[1].trim();
}
export const maybe = (text: string, re: RegExp): string | undefined => text.match(re)?.[1]?.trim();
export const AMT = String.raw`-?\$?[\d,]+\.\d{2}`;
