import type { AgentStatement, AssetChoice, Cents, Doc, ISODate, Parsed, Period, Property, RentalCategory, Status, Workpaper } from "../model.ts";
import { addDays, addMonths, addressKey, daysBetween, daysIn, matchAddress, maxDate, minDate, money, showDate, showPeriod, sum, uncovered } from "../util.ts";
import { writeOff, type Asset } from "./assets.ts";
import { RENTAL } from "./categories.ts";
import { borrowingDeduction, topUpOf, type LoanYear } from "./loans.ts";
import type { YearRules } from "./rules.ts";

/** fix = the result is wrong or incomplete until this is settled; check = a person has to decide; info = good to know. */
export interface Issue { key: string; level: "fix" | "check" | "info"; title: string; detail: string; propertyId?: string; personId?: string }
export interface Line {
  category: RentalCategory; label: string; amount: Cents; status: Status; source: string;
  /** Low-value pool: an individual claims it at "Low-value pool deduction", outside the rental schedule. */
  pool?: boolean;
}
export interface AssetQuestion {
  key: string; label: string; amount: Cents; choice?: AssetChoice; canImmediate: boolean; canPool: boolean;
  /** The day printed on the statement, if any; without one the user is asked. */
  date?: ISODate; typedDate?: ISODate; lifeYears?: number;
}
/** A row on an agent's statement that no category word matched. `picked` = the user has said what it is. */
export interface GuessedLine { key: string; label: string; amount: Cents; category: RentalCategory; picked: boolean }
export interface PropertyResult {
  property: Property; lines: Line[]; assets: AssetQuestion[]; guessed: GuessedLine[]; loans: LoanYear[]; gaps: Period[];
  /** Let or available for only part of the income year. */
  partYear: boolean;
  income: Cents; expenses: Cents; net: Cents;
  share: Record<string, Cents>;
}

type DocOf<K extends Parsed["kind"]> = Doc & { parsed: Extract<Parsed, { kind: K }> };
export const docsOf = <K extends Parsed["kind"]>(docs: Doc[], kind: K) => docs.filter((d): d is DocOf<K> => d.parsed?.kind === kind);

/** The property a document is about: the user's choice, else the address printed on it. Mailing addresses are never used. */
export function propertyOf(doc: Doc, properties: Property[]): Property | undefined {
  if (doc.propertyId) return properties.find((p) => p.id === doc.propertyId);
  const x = doc.parsed;
  if (!x) return undefined;
  if (x.kind === "levyNotice") {
    const hits = properties.filter((p) => p.strata && x.unit && addressKey(p.address)?.unit === x.unit.toUpperCase());
    return hits.length === 1 ? hits[0] : undefined;
  }
  return "address" in x ? matchAddress(x.address, properties) : undefined;
}

/** The same bill can arrive as two files. Keep one per bill. */
function unique<T extends Doc>(docs: T[], id: (d: T) => string): { kept: T[]; dropped: T[] } {
  const seen = new Set<string>();
  const kept: T[] = [];
  const dropped: T[] = [];
  for (const d of docs) (seen.has(id(d)) ? dropped : kept).push(d), seen.add(id(d));
  return { kept, dropped };
}
const overlaps = (a: Period, b: Period) => a.from <= b.to && b.from <= a.to;
const within = (a: Period, b: Period) => a.from >= b.from && a.to <= b.to;
/** From this size on, a bill filed under repairs is asked about even when its wording sounds like a repair. */
const ASK_REPAIRS = 1_000_00;

export function computeProperty(wp: Workpaper, p: Property, loans: LoanYear[], r: YearRules): { result: PropertyResult; issues: Issue[] } {
  const lines: Line[] = [];
  const issues: Issue[] = [];
  const name = p.name || p.address || "未命名物业";
  const issue = (level: Issue["level"], key: string, title: string, detail: string) =>
    issues.push({ key: `${p.id}:${key}`, level, title: `${name}：${title}`, detail, propertyId: p.id });
  const add = (category: RentalCategory, label: string, amount: Cents, status: Status, source: string) => {
    if (amount) lines.push({ category, label, amount, status, source });
  };
  const docs = wp.docs.filter((d) => propertyOf(d, wp.properties)?.id === p.id);
  const year = r.period;
  const rented = { from: maxDate(year.from, p.availableFrom ?? year.from), to: minDate(year.to, p.availableTo ?? year.to) };
  const manualHas = (c: RentalCategory) => p.manual.some((m) => m.category === c);

  const partYear = !!p.availableFrom && (rented.from > year.from || rented.to < year.to);
  // Time before buying or after selling has no costs to share out. Time the owner held the property without letting it does,
  // and until the user says which it was, that stricter reading applies.
  const split = partYear && p.partYear !== "notOwned";
  const scaled: string[] = [];
  /** The part of a holding cost for `span` that falls on days when the property was let or available for rent. */
  const held = (amount: Cents, span: Period, what: string): { amount: Cents; note: string } => {
    const all = daysIn(span);
    const days = split ? Math.max(0, daysBetween(maxDate(span.from, rented.from), minDate(span.to, rented.to)) + 1) : all;
    if (days >= all || !amount) return { amount, note: "" };
    if (!scaled.includes(what)) scaled.push(what);
    return { amount: Math.round((amount * days) / all), note: `，可出租 ${days}/${all} 天` };
  };
  if (!p.availableFrom) issue("check", "available", "还没填开始出租的日期", "myTax 要填首次可出租的日期。不出租的时间段，费用要按天分摊。");
  else if (partYear && !p.partYear)
    issue("fix", "partyear", "不可出租的那段时间，房子在自己手里吗？", `可出租期间是 ${showPeriod(rented)}。其余时间房子在自己手里（自住、空着没招租、装修）的话，利息、市政费、保险、折旧这些持有成本只能按可出租的天数抵；那时还没买或者已经卖了，就不用分摊。请在这处房的资料里选。回答之前按要分摊来算。`);

  // --- Agent statements -------------------------------------------------------------------------------------------
  const assets: AssetQuestion[] = [];
  const { kept: agentDocs, dropped: agentDup } = unique(docsOf(docs, "agentStatement").filter((d) => overlaps(d.parsed.period, year)), (d) => JSON.stringify(d.parsed));
  const agents: typeof agentDocs = [];
  for (const d of [...agentDocs].sort((a, b) => daysBetween(b.parsed.period.from, b.parsed.period.to) - daysBetween(a.parsed.period.from, a.parsed.period.to))) {
    const s: AgentStatement = d.parsed;
    if (agents.some((a) => within(s.period, a.parsed.period))) {
      issue("info", `agentdup:${d.id}`, "中介报表重复", `${d.name}（${showPeriod(s.period)}）已经包含在另一份更长的报表里，只算一次。`);
    } else if (agents.some((a) => overlaps(s.period, a.parsed.period))) {
      issue("fix", `agentoverlap:${d.id}`, "两份中介报表的日期有重叠", `${d.name}（${showPeriod(s.period)}）没有计入。请让中介出一份整个财年的报表。`);
    } else if (!within(s.period, year)) {
      issue("fix", `agentperiod:${d.id}`, "中介报表跨了财年", `${d.name} 的期间是 ${showPeriod(s.period)}，没有计入。请让中介按 ${showPeriod(year)} 重新出一份。`);
    } else agents.push(d);
  }
  for (const d of agentDup) issue("info", `agentdup:${d.id}`, "中介报表重复", `${d.name} 和另一份内容相同，只算一次。`);
  const topShare = Math.max(0, ...Object.values(p.shares)) / 100;
  const writeOffLine = (label: string, a: Omit<Asset, "method">, status: Status, source: string) => {
    const w = writeOff({ ...a, method: p.depreciationMethod }, year);
    const h = held(w.amount, { from: maxDate(a.date, year.from), to: year.to }, "设备和工程的折旧");
    if (h.amount) lines.push({ category: a.choice === "capitalWorks" ? "capitalWorks" : "declineInValue", label: `${label}（${w.why}${h.note}）`, amount: h.amount, status, source, ...(a.choice === "pool" && { pool: true }) });
  };
  const guessed: GuessedLine[] = [];
  const open: string[] = [];
  for (const d of agents) {
    d.parsed.lines.forEach((l, i) => {
      const key = `${d.id}:${i}`;
      const picked = p.lineCategory?.[key];
      const category = picked ?? l.category;
      const unsure = !!l.guessed && !picked;
      if (l.guessed) guessed.push({ key, label: l.label, amount: l.amount, category, picked: !!picked });
      // "Replaced" and a large bill are as likely to mean a new asset as a repair, whatever else the label says.
      const ask = l.capital || (category === "repairs" && (l.amount >= ASK_REPAIRS || /replac|upgrad/i.test(l.label)));
      if (!ask) {
        if (unsure) open.push(`${l.label} ${money(l.amount)}`);
        return add(category, l.label, l.amount, unsure ? "review" : "verified", unsure ? `${d.name}（没认出类别，先算作维修）` : d.name);
      }
      const choice = p.assetChoices[key];
      // Answering the repair-or-asset question settles what the row is.
      if (unsure && !choice) open.push(`${l.label} ${money(l.amount)}`);
      // The thresholds apply to what each owner paid for their own interest in the asset.
      const detail = p.assetDetails?.[key];
      const q: AssetQuestion = {
        key, label: l.label, amount: l.amount, canImmediate: l.amount * topShare <= 300_00, canPool: l.amount * topShare < 1_000_00,
        ...(choice && { choice }), ...(l.date && { date: l.date }), ...(detail?.date && { typedDate: detail.date }), ...(detail?.lifeYears && { lifeYears: detail.lifeYears }),
      };
      assets.push(q);
      if (!choice) {
        issue("fix", `asset:${key}`, `「${l.label}」${money(l.amount)} 是维修还是新资产？`, `修好坏掉的东西是维修，当年全额抵扣；新装或整件更换是资产，要折旧。${l.capital ? "" : `这笔${l.amount >= ASK_REPAIRS ? `超过 ${money(ASK_REPAIRS)}` : "写的是更换"}，所以要问一下。`}选好之前这笔不计入。`);
      } else if (choice === "repair") add("repairs", l.label, l.amount, "review", `${d.name}（按维修处理）`);
      else if (choice === "exclude") return;
      else if ((choice === "immediate" && !q.canImmediate) || (choice === "pool" && !q.canPool)) issue("fix", `assetlimit:${key}`, `「${l.label}」超过了这种处理方式的金额上限`, "这笔没有计入，请换一种处理方式。");
      else {
        // An immediate write-off and the pool's first year do not depend on the day, so the statement's own year will do.
        const date = l.date ?? detail?.date ?? (choice === "capitalWorks" || choice === "life" ? undefined : d.parsed.period.to);
        if (!date) issue("fix", `assetdate:${key}`, `「${l.label}」没有${choice === "life" ? "开始使用的" : "完工"}日期`, "报表没写日期，按天算不了。请在这一笔下面填日期。");
        else if (choice === "life" && !detail?.lifeYears) issue("fix", `assetlife:${key}`, `「${l.label}」要填使用年限`, "按使用年限折旧要知道 ATO 给这类设备定的年限（effective life）。请在这一笔下面填。填好之前没有计入。");
        else writeOffLine(l.label, { cost: l.amount, date, choice, lifeYears: detail?.lifeYears }, "review", choice === "immediate" ? `${d.name}（每位业主的份额不超过 $300）` : d.name);
      }
    });
  }
  // What was bought in earlier years keeps giving a deduction: from that year's statement while it is still in the workpaper,
  // or from the list that rolling the year forward leaves behind.
  for (const d of unique(docsOf(docs, "agentStatement").filter((x) => x.parsed.period.to < year.from), (x) => JSON.stringify(x.parsed)).kept)
    d.parsed.lines.forEach((l, i) => {
      const [choice, detail] = [p.assetChoices[`${d.id}:${i}`], p.assetDetails?.[`${d.id}:${i}`]];
      if (choice !== "pool" && choice !== "life" && choice !== "capitalWorks") return;
      const date: ISODate | undefined = l.date ?? detail?.date ?? (choice === "pool" ? d.parsed.period.to : undefined);
      if (date && (choice !== "life" || detail?.lifeYears)) writeOffLine(l.label, { cost: l.amount, date, choice, lifeYears: detail?.lifeYears }, "review", `${d.name}（以前年度）`);
    });
  for (const c of p.carried ?? []) {
    const what = c.label || "没写名字";
    if (!c.cost || !c.date) issue("fix", `carried:${c.id}`, `以前年度的资产「${what}」没填完`, "要有成本和开始使用（或完工）的日期才能算。填好之前没有计入。");
    else if (c.choice === "life" && !c.lifeYears) issue("fix", `carried:${c.id}`, `以前年度的资产「${what}」要填使用年限`, "填好之前没有计入。");
    else writeOffLine(what, { cost: c.cost, date: c.date, choice: c.choice, lifeYears: c.lifeYears }, "estimate", "手动填写（以前年度）");
  }
  if (open.length) issue("check", "guessed", `${open.length} 笔费用没认出类别，先算作维修`,
    `${open.join("、")}。抵扣总额不受影响，但 myTax 要按栏目填，土地税、电费这类也不是维修。请在这处房的“没认出类别的费用”里逐笔选。`);
  if (!agents.length && !manualHas("rent")) issue("fix", "norent", "没有租金收入", "请上传中介的财年报表（Financial year / Income & Expenditure statement），自己管理的就在手动行里填。");
  else if (agents.length) {
    const gaps = uncovered(rented, agents.map((d) => d.parsed.period));
    if (gaps.length) issue("fix", "agentgap", "中介报表没有盖住整个财年", `缺 ${gaps.map(showPeriod).join("、")}。`);
  }
  const agentPaid = (c: RentalCategory) => sum(agents.flatMap((d) => d.parsed.lines).filter((l) => l.category === c).map((l) => l.amount));

  /** A cost the agent already paid must not be counted again from the bill itself. */
  const addBills = (c: RentalCategory, bills: { label: string; amount: Cents; status: Status; source: string }[]) => {
    const paid = agentPaid(c);
    const total = sum(bills.map((b) => b.amount));
    if (!paid || !bills.length) return bills.forEach((b) => add(c, b.label, b.amount, b.status, b.source));
    const same = Math.abs(total - paid) <= 100;
    issue(same ? "info" : "check", `double:${c}`, same ? `${RENTAL[c].zh}由中介代付，账单没有重复计算` : `${RENTAL[c].zh}的账单和中介代付对不上`,
      `中介报表里已经付了 ${money(paid)}，上传的账单合计 ${money(total)}。目前只算中介付的。${same ? "" : "如果有账单是自己直接付的，把差额填进手动行。"}`);
  };

  // --- Council rates ----------------------------------------------------------------------------------------------
  const allRates = docsOf(docs, "ratesNotice");
  const rates = unique(allRates.filter((d) => d.parsed.period.from >= year.from && d.parsed.period.from <= year.to), (d) => d.parsed.period.from);
  for (const d of rates.dropped) issue("info", `dup:${d.id}`, "市政费账单重复", `${d.name} 和另一份是同一期（${showPeriod(d.parsed.period)}），只算一次。`);
  /** A bill for a stretch of time, cut down to the days the property was let or available. */
  const bill = (what: string, d: Doc, period: Period, amount: Cents, source = d.name) => {
    const h = held(amount, period, what);
    return { label: `${what} ${showPeriod(period)}${h.note}`, amount: h.amount, status: d.typed ? "estimate" as const : h.note ? "review" as const : "verified" as const, source: d.typed ? `${source}（手工录入）` : source };
  };
  addBills("councilRates", rates.kept.map((d) => bill("市政费", d, d.parsed.period, d.parsed.net - d.parsed.opening,
    d.parsed.opening ? `${d.name}（应付 ${money(d.parsed.net)} 减去上期结转 ${money(d.parsed.opening)}）` : d.name)));
  for (const d of rates.kept) {
    // Arrears carried over: anything above the earlier notice is interest or a lost early-payment discount.
    if (d.parsed.opening <= 0) continue;
    const prev = allRates.find((x) => addDays(x.parsed.period.to, 1) === d.parsed.period.from);
    const extra = prev ? d.parsed.opening - prev.parsed.net : 0;
    if (prev && extra > 0 && extra < prev.parsed.net && !agentPaid("councilRates")) {
      add("councilRates", `逾期多收的部分 ${showPeriod(prev.parsed.period)}`, extra, "review", `${d.name}（上期结转 ${money(d.parsed.opening)}，上期账单 ${money(prev.parsed.net)}）`);
      issue("check", `late:${d.id}`, `市政费逾期多付了 ${money(extra)}`, "这是逾期利息或失去的早付折扣，已经单列计入。如果其中有罚款性质的费用，不能抵扣。");
    } else if (!prev) issue("check", `arrears:${d.id}`, `市政费账单里有上期欠款 ${money(d.parsed.opening)}`, `${d.name} 的欠款没有计入。请找到欠款那一期的账单，确认属于哪个财年、报没报过。`);
  }
  if (!agentPaid("councilRates")) coverage("councilRates", "市政费", rates.kept.map((d) => d.parsed.period));

  // --- Body corporate ---------------------------------------------------------------------------------------------
  const levies = unique(docsOf(docs, "levyNotice").filter((d) => d.parsed.period.from >= year.from && d.parsed.period.from <= year.to), (d) => `${d.parsed.period.from}|${d.parsed.levies}`);
  for (const d of levies.dropped) issue("info", `dup:${d.id}`, "物业费账单重复", `${d.name} 和另一份是同一期（${showPeriod(d.parsed.period)}），只算一次。`);
  addBills("bodyCorporate", levies.kept.map((d) => bill("物业费", d, d.parsed.period, d.parsed.levies)));
  for (const d of levies.kept)
    if (d.parsed.special)
      issue("check", `special:${d.id}`, `特别征收 ${money(d.parsed.special)} 没有计入`, `${d.name} 里有 special levy。用于翻新、改造这类资本项目的不能当年抵扣，完工后可能按每年 2.5% 抵。用于日常维修的，填进手动行。`);
  for (const d of levies.kept)
    if (d.parsed.arrears > 0)
      issue("check", `levyarrears:${d.id}`, `物业费账单里有旧欠款 ${money(d.parsed.arrears)}`, `${d.name} 的欠款属于 ${showDate(d.parsed.period.from)} 之前，没有计入本财年。请确认那一期当年报过没有，漏报的要改那一年的税表。`);
  if (p.strata && !agentPaid("bodyCorporate")) coverage("bodyCorporate", "物业费", levies.kept.map((d) => d.parsed.period));

  function coverage(c: RentalCategory, what: string, periods: Period[]) {
    const gaps = uncovered(rented, periods).filter((g) => daysBetween(g.from, g.to) > 20);
    if (!gaps.length) return;
    const filled = manualHas(c);
    const missing = periods.length ? gaps.map(showPeriod).join("、") : "整个财年";
    issue(filled ? "check" : "fix", `gap:${c}`, `缺${what}账单`, `缺 ${missing}。${filled ? "目前用手动行补上了，找到账单后请换成实际金额。" : `找到账单上传，或者在手动行里先填估算。没有${what}的话，写一句原因再标为已处理。`}`);
  }

  // --- Water: the bill's issue date decides the year ---------------------------------------------------------------
  const water = unique(docsOf(docs, "waterBill").filter((d) => d.parsed.issued >= year.from && d.parsed.issued <= year.to), (d) => `${d.parsed.period.from}|${d.parsed.current}`);
  for (const d of water.dropped) issue("info", `dup:${d.id}`, "水费账单重复", `${d.name} 和另一份是同一期，只算一次。`);
  addBills("water", water.kept.map((d) => bill("水费", d, d.parsed.period, d.parsed.current)));

  // --- Insurance --------------------------------------------------------------------------------------------------
  // Two notices in one year usually show the same payment twice: as this year's premium, then as "last year's premium".
  const notices = docsOf(docs, "insuranceNotice").filter((d) => d.parsed.issued >= year.from && d.parsed.issued <= year.to).sort((a, b) => a.parsed.issued.localeCompare(b.parsed.issued));
  const policies = notices.slice(0, 1);
  for (const d of notices.slice(1)) issue("check", `insurancedup:${d.id}`, "本财年有不止一份保险通知", `只用了最早的 ${policies[0].name}，${d.name} 没有计入。如果是另一份保单（比如楼体和房东险分开买），把金额填进手动行。`);
  const premiums = policies.map((d) => {
    // A renewal sent in the last quarter is for the next policy year, so this year's cost is "last year's premium".
    const late = d.parsed.issued >= `${r.fy}-04-01`;
    const amount = late ? d.parsed.lastYear : d.parsed.annual;
    issue("check", `insurance:${d.id}`, `保险费用了 ${money(amount)}`, late
      ? `${d.name} 是 ${showDate(d.parsed.issued)} 发的续保通知，所以用的是上面印的去年保费，不是新一年的 ${money(d.parsed.annual)}。请确认这就是本财年实际付的。`
      : `用的是 ${d.name} 上的全年保费。按月付的话，要换成本财年实际付的金额。`);
    const h = held(amount, year, "保险");
    return { label: `房东保险${h.note}`, amount: h.amount, status: "review" as const, source: d.name };
  });
  addBills("insurance", premiums);
  if (!policies.length && !agentPaid("insurance") && !manualHas("insurance")) issue("check", "noinsurance", "没有房东保险", "如果买了，请上传续保通知或填手动行。公寓的楼体保险通常包含在物业费里。");

  // --- Depreciation ------------------------------------------------------------------------------------------------
  const schedules = docsOf(docs, "depreciationSchedule");
  if (schedules.length > 1) issue("fix", "schedules", "有多份折旧报告", `只用了 ${schedules[0].name}，其余没有计入。`);
  const row = schedules[0]?.parsed.rows.find((x) => x.method === p.depreciationMethod && x.fy === r.fy);
  if (row) {
    // The report's own first year already starts on the day it was written for.
    const span = { from: maxDate(row.from ?? year.from, year.from), to: year.to };
    const [dv, works] = [held(row.div40, span, "折旧报告"), held(row.div43, span, "折旧报告")];
    add("declineInValue", `折旧报告（${p.depreciationMethod === "DV" ? "余额递减法" : "直线法"}${dv.note}）`, dv.amount, dv.note ? "review" : "verified", schedules[0].name);
    add("capitalWorks", `折旧报告${works.note && `（${works.note.slice(1)}）`}`, works.amount, works.note ? "review" : "verified", schedules[0].name);
  } else if (schedules.length) issue("fix", "scheduleyear", "折旧报告里没有本财年", `${schedules[0].name} 没有 ${r.label} 这一行。`);
  else if (!manualHas("capitalWorks")) issue("info", "noschedule", "没有折旧报告", "1987 年 9 月 15 日以后建的房子，建筑折旧（每年 2.5%）经常漏报。可以考虑找工料测量师（quantity surveyor）出一份。");

  // --- Loans -------------------------------------------------------------------------------------------------------
  const mine = loans.filter((l) => l.setup.purpose === "property" && l.setup.propertyId === p.id);
  for (const l of mine) {
    const pct = l.setup.deductiblePct / 100;
    const part = pct === 1 ? "" : `（可抵 ${l.setup.deductiblePct}%）`;
    // Interest and loan costs follow the days the loan ran inside the income year.
    const ran = { from: maxDate(year.from, l.opened ?? year.from), to: minDate(year.to, l.closed ?? year.to) };
    const interest = held(Math.round(l.interest * pct), ran, "贷款利息");
    add("interest", `${l.key} 利息${part}${interest.note}`, interest.amount, l.typed ? "estimate" : l.missing.length || interest.note ? "review" : "verified", l.typed ? `对账单 ${l.docIds.length} 份，其中有手工录入的利息合计` : l.interestSource === "stated" ? "银行打印的财年利息合计" : `对账单逐笔相加（${l.docIds.length} 份）`);
    for (const f of l.fees) {
      const h = held(Math.round(f.amount * pct), ran, "贷款费用");
      add("sundry", `${l.key} ${f.desc}${part}${h.note}`, h.amount, h.note ? "review" : "verified", `${showDate(f.date)} 对账单`);
    }
    if (l.setup.borrowing && !l.setup.borrowing.start) issue("fix", `borrowingdate:${l.key}`, `${l.key} 的借款费用还没填放款日期`, "要从放款那天起分 5 年按天算。填好之前没有计入。");
    if (l.setup.borrowing) {
      const b = borrowingDeduction(l.setup.borrowing, l.closed, year);
      const h = held(Math.round(b.amount * pct), ran, "借款费用");
      add("borrowing", `${l.key} 借款费用（${b.why}）${part}${h.note}`, h.amount, "estimate", "手动填写");
    } else if (!l.setup.borrowingNone) {
      const charged = Object.entries(l.charges).filter(([, v]) => v > 0);
      const hint = charged.length ? `对账单显示 ${charged.map(([fy, v]) => `${+fy - 1}–${fy.slice(2)} 财年收过 ${money(v)} 服务费`).join("，")}，多半就是贷款设立费。` : "";
      issue("check", `borrowing:${l.key}`, `${l.key} 的借款费用填了吗？`, `申请费、LMI、抵押登记费超过 $100 的要分 5 年抵扣${l.closed ? "；这笔贷款在本财年还清，没抵完的余额今年一次抵完" : ""}。${hint}`);
    }
    if (l.missing.length) issue("fix", `loangap:${l.key}`, `${l.key} 缺对账单`, `缺 ${l.missing.map(showPeriod).join("、")}，利息可能少算。`);
    if (l.interestMismatch) issue("check", `loandiff:${l.key}`, `${l.key} 的两个利息数字不一样`, `银行打印的财年合计是 ${money(l.interestMismatch.stated)}，逐笔相加是 ${money(l.interestMismatch.rows)}。目前用银行的合计。`);
    for (const t of l.laterDraws)
      issue("check", `redraw:${l.key}:${t.date}:${t.amount}`, `${l.key} 在 ${showDate(t.date)} 又提了 ${money(t.amount)}`, "这笔钱提出来之后没有直接付给投资房的话，对应的利息不能抵扣，要把可抵比例调低。");
    const top = topUpOf(l, mine);
    if (top) {
      const facts = `${l.key} 在 ${showDate(l.opened!)} 放款 ${money(l.drawn)}，还清 ${top.old.key} 用了 ${money(top.old.payout)}。`;
      const use = l.setup.topUpUse;
      const now = l.setup.deductiblePct;
      if (!use) issue("fix", `topup:${l.key}`, `转贷时多借了 ${money(top.extra)}，花在哪里？`, `${facts}ATO 看的是这笔钱放款之后直接付给了谁。请在贷款那一栏选用途。`);
      else {
        const limit = use === "works" || use === "debt" || use === "mixed" ? top.maxPct : top.keepPct;
        const why = {
          works: "旧贷款本来就有一部分不能抵，转贷之后还是不能抵。", debt: "旧贷款本来就有一部分不能抵，转贷之后还是不能抵。",
          mixed: "多借的钱只有花在这处投资房上的那部分能抵。", other: "多借的钱花在另一处投资房上，利息要算到那一处。",
          savings: "补回以前花掉的积蓄，一般不算用在投资房上。", private: "花在私人用途或自住房上的部分不能抵。",
        }[use];
        if (now > limit || (use === "mixed" && now === limit)) issue("fix", `topuppct:${l.key}`, `${l.key} 的可抵比例要调低`, `${facts}${why}可抵比例${use === "mixed" ? "应该低于" : "最多约"} ${limit}%，现在填的是 ${now}%。`);
        if (use === "works" || use === "mixed") issue("check", `works:${l.key}`, "用多借的钱做的工程，本身报了吗？",
          `${facts}利息可以抵，前提是放款后的银行流水能对上付款。工程是另一笔抵扣：修坏掉的东西当年全额，翻新改造每年 2.5%，新设备按年限折旧。把它填进手动行，或者请测量师更新折旧报告；已经报了或不属于本财年，就写一句说明放过。`);
        if (use === "debt") issue("check", `topupdebt:${l.key}`, `用 ${money(top.extra)} 还掉的旧债，要有借款记录`, `${facts}旧债当时的钱确实花在这处投资房上，利息才能抵。请留好旧借款的合同和付款记录。`);
        if (use === "other") issue("check", `topupother:${l.key}`, "多借部分的利息，填到另一处投资房了吗？",
          `${facts}本财年利息里约 ${money(Math.round((l.interest * top.extra) / l.drawn))} 属于另一处投资房，请在那一处加一条手动的利息。工程本身也在那一处报。`);
      }
    }
  }
  const gaps = mine.length ? uncovered(rented, mine.map((l) => l.active)).filter((g) => daysBetween(g.from, g.to) > 3) : [];
  if (gaps.length) {
    const filled = manualHas("interest");
    issue(filled ? "check" : "fix", "loanchain", "有一段时间查不到贷款", `${gaps.map(showPeriod).join("、")} 没有任何贷款对账单。如果中间转过别的银行，缺的就是那家的利息、解押费和设立费。${filled ? "目前用手动行补上了。" : ""}`);
  }
  if (!mine.length && !manualHas("interest")) issue("check", "noloan", "没有贷款利息", "如果这处物业有贷款，请上传对账单，并在“核对”里指明贷款属于哪处物业。");

  for (const m of p.manual) add(m.category, m.note || RENTAL[m.category].zh, m.amount, m.status, "手动填写");

  // Fixing damage that was already there at purchase is part of the price paid, not a repair.
  if (p.availableFrom && p.availableFrom > addMonths(year.from, -12) && (assets.length || lines.some((l) => l.category === "repairs" && l.amount > 0)))
    issue("check", "initial", "刚开始出租的房子：维修里有没有买来时就有的毛病？", `${showDate(p.availableFrom)} 才开始出租。买房时已经存在的损坏或老化，修理费算买入成本（initial repairs），不能当年抵扣，卖房时计入成本。有这种情况，就用手动行在“维修保养”里填负数扣掉，或者在上面把那一笔选成“不报”。`);

  if (p.partYear === "private" && scaled.length)
    issue("check", "partyear", "持有成本已经按可出租的天数分摊", `可出租期间是 ${showPeriod(rented)}。分摊了：${scaled.join("、")}。中介代付的费用和手动行没有分摊：只和出租有关的（中介费、招租广告、租客造成的维修）本来就全额可抵，其余的请在手动行里直接填可抵的部分。`);

  // --- Totals ------------------------------------------------------------------------------------------------------
  const shareTotal = sum(Object.values(p.shares));
  if (!shareTotal) issue("fix", "shares", "还没填产权比例", "按产权证（title）上的比例填。只在一个人名下的房子，亏损只能算在那个人身上，不能两个人平分。");
  else if (shareTotal > 100.001) issue("fix", "shares", "产权比例加起来超过 100%", `现在是 ${shareTotal}%。按产权证（title）上的比例填。`);
  else if (shareTotal < 99.999) issue("info", "shares", "产权比例加起来不到 100%", `现在是 ${shareTotal}%，其余部分当作属于没在这里报税的人。`);
  const income = sum(lines.filter((l) => RENTAL[l.category].income).map((l) => l.amount));
  const expenses = sum(lines.filter((l) => !RENTAL[l.category].income).map((l) => l.amount));
  const net = income - expenses;
  return {
    result: {
      property: p, lines, assets, guessed, loans: mine, gaps, partYear, income, expenses, net,
      share: Object.fromEntries(wp.persons.map((x) => [x.id, Math.round((net * (p.shares[x.id] ?? 0)) / 100)])),
    },
    issues,
  };
}
