import { inLang, lang, say, told, tr } from "../i18n.ts";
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
  /** `about` is what a user agrees to when settling the issue: see aboutOf. */
  issues: (Issue & { about: string; settled?: string; before?: string })[];
}

/**
 * What a user agrees to when settling an issue. Always taken from the Chinese wording, whatever language the page is in, so
 * a note written in one language still stands after switching, and workpapers saved before the page had two languages
 * keep their notes.
 */
export const aboutOf = (i: Issue) => `${i.level}\n${i.title}\n${i.detail}`;

const LEVEL = { fix: 0, check: 1, info: 2 };
export function compute(wp: Workpaper): Result {
  const now = gather(wp);
  const zh = lang() === "zh" ? now.issues : inLang("zh", () => gather(wp).issues);
  const all: Result["issues"] = now.issues.map((i, n) => {
    const about = aboutOf(zh[n]);
    const s = wp.settled[i.key];
    return { ...i, about, ...(s && (s.about === about ? { settled: s.note } : { before: s.note })) };
  });
  return { ...now, dependants: wp.dependants, issues: all.sort((a, b) => +!!a.settled - +!!b.settled || LEVEL[a.level] - LEVEL[b.level]) };
}

/** Everything in the page's language, before settled notes are matched up. */
function gather(wp: Workpaper) {
  const rules = RULES[wp.fy];
  if (!rules) throw new Error(tr(`没有 ${wp.fy} 财年的规则`, `There are no rules for the ${wp.fy} income year`));
  const issues: Issue[] = [];
  const loans = loanYears(wp, rules);
  const assigned = (l: LoanYear) => l.setup.purpose === "private" || (l.setup.purpose === "property" && wp.properties.some((p) => p.id === l.setup.propertyId));
  for (const l of loans.filter((x) => !assigned(x)))
    issues.push({ key: `loan:${l.key}`, level: "fix", title: tr(`贷款 ${l.key} 是买什么用的？`, `What was loan ${l.key} used for?`), detail: tr(`本财年利息 ${money(l.interest)}，指明用途之前没有计入。判断标准是借来的钱花在哪里，不是拿什么做抵押。`, `Interest this income year is ${money(l.interest)}. It is not counted until you say what the loan was for. What matters is what the borrowed money was spent on, not what secures the loan.`) });

  const properties = wp.properties.map((p) => {
    const { result, issues: found } = computeProperty(wp, p, loans, rules);
    issues.push(...found);
    return result;
  });
  for (const d of wp.docs) issues.push(...docIssues(wp, d));
  const unknown = wp.docs.filter((d) => d.unknown);
  if (unknown.length) issues.push({ key: "unread", level: "check", title: tr(`${unknown.length} 个文件不认识，里面的数字没有计入`, unknown.length === 1 ? "1 file was not recognised, so its figures are not counted" : `${unknown.length} files were not recognised, so their figures are not counted`), detail: tr(`${unknown.map((d) => d.name).join("、")}。和报税有关的，市政费、物业费、水费、贷款对账单可以在上传那一步点“手工录入”，别的在核对那一步的手动行里填。`, `${unknown.map((d) => d.name).join(", ")}. If one matters for tax: council rates, body corporate fees, water charges and loan statements can be entered with "Type it in" in the "Upload documents" step; anything else goes in the manual rows in the "Properties and loans" step.`) });
  const { results: persons, issues: personal } = computePersons(wp, properties, rules);
  issues.push(...personal);
  if (rules.provisional.length) issues.push({ key: "provisional", level: "info", title: tr(`${rules.label} 有数字还没公布`, `Some ${rules.label} figures are not published yet`), detail: tr(`${rules.provisional.map(say).join("；")}。`, `${rules.provisional.map(say).join("; ")}.`) });
  return { rules, loans, properties, persons, issues };
}

function docIssues(wp: Workpaper, d: Doc): Issue[] {
  const x = d.parsed;
  if (!x) return d.problem && !d.unknown ? [{ key: `doc:${d.id}`, level: "check", title: tr(`${d.name} 没有读进来`, `${d.name} could not be read`), detail: told(d.problem) }] : [];
  if (x.kind === "incomeStatement" || x.kind === "healthStatement")
    return personOf(d, wp.persons) ? [] : [{ key: `doc:${d.id}`, level: "fix", title: tr(`${d.name} 是谁的？`, `Whose is ${d.name}?`), detail: tr(`文件上的名字是 ${x.name}，和填的名字对不上，没有计入。请在“核对”里选人。`, `The name on the file is ${x.name}, which does not match either name you entered, so it is not counted. Pick the person in the "Properties and loans" step.`) }];
  if (x.kind === "loanStatement" || propertyOf(d, wp.properties)) return [];
  const where = "address" in x ? x.address : `${x.scheme} Unit ${x.unit}`;
  return [{ key: `doc:${d.id}`, level: "check", title: tr(`${d.name} 属于哪处物业？`, `Which property is ${d.name} for?`), detail: tr(`文件上是 ${where || "（没有地址）"}，没有匹配到投资房，所以没有计入。自住房的账单可以直接删掉。`, `The file says ${where || "(no address)"}, which matches no rental property, so it is not counted. If it is a bill for your own home, just delete it.`) }];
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
  ls.length <= 6 ? ls.map((l) => `${l.label} ${money(l.amount)}`).join(tr("；", "; ")) : tr(`${ls.length} 笔相加，来自 ${[...new Set(ls.map((l) => l.source))].join("、")}`, `${ls.length} amounts added up, from ${[...new Set(ls.map((l) => l.source))].join(", ")}`);
const dollars = (c: Cents) => (c / 100).toFixed(2);

/** What to type into myTax, in the order of its screens. Rental figures are the whole property: myTax applies the ownership %. */
export function fillingSheet(r: Result): SheetRow[] {
  const rows: SheetRow[] = [];
  const blank = tr("（没填）", "(not entered)");
  for (const p of r.persons) {
    const who = nameOf(p.person);
    const income = `${who} · ${tr("收入和抵免", "Income and offsets")}`;
    const deductions = `${who} · ${tr("抵扣", "Deductions")}`;
    for (const l of p.lines.filter((x) => x.section !== "deduction")) rows.push({ section: income, field: l.field, label: l.label, value: dollars(l.amount), status: l.status, source: l.source });
    for (const x of r.properties) {
      const q = x.property;
      const share = q.shares[p.person.id] ?? 0;
      if (!share) continue;
      const section = `${who} · Rent · ${q.name || q.address}`;
      const text = (field: string, label: string, value: string, source = "") => rows.push({ section, field, label, value, source });
      text("Property address", tr("地址", "Address"), q.address);
      text("Date property first earned rental income", tr("首次可出租日期", "First available for rent"), q.availableFrom ? showDate(q.availableFrom) : blank);
      text("Number of weeks property was rented this year", tr("本年出租周数", "Weeks rented this year"), q.weeksRented === undefined ? blank : String(q.weeksRented));
      text("Your ownership percentage", tr("产权比例", "Ownership share"), `${share}%`, tr("下面都填整处物业的金额，myTax 会自己按比例算", "Enter the amounts below for the whole property; myTax works out your share"));
      for (const c of RENTAL_ORDER) {
        const ls = x.lines.filter((l) => l.category === c && !l.pool);
        if (!ls.length) continue;
        const status: Status = ls.some((l) => l.status === "estimate") ? "estimate" : ls.some((l) => l.status === "review") ? "review" : "verified";
        rows.push({ section, field: RENTAL[c].en, label: tr(RENTAL[c].zh, ""), value: dollars(ls.reduce((a, l) => a + l.amount, 0)), status, source: explain(ls) });
      }
    }
    for (const x of p.abn?.rows ?? []) rows.push({ ...x, section: `${who} · ${x.section}`, value: typeof x.value === "number" ? dollars(x.value) : x.value });
    if (p.instalments) rows.push({ section: income, field: tr("PAYG instalments（myTax 自动带入）", "PAYG instalments (pre-filled by myTax)"), label: tr("已经按季度预缴的税", "Tax already paid in quarterly instalments"), value: dollars(p.instalments), status: "estimate", source: tr("和 BAS 上的 T7 或 T9 核对", "Check against T7 or T9 on your BAS") });
    for (const l of p.lines.filter((x) => x.section === "deduction")) rows.push({ section: deductions, field: l.field, label: l.label, value: dollars(l.amount), status: l.status, source: l.source });
    // An individual's low-value pool is not part of the rental schedule: each owner claims their own share at its own label.
    const pooled = r.properties.flatMap((x) => x.lines.filter((l) => l.pool).map((l) => ({ ...l, mine: Math.round((l.amount * (x.property.shares[p.person.id] ?? 0)) / 100) }))).filter((l) => l.mine);
    if (pooled.length) rows.push({ section: deductions, field: "Low-value pool deduction (relating to rental property)", label: tr("投资房的低值资产池（自己的份额）", "Rental property low-value pool (your share)"), value: dollars(pooled.reduce((a, l) => a + l.mine, 0)), status: "review", source: pooled.map((l) => `${l.label} ${money(l.mine)}`).join(tr("；", "; ")) });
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
  const covered = p.uninsured === undefined ? tr("（没回答）", "(not answered)") : p.uninsured ? "No" : "Yes";
  text(`Were you and all your dependants covered by an appropriate level of private patient hospital cover from ${years(r)}?`, tr("全家全年都有合格的医院险吗", "Did the whole family have suitable hospital cover all year"), covered, p.uninsured ? tr(`家里有人 ${p.uninsured} 天没有医院险`, `Someone in the family had no hospital cover for ${p.uninsured} days`) : "");
  if (p.uninsured) {
    // Liable only on uncovered days, and only when income is over the threshold.
    const all = daysIn(r.rules.period);
    text("Number of days you do not have to pay the surcharge", tr("不用交附加税的天数", "Days the surcharge does not apply"), String(p.mls ? all - p.uninsured : all), p.mls ? tr(`全年 ${all} 天减去没有医院险的 ${p.uninsured} 天。不能留空`, `${all} days in the year less the ${p.uninsured} days without hospital cover. Do not leave it blank`) : tr("收入没过门槛，全年都不用交。不能留空", "Income is under the threshold, so no surcharge applies all year. Do not leave it blank"));
  }
  p.policies.forEach((x, i) => {
    const n = p.policies.length > 1 ? tr(`第 ${i + 1} 行：`, `Line ${i + 1}: `) : "";
    text("Health insurer ID (B)", `${n}${tr("保险公司代码", "Insurer code")}`, x.insurer, x.source);
    rows.push({ section, field: "Your premiums eligible for Australian Government rebate (J)", label: `${n}${tr("保费", "Premiums")}`, value: dollars(x.premium), status: "verified", source: x.source });
    rows.push({ section, field: "Your Australian Government rebate received (K)", label: `${n}${tr("已经拿到的 rebate", "Rebate already received")}`, value: dollars(x.rebate), status: "verified", source: x.source });
    text("Benefit code (L)", `${n}Benefit code`, String(x.code), x.source);
    text("Tax claim code", `${n}${tr("Tax claim code（要自己确认）", "Tax claim code (confirm it yourself)")}`, r.persons.length > 1 ? "C" : r.dependants ? "B" : "A", tr("A 单身没孩子；B 单身带孩子；C 有配偶、各报各的那一份。会员号（C 栏）照税单抄", "A: single, no children. B: single with children. C: you have a spouse and each claims their own share. Copy the membership number (C) from the statement"));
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
    money(`${rfb} – From employers exempt from FBT under section 57A of the FBTAA 1986`, tr("免 FBT 雇主（医院、慈善机构等）给的 fringe benefits", "Fringe benefits from FBT-exempt employers (hospitals, charities and so on)"), t.rfbExempt, tr("收入证明上的 Exempt employer", "\"Exempt employer\" on the income statement")),
    money(`${rfb} – From employers not exempt from FBT under section 57A of the FBTAA 1986`, tr("其他雇主给的 fringe benefits", "Fringe benefits from other employers"), t.rfbOther, tr("收入证明上的 Taxable employer；手填的工资都算在这里", "\"Taxable employer\" on the income statement; salary typed in by hand all counts here")),
    money("Reportable employer superannuation contributions", tr("雇主额外交的 super（工资打包）", "Extra super paid by your employer (salary sacrifice)"), t.resc, tr("收入证明", "Income statement")),
    money("Net financial investment loss", tr("股票等金融投资的净亏损", "Net loss on shares and other financial investments"), t.investmentLoss, tr("投资贷款利息减去股息和海外收入，亏了才有", "Investment loan interest less dividends and foreign income; only when that is a loss")),
    money("Net rental property loss", tr("投资房净亏损（自己的份额）", "Net rental property loss (your share)"), t.rentalLoss, tr("各处投资房合计，亏了才有", "All rental properties together; only when that is a loss")),
    { section, field: "Number of dependent children", label: tr("受抚养的孩子", "Dependent children"), value: String(r.dependants), source: "" },
    { section, field: tr("Tax-free government pensions or benefits；Target foreign income；Child support you paid", "Tax-free government pensions or benefits; Target foreign income; Child support you paid"), label: tr("这三栏这个工具不收集", "This tool does not collect these three"), value: tr("自己填", "Enter yourself"), source: tr("没有就填 0", "Enter 0 if none") },
  ];
}

/** Spouse details: the other person's figures, which myTax cannot fill in by itself. */
function spouseRows(r: Result, p: PersonResult, who: string): SheetRow[] {
  const s = r.persons.find((x) => x !== p);
  if (!s) return [];
  const section = `${who} · Spouse details${tr(`（配偶：${nameOf(s.person)}）`, ` (spouse: ${nameOf(s.person)})`)}`;
  const t = s.tests;
  const money = (field: string, label: string, amount: Cents, source = ""): SheetRow => ({ section, field, label, value: dollars(amount), status: "review", source });
  const rfb = "Your spouse's total reportable fringe benefits amounts";
  return [
    money("Your spouse's taxable income", tr("配偶的应税收入", "Spouse's taxable income"), s.taxable, tr("配偶自己的申报定稿之后再填，两边要一致", "Enter it once your spouse's own return is final; the two must agree")),
    money(`${rfb} – From employers exempt from FBT under section 57A of the FBTAA 1986`, tr("配偶：免 FBT 雇主给的 fringe benefits", "Spouse: fringe benefits from FBT-exempt employers"), t.rfbExempt),
    money(`${rfb} – From employers not exempt from FBT under section 57A of the FBTAA 1986`, tr("配偶：其他雇主给的 fringe benefits", "Spouse: fringe benefits from other employers"), t.rfbOther),
    money("Your spouse's Australian Government pensions and allowances", tr("配偶领的应税政府补助", "Taxable government payments your spouse received"), t.government, tr("第 4 步里填的政府津贴和养老金", "Government allowances and pensions entered in step 4")),
    money("Your spouse's reportable superannuation contributions", tr("配偶的 reportable super", "Spouse's reportable super"), t.resc + t.superDeduction, tr("雇主额外交的加上自己税前补的", "Extra employer contributions plus personal deductible contributions")),
    money("Your spouse's net losses from financial investments and rental property", tr("配偶的投资净亏损", "Spouse's net investment losses"), t.investmentLoss + t.rentalLoss, tr("金融投资和投资房的净亏损相加", "Net losses on financial investments and rental property added together")),
    { section, field: tr("Trust income；family trust distribution tax；exempt pension income；other specified exempt payments；target foreign income；child support paid", "Trust income; family trust distribution tax; exempt pension income; other specified exempt payments; target foreign income; child support paid"), label: tr("这几栏这个工具不收集", "This tool does not collect these"), value: tr("自己填", "Enter yourself"), source: tr("没有就填 0，不能留空。这里按整个财年都有配偶来算，年中才在一起或分开的，日期要自己填", "Enter 0 if none; do not leave them blank. This assumes you had a spouse for the whole income year. If you got together or separated part-way through, enter the dates yourself") },
  ];
}

/** Excel runs cells that start with = + - @, and file names come from outside. */
const cell = (s: string) => `"${(/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
export const statusText = (s: Status) => ({ verified: tr("有凭证", "Documented"), estimate: tr("手填/估算", "Typed / estimate"), review: tr("要确认", "To confirm") })[s];
export const toCsv = (rows: SheetRow[]) =>
  "﻿" + [tr(["部分", "myTax 栏目", "说明", "填写", "状态", "来源"], ["Section", "myTax field", "Note", "Enter", "Status", "Source"]), ...rows.map((r) => [r.section, r.field, r.label, r.value, r.status ? statusText(r.status) : "", r.source])].map((r) => r.map(cell).join(",")).join("\r\n");
