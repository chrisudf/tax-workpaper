import { tr } from "../i18n.ts";
import type { CarriedAsset, Doc, Workpaper } from "../model.ts";
import { addDays } from "../util.ts";
import { writeOff } from "./assets.ts";
import { compute, type Result } from "./index.ts";
import { borrowingDeduction } from "./loans.ts";
import { propertyOf } from "./property.ts";
import { RULES } from "./rules.ts";

export const canRoll = (wp: Workpaper) => !!RULES[wp.fy + 1];

/**
 * Next year's workpaper. People, properties and loan set-ups stay; this year's amounts and documents go; what the law carries
 * from one year to the next (assets still being written off, borrowing costs, the ABN pool and deferred loss) is taken from
 * this year's result.
 */
export function rollForward(wp: Workpaper, r: Result = compute(wp)): Workpaper {
  const next = RULES[wp.fy + 1];
  if (!next) throw new Error(tr(`还没有 ${wp.fy + 1} 财年的规则`, `There are no rules for the ${wp.fy + 1} income year yet`));
  const year = r.rules.period;
  const out = structuredClone(wp);
  out.fy = next.fy;
  out.settled = {};

  out.persons.forEach((p, i) => {
    delete p.manualSalary;
    // The balance is indexed every June and reduced by this year's assessment: last year's figure would cap the repayment wrongly.
    delete p.helpDebt;
    p.other = [];
    // Equipment over $300 is written off over its life; everything else was this year's spending.
    p.work = p.work.filter((w) => w.kind === "equipment" && w.amount > 300_00 && w.date && w.lifeYears && addDays(w.date, Math.round(w.lifeYears * 365)) > next.period.from);
    if (!p.abn) return;
    const done = r.persons[i].abn;
    p.abn = { activity: p.abn.activity, gstRegistered: p.abn.gstRegistered, income: [], expenses: [], instalments: 0, poolOpening: done?.poolClosing ?? p.abn.poolOpening, priorLoss: done?.deferred ?? p.abn.priorLoss };
  });

  // A property that stopped being let this year has nothing left to claim.
  const gone = new Set(out.properties.filter((p) => p.availableTo && p.availableTo <= year.to).map((p) => p.id));
  out.properties = out.properties.filter((p) => !gone.has(p.id));
  for (const p of out.properties) {
    const topShare = Math.max(0, ...Object.values(p.shares)) / 100;
    const carried: CarriedAsset[] = [...(p.carried ?? [])];
    const seen = new Set<string>();
    for (const d of wp.docs) {
      const x = d.parsed;
      if (x?.kind !== "agentStatement" || x.period.to > year.to || propertyOf(d, wp.properties)?.id !== p.id || seen.has(JSON.stringify(x))) continue;
      seen.add(JSON.stringify(x));
      x.lines.forEach((l, n) => {
        const [choice, detail] = [p.assetChoices[`${d.id}:${n}`], p.assetDetails?.[`${d.id}:${n}`]];
        if ((choice !== "pool" && choice !== "life" && choice !== "capitalWorks") || (choice === "pool" && l.amount * topShare >= 1_000_00)) return;
        const date = l.date ?? detail?.date ?? (choice === "pool" ? x.period.to : undefined);
        carried.push({ id: `${d.id}:${n}`, label: l.label, cost: l.amount, choice, ...(date && { date }), ...(detail?.lifeYears && { lifeYears: detail.lifeYears }) });
      });
    }
    // Unfinished rows stay so they can be finished; finished ones stay while there is something left to deduct.
    p.carried = carried.filter((c) => !c.date || !c.cost || (c.choice === "life" && !c.lifeYears) || writeOff({ cost: c.cost, date: c.date, choice: c.choice, lifeYears: c.lifeYears, method: p.depreciationMethod }, next.period).opening > 0);
    if (!p.carried.length) delete p.carried;
    p.manual = [];
    p.assetChoices = {};
    delete p.lineCategory; delete p.assetDetails; delete p.weeksRented; delete p.partYear;
  }

  // Borrowing costs: what was deductible this year (before the ownership and private-use shares) is no longer left to spread.
  for (const l of r.loans) {
    const b = out.loans[l.key]?.borrowing;
    if (b?.start) b.claimed = Math.min(b.total, b.claimed + borrowingDeduction(b, l.closed, year).amount);
  }

  // Loan statements show how a loan began and what it replaced; a depreciation report covers 40 years; a bill that runs past
  // 30 June belongs to both years. Everything else was about this year only.
  const stays = (d: Doc) => {
    const x = d.parsed;
    if (!x || (d.propertyId && gone.has(d.propertyId))) return false;
    if (x.kind === "loanStatement" || x.kind === "depreciationSchedule") return true;
    // A water bill belongs to the year it was issued in, even when its period ended before 30 June.
    if (x.kind === "waterBill") return x.issued > year.to;
    return (x.kind === "ratesNotice" || x.kind === "levyNotice") && x.period.to > year.to;
  };
  out.docs = out.docs.filter(stays);
  return out;
}
