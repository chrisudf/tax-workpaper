import { say, tr, type Text } from "../i18n.ts";
import type { Abn, AbnExpense, AbnExpenseKind, AbnIncome, Cents, Status } from "../model.ts";
import { money, showDate, sum } from "../util.ts";
import type { Issue } from "./property.ts";
import type { YearRules } from "./rules.ts";

/** `field` is the myTax business label. Under the PSI rules almost everything goes into one total instead. */
export const ABN_EXPENSE: Record<AbnExpenseKind, { zh: string; en: string; field: string; hint?: Text; noGst?: boolean }> = {
  materials: { zh: "材料、进货", en: "Materials and stock", field: "Purchases and other costs" },
  contractor: { zh: "付给分包商、佣金", en: "Subcontractors and commissions", field: "Contractor, sub-contractor and commission expenses" },
  wages: { zh: "员工工资（不含家人）", en: "Staff wages (not family)", field: "All other expenses", noGst: true, hint: { zh: "该预扣税却没扣的工资不能抵。给自己的钱不是工资，也不能抵。", en: "Wages you should have withheld tax from, but did not, are not deductible. Money you pay yourself is not wages and is not deductible either." } },
  superStaff: { zh: "员工的 super（不含自己）", en: "Super for staff (not your own)", field: "Superannuation expenses", noGst: true, hint: { zh: "自己的 super 填到下面“其他收入、抵扣和抵免”里。", en: 'Your own super goes under "Other income, deductions, offsets and credits" below.' } },
  associatePrincipal: { zh: "付给家人：做客户付钱要的活", en: "Paid to family: the work clients pay for", field: "All other expenses", noGst: true, hint: { zh: "金额要合理，和请外人差不多。", en: "The amount must be reasonable: about what you would pay an outsider." } },
  associateSupport: { zh: "付给家人：记账、开票等杂务", en: "Paid to family: bookkeeping, invoicing and other support work", field: "All other expenses", noGst: true, hint: { zh: "PSI 规则适用时不能抵。", en: "Not deductible when the PSI rules apply." } },
  rentPremises: { zh: "办公室、仓库租金（不是家里）", en: "Rent for an office or warehouse (not your home)", field: "Rent expenses" },
  homeOccupancy: { zh: "家里的房租、房贷利息、市政费", en: "Rent, mortgage interest and council rates for your home", field: "All other expenses", noGst: true, hint: { zh: "PSI 规则适用时不能抵。其他情况也要家里有一块专门的营业场所。", en: "Not deductible when the PSI rules apply. In other cases you still need a part of your home set aside as a place of business." } },
  homeHours: { zh: "在家办公（固定费率）", en: "Working from home (fixed rate)", field: "All other expenses" },
  homeRunning: { zh: "电话、网费、家里的电费、文具", en: "Phone, internet, home electricity and stationery", field: "All other expenses", hint: { zh: "用了在家办公固定费率就不能再报。", en: "Cannot be claimed if you use the working-from-home fixed rate." } },
  carKm: { zh: "用车：按公里", en: "Car: cents per kilometre", field: "Motor vehicle expenses (cents per kilometre)", hint: { zh: "每辆车最多 5,000 公里，要能说明公里数怎么算的。", en: "Up to 5,000 km per car. You must be able to show how you worked out the kilometres." } },
  carLogbook: { zh: "用车：按 logbook 的实际费用", en: "Car: actual costs with a logbook", field: "Motor vehicle expenses (logbook)", hint: { zh: "油费、保险、保养等。比例来自连续 12 周的 logbook。", en: "Fuel, insurance, servicing and so on. The business percentage comes from a logbook kept for 12 weeks in a row." } },
  asset: { zh: "设备、工具、电脑", en: "Equipment, tools and computers", field: "Depreciation expenses", hint: { zh: "低于 $20,000 的当年一次抵完，前提是用小企业简化折旧。", en: "Anything under $20,000 is written off in full this year, as long as you use simplified depreciation for small business." } },
  assetCar: { zh: "买车", en: "Buying a car", field: "Depreciation expenses", hint: { zh: "按公里报的车，不能再折旧。", en: "A car claimed by cents per kilometre cannot also be depreciated." } },
  repairs: { zh: "维修保养", en: "Repairs and maintenance", field: "Repairs and maintenance" },
  interest: { zh: "经营贷款利息", en: "Interest on business loans", field: "Interest expenses within Australia", noGst: true, hint: { zh: "ATO 的滞纳利息（GIC / SIC）不能抵。", en: "ATO interest charges (GIC / SIC) are not deductible." } },
  insurance: { zh: "职业责任险、公众责任险", en: "Professional indemnity and public liability insurance", field: "All other expenses" },
  accounting: { zh: "会计费、BAS 和报税费", en: "Accounting, BAS and tax return fees", field: "All other expenses" },
  other: { zh: "其他（软件、广告、培训、差旅等）", en: "Other (software, advertising, training, travel and so on)", field: "All other expenses" },
};
export const VIA: Record<AbnIncome["via"], { zh: string; en: string; psi: string; business: string }> = {
  invoice: { zh: "自己开票", en: "You invoice the client", psi: "PSI – Other", business: "Other business income" },
  labourHire: { zh: "劳务中介（labour hire）", en: "Labour hire firm", psi: "PSI – Labour hire or other specified payments", business: "Labour hire or other specified payments" },
  voluntary: { zh: "约定预扣税（voluntary agreement）", en: "Voluntary agreement to withhold tax", psi: "PSI – Voluntary agreement", business: "Voluntary agreement" },
  noAbn: { zh: "没报 ABN 被扣了税", en: "Tax withheld because no ABN was quoted", psi: "PSI – ABN not quoted", business: "ABN not quoted" },
};
export const LOSS_TEST: Record<NonNullable<Abn["lossTest"]>, { zh: string; en: string; code: string }> = {
  profit: { zh: "过去 5 年（含今年）有 3 年盈利", en: "A profit in 3 of the past 5 years (including this one)", code: "2: Business activity has produced a profit 3 out of the past 5 years" },
  property: { zh: "经营用的房地产至少值 $500,000（不含自住房）", en: "Real property used in the business worth at least $500,000 (not your home)", code: "3: The value of real property is at least $500,000" },
  assets: { zh: "其他经营资产至少值 $100,000（不含车）", en: "Other business assets worth at least $100,000 (not cars)", code: "4: Other assets used on a continuing basis is at least $100,000" },
  none: { zh: "都不符合", en: "None of these", code: "8: None of the codes apply – loss deferred" },
};
/** "3 hours", "1 hour". */
export const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
const MAX_INCOME = 250_000_00, MIN_ASSESSABLE = 20_000_00, GST_THRESHOLD = 75_000_00, SMALL = 5_000_000_00, KM_CAP = 5_000;

type Part = "psi" | "business";
export interface AbnLine { part: Part; type: "income" | "expense"; field: string; label: string; amount: Cents; status: Status; source: string; kind?: AbnExpenseKind }
export interface AbnRow { section: string; field: string; label: string; value: Cents | string; status?: Status; source: string }
export interface AbnResult {
  /** none = no personal services income; unanswered counts as "applies" until the questions are answered. */
  psi: "none" | "unanswered" | "applies" | "business";
  /** Largest client's share of the PSI, 0 to 1. */
  topShare: number; topClient: string;
  turnover: Cents; gstCollected: Cents; gstCredits: Cents;
  lines: AbnLine[]; denied: { label: string; amount: Cents }[];
  psiNet: Cents; businessNet: Cents; net: Cents;
  /** Loss that may not be used this year. */
  deferred: Cents;
  /** What goes into taxable income. */
  counted: Cents;
  /** What is left in the small business pool after this year's deduction: next year's opening balance. */
  poolClosing: Cents;
  smallBusinessIncome: Cents; withheld: Cents; instalments: Cents;
  rows: AbnRow[];
}

const clientKey = (s: string) => s.toLowerCase().replace(/\b(pty|ltd|limited|inc|the)\b/g, "").replace(/[^\p{L}\p{N}]/gu, "");

/** Which of the four tests make this a personal services business. `undefined` = a question is still open. */
export function psiTest(abn: Abn): Pick<AbnResult, "psi" | "topShare" | "topClient"> & { open?: "kind" | "results" | "clients" | "others" | "unrelated" } {
  const ex = (i: AbnIncome) => exGst(i.amount, !!abn.gstRegistered && i.gst);
  const psi = abn.income.filter((i) => i.amount > 0 && i.psi !== false);
  const total = sum(psi.map(ex));
  const byClient = new Map<string, { name: string; amount: Cents }>();
  for (const i of psi) {
    const k = clientKey(i.client);
    byClient.set(k, { name: i.client, amount: (byClient.get(k)?.amount ?? 0) + ex(i) });
  }
  const top = [...byClient.values()].sort((a, b) => b.amount - a.amount)[0];
  const facts = { topShare: total ? top.amount / total : 0, topClient: top?.name ?? "" };
  if (!psi.length) return { psi: "none", ...facts };
  if (psi.some((i) => i.psi === undefined)) return { psi: "unanswered", open: "kind", ...facts };
  if (abn.determination || abn.results) return { psi: "business", ...facts };
  if (abn.results === undefined) return { psi: "unanswered", open: "results", ...facts };
  if (psi.length > 1 && psi.some((i) => !clientKey(i.client))) return { psi: "unanswered", open: "clients", ...facts };
  if (facts.topShare >= 0.8) return { psi: "applies", ...facts };
  // Clients found through a labour-hire firm do not count towards the unrelated clients test.
  const direct = new Set(psi.filter((i) => i.via !== "labourHire").map((i) => clientKey(i.client))).size;
  if (abn.employment || abn.premises || (abn.unrelated && direct >= 2)) return { psi: "business", ...facts };
  if (abn.unrelated) return { psi: "unanswered", open: "unrelated", ...facts };
  if ([abn.unrelated, abn.employment, abn.premises].includes(undefined)) return { psi: "unanswered", open: "others", ...facts };
  return { psi: "applies", ...facts };
}

const exGst = (amount: Cents, has: boolean): Cents => (has ? amount - Math.round(amount / 11) : amount);

export function computeAbn(abn: Abn, r: YearRules, ctx: {
  issue: (level: Issue["level"], key: string, title: string, detail: string) => void;
  /** Hours already claimed as an employee working from home. */
  employeeHours: number;
  /** Phone, internet and stationery claimed as an employee. */
  employeeRunning: Cents; employeeCar: boolean;
  /** Income for the $250,000 loss requirement, without this business. */
  otherIncome: Cents;
}): AbnResult {
  const issue: typeof ctx.issue = (level, key, title, detail) => ctx.issue(level, `abn:${key}`, title, detail);
  const registered = !!abn.gstRegistered;
  const income = abn.income.filter((i) => i.amount > 0);
  const spent = abn.expenses.filter((e) => e.amount > 0 || e.hours || e.km);
  const turnover = sum(income.map((i) => exGst(i.amount, registered && i.gst)));
  const gstCollected = sum(income.map((i) => i.amount)) - turnover;

  // --- GST ---------------------------------------------------------------------------------------------------------
  if (income.length && abn.gstRegistered === undefined) issue("fix", "gst", tr("ABN 注册 GST 了吗？", "Is the ABN registered for GST?"), tr("注册了的话，收入和支出都要先去掉 GST。在回答之前，按没有注册算。", "If it is, GST has to be taken out of both income and expenses first. Until you answer, it is treated as not registered."));
  if (abn.gstRegistered === false && turnover >= GST_THRESHOLD)
    issue("fix", "gstneeded", tr(`营业额 ${money(turnover)}，应该已经要注册 GST`, `Turnover is ${money(turnover)}, so you should already be registered for GST`), tr("任意连续 12 个月到 $75,000，必须在 21 天内注册。该注册没注册的，ATO 可以从应注册那天起追缴已收金额的 1/11。给海外客户做的活可能不算进去。请先处理注册，再回来选“已注册”。", 'Once turnover reaches $75,000 in any 12 months in a row, you must register within 21 days. If you should have registered and did not, the ATO can collect 1/11 of what you were paid from the day you should have registered. Work for overseas clients may not count towards the $75,000. Sort out the registration first, then come back and choose "Registered".'));
  else if (abn.gstRegistered === false && turnover >= GST_THRESHOLD * 0.85) issue("info", "gstnear", tr(`营业额 ${money(turnover)}，快到 GST 注册线了`, `Turnover is ${money(turnover)}, close to the GST registration threshold`), tr("任意连续 12 个月到 $75,000（不是按财年算），必须在 21 天内注册。", "Once turnover reaches $75,000 in any 12 months in a row (not per income year), you must register within 21 days."));
  if (turnover >= SMALL) issue("fix", "big", tr("营业额超过 $5,000,000", "Turnover is over $5,000,000"), tr("小企业的抵免和简化折旧可能不适用，这个工具算不了。", "The small business income tax offset and simplified depreciation may not apply. This tool cannot work that out."));

  // --- PSI ---------------------------------------------------------------------------------------------------------
  const t = psiTest(abn);
  const share = `${(t.topShare * 100).toFixed(0)}%`;
  if (!income.length && !spent.length) issue("fix", "empty", tr("勾了 ABN 收入，但还没有填", "ABN income is ticked, but nothing has been entered"), tr("在“工作支出、ABN 和其他”里填收入和支出；没有的话，到基本情况里取消勾选。", 'Enter the income and expenses in step 4 ("Work expenses, ABN and other"). If there is none, untick it in the "Basics" step.'));
  if (t.open === "kind") issue("fix", "psikind", tr("有收入还没说是不是 PSI（个人劳务收入）", "Some income does not yet say whether it is PSI (personal services income)"), tr("一份合同的钱如果一半以上是买你的手艺和时间，就是 PSI。在回答之前，按 PSI 规则适用来算。", "If more than half of what a contract pays is for your skills and time, it is PSI. Until you answer, the figures assume the PSI rules apply."));
  if (t.open === "results") issue("fix", "results", tr("还没做 results test", "The results test has not been done yet"), tr("至少 75% 的 PSI 要同时满足三条：按成果付款、需要的工具自己出、做错了自己花钱改。按小时或按天收费的通常不符合。在回答之前，按 PSI 规则适用来算。", "At least 75% of your PSI must meet all three conditions: you are paid for a result, you supply the tools the work needs, and you fix mistakes at your own cost. Work charged by the hour or by the day usually does not qualify. Until you answer, the figures assume the PSI rules apply."));
  if (t.open === "clients") issue("fix", "clients", tr("有收入没写客户名字", "Some income has no client name"), tr("要看有没有 80% 以上来自同一个客户。同一集团的公司算一个客户，写同一个名字。", "The names are needed to see whether 80% or more comes from one client. Companies in the same group count as one client, so give them the same name."));
  if (t.open === "others") issue("fix", "othertests", tr("还有 PSI 测试没回答", "Some PSI tests have not been answered"), tr(`最大的客户占 ${share}，不到 80%，所以只要再通过一个测试，PSI 规则就不适用。`, `Your largest client makes up ${share}, which is under 80%, so passing just one more test means the PSI rules do not apply.`));
  if (t.open === "unrelated") issue("fix", "unrelated", tr("unrelated clients test 还差客户", "The unrelated clients test needs more clients"), tr("要有两个以上互不相关的客户，而且是公开招揽来的。通过劳务中介来的不算。现在填的不够，请改答案或补上客户。", "You need two or more clients who are not related to each other, and they must have come from offering your services to the public. Clients found through a labour hire firm do not count. What is entered is not enough: change the answer or add the missing clients."));
  if (t.psi === "applies") {
    issue("info", "psiapplies", tr("PSI 规则适用", "The PSI rules apply"), tr(`${t.topShare >= 0.8 ? `${share} 的 PSI 来自「${t.topClient || "同一个客户"}」，达到 80%，其他测试不能自己判断。` : "四个测试都没通过。"}能抵的支出和员工差不多，也没有小企业抵免。收入照样全部算你本人的。`, `${t.topShare >= 0.8 ? `${share} of your PSI comes from ${t.topClient ? `"${t.topClient}"` : "one client"}, which reaches 80%, so you cannot apply the other tests yourself. ` : "None of the four tests is passed. "}You can deduct about the same expenses as an employee, and there is no small business income tax offset. All of the income still counts as your own.`));
    if (t.topShare >= 0.8) issue("info", "superowed", tr("对方可能该给你付 super", "The client may owe you super"), tr("合同主要是买你的劳动时，有 ABN 也可能算作 super 意义上的员工。可以用 ATO 的员工 / 承包商工具查一下。", "When a contract is mainly for your labour, you can count as an employee for super purposes even with an ABN. The ATO's employee or contractor tool can help you check."));
  }
  if (t.psi === "business" && abn.results && !abn.determination && income.some((i) => i.psi && i.via === "labourHire"))
    issue("check", "hourly", tr("劳务中介的活很难通过 results test", "Labour hire work rarely passes the results test"), tr("这类合同通常按小时付钱，返工也不用自己承担。请再看一遍合同，按实际做法回答。", "These contracts usually pay by the hour, and you do not bear the cost of fixing mistakes. Read the contract again and answer according to what actually happens."));
  if (t.psi === "business") issue("info", "psievidence", tr("PSI 测试要留证据", "Keep evidence for the PSI tests"), abn.determination ? tr("留好 ATO 的 PSB determination，确认它覆盖了赚 PSI 的整段时间。", "Keep the ATO's PSB determination and check that it covers the whole period in which you earned the PSI.") : tr("留好合同、报价单、广告和客户名单。每个财年都要重新判断。", "Keep contracts, quotes, advertising and a list of clients. The tests have to be worked through again every income year."));

  const rule = t.psi === "applies" || t.psi === "unanswered";
  const partOf = (i: AbnIncome): Part => (rule && i.psi !== false ? "psi" : "business");
  const parts = new Set(income.map(partOf));
  const only: Part | undefined = parts.size === 2 ? undefined : parts.has("psi") ? "psi" : "business";
  const lines: AbnLine[] = [];
  for (const i of income)
    lines.push({ part: partOf(i), type: "income", field: VIA[i.via][partOf(i)], label: i.client || tr("（没写客户）", "(no client name)"), amount: exGst(i.amount, registered && i.gst), status: "estimate", source: registered && i.gst ? tr(`${money(i.amount)} 含 GST`, `${money(i.amount)} including GST`) : tr("手动填写", "Typed in by hand") });
  for (const i of income) {
    if (i.withheld && i.via === "invoice") issue("check", `withheld:${i.id}`, tr(`「${i.client || "没写客户"}」扣了税，却选了“自己开票”`, `Tax was withheld from ${i.client ? `"${i.client}"` : "the income with no client name"}, but the type chosen is "${VIA.invoice.en}"`), tr("普通发票不会被扣税。请看付款凭证（payment summary），改成对应的类型。", "Tax is not withheld from ordinary invoices. Check the payment summary and change the type to match."));
    if (i.withheld > i.amount) issue("fix", `withheldmax:${i.id}`, tr(`「${i.client || "没写客户"}」扣的税比收入还多`, `The tax withheld from ${i.client ? `"${i.client}"` : "the income with no client name"} is more than the income`), tr("收入要填扣税之前的总额。", "Enter the income as the total before tax was withheld."));
  }

  // --- Expenses ------------------------------------------------------------------------------------------------------
  const hours = sum(spent.filter((e) => e.kind === "homeHours").map((e) => e.hours ?? 0));
  const denied: AbnResult["denied"] = [];
  let gstCredits = 0;
  const unsplit: string[] = [];
  const put = (part: Part, e: AbnExpense, amount: Cents, source: string) => {
    if (amount) lines.push({ part, type: "expense", kind: e.kind, field: part === "psi" ? psiField(e.kind) : ABN_EXPENSE[e.kind].field, label: e.note || say(ABN_EXPENSE[e.kind]), amount, status: "estimate", source });
  };

  // Assets first: whether the pool is written off depends on all of them together.
  const dated = (e: AbnExpense) => !!e.date && e.date >= r.period.from && e.date <= r.period.to;
  const costOf = (e: AbnExpense) => {
    const car = e.kind === "assetCar";
    const credit = registered && e.gst ? Math.round(((car ? Math.min(e.amount, r.carLimit) : e.amount) / 11) * (e.businessPct / 100)) : 0;
    const cost = e.amount - credit;
    return { credit, cost, business: Math.round(((car ? Math.min(cost, r.carLimit) : cost) * e.businessPct) / 100), capped: car && cost > r.carLimit };
  };
  const assets = spent.filter((e) => (e.kind === "asset" || e.kind === "assetCar") && dated(e)).map((e) => ({ e, ...costOf(e) }));
  const pooled = assets.filter((a) => a.cost >= r.assetLimit);
  const pool = abn.poolOpening + sum(pooled.map((a) => a.business));
  const lowPool = pool < r.assetLimit;

  for (const e of spent) {
    const info = ABN_EXPENSE[e.kind], name = e.note || say(info);
    const part = only ?? e.part ?? "psi";
    if (!only && !e.part) unsplit.push(name);
    if (part === "psi" && (e.kind === "homeOccupancy" || e.kind === "associateSupport")) {
      denied.push({ label: name, amount: Math.round((e.amount * e.businessPct) / 100) });
      continue;
    }
    if (e.kind === "homeHours") {
      if (r.wfhRate === null) issue("fix", "homerate", tr(`${r.label} 的在家办公费率还没公布`, `The working-from-home rate for ${r.label} has not been published yet`), tr("ATO 公布之后才能算，现在没有计入。", "It can only be worked out once the ATO publishes the rate. Not counted for now."));
      else put(part, e, Math.round((e.hours ?? 0) * r.wfhRate), tr(`${e.hours ?? 0} 小时 × $${(r.wfhRate / 100).toFixed(2)}`, `${plural(e.hours ?? 0, "hour")} × $${(r.wfhRate / 100).toFixed(2)}`));
    } else if (e.kind === "homeRunning" && hours > 0) {
      issue("check", `homedouble:${e.id}`, tr(`「${name}」${money(e.amount)} 不能和在家办公一起报`, `"${name}" (${money(e.amount)}) cannot be claimed together with working from home`), tr("固定费率已经包含电话、网费、电费、文具和耗材。这笔没有计入。", "The fixed rate already covers phone, internet, electricity, stationery and consumables. This amount is not counted."));
    } else if (e.kind === "carKm") {
      const km = Math.min(e.km ?? 0, KM_CAP);
      put(part, e, Math.round(km * r.centsPerKm), tr(`${km} 公里 × $${(r.centsPerKm / 100).toFixed(2)}`, `${km} km × $${(r.centsPerKm / 100).toFixed(2)}`));
      if ((e.km ?? 0) > KM_CAP) issue("check", `kmcap:${e.id}`, tr("按公里报最多 5,000 公里", "Cents per kilometre is limited to 5,000 km"), tr(`填了 ${e.km} 公里，只算了 5,000。开得多的话，用 logbook 报实际费用通常更划算。`, `You entered ${e.km} km, and only 5,000 are counted. If you drive a lot, claiming actual costs with a logbook usually gives a bigger deduction.`));
    } else if (e.kind === "asset" || e.kind === "assetCar") {
      const a = assets.find((x) => x.e === e);
      if (!a) {
        issue("fix", `assetdate:${e.id}`, tr(`「${name}」要填开始使用的日期`, `"${name}" needs the date you started using it`), e.date ? tr(`${showDate(e.date)} 不在本财年。以前年度买的，没抵完的余额填到“资产池期初余额”。现在没有计入。`, `${showDate(e.date)} is not in this income year. For something bought in an earlier year, enter the balance not yet deducted under "Small business pool opening balance". Not counted for now.`) : tr("看的是开始使用那天，不是付款那天。填好之前没有计入。", "What matters is the day you started using it, not the day you paid. Not counted until this is filled in."));
        continue;
      }
      gstCredits += a.credit;
      const pct = e.businessPct === 100 ? "" : tr(`，经营用途 ${e.businessPct}%`, `, ${e.businessPct}% business use`);
      if (a.cost < r.assetLimit) put(part, e, a.business, tr(`一次抵完：成本 ${money(a.cost)}，低于 ${money(r.assetLimit)}${pct}`, `Written off in full: cost ${money(a.cost)}, under ${money(r.assetLimit)}${pct}`));
      else put(part, e, lowPool ? a.business : Math.round(a.business * 0.15), tr(`放进资产池：成本 ${money(a.cost)}${a.capped ? `，按车价上限 ${money(r.carLimit)} 算` : ""}${pct}，${lowPool ? `池里合计 ${money(pool)}，低于上限，一次抵完` : "第一年抵 15%"}`, `Added to the small business pool: cost ${money(a.cost)}${a.capped ? `, counted up to the car limit of ${money(r.carLimit)}` : ""}${pct}, ${lowPool ? `pool total ${money(pool)} is under the limit, so written off in full` : "15% deducted in the first year"}`));
    } else {
      const portion = Math.round((e.amount * e.businessPct) / 100);
      const amount = exGst(portion, registered && e.gst && !info.noGst);
      gstCredits += portion - amount;
      put(part, e, amount, tr(`${money(e.amount)}${e.businessPct === 100 ? "" : `，经营用途 ${e.businessPct}%`}${portion === amount ? "" : "，已去掉 GST"}`, `${money(e.amount)}${e.businessPct === 100 ? "" : `, ${e.businessPct}% business use`}${portion === amount ? "" : ", GST taken out"}`));
    }
  }
  const home: Part = only ?? "business";
  if (abn.poolOpening) lines.push({ part: home, type: "expense", kind: "asset", field: home === "psi" ? psiField("asset") : ABN_EXPENSE.asset.field, label: tr("资产池期初余额", "Small business pool opening balance"), amount: lowPool ? abn.poolOpening : Math.round(abn.poolOpening * 0.3), status: "estimate", source: tr(`${money(abn.poolOpening)}，${lowPool ? "池里合计低于上限，一次抵完" : "每年抵 30%"}`, `${money(abn.poolOpening)}, ${lowPool ? "pool total is under the limit, so written off in full" : "30% deducted each year"}`) });
  if (abn.priorLoss) lines.push({ part: home, type: "expense", field: home === "psi" ? psiField("other") : "Deferred non-commercial business losses from a prior year", label: tr("以前年度推迟的亏损", "Deferred loss from earlier years"), amount: abn.priorLoss, status: "estimate", source: tr("手动填写，看去年税表的 Loss details", "Typed in by hand; see Loss details in last year's tax return") });
  if (unsplit.length) issue("fix", "split", tr("有支出没说属于哪类收入", "Some expenses do not say which income they belong to"), tr(`今年既有受 PSI 规则限制的收入，也有其他经营收入，两部分要分开报：${unsplit.join("、")}。没选之前都算在 PSI 里。`, `This year you have income covered by the PSI rules and other business income, and the two are reported separately: ${unsplit.join(", ")}. Until you choose, these are all counted under PSI.`));
  if (denied.length) issue("info", "denied", tr(`有 ${money(sum(denied.map((d) => d.amount)))} 在 PSI 规则下不能抵`, `${money(sum(denied.map((d) => d.amount)))} is not deductible under the PSI rules`), tr(`${denied.map((d) => `${d.label} ${money(d.amount)}`).join("、")}，没有计入。`, `Not counted: ${denied.map((d) => `${d.label} ${money(d.amount)}`).join(", ")}.`));
  if (hours && ctx.employeeHours) issue("check", "hoursboth", tr("上班和 ABN 都报了在家办公", "Working from home is claimed for both your job and the ABN"), tr(`上班 ${ctx.employeeHours} 小时，ABN ${hours} 小时。同一个小时只能算一次，工时记录要分得清。`, `${plural(ctx.employeeHours, "hour")} for your job and ${plural(hours, "hour")} for the ABN. The same hour can only be counted once, and your record of hours must keep the two apart.`));
  const ownRunning = sum(spent.filter((e) => e.kind === "homeRunning").map((e) => e.amount));
  if ((hours && ctx.employeeRunning) || (ctx.employeeHours && ownRunning)) issue("check", "runningboth", tr("在家办公固定费率和电话、网费可能重复", "The working-from-home fixed rate and phone or internet costs may overlap"), tr("上班和 ABN 一边用了固定费率，另一边又单独报了电话、网费或文具。固定费率已经包含这些，同一张账单不能再报一次。两笔目前都计入了。", "Between your job and the ABN, one side uses the fixed rate and the other claims phone, internet or stationery separately. The fixed rate already covers these, so the same bill cannot be claimed again. Both amounts are counted for now."));
  const km = spent.filter((e) => e.kind === "carKm"), kmTotal = sum(km.map((e) => e.km ?? 0));
  if (km.length > 1 && kmTotal > KM_CAP) issue("check", "kmrows", tr(`按公里的用车有 ${km.length} 行，合计 ${kmTotal} 公里`, `Cents per kilometre is claimed on ${km.length} rows, ${kmTotal} km in total`), tr("上限是每辆车 5,000 公里，不是每行。同一辆车请合成一行；确实是不同的车才可以分开。", "The limit is 5,000 km per car, not per row. Put the same car on one row. Keep rows separate only if they really are different cars."));
  if (registered && income.some((i) => !i.gst)) issue("check", "gstfree", tr("有收入没勾“含 GST”", "Some income is not ticked as including GST"), tr(`${income.filter((i) => !i.gst).map((i) => i.client || "没写客户").join("、")} 按不含 GST 全额算作收入。海外客户等免 GST 的才这样填，或者填的本来就是不含税金额。`, `${income.filter((i) => !i.gst).map((i) => i.client || "(no client name)").join(", ")}: the full amount is counted as income, with no GST taken out. Enter income this way only when it is GST-free, such as from overseas clients, or when the amount you typed already excludes GST.`));
  const has = (k: AbnExpenseKind) => lines.some((l) => l.kind === k);
  if (has("carKm") && (has("carLogbook") || has("assetCar") || ctx.employeeCar)) issue("check", "carboth", tr("同一辆车不能用两种办法报", "One car cannot be claimed under two methods"), tr("按公里的费率已经包含油费、保险、保养和折旧，而且每辆车全年（上班加经营）合计最多 5,000 公里。是两辆不同的车才可以分开报。", "The cents per kilometre rate already covers fuel, insurance, servicing and depreciation, and each car is limited to 5,000 km for the whole year (job and business together). Separate claims are only allowed for two different cars."));
  if (has("homeOccupancy")) issue("check", "occupancy", tr("家里的房租、房贷利息、市政费要慎重", "Take care claiming rent, mortgage interest and council rates for your home"), tr("家里要有一块明显是营业场所、基本不作私人用途的地方才能抵。自住房报了这一项，以后卖房可能要交一部分资本利得税。", "These are only deductible if part of your home is clearly a place of business and is hardly used privately. If you claim this for a home you own, part of the capital gain may be taxed when you sell."));
  if (registered) issue("info", "bas", tr(`GST 和全年 BAS 对一下`, "Check the GST against the year's BAS"), tr(`按这里的数字，收到的 GST 是 ${money(gstCollected)}，可以抵回的是 ${money(gstCredits)}，相差 ${money(gstCollected - gstCredits)}。和四个季度 BAS 的合计应该差不多；差很多说明漏了发票，或者两边用的记账时间不一样。`, `On these figures, GST collected is ${money(gstCollected)}, GST credits are ${money(gstCredits)}, and the difference is ${money(gstCollected - gstCredits)}. That should be close to the total of your four quarterly BAS. A large gap means an invoice is missing, or the two record things at different times.`));

  // --- Result and loss rules ---------------------------------------------------------------------------------------
  const netOf = (part: Part) => sum(lines.filter((l) => l.part === part).map((l) => (l.type === "income" ? l.amount : -l.amount)));
  const [psiNet, businessNet] = [netOf("psi"), netOf("business")];
  const net = psiNet + businessNet;
  let deferred = 0, lossCode = "";
  if (net < 0) {
    const rich = ctx.otherIncome >= MAX_INCOME;
    const passes = turnover >= MIN_ASSESSABLE || (abn.lossTest && abn.lossTest !== "none");
    lossCode = rich || !passes ? LOSS_TEST.none.code : turnover >= MIN_ASSESSABLE ? "1: Assessable income is at least $20,000" : LOSS_TEST[abn.lossTest!].code;
    if (rich || !passes) deferred = -net;
    if (!rich && turnover < MIN_ASSESSABLE && !abn.lossTest) issue("fix", "losstest", tr(`ABN 亏了 ${money(-net)}，能不能抵其他收入？`, `The ABN made a loss of ${money(-net)}. Can it be offset against other income?`), tr("经营收入不到 $20,000，要看另外三个条件。请在 ABN 那一栏回答。回答之前，按不能抵、推迟到以后年度来算。", "Business income is under $20,000, so three other conditions have to be checked. Answer in the ABN section. Until you answer, the loss is treated as deferred to later years and not offset."));
    else if (deferred) issue("info", "deferred", tr(`ABN 亏损 ${money(deferred)} 要推迟`, `The ABN loss of ${money(deferred)} has to be deferred`), tr(`${rich ? "用来判断的收入到了 $250,000，亏损不能抵工资等其他收入。" : "四个条件都不符合，亏损不能抵工资等其他收入。"}记下这个数字，明年同一个生意有利润时可以抵。作家、艺术家和农业有例外，这里没有处理。`, `${rich ? "Your income for this test has reached $250,000, so the loss cannot be offset against salary or other income. " : "None of the four conditions is met, so the loss cannot be offset against salary or other income. "}Keep a note of this figure: it can be used next year if the same business makes a profit. There are exceptions for authors, artists and primary production, which this tool does not handle.`));
    else issue("check", "loss", tr(`ABN 亏了 ${money(-net)}，已经抵了其他收入`, `The ABN made a loss of ${money(-net)}, which has been offset against other income`), tr("前提是真的在做生意：有盈利的打算，不是爱好。开张之前的花费一般也不在这里抵。", "This assumes you really are running a business: you intend to make a profit and it is not a hobby. Costs from before the business started are generally not deducted here either."));
  }
  const counted = net + deferred;
  const accounting = sum(lines.filter((l) => l.part === "business" && l.kind === "accounting").map((l) => l.amount));
  const smallBusinessIncome = net > 0 && turnover < SMALL ? Math.max(0, businessNet + accounting) : 0;
  const withheld = sum(income.map((i) => i.withheld));

  // --- What to type into myTax -------------------------------------------------------------------------------------
  const rows: AbnRow[] = [];
  const row = (section: string, field: string, label: string, value: Cents | string, source = "", status?: Status) => rows.push({ section, field, label, value, source, ...(status && { status }) });
  const [INFO, PSI, BIZ, LOSS, OFFSET] = ["Business and professional items", "Personal services income", "Business income or losses", "Loss details", "Offsets"];
  const yes = (v: unknown) => (v === undefined ? tr("（没回答）", "(not answered)") : v ? "Yes" : "No");
  if (income.length || spent.length) {
    const anyPsi = t.psi !== "none";
    row(INFO, "Did you receive any personal services income?", tr("有没有 PSI", "Any PSI"), yes(anyPsi));
    if (anyPsi) {
      row(INFO, "Did you satisfy the results test?", tr("results test", "Results test"), yes(abn.results));
      if (!abn.results) row(INFO, "Have you received a personal services business determination(s)?", tr("ATO 的 PSB determination", "PSB determination from the ATO"), yes(!!abn.determination));
      if (!abn.results && !abn.determination) {
        row(INFO, "Did you receive 80% or more of your PSI from one source?", tr("80% 规则", "80% rule"), yes(t.topShare >= 0.8), tr(`最大的客户占 ${share}`, `Largest client: ${share}`));
        if (t.topShare < 0.8) {
          row(INFO, "Did you satisfy the unrelated clients test?", tr("不相关客户测试", "Unrelated clients test"), yes(abn.unrelated));
          row(INFO, "Did you satisfy the employment test?", tr("雇佣测试", "Employment test"), yes(abn.employment));
          row(INFO, "Did you satisfy the business premises test?", tr("营业场所测试", "Business premises test"), yes(abn.premises));
        }
      }
    }
    row(INFO, "Main business or professional activity", tr("主要业务", "Main business activity"), abn.activity || tr("（没填）", "(not entered)"), tr("在 myTax 里选最接近的一项", "Choose the closest option in myTax"));
  }
  for (const part of ["psi", "business"] as const) {
    const mine = lines.filter((l) => l.part === part), section = part === "psi" ? PSI : BIZ;
    for (const type of ["income", "expense"] as const)
      for (const field of new Set(mine.filter((l) => l.type === type).map((l) => l.field))) {
        const ls = mine.filter((l) => l.type === type && l.field === field);
        row(section, field, type === "income" ? tr("收入", "Income") : tr("支出", "Expenses"), sum(ls.map((l) => l.amount)), ls.map((l) => `${l.label} ${money(l.amount)}`).join(tr("；", "; ")), "estimate");
      }
    for (const via of new Set(income.filter((i) => partOf(i) === part && i.withheld).map((i) => i.via)))
      row(section, `Tax withheld – ${VIA[via].business}`, tr("已扣的税", "Tax withheld"), sum(income.filter((i) => partOf(i) === part && i.via === via).map((i) => i.withheld)), tr("填在 Business income statements and payment summaries，myTax 会带过来", "Enter it under Business income statements and payment summaries and myTax brings it across"), "estimate");
    if (mine.length) row(section, part === "psi" ? "Net personal services income" : "Total net non-primary production income or loss from business", tr("净额（myTax 自己算）", "Net amount (myTax works it out)"), part === "psi" ? psiNet : businessNet, tr("用来核对", "For checking"), "estimate");
  }
  const instant = sum(assets.filter((a) => a.cost < r.assetLimit && has(a.e.kind)).map((a) => a.business));
  const fromPool = sum(lines.filter((l) => l.kind === "asset" || l.kind === "assetCar").map((l) => l.amount)) - instant;
  if (instant) row(BIZ, "Small business entity simplified depreciation – Deduction for certain assets", tr("其中：一次抵完的设备", "Of which: equipment written off in full"), instant, tr("上面的折旧已经包含，这里再填一次，不会重复抵", "Already included in the depreciation above; entering it again here does not deduct it twice"), "estimate");
  if (fromPool) row(BIZ, "Small business entity simplified depreciation – Deduction for general small business pool", tr("其中：资产池", "Of which: small business pool"), fromPool, tr("上面的折旧已经包含，这里再填一次，不会重复抵", "Already included in the depreciation above; entering it again here does not deduct it twice"), "estimate");
  const wages = sum(lines.filter((l) => l.part === "business" && (l.kind === "wages" || l.kind === "associatePrincipal" || l.kind === "associateSupport")).map((l) => l.amount));
  if (wages) row(BIZ, "Total salary and wage expenses", tr("其中：工资", "Of which: wages"), wages, tr("上面的支出已经包含，代码选 A（All other expenses）", "Already included in the expenses above; choose code A (All other expenses)"), "estimate");
  if (net < 0) {
    row(LOSS, "Type of loss", tr("亏损类型", "Type of loss"), lossCode);
    row(LOSS, deferred ? "Non-primary production – your share of total deferred non-commercial loss" : "Non-primary production – your share of total loss", deferred ? tr("推迟到以后年度的亏损", "Loss deferred to later years") : tr("今年可以抵的亏损", "Loss you can use this year"), -net, "", "estimate");
    if (abn.priorLoss) row(LOSS, "Amount of deferred loss from prior year included in the above amount(s)", tr("其中以前年度推迟的", "Of which: deferred from earlier years"), Math.min(abn.priorLoss, -net), "", "estimate");
  }
  if (smallBusinessIncome) row(OFFSET, "Small business income tax offset – Net small business income (from sole trading activities)", tr("小企业抵免用的净收入", "Net income for the small business income tax offset"), smallBusinessIncome, accounting ? tr(`经营净额加回会计和报税费 ${money(accounting)}`, `Net business income with accounting and tax return fees of ${money(accounting)} added back`) : tr("经营净额", "Net business income"), "estimate");

  return { psi: t.psi, topShare: t.topShare, topClient: t.topClient, turnover, gstCollected, gstCredits, lines, denied, psiNet, businessNet, net, deferred, counted, poolClosing: lowPool ? 0 : pool - Math.round(abn.poolOpening * 0.3) - sum(pooled.map((a) => Math.round(a.business * 0.15))), smallBusinessIncome, withheld, instalments: abn.instalments, rows };
}

const psiField = (k: AbnExpenseKind) => (k === "associatePrincipal" ? "Deductions for payments to associates for principal work" : "Total amount of other deductions against PSI");

/** 16% of the tax on the business share of taxable income, up to $1,000 (s 328-360). */
export const smallBusinessOffset = (income: Cents, taxable: Cents, tax: Cents): Cents =>
  income > 0 && taxable > 0 ? Math.min(1_000_00, Math.round(tax * Math.min(1, income / taxable) * 0.16)) : 0;
