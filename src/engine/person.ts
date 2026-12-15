import { nameOf, newAbn, type Cents, type Doc, type Person, type Status, type Workpaper } from "../model.ts";
import { daysBetween, daysIn, maxDate, money, showDate, sum } from "../util.ts";
import { computeAbn, smallBusinessOffset, type AbnResult } from "./abn.ts";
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
    issues.push({ key: `${p.id}:${key}`, level, title: `${who}：${title}`, detail, personId: p.id });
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
      issue("check", `salarydup:${d.id}`, `${x.payer} 有两份收入证明`, `期间重叠，只用了 ${kept.name}（${money(kept.parsed.gross)}），${d.name}（${money(x.gross)}）没有计入。如果真是两份不同的工资，把这份填进“其他应税收入”。`);
  }
  let [gross, withheld, rfb, resc, rfbExempt] = [0, 0, 0, 0, 0];
  for (const d of statements) {
    const s = d.parsed;
    put("income", "Salary, wages, allowances, tips, bonuses etc", `工资 ${s.payer}`, s.gross, "verified", d.name);
    gross += s.gross; withheld += s.withheld; rfb += s.rfb; resc += s.resc; rfbExempt += s.rfbExempt ?? 0;
    if (!s.ready) issue("fix", `ready:${d.id}`, "收入证明还不是 Tax ready", `${s.payer} 还没定稿，数字可能会变。雇主最迟 7 月 14 日要提交，等 myGov 里显示 Tax ready 再报。`);
  }
  if (p.manualSalary?.gross) {
    if (statements.length) issue("check", "salaryboth", "工资既有文件又有手填", "只用了文件里的数字，手填的没有计入。");
    else {
      const m = p.manualSalary;
      put("income", "Salary, wages, allowances, tips, bonuses etc", "工资（手填）", m.gross, "estimate", "手动填写");
      [gross, withheld, rfb, resc] = [m.gross, m.withheld, m.rfb, m.resc];
    }
  } else if (!statements.length && !p.hasAbnIncome) issue("check", "nosalary", "没有工资收入", "有上班的话，请从 myGov → ATO → Employment → Income statements 保存 PDF 上传，或者手动填写。");
  else if (!statements.length) issue("info", "nosalary", "只有 ABN 收入，没有工资？", "今年也给别人打过工的话，请上传 Income statement，或者手动填写工资。没有就不用管。");
  if (p.ageBand !== "under65") issue("check", "sapto", "没有计算老年人抵免（SAPTO）", "65 岁以上、领或符合条件领 Age Pension 的人，可能有 SAPTO 和更高的 Medicare levy 门槛，实际要交的税会比这里少。");

  // --- Work expenses ------------------------------------------------------------------------------------------------
  const wfhHours = sum(p.work.filter((w) => w.kind === "wfh").map((w) => w.hours ?? 0));
  let reducing = 0; // claims that eat into the standard deduction
  for (const w of p.work) {
    const info = WORK[w.kind];
    const label = w.note || info.zh;
    let amount = Math.round((w.amount * w.workPct) / 100);
    let source = w.workPct === 100 ? "手动填写" : `手动填写，工作用途 ${w.workPct}%`;
    if (w.kind === "wfh") {
      if (r.wfhRate === null) {
        if (wfhHours) issue("fix", "wfhrate", `${r.label} 的在家办公费率还没公布`, "ATO 公布之后才能算，现在没有计入。");
        continue;
      }
      amount = Math.round((w.hours ?? 0) * r.wfhRate);
      source = `${w.hours ?? 0} 小时 × $${(r.wfhRate / 100).toFixed(2)}`;
    } else if ((w.kind === "phoneInternet" || w.kind === "stationery") && wfhHours > 0) {
      if (amount) issue("check", `wfhdouble:${w.id}`, `「${label}」${money(amount)} 不能和在家办公一起报`, "固定费率已经包含电话、网费、电费、文具和耗材。这笔没有计入。");
      continue;
    } else if (w.kind === "equipment" && w.amount > 300_00) {
      if (!w.lifeYears || !w.date) {
        issue("fix", `life:${w.id}`, `「${label}」超过 $300，要折旧`, "请填购买日期和使用年限（ATO 参考：笔记本 2 年、台式机 4 年、桌椅 10–20 年）。填好之前没有计入。");
        continue;
      }
      // Prime cost: cost x days held / 365 / effective life, stopping when the cost is used up.
      const start = maxDate(w.date, r.period.from);
      const lifeLeft = Math.round(w.lifeYears * 365) - daysBetween(w.date, start);
      const days = Math.max(0, Math.min(daysBetween(start, r.period.to) + 1, lifeLeft));
      amount = Math.round((((w.amount * days) / 365 / w.lifeYears) * w.workPct) / 100);
      source = `${money(w.amount)} ÷ ${w.lifeYears} 年 × ${days} 天，工作用途 ${w.workPct}%，${showDate(w.date)} 购入`;
    }
    if (!amount) continue;
    put("deduction", info.field, label, amount, "estimate", source);
    if (w.kind !== "union") reducing += amount;
    if (w.kind === "laundry" && p.fullyRemote) issue("check", `laundry:${w.id}`, "全年在家办公，却报了工服洗衣", "普通衣服不能抵扣，只有印了公司标志的制服、防护服或特定职业服装可以。这一项 ATO 查得多。");
  }
  if (wfhHours > 0) issue("info", "wfhrecord", "在家办公要有实际工时记录", `报了 ${wfhHours} 小时。ATO 要整年的实际工时记录（排班表、工时表、日历都行），还要每种费用各留一张账单，不能用估算。`);
  const workTotal = sum(lines.filter((l) => l.section === "deduction").map((l) => l.amount));
  if (r.standardDeduction ? reducing > r.standardDeduction || p.work.some((w) => w.kind === "union" && w.amount > 0) : workTotal > 300_00) issue("info", "receipts", r.standardDeduction ? "逐项报的工作支出，每一笔都要有凭证" : "工作支出超过 $300，要留书面凭证", `合计 ${money(workTotal)}。没有收据的部分不要报。${r.standardDeduction ? "2026 年 7 月 1 日起，$300 以内免收据的例外已经取消。" : ""}`);
  if (r.standardDeduction && gross) {
    const extra = Math.max(0, Math.min(r.standardDeduction, gross) - reducing);
    put("deduction", "Standard deduction", "工作支出标准扣除（自动给）", extra, "verified", `${money(Math.min(r.standardDeduction, gross))} 减去已报的工作支出 ${money(reducing)}`);
    if (reducing && extra) issue("info", "standard", "工作支出不到 $1,000，报不报结果一样", "标准扣除会按已报金额一块钱抵一块钱地减少。不逐项报，也能拿到同样的扣除。");
  }

  // --- Other income and deductions ------------------------------------------------------------------------------------
  for (const o of p.other) {
    const info = OTHER[o.kind];
    const label = o.note || info.zh;
    // Foreign tax becomes one row once the offset limit is known.
    if (o.kind !== "foreignTax") put(info.effect, info.field, label, o.amount, o.status, "手动填写");
    if (!info.withheld || !o.withheld) continue;
    if (o.withheld > o.amount) {
      issue("fix", `withheld:${o.id}`, `「${label}」扣的税比收入还多`, `收入 ${money(o.amount)}，已扣税 ${money(o.withheld)}。收入要填税前的数字。改好之前，这笔扣的税没有计入。`);
      continue;
    }
    put("credit", info.withheld, `${label}：已经扣的税`, o.withheld, o.status, "手动填写");
    withheld += o.withheld;
  }
  const other = (kind: string) => sum(p.other.filter((o) => o.kind === kind).map((o) => o.amount));
  if (other("govAllowance") || other("govPension")) issue("check", "govoffset", "没有计算政府补助带来的抵免", "领 JobSeeker 这类津贴的人有 beneficiary tax offset，领养老金的人可能有 SAPTO，myTax 会自己算。实际要交的税会比这里少，这里的结果只能当上限看。");
  if (other("parentalLeave") && statements.length) issue("info", "ppl", "Parental Leave Pay 不要重复填", "雇主代发的，已经在雇主的 Income statement 里；Services Australia 直接发的，在 myGov 的 Centrelink payment summary 里。这里只填后一种。");
  if (other("superDeduction")) issue("check", "super", "补 super 抵扣要先拿到基金的确认信", "要交 Notice of intent to claim，并且在报税之前收到基金的确认（acknowledgement）。没有确认信，这笔抵扣无效。");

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
  if (total < 0) issue("fix", "loss", "应税收入是负数", "亏损结转到以后年度，这个工具没有处理。");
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
    if (rebate === null) b.issue("check", "rebate", "私保 rebate 还算不了", `${r.label} 4 月 1 日后的比例还没公布。`);
    else if (rebate < 0) b.issue("info", "rebate", `私保 rebate 要退回 ${money(-rebate)}`, `家庭收入在第 ${tier} 档，保险公司平时按更低的档位减了保费。想避免下一年再补，可以让保险公司调高档位。`);
    if (!health.length && p.hospitalAllYear === undefined) b.issue("check", "health", "没说有没有私人医院险", "请上传 Private Health Insurance Statement，或者在基本情况里回答。收入超过门槛又没有医院险，要多交 1%–1.5%。");
    // Medicare Levy Act s 8D(3): with a spouse, the surcharge only reaches someone whose own income for surcharge purposes is
    // above the amount that is also the levy's low-income threshold, however high the family's income is.
    const surcharge = (taxable: Cents, own: Cents, t: number) => bases.length > 1 && own <= r.medicareLower * 100 ? 0 : Math.round(((taxable + b.rfb) * MLS_RATE[t] * uninsured) / yearDays);
    const spared = bases.length > 1 && b.surchargeIncome <= r.medicareLower * 100;
    const mls = surcharge(b.taxable, b.surchargeIncome, tier);
    if (spared && tier && uninsured) b.issue("info", "mlsspared", "本人不用交 Medicare levy surcharge", `家庭收入在第 ${tier} 档，但本人用来算附加税的收入是 ${money(b.surchargeIncome)}，不超过 ${money(r.medicareLower * 100)}，所以本人免交。前提是整个财年都有配偶；年中才结婚或分开的，这条不适用。`);
    if (mls) b.issue("check", "mls", `要交 Medicare levy surcharge ${money(mls)}`, `家里有人 ${uninsured} 天没有合格的医院险，第 ${tier} 档税率 ${MLS_RATE[tier] * 100}%。家庭里每个人都要有医院险才能免。`);

    // Foreign income tax offset. Up to $1,000 needs no working. Above that the limit is the tax, Medicare levy and surcharge
    // before any offset, less the same figure had the foreign income not been earned (ITAA 1997 s 770-75).
    let fito = Math.min(b.foreignTax, 1_000_00);
    if (b.foreignTax > 1_000_00) {
      const cut = b.taxable - b.home;
      const [step1, step2] = [tax + medicare + mls, incomeTax(b.home, r) + medicareLevy(b.home, r) + surcharge(b.home, b.surchargeIncome - cut, tierOf(familyIncome - cut, family, wp.dependants, r))];
      fito = Math.min(b.foreignTax, Math.max(1_000_00, step1 - step2));
      b.issue("check", "fito", `海外已缴税 ${money(b.foreignTax)}，能抵 ${money(fito)}`,
        `超过 $1,000 要算上限。含海外收入时的税 ${money(step1)}（含 Medicare levy 和附加税，不减任何抵免），不含海外收入时 ${money(step2)}，差额 ${money(step1 - step2)}；差额不到 $1,000 的按 $1,000。${fito < b.foreignTax ? "超出上限的部分不能退，也不能留到以后年度。" : ""}这里只把“海外收入（税前）”这一类当作海外来源的收入，${cut ? "" : "现在这一类是空的，所以只给了 $1,000；"}填在工资、利息、股息、资本利得里的海外收入没有算进去，上限会偏低。海外收入要填扣掉相关费用之后的净额（贷款利息除外）。`);
    }
    // Applied last of the non-refundable offsets, and it also reduces the Medicare levy and the surcharge.
    // The sheet shows what to claim; what it is worth stops at the tax left to reduce.
    if (fito) b.lines.push({ section: "credit", field: "Foreign income tax offset – Offset amount", label: "海外税抵免", amount: fito, status: b.foreignPaper, source: fito < b.foreignTax ? `已缴 ${money(b.foreignTax)}，按上限计入` : "手动填写" });
    fito = Math.max(0, Math.min(fito, tax - offset - smallBusiness + medicare + mls));

    // Repayment income adds back the same things as income for surcharge purposes. No repayment is due when the Medicare
    // levy is reduced (HESA s 154-1(2)); only the single person's reduction is known here.
    const due = p.hasHelp && medicare >= Math.round(b.taxable * 0.02) ? helpRepayment(b.surchargeIncome, r) : 0;
    const help = p.helpDebt ? Math.min(due, p.helpDebt) : due;
    if (help) b.issue(p.helpDebt ? "info" : "check", "help", `学贷还款 ${money(help)} 已经算进结果`,
      `还款收入是 ${money(b.surchargeIncome)}：应税收入加回投资亏损、reportable fringe benefits 和 super。${r.label} 从 ${money(r.help.min * 100)} 起还，${money(r.help.upper * 100)} 以内每 $1 还 15 分，以上 17 分，最多是还款收入的 10%。myTax 会自己算，不用填。${p.helpDebt ? "" : "没填欠款余额，所以没有按余额封顶：欠款比这个数少的话，只还到还清为止。请在基本情况里填余额。"}家庭收入低到 Medicare levy 有家庭减免的不用还，这里没有判断。`);
    else if (p.hasHelp) b.issue("info", "help", "今年不用还学贷", `还款收入是 ${money(b.surchargeIncome)}。不用还的原因是没超过 ${money(r.help.min * 100)} 的起点，或者 Medicare levy 有低收入减免。`);
    const outcome = b.withheld + instalments + b.franking + (rebate ?? 0) - (tax - offset - smallBusiness - fito + medicare + mls) - help;
    if (b.abn && !instalments && b.abn.turnover >= 4_000_00 && outcome <= -1_000_00)
      b.issue("info", "abn:instalments", "明年 ATO 可能要求按季度预缴税", "经营和投资收入到 $4,000、要补的税到 $1,000，ATO 会自动把你加进 PAYG instalments。现在就把每笔收款里的税单独存起来。");
    return {
      person: p, lines: b.lines, rentNet: b.rentNet, surchargeIncome: b.surchargeIncome, taxable: b.taxable, tax, lito: offset,
      tests: b.tests, policies: health.flatMap((d) => d.parsed.lines.map((l) => ({ ...l, source: d.name }))), uninsured: cover.some((c) => c.days !== undefined) ? uninsured : undefined,
      medicare, mls, rebate, tier, abn: b.abn, smallBusiness, instalments, help, abnTax, credits: fito + b.franking, withheld: b.withheld, marginal: marginalRate(b.taxable, r), outcome,
    };
  });

  // Copying one return onto the other is the classic sign of a made-up claim.
  if (bases.length === 2) {
    const [a, b] = wp.persons;
    for (const w of a.work) {
      const same = b.work.find((x) => x.kind === w.kind && x.amount === w.amount && (x.hours ?? 0) === (w.hours ?? 0) && (w.amount > 0 || (w.hours ?? 0) > 0));
      if (same) issues.push({ key: `same:${w.id}`, level: "check", title: `两个人的「${WORK[w.kind].zh}」一模一样`, detail: "两个人的实际支出很少完全相同。请按各自的记录填。" });
    }
  }
  return { results, issues };
}
