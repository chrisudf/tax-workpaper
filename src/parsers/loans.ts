import type { LoanStatement, LoanTxn, LoanTxnType } from "../model.ts";
import { tr } from "../i18n.ts";
import { auDate, cents, iso, monthNo, sum } from "../util.ts";
import { maybe, need } from "./find.ts";

const typeOf = (desc: string): LoanTxnType =>
  /INTEREST RATE|INT RATE/i.test(desc) ? "other"
  : /INTEREST|\bINT\b/i.test(desc) ? "interest"
  : /\bFEE\b|CHARGE/i.test(desc) ? "fee"
  : /CASH ADVANCE|DRAWDOWN|REDRAW/i.test(desc) ? "drawdown"
  : /REPAY|PAYMENT|TRANSFER/i.test(desc) ? "repayment" : "other";
/** The bank's wording names interest and fees. For every other row the direction decides: money that leaves the loan is a
 *  drawing, whether the bank calls it a redraw, a withdrawal or a transfer. `owing` = the loan is in debt after the row: without
 *  that, the bank has only handed back what was overpaid, usually just after a payout, and nothing was borrowed. */
const byDirection = (type: LoanTxnType, out: boolean, owing: boolean): LoanTxnType => (type === "interest" || type === "fee" ? type : !out ? "repayment" : owing ? "drawdown" : "other");
const interestOf = (txns: LoanTxn[]) => sum(txns.filter((x) => x.type === "interest").map((x) => x.amount));
const rateOf = (text?: string) => (text ? +text : undefined);

export function parseStGeorge(pages: string[][]): LoanStatement {
  const lines = pages.flat();
  const t = lines.join("\n");
  const s = t.match(/^([\d,.]+) \+ \$([\d,.]+) \+ ([\d,.]+) - ([\d,.]+) = ([\d,.]+)$/m);
  if (!s) throw new Error(tr("找不到 Account Summary", "Could not find Account Summary"));
  const [opening, interest, debits, credits, closing] = s.slice(1).map(cents);
  if (opening + interest + debits - credits !== closing) throw new Error(tr("Account Summary 加减不平", "Account Summary does not add up"));
  const txns: LoanTxn[] = [];
  let balance = opening;
  for (const line of lines) {
    const m = line.match(/^(\d{2} \w{3} \d{4}) (.+?) ([\d,]+\.\d{2}) ([\d,]+\.\d{2})( CR)?$/);
    if (!m || /Opening Balance|Closing Balance/.test(m[2])) continue;
    const next = cents(m[4]) * (m[5] ? -1 : 1);
    const amount = cents(m[3]);
    if (Math.abs(next - balance) !== amount) throw new Error(tr(`${m[1]} 这一行的余额接不上`, `The balance on the ${m[1]} row does not follow from the row before`));
    const type = byDirection(typeOf(m[2]), next > balance, next > 0);
    // Interest credited back reduces the charge.
    txns.push({ date: auDate(m[1]), type, amount: type === "interest" && next < balance ? -amount : amount, desc: m[2] });
    balance = next;
  }
  if (balance !== closing) throw new Error(tr("逐行余额和期末余额对不上", "The balance worked out row by row does not match the closing balance"));
  if (interestOf(txns) !== interest) throw new Error(tr("逐笔利息和 Account Summary 对不上", "The interest rows do not add up to Account Summary"));
  const stated = t.match(/INTEREST CHARGED FOR FINANCIAL YEAR END 30\/06\/(\d{4}) IS \$([\d,]+\.\d{2})/);
  return {
    kind: "loanStatement", lender: "St.George",
    account: need(t, /BSB\/Acct ID No\. (\S+ \d+)/, tr("贷款账号", "the loan account number")).replace(/\D/g, "").slice(-9),
    period: { from: auDate(need(t, /Statement Start Date (\S+)/, tr("开始日期", "the start date"))), to: auDate(need(t, /Statement End Date (\S+)/, tr("结束日期", "the end date"))) },
    opening, closing, txns, statedInterest: stated ? { [+stated[1]]: cents(stated[2]) } : {}, statedCharges: {},
    rate: rateOf(lines.map((l) => maybe(l, /(?:Interest Rate|RATE CHANGE TO) ([\d.]+)% ?PA/i)).filter(Boolean).at(-1)),
  };
}

export function parseAnz(pages: string[][]): LoanStatement {
  const lines = pages.flat();
  const t = lines.join("\n");
  const p = t.match(/^(\d{2}) ([A-Z]+) (\d{4}) TO (\d{2}) ([A-Z]+) (\d{4})$/m);
  if (!p) throw new Error(tr("找不到对账单期间", "Could not find the statement period"));
  const printed = cents(need(t, /Total interest -?\$([\d,.]+)/, "Total interest"));
  const txns: LoanTxn[] = [];
  let year = +p[3];
  let month = 0;
  for (const line of lines) {
    const m = line.match(/^(\d{2}) ([A-Z]{3}) (.+?) (blank|[\d,]+\.\d{2}) (blank|[\d,]+\.\d{2}) ([\d,]+\.\d{2})(DR|CR)?$/);
    if (!m || !monthNo(m[2])) continue;
    if (monthNo(m[2]) < month) year++;
    month = monthNo(m[2]);
    const debit = m[4] === "blank" ? 0 : cents(m[4]);
    const credit = m[5] === "blank" ? 0 : cents(m[5]);
    const type = debit || credit ? byDirection(typeOf(m[3]), debit > 0, m[7] === "DR") : typeOf(m[3]);
    txns.push({ date: iso(year, month, +m[1]), type, amount: type === "interest" ? debit - credit : debit || credit, desc: m[3] });
  }
  if (interestOf(txns) !== printed) throw new Error(tr("逐笔利息和 Total interest 对不上", "The interest rows do not add up to Total interest"));
  const ends = t.match(/Financial year ending 30\/06\/(\d{4}) \(\$\) Financial year from 01\/07\/(\d{4})/);
  const yearly = (re: RegExp): Record<number, number> => {
    const m = t.match(re);
    if (!m || !ends) return {};
    return { [+ends[1]]: cents(m[1]), ...(m[2] && { [+ends[2] + 1]: cents(m[2]) }) };
  };
  return {
    kind: "loanStatement", lender: "ANZ", account: need(t, /Account number (\d{4}-\d{5})/, tr("贷款账号", "the loan account number")),
    period: { from: iso(+p[3], monthNo(p[2]), +p[1]), to: iso(+p[6], monthNo(p[5]), +p[4]) },
    opening: cents(need(t, /Opening balance -?\$([\d,.]+)/, "Opening balance")),
    closing: cents(need(t, /Closing balance -?\$([\d,.]+)/, "Closing balance")), txns,
    statedInterest: yearly(/^Interest paid on borrowings ([\d,.]+)(?: ([\d,.]+))?$/m),
    statedCharges: yearly(/^Services charges posted ([\d,.]+)(?: ([\d,.]+))?$/m),
    rate: rateOf(lines.map((l) => maybe(l, /INT RATE ON BORROWINGS? (?:CHNGD TO )?([\d.]+)%/)).filter(Boolean).at(-1)),
  };
}

export function parseBoc(pages: string[][]): LoanStatement {
  const t = pages.flat().join("\n");
  const ymd = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;
  const txns: LoanTxn[] = [];
  const balances: { before: number; after: number }[] = [];
  for (const m of t.matchAll(/^(\d{6}) \d{6} (\d{4}) (-?[\d,.]+) (-?[\d,.]+) (-?[\d,.]+) (-?[\d,.]+)$/gm)) {
    const [principal, interest, penalty, balance] = m.slice(3, 7).map(cents);
    const date = iso(+m[1].slice(0, 2), +m[1].slice(2, 4), +m[1].slice(4));
    // The balance is printed negative; a repayment (positive principal) brings it towards zero.
    balances.push({ before: principal - balance, after: -balance });
    // 0066 rows are the month's interest falling due; 0018 rows are the payments that settle it.
    if (m[2] === "0066" && interest) txns.push({ date, type: "interest", amount: -interest, desc: "INTEREST 0066" });
    if (m[2] === "0066" && penalty) txns.push({ date, type: "interest", amount: -penalty, desc: "PENALTY INTEREST 0066" });
    if (m[2] === "0017") txns.push({ date, type: "drawdown", amount: Math.abs(principal), desc: "LOAN DRAWDOWN" });
    if (m[2] === "0018") txns.push({ date, type: "repayment", amount: principal + interest + penalty, desc: "LOAN REPAYMENT" });
  }
  if (!balances.length) throw new Error(tr("找不到交易明细", "Could not find the transaction rows"));
  return {
    kind: "loanStatement", lender: "Bank of China", account: need(t, /Account No\.[^:]*:(\d+)/, tr("贷款账号", "the loan account number")),
    period: { from: ymd(need(t, /From\(YYYYMMDD\)[^:]*:(\d{8})/, tr("起始日期", "the start date"))), to: ymd(need(t, /To\(YYYYMMDD\)[^:]*:(\d{8})/, tr("截止日期", "the end date"))) },
    opening: balances[0].before, closing: balances.at(-1)!.after, txns, statedInterest: {}, statedCharges: {},
    rate: rateOf(maybe(t, /AUD [\d,.]+ ([\d.]+)$/m)),
  };
}
