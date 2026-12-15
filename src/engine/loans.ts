import { loanKey, type Cents, type ISODate, type LoanSetup, type LoanStatement, type LoanTxn, type Period, type Workpaper } from "../model.ts";
import { tr } from "../i18n.ts";
import { addDays, addMonths, daysBetween, maxDate, minDate, sum, uncovered } from "../util.ts";
import type { YearRules } from "./rules.ts";

export interface LoanYear {
  key: string; lender: string; account: string; setup: LoanSetup; docIds: string[];
  /** First and last day the loan is known to have had a balance. `closed` = the last statement shows it paid out. */
  active: Period; opened?: ISODate; closed?: ISODate;
  /** `payout` = what it took to clear the loan. `refunded` = paid on top of that and handed back, or still sitting in the account. */
  drawn: Cents; payout: Cents; refunded: Cents; laterDraws: LoanTxn[];
  interest: Cents; interestSource: "stated" | "rows"; interestMismatch?: { stated: Cents; rows: Cents };
  fees: LoanTxn[];
  /** Days in the income year, while the loan was open, that no uploaded statement covers. */
  missing: Period[];
  charges: Record<number, Cents>;
  /** At least one statement was typed in by hand, so the interest is the user's figure and not the bank's. */
  typed?: boolean;
  /** Typed-in statements left out because another statement of this loan covers some of the same days. */
  overlapping: string[];
}

export const emptySetup = (): LoanSetup => ({ purpose: "unset", deductiblePct: 100 });

/** Statements overlap (monthly plus half-yearly), so a row counts as often as the statement that shows it most. */
export function mergeTxns(statements: LoanStatement[]): LoanTxn[] {
  const merged = new Map<string, { txn: LoanTxn; n: number }>();
  for (const s of statements) {
    const seen = new Map<string, number>();
    for (const txn of s.txns) {
      const k = `${txn.date}|${txn.type}|${txn.amount}`;
      const n = (seen.get(k) ?? 0) + 1;
      seen.set(k, n);
      if (n > (merged.get(k)?.n ?? 0)) merged.set(k, { txn, n });
    }
  }
  return [...merged.values()].flatMap(({ txn, n }) => Array<LoanTxn>(n).fill(txn)).sort((a, b) => a.date.localeCompare(b.date));
}

export function loanYears(wp: Workpaper, r: YearRules): LoanYear[] {
  const groups = new Map<string, { id: string; name: string; s: LoanStatement; typed: boolean }[]>();
  for (const d of wp.docs) {
    if (d.parsed?.kind !== "loanStatement") continue;
    const k = loanKey(d.parsed);
    groups.set(k, [...(groups.get(k) ?? []), { id: d.id, name: d.name, s: d.parsed, typed: !!d.typed }]);
  }
  const out: LoanYear[] = [];
  for (const [key, all] of groups) {
    // Rows read from two statements are matched one by one, but a typed total is one lump: it only counts for days nothing else covers.
    const docs = all.filter((d) => !d.typed);
    const overlapping: string[] = [];
    for (const d of all.filter((x) => x.typed)) {
      if (docs.some(({ s }) => s.period.from <= d.s.period.to && d.s.period.from <= s.period.to)) overlapping.push(d.name);
      else docs.push(d);
    }
    const typed = new Set(docs.filter((d) => d.typed).map((d) => d.s));
    const st = docs.map((d) => d.s).sort((a, b) => a.period.to.localeCompare(b.period.to) || b.period.from.localeCompare(a.period.from));
    const txns = mergeTxns(st);
    const first = [...st].sort((a, b) => a.period.from.localeCompare(b.period.from))[0];
    const last = st.at(-1)!;
    const draws = txns.filter((t) => t.type === "drawdown");
    // A balance left blank on a typed statement is stored as 0 and proves neither.
    const opened = first.opening === 0 && !typed.has(first) ? draws[0]?.date : undefined;
    const lastPaid = txns.filter((t) => t.type === "repayment").at(-1);
    const closed = last.closing <= 0 && !typed.has(last) && lastPaid && (last.opening > 0 || opened) ? lastPaid.date : undefined;
    const paid = closed ? Math.max(...txns.filter((t) => t.type === "repayment" && t.date === closed).map((t) => t.amount)) : 0;
    // The parsers type money that leaves an account with nothing owing as "other": an overpayment going back.
    const refunded = closed ? Math.min(paid, sum(txns.filter((t) => t.type === "other" && t.date >= closed).map((t) => t.amount)) - last.closing) : 0;
    const active = { from: opened ?? first.period.from, to: closed ?? last.period.to };
    // An open loan is expected to run through the whole year; a closed one only until it was paid out.
    const window = { from: maxDate(r.period.from, opened ?? r.period.from), to: minDate(r.period.to, closed ?? r.period.to) };
    if (window.from > window.to) continue;

    const inYear = (t: LoanTxn) => t.date >= r.period.from && t.date <= r.period.to;
    const rows = sum(txns.filter((t) => t.type === "interest" && inYear(t)).map((t) => t.amount));
    // The bank's own year total only counts once the year, or the loan, is over.
    const stated = st.filter((s) => s.statedInterest[r.fy] !== undefined && s.period.to >= window.to).at(-1)?.statedInterest[r.fy];
    const missing = uncovered(window, st.map((s) => s.period));
    out.push({
      key, lender: last.lender, account: last.account, setup: wp.loans[key] ?? emptySetup(), docIds: docs.map((d) => d.id),
      active, ...(opened && { opened }), ...(closed && { closed }),
      drawn: opened ? draws[0].amount : 0,
      payout: paid - refunded, refunded,
      laterDraws: draws.filter((t) => inYear(t) && t !== draws[opened ? 0 : -1]),
      interest: stated ?? rows, interestSource: stated === undefined ? "rows" : "stated",
      ...(stated !== undefined && !missing.length && stated !== rows && { interestMismatch: { stated, rows } }),
      fees: txns.filter((t) => t.type === "fee" && inYear(t)),
      missing, charges: Object.assign({}, ...st.map((s) => s.statedCharges)), ...(typed.size && { typed: true }), overlapping,
    });
  }
  return out.sort((a, b) => a.active.from.localeCompare(b.active.from));
}

/** Money drawn beyond what it took to pay out the loan this one replaced. Small differences are settlement rounding.
 *  The old loan's private share carries over: keepPct = none of the extra is deductible here, maxPct = all of it is. */
export function topUpOf(l: LoanYear, sameProperty: LoanYear[]): { old: LoanYear; extra: Cents; keepPct: number; maxPct: number } | undefined {
  const old = sameProperty.filter((o) => o !== l && o.closed && l.opened && daysBetween(o.closed, l.opened) > -10 && daysBetween(o.closed, l.opened) <= 60).at(-1);
  const extra = old ? l.drawn - old.payout : 0;
  if (!old || extra <= Math.max(1_000_00, l.drawn * 0.005)) return undefined;
  const kept = old.payout * old.setup.deductiblePct;
  const pct = (x: number) => Math.round((x / l.drawn) * 10) / 10;
  return { old, extra, keepPct: pct(kept), maxPct: pct(kept + extra * 100) };
}

/** Borrowing costs (s 25-25): over $100 is spread over 5 years or the loan term, and the rest is due when the loan is repaid. */
export function borrowingDeduction(b: NonNullable<LoanSetup["borrowing"]>, closed: ISODate | undefined, year: Period): { amount: Cents; why: string } {
  if (!b.start) return { amount: 0, why: tr("没填放款日期", "the date the loan was drawn is not entered") };
  if (b.start > year.to) return { amount: 0, why: tr("贷款在本财年之后才开始", "the loan started after this income year") };
  const left = Math.max(0, b.total - b.claimed);
  if (b.total <= 100_00) return b.start >= year.from ? { amount: left, why: tr("总额不超过 $100，当年全额抵扣", "total is $100 or less, deducted in full this year") } : { amount: 0, why: tr("不超过 $100 的费用只能在发生当年抵扣", "costs of $100 or less can only be deducted in the year they were paid") };
  if (closed && closed < year.from) return { amount: 0, why: tr("贷款在本财年之前已经还清", "the loan was repaid before this income year") };
  if (closed && closed <= year.to) return { amount: left, why: tr("贷款在本财年还清，余额一次抵完", "the loan was repaid this income year, so the rest is deducted at once") };
  const end = addDays(addMonths(b.start, Math.round(Math.min(5, b.termYears) * 12)), -1);
  const from = maxDate(b.start, year.from);
  if (end < from) return { amount: 0, why: tr("5 年分摊期已经结束", "the 5-year spread has ended") };
  const days = daysBetween(from, minDate(end, year.to)) + 1;
  const total = daysBetween(from, end) + 1;
  return { amount: Math.round((left * days) / total), why: tr(`按天分摊：余额 × ${days}/${total} 天`, `spread by day: balance × ${days}/${total} days`) };
}
