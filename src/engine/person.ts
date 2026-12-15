import { say, tr } from "../i18n.ts";
import { nameOf, newAbn, type Cents, type Doc, type Person, type Status, type Workpaper } from "../model.ts";
import { daysBetween, daysIn, maxDate, money, showDate, sum } from "../util.ts";
import { computeAbn, plural, smallBusinessOffset, type AbnResult } from "./abn.ts";
import { OTHER, WORK } from "./categories.ts";
import { docsOf, type Issue, type PropertyResult } from "./property.ts";
import { fyOf, type YearRules } from "./rules.ts";
import { helpRepayment, incomeTax, lito, marginalRate, medicareLevy, MLS_RATE, rebateAdjustment, tierOf } from "./tax.ts";

export interface PersonLine { section: "income" | "deduction" | "credit"; field: string; label: string; amount: Cents; status: Status; source: string }
export interface PersonResult {
  person: Person; lines: PersonLine[]; rentNet: Cents;
  /** Income for surcharge purposes; compared with the family thresholds together with the spouse. */
  surchargeIncome: Cents;
  taxable: Cents; tax: Cents; lito: Cents; medicare: Cents; mls: Cents; rebate: Cents | null; tier: number;
  credits: Cents; withheld: Cents; marginal: number;
  abn?: AbnResult; smallBusiness: Cents; instalments: Cents;
  /** What myTax asks under Income tests and, about the other person, under Spouse details. */
  tests: { rfbExempt: Cents; rfbOther: Cents; resc: Cents; superDeduction: Cents; investmentLoss: Cents; rentalLoss: Cents; government: Cents };
  /** Hospital cover: the policies on the statements, and the days of the year the family was not fully covered (undefined = nobody said). */
  policies: { insurer: string; premium: Cents; rebate: Cents; code: number; source: string }[];
  uninsured?: number;
  /** Compulsory study loan repayment, collected with the tax. */
  help: Cents;
  /** Income tax and Medicare levy that the ABN income adds on top of everything else. */
  abnTax: Cents;
  /** Positive = refund, negative = to pay. */
  outcome: Cents;
}

const whole = (c: Cents) => Math.max(0, Math.floor(c / 100) * 100);
const nameKey = (s: string) => s.toLowerCase().replace(/[^\p{L} ]/gu, "").split(/\s+/).filter(Boolean).sort().join(" ");
export function personOf(doc: Doc, persons: Person[]): Person | undefined {
  if (doc.personId) return persons.find((p) => p.id === doc.personId);
  const x = doc.parsed;
  if (x?.kind !== "incomeStatement" && x?.kind !== "healthStatement") return undefined;
  return persons.find((p) => p.name && nameKey(p.name) === nameKey(x.name));
}

/** Everything about one person that does not depend on the spouse. */
function base(wp: Workpaper, p: Person, rentals: PropertyResult[], r: YearRules, issues: Issue[]) {
  const lines: PersonLine[] = [];
  const who = nameOf(p);
  const issue = (level: Issue["level"], key: string, title: string, detail: string) =>
    issues.push({ key: `${p.id}:${key}`, level, title: tr(`${who}：${title}`, `${who}: ${title}`), detail, personId: p.id });
  const put = (section: PersonLine["section"], field: string, label: string, amount: Cents, status: Status, source: string) => {
    if (amount) lines.push({ section, field, label, amount, status, source });
  };

  // --- Salary ------------------------------------------------------------------------------------------------------
  const mine = wp.docs.filter((d) => personOf(d, wp.persons)?.id === p.id);
  // The same statement is often saved twice: before and after the employer finalises it. Keep the final one.
  const statements: ReturnType<typeof docsOf<"incomeStatement">> = [];
  const found = docsOf(mine, "incomeStatement").filter((d) => fyOf(d.parsed.period.to) === r.fy)
    .sort((a, b) => +b.parsed.ready - +a.parsed.ready || b.parsed.period.to.localeCompare(a.parsed.period.to) || b.parsed.gross - a.parsed.gross);
  for (const d of found) {
    const x = d.parsed;
    const kept = statements.find(({ parsed: k }) => k.payer === x.payer && k.period.from <= x.period.to && x.period.from <= k.period.to);
    if (!kept) statements.push(d);
    else if (JSON.stringify(kept.parsed) !== JSON.stringify(x))
      issue("check", `salarydup:${d.id}`, tr(`${x.payer} 有两份收入证明`, `${x.payer} has two income statements`), tr(`期间重叠，只用了 ${kept.name}（${money(kept.parsed.gross)}），${d.name}（${money(x.gross)}）没有计入。如果真是两份不同的工资，把这份填进“其他应税收入”。`, `The periods overlap, so only ${kept.name} (${money(kept.parsed.gross)}) is used and ${d.name} (${money(x.gross)}) is not counted. If they really are two separate salaries, enter this one under "${OTHER.otherIncome.en}".`));
  }
  let [gross, withheld, rfb, resc, rfbExempt] = [0, 0, 0, 0, 0];
  for (const d of statements) {
    const s = d.parsed;
    put("income", "Salary, wages, allowances, tips, bonuses etc", tr(`工资 ${s.payer}`, `Salary from ${s.payer}`), s.gross, "verified", d.name);
    gross += s.gross; withheld += s.withheld; rfb += s.rfb; resc += s.resc; rfbExempt += s.rfbExempt ?? 0;
    if (!s.ready) issue("fix", `ready:${d.id}`, tr("收入证明还不是 Tax ready", "The income statement is not Tax ready yet"), tr(`${s.payer} 还没定稿，数字可能会变。雇主最迟 7 月 14 日要提交，等 myGov 里显示 Tax ready 再报。`, `${s.payer} has not finalised it, so the figures may change. Employers have until 14 July to finalise. Wait until myGov shows Tax ready before you lodge.`));
  }
  if (p.manualSalary?.gross) {
    if (statements.length) issue("check", "salaryboth", tr("工资既有文件又有手填", "Salary comes from both a file and figures typed in by hand"), tr("只用了文件里的数字，手填的没有计入。", "Only the figures from the file are used. The ones typed in by hand are not counted."));
    else {
      const m = p.manualSalary;
      put("income", "Salary, wages, allowances, tips, bonuses etc", tr("工资（手填）", "Salary (typed in by hand)"), m.gross, "estimate", tr("手动填写", "Typed in by hand"));
      [gross, withheld, rfb, resc] = [m.gross, m.withheld, m.rfb, m.resc];
    }
  } else if (!statements.length && !p.hasAbnIncome) issue("check", "nosalary", tr("没有工资收入", "No salary income"), tr("有上班的话，请从 myGov → ATO → Employment → Income statements 保存 PDF 上传，或者手动填写。", "If you had a job, save the PDF from myGov → ATO → Employment → Income statements and upload it, or type the figures in by hand."));
  else if (!statements.length) issue("info", "nosalary", tr("只有 ABN 收入，没有工资？", "Only ABN income and no salary?"), tr("今年也给别人打过工的话，请上传 Income statement，或者手动填写工资。没有就不用管。", "If you also worked for an employer this year, upload the Income statement or type the salary in by hand. If not, ignore this."));
  if (p.ageBand !== "under65") issue("check", "sapto", tr("没有计算老年人抵免（SAPTO）", "The seniors and pensioners tax offset (SAPTO) is not calculated"), tr("65 岁以上、领或符合条件领 Age Pension 的人，可能有 SAPTO 和更高的 Medicare levy 门槛，实际要交的税会比这里少。", "People aged 65 or over who receive the Age Pension, or are eligible for it, may get SAPTO and a higher Medicare levy threshold, so the tax actually payable will be less than shown here."));

  // --- Work expenses ------------------------------------------------------------------------------------------------
  const wfhHours = sum(p.work.filter((w) => w.kind === "wfh").map((w) => w.hours ?? 0));
  let reducing = 0; // claims that eat into the standard deduction
  for (const w of p.work) {
    const info = WORK[w.kind];
    const label = w.note || say(info);
    let amount = Math.round((w.amount * w.workPct) / 100);
    let source = w.workPct === 100 ? tr("手动填写", "Typed in by hand") : tr(`手动填写，工作用途 ${w.workPct}%`, `Typed in by hand, ${w.workPct}% work use`);
    if (w.kind === "wfh") {
      if (r.wfhRate === null) {
        if (wfhHours) issue("fix", "wfhrate", tr(`${r.label} 的在家办公费率还没公布`, `The working-from-home rate for ${r.label} has not been published yet`), tr("ATO 公布之后才能算，现在没有计入。", "It can only be worked out once the ATO publishes the rate. Not counted for now."));
        continue;
      }
      amount = Math.round((w.hours ?? 0) * r.wfhRate);
      source = tr(`${w.hours ?? 0} 小时 × $${(r.wfhRate / 100).toFixed(2)}`, `${plural(w.hours ?? 0, "hour")} × $${(r.wfhRate / 100).toFixed(2)}`);
    } else if ((w.kind === "phoneInternet" || w.kind === "stationery") && wfhHours > 0) {
      if (amount) issue("check", `wfhdouble:${w.id}`, tr(`「${label}」${money(amount)} 不能和在家办公一起报`, `"${label}" (${money(amount)}) cannot be claimed together with working from home`), tr("固定费率已经包含电话、网费、电费、文具和耗材。这笔没有计入。", "The fixed rate already covers phone, internet, electricity, stationery and consumables. This amount is not counted."));
      continue;
    } else if (w.kind === "equipment" && w.amount > 300_00) {
      if (!w.lifeYears || !w.date) {
        issue("fix", `life:${w.id}`, tr(`「${label}」超过 $300，要折旧`, `"${label}" cost more than $300 and has to be depreciated`), tr("请填购买日期和使用年限（ATO 参考：笔记本 2 年、台式机 4 年、桌椅 10–20 年）。填好之前没有计入。", "Enter the purchase date and the effective life (ATO guide: laptops 2 years, desktop computers 4 years, desks and chairs 10–20 years). Not counted until this is filled in."));
        continue;
      }
      // Prime cost: cost x days held / 365 / effective life, stopping when the cost is used up.
      const start = maxDate(w.date, r.period.from);
      const lifeLeft = Math.round(w.lifeYears * 365) - daysBetween(w.date, start);
      const days = Math.max(0, Math.min(daysBetween(start, r.period.to) + 1, lifeLeft));
      amount = Math.round((((w.amount * days) / 365 / w.lifeYears) * w.workPct) / 100);
      source = tr(`${money(w.amount)} ÷ ${w.lifeYears} 年 × ${days} 天，工作用途 ${w.workPct}%，${showDate(w.date)} 购入`, `${money(w.amount)} ÷ ${plural(w.lifeYears, "year")} × ${plural(days, "day")}, ${w.workPct}% work use, bought ${showDate(w.date)}`);
    }
    if (!amount) continue;
    put("deduction", info.field, label, amount, "estimate", source);
    if (w.kind !== "union") reducing += amount;
    if (w.kind === "laundry" && p.fullyRemote) issue("check", `laundry:${w.id}`, tr("全年在家办公，却报了工服洗衣", "Worked from home all year, yet work clothing and laundry is claimed"), tr("普通衣服不能抵扣，只有印了公司标志的制服、防护服或特定职业服装可以。这一项 ATO 查得多。", "Ordinary clothes are not deductible. Only uniforms with the employer's logo, protective clothing and occupation-specific clothing are. The ATO checks this item often."));
  }
  if (wfhHours > 0) issue("info", "wfhrecord", tr("在家办公要有实际工时记录", "Working from home needs a record of the actual hours"), tr(`报了 ${wfhHours} 小时。ATO 要整年的实际工时记录（排班表、工时表、日历都行），还要每种费用各留一张账单，不能用估算。`, `${plural(wfhHours, "hour")} claimed. The ATO wants a record of the actual hours for the whole year (a roster, timesheet or calendar will do) and one bill for each type of expense. An estimate is not accepted.`));
  const workTotal = sum(lines.filter((l) => l.section === "deduction").map((l) => l.amount));
  if (r.standardDeduction ? reducing > r.standardDeduction || p.work.some((w) => w.kind === "union" && w.amount > 0) : workTotal > 300_00) issue("info", "receipts", r.standardDeduction ? tr("逐项报的工作支出，每一笔都要有凭证", "Work expenses claimed item by item each need a record") : tr("工作支出超过 $300，要留书面凭证", "Work expenses are over $300, so keep written records"), tr(`合计 ${money(workTotal)}。没有收据的部分不要报。${r.standardDeduction ? "2026 年 7 月 1 日起，$300 以内免收据的例外已经取消。" : ""}`, `Total ${money(workTotal)}. Do not claim anything you have no receipt for.${r.standardDeduction ? " From 1 July 2026 the exception that allowed up to $300 without receipts no longer applies." : ""}`));
  if (r.standardDeduction && gross) {
    const extra = Math.max(0, Math.min(r.standardDeduction, gross) - reducing);
    put("deduction", "Standard deduction", tr("工作支出标准扣除（自动给）", "Standard deduction for work expenses (given automatically)"), extra, "verified", tr(`${money(Math.min(r.standardDeduction, gross))} 减去已报的工作支出 ${money(reducing)}`, `${money(Math.min(r.standardDeduction, gross))} less work expenses already claimed of ${money(reducing)}`));
    if (reducing && extra) issue("info", "standard", tr("工作支出不到 $1,000，报不报结果一样", "Work expenses are under $1,000, so claiming them makes no difference"), tr("标准扣除会按已报金额一块钱抵一块钱地减少。不逐项报，也能拿到同样的扣除。", "The standard deduction goes down dollar for dollar by what you claim. Without itemising you get the same deduction."));
  }

  // --- Other income and deductions ------------------------------------------------------------------------------------
  for (const o of p.other) {
    const info = OTHER[o.kind];
    const label = o.note || say(info);
    // Foreign tax becomes one row once the offset limit is known.
    if (o.kind !== "foreignTax") put(info.effect, tr(info.field, info.fieldEn ?? info.field), label, o.amount, o.status, tr("手动填写", "Typed in by hand"));
    if (!info.withheld || !o.withheld) continue;
    if (o.withheld > o.amount) {
      issue("fix", `withheld:${o.id}`, tr(`「${label}」扣的税比收入还多`, `The tax withheld from "${label}" is more than the income`), tr(`收入 ${money(o.amount)}，已扣税 ${money(o.withheld)}。收入要填税前的数字。改好之前，这笔扣的税没有计入。`, `Income ${money(o.amount)}, tax withheld ${money(o.withheld)}. Enter the income as the amount before tax. Until this is fixed, the tax withheld on it is not counted.`));
      continue;
    }
    put("credit", info.withheld, tr(`${label}：已经扣的税`, `${label}: tax withheld`), o.withheld, o.status, tr("手动填写", "Typed in by hand"));
    withheld += o.withheld;
  }
  const other = (kind: string) => sum(p.other.filter((o) => o.kind === kind).map((o) => o.amount));
  if (other("govAllowance") || other("govPension")) issue("check", "govoffset", tr("没有计算政府补助带来的抵免", "Tax offsets for government payments are not calculated"), tr("领 JobSeeker 这类津贴的人有 beneficiary tax offset，领养老金的人可能有 SAPTO，myTax 会自己算。实际要交的税会比这里少，这里的结果只能当上限看。", "People on allowances such as JobSeeker get the beneficiary tax offset, and people on a pension may get SAPTO. myTax works these out itself. The tax actually payable will be less than shown here, so treat this result as an upper limit."));
  if (other("parentalLeave") && statements.length) issue("info", "ppl", tr("Parental Leave Pay 不要重复填", "Do not enter Parental Leave Pay twice"), tr("雇主代发的，已经在雇主的 Income statement 里；Services Australia 直接发的，在 myGov 的 Centrelink payment summary 里。这里只填后一种。", "If the employer paid it, it is already in the employer's Income statement. If Services Australia paid it directly, it is in the Centrelink payment summary in myGov. Enter only the second kind here."));
  if (other("superDeduction")) issue("check", "super", tr("补 super 抵扣要先拿到基金的确认信", "Get the fund's acknowledgement before claiming a deduction for super contributions"), tr("要交 Notice of intent to claim，并且在报税之前收到基金的确认（acknowledgement）。没有确认信，这笔抵扣无效。", "You must give the fund a Notice of intent to claim and receive its acknowledgement before you lodge. Without the acknowledgement the deduction is not valid."));

  const rentNet = sum(rentals.map((x) => x.share[p.id] ?? 0));
  const of = (section: PersonLine["section"]) => sum(lines.filter((l) => l.section === section).map((l) => l.amount));
  // Net losses on shares and on rentals are both added back, each on its own.
  const shareLoss = Math.max(0, other("debtDeductions") - other("dividendsUnfranked") - other("dividendsFranked") - other("frankingCredits") - other("foreignIncome"));
  const addBacks = rfb + Math.max(0, -rentNet) + shareLoss + other("superDeduction") + resc;
  const rest = of("income") + rentNet - of("deduction");
  const abn = p.hasAbnIncome ? computeAbn(p.abn ?? newAbn(), r, {
    issue, employeeHours: wfhHours, employeeRunning: sum(p.work.filter((w) => w.kind === "phoneInternet" || w.kind === "stationery").map((w) => w.amount)), employeeCar: p.work.some((w) => w.kind === "car" && w.amount > 0), otherIncome: Math.max(0, rest) + addBacks,
  }) : undefined;
  const total = rest + (abn?.counted ?? 0);
  const taxable = whole(total);
  if (total < 0) issue("fix", "loss", tr("应税收入是负数", "Taxable income is negative"), tr("亏损结转到以后年度，这个工具没有处理。", "The loss is carried forward to later years, which this tool does not handle."));
  const surchargeIncome = taxable + addBacks;
  const tests = { rfbExempt, rfbOther: rfb - rfbExempt, resc, superDeduction: other("superDeduction"), investmentLoss: shareLoss, rentalLoss: Math.max(0, -rentNet), government: other("govAllowance") + other("govPension") };
  return { person: p, who, lines, mine, gross, withheld: withheld + (abn?.withheld ?? 0), abn, withoutAbn: whole(rest), rfb, rentNet, taxable, surchargeIncome, tests, franking: other("frankingCredits"),
    foreignTax: other("foreignTax"), foreignPaper: p.other.some((o) => o.kind === "foreignTax" && o.status === "estimate") ? "estimate" as const : "verified" as const,
    /** Taxable income if the foreign income had not been earned: step 2 of the offset limit. */
    home: whole(total - other("foreignIncome")), issue,
  };
}

export function computePersons(wp: Workpaper, rentals: PropertyResult[], r: YearRules): { results: PersonResult[]; issues: Issue[] } {
  const issues: Issue[] = [];
  const bases = wp.persons.map((p) => base(wp, p, rentals, r, issues));
  const family = wp.persons.length > 1 || wp.dependants > 0;
  const familyIncome = sum(bases.map((b) => b.surchargeIncome));
  const tier = tierOf(familyIncome, family, wp.dependants, r);
  const yearDays = daysIn(r.period);
  const cover = bases.map((b) => {
    const seen = new Set<string>();
    const health = docsOf(b.mine, "healthStatement").filter((d) => d.parsed.fy === r.fy && !seen.has(JSON.stringify(d.parsed)) && seen.add(JSON.stringify(d.parsed)));
    const days = health.length ? Math.min(yearDays, sum(health.map((d) => d.parsed.hospitalDays))) : b.person.hospitalAllYear === undefined ? undefined : b.person.hospitalAllYear ? yearDays : 0;
    return { health, days };
  });
  // The surcharge is only avoided on days when the whole family is covered, so one gap counts for both.
  const uninsured = yearDays - Math.min(yearDays, ...cover.flatMap((c) => c.days ?? []));
  const results = bases.map((b, i): PersonResult => {
    const p = b.person;
    const tax = incomeTax(b.taxable, r);
    const offset = Math.min(lito(b.taxable), tax);
    const smallBusiness = Math.min(smallBusinessOffset(b.abn?.smallBusinessIncome ?? 0, b.taxable, tax), tax - offset);
    const medicare = medicareLevy(b.taxable, r);
    const plain = incomeTax(b.withoutAbn, r);
    const abnTax = b.abn ? tax - offset - smallBusiness + medicare - (plain - Math.min(lito(b.withoutAbn), plain) + medicareLevy(b.withoutAbn, r)) : 0;
    const instalments = b.abn?.instalments ?? 0;

    const { health } = cover[i];
    let rebate: Cents | null = 0;
    for (const d of health) {
      const x = rebateAdjustment(d.parsed, p.ageBand, tier, r);
      rebate = rebate === null || x === null ? null : rebate + x;
    }
    if (rebate === null) b.issue("check", "rebate", tr("私保 rebate 还算不了", "The private health insurance rebate cannot be worked out yet"), tr(`${r.label} 4 月 1 日后的比例还没公布。`, `The rebate percentages that apply from 1 April in ${r.label} have not been published yet.`));
    else if (rebate < 0) b.issue("info", "rebate", tr(`私保 rebate 要退回 ${money(-rebate)}`, `${money(-rebate)} of the private health insurance rebate has to be paid back`), tr(`家庭收入在第 ${tier} 档，保险公司平时按更低的档位减了保费。想避免下一年再补，可以让保险公司调高档位。`, `Family income is in tier ${tier}, but the insurer reduced the premiums at a lower tier during the year. To avoid paying it back again next year, ask the insurer to move you to a higher tier.`));
    if (!health.length && p.hospitalAllYear === undefined) b.issue("check", "health", tr("没说有没有私人医院险", "The private hospital cover question has not been answered"), tr("请上传 Private Health Insurance Statement，或者在基本情况里回答。收入超过门槛又没有医院险，要多交 1%–1.5%。", 'Upload the Private Health Insurance Statement, or answer in the "Basics" step. With income over the threshold and no hospital cover, there is an extra 1%–1.5% to pay.'));
    // Medicare Levy Act s 8D(3): with a spouse, the surcharge only reaches someone whose own income for surcharge purposes is
    // above the amount that is also the levy's low-income threshold, however high the family's income is.
    const surcharge = (taxable: Cents, own: Cents, t: number) => bases.length > 1 && own <= r.medicareLower * 100 ? 0 : Math.round(((taxable + b.rfb) * MLS_RATE[t] * uninsured) / yearDays);
    const spared = bases.length > 1 && b.surchargeIncome <= r.medicareLower * 100;
    const mls = surcharge(b.taxable, b.surchargeIncome, tier);
    if (spared && tier && uninsured) b.issue("info", "mlsspared", tr("本人不用交 Medicare levy surcharge", "No Medicare levy surcharge for this person"), tr(`家庭收入在第 ${tier} 档，但本人用来算附加税的收入是 ${money(b.surchargeIncome)}，不超过 ${money(r.medicareLower * 100)}，所以本人免交。前提是整个财年都有配偶；年中才结婚或分开的，这条不适用。`, `Family income is in tier ${tier}, but this person's own income for surcharge purposes is ${money(b.surchargeIncome)}, which is not above ${money(r.medicareLower * 100)}, so they do not pay it. This assumes they had a spouse for the whole income year. It does not apply if the couple married or separated part way through the year.`));
    if (mls) b.issue("check", "mls", tr(`要交 Medicare levy surcharge ${money(mls)}`, `Medicare levy surcharge of ${money(mls)} is payable`), tr(`家里有人 ${uninsured} 天没有合格的医院险，第 ${tier} 档税率 ${MLS_RATE[tier] * 100}%。家庭里每个人都要有医院险才能免。`, `Someone in the family had no appropriate hospital cover for ${plural(uninsured, "day")}. The tier ${tier} rate is ${MLS_RATE[tier] * 100}%. Everyone in the family needs hospital cover to avoid the surcharge.`));

    // Foreign income tax offset. Up to $1,000 needs no working. Above that the limit is the tax, Medicare levy and surcharge
    // before any offset, less the same figure had the foreign income not been earned (ITAA 1997 s 770-75).
    let fito = Math.min(b.foreignTax, 1_000_00);
    if (b.foreignTax > 1_000_00) {
      const cut = b.taxable - b.home;
      const [step1, step2] = [tax + medicare + mls, incomeTax(b.home, r) + medicareLevy(b.home, r) + surcharge(b.home, b.surchargeIncome - cut, tierOf(familyIncome - cut, family, wp.dependants, r))];
      fito = Math.min(b.foreignTax, Math.max(1_000_00, step1 - step2));
      b.issue("check", "fito", tr(`海外已缴税 ${money(b.foreignTax)}，能抵 ${money(fito)}`, `Foreign tax paid ${money(b.foreignTax)}, of which ${money(fito)} can be claimed`),
        tr(`超过 $1,000 要算上限。含海外收入时的税 ${money(step1)}（含 Medicare levy 和附加税，不减任何抵免），不含海外收入时 ${money(step2)}，差额 ${money(step1 - step2)}；差额不到 $1,000 的按 $1,000。${fito < b.foreignTax ? "超出上限的部分不能退，也不能留到以后年度。" : ""}这里只把“海外收入（税前）”这一类当作海外来源的收入，${cut ? "" : "现在这一类是空的，所以只给了 $1,000；"}填在工资、利息、股息、资本利得里的海外收入没有算进去，上限会偏低。海外收入要填扣掉相关费用之后的净额（贷款利息除外）。`, `Above $1,000 a limit has to be worked out. Tax with the foreign income is ${money(step1)} (including Medicare levy and the surcharge, before any tax offsets), without it ${money(step2)}, a difference of ${money(step1 - step2)}. If the difference is under $1,000, the limit is $1,000. ${fito < b.foreignTax ? "The part above the limit cannot be refunded or carried forward to later years. " : ""}Only the "Foreign income (before tax)" category is treated as foreign source income here. ${cut ? "" : "That category is empty at the moment, so only $1,000 is allowed. "}Foreign income entered under salary, interest, dividends or capital gains is not included, so the limit will come out too low. Enter foreign income net of related expenses (other than loan interest).`));
    }
    // Applied last of the non-refundable offsets, and it also reduces the Medicare levy and the surcharge.
    // The sheet shows what to claim; what it is worth stops at the tax left to reduce.
    if (fito) b.lines.push({ section: "credit", field: "Foreign income tax offset – Offset amount", label: tr("海外税抵免", "Foreign income tax offset"), amount: fito, status: b.foreignPaper, source: fito < b.foreignTax ? tr(`已缴 ${money(b.foreignTax)}，按上限计入`, `${money(b.foreignTax)} paid, counted up to the limit`) : tr("手动填写", "Typed in by hand") });
    fito = Math.max(0, Math.min(fito, tax - offset - smallBusiness + medicare + mls));

    // Repayment income adds back the same things as income for surcharge purposes. No repayment is due when the Medicare
    // levy is reduced (HESA s 154-1(2)); only the single person's reduction is known here.
    const due = p.hasHelp && medicare >= Math.round(b.taxable * 0.02) ? helpRepayment(b.surchargeIncome, r) : 0;
    const help = p.helpDebt ? Math.min(due, p.helpDebt) : due;
    if (help) b.issue(p.helpDebt ? "info" : "check", "help", tr(`学贷还款 ${money(help)} 已经算进结果`, `Study loan repayment of ${money(help)} is included in the result`),
      tr(`还款收入是 ${money(b.surchargeIncome)}：应税收入加回投资亏损、reportable fringe benefits 和 super。${r.label} 从 ${money(r.help.min * 100)} 起还，${money(r.help.upper * 100)} 以内每 $1 还 15 分，以上 17 分，最多是还款收入的 10%。myTax 会自己算，不用填。${p.helpDebt ? "" : "没填欠款余额，所以没有按余额封顶：欠款比这个数少的话，只还到还清为止。请在基本情况里填余额。"}家庭收入低到 Medicare levy 有家庭减免的不用还，这里没有判断。`, `Repayment income is ${money(b.surchargeIncome)}: taxable income with investment losses, reportable fringe benefits and super added back. In ${r.label} repayments start above ${money(r.help.min * 100)}: 15 cents for each $1 over that up to ${money(r.help.upper * 100)}, 17 cents for each $1 beyond, and never more than 10% of repayment income. myTax works it out itself, so there is nothing to enter. ${p.helpDebt ? "" : 'The loan balance is not entered, so the repayment is not capped at the balance: if less than this is owed, only what is left gets repaid. Enter the balance in the "Basics" step. '}No repayment is due when family income is low enough for the family reduction of the Medicare levy, which is not checked here.`));
    else if (p.hasHelp) b.issue("info", "help", tr("今年不用还学贷", "No study loan repayment this year"), tr(`还款收入是 ${money(b.surchargeIncome)}。不用还的原因是没超过 ${money(r.help.min * 100)} 的起点，或者 Medicare levy 有低收入减免。`, `Repayment income is ${money(b.surchargeIncome)}. Nothing is due because it is not above the ${money(r.help.min * 100)} starting point, or because the Medicare levy is reduced for low income.`));
    const outcome = b.withheld + instalments + b.franking + (rebate ?? 0) - (tax - offset - smallBusiness - fito + medicare + mls) - help;
    if (b.abn && !instalments && b.abn.turnover >= 4_000_00 && outcome <= -1_000_00)
      b.issue("info", "abn:instalments", tr("明年 ATO 可能要求按季度预缴税", "The ATO may ask for quarterly PAYG instalments next year"), tr("经营和投资收入到 $4,000、要补的税到 $1,000，ATO 会自动把你加进 PAYG instalments。现在就把每笔收款里的税单独存起来。", "Once business and investment income reaches $4,000 and the tax to pay reaches $1,000, the ATO puts you into PAYG instalments automatically. Start setting aside the tax out of each payment you receive now."));
    return {
      person: p, lines: b.lines, rentNet: b.rentNet, surchargeIncome: b.surchargeIncome, taxable: b.taxable, tax, lito: offset,
      tests: b.tests, policies: health.flatMap((d) => d.parsed.lines.map((l) => ({ ...l, source: d.name }))), uninsured: uninsured || cover.every((c) => c.days !== undefined) ? uninsured : undefined,
      medicare, mls, rebate, tier, abn: b.abn, smallBusiness, instalments, help, abnTax, credits: fito + b.franking, withheld: b.withheld, marginal: marginalRate(b.taxable, r), outcome,
    };
  });

  // Copying one return onto the other is the classic sign of a made-up claim.
  if (bases.length === 2) {
    const [a, b] = wp.persons;
    for (const w of a.work) {
      const same = b.work.find((x) => x.kind === w.kind && x.amount === w.amount && (x.hours ?? 0) === (w.hours ?? 0) && (w.amount > 0 || (w.hours ?? 0) > 0));
      if (same) issues.push({ key: `same:${w.id}`, level: "check", title: tr(`两个人的「${WORK[w.kind].zh}」一模一样`, `Both people have exactly the same "${WORK[w.kind].en}"`), detail: tr("两个人的实际支出很少完全相同。请按各自的记录填。", "Two people rarely spend exactly the same. Enter each person's amounts from their own records.") });
    }
  }
  return { results, issues };
}
