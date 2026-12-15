import type { Parsed, TypedEntry } from "../model.ts";
import { fyOf } from "../engine/rules.ts";
import { tr } from "../i18n.ts";

/**
 * A document nobody could read, described by hand: what it is, the days it covers and the amount. It becomes the same
 * structure a parser would have produced, so it takes part in the gap, duplicate and refinancing checks like any other.
 */
export function fromTyped(e: TypedEntry): Parsed {
  if (!e.from || !e.to) throw new Error(tr("请填开始和结束日期", "Enter the start and end dates"));
  if (e.from > e.to) throw new Error(tr("结束日期比开始日期早", "The end date is before the start date"));
  if (!(e.amount > 0)) throw new Error(tr("请填金额", "Enter the amount"));
  const period = { from: e.from, to: e.to };
  switch (e.kind) {
    case "ratesNotice": return { kind: "ratesNotice", address: "", period, issued: e.from, bill: "", opening: 0, net: e.amount };
    case "levyNotice": return { kind: "levyNotice", scheme: "", unit: "", period, levies: e.amount, arrears: 0, total: e.amount, special: 0 };
    // The year a water bill belongs to follows the day it was issued, which is normally just after the period ends.
    case "waterBill": return { kind: "waterBill", address: "", period, issued: e.issued ?? e.to, current: e.amount, total: e.amount };
    case "loanStatement": {
      if (!e.lender?.trim() || !e.account?.trim()) throw new Error(tr("请填银行和贷款账号（后几位就行），用来把同一笔贷款的对账单串起来", "Enter the bank and the loan account number (the last few digits are enough). They link the statements of the same loan"));
      // One total cannot be split across 30 June, and interest has to land in the right year.
      if (fyOf(e.from) !== fyOf(e.to)) throw new Error(tr("这份对账单跨了 6 月 30 日。请只录本财年的那一段：日期改到 6 月 30 日为止（或 7 月 1 日起），利息只加这一段的", "This statement runs across 30 June. Enter only the part in this income year: end it on 30 June (or start it on 1 July) and add up the interest for that part only"));
      return {
        kind: "loanStatement", lender: e.lender.trim(), account: e.account.trim(), period, opening: e.opening ?? 0, closing: e.closing ?? 0,
        // `desc` is saved in the workpaper and never shown, so it stays in one language.
        txns: [{ date: e.to, type: "interest", amount: e.amount, desc: "手工录入的利息合计" }], statedInterest: {}, statedCharges: {},
      };
    }
  }
}
