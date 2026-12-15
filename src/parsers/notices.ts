import type {
  DepreciationSchedule, HealthStatement, IncomeStatement, InsuranceNotice, LevyNotice, RatesNotice, WaterBill,
} from "../model.ts";
import { tr } from "../i18n.ts";
import { auDate, cents, sum } from "../util.ts";
import { maybe, need } from "./find.ts";

const flat = (pages: string[][]) => pages.flat().join("\n");

export function parseIncomeStatement(pages: string[][]): IncomeStatement {
  const t = flat(pages);
  if ((t.match(/\(Financial year \d{4}-\d{2}\)/g) ?? []).length > 1) throw new Error(tr("一个文件里有多份收入证明，请分开保存", "This file holds more than one income statement. Save each one as its own file"));
  const p = t.match(/Period (\d{2}\/\d{2}\/\d{4}) - (\d{2}\/\d{2}\/\d{4})/);
  if (!p) throw new Error(tr("找不到 Period", "Could not find Period"));
  const amt = (re: RegExp) => cents(maybe(t, re) ?? "0");
  const rfbExempt = amt(/Reportable fringe benefits - Exempt employer \$([\d,.]+)/);
  return {
    kind: "incomeStatement",
    payer: need(t, /^(.+) \(Financial year \d{4}-\d{2}\)/m, tr("雇主", "the employer")),
    name: need(t, /^Name (.+)$/m, tr("姓名", "the name")),
    period: { from: auDate(p[1]), to: auDate(p[2]) },
    ready: /Status Tax ready/i.test(t),
    gross: cents(need(t, /Total gross amount \$([\d,.]+)/, "Total gross amount")),
    withheld: cents(need(t, /PAYGW amount \$([\d,.]+)/, "PAYGW amount")),
    rfb: amt(/Reportable fringe benefits - Taxable employer \$([\d,.]+)/) + rfbExempt, rfbExempt,
    resc: amt(/Reportable Employer Super Contribution \$([\d,.]+)/i),
  };
}

export function parseHealth(pages: string[][]): HealthStatement {
  const t = flat(pages);
  const lines = [...t.matchAll(/B ([A-Z]{3}) C \S+ J \$([\d,]+) K \$([\d,]+) L (\d{2})/g)].map((m) => ({
    insurer: m[1], premium: cents(m[2]), rebate: cents(m[3]), code: +m[4],
  }));
  if (!lines.length) throw new Error(tr("找不到保费明细 J/K/L", "Could not find the premium rows J/K/L"));
  return {
    kind: "healthStatement",
    name: need(t, /^(?:Mr|Mrs|Ms|Miss|Mx|Dr) (.+)$/m, tr("姓名", "the name")),
    fy: +need(t, /Private Health Insurance Statement 1 July \d{4} to 30 June (\d{4})/, tr("年度", "the income year")),
    hospitalDays: +need(t, /private patient hospital cover A (\d+)/, tr("医院险天数", "the days of hospital cover")),
    lines,
  };
}

export function parseRates(pages: string[][]): RatesNotice {
  const t = flat(pages);
  const p = t.match(/Period: (\d{1,2} \w{3} \d{4}) - (\d{1,2} \w{3} \d{4})/);
  if (!p) throw new Error(tr("找不到计费期", "Could not find the billing period"));
  const opening = cents(need(t, /^Opening Balance ([\d,.]+(?: CR)?)$/m, "Opening Balance"));
  const net = cents(need(t, /^Nett Amount Payable ([\d,.]+(?: CR)?)$/m, "Nett Amount Payable"));
  // Charges + opening balance must give the amount payable (rounding aside), or a figure was misread.
  const council = cents(need(t, /Council Rates & Charges ([\d,]+\.\d{2})$/m, "Council charges"));
  const state = cents(maybe(t, /State Government Charges ([\d,]+\.\d{2})$/m) ?? "0");
  if (Math.abs(council + state + opening - net) > 100) throw new Error(tr("费用合计和应付金额对不上", "The charges do not add up to the amount payable"));
  return {
    kind: "ratesNotice",
    address: need(t, /^Property Location (.+?)(?: \d{4} \d{4} \d{4} \d{3})?$/m, tr("物业地址", "the property address")),
    period: { from: auDate(p[1]), to: auDate(p[2]) },
    issued: auDate(need(t, /^Issue Date (\d{1,2} \w{3} \d{4})/m, "Issue Date")),
    bill: maybe(t, /Property Location .+? (\d{4} \d{4} \d{4} \d{3})$/m) ?? "",
    opening, net,
  };
}

export function parseLevy(pages: string[][]): LevyNotice {
  const t = flat(pages);
  const rows = [...t.matchAll(/^(.*(?:Fund|Levy).*?) (\d{2}\/\d{2}\/\d{2}) to (\d{2}\/\d{2}\/\d{2}) \S+ [\d,.]+ [\d,.]+ ([\d,.]+)$/gm)];
  if (!rows.length) throw new Error(tr("找不到 levy 明细", "Could not find the levy rows"));
  const isSpecial = (m: RegExpMatchArray) => /special/i.test(m[1]);
  const levies = sum(rows.filter((m) => !isSpecial(m)).map((m) => cents(m[4])));
  const special = sum(rows.filter(isSpecial).map((m) => cents(m[4])));
  const arrears = cents(maybe(t, /^ARREARS.* ([\d,.]+)$/m) ?? "0");
  const total = cents(need(t, /^Totals .* ([\d,.]+)$/m, "Totals"));
  if (levies + special + arrears !== total) throw new Error(tr("明细和 Totals 对不上", "The rows do not add up to Totals"));
  return {
    kind: "levyNotice",
    scheme: need(t, /^(.+ CTS \d+)$/m, tr("物业方案名", "the scheme name")),
    unit: maybe(t, /Unit No (\w+)/) ?? "",
    period: { from: rows.map((m) => auDate(m[2])).sort()[0], to: rows.map((m) => auDate(m[3])).sort().at(-1)! },
    levies, arrears, total, special,
  };
}

export function parseWater(pages: string[][]): WaterBill {
  const lines = pages.flat();
  const t = lines.join("\n");
  const p = t.match(/YOUR CHARGES for (\d{2}\/\d{2}\/\d{4}) ?- ?(\d{2}\/\d{2}\/\d{4})/);
  if (!p) throw new Error(tr("找不到计费期", "Could not find the billing period"));
  const at = lines.findIndex((l) => l.startsWith("Property Location:"));
  return {
    kind: "waterBill",
    address: at < 0 ? "" : lines.slice(at, at + 2).join(" ").replace("Property Location:", "").replace(/Average daily.*?\(litres\)/, "").trim(),
    period: { from: auDate(p[1]), to: auDate(p[2]) },
    issued: auDate(need(t, /Date issued (\d{2}\/\d{2}\/\d{4})/, "Date issued")),
    current: cents(need(t, /Your total charges .*\$([\d,.]+)$/m, tr("本期费用", "the charges for this period"))),
    total: cents(need(t, /Total due \$([\d,.]+)/i, "Total due")),
  };
}

export function parseInsurance(pages: string[][]): InsuranceNotice {
  const t = flat(pages);
  return {
    kind: "insuranceNotice",
    address: need(t, /^Address: (.+)$/m, tr("投保地址", "the insured address")),
    issued: auDate(need(t, /^(\d{1,2} [A-Z][a-z]+ \d{4})$/m, tr("出单日期", "the issue date"))),
    annual: cents(need(t, /Annual premium \$([\d,.]+)/, "Annual premium")),
    lastYear: cents(need(t, /Last year's premium\*? \$([\d,.]+)/, "Last year's premium")),
  };
}

export function parseDepreciation(pages: string[][]): DepreciationSchedule {
  const rows: DepreciationSchedule["rows"] = [];
  let method: "DV" | "PC" | null = null;
  for (const line of pages.flat()) {
    if (/Summary of Entitlements/.test(line) && !/\. \./.test(line)) method = /Prime/.test(line) ? "PC" : "DV";
    else if (/^\d+\. /.test(line)) method = null;
    // Year | from to | effective life | pool | TOTAL DIV 40 | CAPITAL WORKS | total | (not eligible) div 40 | cumulative
    const m = line.match(/^\d+\+? (\d{1,2}\/\d{1,2}\/\d{4}) to 30\/6\/(\d{4})\+?(?: \(\d+ days\))? ([\d,.]+) ([\d,.]+) ([\d,.]+) ([\d,.]+) ([\d,.]+) /);
    if (!m || !method) continue;
    const row = { method, fy: +m[2], from: auDate(m[1]), div40: cents(m[5]), div43: cents(m[6]) };
    if (Math.abs(row.div40 + row.div43 - cents(m[7])) > 2) throw new Error(tr(`${m[2]} 年的合计对不上`, `The total for ${m[2]} does not add up`));
    rows.push(row);
  }
  if (!rows.length) throw new Error(tr("找不到折旧年度表", "Could not find the yearly depreciation table"));
  return { kind: "depreciationSchedule", address: need(flat(pages), /^Property Address (.+)$/m, tr("物业地址", "the property address")), rows };
}
