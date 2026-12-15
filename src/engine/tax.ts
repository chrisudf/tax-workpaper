import type { Cents, HealthStatement, Person } from "../model.ts";
import type { YearRules } from "./rules.ts";

export function incomeTax(taxable: Cents, r: YearRules): Cents {
  let tax = 0;
  r.brackets.forEach((b, i) => {
    const top = r.brackets[i + 1] ? r.brackets[i + 1].over * 100 : Infinity;
    tax += Math.max(0, Math.min(taxable, top) - b.over * 100) * b.rate;
  });
  return Math.round(tax);
}
export function marginalRate(taxable: Cents, r: YearRules): number {
  return r.brackets.filter((b) => taxable > b.over * 100).at(-1)?.rate ?? 0;
}
export function lito(taxable: Cents): Cents {
  const d = taxable / 100;
  const v = d <= 37_500 ? 700 : d <= 45_000 ? 700 - (d - 37_500) * 0.05 : Math.max(0, 325 - (d - 45_000) * 0.015);
  return Math.round(v * 100);
}
/** Single-person reduction only; the family reduction is listed as not covered. */
export const medicareLevy = (taxable: Cents, r: YearRules): Cents =>
  Math.round(Math.max(0, Math.min(taxable * 0.02, (taxable - r.medicareLower * 100) * 0.1)));

/** Compulsory study loan repayment before the cap at what is still owed (Higher Education Support Act s 154-20): 15% of
 *  repayment income between the two thresholds plus 17% above the upper one, and never more than 10% of all of it. */
export function helpRepayment(income: Cents, r: YearRules): Cents {
  const [min, upper] = [r.help.min * 100, r.help.upper * 100];
  return income <= min ? 0 : Math.round(Math.min((Math.min(income, upper) - min) * 0.15 + Math.max(0, income - upper) * 0.17, income * 0.1));
}

/** 0 = base tier. `income` is income for surcharge purposes (both spouses together when family). */
export function tierOf(income: Cents, family: boolean, dependants: number, r: YearRules): 0 | 1 | 2 | 3 {
  const lift = family ? Math.max(0, dependants - 1) * 1_500 : 0;
  const t = (family ? r.tiers.family : r.tiers.single).map((x) => (x + lift) * 100);
  return income <= t[0] ? 0 : income <= t[1] ? 1 : income <= t[2] ? 2 : 3;
}
export const MLS_RATE = [0, 0.01, 0.0125, 0.015];

/** Rebate entitlement minus rebate already received; negative means it is repaid through the return. */
export function rebateAdjustment(h: HealthStatement, age: Person["ageBand"], tier: number, r: YearRules): Cents | null {
  const pct = r.phi[age];
  let total = 0;
  for (const line of h.lines) {
    // Benefit codes 30/35/40 = premiums paid before 1 April; 31/36/41 = from 1 April.
    const table = [31, 36, 41].includes(line.code) ? pct.after : pct.before;
    if (!table) return null;
    total += (line.premium * table[tier]) / 100 - line.rebate;
  }
  return Math.round(total);
}
