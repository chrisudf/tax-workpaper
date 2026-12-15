// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compute } from "../src/engine/index.ts";
import { inLang } from "../src/i18n.ts";
import { newAbn, newPerson, newProperty, newWorkpaper, type Doc, type Workpaper } from "../src/model.ts";
import { readDocument } from "../src/parsers/index.ts";
import { App } from "../src/ui/App.tsx";
import * as f from "./fixtures.ts";

/**
 * The engine tests cannot see a screen that throws while drawing, a button wired to nothing, or a step that loses what was
 * typed. These walk the six steps with a full workpaper in a simulated browser. They do not see layout or colours.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let n = 0;
/** Read the way the page reads a dropped file: once in each language, so a problem can be shown in either. */
const doc = (pages: string[][], extra: Partial<Doc> = {}): Doc => {
  const zh = inLang("zh", () => readDocument(pages)), en = inLang("en", () => readDocument(pages));
  return { id: `d${++n}`, name: `file${n}.pdf`, hash: `${n}`, pages: 1, ...zh, ...(zh.problem && { problem: { zh: zh.problem, en: en.problem! } }), ...extra };
};
/** A couple with a salary each, a rental with an agent, a loan, bills, a depreciation report, and one file nobody can read. */
function household(): Workpaper {
  const w = newWorkpaper();
  w.persons = [newPerson("p1", "Alex Sample"), newPerson("p2", "Blair Sample")];
  w.properties = [{ ...newProperty("h", w.persons), name: "Banksia", address: "7/9 Banksia Pl, Sampleville QLD 4000", strata: true, availableFrom: "2024-01-01", shares: { p1: 50, p2: 50 } }];
  w.docs = [
    doc(f.incomeStatement()), doc(f.health), doc(f.agentLedger), doc(f.boc()), doc(f.levy(), { propertyId: "h" }), doc(f.depreciation, { propertyId: "h" }),
    doc([["A restaurant menu with many dishes and no tax in it"]]),
  ];
  w.persons[0].hasHelp = true;
  w.persons[0].work = [{ id: "w1", kind: "wfh", note: "", amount: 0, workPct: 100, hours: 800 }];
  w.persons[0].other = [{ id: "o1", kind: "interest", note: "", amount: 300_00, status: "estimate", withheld: 10_00 }];
  return w;
}

let root: Root;
let host: HTMLElement;
const text = () => host.textContent ?? "";
const buttons = () => [...host.querySelectorAll("button")];
const click = (label: string | RegExp) => {
  const b = buttons().find((x) => (typeof label === "string" ? x.textContent?.trim() === label : label.test(x.textContent ?? "")));
  if (!b) throw new Error(`没有按钮 ${label}；现有：${buttons().map((x) => x.textContent?.trim()).join(" | ")}`);
  return act(async () => { b.click(); });
};
const step = (title: string) => click(new RegExp(`^\\d${title}`));
async function load(w: Workpaper) {
  const input = host.querySelector<HTMLInputElement>('input[type="file"][accept=".json"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [new File([JSON.stringify(w)], "saved.taxwork.json", { type: "application/json" })] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => { await new Promise((ok) => setTimeout(ok, 0)); });
}

beforeEach(async () => {
  n = 0;
  // The simulated browser says it is en-US; these tests read the Chinese page unless they switch.
  localStorage.setItem("taxwork.lang", "zh");
  host = document.body.appendChild(document.createElement("div"));
  window.scrollTo = () => {};
  window.confirm = () => true;
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => {};
  root = createRoot(host);
  await act(async () => { root.render(<App />); });
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  vi.restoreAllMocks();
});

describe("the six steps", () => {
  it("starts empty and draws every step", async () => {
    for (const title of ["上传文件", "核对房产和贷款", "工作支出、ABN 和其他", "对账", "结果和填写表", "基本情况"]) {
      await step(title);
      expect(host.querySelector("h1")?.textContent).toBe(title);
    }
  });

  it("opens a saved workpaper and shows its figures on every step", async () => {
    const w = household();
    const r = compute(w);
    await load(w);
    expect(text()).toContain("进度已打开");
    expect(host.querySelector<HTMLInputElement>("section.card:nth-of-type(2) input")?.value).toBe("Alex Sample");

    await step("上传文件");
    expect(text()).toContain(`已收到 ${w.docs.length} 个文件`);
    expect(text()).toContain("没读出来");
    expect(buttons().some((b) => b.textContent === "手工录入")).toBe(true);

    await step("核对房产和贷款");
    expect(text()).toContain("Banksia");
    expect(text()).toContain(r.loans[0].key);

    await step("工作支出、ABN 和其他");
    expect(text()).toContain("其中已经扣的税");

    await step("对账");
    const open = r.issues.filter((i) => !i.settled);
    expect(host.querySelectorAll("ul.issues > li").length).toBe(open.length);
    expect(text()).toContain(open[0].title);

    await step("结果和填写表");
    expect(text()).toContain("myTax 填写表");
    expect(text()).toContain("Interest – TFN amounts withheld");
    expect(text()).toContain("Spouse details");
    expect(host.querySelectorAll("table.sheet tbody tr").length).toBeGreaterThan(30);
  });

  it("keeps what is typed when moving between steps, and recalculates", async () => {
    await load(household());
    await step("工作支出、ABN 和其他");
    const before = text().match(/应税收入 \$[\d,.]+/)![0];
    await click("加一项");
    await click("加一项");
    expect(host.querySelectorAll('input[aria-label="金额"]').length).toBeGreaterThanOrEqual(3);
    // Change the first other-income amount and leave the field: figures commit on blur.
    const amount = [...host.querySelectorAll<HTMLInputElement>('input[aria-label="金额"]')].at(-1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(amount, "5000");
      amount.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { amount.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    expect(text().match(/应税收入 \$[\d,.]+/)![0]).not.toBe(before);
    await step("基本情况");
    await step("工作支出、ABN 和其他");
    expect([...host.querySelectorAll<HTMLInputElement>('input[aria-label="金额"]')].at(-1)!.value).toBe("5,000.00");
  });

  it("offers to type in a file that was not read, and says what is missing", async () => {
    await load(household());
    await step("上传文件");
    await click("手工录入");
    expect(host.querySelector(".typed")).not.toBeNull();
    // Nothing typed yet: the form says what is missing and stays open.
    await click("用这些数字");
    expect(host.querySelector('.typed [role="alert"]')?.textContent).toContain("日期");
    await click("取消");
    expect(host.querySelector(".typed")).toBeNull();
  });

  it("settles an issue with a note and can reopen it", async () => {
    await load(household());
    await step("对账");
    const open = host.querySelectorAll("ul.issues:not(.done) > li").length;
    await click("写说明放过");
    const note = host.querySelector<HTMLInputElement>('input[aria-label="处理说明"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(note, "和中介确认过");
      note.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("标为已处理");
    expect(host.querySelectorAll("ul.issues:not(.done) > li").length).toBe(open - 1);
    expect(text()).toContain("处理说明：和中介确认过");
    await click("重新打开");
    expect(host.querySelectorAll("ul.issues:not(.done) > li").length).toBe(open);
  });

  it("rolls forward to the next year only when nothing must be fixed", async () => {
    const w = household();
    await load(w);
    await step("结果和填写表");
    const roll = () => buttons().find((b) => /^转到 .* 财年$/.test(b.textContent ?? ""))!;
    expect(roll().disabled).toBe(compute(w).issues.some((i) => i.level === "fix" && !i.settled));

    const clean = newWorkpaper();
    clean.persons = [newPerson("p1", "Alex Sample")];
    clean.docs = [doc(f.incomeStatement())];
    expect(compute(clean).issues.filter((i) => i.level === "fix")).toEqual([]);
    await load(clean);
    await step("结果和填写表");
    expect(roll().disabled).toBe(false);
    await act(async () => { roll().click(); });
    expect(host.querySelector(".brand span")?.textContent).toBe("2026–27 财年");
    expect(host.querySelector("h1")?.textContent).toBe("基本情况");
    await step("上传文件");
    expect(text()).not.toMatch(/已收到 \d+ 个文件/);
  });

  it("refuses a file that is not a workpaper and keeps the page", async () => {
    await load(household());
    await load({ nonsense: true } as unknown as Workpaper);
    expect(text()).toContain("打不开");
    await step("核对房产和贷款");
    expect(text()).toContain("Banksia");
  });
});

describe("two languages", () => {
  const han = /[一-鿿　-〿＀-￯]/;
  /** What a person sees or a screen reader says, leaving out the switch back to Chinese. */
  function shown(): string[] {
    const page = host.cloneNode(true) as HTMLElement;
    page.querySelector("button.lang")?.remove();
    const attrs = [...page.querySelectorAll("*")].flatMap((e) => ["aria-label", "placeholder", "title", "alt"].map((a) => e.getAttribute(a) ?? ""));
    return [page.textContent ?? "", ...attrs, document.title];
  }
  const leftovers = () => shown().flatMap((s) => s.match(new RegExp(`.{0,25}${han.source}+.{0,25}`, "g")) ?? []);
  /** The same household, with a sole trader in it so the ABN part of step 4 draws too. */
  function everything(): Workpaper {
    const w = household();
    w.persons[1] = { ...w.persons[1], hasAbnIncome: true, abn: { ...newAbn(), activity: "Design", gstRegistered: true, results: false, unrelated: false, employment: false, premises: false,
      income: [{ id: "i1", client: "Bigco Pty Ltd", amount: 90_000_00, gst: true, psi: true, via: "invoice", withheld: 0 }, { id: "i2", client: "Hire Co", amount: 9_000_00, gst: false, psi: true, via: "labourHire", withheld: 900_00 }],
      expenses: [{ id: "e1", kind: "homeHours", note: "", amount: 0, gst: false, businessPct: 100, hours: 600 }, { id: "e2", kind: "asset", note: "Laptop", amount: 3_300_00, gst: true, businessPct: 90, date: "2025-09-01" }] } };
    w.properties[0].manual = [{ id: "m1", category: "repairs", amount: 300_00, status: "estimate", note: "" }];
    return w;
  }

  it("draws every step in English with no Chinese left on the page", async () => {
    await load(everything());
    await click("English");
    expect(document.documentElement.lang).toBe("en-AU");
    expect(leftovers()).toEqual([]);

    await step("Upload documents");
    expect(host.querySelector("h1")?.textContent).toBe("Upload documents");
    await click("Type it in");
    await click("Use these figures");
    expect(host.querySelector('.typed [role="alert"]')?.textContent).toMatch(/date/i);
    expect(leftovers()).toEqual([]);
    await click("Cancel");

    for (const title of ["Properties and loans", "Work expenses, ABN and other"]) {
      await step(title);
      expect(host.querySelector("h1")?.textContent).toBe(title);
      expect(leftovers()).toEqual([]);
    }

    await step("Checks");
    expect(host.querySelectorAll("ul.issues > li").length).toBeGreaterThan(3);
    await click("Settle with a note");
    expect(leftovers()).toEqual([]);

    await step("Result and filling sheet");
    expect(text()).toContain("Spouse details");
    expect(host.querySelectorAll("table.sheet tbody tr").length).toBeGreaterThan(30);
    expect(leftovers()).toEqual([]);

    await step("Basics");
    expect(leftovers()).toEqual([]);
  });

  it("switches back, remembers the choice, and keeps settled notes across the switch", async () => {
    await load(household());
    await step("对账");
    const open = () => host.querySelectorAll("ul.issues:not(.done) > li").length;
    const before = open();
    await click("写说明放过");
    const note = host.querySelector<HTMLInputElement>('input[aria-label="处理说明"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(note, "和中介确认过");
      note.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("标为已处理");
    expect(open()).toBe(before - 1);

    await click("English");
    expect(localStorage.getItem("taxwork.lang")).toBe("en");
    expect(host.querySelector("h1")?.textContent).toBe("Checks");
    expect(open()).toBe(before - 1);
    expect(text()).toContain("Note: 和中介确认过");

    await click("中文");
    expect(localStorage.getItem("taxwork.lang")).toBe("zh");
    expect(document.documentElement.lang).toBe("zh-CN");
    expect(host.querySelector("h1")?.textContent).toBe("对账");
    expect(open()).toBe(before - 1);
  });
});
