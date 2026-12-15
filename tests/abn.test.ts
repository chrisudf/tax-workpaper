import { describe, expect, it } from "vitest";
import { smallBusinessOffset } from "../src/engine/abn.ts";
import { compute, fillingSheet } from "../src/engine/index.ts";
import { newAbn, newPerson, newWorkpaper, type Abn, type AbnExpense, type AbnIncome, type Person } from "../src/model.ts";

// Cases named after a person follow the ATO's published examples, checked on ato.gov.au on 15 December 2026.
let n = 0;
const inc = (amount: number, x: Partial<AbnIncome> = {}): AbnIncome => ({ id: `i${++n}`, client: `Client ${n}`, amount: amount * 100, gst: false, psi: true, via: "invoice", withheld: 0, ...x });
const exp = (kind: AbnExpense["kind"], amount: number, x: Partial<AbnExpense> = {}): AbnExpense => ({ id: `e${++n}`, kind, note: "", amount: amount * 100, gst: false, businessPct: 100, ...x });
function run(abn: Partial<Abn>, person: Partial<Person> = {}, fy: 2026 | 2027 = 2026) {
  const w = newWorkpaper();
  w.fy = fy;
  w.persons = [{ ...newPerson("a", "Alex Sample"), hospitalAllYear: true, hasAbnIncome: true, abn: { ...newAbn(), gstRegistered: false, ...abn }, ...person }];
  const r = compute(w);
  const keys = (level?: string) => r.issues.filter((i) => !level || i.level === level).map((i) => i.key.replace("a:abn:", ""));
  return { w, r, p: r.persons[0], a: r.persons[0].abn!, keys, sheet: fillingSheet(r) };
}
const salary = (amount: number): Partial<Person> => ({ manualSalary: { gross: amount * 100, withheld: 0, rfb: 0, resc: 0 } });
const noTests: Partial<Abn> = { results: false, determination: false, unrelated: false, employment: false, premises: false };

describe("personal services income", () => {
  it("treats associated companies as one client (Binglei)", () => {
    const { a, keys } = run({ income: [inc(70_000, { client: "Bigco Pty Ltd" }), inc(30_000, { client: "BIGCO" })], results: false });
    expect(a).toMatchObject({ psi: "applies", topShare: 1 });
    expect(keys("info")).toContain("superowed");
  });
  it("applies the rules at exactly 80%, whatever the other tests say", () => {
    const at = (x: number) => run({ income: [inc(x), inc(100_000 - x)], results: false, unrelated: true, employment: true, premises: true }).a.psi;
    expect([at(80_000), at(79_999)]).toEqual(["applies", "business"]);
  });
  it("is a business when the results test is passed (Joe)", () => {
    const { a, keys } = run({ income: [inc(90_000)], results: true });
    expect(a.psi).toBe("business");
    expect(keys()).toContain("psievidence");
  });
  it("does not count clients from a labour hire firm as unrelated clients", () => {
    const { a, keys } = run({ ...noTests, unrelated: true, income: [inc(50_000), inc(50_000, { via: "labourHire" })] });
    expect(a.psi).toBe("unanswered");
    expect(keys("fix")).toContain("unrelated");
  });
  it("asks for whatever is missing and assumes the stricter result meanwhile", () => {
    const open = (x: Partial<Abn>) => { const { a, keys } = run(x); return [a.psi, ...keys("fix").filter((k) => ["psikind", "results", "clients", "othertests"].includes(k))]; };
    expect(open({ income: [inc(1_000, { psi: undefined })] })).toEqual(["unanswered", "psikind"]);
    expect(open({ income: [inc(1_000)] })).toEqual(["unanswered", "results"]);
    expect(open({ income: [inc(1_000), inc(9_000, { client: "" })], results: false })).toEqual(["unanswered", "clients"]);
    expect(open({ income: [inc(5_000), inc(5_000)], results: false })).toEqual(["unanswered", "othertests"]);
    expect(open({ income: [inc(5_000), inc(5_000)], ...noTests })).toEqual(["applies"]);
    expect(open({ income: [inc(5_000, { psi: false })] })).toEqual(["none"]);
  });
  it("drops home rent and pay for a relative's support work, but keeps principal work (Sarah, Julie)", () => {
    const expenses = [exp("homeOccupancy", 6_000), exp("associateSupport", 8_000), exp("associatePrincipal", 10_000), exp("insurance", 1_000)];
    const limited = run({ income: [inc(90_000)], results: false, expenses });
    expect(limited.a).toMatchObject({ psiNet: 79_000_00, businessNet: 0 });
    expect(limited.a.denied.map((d) => d.amount)).toEqual([6_000_00, 8_000_00]);
    expect(limited.sheet.find((r) => r.field === "Deductions for payments to associates for principal work")!.value).toBe("10000.00");
    expect(limited.sheet.find((r) => r.field === "Total amount of other deductions against PSI")!.value).toBe("1000.00");
    expect(run({ income: [inc(90_000)], results: true, expenses }).a.net).toBe(65_000_00);
  });
  it("keeps the two parts apart when only some income is PSI", () => {
    const base = { income: [inc(60_000), inc(40_000, { psi: false })], results: false } satisfies Partial<Abn>;
    expect(run({ ...base, expenses: [exp("other", 1_000)] }).keys("fix")).toContain("split");
    const { a, keys } = run({ ...base, expenses: [exp("other", 1_000, { part: "psi" }), exp("materials", 5_000, { part: "business" })] });
    expect(a).toMatchObject({ psiNet: 59_000_00, businessNet: 35_000_00, smallBusinessIncome: 35_000_00 });
    expect(keys("fix")).not.toContain("split");
  });
});

describe("GST", () => {
  it("takes GST out of income and costs when registered, and never for wages or interest", () => {
    const { a } = run({ gstRegistered: true, results: true, income: [inc(110_000, { gst: true })], expenses: [exp("other", 1_100, { gst: true, businessPct: 50 }), exp("interest", 1_100, { gst: true })] });
    expect(a).toMatchObject({ turnover: 100_000_00, gstCollected: 10_000_00, gstCredits: 50_00, net: 98_400_00 });
  });
  it("claims the full cost when not registered, and says when registration is overdue", () => {
    const at = (x: number) => run({ results: true, income: [inc(x, { gst: true })], expenses: [exp("other", 1_100, { gst: true })] });
    expect(at(50_000).a.net).toBe(48_900_00);
    expect(at(75_000).keys("fix")).toContain("gstneeded");
    expect(at(74_999).keys()).toContain("gstnear");
  });
});

describe("assets, cars and home", () => {
  const net = (expenses: AbnExpense[], x: Partial<Abn> = {}) => 100_000_00 - run({ results: true, income: [inc(100_000)], expenses, ...x }).a.net;
  it("writes off the business share of cheap assets at once (Fiona, Jack)", () => {
    expect(net([exp("asset", 6_800, { businessPct: 80, date: "2025-09-01" }), exp("asset", 700, { date: "2026-06-01" })])).toBe(6_140_00);
    expect(net([exp("asset", 4_500, { date: "2025-08-01" }), exp("asset", 19_000, { date: "2026-05-01" })])).toBe(23_500_00);
  });
  it("tests the full cost against the limit, then pools the business share (Daryl)", () => {
    // $40,000 at 40% puts $16,000 in the pool. The pool is under $20,000, so all of it is deducted.
    expect(net([exp("asset", 40_000, { businessPct: 40, date: "2025-10-01" })])).toBe(16_000_00);
    expect(net([exp("asset", 20_000, { date: "2025-10-01" })])).toBe(3_000_00);
    // 30% of the opening pool plus 15% of what was added.
    expect(net([exp("asset", 30_000, { date: "2025-10-01" })], { poolOpening: 10_000_00 })).toBe(7_500_00);
  });
  it("caps a car at the car limit, and leaves out assets from another year", () => {
    expect(net([exp("assetCar", 90_000, { date: "2025-10-01" })])).toBe(Math.round(69_674_00 * 0.15));
    const old = run({ results: true, income: [inc(100_000)], expenses: [exp("asset", 5_000, { date: "2025-06-30", id: "old" }), exp("asset", 5_000, { id: "undated" })] });
    expect(old.a.net).toBe(100_000_00);
    expect(old.keys("fix")).toEqual(expect.arrayContaining(["assetdate:old", "assetdate:undated"]));
  });
  it("pays 88 cents a km up to 5,000 km in 2025–26 and 91 cents the year after", () => {
    expect(net([exp("carKm", 0, { km: 6_000 })])).toBe(4_400_00);
    expect(100_000_00 - run({ results: true, income: [inc(100_000)], expenses: [exp("carKm", 0, { km: 1_000 })] }, {}, 2027).a.net).toBe(910_00);
  });
  it("does not add phone and power on top of the fixed home rate", () => {
    const { a, keys } = run({ results: true, income: [inc(100_000)], expenses: [exp("homeHours", 0, { hours: 1_000 }), exp("homeRunning", 900, { id: "net" })] });
    expect(100_000_00 - a.net).toBe(700_00);
    expect(keys("check")).toContain("homedouble:net");
  });
});

describe("double claims", () => {
  const base = { income: [inc(50_000)], results: true };
  const work = (kind: "wfh" | "phoneInternet", x: object): Partial<Person> => ({ work: [{ id: "w", kind, note: "", amount: 0, workPct: 100, ...x }] });
  it("sees the fixed home rate on one side and running costs on the other", () => {
    expect(run({ ...base, expenses: [exp("homeRunning", 900)] }, work("wfh", { hours: 1_000 })).keys("check")).toContain("runningboth");
    expect(run({ ...base, expenses: [exp("homeHours", 0, { hours: 500 })] }, work("phoneInternet", { amount: 900_00 })).keys("check")).toContain("runningboth");
    expect(run({ ...base, expenses: [exp("homeRunning", 900)] }).keys()).not.toContain("runningboth");
  });
  it("sees one car split over several rows", () => {
    const rows = (a: number, b: number) => run({ ...base, expenses: [exp("carKm", 0, { km: a }), exp("carKm", 0, { km: b })] }).keys("check");
    expect(rows(5_000, 5_000)).toContain("kmrows");
    expect(rows(2_000, 3_000)).not.toContain("kmrows");
  });
  it("points out income without GST when registered, and shows denied costs at the business share", () => {
    expect(run({ ...base, gstRegistered: true }).keys("check")).toContain("gstfree");
    expect(run({ income: [inc(50_000)], results: false, expenses: [exp("homeOccupancy", 30_000, { businessPct: 10 })] }).a.denied[0].amount).toBe(3_000_00);
  });
  it("still asks for receipts for union fees in 2026–27", () => {
    expect(run(base, { work: [{ id: "u", kind: "union", note: "", amount: 600_00, workPct: 100 }] }, 2027).r.issues.map((i) => i.key)).toContain("a:receipts");
  });
});

describe("losses", () => {
  const loss = (income: number, x: Partial<Abn> = {}, pay = 100_000) => run({ results: true, income: [inc(income)], expenses: [exp("other", 30_000)], ...x }, salary(pay));
  it("uses a loss against salary once business income reaches $20,000", () => {
    expect(loss(20_000).p.taxable).toBe(90_000_00);
    expect(loss(20_000).a.deferred).toBe(0);
  });
  it("defers a smaller activity's loss until one of the tests is met", () => {
    const open = loss(19_999);
    expect(open.p.taxable).toBe(100_000_00);
    expect(open.keys("fix")).toContain("losstest");
    expect(loss(19_999, { lossTest: "profit" }).a.deferred).toBe(0);
    expect(loss(19_999, { lossTest: "none" }).a.deferred).toBe(10_001_00);
  });
  it("defers every loss once other income reaches $250,000", () => {
    expect(loss(50_000, { expenses: [exp("other", 60_000)] }, 249_999).a.deferred).toBe(0);
    const rich = loss(50_000, { expenses: [exp("other", 60_000)] }, 250_000);
    expect(rich.p.taxable).toBe(250_000_00);
    expect(rich.sheet.find((r) => r.field === "Type of loss")!.value).toMatch(/^8/);
  });
  it("takes last year's deferred loss off this year's profit", () => {
    expect(run({ results: true, income: [inc(50_000)], priorLoss: 8_000_00 }).p.taxable).toBe(42_000_00);
  });
});

describe("tax on ABN income", () => {
  it("gives the small business offset to a business, not to PSI under the rules", () => {
    expect(run({ results: true, income: [inc(60_000)] }).p.smallBusiness).toBe(1_000_00);
    expect(run({ results: false, income: [inc(60_000)] }).p.smallBusiness).toBe(0);
    // A quarter of taxable income comes from the business: 16% of a quarter of the tax.
    expect(smallBusinessOffset(10_000_00, 40_000_00, 3_488_00)).toBe(139_52);
    expect(smallBusinessOffset(0, 40_000_00, 3_488_00)).toBe(0);
  });
  it("adds accounting fees back for the offset only", () => {
    const { a } = run({ results: true, income: [inc(30_000)], expenses: [exp("accounting", 500)] });
    expect(a).toMatchObject({ net: 29_500_00, smallBusinessIncome: 30_000_00 });
  });
  it("credits withheld tax and instalments, and works out the tax this income adds", () => {
    // 2025–26 on $60,000: tax 8,788 − LITO 100 − offset 1,000 + Medicare levy 1,200.
    const { p } = run({ results: true, income: [inc(60_000, { via: "noAbn", withheld: 2_000_00 })], instalments: 3_000_00 });
    expect(p.abnTax).toBe(p.tax - p.lito - 1_000_00 + p.medicare);
    expect(p.tax).toBe(8_788_00);
    expect(p.outcome).toBe(5_000_00 - p.abnTax);
  });
  it("leaves the salary side alone when the box is not ticked, and does not ask a sole trader for a salary", () => {
    const abn = { income: [inc(60_000)], results: true };
    const off = run(abn, { ...salary(80_000), hasAbnIncome: false });
    expect(off.p).toMatchObject({ taxable: 80_000_00, abnTax: 0, smallBusiness: 0 });
    expect(off.p.abn).toBeUndefined();
    expect(run(abn).r.issues.find((i) => i.key === "a:nosalary")!.level).toBe("info");
    expect(run(abn, salary(80_000)).r.issues.map((i) => i.key)).not.toContain("a:nosalary");
  });
  it("gives no standard deduction for business income in 2026–27", () => {
    expect(run({ results: true, income: [inc(60_000)] }, {}, 2027).p.taxable).toBe(60_000_00);
  });
  it("reports nothing rather than zeros when the form is empty", () => {
    const { w, keys, sheet } = run({});
    expect(keys("fix")).toContain("empty");
    expect(sheet.some((r) => r.section.includes("Business"))).toBe(false);
    delete w.persons[0].abn;
    expect(compute(w).persons[0].taxable).toBe(0);
  });
});
