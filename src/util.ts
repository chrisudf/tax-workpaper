import { tr } from "./i18n.ts";
import type { Cents, ISODate, Period } from "./model.ts";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");

export const iso = (y: number, m: number, d: number): ISODate => {
  const full = y < 100 ? 2000 + y : y;
  const t = new Date(Date.UTC(full, m - 1, d));
  if (t.getUTCFullYear() !== full || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) throw new Error(tr(`日期无效 ${d}/${m}/${y}`, `Not a valid date: ${d}/${m}/${y}`));
  return `${full}-${pad(m)}-${pad(d)}`;
};
export const monthNo = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
/** Australian day-first dates: 1/07/2025, 01-07-25, 1 Jul 2025, 09 JULY 2025. */
export function auDate(text: string): ISODate {
  const n = text.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/);
  if (n) return iso(+n[3], +n[2], +n[1]);
  const w = text.trim().match(/^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})$/);
  if (w && monthNo(w[2])) return iso(+w[3], monthNo(w[2]), +w[1]);
  throw new Error(tr(`日期无效 ${text}`, `Not a valid date: ${text}`));
}

const day = (d: ISODate) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
/** Whole days from a to b (b - a). */
export const daysBetween = (a: ISODate, b: ISODate) => day(b) - day(a);
export const addDays = (d: ISODate, n: number): ISODate => new Date((day(d) + n) * 86_400_000).toISOString().slice(0, 10);
/** Same day n months later; a day that month lacks rolls into the next one. */
export const addMonths = (d: ISODate, n: number): ISODate => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1 + n, +d.slice(8))).toISOString().slice(0, 10);
export const daysIn = (p: Period) => daysBetween(p.from, p.to) + 1;
export const maxDate = (a: ISODate, b: ISODate) => (a > b ? a : b);
export const minDate = (a: ISODate, b: ISODate) => (a < b ? a : b);

/** "1,234.56", "$1,234.56", "-$5.00", "5.00 CR" (a leading minus and CR are both negative). */
export function cents(text: string): Cents {
  const t = text.replace(/[\s$,+]/g, "");
  const m = t.match(/^(-?)(\d+)(?:\.(\d{1,2}))?(CR|DR)?$/i);
  if (!m) throw new Error(tr(`金额无效 ${text}`, `Not a valid amount: ${text}`));
  const v = +m[2] * 100 + (m[3] ? +m[3].padEnd(2, "0") : 0);
  return (m[1] ? -v : v) * (/cr/i.test(m[4] ?? "") ? -1 : 1) || 0;
}
export const money = (c: Cents) =>
  `${Math.round(c) < 0 ? "-" : ""}$${(Math.abs(Math.round(c)) / 100).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const showDate = (d: ISODate) => `${+d.slice(8)}/${+d.slice(5, 7)}/${d.slice(0, 4)}`;
export const showPeriod = (p: Period) => `${showDate(p.from)} – ${showDate(p.to)}`;

/** Days of `window` that no period covers, as maximal runs. */
export function uncovered(window: Period, periods: Period[]): Period[] {
  const gaps: Period[] = [];
  let next = window.from;
  for (const p of [...periods].sort((a, b) => a.from.localeCompare(b.from))) {
    if (p.to < next) continue;
    if (p.from > window.to) break;
    if (p.from > next) gaps.push({ from: next, to: addDays(p.from, -1) });
    next = addDays(p.to, 1);
  }
  if (next <= window.to) gaps.push({ from: next, to: window.to });
  return gaps;
}

const STREET: Record<string, string> = {
  STREET: "ST", PLACE: "PL", ROAD: "RD", AVENUE: "AV", AVE: "AV", DRIVE: "DR", COURT: "CT", CRESCENT: "CR", CRES: "CR",
  LANE: "LN", TERRACE: "TCE", PARADE: "PDE", CLOSE: "CL", CIRCUIT: "CCT", BOULEVARD: "BVD", BLVD: "BVD", HIGHWAY: "HWY",
};
const TYPES = [...new Set([...Object.keys(STREET), ...Object.values(STREET), "WAY"])].join("|");
/** Street number + name + type, with the unit kept apart, so "75/9 EDUARD PL" equals "U75 / 9 Eduard Place". */
export function addressKey(text: string): { street: string; unit: string } | null {
  const t = text.toUpperCase().replace(/[.,]/g, " ").replace(/\s+/g, " ");
  const m = t.match(new RegExp(`(\\d+[A-Z]?)(?:\\s*-\\s*\\d+)?\\s+([A-Z' ]+?)\\s+(${TYPES})\\b`));
  if (!m) return null;
  const unit = t.slice(0, m.index).match(/(\d+[A-Z]?)\s*\/?\s*$/)?.[1] ?? "";
  return { street: `${m[1]} ${m[2]} ${STREET[m[3]] ?? m[3]}`, unit };
}
export function matchAddress<T extends { address: string }>(text: string, list: T[]): T | undefined {
  const k = addressKey(text);
  if (!k) return undefined;
  const same = list.filter((p) => addressKey(p.address)?.street === k.street);
  if (same.length === 1) {
    const unit = addressKey(same[0].address)!.unit;
    return !unit || !k.unit || unit === k.unit ? same[0] : undefined;
  }
  return same.find((p) => addressKey(p.address)!.unit === k.unit);
}
