import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compute, fillingSheet, toCsv } from "../src/engine/index.ts";
import { rollForward } from "../src/engine/roll.ts";
import { inLang, setLang } from "../src/i18n.ts";
import { newAbn, newPerson, newProperty, newWorkpaper, type Doc, type Workpaper } from "../src/model.ts";
import { readDocument } from "../src/parsers/index.ts";
import { fromTyped } from "../src/parsers/typed.ts";
import * as f from "./fixtures.ts";

/**
 * Every other test reads the Chinese page. These run the same engine with the page in English and look for Chinese that
 * was left behind: a sentence nobody translated shows up here as a failure that quotes it.
 */
const han = /[一-鿿　-〿＀-￯]/;
/** Every string anywhere inside a value, with the path that leads to it. */
function strings(x: unknown, path = "", out: [string, string][] = []): [string, string][] {
  if (typeof x === "string") out.push([path, x]);
  else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) strings(v, `${path}.${k}`, out);
  return out;
}
const chinese = (x: unknown) => strings(x).filter(([, s]) => han.test(s)).map(([p, s]) => `${p}: ${s}`);

let n = 0;
const doc = (pages: string[][], extra: Partial<Doc> = {}): Doc => ({ id: `d${++n}`, name: `file${n}.pdf`, hash: `${n}`, pages: 1, ...readDocument(pages), ...extra });

/** A couple, one rental with an agent, a loan, bills, a depreciation report, typed-in rates, foreign income and paid parental leave. */
function household(): Workpaper {
  const w = newWorkpaper();
  w.dependants = 1;
  w.persons = [newPerson("p1", "Alex Sample"), newPerson("p2", "Blair Sample")];
  w.properties = [{ ...newProperty("h", w.persons), name: "Banksia", address: "7/9 Banksia Pl, Sampleville QLD 4000", strata: true, availableFrom: "2025-09-01", shares: { p1: 50, p2: 50 } }];
  const exempt = f.incomeStatement({ gross: "20,000.00" }).map((p) => p.map((l) => l.replace("Name Alex Sample", "Name Blair Sample").replace("Taxable employer $2,000.00", "Exempt employer $3,000.00")));
  const typed = { kind: "ratesNotice" as const, from: "2025-10-01", to: "2025-12-31", amount: 480_00 };
  w.docs = [
    doc(f.incomeStatement()), doc(exempt), doc(f.health), doc(f.boc()), doc(f.levy(true), { propertyId: "h" }), doc(f.depreciation, { propertyId: "h" }),
    doc(f.agentLedgerWith([["Supply new split system air conditioner", "2,500.00"], ["Sundry items", "80.00"]], "3,130.00")),
    doc([["A restaurant menu with many dishes and no tax in it"]]),
    { id: "t1", name: "rates-photo.jpg", hash: "t1", pages: 0, parsed: fromTyped(typed), typed, propertyId: "h" },
  ];
  w.persons[0].hasHelp = true;
  w.persons[0].helpDebt = 30_000_00;
  w.persons[0].work = [
    { id: "w1", kind: "wfh", note: "", amount: 0, workPct: 100, hours: 800 }, { id: "w2", kind: "car", note: "", amount: 1_200_00, workPct: 100 }, { id: "w4", kind: "laundry", note: "", amount: 200_00, workPct: 100 },
    { id: "w3", kind: "equipment", note: "Laptop", amount: 2_400_00, workPct: 80, date: "2025-08-01", lifeYears: 2 }, { id: "w5", kind: "selfEducation", note: "", amount: 900_00, workPct: 100 },
  ];
  w.persons[0].other = [
    { id: "o1", kind: "interest", note: "", amount: 300_00, status: "estimate", withheld: 10_00 },
    { id: "o2", kind: "foreignIncome", note: "US dividends", amount: 9_000_00, status: "estimate" }, { id: "o3", kind: "foreignTax", note: "", amount: 1_350_00, status: "estimate" },
    { id: "o5", kind: "debtDeductions", note: "", amount: 700_00, status: "estimate" }, { id: "o6", kind: "donations", note: "", amount: 100_00, status: "verified" },
  ];
  w.persons[1].other = [{ id: "o4", kind: "parentalLeave", note: "", amount: 12_000_00, status: "verified", withheld: 900_00 }, { id: "o7", kind: "govAllowance", note: "", amount: 2_000_00, status: "estimate" }];
  return w;
}

/** A property with almost nothing uploaded, part of the year private, an old asset and loans nobody has explained. */
function gaps(): Workpaper {
  const w = newWorkpaper();
  w.persons = [newPerson("p1", "Alex Sample")];
  w.properties = [
    { ...newProperty("a", w.persons), name: "Wattle", address: "12 Wattle Street, Sampleville QLD 4000", availableFrom: "2025-10-01", availableTo: "2026-03-31", partYear: "private", weeksRented: 20,
      manual: [{ id: "m1", category: "repairs", amount: 4_000_00, status: "estimate", note: "New fence" }, { id: "m2", category: "rent", amount: 9_000_00, status: "estimate", note: "" }],
      carried: [{ id: "c1", label: "Hot water system", cost: 1_800_00, date: "2024-08-01", choice: "life", lifeYears: 10 }, { id: "c2", label: "Blinds", cost: 600_00, choice: "pool" }] },
    { ...newProperty("b", w.persons), name: "", address: "", shares: { p1: 60 } },
  ];
  w.docs = [doc(f.rates()), doc(f.water), doc(f.insurance()), doc(f.stGeorge), doc(f.anz), doc(f.agentSummary), doc(f.incomeStatement({ ready: false })), { id: "x", name: "locked.pdf", hash: "x", pages: 0, parsed: null, problem: { zh: "这个 PDF 有密码", en: "This PDF has a password" } }];
  w.persons[0].hospitalAllYear = false;
  w.persons[0].manualSalary = { gross: 150_000_00, withheld: 40_000_00, rfb: 0, resc: 0 };
  return w;
}

/** A sole trader: personal services income from one main client, GST, a car, a home office, an asset and last year's loss. */
function contractor(fy: 2026 | 2027): Workpaper {
  const w = newWorkpaper();
  w.fy = fy;
  w.persons = [{
    ...newPerson("a", "Alex Sample"), hospitalAllYear: true, hasAbnIncome: true,
    abn: {
      ...newAbn(), activity: "Software contracting", gstRegistered: true, results: false, unrelated: false, employment: false, premises: false, priorLoss: 2_000_00, poolOpening: 5_000_00, instalments: 3_000_00,
      income: [
        { id: "i1", client: "Bigco Pty Ltd", amount: 99_000_00, gst: true, psi: true, via: "invoice", withheld: 0 }, { id: "i2", client: "Hire Co", amount: 20_000_00, gst: false, psi: true, via: "labourHire", withheld: 4_000_00 },
        { id: "i3", client: "", amount: 5_000_00, gst: false, via: "noAbn", withheld: 2_350_00 }, { id: "i4", client: "Shop sales", amount: 8_000_00, gst: true, psi: false, via: "voluntary", withheld: 500_00 },
      ],
      expenses: [
        { id: "e1", kind: "carKm", note: "", amount: 0, gst: false, businessPct: 100, km: 7_000 }, { id: "e2", kind: "homeHours", note: "", amount: 0, gst: false, businessPct: 100, hours: 900 },
        { id: "e3", kind: "asset", note: "Laptop", amount: 3_300_00, gst: true, businessPct: 90, date: "2025-09-01" }, { id: "e4", kind: "assetCar", note: "Ute", amount: 80_000_00, gst: true, businessPct: 70, date: "2025-10-01" },
        { id: "e5", kind: "associateSupport", note: "", amount: 10_000_00, gst: false, businessPct: 100 }, { id: "e6", kind: "rentPremises", note: "", amount: 12_000_00, gst: true, businessPct: 100 },
        { id: "e7", kind: "homeOccupancy", note: "", amount: 6_000_00, gst: false, businessPct: 15 }, { id: "e8", kind: "other", note: "", amount: 400_00, gst: false, businessPct: 100, part: "business" },
        { id: "e9", kind: "wages", note: "", amount: 30_000_00, gst: false, businessPct: 100 }, { id: "e10", kind: "carLogbook", note: "", amount: 4_000_00, gst: true, businessPct: 60 },
      ],
    },
  }];
  return w;
}
/** The same activity run at a loss, with every question still open. */
function loss(): Workpaper {
  const w = contractor(2026);
  const a = w.persons[0].abn!;
  Object.assign(a, { gstRegistered: undefined, results: undefined, unrelated: undefined, employment: undefined, premises: undefined, lossTest: "none" });
  a.income = [{ id: "i1", client: "Bigco Pty Ltd", amount: 20_000_00, gst: false, psi: false, via: "invoice", withheld: 0 }];
  w.persons[0].manualSalary = { gross: 60_000_00, withheld: 12_000_00, rfb: 0, resc: 0 };
  return w;
}

const papers: [string, () => Workpaper][] = [
  ["a couple with a rental", household], ["a property with gaps", gaps], ["a contractor, 2025–26", () => contractor(2026)], ["a contractor, 2026–27", () => contractor(2027)], ["a contractor at a loss", loss],
  ["an empty workpaper", newWorkpaper],
];

describe("the page in English", () => {
  beforeAll(() => setLang("en"));
  afterAll(() => setLang("zh"));

  for (const [name, make] of papers) {
    it(`leaves no Chinese in the result or the filling sheet: ${name}`, () => {
      const r = compute(make());
      // `about` is the Chinese wording on purpose (see aboutOf), and the rules keep both wordings side by side.
      const shown = { ...r, rules: null, issues: r.issues.map(({ about: _, ...i }) => i) };
      expect(chinese(shown)).toEqual([]);
      expect(chinese(fillingSheet(r))).toEqual([]);
      expect(toCsv(fillingSheet(r)).split("\r\n")[0]).toBe('﻿"Section","myTax field","Note","Enter","Status","Source"');
    });
  }

  it("says what is wrong with a file in English", () => {
    const broken = [f.rates({ period: "" }), f.levy().map((p) => p.filter((l) => !/Total/i.test(l))), f.stGeorge.map((p) => p.slice(0, 3)), f.agentLedger.map((p) => p.slice(0, 4)), [["nothing useful"]], f.rates({ net: "12.3" })];
    const problems = broken.map((pages) => readDocument(pages).problem).filter(Boolean);
    expect(problems.length).toBeGreaterThan(2);
    expect(chinese(problems)).toEqual([]);
  });

  it("carries a year forward without leaving Chinese in the new workpaper", () => {
    const w = contractor(2026);
    w.persons[0].abn!.results = true;
    const next = rollForward(w);
    expect(chinese(compute(next).issues.map(({ about: _, ...i }) => i))).toEqual([]);
  });
});

describe("switching language", () => {
  it("finds the same issues, in the same order, with the same fingerprint", () => {
    for (const [, make] of papers) {
      const w = make();
      const zh = inLang("zh", () => compute(w));
      const en = inLang("en", () => compute(w));
      expect(en.issues.map((i) => [i.key, i.level, i.about])).toEqual(zh.issues.map((i) => [i.key, i.level, i.about]));
      expect(en.persons.map((p) => p.outcome)).toEqual(zh.persons.map((p) => p.outcome));
      const figures = (rows: ReturnType<typeof fillingSheet>) => rows.map((x) => [x.status, x.value.replace(/[^\d.]/g, "")]);
      expect(figures(inLang("en", () => fillingSheet(en)))).toEqual(figures(inLang("zh", () => fillingSheet(zh))));
    }
  });

  it("keeps a note written in one language when the page is in the other", () => {
    const w = household();
    const open = compute(w).issues.find((i) => i.level !== "fix")!;
    w.settled[open.key] = { note: "和中介确认过", about: open.about };
    expect(inLang("en", () => compute(w)).issues.find((i) => i.key === open.key)?.settled).toBe("和中介确认过");

    const other = inLang("en", () => compute(w)).issues.find((i) => !i.settled)!;
    w.settled[other.key] = { note: "Checked with the agent", about: other.about };
    expect(compute(w).issues.find((i) => i.key === other.key)?.settled).toBe("Checked with the agent");
  });

  it("stores a file's problem in both languages", () => {
    const zh = inLang("zh", () => readDocument([["nothing useful"]]).problem);
    const en = inLang("en", () => readDocument([["nothing useful"]]).problem);
    expect(han.test(zh ?? "")).toBe(true);
    expect(en && !han.test(en)).toBe(true);
  });
});
