import { describe, expect, it } from "vitest";
import { maskTfn, readDocument } from "../src/parsers/index.ts";
import * as f from "./fixtures.ts";

const read = (pages: string[][]) => {
  const r = readDocument(pages);
  if (!r.parsed) throw new Error(r.problem);
  return r.parsed as any;
};

describe("readDocument", () => {
  it("masks the tax file number, whatever the spacing", () => {
    expect(maskTfn(["TFN 123 456 789"])).toEqual(["TFN *** *** ***"]);
    expect(maskTfn(["Tax file number: 123456789"])[0]).not.toMatch(/\d/);
    expect(JSON.stringify(read(f.incomeStatement()))).not.toContain("456");
  });
  it("masks a tax file number printed below its label, or without one", () => {
    expect(maskTfn(["Your TFN", "Alex Sample", "123 456 789"])[2]).toBe("*** *** ***");
    // 123 456 782 passes the check digit; 123 456 789 does not.
    expect(maskTfn(["Alex Sample 123 456 782", "Reference 123 456 789"])).toEqual(["Alex Sample *** *** ***", "Reference 123 456 789"]);
  });
  it("masks next to any separator after the label", () => {
    for (const s of ["TFN No.123 456 789", "TFN-123456789", "TFN/123-456-789", "Tax file number: 123\u00a0456\u00a0789", "TFN123456789"]) expect(maskTfn([s])[0]).not.toMatch(/\d/);
  });
  it("keeps loan account numbers near a label or with a lucky check digit", () => {
    const keep = ["Account number 111222300", "Loan account 123 456 782"];
    expect(maskTfn(["You have not given us your TFN", ...keep]).slice(1)).toEqual(keep);
  });
  it("leaves account numbers, ABNs, phones, bills and amounts alone", () => {
    const keep = ["BSB/Acct ID No. 114-911 111222300", "ABN 12 123 456 782", "Phone 0412 345 678", "12 WATTLE ST 5800 1000 0000 001", "Total 1,234,567.89 100.00 200.00", "Account No./账号:100000000000001"];
    expect(maskTfn(keep)).toEqual(keep);
    expect(maskTfn(["TFN 123 456 789", "Total gross amount $100,000.00", "Period 01/07/2025 - 30/06/2026"]).slice(1)).toEqual(["Total gross amount $100,000.00", "Period 01/07/2025 - 30/06/2026"]);
  });
  it("reads an income statement", () => {
    expect(read(f.incomeStatement())).toMatchObject({ payer: "EXAMPLE PTY LTD", name: "Alex Sample", ready: true, gross: 100_000_00, withheld: 22_000_00, rfb: 2_000_00, resc: 0 });
  });
  it("reads a rates notice and refuses one whose charges do not add up", () => {
    expect(read(f.rates())).toMatchObject({ address: "12 WATTLE ST", period: { from: "2025-07-01", to: "2025-09-30" }, opening: 0, net: 500_00 });
    expect(read(f.rates({ opening: "0.70 CR", net: "499.30" })).opening).toBe(-70);
    expect(readDocument(f.rates({ net: "900.00" })).problem).toContain("对不上");
  });
  it("keeps body corporate arrears apart from this quarter's levies", () => {
    expect(read(f.levy())).toMatchObject({ unit: "7", levies: 700_00, arrears: 650_00, special: 0, total: 1_350_00 });
    expect(read(f.levy(true))).toMatchObject({ levies: 700_00, special: 3_000_00, total: 4_350_00 });
  });
  it("reads water, insurance and health statements", () => {
    expect(read(f.water)).toMatchObject({ address: "12 WATTLE STREET SAMPLEVILLE 4000", issued: "2025-10-10", current: 300_00 });
    expect(read(f.insurance())).toMatchObject({ issued: "2026-06-05", annual: 1_200_00, lastYear: 1_100_00 });
    expect(read(f.health)).toMatchObject({ name: "Alex Sample", fy: 2026, hospitalDays: 365, lines: [{ premium: 1_000_00, rebate: 200_00, code: 30 }, { code: 31 }] });
  });
  it("reads both depreciation methods and ignores the contents page and later tables", () => {
    expect(read(f.depreciation).rows).toEqual([
      { method: "DV", fy: 2025, from: "2025-03-01", div40: 320_00, div43: 1_000_00 },
      { method: "DV", fy: 2026, from: "2025-07-01", div40: 1_000_00, div43: 3_000_00 },
      { method: "PC", fy: 2026, from: "2025-07-01", div40: 600_00, div43: 3_000_00 },
    ]);
  });
  it("folds GST into its expense and treats a tenant's refund as income", () => {
    const s = read(f.agentSummary);
    expect(s.lines).toEqual([
      { label: "Residential Rent", amount: 30_000_00, category: "rent" },
      { label: "Cleaning", amount: 110_00, category: "cleaning" },
      { label: "Residential Management Fee", amount: 1_650_00, category: "agentFees" },
      { label: "Water Rates（租客补偿）", amount: 200_00, category: "otherRent" },
      { label: "Water Rates", amount: 800_00, category: "water" },
    ]);
  });
  it("reads a ledger: no owner payments, the fee from the summary, new assets flagged", () => {
    const s = read(f.agentLedger);
    expect(s.lines.map((l: any) => [l.category, l.amount, !!l.capital])).toEqual([
      ["rent", 500_00, false], ["repairs", 110_00, false], ["otherRent", 40_00, false], ["repairs", 440_00, true], ["water", 120_00, false], ["agentFees", 33_00, false],
    ]);
  });
  it("tells land tax and power from repairs, and says which rows it could only guess", () => {
    const s = read(f.agentLedgerWith([["Land Tax", "2,000.00"], ["Electricity account", "90.00"], ["Unblock drain", "180.00"], ["J Smith inv 4411", "250.00"], ["Replaced cooktop", "1,800.00"]], "4,870.00"));
    expect(s.lines.slice(5, 10).map((l: any) => [l.category, !!l.guessed])).toEqual([["landTax", false], ["sundry", false], ["repairs", false], ["repairs", true], ["repairs", true]]);
  });
  it("refuses an agent statement when a row is missing", () => {
    const broken = [f.agentLedger[0].filter((l) => !l.includes("leaking tap"))];
    expect(readDocument(broken).problem).toContain("合计对不上");
  });
  it("follows the running balance of a St.George loan", () => {
    const s = read(f.stGeorge);
    expect(s).toMatchObject({ account: "111222300", opening: 300_000_00, closing: 0, rate: 5.5 });
    expect(s.txns.map((t: any) => [t.type, t.amount])).toEqual([["interest", 1_500_00], ["repayment", 2_000_00], ["interest", 500_00], ["fee", 350_00], ["repayment", 300_350_00]]);
    const gap = [f.stGeorge[0].filter((l) => !l.startsWith("02 Aug"))];
    expect(readDocument(gap).problem).toContain("接不上");
  });
  it("calls money that leaves a loan a drawing, whatever the bank calls it", () => {
    expect(read(f.stGeorgeWithdrawal).txns.map((t: any) => [t.type, t.amount])).toContainEqual(["drawdown", 50_000_00]);
    const anz = [[...f.anz[0].slice(0, 8), "10 JAN TRANSFER TO 012345 10,000.00 blank 210,900.00DR", ...f.anz[0].slice(8)]];
    expect(read(anz).txns.map((t: any) => [t.date, t.type, t.amount])).toEqual([
      ["2025-12-20", "interest", 900_00], ["2026-01-10", "drawdown", 10_000_00], ["2026-01-20", "interest", 800_00], ["2026-02-05", "repayment", 201_700_00],
    ]);
  });
  it("does not call an overpayment handed back after the payout a drawing", () => {
    const anz = [f.anz[0].flatMap((l) => l === "05 FEB TRANSFER blank 201,700.00 0.00" ? ["05 FEB TRANSFER blank 208,700.00 7,000.00", "07 FEB REFUND 7,000.00 blank 0.00"] : [l])];
    expect(read(anz).txns.slice(-2).map((t: any) => [t.type, t.amount])).toEqual([["repayment", 208_700_00], ["other", 7_000_00]]);
    const stGeorge = [f.stGeorge[0].flatMap((l) => l.includes("+ 350.00 -") ? ["300,000.00 + $2,000.00 + 1,350.00 - 303,350.00 = 0.00"]
      : l === "20 Nov 2025 LOAN REPAYMENT 300,350.00 0.00" ? ["20 Nov 2025 LOAN REPAYMENT 301,350.00 1,000.00 CR", "21 Nov 2025 REFUND 1,000.00 0.00"] : [l])];
    expect(read(stGeorge).txns.slice(-2).map((t: any) => [t.type, t.amount])).toEqual([["repayment", 301_350_00], ["other", 1_000_00]]);
  });
  it("rolls the year over in an ANZ statement and reads the yearly summary", () => {
    const s = read(f.anz);
    expect(s.txns.map((t: any) => t.date)).toEqual(["2025-12-20", "2026-01-20", "2026-02-05"]);
    expect(s).toMatchObject({ statedInterest: { 2025: 8_000_00, 2026: 6_000_00 }, statedCharges: { 2025: 2_000_00 } });
  });
  it("reads Bank of China interest rows, penalty included", () => {
    const s = read(f.boc());
    expect(s).toMatchObject({ opening: 250_000_00, closing: 249_500_00, rate: 5.23 });
    expect(s.txns.filter((t: any) => t.type === "interest").map((t: any) => t.amount)).toEqual([1_000_00, 5]);
  });
  it("says so when there is no text, or the document is unknown", () => {
    expect(readDocument([[]]).problem).toContain("没有文字层");
    expect(readDocument([["A restaurant menu with many dishes", "and prices that mean nothing here"]]).problem).toContain("不认识");
  });
});
