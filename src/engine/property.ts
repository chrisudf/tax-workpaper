import type { AgentStatement, AssetChoice, Cents, Doc, ISODate, Parsed, Period, Property, RentalCategory, Status, Workpaper } from "../model.ts";
import { say, tr } from "../i18n.ts";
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
/** English terms are kept lower-case so they fit inside a sentence; a label that starts with one gets a capital. */
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function computeProperty(wp: Workpaper, p: Property, loans: LoanYear[], r: YearRules): { result: PropertyResult; issues: Issue[] } {
  const lines: Line[] = [];
  const issues: Issue[] = [];
  const name = p.name || p.address || tr("未命名物业", "Unnamed property");
  const issue = (level: Issue["level"], key: string, title: string, detail: string) =>
    issues.push({ key: `${p.id}:${key}`, level, title: tr(`${name}：${title}`, `${name}: ${title}`), detail, propertyId: p.id });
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
  const held = (amount: Cents, span: Period, what: string): { amount: Cents; note: string; bare: string } => {
    const all = daysIn(span);
    const days = split ? Math.max(0, daysBetween(maxDate(span.from, rented.from), minDate(span.to, rented.to)) + 1) : all;
    if (days >= all || !amount) return { amount, note: "", bare: "" };
    if (!scaled.includes(what)) scaled.push(what);
    const bare = tr(`可出租 ${days}/${all} 天`, `available for rent ${days} of ${all} days`);
    return { amount: Math.round((amount * days) / all), note: tr(`，${bare}`, `, ${bare}`), bare };
  };
  // Sold part way through the year: depreciation and capital works stop with the sale, without the user having to apportion.
  const sold = p.partYear === "notOwned" && rented.to < year.to;
  const untilSold = (amount: Cents, from: ISODate): { amount: Cents; note: string; bare: string } => {
    const all = daysIn({ from, to: year.to });
    const days = sold ? Math.max(0, daysBetween(from, rented.to) + 1) : all;
    if (days >= all || !amount) return { amount, note: "", bare: "" };
    const bare = tr(`卖出前 ${days}/${all} 天`, `${days} of ${all} days, until it was sold`);
    return { amount: Math.round((amount * days) / all), note: tr(`，${bare}`, `, ${bare}`), bare };
  };
  if (!p.availableFrom) issue("check", "available", tr("还没填开始出租的日期", "The date it was first available for rent is not entered"), tr("myTax 要填首次可出租的日期。不出租的时间段，费用要按天分摊。", "myTax asks for the date the property was first available for rent. For any time it was not available for rent, costs have to be apportioned by day."));
  else if (partYear && !p.partYear)
    issue("fix", "partyear", tr("不可出租的那段时间，房子在自己手里吗？", "Did you hold the property while it was not available for rent?"), tr(`可出租期间是 ${showPeriod(rented)}。其余时间房子在自己手里（自住、空着没招租、装修）的话，利息、市政费、保险、折旧这些持有成本只能按可出租的天数抵；那时还没买或者已经卖了，就不用分摊。请在这处房的资料里选。回答之前按要分摊来算。`, `The period available for rent is ${showPeriod(rented)}. If you held the property the rest of the time (living in it, vacant and not advertised, renovating), holding costs such as interest, council rates, insurance and depreciation can only be claimed for the days it was available for rent. If you had not bought it yet or had already sold it, nothing needs apportioning. Choose one in this property's details. Until you answer, the costs are apportioned.`));

  // --- Agent statements -------------------------------------------------------------------------------------------
  const assets: AssetQuestion[] = [];
  const { kept: agentDocs, dropped: agentDup } = unique(docsOf(docs, "agentStatement").filter((d) => overlaps(d.parsed.period, year)), (d) => JSON.stringify(d.parsed));
  const agents: typeof agentDocs = [];
  for (const d of [...agentDocs].sort((a, b) => daysBetween(b.parsed.period.from, b.parsed.period.to) - daysBetween(a.parsed.period.from, a.parsed.period.to))) {
    const s: AgentStatement = d.parsed;
    if (agents.some((a) => within(s.period, a.parsed.period))) {
      issue("info", `agentdup:${d.id}`, tr("中介报表重复", "Duplicate agent statement"), tr(`${d.name}（${showPeriod(s.period)}）已经包含在另一份更长的报表里，只算一次。`, `${d.name} (${showPeriod(s.period)}) is already covered by another, longer statement, so it is counted once.`));
    } else if (agents.some((a) => overlaps(s.period, a.parsed.period))) {
      issue("fix", `agentoverlap:${d.id}`, tr("两份中介报表的日期有重叠", "Two agent statements overlap"), tr(`${d.name}（${showPeriod(s.period)}）没有计入。请让中介出一份整个财年的报表。`, `${d.name} (${showPeriod(s.period)}) is not counted. Ask the agent for one statement covering the whole income year.`));
    } else if (!within(s.period, year)) {
      issue("fix", `agentperiod:${d.id}`, tr("中介报表跨了财年", "Agent statement runs across income years"), tr(`${d.name} 的期间是 ${showPeriod(s.period)}，没有计入。请让中介按 ${showPeriod(year)} 重新出一份。`, `${d.name} covers ${showPeriod(s.period)} and is not counted. Ask the agent for a new one covering ${showPeriod(year)}.`));
    } else agents.push(d);
  }
  for (const d of agentDup) issue("info", `agentdup:${d.id}`, tr("中介报表重复", "Duplicate agent statement"), tr(`${d.name} 和另一份内容相同，只算一次。`, `${d.name} is identical to another statement, so it is counted once.`));
  const topShare = Math.max(0, ...Object.values(p.shares)) / 100;
  const writeOffLine = (label: string, a: Omit<Asset, "method">, status: Status, source: string) => {
    const w = writeOff({ ...a, method: p.depreciationMethod }, year);
    const from = maxDate(a.date, year.from);
    // The low-value pool and an immediate write-off do not count days, so a sale does not cut them.
    const h = sold && (a.choice === "life" || a.choice === "capitalWorks") ? untilSold(w.amount, from) : held(w.amount, { from, to: year.to }, tr("设备和工程的折旧", "depreciation on assets and capital works"));
    if (h.amount) lines.push({ category: a.choice === "capitalWorks" ? "capitalWorks" : "declineInValue", label: tr(`${label}（${w.why}${h.note}）`, `${label} (${w.why}${h.note})`), amount: h.amount, status, source, ...(a.choice === "pool" && { pool: true }) });
  };
  // The agent reader marks money a tenant paid back with a Chinese suffix, and that label is saved in the workpaper.
  const tenantPaid = (label: string) => (label.endsWith("（租客补偿）") ? label.slice(0, -6) + tr("（租客补偿）", " (paid back by tenant)") : label);
  const guessed: GuessedLine[] = [];
  const open: string[] = [];
  for (const d of agents) {
    d.parsed.lines.forEach((read, i) => {
      const l = { ...read, label: tenantPaid(read.label) };
      const key = `${d.id}:${i}`;
      const picked = p.lineCategory?.[key];
      const category = picked ?? l.category;
      const unsure = !!l.guessed && !picked;
      if (l.guessed) guessed.push({ key, label: l.label, amount: l.amount, category, picked: !!picked });
      // "Replaced" and a large bill are as likely to mean a new asset as a repair, whatever else the label says.
      const ask = l.capital || (category === "repairs" && (l.amount >= ASK_REPAIRS || /replac|upgrad/i.test(l.label)));
      if (!ask) {
        if (unsure) open.push(`${l.label} ${money(l.amount)}`);
        return add(category, l.label, l.amount, unsure ? "review" : "verified", unsure ? tr(`${d.name}（没认出类别，先算作维修）`, `${d.name} (category not recognised, counted as a repair for now)`) : d.name);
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
        issue("fix", `asset:${key}`, tr(`「${l.label}」${money(l.amount)} 是维修还是新资产？`, `Is "${l.label}" ${money(l.amount)} a repair or a new asset?`), tr(`修好坏掉的东西是维修，当年全额抵扣；新装或整件更换是资产，要折旧。${l.capital ? "" : `这笔${l.amount >= ASK_REPAIRS ? `超过 ${money(ASK_REPAIRS)}` : "写的是更换"}，所以要问一下。`}选好之前这笔不计入。`, `Fixing something that broke is a repair, deducted in full this year. Installing something new or replacing a whole item is an asset, which is depreciated. ${l.capital ? "" : `This one ${l.amount >= ASK_REPAIRS ? `is ${money(ASK_REPAIRS)} or more` : "is described as a replacement"}, so it needs your answer. `}It is not counted until you choose.`));
      } else if (choice === "repair") add("repairs", l.label, l.amount, "review", tr(`${d.name}（按维修处理）`, `${d.name} (treated as a repair)`));
      else if (choice === "exclude") return;
      else if ((choice === "immediate" && !q.canImmediate) || (choice === "pool" && !q.canPool)) issue("fix", `assetlimit:${key}`, tr(`「${l.label}」超过了这种处理方式的金额上限`, `"${l.label}" is over the limit for this treatment`), tr("这笔没有计入，请换一种处理方式。", "It is not counted. Choose another treatment."));
      else {
        // An immediate write-off and the pool's first year do not depend on the day, so the statement's own year will do.
        const date = l.date ?? detail?.date ?? (choice === "capitalWorks" || choice === "life" ? undefined : d.parsed.period.to);
        if (!date) issue("fix", `assetdate:${key}`, tr(`「${l.label}」没有${choice === "life" ? "开始使用的" : "完工"}日期`, `"${l.label}" has no ${choice === "life" ? "first-use" : "completion"} date`), tr("报表没写日期，按天算不了。请在这一笔下面填日期。", "The statement gives no date, so it cannot be worked out by day. Enter the date under this item."));
        else if (choice === "life" && !detail?.lifeYears) issue("fix", `assetlife:${key}`, tr(`「${l.label}」要填使用年限`, `"${l.label}" needs an effective life`), tr("按使用年限折旧要知道 ATO 给这类设备定的年限（effective life）。请在这一笔下面填。填好之前没有计入。", "Depreciating over the effective life needs the life the ATO sets for this kind of asset. Enter it under this item. It is not counted until then."));
        else writeOffLine(l.label, { cost: l.amount, date, choice, lifeYears: detail?.lifeYears }, "review", choice === "immediate" ? tr(`${d.name}（每位业主的份额不超过 $300）`, `${d.name} (each owner's share is $300 or less)`) : d.name);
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
      if (date && (choice !== "life" || detail?.lifeYears)) writeOffLine(l.label, { cost: l.amount, date, choice, lifeYears: detail?.lifeYears }, "review", tr(`${d.name}（以前年度）`, `${d.name} (earlier years)`));
    });
  for (const c of p.carried ?? []) {
    const what = c.label || tr("没写名字", "unnamed");
    if (!c.cost || !c.date) issue("fix", `carried:${c.id}`, tr(`以前年度的资产「${what}」没填完`, `The earlier-year asset "${what}" is incomplete`), tr("要有成本和开始使用（或完工）的日期才能算。填好之前没有计入。", "It needs a cost and the date it was first used (or completed). It is not counted until then."));
    else if (c.choice === "life" && !c.lifeYears) issue("fix", `carried:${c.id}`, tr(`以前年度的资产「${what}」要填使用年限`, `The earlier-year asset "${what}" needs an effective life`), tr("填好之前没有计入。", "It is not counted until then."));
    else writeOffLine(what, { cost: c.cost, date: c.date, choice: c.choice, lifeYears: c.lifeYears }, "estimate", tr("手动填写（以前年度）", "Typed in by hand (earlier years)"));
  }
  if (open.length) issue("check", "guessed", tr(`${open.length} 笔费用没认出类别，先算作维修`, `${open.length === 1 ? "1 expense has" : `${open.length} expenses have`} no recognised category, counted as repairs for now`),
    tr(`${open.join("、")}。抵扣总额不受影响，但 myTax 要按栏目填，土地税、电费这类也不是维修。请在这处房的“没认出类别的费用”里逐笔选。`, `${open.join(", ")}. The total deduction is not affected, but myTax is filled in by category, and things like land tax and electricity are not repairs. Choose a category for each one under "Expenses with no recognised category" for this property.`));
  if (!agents.length && !manualHas("rent")) issue("fix", "norent", tr("没有租金收入", "No rental income"), tr("请上传中介的财年报表（Financial year / Income & Expenditure statement），自己管理的就在手动行里填。", "Upload the agent's income year statement (Financial year / Income & Expenditure statement). If you manage the property yourself, enter the rent in the manual rows."));
  else if (agents.length) {
    const gaps = uncovered(rented, agents.map((d) => d.parsed.period));
    if (gaps.length) issue("fix", "agentgap", tr("中介报表没有盖住整个财年", "Agent statements do not cover the whole income year"), tr(`缺 ${gaps.map(showPeriod).join("、")}。`, `Missing ${gaps.map(showPeriod).join(", ")}.`));
  }
  const agentPaid = (c: RentalCategory) => sum(agents.flatMap((d) => d.parsed.lines.filter((l, i) => (p.lineCategory?.[`${d.id}:${i}`] ?? l.category) === c).map((l) => l.amount)));

  /** A cost the agent already paid must not be counted again from the bill itself. */
  const addBills = (c: RentalCategory, bills: { label: string; amount: Cents; status: Status; source: string }[]) => {
    const paid = agentPaid(c);
    const total = sum(bills.map((b) => b.amount));
    if (!paid || !bills.length) return bills.forEach((b) => add(c, b.label, b.amount, b.status, b.source));
    const same = Math.abs(total - paid) <= 100;
    issue(same ? "info" : "check", `double:${c}`, same ? tr(`${say(RENTAL[c])}由中介代付，账单没有重复计算`, `${say(RENTAL[c])} paid by the agent, so the bills are not counted twice`) : tr(`${say(RENTAL[c])}的账单和中介代付对不上`, `${say(RENTAL[c])} bills do not match what the agent paid`),
      tr(`中介报表里已经付了 ${money(paid)}，上传的账单合计 ${money(total)}。目前只算中介付的。${same ? "" : "如果有账单是自己直接付的，把差额填进手动行。"}`, `The agent statement shows ${money(paid)} paid, and the uploaded bills add up to ${money(total)}. Only what the agent paid is counted for now.${same ? "" : " If you paid any bill directly, enter the difference in the manual rows."}`));
  };

  // --- Council rates ----------------------------------------------------------------------------------------------
  const allRates = docsOf(docs, "ratesNotice");
  const rates = unique(allRates.filter((d) => d.parsed.period.from >= year.from && d.parsed.period.from <= year.to), (d) => d.parsed.period.from);
  for (const d of rates.dropped) issue("info", `dup:${d.id}`, tr("市政费账单重复", "Duplicate council rates bill"), tr(`${d.name} 和另一份是同一期（${showPeriod(d.parsed.period)}），只算一次。`, `${d.name} is for the same period as another one (${showPeriod(d.parsed.period)}), so it is counted once.`));
  /** A bill for a stretch of time, cut down to the days the property was let or available. */
  const bill = (what: string, d: Doc, period: Period, amount: Cents, source = d.name) => {
    const h = held(amount, period, what);
    return { label: tr(`${what} ${showPeriod(period)}${h.note}`, `${cap(what)} ${showPeriod(period)}${h.note}`), amount: h.amount, status: d.typed ? "estimate" as const : h.note ? "review" as const : "verified" as const, source: d.typed ? tr(`${source}（手工录入）`, `${source} (typed in)`) : source };
  };
  addBills("councilRates", rates.kept.map((d) => bill(tr("市政费", "council rates"), d, d.parsed.period, d.parsed.net - d.parsed.opening,
    d.parsed.opening ? tr(`${d.name}（应付 ${money(d.parsed.net)} 减去上期结转 ${money(d.parsed.opening)}）`, `${d.name} (amount due ${money(d.parsed.net)} less ${money(d.parsed.opening)} brought forward from the last period)`) : d.name)));
  for (const d of rates.kept) {
    // Arrears carried over: anything above the earlier notice is interest or a lost early-payment discount.
    if (d.parsed.opening <= 0) continue;
    const prev = allRates.find((x) => addDays(x.parsed.period.to, 1) === d.parsed.period.from);
    const extra = prev ? d.parsed.opening - prev.parsed.net : 0;
    if (prev && extra > 0 && extra < prev.parsed.net && !agentPaid("councilRates")) {
      add("councilRates", tr(`逾期多收的部分 ${showPeriod(prev.parsed.period)}`, `Extra charged for late payment ${showPeriod(prev.parsed.period)}`), extra, "review", tr(`${d.name}（上期结转 ${money(d.parsed.opening)}，上期账单 ${money(prev.parsed.net)}）`, `${d.name} (brought forward ${money(d.parsed.opening)}, last period's bill ${money(prev.parsed.net)})`));
      issue("check", `late:${d.id}`, tr(`市政费逾期多付了 ${money(extra)}`, `Overdue council rates cost ${money(extra)} extra`), tr("这是逾期利息或失去的早付折扣，已经单列计入。如果其中有罚款性质的费用，不能抵扣。", "This is overdue interest or a lost early-payment discount, and it is counted on its own line. Any part that is a penalty cannot be deducted."));
    } else if (!prev) issue("check", `arrears:${d.id}`, tr(`市政费账单里有上期欠款 ${money(d.parsed.opening)}`, `The council rates bill includes ${money(d.parsed.opening)} owing from an earlier period`), tr(`${d.name} 的欠款没有计入。请找到欠款那一期的账单，确认属于哪个财年、报没报过。`, `The arrears on ${d.name} are not counted. Find the bill for that earlier period and confirm which income year it belongs to and whether it has been claimed.`));
  }
  if (!agentPaid("councilRates")) coverage("councilRates", tr("市政费", "council rates"), rates.kept.map((d) => d.parsed.period));

  // --- Body corporate ---------------------------------------------------------------------------------------------
  const levies = unique(docsOf(docs, "levyNotice").filter((d) => d.parsed.period.from >= year.from && d.parsed.period.from <= year.to), (d) => `${d.parsed.period.from}|${d.parsed.levies}`);
  for (const d of levies.dropped) issue("info", `dup:${d.id}`, tr("物业费账单重复", "Duplicate body corporate fees bill"), tr(`${d.name} 和另一份是同一期（${showPeriod(d.parsed.period)}），只算一次。`, `${d.name} is for the same period as another one (${showPeriod(d.parsed.period)}), so it is counted once.`));
  addBills("bodyCorporate", levies.kept.map((d) => bill(tr("物业费", "body corporate fees"), d, d.parsed.period, d.parsed.levies)));
  for (const d of levies.kept)
    if (d.parsed.special)
      issue("check", `special:${d.id}`, tr(`特别征收 ${money(d.parsed.special)} 没有计入`, `Special levy of ${money(d.parsed.special)} is not counted`), tr(`${d.name} 里有 special levy。用于翻新、改造这类资本项目的不能当年抵扣，完工后可能按每年 2.5% 抵。用于日常维修的，填进手动行。`, `${d.name} includes a special levy. A levy for capital work such as renovations or improvements cannot be deducted this year; once the work is finished it may be deductible at 2.5% a year. If it is for ordinary repairs, enter it in the manual rows.`));
  for (const d of levies.kept)
    if (d.parsed.arrears > 0)
      issue("check", `levyarrears:${d.id}`, tr(`物业费账单里有旧欠款 ${money(d.parsed.arrears)}`, `The body corporate fees bill includes ${money(d.parsed.arrears)} of old arrears`), tr(`${d.name} 的欠款属于 ${showDate(d.parsed.period.from)} 之前，没有计入本财年。请确认那一期当年报过没有，漏报的要改那一年的税表。`, `The arrears on ${d.name} are from before ${showDate(d.parsed.period.from)} and are not counted in this income year. Check whether that period was claimed in its own year. If it was missed, amend that year's tax return.`));
  if (p.strata && !agentPaid("bodyCorporate")) coverage("bodyCorporate", tr("物业费", "body corporate fees"), levies.kept.map((d) => d.parsed.period));

  function coverage(c: RentalCategory, what: string, periods: Period[]) {
    const gaps = uncovered(rented, periods).filter((g) => daysBetween(g.from, g.to) > 20);
    if (!gaps.length) return;
    const filled = manualHas(c);
    const missing = periods.length ? gaps.map(showPeriod).join(tr("、", ", ")) : tr("整个财年", "the whole income year");
    issue(filled ? "check" : "fix", `gap:${c}`, tr(`缺${what}账单`, `Bills missing for ${what}`), tr(`缺 ${missing}。${filled ? "目前用手动行补上了，找到账单后请换成实际金额。" : `找到账单上传，或者在手动行里先填估算。没有${what}的话，写一句原因再标为已处理。`}`, `Missing ${missing}. ${filled ? "Manual rows fill the gap for now. When you find the bills, replace them with the actual amounts." : `Find the bills and upload them, or enter an estimate in the manual rows for now. If this property has no ${what}, write a line saying why and mark it as settled.`}`));
  }

  // --- Water: the bill's issue date decides the year ---------------------------------------------------------------
  const water = unique(docsOf(docs, "waterBill").filter((d) => d.parsed.issued >= year.from && d.parsed.issued <= year.to), (d) => `${d.parsed.period.from}|${d.parsed.current}`);
  for (const d of water.dropped) issue("info", `dup:${d.id}`, tr("水费账单重复", "Duplicate water charges bill"), tr(`${d.name} 和另一份是同一期，只算一次。`, `${d.name} is for the same period as another one, so it is counted once.`));
  addBills("water", water.kept.map((d) => bill(tr("水费", "water charges"), d, d.parsed.period, d.parsed.current)));

  // --- Insurance --------------------------------------------------------------------------------------------------
  // Two notices in one year usually show the same payment twice: as this year's premium, then as "last year's premium".
  const notices = docsOf(docs, "insuranceNotice").filter((d) => d.parsed.issued >= year.from && d.parsed.issued <= year.to).sort((a, b) => a.parsed.issued.localeCompare(b.parsed.issued));
  const policies = notices.slice(0, 1);
  for (const d of notices.slice(1)) issue("check", `insurancedup:${d.id}`, tr("本财年有不止一份保险通知", "More than one insurance notice this income year"), tr(`只用了最早的 ${policies[0].name}，${d.name} 没有计入。如果是另一份保单（比如楼体和房东险分开买），把金额填进手动行。`, `Only the earliest, ${policies[0].name}, is used. ${d.name} is not counted. If it is a separate policy (for example building and landlord cover bought separately), enter the amount in the manual rows.`));
  const premiums = policies.map((d) => {
    // A renewal sent in the last quarter is for the next policy year, so this year's cost is "last year's premium".
    const late = d.parsed.issued >= `${r.fy}-04-01`;
    const amount = late ? d.parsed.lastYear : d.parsed.annual;
    issue("check", `insurance:${d.id}`, tr(`保险费用了 ${money(amount)}`, `Insurance premium taken as ${money(amount)}`), late
      ? tr(`${d.name} 是 ${showDate(d.parsed.issued)} 发的续保通知，所以用的是上面印的去年保费，不是新一年的 ${money(d.parsed.annual)}。请确认这就是本财年实际付的。`, `${d.name} is a renewal notice issued ${showDate(d.parsed.issued)}, so the figure used is last year's premium printed on it, not the new year's ${money(d.parsed.annual)}. Confirm this is what you actually paid this income year.`)
      : tr(`用的是 ${d.name} 上的全年保费。按月付的话，要换成本财年实际付的金额。`, `This is the annual premium on ${d.name}. If you pay monthly, replace it with what you actually paid this income year.`));
    const h = held(amount, year, tr("保险", "insurance"));
    return { label: tr(`房东保险${h.note}`, `Landlord insurance${h.note}`), amount: h.amount, status: "review" as const, source: d.name };
  });
  addBills("insurance", premiums);
  if (!policies.length && !agentPaid("insurance") && !manualHas("insurance")) issue("check", "noinsurance", tr("没有房东保险", "No landlord insurance"), tr("如果买了，请上传续保通知或填手动行。公寓的楼体保险通常包含在物业费里。", "If you have a policy, upload the renewal notice or enter it in the manual rows. For a unit, building insurance is usually included in the body corporate fees."));

  // --- Depreciation ------------------------------------------------------------------------------------------------
  const schedules = docsOf(docs, "depreciationSchedule");
  if (schedules.length > 1) issue("fix", "schedules", tr("有多份折旧报告", "More than one depreciation schedule"), tr(`只用了 ${schedules[0].name}，其余没有计入。`, `Only ${schedules[0].name} is used. The others are not counted.`));
  const row = schedules[0]?.parsed.rows.find((x) => x.method === p.depreciationMethod && x.fy === r.fy);
  if (row) {
    // The report's own first year already starts on the day it was written for.
    const span = { from: maxDate(row.from ?? year.from, year.from), to: year.to };
    const what = tr("折旧报告", "depreciation schedule");
    const [dv, works] = sold ? [untilSold(row.div40, span.from), untilSold(row.div43, span.from)] : [held(row.div40, span, what), held(row.div43, span, what)];
    add("declineInValue", tr(`折旧报告（${p.depreciationMethod === "DV" ? "余额递减法" : "直线法"}${dv.note}）`, `Depreciation schedule (${p.depreciationMethod === "DV" ? "diminishing value" : "prime cost"}${dv.note})`), dv.amount, dv.note ? "review" : "verified", schedules[0].name);
    add("capitalWorks", tr(`折旧报告${works.bare && `（${works.bare}）`}`, `Depreciation schedule${works.bare && ` (${works.bare})`}`), works.amount, works.note ? "review" : "verified", schedules[0].name);
  } else if (schedules.length) issue("fix", "scheduleyear", tr("折旧报告里没有本财年", "The depreciation schedule has no row for this income year"), tr(`${schedules[0].name} 没有 ${r.label} 这一行。`, `${schedules[0].name} has no row for ${r.label}.`));
  else if (!manualHas("capitalWorks")) issue("info", "noschedule", tr("没有折旧报告", "No depreciation schedule"), tr("1987 年 9 月 15 日以后建的房子，建筑折旧（每年 2.5%）经常漏报。可以考虑找工料测量师（quantity surveyor）出一份。", "For buildings built after 15 September 1987, the capital works deduction (2.5% a year) is often missed. Consider getting a schedule from a quantity surveyor."));

  // --- Loans -------------------------------------------------------------------------------------------------------
  const mine = loans.filter((l) => l.setup.purpose === "property" && l.setup.propertyId === p.id);
  for (const l of mine) {
    const pct = l.setup.deductiblePct / 100;
    const part = pct === 1 ? "" : tr(`（可抵 ${l.setup.deductiblePct}%）`, ` (${l.setup.deductiblePct}% deductible)`);
    // Interest and loan costs follow the days the loan ran inside the income year.
    const ran = { from: maxDate(year.from, l.opened ?? year.from), to: minDate(year.to, l.closed ?? year.to) };
    const interest = held(Math.round(l.interest * pct), ran, tr("贷款利息", "loan interest"));
    add("interest", tr(`${l.key} 利息${part}${interest.note}`, `${l.key} interest${part}${interest.note}`), interest.amount, l.typed ? "estimate" : l.missing.length || interest.note ? "review" : "verified", l.typed ? tr(`对账单 ${l.docIds.length} 份，其中有手工录入的利息合计`, `Loan statements (${l.docIds.length}), including an interest total that was typed in`) : l.interestSource === "stated" ? tr("银行打印的财年利息合计", "The bank's printed interest total for the income year") : tr(`对账单逐笔相加（${l.docIds.length} 份）`, `Loan statement rows added up (${l.docIds.length === 1 ? "1 statement" : `${l.docIds.length} statements`})`));
    for (const f of l.fees) {
      const h = held(Math.round(f.amount * pct), ran, tr("贷款费用", "loan fees"));
      add("sundry", `${l.key} ${f.desc}${part}${h.note}`, h.amount, h.note ? "review" : "verified", tr(`${showDate(f.date)} 对账单`, `Loan statement, ${showDate(f.date)}`));
    }
    if (l.setup.borrowing && !l.setup.borrowing.start) issue("fix", `borrowingdate:${l.key}`, tr(`${l.key} 的借款费用还没填放款日期`, `The borrowing expenses for ${l.key} need the date the loan was drawn`), tr("要从放款那天起分 5 年按天算。填好之前没有计入。", "They are spread by day over 5 years from the day the loan was drawn. They are not counted until then."));
    if (l.setup.borrowing) {
      const b = borrowingDeduction(l.setup.borrowing, l.closed, year);
      const h = held(Math.round(b.amount * pct), ran, tr("借款费用", "borrowing expenses"));
      add("borrowing", tr(`${l.key} 借款费用（${b.why}）${part}${h.note}`, `${l.key} borrowing expenses (${b.why})${part}${h.note}`), h.amount, "estimate", tr("手动填写", "Typed in by hand"));
    } else if (!l.setup.borrowingNone) {
      const charged = Object.entries(l.charges).filter(([, v]) => v > 0);
      const hint = charged.length ? tr(`对账单显示 ${charged.map(([fy, v]) => `${+fy - 1}–${fy.slice(2)} 财年收过 ${money(v)} 服务费`).join("，")}，多半就是贷款设立费。`, ` The loan statement shows ${charged.map(([fy, v]) => `${money(v)} in service fees in the ${+fy - 1}–${fy.slice(2)} income year`).join(", ")}, most likely the loan establishment fee.`) : "";
      issue("check", `borrowing:${l.key}`, tr(`${l.key} 的借款费用填了吗？`, `Have you entered the borrowing expenses for ${l.key}?`), tr(`申请费、LMI、抵押登记费超过 $100 的要分 5 年抵扣${l.closed ? "；这笔贷款在本财年还清，没抵完的余额今年一次抵完" : ""}。${hint}`, `Application fees, LMI and mortgage registration fees over $100 are deducted over 5 years${l.closed ? "; this loan was repaid this income year, so whatever is left is deducted this year" : ""}.${hint}`));
    }
    if (l.missing.length) issue("fix", `loangap:${l.key}`, tr(`${l.key} 缺对账单`, `Loan statements missing for ${l.key}`), tr(`缺 ${l.missing.map(showPeriod).join("、")}，利息可能少算。`, `Missing ${l.missing.map(showPeriod).join(", ")}, so the interest may be understated.`));
    for (const name of l.overlapping) issue("check", `loanoverlap:${l.key}:${name}`, tr(`${name} 和同一笔贷款的另一份对账单日期重叠`, `${name} overlaps another statement of the same loan`), tr("手工录入的只有一个利息合计，拆不开，所以这一份没有计入，免得利息算两遍。重叠以外的日子如果也要算，请把录入的期间和利息改成只含没重叠的部分。", "A typed-in statement has one interest total that cannot be split, so this one is not counted, to avoid counting interest twice. If it also covers days the other does not, change the typed period and interest to those days only."));
    if (l.interestMismatch) issue("check", `loandiff:${l.key}`, tr(`${l.key} 的两个利息数字不一样`, `The two interest figures for ${l.key} differ`), tr(`银行打印的财年合计是 ${money(l.interestMismatch.stated)}，逐笔相加是 ${money(l.interestMismatch.rows)}。目前用银行的合计。`, `The bank's printed total for the income year is ${money(l.interestMismatch.stated)} and the rows add up to ${money(l.interestMismatch.rows)}. The bank's total is used for now.`));
    for (const t of l.laterDraws)
      issue("check", `redraw:${l.key}:${t.date}:${t.amount}`, tr(`${l.key} 在 ${showDate(t.date)} 又提了 ${money(t.amount)}`, `${l.key} had a further drawing of ${money(t.amount)} on ${showDate(t.date)}`), tr("这笔钱提出来之后没有直接付给投资房的话，对应的利息不能抵扣，要把可抵比例调低。", "If this money was not paid straight to the rental property after it was drawn, the interest on it cannot be deducted and the share used for investment has to be lowered."));
    const top = topUpOf(l, mine);
    if (top) {
      const back = top.old.refunded ? tr(`（另外多还的 ${money(top.old.refunded)} 已扣除，那是退给你的钱）`, ` (the ${money(top.old.refunded)} overpaid on top is left out, as it is yours to get back)`) : "";
      const facts = tr(`${l.key} 在 ${showDate(l.opened!)} 放款 ${money(l.drawn)}，还清 ${top.old.key} 用了 ${money(top.old.payout)}${back}。`, `${l.key} was drawn on ${showDate(l.opened!)} for ${money(l.drawn)}, and ${money(top.old.payout)} of it paid out ${top.old.key}${back}.`);
      const use = l.setup.topUpUse;
      const now = l.setup.deductiblePct;
      if (!use) issue("fix", `topup:${l.key}`, tr(`转贷时多借了 ${money(top.extra)}，花在哪里？`, `Where did the extra ${money(top.extra)} borrowed in the refinance go?`), tr(`${facts}ATO 看的是这笔钱放款之后直接付给了谁。请在贷款那一栏选用途。`, `${facts} The ATO looks at who this money was paid to straight after it was drawn. Choose what it was used for in the loan's section.`));
      else {
        const limit = use === "works" || use === "debt" || use === "mixed" ? top.maxPct : top.keepPct;
        const why = {
          works: tr("旧贷款本来就有一部分不能抵，转贷之后还是不能抵。", "Part of the old loan was already not deductible, and it stays that way after the refinance."),
          debt: tr("旧贷款本来就有一部分不能抵，转贷之后还是不能抵。", "Part of the old loan was already not deductible, and it stays that way after the refinance."),
          mixed: tr("多借的钱只有花在这处投资房上的那部分能抵。", "Only the part of the extra money spent on this rental property is deductible."), other: tr("多借的钱花在另一处投资房上，利息要算到那一处。", "The extra money was spent on another rental property, so its interest belongs to that property."),
          savings: tr("补回以前花掉的积蓄，一般不算用在投资房上。", "Topping savings back up after spending them does not usually count as money used for the rental property."), private: tr("花在私人用途或自住房上的部分不能抵。", "The part spent on private use or on your own home is not deductible."),
        }[use];
        if (now > limit || (use === "mixed" && now === limit)) issue("fix", `topuppct:${l.key}`, tr(`${l.key} 的可抵比例要调低`, `The share used for investment for ${l.key} has to be lowered`), tr(`${facts}${why}可抵比例${use === "mixed" ? "应该低于" : "最多约"} ${limit}%，现在填的是 ${now}%。`, `${facts} ${why} The share used for investment should be ${use === "mixed" ? "below" : "no more than about"} ${limit}%, and it is set to ${now}% now.`));
        if (use === "works" || use === "mixed") issue("check", `works:${l.key}`, tr("用多借的钱做的工程，本身报了吗？", "Have you claimed the work paid for with the extra borrowing?"),
          tr(`${facts}利息可以抵，前提是放款后的银行流水能对上付款。工程是另一笔抵扣：修坏掉的东西当年全额，翻新改造每年 2.5%，新设备按年限折旧。把它填进手动行，或者请测量师更新折旧报告；已经报了或不属于本财年，就写一句说明放过。`, `${facts} The interest is deductible, as long as the bank transactions after the loan was drawn match the payments. The work is a separate deduction: fixing something broken is claimed in full this year, renovations and improvements at 2.5% a year, and new equipment over its effective life. Enter it in the manual rows, or ask a quantity surveyor to update the depreciation schedule. If it is already claimed or does not belong to this income year, write a line saying so and mark it as settled.`));
        if (use === "debt") issue("check", `topupdebt:${l.key}`, tr(`用 ${money(top.extra)} 还掉的旧债，要有借款记录`, `Keep the loan records for the old debt repaid with ${money(top.extra)}`), tr(`${facts}旧债当时的钱确实花在这处投资房上，利息才能抵。请留好旧借款的合同和付款记录。`, `${facts} The interest is only deductible if the old debt was itself spent on this rental property. Keep the contract and payment records for the old borrowing.`));
        if (use === "other") issue("check", `topupother:${l.key}`, tr("多借部分的利息，填到另一处投资房了吗？", "Have you entered the interest on the extra borrowing under the other rental property?"),
          tr(`${facts}本财年利息里约 ${money(Math.round((l.interest * top.extra) / l.drawn))} 属于另一处投资房，请在那一处加一条手动的利息。工程本身也在那一处报。`, `${facts} About ${money(Math.round((l.interest * top.extra) / l.drawn))} of this income year's interest belongs to the other rental property. Add a manual interest row there. The work itself is also claimed there.`));
      }
    }
  }
  const gaps = mine.length ? uncovered(rented, mine.map((l) => l.active)).filter((g) => daysBetween(g.from, g.to) > 3) : [];
  if (gaps.length) {
    const filled = manualHas("interest");
    issue(filled ? "check" : "fix", "loanchain", tr("有一段时间查不到贷款", "No loan found for part of the year"), tr(`${gaps.map(showPeriod).join("、")} 没有任何贷款对账单。如果中间转过别的银行，缺的就是那家的利息、解押费和设立费。${filled ? "目前用手动行补上了。" : ""}`, `There is no loan statement for ${gaps.map(showPeriod).join(", ")}. If the loan moved to another bank in between, that bank's interest, discharge fee and establishment fee are what is missing.${filled ? " Manual rows fill the gap for now." : ""}`));
  }
  if (!mine.length && !manualHas("interest")) issue("check", "noloan", tr("没有贷款利息", "No loan interest"), tr("如果这处物业有贷款，请上传对账单，并在“核对”里指明贷款属于哪处物业。", 'If this property has a loan, upload the loan statements and say which property the loan belongs to in the "Properties and loans" step.'));

  for (const m of p.manual) add(m.category, m.note || say(RENTAL[m.category]), m.amount, m.status, tr("手动填写", "Typed in by hand"));

  // Fixing damage that was already there at purchase is part of the price paid, not a repair.
  if (p.availableFrom && p.availableFrom > addMonths(year.from, -12) && (assets.length || lines.some((l) => l.category === "repairs" && l.amount > 0)))
    issue("check", "initial", tr("刚开始出租的房子：维修里有没有买来时就有的毛病？", "Do the repairs fix defects the property already had when you bought it?"), tr(`${showDate(p.availableFrom)} 才开始出租。买房时已经存在的损坏或老化，修理费算买入成本（initial repairs），不能当年抵扣，卖房时计入成本。有这种情况，就用手动行在“维修保养”里填负数扣掉，或者在上面把那一笔选成“不报”。`, `The property was first rented from ${showDate(p.availableFrom)}. The cost of fixing damage or wear that was already there when you bought it is part of the purchase cost (initial repairs). It cannot be deducted this year and goes into the cost base when you sell. If that applies, take it off with a negative amount under "Repairs and maintenance" in the manual rows, or set that item above to "Not claimed".`));

  if (p.partYear === "private" && scaled.length)
    issue("check", "partyear", tr("持有成本已经按可出租的天数分摊", "Holding costs are apportioned to the days available for rent"), tr(`可出租期间是 ${showPeriod(rented)}。分摊了：${scaled.join("、")}。中介代付的费用和手动行没有分摊：只和出租有关的（中介费、招租广告、租客造成的维修）本来就全额可抵，其余的请在手动行里直接填可抵的部分。`, `The period available for rent is ${showPeriod(rented)}. Apportioned: ${scaled.join(", ")}. Costs the agent paid and manual rows are not apportioned. Costs that relate only to renting (agent fees, advertising for tenants, repairs for damage by tenants) are deductible in full anyway. For the rest, enter only the deductible part in the manual rows.`));

  // --- Totals ------------------------------------------------------------------------------------------------------
  const shareTotal = sum(Object.values(p.shares));
  if (!shareTotal) issue("fix", "shares", tr("还没填产权比例", "Ownership share is not entered"), tr("按产权证（title）上的比例填。只在一个人名下的房子，亏损只能算在那个人身上，不能两个人平分。", "Enter the shares shown on the title. If the property is in one person's name only, the loss belongs to that person and cannot be split between two people."));
  else if (shareTotal > 100.001) issue("fix", "shares", tr("产权比例加起来超过 100%", "Ownership shares add up to more than 100%"), tr(`现在是 ${shareTotal}%。按产权证（title）上的比例填。`, `They add up to ${shareTotal}% now. Enter the shares shown on the title.`));
  else if (shareTotal < 99.999) issue("info", "shares", tr("产权比例加起来不到 100%", "Ownership shares add up to less than 100%"), tr(`现在是 ${shareTotal}%，其余部分当作属于没在这里报税的人。`, `They add up to ${shareTotal}% now. The rest is treated as belonging to someone whose tax return is not prepared here.`));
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
