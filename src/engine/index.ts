import { nameOf, type Cents, type Doc, type Status, type Workpaper } from "../model.ts";
import { addressKey, daysIn, matchAddress, money, showDate } from "../util.ts";
import { RENTAL, RENTAL_ORDER } from "./categories.ts";
import { loanYears, type LoanYear } from "./loans.ts";
import { computePersons, personOf, type PersonResult } from "./person.ts";
import { computeProperty, propertyOf, type Issue, type Line, type PropertyResult } from "./property.ts";
import { RULES, type YearRules } from "./rules.ts";

export interface Result {
  rules: YearRules; loans: LoanYear[]; properties: PropertyResult[]; persons: PersonResult[]; dependants: number;
  /** Open first, then settled. `before` = the note on an earlier version of this issue; its facts have changed since. */
  issues: (Issue & { settled?: string; before?: string })[];
}

/** What a user agrees to when settling an issue. */
export const aboutOf = (i: Issue) => `${i.level}\n${i.title}\n${i.detail}`;

const LEVEL = { fix: 0, check: 1, info: 2 };
export function compute(wp: Workpaper): Result {
  const rules = RULES[wp.fy];
  if (!rules) throw new Error(`没有 ${wp.fy} 财年的规则`);
  const issues: Issue[] = [];
  const loans = loanYears(wp, rules);
  const assigned = (l: LoanYear) => l.setup.purpose === "private" || (l.setup.purpose === "property" && wp.properties.some((p) => p.id === l.setup.propertyId));
  for (const l of loans.filter((x) => !assigned(x)))
    issues.push({ key: `loan:${l.key}`, level: "fix", title: `贷款 ${l.key} 是买什么用的？`, detail: `本财年利息 ${money(l.interest)}，指明用途之前没有计入。判断标准是借来的钱花在哪里，不是拿什么做抵押。` });

  const properties = wp.properties.map((p) => {
    const { result, issues: found } = computeProperty(wp, p, loans, rules);
    issues.push(...found);
    return result;
  });
  for (const d of wp.docs) issues.push(...docIssues(wp, d));
  const unknown = wp.docs.filter((d) => d.unknown);
  if (unknown.length) issues.push({ key: "unread", level: "check", title: `${unknown.length} 个文件不认识，里面的数字没有计入`, detail: `${unknown.map((d) => d.name).join("、")}。和报税有关的，市政费、物业费、水费、贷款对账单可以在上传那一步点“手工录入”，别的在核对那一步的手动行里填。` });
  const { results: persons, issues: personal } = computePersons(wp, properties, rules);
  issues.push(...personal);
  if (rules.provisional.length) issues.push({ key: "provisional", level: "info", title: `${rules.label} 有数字还没公布`, detail: `${rules.provisional.join("；")}。` });
  const all: Result["issues"] = issues.map((i) => {
    const s = wp.settled[i.key];
    return { ...i, ...(s && (s.about === aboutOf(i) ? { settled: s.note } : { before: s.note })) };
  });
  return { rules, loans, properties, persons, dependants: wp.dependants, issues: all.sort((a, b) => +!!a.settled - +!!b.settled || LEVEL[a.level] - LEVEL[b.level]) };
}

function docIssues(wp: Workpaper, d: Doc): Issue[] {
  const x = d.parsed;
  if (!x) return d.problem && !d.unknown ? [{ key: `doc:${d.id}`, level: "check", title: `${d.name} 没有读进来`, detail: d.problem }] : [];
  if (x.kind === "incomeStatement" || x.kind === "healthStatement")
    return personOf(d, wp.persons) ? [] : [{ key: `doc:${d.id}`, level: "fix", title: `${d.name} 是谁的？`, detail: `文件上的名字是 ${x.name}，和填的名字对不上，没有计入。请在“核对”里选人。` }];
  if (x.kind === "loanStatement" || propertyOf(d, wp.properties)) return [];
  const where = "address" in x ? x.address : `${x.scheme} Unit ${x.unit}`;
  return [{ key: `doc:${d.id}`, level: "check", title: `${d.name} 属于哪处物业？`, detail: `文件上是 ${where || "（没有地址）"}，没有匹配到投资房，所以没有计入。自住房的账单可以直接删掉。` }];
}

/** Addresses printed on uploaded documents that no property matches yet. */
export function newAddresses(wp: Workpaper): { address: string; agent: boolean }[] {
  const found: { address: string; agent: boolean }[] = [];
  const rank = { agentStatement: 0, depreciationSchedule: 1, insuranceNotice: 2, ratesNotice: 3, waterBill: 4 } as Record<string, number>;
  const docs = wp.docs.filter((d) => d.parsed && d.parsed.kind in rank && !d.propertyId).sort((a, b) => rank[a.parsed!.kind] - rank[b.parsed!.kind]);
  for (const { parsed: x } of docs) {
    if (!x || !("address" in x) || !addressKey(x.address)) continue;
    if (!matchAddress(x.address, wp.properties) && !matchAddress(x.address, found)) found.push({ address: x.address, agent: x.kind === "agentStatement" });
  }
  return found;
}

export interface SheetRow { section: string; field: string; label: string; value: string; status?: Status; source: string }
/** Weekly rent makes dozens of rows; name the documents instead once the list stops being readable. */
const explain = (ls: Line[]) =>
  ls.length <= 6 ? ls.map((l) => `${l.label} ${money(l.amount)}`).join("；") : `${ls.length} 笔相加，来自 ${[...new Set(ls.map((l) => l.source))].join("、")}`;
const dollars = (c: Cents) => (c / 100).toFixed(2);

/** What to type into myTax, in the order of its screens. Rental figures are the whole property: myTax applies the ownership %. */
export function fillingSheet(r: Result): SheetRow[] {
  const rows: SheetRow[] = [];
  for (const p of r.persons) {
    const who = nameOf(p.person);
    for (const l of p.lines.filter((x) => x.section !== "deduction")) rows.push({ section: `${who} · 收入和抵免`, field: l.field, label: l.label, value: dollars(l.amount), status: l.status, source: l.source });
    for (const x of r.properties) {
      const q = x.property;
      const share = q.shares[p.person.id] ?? 0;
      if (!share) continue;
      const section = `${who} · Rent · ${q.name || q.address}`;
      const text = (field: string, label: string, value: string, source = "") => rows.push({ section, field, label, value, source });
      text("Property address", "地址", q.address);
      text("Date property first earned rental income", "首次可出租日期", q.availableFrom ? showDate(q.availableFrom) : "（没填）");
      text("Number of weeks property was rented this year", "本年出租周数", q.weeksRented === undefined ? "（没填）" : String(q.weeksRented));
      text("Your ownership percentage", "产权比例", `${share}%`, "下面都填整处物业的金额，myTax 会自己按比例算");
      for (const c of RENTAL_ORDER) {
        const ls = x.lines.filter((l) => l.category === c && !l.pool);
        if (!ls.length) continue;
        const status: Status = ls.some((l) => l.status === "estimate") ? "estimate" : ls.some((l) => l.status === "review") ? "review" : "verified";
        rows.push({ section, field: RENTAL[c].en, label: RENTAL[c].zh, value: dollars(ls.reduce((a, l) => a + l.amount, 0)), status, source: explain(ls) });
      }
    }
    for (const x of p.abn?.rows ?? []) rows.push({ ...x, section: `${who} · ${x.section}`, value: typeof x.value === "number" ? dollars(x.value) : x.value });
    if (p.instalments) rows.push({ section: `${who} · 收入和抵免`, field: "PAYG instalments（myTax 自动带入）", label: "已经按季度预缴的税", value: dollars(p.instalments), status: "estimate", source: "和 BAS 上的 T7 或 T9 核对" });
    for (const l of p.lines.filter((x) => x.section === "deduction")) rows.push({ section: `${who} · 抵扣`, field: l.field, label: l.label, value: dollars(l.amount), status: l.status, source: l.source });
    // An individual's low-value pool is not part of the rental schedule: each owner claims their own share at its own label.
    const pooled = r.properties.flatMap((x) => x.lines.filter((l) => l.pool).map((l) => ({ ...l, mine: Math.round((l.amount * (x.property.shares[p.person.id] ?? 0)) / 100) }))).filter((l) => l.mine);
    if (pooled.length) rows.push({ section: `${who} · 抵扣`, field: "Low-value pool deduction (relating to rental property)", label: "投资房的低值资产池（自己的份额）", value: dollars(pooled.reduce((a, l) => a + l.mine, 0)), status: "review", source: pooled.map((l) => `${l.label} ${money(l.mine)}`).join("；") });
    rows.push(...healthRows(r, p, who), ...incomeTestRows(r, p, who), ...spouseRows(r, p, who));
  }
  return rows;
}

const years = (r: Result) => `1 July ${r.rules.period.from.slice(0, 4)} to 30 June ${r.rules.period.to.slice(0, 4)}`;

/** Medicare levy surcharge and the private health insurance policy details, as myTax asks for them. */
function healthRows(r: Result, p: PersonResult, who: string): SheetRow[] {
  const section = `${who} · Medicare and private health insurance`;
  const rows: SheetRow[] = [];
  const text = (field: string, label: string, value: string, source = "") => rows.push({ section, field, label, value, source });
  const covered = p.uninsured === undefined ? "（没回答）" : p.uninsured ? "No" : "Yes";
  text(`Were you and all your dependants covered by an appropriate level of private patient hospital cover from ${years(r)}?`, "全家全年都有合格的医院险吗", covered, p.uninsured ? `家里有人 ${p.uninsured} 天没有医院险` : "");
  if (p.uninsured) {
    // Liable only on uncovered days, and only when income is over the threshold.
    const all = daysIn(r.rules.period);
    text("Number of days you do not have to pay the surcharge", "不用交附加税的天数", String(p.mls ? all - p.uninsured : all), p.mls ? `全年 ${all} 天减去没有医院险的 ${p.uninsured} 天。不能留空` : "收入没过门槛，全年都不用交。不能留空");
  }
  p.policies.forEach((x, i) => {
    const n = p.policies.length > 1 ? `第 ${i + 1} 行：` : "";
    text("Health insurer ID (B)", `${n}保险公司代码`, x.insurer, x.source);
    rows.push({ section, field: "Your premiums eligible for Australian Government rebate (J)", label: `${n}保费`, value: dollars(x.premium), status: "verified", source: x.source });
    rows.push({ section, field: "Your Australian Government rebate received (K)", label: `${n}已经拿到的 rebate`, value: dollars(x.rebate), status: "verified", source: x.source });
    text("Benefit code (L)", `${n}Benefit code`, String(x.code), x.source);
    text("Tax claim code", `${n}Tax claim code（要自己确认）`, r.persons.length > 1 ? "C" : r.dependants ? "B" : "A", "A 单身没孩子；B 单身带孩子；C 有配偶、各报各的那一份。会员号（C 栏）照税单抄");
  });
  return rows;
}

/** Income tests: mostly filled in by myTax from the rest of the return, listed here to compare. */
function incomeTestRows(r: Result, p: PersonResult, who: string): SheetRow[] {
  const section = `${who} · Income tests`;
  const t = p.tests;
  const money = (field: string, label: string, amount: Cents, source: string): SheetRow => ({ section, field, label, value: dollars(amount), status: "review", source });
  const rfb = "Total reportable fringe benefit amounts";
  return [
    money(`${rfb} – From employers exempt from FBT under section 57A of the FBTAA 1986`, "免 FBT 雇主（医院、慈善机构等）给的 fringe benefits", t.rfbExempt, "收入证明上的 Exempt employer"),
    money(`${rfb} – From employers not exempt from FBT under section 57A of the FBTAA 1986`, "其他雇主给的 fringe benefits", t.rfbOther, "收入证明上的 Taxable employer；手填的工资都算在这里"),
    money("Reportable employer superannuation contributions", "雇主额外交的 super（工资打包）", t.resc, "收入证明"),
    money("Net financial investment loss", "股票等金融投资的净亏损", t.investmentLoss, "投资贷款利息减去股息和海外收入，亏了才有"),
    money("Net rental property loss", "投资房净亏损（自己的份额）", t.rentalLoss, "各处投资房合计，亏了才有"),
    { section, field: "Number of dependent children", label: "受抚养的孩子", value: String(r.dependants), source: "" },
    { section, field: "Tax-free government pensions or benefits；Target foreign income；Child support you paid", label: "这三栏这个工具不收集", value: "自己填", source: "没有就填 0" },
  ];
}

/** Spouse details: the other person's figures, which myTax cannot fill in by itself. */
function spouseRows(r: Result, p: PersonResult, who: string): SheetRow[] {
  const s = r.persons.find((x) => x !== p);
  if (!s) return [];
  const section = `${who} · Spouse details（配偶：${nameOf(s.person)}）`;
  const t = s.tests;
  const money = (field: string, label: string, amount: Cents, source = ""): SheetRow => ({ section, field, label, value: dollars(amount), status: "review", source });
  const rfb = "Your spouse's total reportable fringe benefits amounts";
  return [
    money("Your spouse's taxable income", "配偶的应税收入", s.taxable, "配偶自己的申报定稿之后再填，两边要一致"),
    money(`${rfb} – From employers exempt from FBT under section 57A of the FBTAA 1986`, "配偶：免 FBT 雇主给的 fringe benefits", t.rfbExempt),
    money(`${rfb} – From employers not exempt from FBT under section 57A of the FBTAA 1986`, "配偶：其他雇主给的 fringe benefits", t.rfbOther),
    money("Your spouse's Australian Government pensions and allowances", "配偶领的应税政府补助", t.government, "第 4 步里填的政府津贴和养老金"),
    money("Your spouse's reportable superannuation contributions", "配偶的 reportable super", t.resc + t.superDeduction, "雇主额外交的加上自己税前补的"),
    money("Your spouse's net losses from financial investments and rental property", "配偶的投资净亏损", t.investmentLoss + t.rentalLoss, "金融投资和投资房的净亏损相加"),
    { section, field: "Trust income；family trust distribution tax；exempt pension income；other specified exempt payments；target foreign income；child support paid", label: "这几栏这个工具不收集", value: "自己填", source: "没有就填 0，不能留空。这里按整个财年都有配偶来算，年中才在一起或分开的，日期要自己填" },
  ];
}

/** Excel runs cells that start with = + - @, and file names come from outside. */
const cell = (s: string) => `"${(/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
const STATUS: Record<Status, string> = { verified: "有凭证", estimate: "手填/估算", review: "要确认" };
export const statusText = (s: Status) => STATUS[s];
export const toCsv = (rows: SheetRow[]) =>
  "﻿" + [["部分", "myTax 栏目", "说明", "填写", "状态", "来源"], ...rows.map((r) => [r.section, r.field, r.label, r.value, r.status ? STATUS[r.status] : "", r.source])].map((r) => r.map(cell).join(",")).join("\r\n");
