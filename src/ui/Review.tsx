import { RENTAL, RENTAL_ORDER } from "../engine/categories.ts";
import { emptySetup, topUpOf, type LoanYear } from "../engine/loans.ts";
import { personOf } from "../engine/person.ts";
import { propertyOf, type Line, type PropertyResult } from "../engine/property.ts";
import { SOURCES } from "../engine/rules.ts";
import { say, tr } from "../i18n.ts";
import { nameOf, newProperty, type AssetChoice, type CarriedAsset, type LoanSetup, type Property, type RentalCategory, type Status } from "../model.ts";
import { money, showPeriod, sum } from "../util.ts";
import { Check, DateInput, Ext, Field, Money, Num, Select, Tag } from "./fields.tsx";
import { KIND } from "./Upload.tsx";
import type { StepProps } from "./App.tsx";

export function Review({ wp, r, edit }: StepProps) {
  const loose = wp.docs.filter((d) => {
    const k = d.parsed?.kind;
    if (!k || k === "loanStatement") return false;
    return k === "incomeStatement" || k === "healthStatement" ? !!d.personId || !personOf(d, wp.persons) : !!d.propertyId || !propertyOf(d, wp.properties);
  });
  // A salary line read from a file names that file as its source, in either language. One that was typed in does not.
  const statements = new Set(wp.docs.filter((d) => d.parsed?.kind === "incomeStatement").map((d) => d.name));
  return (
    <>
      <p className="lead">{tr("机器读出来的数字在这里过一遍。先指明每笔贷款的用途，再看每处房的明细。", "Go through the figures that were read from your documents. First say what each loan was used for, then check the detail for each property.")}</p>

      {loose.length > 0 && (
        <section className="card">
          <h2>{tr("这些文件属于谁", "Who these documents belong to")}</h2>
          {loose.map((d) => {
            const personal = d.parsed!.kind === "incomeStatement" || d.parsed!.kind === "healthStatement";
            const opts = personal ? wp.persons.map((x): [string, string] => [x.id, nameOf(x)]) : wp.properties.map((x): [string, string] => [x.id, x.name || tr("未命名", "Unnamed")]);
            return (
              <div className="row" key={d.id}>
                <span>{say(KIND[d.parsed!.kind])} · {d.name}</span>
                <Select label={tr(`${d.name} 属于`, `${d.name} belongs to`)} value={(personal ? d.personId : d.propertyId) ?? ""} options={[["", tr("还没选（不计入）", "Not chosen (not counted)")], ...opts]}
                  onChange={(v) => edit((w) => { const x = w.docs.find((y) => y.id === d.id)!; if (personal) x.personId = v || undefined; else x.propertyId = v || undefined; })} />
              </div>
            );
          })}
        </section>
      )}

      {wp.persons.map((p, i) => r.persons[i].lines.some((l) => statements.has(l.source) && l.field.startsWith("Salary")) ? null : (
        <section className="card" key={p.id}>
          <h2>{tr(`${nameOf(p)}的工资`, `Salary: ${nameOf(p)}`)}</h2>
          <p className="hint">{tr("没有能读的收入证明。照着 myGov 里的 Income statement 填，多个雇主就填合计。", "No income statement could be read. Copy the figures from your Income statement in myGov. With more than one employer, enter the totals.")}</p>
          <div className="grid">
            {([["gross", "Total gross amount"], ["withheld", tr("PAYGW amount（已扣税）", "PAYGW amount (tax withheld)")], ["rfb", "Reportable fringe benefits"], ["resc", "Reportable employer super"]] as const).map(([k, t]) => (
              <Field key={k} label={t}>{(id) => <Money id={id} value={p.manualSalary?.[k]} onChange={(v) => edit((d) => { d.persons[i].manualSalary = { gross: 0, withheld: 0, rfb: 0, resc: 0, ...d.persons[i].manualSalary, [k]: v }; })} />}</Field>
            ))}
          </div>
        </section>
      ))}

      {r.loans.length > 0 && (
        <section className="card">
          <h2>{tr("贷款", "Loans")}</h2>
          <p>{tr("能不能抵，看借来的钱花在哪里，不看拿哪套房做抵押。自住房的贷款选“自住或私人”。", "Whether interest can be claimed depends on what the borrowed money was spent on, not on which property secures the loan. For the loan on your own home, choose \"Own home or private\".")}</p>
          {r.loans.map((l) => <Loan key={l.key} l={l} all={r.loans} wp={wp} edit={edit} />)}
        </section>
      )}

      {r.properties.map((p, i) => <PropertyCard key={p.property.id} p={p} wp={wp} edit={edit} set={(f) => edit((d) => f(d.properties[i]))} label={r.rules.label} />)}
      <button onClick={() => edit((d) => { d.properties.push({ ...newProperty(crypto.randomUUID(), d.persons), name: tr(`投资房 ${d.properties.length + 1}`, `Rental property ${d.properties.length + 1}`) }); })}>{tr("手动加一处投资房", "Add a rental property")}</button>
    </>
  );
}

function Loan({ l, all, wp, edit }: { l: LoanYear; all: LoanYear[] } & Pick<StepProps, "wp" | "edit">) {
  const set = (f: (s: LoanSetup) => void) => edit((d) => { f((d.loans[l.key] ??= emptySetup())); });
  const s = l.setup;
  const where = s.purpose === "property" ? (wp.properties.some((p) => p.id === s.propertyId) ? `p:${s.propertyId}` : "") : s.purpose === "private" ? "private" : "";
  const b = s.borrowing;
  const top = s.purpose === "property" ? topUpOf(l, all.filter((o) => o.setup.purpose === "property" && o.setup.propertyId === s.propertyId)) : undefined;
  const setB = (patch: Partial<NonNullable<LoanSetup["borrowing"]>>) => set((x) => { x.borrowing = { total: 0, start: l.opened ?? "", termYears: 30, claimed: 0, ...x.borrowing, ...patch }; });
  return (
    <div className="loan">
      <div className="row">
        <div><b>{l.key}</b><p className="hint">{showPeriod(l.active)}{l.closed ? tr("，已还清", ", paid off") : ""}{tr(`，${l.docIds.length} 份对账单，本财年利息 `, `, ${l.docIds.length} ${l.docIds.length === 1 ? "statement" : "statements"}, interest this income year `)}<b>{money(l.interest)}</b></p></div>
        <Select label={tr(`${l.key} 的用途`, `What ${l.key} was used for`)} value={where} options={[["", tr("还没选（不计入）", "Not chosen (not counted)")], ...wp.properties.map((p): [string, string] => [`p:${p.id}`, tr(`投资房：${p.name}`, `Rental property: ${p.name}`)]), ["private", tr("自住或私人（不可抵）", "Own home or private (not deductible)")]]}
          onChange={(v) => set((x) => { delete x.topUpUse; x.purpose = v.startsWith("p:") ? "property" : v === "private" ? "private" : "unset"; x.propertyId = v.startsWith("p:") ? v.slice(2) : undefined; })} />
      </div>
      {s.purpose === "property" && (
        <div className="grid tight">
          {top && (
            <Field wide label={tr(`转贷多借的 ${money(top.extra)} 花在哪里`, `Where the extra ${money(top.extra)} borrowed on refinancing went`)} hint={tr("看放款之后这笔钱直接付给了谁", "Look at who this money was paid to straight after drawdown")}>{(id) => (
              <Select id={id} value={s.topUpUse ?? ""} onChange={(v) => set((x) => { if (v) x.topUpUse = v; else delete x.topUpUse; })}
                options={[["", tr("还没选", "Not chosen")], ["works", tr("放款后付了这处房的维修、装修、设备", "Paid for repairs, renovations or equipment for this property after drawdown")], ["debt", tr("还了当初为这处房借的其他钱", "Repaid other money first borrowed for this property")], ["mixed", tr("一部分花在这处房，一部分没有", "Partly spent on this property, partly not")], ["other", tr("花在另一处投资房上", "Spent on another rental property")], ["savings", tr("补回以前花掉的积蓄（一般不能抵）", "Replaced savings spent earlier (usually not deductible)")], ["private", tr("私人用途或自住房（不能抵）", "Private use or your own home (not deductible)")]]} />
            )}</Field>
          )}
          <Field label={tr("用在投资上的比例", "Share used for investment")} hint={tr("有一部分钱花在私人用途就调低", "Lower it if part of the money went to private use")}>{(id) => <Num id={id} value={s.deductiblePct} max={100} suffix="%" onChange={(v) => set((x) => { x.deductiblePct = v ?? 100; })} />}</Field>
          <div className="field wide">
            <Check checked={!!s.borrowingNone} onChange={(v) => set((x) => { x.borrowingNone = v; if (v) delete x.borrowing; })}>{tr("这笔贷款没有设立费、LMI 或抵押登记费", "This loan had no establishment fee, LMI or mortgage registration fee")}</Check>
            <p className="hint">{tr("有的话填在下面，超过 $100 的分 5 年抵。", "If it did, enter the total below. A total over $100 is claimed over 5 years. ")}<Ext href={SOURCES.rental}>{tr("ATO 说明", "ATO guidance")}</Ext></p>
          </div>
          {!s.borrowingNone && <>
            <Field label={tr("借款费用总额", "Total borrowing expenses")}>{(id) => <Money id={id} value={b?.total} onChange={(v) => (v ? setB({ total: v }) : set((x) => { delete x.borrowing; }))} />}</Field>
            {b && <>
              <Field label={tr("放款日期", "Date the loan was drawn")}>{(id) => <DateInput id={id} value={b.start || undefined} onChange={(v) => setB({ start: v ?? "" })} />}</Field>
              <Field label={tr("贷款年限", "Loan term")}>{(id) => <Num id={id} value={b.termYears} max={40} suffix={tr("年", "years")} onChange={(v) => setB({ termYears: v || 30 })} />}</Field>
              <Field label={tr("以前年度已经抵过", "Already claimed in earlier years")} hint={tr("看去年税表的 Borrowing expenses", "See Borrowing expenses in last year's tax return")}>{(id) => <Money id={id} value={b.claimed} onChange={(v) => setB({ claimed: Math.min(v, b.total) })} />}</Field>
            </>}
          </>}
        </div>
      )}
    </div>
  );
}

/** What an agent can have paid for the owner. Interest, borrowing costs and depreciation never come from an agent. */
const SPENT = RENTAL_ORDER.filter((c) => !RENTAL[c].income && !["borrowing", "interest", "declineInValue", "capitalWorks"].includes(c));
const lifeHint = () => tr("ATO 定的年限（effective life）。例：分体空调 10 年，热水器、灶具、烤箱 12 年，洗碗机、地毯 8 年，百叶窗 10 年，吊扇 5 年。折旧方法用上面选的那一种。",
  "The effective life set by the ATO. Examples: split-system air conditioner 10 years; hot water system, cooktop and oven 12 years; dishwasher and carpet 8 years; blinds 10 years; ceiling fan 5 years. The depreciation method chosen above applies.");
const choices = (): [AssetChoice, string][] => [
  ["repair", tr("维修：当年全额", "Repair: in full this year")], ["immediate", tr("小额资产：当年全额", "Small asset ($300 or less): in full this year")], ["pool", tr("低值资产池：首年 18.75%", "Low-value pool: 18.75% in the first year")], ["life", tr("新设备：按使用年限折旧", "New equipment: depreciate over its effective life")], ["capitalWorks", tr("结构改造：每年 2.5%", "Capital works (structural): 2.5% a year")], ["exclude", tr("不报，或折旧报告已经包含", "Not claimed, or already in the depreciation schedule")],
];

function PropertyCard({ p, wp, set, edit, label }: { p: PropertyResult; set: (f: (x: Property) => void) => void; label: string } & Pick<StepProps, "wp" | "edit">) {
  const q = p.property;
  const detail = (key: string, patch: { date?: string; lifeYears?: number }) => set((x) => { const m = (x.assetDetails ??= {}); m[key] = { ...m[key], ...patch }; });
  const carry = (j: number, patch: Partial<CarriedAsset>) => set((x) => { Object.assign(x.carried![j], patch); });
  const groups = RENTAL_ORDER.map((c) => [c, p.lines.filter((l) => l.category === c)] as const).filter(([, l]) => l.length);
  return (
    <section className="card">
      <div className="row head"><h2>{q.name || tr("未命名物业", "Unnamed property")}</h2>
        <button className="link" onClick={() => confirm(tr(`删除 ${q.name}？已上传的文件会保留。`, `Delete ${q.name}? Uploaded files are kept.`)) && edit((d) => {
          d.properties = d.properties.filter((x) => x.id !== q.id);
          for (const x of d.docs) if (x.propertyId === q.id) delete x.propertyId;
        })}>{tr("删除", "Delete")}</button></div>
      <div className="grid">
        <Field label={tr("名称", "Name")}>{(id) => <input id={id} value={q.name} onChange={(e) => set((x) => { x.name = e.target.value; })} />}</Field>
        <Field label={tr("地址", "Address")} wide hint={tr("账单按街道门牌和单元号匹配", "Bills are matched by street number and unit number")}>{(id) => <input id={id} value={q.address} onChange={(e) => set((x) => { x.address = e.target.value; })} />}</Field>
        <Field label={tr("首次可出租的日期", "First available for rent")} hint={tr("招租广告挂出来就算", "Counts from the day it was advertised for rent")}>{(id) => <DateInput id={id} value={q.availableFrom} onChange={(v) => set((x) => { x.availableFrom = v; })} />}</Field>
        <Field label={tr("停止出租的日期", "Last available for rent")} hint={tr("还在出租就空着", "Leave blank if it is still rented")}>{(id) => <DateInput id={id} value={q.availableTo} onChange={(v) => set((x) => { x.availableTo = v; })} />}</Field>
        {p.partYear && (
          <Field label={tr("其余时间，房子在自己手里吗", "Did you own the property for the rest of the year")} hint={tr("在自己手里的，利息、市政费、保险、折旧按可出租的天数抵", "If you did, interest, council rates, insurance and depreciation are claimed for the days it was available for rent")}>{(id) => (
            <Select<NonNullable<Property["partYear"]> | ""> id={id} value={q.partYear ?? ""} onChange={(v) => set((x) => { if (v) x.partYear = v; else delete x.partYear; })}
              options={[["", tr("还没回答（先按分摊算）", "Not answered (apportioned for now)")], ["private", tr("在：自住、空着没招租、装修", "Yes: lived in, empty and not advertised, or being renovated")], ["notOwned", tr("不在：还没买，或已经卖了", "No: not bought yet, or already sold")]]} />
          )}</Field>
        )}
        <Field label={tr(`${label} 出租了几周`, `Weeks rented in ${label}`)}>{(id) => <Num id={id} value={q.weeksRented} max={53} suffix={tr("周", "weeks")} onChange={(v) => set((x) => { x.weeksRented = v; })} />}</Field>
        {wp.persons.map((x) => <Field key={x.id} label={tr(`${nameOf(x)}的产权比例`, `Ownership share: ${nameOf(x)}`)}>{(id) => <Num id={id} value={q.shares[x.id] ?? 0} max={100} suffix="%" onChange={(v) => set((y) => { y.shares[x.id] = v ?? 0; })} />}</Field>)}
        <Field label={tr("折旧方法", "Depreciation method")} hint={tr("第一年选定后不能换", "Cannot be changed after the first year")}>{(id) => <Select id={id} value={q.depreciationMethod} onChange={(v) => set((x) => { x.depreciationMethod = v; })} options={[["DV", tr("余额递减法（Diminishing value）", "Diminishing value")], ["PC", tr("直线法（Prime cost）", "Prime cost")]]} />}</Field>
      </div>
      <Check checked={q.strata} onChange={(v) => set((x) => { x.strata = v; })}>{tr("公寓或联排，要交物业费（body corporate）", "Unit or townhouse that pays body corporate fees")}</Check>

      {p.assets.map((a) => (
        <div className="callout" key={a.key}>
          <div className="row"><div><b>{a.label}</b> {money(a.amount)}<p className="hint">{tr("修好坏掉的是维修；新装、整件更换是资产。小额资产和低值池按每位业主自己出的那份看金额。折旧只适用于新买的设备，二手的不能抵。用过低值池，以后不到 $1,000 的新设备都要放进去。", "Fixing something broken is a repair. Installing something new or replacing a whole item is an asset. For small assets and the low-value pool, the limit applies to each owner's own share of the cost. Depreciation applies only to equipment bought new; second-hand equipment cannot be claimed. Once you use the low-value pool, every later new item under $1,000 must go into it.")}</p></div>
            <Select label={tr(`${a.label} 怎么处理`, `How to treat ${a.label}`)} value={a.choice ?? ""} options={[["", tr("还没选（不计入）", "Not chosen (not counted)")], ...choices().filter(([c]) => (c !== "immediate" || a.canImmediate) && (c !== "pool" || a.canPool))]}
              onChange={(v) => set((x) => { if (v) x.assetChoices[a.key] = v as AssetChoice; else delete x.assetChoices[a.key]; })} /></div>
          {(a.choice === "life" || a.choice === "capitalWorks") && (
            <div className="grid tight">
              {!a.date && <Field label={a.choice === "life" ? tr("开始使用的日期", "Date first used") : tr("完工日期", "Completion date")} hint={tr("报表上没有日期", "The statement shows no date")}>{(id) => <DateInput id={id} value={a.typedDate} onChange={(v) => detail(a.key, { date: v })} />}</Field>}
              {a.choice === "life" && <Field label={tr("使用年限", "Effective life")} hint={lifeHint()}>{(id) => <Num id={id} value={a.lifeYears} max={40} suffix={tr("年", "years")} onChange={(v) => detail(a.key, { lifeYears: v || undefined })} />}</Field>}
            </div>
          )}
        </div>
      ))}

      {p.guessed.length > 0 && (
        <div className="callout">
          <b>{tr("没认出类别的费用", "Expenses with no recognised category")}</b>
          <p className="hint">{tr("中介报表上的名字对不上任何栏目，先算作维修。抵扣总额不变，但 myTax 要按栏目填。", "The name on the agent statement matches no category, so these count as repairs for now. The total deduction is the same, but myTax asks for each category separately.")}</p>
          {p.guessed.map((g) => (
            <div className="row" key={g.key}><span>{g.label} {money(g.amount)}</span>
              <Select<RentalCategory | ""> label={tr(`${g.label} 的栏目`, `Category for ${g.label}`)} value={g.picked ? g.category : ""} options={[["", tr("还没选（先算作维修）", "Not chosen (counted as repairs for now)")], ...SPENT.map((c): [RentalCategory, string] => [c, say(RENTAL[c])])]}
                onChange={(v) => set((x) => { const m = (x.lineCategory ??= {}); if (v) m[g.key] = v; else delete m[g.key]; })} /></div>
          ))}
        </div>
      )}

      <table className="lines">
        <thead><tr><th>{tr("栏目（整处物业，100%）", "Category (whole property, 100%)")}</th><th>{tr("状态", "Status")}</th><th className="r">{tr("金额", "Amount")}</th></tr></thead>
        <tbody>
          {groups.map(([c, ls]) => <Group key={c} c={c} ls={ls} />)}
          <tr className="total"><th scope="row">{tr(`收入 ${money(p.income)}，支出 ${money(p.expenses)}`, `Income ${money(p.income)}, expenses ${money(p.expenses)}`)}</th><td /><td className="r">{money(p.net)}</td></tr>
        </tbody>
      </table>

      <h3>{tr("手动行", "Manual rows")}</h3>
      <p className="hint">{tr("文件里没有的、还在等账单先估算的、要扣减的（填负数），都加在这里。", "Add anything here that is not in your documents, is an estimate while you wait for a bill, or has to be taken off (enter a negative amount).")}</p>
      {q.manual.map((m, j) => (
        <div className="item" key={m.id}>
          <Select label={tr("栏目", "Category")} value={m.category} options={RENTAL_ORDER.map((c): [RentalCategory, string] => [c, say(RENTAL[c])])} onChange={(v) => set((x) => { x.manual[j].category = v; })} />
          <input aria-label={tr("说明", "Note")} placeholder={tr("说明，例如：7–9 月市政费，账单还在找", "Note, e.g. council rates for July to September, still looking for the bill")} value={m.note} onChange={(e) => set((x) => { x.manual[j].note = e.target.value; })} />
          <Money label={tr("金额", "Amount")} negative value={m.amount} onChange={(v) => set((x) => { x.manual[j].amount = v; })} />
          <Select<Status> label={tr("状态", "Status")} value={m.status} options={[["estimate", tr("估算", "Estimate")], ["verified", tr("有凭证", "Documented")]]} onChange={(v) => set((x) => { x.manual[j].status = v; })} />
          <button className="link" onClick={() => set((x) => { x.manual.splice(j, 1); })}>{tr("删除", "Delete")}</button>
        </div>
      ))}
      <button onClick={() => set((x) => { x.manual.push({ id: crypto.randomUUID(), category: "councilRates", amount: 0, status: "estimate", note: "" }); })}>{tr("加一行", "Add a row")}</button>

      <h3>{tr("以前年度买的设备、做的工程", "Equipment bought and works done in earlier years")}</h3>
      <p className="hint">{tr("往年已经开始抵、今年还没抵完的加在这里，每年的金额会从开始那天重新算出来。折旧报告里已经有的不要再加。", "Add items you started claiming in an earlier year and have not finished claiming. Each year's amount is worked out again from the start date. Do not add anything already in the depreciation schedule.")}</p>
      {(q.carried ?? []).map((c, j) => (
        <div className="item block" key={c.id}>
          <div className="grid tight">
            <Field label={tr("名称", "Name")}>{(id) => <input id={id} placeholder={tr("例如：2024 年换的热水器", "e.g. hot water system replaced in 2024")} value={c.label} onChange={(e) => carry(j, { label: e.target.value })} />}</Field>
            <Field label={tr("成本（整处物业）", "Cost (whole property)")}>{(id) => <Money id={id} value={c.cost} onChange={(v) => carry(j, { cost: v })} />}</Field>
            <Field label={tr("开始使用或完工的日期", "Date first used or completed")}>{(id) => <DateInput id={id} value={c.date} onChange={(v) => carry(j, { date: v })} />}</Field>
            <Field label={tr("处理方式", "Treatment")}>{(id) => <Select<CarriedAsset["choice"]> id={id} value={c.choice} onChange={(v) => carry(j, { choice: v })} options={[["pool", tr("低值资产池", "Low-value pool")], ["life", tr("按使用年限折旧", "Depreciate over effective life")], ["capitalWorks", tr("结构改造：每年 2.5%", "Capital works (structural): 2.5% a year")]]} />}</Field>
            {c.choice === "life" && <Field label={tr("使用年限", "Effective life")} hint={lifeHint()}>{(id) => <Num id={id} value={c.lifeYears} max={40} suffix={tr("年", "years")} onChange={(v) => carry(j, { lifeYears: v || undefined })} />}</Field>}
          </div>
          <button className="link" onClick={() => set((x) => { x.carried!.splice(j, 1); })}>{tr("删除", "Delete")}</button>
        </div>
      ))}
      <button onClick={() => set((x) => { (x.carried ??= []).push({ id: crypto.randomUUID(), label: "", cost: 0, choice: "pool" }); })}>{tr("加一项", "Add an item")}</button>
    </section>
  );
}

function Group({ c, ls }: { c: RentalCategory; ls: Line[] }) {
  const worst: Status = ls.some((l) => l.status === "estimate") ? "estimate" : ls.some((l) => l.status === "review") ? "review" : "verified";
  return (
    <tr>
      <td>
        <details>
          <summary>{tr(<>{RENTAL[c].zh} <small>{RENTAL[c].en}</small></>, <>{RENTAL[c].en}</>)}</summary>
          <ul>{ls.map((l, i) => <li key={i}><span>{l.label}<small>{l.source}</small></span><span className="amt">{money(l.amount)}</span></li>)}</ul>
        </details>
      </td>
      <td><Tag status={worst} /></td>
      <td className="r">{money(sum(ls.map((l) => l.amount)))}</td>
    </tr>
  );
}
