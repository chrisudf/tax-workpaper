import { describe, expect, it } from "vitest";
import { aboutOf, compute, fillingSheet, newAddresses, toCsv } from "../src/engine/index.ts";
import { writeOff } from "../src/engine/assets.ts";
import { borrowingDeduction, loanYears, mergeTxns } from "../src/engine/loans.ts";
import { rollForward } from "../src/engine/roll.ts";
import { RULES } from "../src/engine/rules.ts";
import { helpRepayment, incomeTax, lito, medicareLevy, rebateAdjustment, tierOf } from "../src/engine/tax.ts";
import { newPerson, newProperty, newWorkpaper, type Doc, type LoanSetup, type TypedEntry, type WorkItem, type Workpaper } from "../src/model.ts";
import { readDocument } from "../src/parsers/index.ts";
import { fromTyped } from "../src/parsers/typed.ts";
import { addressKey, auDate, cents, matchAddress, uncovered } from "../src/util.ts";
import * as f from "./fixtures.ts";

const R26 = RULES[2026];
const R27 = RULES[2027];
let n = 0;
const doc = (pages: string[][], extra: Partial<Doc> = {}): Doc => {
  const r = readDocument(pages);
  if (!r.parsed) throw new Error(r.problem);
  n++;
  return { id: `d${n}`, name: `file${n}.pdf`, hash: `${n}`, pages: 1, ...r, ...extra };
};
function paper(docs: Doc[], edit: (w: Workpaper) => void = () => {}): Workpaper {
  const w = newWorkpaper();
  w.persons = [newPerson("a", "Alex Sample"), newPerson("b", "Blair Sample")];
  w.properties = [{ ...newProperty("h", w.persons), name: "Wattle", address: "12 Wattle Street, Sampleville QLD 4000", availableFrom: "2024-01-01", shares: { a: 50, b: 50 } }];
  w.docs = docs;
  edit(w);
  return w;
}
const keys = (w: Workpaper, level?: string) => compute(w).issues.filter((i) => !level || i.level === level).map((i) => i.key);
const settle = (w: Workpaper, key: string, note: string) => { w.settled[key] = { note, about: aboutOf(compute(w).issues.find((i) => i.key === key)!) }; };
const total = (w: Workpaper, c: string) => compute(w).properties[0].lines.filter((l) => l.category === c).reduce((a, l) => a + l.amount, 0);

describe("helpers", () => {
  it("reads Australian dates and amounts, and rejects nonsense", () => {
    expect(auDate("1/07/2025")).toBe("2025-07-01");
    expect(auDate("09 JULY 2025")).toBe("2025-07-09");
    expect(() => auDate("31/02/2025")).toThrow();
    expect(cents("$1,234.5")).toBe(123450);
    expect(cents("0.70 CR")).toBe(-70);
    expect(() => cents("12.345")).toThrow();
  });
  it("matches an address however the unit is written, and never the wrong unit", () => {
    expect(addressKey("U75 / 9 Banksia Place")).toEqual(addressKey("75/9 BANKSIA PL 4000"));
    const list = [{ address: "75/9 Banksia Pl" }, { address: "76/9 Banksia Pl" }];
    expect(matchAddress("EXAMPLE GARDENS 76 9 BANKSIA PLACE", list)).toBe(list[1]);
    expect(matchAddress("77/9 Banksia Pl", list)).toBeUndefined();
    expect(matchAddress("77/9 Banksia Pl", [list[0]])).toBeUndefined();
  });
  it("finds uncovered days", () => {
    const y = { from: "2025-07-01", to: "2026-06-30" };
    expect(uncovered(y, [{ from: "2025-10-01", to: "2026-07-10" }, { from: "2025-01-01", to: "2025-08-31" }])).toEqual([{ from: "2025-09-01", to: "2025-09-30" }]);
    expect(uncovered(y, [])).toEqual([y]);
  });
});

describe("tax", () => {
  it("matches the base amounts the ATO prints for each bracket", () => {
    expect([45_000, 135_000, 190_000].map((x) => incomeTax(x * 100, R26) / 100)).toEqual([4_288, 31_288, 51_638]);
    expect([45_000, 135_000, 190_000].map((x) => incomeTax(x * 100, R27) / 100)).toEqual([4_020, 31_020, 51_370]);
    expect(incomeTax(18_200_00, R26)).toBe(0);
  });
  it("applies the Medicare levy phase-in (ATO example: $29,000 pays $98.90)", () => {
    expect(medicareLevy(29_000_00, R26)).toBe(98_90);
    expect(medicareLevy(28_011_00, R26)).toBe(0);
    expect(medicareLevy(100_000_00, R26)).toBe(2_000_00);
  });
  it("tapers the low income offset", () => {
    expect([37_500, 45_000, 66_667].map((x) => lito(x * 100) / 100)).toEqual([700, 325, 0]);
  });
  it("repays a study loan at 15 and 17 cents in the dollar, capped at 10% of repayment income", () => {
    const of = (dollars: number, r = R26) => helpRepayment(dollars * 100, r);
    expect([67_000, 67_001, 100_000, 125_000, 150_000, 179_285, 179_286, 200_000].map((d) => of(d))).toEqual([0, 15, 4_950_00, 8_700_00, 12_950_00, 17_928_45, 17_928_60, 20_000_00]);
    // 2026-27: the ATO's table rounds the first band to $9,028; the Act gives $9,028.35.
    expect([69_528, 129_717, 186_050, 186_051].map((d) => of(d, R27))).toEqual([0, 9_028_35, 18_604_96, 18_605_10]);
  });
  it("lifts the family tiers by $1,500 per child after the first", () => {
    expect(tierOf(202_000_00, true, 0, R26)).toBe(0);
    expect(tierOf(204_000_00, true, 1, R26)).toBe(1);
    expect(tierOf(204_000_00, true, 3, R26)).toBe(0);
    expect(tierOf(158_000_01, false, 0, R26)).toBe(3);
  });
  it("uses the rate in force when the premium was paid", () => {
    const h = doc(f.health).parsed as any;
    // 1,000 x 24.288% + 400 x 24.118% - 280
    expect(rebateAdjustment(h, "under65", 0, R26)).toBe(59_35);
    expect(rebateAdjustment(h, "under65", 3, R26)).toBe(-280_00);
    expect(rebateAdjustment(h, "under65", 0, R27)).toBeNull();
  });
});

describe("loans", () => {
  const feb = () => doc(f.boc());
  const half = () => doc(f.boc({ from: "20260101", to: "20260630", rows: [
    "260118 260118 0066 0.00 -900.00 0.00 -250,000.00", "260218 260218 0066 0.00 -1,000.00 -0.05 -250,000.00", "260219 260219 0018 500.00 1,000.00 0.05 -249,500.00",
  ] }));
  it("does not count a transaction twice when statements overlap", () => {
    const [a, b] = [feb(), half()];
    expect(mergeTxns([a.parsed, b.parsed] as any)).toHaveLength(4);
    expect(loanYears(paper([a, b]), R26)[0].interest).toBe(1_900_05);
  });
  it("keeps two equal payments that one statement shows on one day", () => {
    const x = doc(f.boc({ rows: ["260219 260219 0018 500.00 0.00 0.00 -249,500.00", "260219 260219 0018 500.00 0.00 0.00 -249,000.00"] }));
    expect(mergeTxns([x.parsed, x.parsed] as any)).toHaveLength(2);
  });
  it("reports the months without a statement", () => {
    expect(loanYears(paper([half()]), R26)[0].missing).toEqual([{ from: "2025-07-01", to: "2025-12-31" }]);
  });
  it("uses the bank's year total once the loan is closed, and stops looking for statements", () => {
    const l = loanYears(paper([doc(f.anz)]), R26)[0];
    expect(l).toMatchObject({ interest: 6_000_00, interestSource: "stated", closed: "2026-02-05", payout: 201_700_00, missing: [{ from: "2025-07-01", to: "2025-12-08" }] });
  });
  it("spreads borrowing costs over five years by days, and finishes them when the loan is repaid", () => {
    const b = { total: 1_826_00, start: "2024-07-01", termYears: 30, claimed: 0 };
    expect(borrowingDeduction(b, undefined, { from: "2024-07-01", to: "2025-06-30" }).amount).toBe(365_00);
    expect(borrowingDeduction({ ...b, claimed: 365_00 }, undefined, R26.period).amount).toBe(365_00);
    expect(borrowingDeduction({ ...b, claimed: 365_00 }, "2025-12-01", R26.period).amount).toBe(1_461_00);
    expect(borrowingDeduction({ ...b, claimed: 365_00 }, "2025-06-01", R26.period).amount).toBe(0);
    expect(borrowingDeduction({ ...b, total: 90_00 }, undefined, R26.period).amount).toBe(0);
    expect(borrowingDeduction({ ...b, total: 90_00, start: "2025-08-01" }, undefined, R26.period).amount).toBe(90_00);
  });
  it("survives borrowing costs without a date or with part of a year in the term", () => {
    const b = { total: 2_000_00, start: "", termYears: 30, claimed: 0 };
    const w = paper([doc(f.boc())], (x) => { x.loans = { "Bank of China 100000000000001": { purpose: "property", propertyId: "h", deductiblePct: 100, borrowing: b } }; });
    expect(total(w, "borrowing")).toBe(0);
    expect(keys(w, "fix").some((k) => k.startsWith("h:borrowingdate"))).toBe(true);
    expect(borrowingDeduction({ ...b, start: "2025-07-01", termYears: 0.5 }, undefined, R26.period).amount).toBe(2_000_00);
    expect(borrowingDeduction({ ...b, start: "2024-02-29", termYears: 2.5 }, undefined, R26.period).amount).toBeGreaterThan(0);
    expect(borrowingDeduction({ ...b, start: "2025-07-01", claimed: 9_000_00 }, undefined, R26.period).amount).toBe(0);
  });
  it("counts nothing until the purpose is known, and flags refinancing for more than the old loan", () => {
    const old = doc(f.stGeorge);
    const next = doc(f.boc({ from: "20251120", to: "20260630", rows: ["251121 251121 0017 -350,000.00 0.00 0.00 -350,000.00", "251221 251221 0066 0.00 -1,500.00 0.00 -350,000.00"] }));
    const w = paper([old, next]);
    expect(total(w, "interest")).toBe(0);
    expect(keys(w, "fix")).toContain("loan:St.George 111222300");
    w.loans = { "St.George 111222300": { purpose: "property", propertyId: "h", deductiblePct: 100 }, "Bank of China 100000000000001": { purpose: "property", propertyId: "h", deductiblePct: 80 } };
    expect(total(w, "interest")).toBe(2_000_00 + 1_200_00);
    expect(total(w, "sundry")).toBe(350_00);
    const boc = "Bank of China 100000000000001";
    expect(keys(w, "fix")).toContain(`h:topup:${boc}`);
    expect(keys(w)).not.toContain("h:loanchain");
    // 350,000 drawn, 300,350 to pay out the old loan: 85.8% of it replaced the old loan.
    const use = (topUpUse: LoanSetup["topUpUse"], deductiblePct: number) => { Object.assign(w.loans[boc], { topUpUse, deductiblePct }); return keys(w).filter((k) => /:(topup|works)/.test(k)); };
    expect(use("works", 100)).toEqual([`h:works:${boc}`]);
    expect(use("debt", 100)).toEqual([`h:topupdebt:${boc}`]);
    expect(use("savings", 100)).toEqual([`h:topuppct:${boc}`]);
    expect(use("private", 100)).toEqual([`h:topuppct:${boc}`]);
    expect(use("private", 85.8)).toEqual([]);
    expect(use("mixed", 100)).toEqual([`h:topuppct:${boc}`, `h:works:${boc}`]);
    expect(use("mixed", 93)).toEqual([`h:works:${boc}`]);
    expect(use("other", 100)).toEqual([`h:topuppct:${boc}`, `h:topupother:${boc}`]);
    expect(use("other", 85.8)).toEqual([`h:topupother:${boc}`]);
    // The old loan was 20% private: 68.7% without the extra, 82.8% with all of it.
    w.loans["St.George 111222300"].deductiblePct = 80;
    expect(use("private", 85.8)).toEqual([`h:topuppct:${boc}`]);
    expect(use("private", 68.7)).toEqual([]);
    expect(use("works", 100)).toEqual([`h:topuppct:${boc}`, `h:works:${boc}`]);
    expect(use("works", 82.8)).toEqual([`h:works:${boc}`]);
  });
  it("leaves an overpayment the bank hands back out of the payout, so the extra borrowing is not understated", () => {
    const old = doc([f.stGeorge[0].flatMap((l) => l.includes("+ 350.00 -") ? ["300,000.00 + $2,000.00 + 20,350.00 - 322,350.00 = 0.00"]
      : l === "20 Nov 2025 LOAN REPAYMENT 300,350.00 0.00" ? ["20 Nov 2025 LOAN REPAYMENT 320,350.00 20,000.00 CR", "21 Nov 2025 REFUND 20,000.00 0.00"] : [l])]);
    const next = doc(f.boc({ from: "20251120", to: "20260630", rows: ["251121 251121 0017 -320,350.00 0.00 0.00 -320,350.00"] }));
    const set = { purpose: "property" as const, propertyId: "h", deductiblePct: 100 };
    const w = paper([old, next], (x) => { x.loans = { "St.George 111222300": set, "Bank of China 100000000000001": set }; });
    const c = compute(w);
    expect(c.loans.find((l) => l.lender === "St.George")).toMatchObject({ closed: "2025-11-20", payout: 300_350_00, refunded: 20_000_00 });
    const i = c.issues.find((x) => x.key.startsWith("h:topup:"))!;
    expect(i.title).toContain("$20,000.00");
    expect(i.detail).toContain("$300,350.00");
    // Still in credit at the end of the statement: not handed back yet, but not part of the payout either.
    (old.parsed as any).txns.pop();
    (old.parsed as any).closing = -20_000_00;
    expect(compute(w).loans.find((l) => l.lender === "St.George")).toMatchObject({ payout: 300_350_00, refunded: 20_000_00 });
  });
  it("asks where the money went when a loan is drawn on again, under any name", () => {
    const w = paper([doc(f.stGeorgeWithdrawal)], (x) => { x.loans = { "St.George 111222300": { purpose: "property", propertyId: "h", deductiblePct: 100 } }; });
    const i = compute(w).issues.find((x) => x.key.startsWith("h:redraw:"))!;
    expect(i).toMatchObject({ level: "check" });
    expect(i.title).toContain("$50,000.00");
    expect(compute(w).loans[0]).toMatchObject({ closed: "2025-11-20", payout: 350_350_00 });
  });
  it("flags the time between two loans when nothing covers it", () => {
    const w = paper([doc(f.stGeorge)], (x) => { x.loans = { "St.George 111222300": { purpose: "property", propertyId: "h", deductiblePct: 100 } }; });
    const i = compute(w).issues.find((x) => x.key === "h:loanchain");
    expect(i).toMatchObject({ level: "fix" });
    expect(i!.detail).toContain("21/11/2025 – 30/6/2026");
  });
});

describe("property", () => {
  it("claims net minus carried-over balance, and shows what paying late cost", () => {
    const w = paper([doc(f.rates()), doc(f.rates({ period: "1 Oct 2025 - 31 Dec 2025", issued: "1 Oct 2025", opening: "520.00", net: "1,020.00" }))]);
    const lines = compute(w).properties[0].lines;
    expect(lines.map((l) => [l.amount, l.status])).toEqual([[500_00, "verified"], [500_00, "verified"], [20_00, "review"]]);
    expect(keys(w, "fix")).toContain("h:gap:councilRates");
  });
  it("does not call an older balance a late fee when the quarter in between is missing", () => {
    const w = paper([doc(f.rates()), doc(f.rates({ period: "1 Jan 2026 - 31 Mar 2026", issued: "2 Jan 2026", opening: "560.00", net: "1,060.00" }))]);
    expect(total(w, "councilRates")).toBe(1_000_00);
    expect(keys(w, "check").some((k) => k.startsWith("h:arrears"))).toBe(true);
  });
  it("counts one bill once even when it comes as two files", () => {
    const w = paper([doc(f.rates()), doc(f.rates())]);
    expect(total(w, "councilRates")).toBe(500_00);
    expect(keys(w, "info").some((k) => k.startsWith("h:dup:"))).toBe(true);
  });
  it("does not count a bill the agent already paid", () => {
    const w = paper([doc(f.agentSummary), doc(f.water)]);
    expect(total(w, "water")).toBe(800_00);
    expect(keys(w, "check")).toContain("h:double:water");
  });
  it("refuses an agent statement for another period", () => {
    const pages = [f.agentSummary[0].map((l) => l.replace("1/07/2025 to 30/06/2026", "1/01/2025 to 31/12/2025"))];
    const w = paper([doc(pages)]);
    expect(total(w, "rent")).toBe(0);
    expect(keys(w, "fix").some((k) => k.startsWith("h:agentperiod"))).toBe(true);
  });
  it("reopens a settled gap when another bill goes missing, and keeps the old note", () => {
    const w = paper([doc(f.rates()), doc(f.rates({ period: "1 Oct 2025 - 31 Dec 2025" })), doc(f.rates({ period: "1 Jan 2026 - 31 Mar 2026" }))]);
    const gap = () => compute(w).issues.find((i) => i.key === "h:gap:councilRates")!;
    settle(w, "h:gap:councilRates", "第四期在路上");
    expect(gap().settled).toBe("第四期在路上");
    w.docs.shift();
    expect(gap()).toMatchObject({ before: "第四期在路上" });
    expect(gap().settled).toBeUndefined();
  });
  it("leaves a new asset out until it is classified, then applies the choice", () => {
    const d = doc(f.agentLedger);
    const w = paper([d], (x) => { x.properties[0].address = "7/9 Banksia Pl"; });
    const asset = compute(w).properties[0].assets[0];
    expect(asset).toMatchObject({ amount: 440_00, canImmediate: true, canPool: true });
    expect(total(w, "repairs")).toBe(110_00);
    const with_ = (c: any) => { w.properties[0].assetChoices = { [asset.key]: c }; return w; };
    expect(total(with_("pool"), "declineInValue")).toBe(82_50);
    expect(total(with_("immediate"), "declineInValue")).toBe(440_00);
    expect(total(with_("repair"), "repairs")).toBe(550_00);
    w.properties[0].shares = { a: 100, b: 0 };
    expect(total(with_("immediate"), "declineInValue")).toBe(0);
  });
  it("asks about a large or 'replaced' repair, and keeps a guessed category open until someone picks one", () => {
    const d = doc(f.agentLedgerWith([["Replaced cooktop", "1,800.00"], ["Land Tax", "2,000.00"], ["J Smith inv 4411", "250.00"], ["Repair roof after storm", "3,000.00"]], "7,600.00"));
    const w = paper([d], (x) => { x.properties[0].address = "7/9 Banksia Pl"; });
    const r = compute(w).properties[0];
    expect(r.assets.map((a) => a.label)).toEqual(["Install 5 electric smoke alarms", "Replaced cooktop", "Repair roof after storm"]);
    expect([total(w, "landTax"), total(w, "repairs")]).toEqual([2_000_00, 110_00 + 250_00]);
    expect(r.lines.find((l) => l.label === "J Smith inv 4411")).toMatchObject({ status: "review" });
    const guess = compute(w).issues.find((i) => i.key === "h:guessed")!;
    expect(guess.title).toContain("2 笔");
    const [cooktop, smith] = r.guessed;
    w.properties[0].lineCategory = { [smith.key]: "gardening" };
    w.properties[0].assetChoices = { [cooktop.key]: "repair" };
    expect(keys(w)).not.toContain("h:guessed");
    expect([total(w, "gardening"), total(w, "repairs")]).toEqual([250_00, 110_00 + 1_800_00]);
    expect(compute(w).properties[0].lines.find((l) => l.label === "J Smith inv 4411")).toMatchObject({ status: "verified" });
    // Told that the cooktop row is not a repair at all, there is nothing left to ask about it.
    w.properties[0].lineCategory[cooktop.key] = "sundry";
    expect(compute(w).properties[0].assets.map((a) => a.label)).not.toContain("Replaced cooktop");
  });
  it("reminds the owner of a newly let property about repairs to damage that was there at purchase", () => {
    const w = paper([doc(f.agentLedger)], (x) => { x.properties[0].address = "7/9 Banksia Pl"; });
    expect(keys(w)).not.toContain("h:initial");
    w.properties[0].availableFrom = "2024-09-01";
    expect(keys(w, "check")).toContain("h:initial");
  });
  it("writes an asset off year after year from nothing but its cost, start date and treatment", () => {
    const of = (a: any, fy: number) => { const w = writeOff({ method: "DV", ...a }, RULES[fy]?.period ?? { from: `${fy - 1}-07-01`, to: `${fy}-06-30` }); return [w.amount, w.left]; };
    const pool = { cost: 440_00, date: "2025-07-08", choice: "pool" };
    expect([of(pool, 2025), of(pool, 2026), of(pool, 2027), of(pool, 2028)]).toEqual([[0, 440_00], [82_50, 357_50], [134_06, 223_44], [83_79, 139_65]]);
    // 273 days from 1 October to 30 June, then full years until the cost is used up.
    const works = { cost: 10_000_00, date: "2025-10-01", choice: "capitalWorks" };
    expect([of(works, 2026)[0], of(works, 2027)[0], of(works, 2066)[0], of(works, 2067)]).toEqual([186_99, 250_00, 56_21, [0, 0]]);
    // A leap year counts 366 days over 365.
    expect(of(works, 2028)[0]).toBe(250_68);
    const life = { cost: 2_500_00, date: "2026-01-01", choice: "life", lifeYears: 10 };
    expect([of(life, 2026), of(life, 2027)]).toEqual([[247_95, 2_252_05], [450_41, 1_801_64]]);
    expect([of({ ...life, method: "PC" }, 2026)[0], of({ ...life, method: "PC" }, 2027)[0], of({ ...life, method: "PC" }, 2036)[0]]).toEqual([123_97, 250_00, 124_67]);
    expect(of({ ...life, lifeYears: undefined }, 2026)[0]).toBe(0);
  });
  it("keeps deducting last year's pool and building work, from the old statement or from the carried list", () => {
    const d = doc(f.agentLedger);
    const w = paper([d], (x) => { x.properties[0].address = "7/9 Banksia Pl"; });
    const key = compute(w).properties[0].assets[0].key;
    w.properties[0].assetChoices = { [key]: "pool" };
    w.fy = 2027;
    expect(total(w, "declineInValue")).toBe(134_06);
    w.properties[0].assetChoices = { [key]: "life" };
    expect(total(w, "declineInValue")).toBe(0);
    w.properties[0].assetDetails = { [key]: { lifeYears: 4 } };
    // $440 from 8 July 2025 at 200% / 4 years: $215.78 in the first year (358 days), then half of what is left.
    expect(total(w, "declineInValue")).toBe(112_11);
    w.docs = [];
    w.properties[0].carried = [{ id: "c1", label: "Smoke alarms", cost: 440_00, date: "2025-07-08", choice: "pool" }, { id: "c2", label: "Deck", cost: 10_000_00, choice: "capitalWorks" }];
    expect([total(w, "declineInValue"), total(w, "capitalWorks")]).toEqual([134_06, 0]);
    expect(keys(w, "fix")).toContain("h:carried:c2");
    w.properties[0].carried[1].date = "2025-10-01";
    expect(total(w, "capitalWorks")).toBe(250_00);
  });
  it("asks for the day and the effective life before depreciating a new asset", () => {
    const d = doc(f.agentLedgerWith([["Supply new split system air conditioner", "2,500.00"]], "3,050.00"));
    const w = paper([d], (x) => { x.properties[0].address = "7/9 Banksia Pl"; });
    const air = compute(w).properties[0].assets.find((a) => a.amount === 2_500_00)!;
    expect(air).toMatchObject({ canPool: false, date: "2025-07-10" });
    w.properties[0].assetChoices = { [air.key]: "life" };
    expect(keys(w, "fix")).toContain(`h:assetlife:${air.key}`);
    w.properties[0].assetDetails = { [air.key]: { lifeYears: 10 } };
    // 356 days from 10 July 2025.
    expect(total(w, "declineInValue")).toBe(Math.round((2_500_00 * 356 * 2) / 365 / 10));
    w.properties[0].depreciationMethod = "PC";
    expect(total(w, "declineInValue")).toBe(Math.round((2_500_00 * 356) / 365 / 10));
  });
  it("puts the low-value pool at its own label, at each owner's share, and keeps it out of the rental schedule", () => {
    const d = doc(f.agentLedger);
    const w = paper([d], (x) => { x.properties[0].address = "7/9 Banksia Pl"; x.properties[0].shares = { a: 60, b: 40 }; });
    w.properties[0].assetChoices = { [compute(w).properties[0].assets[0].key]: "pool" };
    const sheet = fillingSheet(compute(w));
    expect(sheet.filter((x) => x.field.startsWith("Low-value pool")).map((x) => [x.section, x.value])).toEqual([["Alex Sample · 抵扣", "49.50"], ["Blair Sample · 抵扣", "33.00"]]);
    expect(sheet.some((x) => x.field === "Deductions for decline in value")).toBe(false);
  });
  it("counts holding costs for the days the property was let, unless the rest of the year was before buying it", () => {
    const boc = "Bank of China 100000000000001";
    const w = paper([doc(f.rates()), doc(f.insurance()), doc(f.depreciation), doc(f.boc())], (x) => {
      x.properties[0].availableFrom = "2025-09-01";
      x.loans = { [boc]: { purpose: "property", propertyId: "h", deductiblePct: 100, borrowingNone: true } };
    });
    // Let for 303 of 365 days; the July to September rates notice covers 30 of them out of 92.
    const part = (x: number, days = 303, of = 365) => Math.round((x * days) / of);
    const all = () => ["councilRates", "insurance", "declineInValue", "capitalWorks", "interest"].map((c) => total(w, c));
    expect(keys(w, "fix")).toContain("h:partyear");
    expect(all()).toEqual([part(500_00, 30, 92), part(1_100_00), part(1_000_00), part(3_000_00), part(1_000_05)]);
    w.properties[0].partYear = "private";
    expect(all()[0]).toBe(part(500_00, 30, 92));
    expect(compute(w).issues.find((i) => i.key === "h:partyear")).toMatchObject({ level: "check" });
    expect(compute(w).properties[0].lines.find((l) => l.category === "interest")).toMatchObject({ status: "review" });
    w.properties[0].partYear = "notOwned";
    expect(all()).toEqual([500_00, 1_100_00, 1_000_00, 3_000_00, 1_000_05]);
    expect(keys(w)).not.toContain("h:partyear");
    // A report whose first year starts on the day the property was first let needs no further cut.
    w.properties[0].partYear = "private";
    w.docs[2] = doc([f.depreciation[0], f.depreciation[1].map((l) => l.replace("2 1/7/2025 to 30/6/2026 900.00", "2 1/9/2025 to 30/6/2026 (303 days) 900.00"))]);
    expect([total(w, "declineInValue"), total(w, "capitalWorks")]).toEqual([1_000_00, 3_000_00]);
  });
  it("does not count a bill again once the user says which agent row paid it", () => {
    const d = doc(f.agentLedgerWith([["BCC 4411", "500.00"]], "1,050.00"));
    const w = paper([d, doc(f.rates(), { propertyId: "h" })], (x) => { x.properties[0].address = "7/9 Banksia Pl"; });
    const [row] = compute(w).properties[0].guessed;
    w.properties[0].lineCategory = { [row.key]: "councilRates" };
    expect(total(w, "councilRates")).toBe(500_00);
    expect(keys(w)).toContain("h:double:councilRates");
  });
  it("stops depreciation when the property is sold, and leaves the pool alone", () => {
    const w = paper([doc(f.depreciation)], (x) => {
      Object.assign(x.properties[0], { availableFrom: "2024-01-01", availableTo: "2025-12-31", partYear: "notOwned", carried: [{ id: "c", label: "Alarm", cost: 440_00, date: "2025-07-08", choice: "pool" }] });
    });
    const part = (c: number) => Math.round((c * 184) / 365);
    expect([total(w, "capitalWorks"), total(w, "declineInValue")]).toEqual([part(3_000_00), part(1_000_00) + 82_50]);
  });
  it("takes last year's premium from a renewal notice sent in the last quarter", () => {
    expect(total(paper([doc(f.insurance())]), "insurance")).toBe(1_100_00);
    expect(total(paper([doc(f.insurance("5 August 2025"))]), "insurance")).toBe(1_200_00);
  });
  it("claims one insurance premium when two notices show the same payment", () => {
    const w = paper([doc(f.insurance()), doc(f.insurance("5 August 2025"))]);
    expect(total(w, "insurance")).toBe(1_200_00);
    expect(keys(w, "check").some((k) => k.startsWith("h:insurancedup"))).toBe(true);
  });
  it("keeps a special levy out until someone decides", () => {
    const w = paper([doc(f.levy(true))], (x) => { Object.assign(x.properties[0], { address: "7/12 Wattle St", strata: true }); });
    expect(total(w, "bodyCorporate")).toBe(700_00);
    expect(keys(w, "check").some((k) => k.startsWith("h:special"))).toBe(true);
  });
  it("asks a couple for the ownership instead of assuming half each", () => {
    const w = paper([], (x) => { x.properties = [newProperty("h", x.persons)]; });
    expect(w.properties[0].shares).toEqual({ a: 0, b: 0 });
    expect(keys(w, "fix")).toContain("h:shares");
  });
  it("uses the chosen depreciation method and leaves old levy arrears out", () => {
    const w = paper([doc(f.depreciation), doc(f.levy())], (x) => { Object.assign(x.properties[0], { address: "7/12 Wattle St", strata: true }); });
    expect(total(w, "declineInValue")).toBe(1_000_00);
    expect(total(w, "capitalWorks")).toBe(3_000_00);
    expect(total(w, "bodyCorporate")).toBe(700_00);
    expect(keys(w, "check").some((k) => k.startsWith("h:levyarrears"))).toBe(true);
  });
  it("splits the result by ownership and warns above 100%", () => {
    const w = paper([doc(f.agentSummary)], (x) => { x.properties[0].shares = { a: 30, b: 70 }; });
    const p = compute(w).properties[0];
    expect(p.net).toBe(30_200_00 - 2_560_00);
    expect(p.share).toEqual({ a: Math.round(p.net * 0.3), b: Math.round(p.net * 0.7) });
    w.properties[0].shares = { a: 60, b: 70 };
    expect(keys(w, "fix")).toContain("h:shares");
  });
  it("offers addresses it has not seen, once each", () => {
    const w = paper([doc(f.agentSummary), doc(f.water), doc(f.agentLedger)], (x) => { x.properties = []; });
    expect(newAddresses(w)).toEqual([{ address: "12 Wattle Street, Sampleville, QLD 4000", agent: true }, { address: "U7 / 9 Banksia Pl, Sampleville, QLD 4000", agent: true }]);
  });
});

describe("person", () => {
  const work = (w: Partial<WorkItem>): WorkItem => ({ id: "w", kind: "other", note: "", amount: 0, workPct: 100, ...w });
  const alone = (edit: (w: Workpaper) => void, docs = [doc(f.incomeStatement())]) => paper(docs, (w) => { w.persons = [newPerson("a", "SAMPLE Alex")]; w.properties = []; edit(w); });
  const me = (w: Workpaper) => compute(w).persons[0];

  it("works out a plain salary return", () => {
    const p = me(alone(() => {}));
    expect(p).toMatchObject({ taxable: 100_000_00, tax: 20_788_00, medicare: 2_000_00, withheld: 22_000_00, outcome: -788_00 });
  });
  it("takes the study loan repayment out of the refund, up to what is still owed", () => {
    const plain = me(alone(() => {})).outcome;
    const w = alone((x) => { x.persons[0].hasHelp = true; });
    // $100,000 taxable plus $2,000 of fringe benefits: 15% of the $35,000 above $67,000.
    expect(me(w)).toMatchObject({ help: 5_250_00, outcome: plain - 5_250_00 });
    expect(keys(w, "check")).toContain("a:help");
    w.persons[0].helpDebt = 1_200_00;
    expect(me(w)).toMatchObject({ help: 1_200_00, outcome: plain - 1_200_00 });
    expect(keys(w, "info")).toContain("a:help");
    const low = alone((x) => { x.persons[0].hasHelp = true; }, [doc(f.incomeStatement({ gross: "60,000.00" }))]);
    expect(me(low).help).toBe(0);
  });
  it("does not double up phone and internet with the fixed rate", () => {
    const w = alone((x) => { x.persons[0].work = [work({ kind: "wfh", hours: 1_000 }), work({ id: "p", kind: "phoneInternet", amount: 500_00 })]; });
    expect(me(w).taxable).toBe(100_000_00 - 700_00);
    expect(keys(w, "check")).toContain("a:wfhdouble:p");
  });
  it("depreciates equipment over $300 by days and stops at the end of its life", () => {
    const laptop = (date?: string, lifeYears?: number) => me(alone((x) => { x.persons[0].work = [work({ kind: "equipment", amount: 2_000_00, date, lifeYears, workPct: 50 })]; })).lines.filter((l) => l.section === "deduction")[0]?.amount ?? 0;
    expect(laptop()).toBe(0);
    expect(laptop("2025-07-01", 2)).toBe(500_00);
    expect(laptop("2026-06-30", 2)).toBe(Math.round(2_000_00 / 730 / 2));
    expect(laptop("2023-07-01", 2)).toBe(0);
  });
  it("gives the 2026-27 standard deduction, reduced by work claims but not by union fees", () => {
    const w = (items: WorkItem[]) => alone((x) => {
      x.fy = 2027; x.docs = [];
      x.persons[0].manualSalary = { gross: 100_000_00, withheld: 0, rfb: 0, resc: 0 };
      x.persons[0].work = items;
    });
    expect(me(w([])).taxable).toBe(99_000_00);
    expect(me(w([work({ amount: 400_00 })])).taxable).toBe(99_000_00);
    expect(me(w([work({ amount: 1_500_00 })])).taxable).toBe(98_500_00);
    expect(me(w([work({ kind: "union", amount: 500_00 })])).taxable).toBe(98_500_00);
  });
  it("adds back rental losses, super and fringe benefits for the surcharge", () => {
    const w = alone((x) => {
      x.persons[0].hospitalAllYear = false;
      x.persons[0].other = [{ id: "s", kind: "superDeduction", note: "", amount: 5_000_00, status: "estimate" }];
      x.properties = [{ ...newProperty("h", x.persons), address: "1 Test St", manual: [{ id: "m", category: "interest", amount: 10_000_00, status: "estimate", note: "" }] }];
    });
    expect(me(w)).toMatchObject({ taxable: 85_000_00, surchargeIncome: 102_000_00, tier: 1, mls: Math.round(87_000_00 * 0.01) });
  });
  it("charges both spouses the surcharge when one has no hospital cover", () => {
    const w = paper([], (x) => {
      x.properties = [];
      x.persons.forEach((p, i) => { p.manualSalary = { gross: 170_000_00, withheld: 0, rfb: 0, resc: 0 }; p.hospitalAllYear = i === 0; });
    });
    expect(compute(w).persons.map((p) => p.mls)).toEqual([2_550_00, 2_550_00]);
  });
  it("spares a spouse whose own income for the surcharge is $28,011 or less", () => {
    const w = paper([], (x) => {
      x.properties = [];
      x.persons.forEach((p, i) => { p.manualSalary = { gross: i ? 28_011_00 : 250_000_00, withheld: 0, rfb: 0, resc: 0 }; p.hospitalAllYear = false; });
    });
    // $278,011 together is tier 2: 1.25% for the one who earns it.
    expect(compute(w).persons.map((p) => p.mls)).toEqual([3_125_00, 0]);
    expect(keys(w, "info")).toContain("b:mlsspared");
    // Fringe benefits count towards the person's own income.
    w.persons[1].manualSalary!.rfb = 4_000_00;
    expect(compute(w).persons[1].mls).toBe(Math.round(32_011_00 * 0.0125));
    // A single parent has no spouse to lean on.
    w.persons = [w.persons[1]];
    w.dependants = 1;
    w.persons[0].manualSalary = { gross: 20_000_00, withheld: 0, rfb: 190_000_00, resc: 0 };
    expect(compute(w).persons[0].mls).toBe(Math.round(210_000_00 * 0.01));
  });
  it("keeps the final income statement when an early copy is uploaded too", () => {
    const w = alone(() => {}, [doc(f.incomeStatement({ ready: false, gross: "99,800.00" })), doc(f.incomeStatement())]);
    expect(me(w).taxable).toBe(100_000_00);
    expect(keys(w, "check").some((k) => k.startsWith("a:salarydup"))).toBe(true);
    expect(keys(w, "fix").some((k) => k.startsWith("a:ready"))).toBe(false);
  });
  it("adds back a loss on shares for the surcharge, and warns people over 65 about SAPTO", () => {
    const w = alone((x) => {
      x.persons[0].ageBand = "70plus";
      x.persons[0].other = [{ id: "d", kind: "debtDeductions", note: "", amount: 3_000_00, status: "estimate" }, { id: "v", kind: "dividendsUnfranked", note: "", amount: 1_000_00, status: "estimate" }];
    });
    expect(me(w)).toMatchObject({ taxable: 98_000_00, surchargeIncome: 102_000_00, tier: 1 });
    expect(keys(w, "check")).toContain("a:sapto");
  });
  it("leaves a statement out until its owner is known", () => {
    const w = alone((x) => { x.persons[0].name = "Casey"; });
    expect(me(w).taxable).toBe(0);
    expect(keys(w, "fix").some((k) => k.startsWith("doc:"))).toBe(true);
    w.docs[0].personId = "a";
    expect(me(w).taxable).toBe(100_000_00);
  });
  it("counts tax already taken out of interest, parental leave pay and government payments", () => {
    const w = alone((x) => {
      x.persons[0].other = [
        { id: "p", kind: "parentalLeave", note: "", amount: 18_000_00, status: "verified", withheld: 2_000_00 },
        { id: "i", kind: "interest", note: "", amount: 500_00, status: "verified", withheld: 235_00 },
        { id: "g", kind: "govAllowance", note: "", amount: 1_000_00, status: "estimate" },
        { id: "o", kind: "otherIncome", note: "", amount: 100_00, status: "estimate", withheld: 400_00 },
        { id: "d", kind: "donations", note: "", amount: 50_00, status: "estimate", withheld: 10_00 },
      ];
    });
    expect(me(w)).toMatchObject({ taxable: 119_550_00, withheld: 22_000_00 + 2_000_00 + 235_00 });
    const rows = fillingSheet(compute(w)).map((r) => [r.field, r.value]);
    expect(rows).toEqual(expect.arrayContaining([
      ["Salary, wages, allowances, tips, bonuses etc", "18000.00"], ["Salary, wages, allowances, tips, bonuses etc – Tax withheld", "2000.00"],
      ["Interest – Gross interest", "500.00"], ["Interest – TFN amounts withheld", "235.00"],
      ["Australian Government payments such as JobSeeker, Youth Allowance and Austudy", "1000.00"],
    ]));
    expect(rows.some(([field]) => field === "Other income – Tax withheld")).toBe(false);
    expect(keys(w, "fix")).toEqual(["a:withheld:o"]);
    expect(keys(w)).toEqual(expect.arrayContaining(["a:govoffset", "a:ppl"]));
  });
  it("lists the Medicare, income test and spouse answers that myTax asks for", () => {
    const exempt = f.incomeStatement().map((p) => p.map((l) => l.replace("Name Alex Sample", "Name Blair Sample").replace("Taxable employer $2,000.00", "Exempt employer $3,000.00")));
    const w = paper([doc(f.incomeStatement()), doc(exempt), doc(f.health)], (x) => {
      x.properties = []; x.dependants = 1;
      x.persons[1].other = [{ id: "s", kind: "superDeduction", note: "", amount: 5_000_00, status: "estimate" }, { id: "g", kind: "govAllowance", note: "", amount: 700_00, status: "estimate" }];
    });
    const rows = fillingSheet(compute(w));
    const of = (who: string, part: string) => Object.fromEntries(rows.filter((r) => r.section.startsWith(`${who} · ${part}`)).map((r) => [r.field.replace(/^.*(?=From employers)/, ""), r.value]));
    expect(of("Alex Sample", "Income tests")).toMatchObject({
      "From employers exempt from FBT under section 57A of the FBTAA 1986": "0.00", "From employers not exempt from FBT under section 57A of the FBTAA 1986": "2000.00",
      "Reportable employer superannuation contributions": "0.00", "Net rental property loss": "0.00", "Number of dependent children": "1",
    });
    expect(of("Alex Sample", "Spouse details")).toMatchObject({
      "Your spouse's taxable income": "95700.00", "From employers exempt from FBT under section 57A of the FBTAA 1986": "3000.00", "From employers not exempt from FBT under section 57A of the FBTAA 1986": "0.00",
      "Your spouse's reportable superannuation contributions": "5000.00", "Your spouse's Australian Government pensions and allowances": "700.00",
    });
    expect(of("Blair Sample", "Spouse details")["Your spouse's taxable income"]).toBe("100000.00");
    // Only Alex has a statement: the sheet does not answer for the family until Blair's cover is known.
    const family = "Were you and all your dependants covered by an appropriate level of private patient hospital cover from 1 July 2025 to 30 June 2026?";
    expect(of("Alex Sample", "Medicare")[family]).toBe("（没回答）");
    w.persons[1].hospitalAllYear = true;
    rows.splice(0, rows.length, ...fillingSheet(compute(w)));
    expect(of("Alex Sample", "Medicare")).toMatchObject({
      "Were you and all your dependants covered by an appropriate level of private patient hospital cover from 1 July 2025 to 30 June 2026?": "Yes",
      "Health insurer ID (B)": "ABC", "Benefit code (L)": "31", "Tax claim code": "C",
    });
    expect(rows.filter((r) => r.field.startsWith("Your premiums eligible")).map((r) => r.value)).toEqual(["1000.00", "400.00"]);
    // Blair says there was no cover: both are liable on all 365 days, and the sheet says so.
    w.persons[1].hospitalAllYear = false;
    const after = fillingSheet(compute(w)).filter((r) => r.section.startsWith("Blair Sample · Medicare")).map((r) => r.value);
    expect(after).toEqual(["No", "0"]);
    // Alone, nothing is asked about a spouse.
    expect(fillingSheet(compute(alone(() => {}))).some((r) => r.section.includes("Spouse details"))).toBe(false);
    expect(fillingSheet(compute(alone(() => {}))).find((r) => r.field === "Tax claim code")).toBeUndefined();
  });
  it("asks for ABN details once the box is ticked, and caps foreign tax at $1,000", () => {
    const w = alone((x) => { x.persons[0].hasAbnIncome = true; x.persons[0].other = [{ id: "f", kind: "foreignTax", note: "", amount: 3_000_00, status: "estimate" }]; });
    expect(keys(w, "fix")).toContain("a:abn:empty");
    expect(keys(w, "check")).toContain("a:fito");
    expect(me(w).credits).toBe(1_000_00);
  });
  it("limits a foreign tax offset above $1,000 the way the ATO's guide does", () => {
    // Example 16 of the 2026 guide: taxable income $31,130, of which $11,300 is foreign after its expenses; $3,400 of foreign tax.
    // The guide prints $2,198.80 using a Medicare levy threshold of $27,222; with $28,011 the levy is $78.90 lower.
    const anna = (tax: number) => alone((x) => {
      x.docs = [];
      x.persons[0].manualSalary = { gross: 22_000_00, withheld: 0, rfb: 0, resc: 0 };
      x.persons[0].work = [work({ amount: 2_000_00 })];
      x.persons[0].other = [
        { id: "i", kind: "foreignIncome", note: "", amount: 11_300_00, status: "estimate" }, { id: "t", kind: "foreignTax", note: "", amount: tax, status: "estimate" },
        { id: "d", kind: "debtDeductions", note: "", amount: 100_00, status: "estimate" }, { id: "g", kind: "donations", note: "", amount: 70_00, status: "estimate" },
      ];
    });
    const r = me(anna(3_400_00));
    expect(r.taxable).toBe(31_130_00);
    expect(r.tax + r.medicare).toBe(2_068_80 + 311_90);
    // The limit is $2,380.70 - $260.80 = $2,119.90. The low income offset of $700 comes off first, so only $1,680.70 is left to use it on.
    expect(r.credits).toBe(2_068_80 + 311_90 - 700_00);
    expect(fillingSheet(compute(anna(3_400_00))).find((x) => x.field === "Foreign income tax offset – Offset amount")).toMatchObject({ value: "2119.90", status: "estimate" });
    // Under the limit, what was paid is the offset; it is never more than the tax left to reduce.
    expect(me(anna(1_500_00)).credits).toBe(1_500_00);
    expect(fillingSheet(compute(anna(1_500_00))).find((x) => x.field === "Foreign income tax offset – Offset amount")?.value).toBe("1500.00");
    expect(me(anna(800_00)).credits).toBe(800_00);
    expect(keys(anna(800_00))).not.toContain("a:fito");
    const poor = anna(3_400_00);
    poor.persons[0].manualSalary!.gross = 2_000_00;
    expect(me(poor)).toMatchObject({ taxable: 11_130_00, tax: 0, credits: 0 });
  });
  it("groups unknown files, and asks again when another one arrives", () => {
    const menu = (id: string): Doc => ({ id, name: `${id}.pdf`, hash: id, pages: 1, ...readDocument([["A restaurant menu with many dishes and no tax in it"]]) });
    const w = alone((x) => { x.docs.push(menu("m1"), menu("m2")); });
    settle(w, "unread", "无关");
    expect(compute(w).issues.filter((i) => i.key.startsWith("unread"))).toHaveLength(1);
    expect(compute(w).issues.find((i) => i.key === "unread")!.settled).toBe("无关");
    w.docs.push(menu("m3"));
    expect(compute(w).issues.find((i) => i.key === "unread")).toMatchObject({ before: "无关" });
  });
  it("moves a settled issue to the end and keeps the note", () => {
    const w = alone((x) => { x.persons[0].hasAbnIncome = true; });
    settle(w, "a:abn:empty", "没有了");
    expect(compute(w).issues.at(-1)).toMatchObject({ key: "a:abn:empty", settled: "没有了" });
  });
});

describe("typed-in documents", () => {
  const typed = (id: string, e: TypedEntry, propertyId?: string): Doc => ({ id, name: `${id}.jpg`, hash: id, pages: 0, parsed: fromTyped(e), typed: e, ...(propertyId && { propertyId }) });
  it("refuses an entry that cannot be used", () => {
    const e: TypedEntry = { kind: "ratesNotice", from: "2025-07-01", to: "2025-09-30", amount: 500_00 };
    expect(fromTyped(e)).toMatchObject({ kind: "ratesNotice", period: { from: "2025-07-01", to: "2025-09-30" }, net: 500_00, opening: 0 });
    expect(() => fromTyped({ ...e, to: "2025-06-30" })).toThrow("结束日期");
    expect(() => fromTyped({ ...e, amount: 0 })).toThrow("金额");
    expect(() => fromTyped({ ...e, kind: "loanStatement" })).toThrow("银行");
    expect(() => fromTyped({ ...e, kind: "loanStatement", lender: "CBA", account: "1234", from: "2025-06-01" })).toThrow("6 月 30 日");
    expect(fromTyped({ ...e, kind: "waterBill" })).toMatchObject({ issued: "2025-09-30", current: 500_00 });
  });
  it("counts a typed bill as an estimate and still looks for the missing quarters and for duplicates", () => {
    const q1: TypedEntry = { kind: "ratesNotice", from: "2025-07-01", to: "2025-09-30", amount: 500_00 };
    const w = paper([typed("r1", q1, "h"), typed("r2", { ...q1, amount: 501_00 }, "h"), typed("l1", { ...q1, kind: "levyNotice", amount: 900_00 }, "h")]);
    const lines = compute(w).properties[0].lines;
    expect(lines.filter((l) => l.category === "councilRates")).toMatchObject([{ amount: 500_00, status: "estimate", source: "r1.jpg（手工录入）" }]);
    expect(total(w, "bodyCorporate")).toBe(900_00);
    expect(keys(w)).toEqual(expect.arrayContaining(["h:gap:councilRates", "h:dup:r2"]));
    expect(compute(w).issues.find((i) => i.key === "h:gap:councilRates")!.detail).toContain("2025");
    expect(fillingSheet(compute(w)).find((r) => r.field === "Council rates")).toMatchObject({ value: "500.00", status: "estimate" });
  });
  it("adds up typed loan statements for a bank it cannot read, and marks the interest as the user's figure", () => {
    const half = (from: string, to: string, amount: number, opening: number, closing: number): TypedEntry => ({ kind: "loanStatement", lender: "CBA", account: "1234", from, to, amount, opening, closing });
    const w = paper([typed("s1", half("2025-07-01", "2025-12-31", 9_000_00, 300_000_00, 298_000_00)), typed("s2", half("2026-01-01", "2026-06-30", 8_500_00, 298_000_00, 296_000_00))], (x) => {
      x.loans["CBA 1234"] = { purpose: "property", propertyId: "h", deductiblePct: 100, borrowingNone: true };
    });
    expect(compute(w).loans[0]).toMatchObject({ key: "CBA 1234", interest: 17_500_00, typed: true, missing: [] });
    expect(compute(w).properties[0].lines.filter((l) => l.category === "interest")).toMatchObject([{ amount: 17_500_00, status: "estimate" }]);
    w.docs.pop();
    expect(compute(w).loans[0].missing).toEqual([{ from: "2026-01-01", to: "2026-06-30" }]);
  });
  it("counts a typed loan statement only for days no other statement covers, and reads nothing into its balances", () => {
    const boc = "Bank of China 100000000000001";
    const entry: TypedEntry = { kind: "loanStatement", lender: "Bank of China", account: "100000000000001", from: "2026-02-01", to: "2026-02-28", amount: 9_000_00 };
    const w = paper([typed("scan", entry), doc(f.boc())], (x) => { x.loans[boc] = { purpose: "property", propertyId: "h", deductiblePct: 100, borrowingNone: true }; });
    const alone = compute(paper([doc(f.boc())])).loans[0].interest;
    expect(compute(w).loans[0]).toMatchObject({ key: boc, interest: alone, overlapping: ["scan.jpg"] });
    expect(keys(w, "check")).toContain(`h:loanoverlap:${boc}:scan.jpg`);
    // A later drawing is still asked about when the earlier, typed statement has no opening balance.
    const s = paper([typed("first", { ...entry, lender: "St.George", account: "111222300", from: "2025-06-01", to: "2025-06-30" }), doc(f.stGeorgeWithdrawal)]);
    expect(compute(s).loans[0].opened).toBeUndefined();
    expect(compute(s).loans[0].laterDraws).toHaveLength(1);
  });
});

describe("next year", () => {
  const work = (w: Partial<WorkItem>): WorkItem => ({ id: "w", kind: "other", note: "", amount: 0, workPct: 100, ...w });
  it("carries people, properties, unfinished assets and borrowing costs over, and clears this year's figures", () => {
    const w = paper([doc(f.agentLedger), doc(f.incomeStatement()), doc(f.depreciation), doc(f.boc()), doc(f.water), doc(f.rates({ period: "1 Apr 2026 - 30 Sep 2026" }))], (x) => {
      x.dependants = 1;
      x.properties[0].address = "7/9 Banksia Pl";
      x.properties[0].manual = [{ id: "m", category: "gardening", amount: 100_00, status: "estimate", note: "" }];
      x.properties[0].weeksRented = 52;
      Object.assign(x.persons[0], { hasHelp: true, helpDebt: 9_000_00, manualSalary: { gross: 1, withheld: 0, rfb: 0, resc: 0 } });
      x.persons[0].other = [{ id: "i", kind: "interest", note: "", amount: 10_00, status: "estimate" }];
      x.persons[0].work = [work({ id: "old", kind: "equipment", amount: 2_000_00, date: "2024-06-30", lifeYears: 2 }), work({ id: "new", kind: "equipment", amount: 2_000_00, date: "2025-08-01", lifeYears: 4 }), work({ id: "u", kind: "union", amount: 500_00 })];
    });
    const alarms = compute(w).properties[0].assets[0].key;
    w.properties[0].assetChoices = { [alarms]: "pool" };
    const loan = compute(w).loans[0];
    w.loans[loan.key] = { purpose: "property", propertyId: "h", deductiblePct: 100, borrowing: { total: 1_826_00, start: "2024-07-01", termYears: 30, claimed: 365_00 } };
    w.settled = { x: { note: "ok", about: "" } };
    const before = JSON.stringify(w);
    const n = rollForward(w);
    expect(JSON.stringify(w)).toBe(before);
    expect(n).toMatchObject({ fy: 2027, dependants: 1, settled: {} });
    // The loan statement and the depreciation report stay, and so does the rates notice that runs into the new year.
    expect(n.docs.map((d) => d.parsed!.kind).sort()).toEqual(["depreciationSchedule", "loanStatement", "ratesNotice"]);
    expect(n.persons[0]).toMatchObject({ name: "Alex Sample", hasHelp: true, other: [] });
    expect([n.persons[0].helpDebt, n.persons[0].manualSalary]).toEqual([undefined, undefined]);
    expect(n.persons[0].work.map((x) => x.id)).toEqual(["new"]);
    expect(n.properties[0]).toMatchObject({ address: "7/9 Banksia Pl", shares: { a: 50, b: 50 }, manual: [], assetChoices: {}, carried: [{ label: "Install 5 electric smoke alarms", cost: 440_00, date: "2025-07-08", choice: "pool" }] });
    expect(n.properties[0].weeksRented).toBeUndefined();
    // Borrowing costs: $365 a year on $1,826 over five years, so two years are now used up.
    expect(loan.closed).toBeUndefined();
    expect(n.loans[loan.key].borrowing!.claimed).toBe(730_00);
    // The pool is in its second year, and the borrowing costs in their third.
    const lines = compute(n).properties[0].lines;
    expect(lines.filter((l) => l.pool).map((l) => l.amount)).toEqual([134_06]);
    expect(lines.filter((l) => l.category === "borrowing").map((l) => l.amount)).toEqual([365_00]);
  });
  it("keeps a water bill issued in the new year for a period before it", () => {
    const entry: TypedEntry = { kind: "waterBill", from: "2026-04-01", to: "2026-06-20", issued: "2026-07-03", amount: 300_00 };
    const w = paper([{ id: "w", name: "w.jpg", hash: "w", pages: 0, parsed: fromTyped(entry), typed: entry, propertyId: "h" }]);
    expect(total(w, "water")).toBe(0);
    expect(total(rollForward(w), "water")).toBe(300_00);
  });
  it("drops what is finished: a property no longer let, an asset with nothing left, a year without rules", () => {
    const w = paper([], (x) => {
      x.properties[0].carried = [{ id: "c", label: "Old laptop desk", cost: 100_00, date: "2020-07-01", choice: "life", lifeYears: 2 }, { id: "d", label: "Deck", cost: 10_000_00, choice: "capitalWorks" }];
      x.properties.push({ ...newProperty("s", x.persons), address: "1 Sold St", availableTo: "2026-03-01" });
    });
    const n = rollForward(w);
    expect(n.properties.map((p) => p.id)).toEqual(["h"]);
    expect(n.properties[0].carried!.map((c) => c.id)).toEqual(["d"]);
    expect(() => rollForward(n)).toThrow("2028");
  });
  it("opens next year's ABN pool and deferred loss with this year's closing figures", () => {
    const w = paper([doc(f.incomeStatement())], (x) => {
      x.persons = [x.persons[0]]; x.properties = [];
      x.persons[0].hasAbnIncome = true;
      x.persons[0].abn = { activity: "Design", gstRegistered: false, income: [{ id: "i", client: "A", amount: 1_000_00, gst: false, via: "invoice", withheld: 0 }], expenses: [], poolOpening: 30_000_00, priorLoss: 0, instalments: 500_00, lossTest: "none", results: true };
    });
    const abn = compute(w).persons[0].abn!;
    const n = rollForward(w).persons[0].abn!;
    // $30,000 is above the instant write-off limit, so 30% comes off and $21,000 stays in the pool.
    expect(abn.poolClosing).toBe(21_000_00);
    expect(n).toEqual({ activity: "Design", gstRegistered: false, income: [], expenses: [], instalments: 0, poolOpening: abn.poolClosing, priorLoss: abn.deferred });
  });
});

describe("filling sheet", () => {
  it("shows the whole property's figures next to the ownership share", () => {
    const rows = fillingSheet(compute(paper([doc(f.agentSummary)])));
    const rent = rows.find((r) => r.section.startsWith("Alex") && r.field === "Rental income");
    expect(rent).toMatchObject({ value: "30000.00", status: "verified" });
    expect(rows.find((r) => r.field === "Your ownership percentage")!.value).toBe("50%");
  });
  it("defuses formulas that arrive through file names, and leaves numbers alone", () => {
    const csv = toCsv([{ section: "x", field: "=cmd()", label: '"q"', value: "-5.00", source: "@evil.pdf" }]);
    expect(csv).toContain(`"'=cmd()"`);
    expect(csv).toContain(`"'@evil.pdf"`);
    expect(csv).toContain(`"-5.00"`);
    expect(csv).toContain(`"""q"""`);
  });
});
