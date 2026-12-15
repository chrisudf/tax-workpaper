// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compute } from "../src/engine/index.ts";
import { newPerson, newProperty, newWorkpaper, type Doc, type Workpaper } from "../src/model.ts";
import { readDocument } from "../src/parsers/index.ts";
import { App } from "../src/ui/App.tsx";
import * as f from "./fixtures.ts";

/**
 * The engine tests cannot see a screen that throws while drawing, a button wired to nothing, or a step that loses what was
 * typed. These walk the six steps with a full workpaper in a simulated browser. They do not see layout or colours.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let n = 0;
const doc = (pages: string[][], extra: Partial<Doc> = {}): Doc => ({ id: `d${++n}`, name: `file${n}.pdf`, hash: `${n}`, pages: 1, ...readDocument(pages), ...extra });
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
