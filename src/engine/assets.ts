import type { Cents, ISODate, Period } from "../model.ts";
import { daysBetween, maxDate, money } from "../util.ts";
import { tr } from "../i18n.ts";
import { fyOf } from "./rules.ts";

/** How something bought for a rental property is written off, once it is not a repair. */
export type WriteOff = "immediate" | "pool" | "life" | "capitalWorks";
export interface Asset { cost: Cents; date: ISODate; choice: WriteOff; lifeYears?: number; method: "DV" | "PC" }

const POOL_FIRST = 0.1875, POOL_LATER = 0.375, WORKS = 0.025;
const yearOf = (fy: number): Period => ({ from: `${fy - 1}-07-01`, to: `${fy}-06-30` });

/** What one asset gives in one income year. Every year is worked out again from the day the asset started, so nothing but its
 *  cost, date and treatment has to be remembered from one year's workpaper to the next.
 *  `opening` is the value still to be written off at the start of the year, `left` at its end. */
export function writeOff(a: Asset, year: Period): { amount: Cents; opening: Cents; left: Cents; why: string } {
  const [first, fy] = [fyOf(a.date), fyOf(year.to)];
  let [opening, amount, left, why] = [a.cost, 0, a.cost, ""];
  for (let y = first; y <= fy; y++) {
    opening = left;
    // The ATO's formulas divide by 365 in every year, and count 366 days held in a leap year.
    const days = daysBetween(maxDate(a.date, yearOf(y).from), yearOf(y).to) + 1;
    const part = days === 365 ? "" : tr(` × ${days}/365 天`, ` × ${days}/365 days`);
    let full = 0;
    if (a.choice === "immediate") [full, why] = [a.cost, tr("当年全额", "in full this year")];
    else if (a.choice === "pool") [full, why] = y === first ? [a.cost * POOL_FIRST, tr("低值资产池，首年 18.75%", "low-value pool, first year 18.75%")] : [opening * POOL_LATER, tr(`低值资产池，期初余额 ${money(opening)} × 37.5%`, `low-value pool, opening balance ${money(opening)} × 37.5%`)];
    else if (a.choice === "capitalWorks") [full, why] = [(a.cost * WORKS * days) / 365, tr(`成本 ${money(a.cost)} × 2.5%${part}`, `cost ${money(a.cost)} × 2.5%${part}`)];
    else if (!a.lifeYears) return { amount: 0, opening, left, why: tr("没填使用年限", "effective life not entered") };
    else if (a.method === "DV") [full, why] = [(opening * days * 2) / 365 / a.lifeYears, tr(`余额递减法：${money(opening)} × 200% ÷ ${a.lifeYears} 年${part}`, `diminishing value: ${money(opening)} × 200% ÷ ${a.lifeYears} years${part}`)];
    else [full, why] = [(a.cost * days) / 365 / a.lifeYears, tr(`直线法：${money(a.cost)} ÷ ${a.lifeYears} 年${part}`, `prime cost: ${money(a.cost)} ÷ ${a.lifeYears} years${part}`)];
    amount = Math.min(opening, Math.round(full));
    left = opening - amount;
  }
  return first > fy ? { amount: 0, opening: a.cost, left: a.cost, why: tr("还没开始使用", "not yet in use") } : { amount, opening, left, why };
}
