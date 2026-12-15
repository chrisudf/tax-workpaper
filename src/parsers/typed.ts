import type { Parsed, TypedEntry } from "../model.ts";
import { fyOf } from "../engine/rules.ts";

/**
 * A document nobody could read, described by hand: what it is, the days it covers and the amount. It becomes the same
 * structure a parser would have produced, so it takes part in the gap, duplicate and refinancing checks like any other.
 */
export function fromTyped(e: TypedEntry): Parsed {
  if (!e.from || !e.to) throw new Error("请填开始和结束日期");
  if (e.from > e.to) throw new Error("结束日期比开始日期早");
  if (!(e.amount > 0)) throw new Error("请填金额");
  const period = { from: e.from, to: e.to };
  switch (e.kind) {
    case "ratesNotice": return { kind: "ratesNotice", address: "", period, issued: e.from, bill: "", opening: 0, net: e.amount };
    case "levyNotice": return { kind: "levyNotice", scheme: "", unit: "", period, levies: e.amount, arrears: 0, total: e.amount, special: 0 };
    // The year a water bill belongs to follows the day it was issued, which is normally just after the period ends.
    case "waterBill": return { kind: "waterBill", address: "", period, issued: e.issued ?? e.to, current: e.amount, total: e.amount };
    case "loanStatement": {
      if (!e.lender?.trim() || !e.account?.trim()) throw new Error("请填银行和贷款账号（后几位就行），用来把同一笔贷款的对账单串起来");
      // One total cannot be split across 30 June, and interest has to land in the right year.
      if (fyOf(e.from) !== fyOf(e.to)) throw new Error("这份对账单跨了 6 月 30 日。请分成两份录：到 6 月 30 日为止的一份，7 月 1 日起的一份");
      return {
        kind: "loanStatement", lender: e.lender.trim(), account: e.account.trim(), period, opening: e.opening ?? 0, closing: e.closing ?? 0,
        txns: [{ date: e.to, type: "interest", amount: e.amount, desc: "手工录入的利息合计" }], statedInterest: {}, statedCharges: {},
      };
    }
  }
}
