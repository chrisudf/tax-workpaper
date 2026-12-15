import { RENTAL, RENTAL_ORDER } from "../engine/categories.ts";
import { emptySetup, topUpOf, type LoanYear } from "../engine/loans.ts";
import { personOf } from "../engine/person.ts";
import { propertyOf, type Line, type PropertyResult } from "../engine/property.ts";
import { SOURCES } from "../engine/rules.ts";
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
  return (
    <>
      <p className="lead">机器读出来的数字在这里过一遍。先指明每笔贷款的用途，再看每处房的明细。</p>

      {loose.length > 0 && (
        <section className="card">
          <h2>这些文件属于谁</h2>
          {loose.map((d) => {
            const personal = d.parsed!.kind === "incomeStatement" || d.parsed!.kind === "healthStatement";
            const opts = personal ? wp.persons.map((x): [string, string] => [x.id, nameOf(x)]) : wp.properties.map((x): [string, string] => [x.id, x.name || "未命名"]);
            return (
              <div className="row" key={d.id}>
                <span>{KIND[d.parsed!.kind]} · {d.name}</span>
                <Select label={`${d.name} 属于`} value={(personal ? d.personId : d.propertyId) ?? ""} options={[["", "还没选（不计入）"], ...opts]}
                  onChange={(v) => edit((w) => { const x = w.docs.find((y) => y.id === d.id)!; if (personal) x.personId = v || undefined; else x.propertyId = v || undefined; })} />
              </div>
            );
          })}
        </section>
      )}

      {wp.persons.map((p, i) => r.persons[i].lines.some((l) => l.source !== "手动填写" && l.field.startsWith("Salary")) ? null : (
        <section className="card" key={p.id}>
          <h2>{nameOf(p)}的工资</h2>
          <p className="hint">没有能读的收入证明。照着 myGov 里的 Income statement 填，多个雇主就填合计。</p>
          <div className="grid">
            {([["gross", "Total gross amount"], ["withheld", "PAYGW amount（已扣税）"], ["rfb", "Reportable fringe benefits"], ["resc", "Reportable employer super"]] as const).map(([k, t]) => (
              <Field key={k} label={t}>{(id) => <Money id={id} value={p.manualSalary?.[k]} onChange={(v) => edit((d) => { d.persons[i].manualSalary = { gross: 0, withheld: 0, rfb: 0, resc: 0, ...d.persons[i].manualSalary, [k]: v }; })} />}</Field>
            ))}
          </div>
        </section>
      ))}

      {r.loans.length > 0 && (
        <section className="card">
          <h2>贷款</h2>
          <p>能不能抵，看借来的钱花在哪里，不看拿哪套房做抵押。自住房的贷款选“自住或私人”。</p>
          {r.loans.map((l) => <Loan key={l.key} l={l} all={r.loans} wp={wp} edit={edit} />)}
        </section>
      )}

      {r.properties.map((p, i) => <PropertyCard key={p.property.id} p={p} wp={wp} edit={edit} set={(f) => edit((d) => f(d.properties[i]))} label={r.rules.label} />)}
      <button onClick={() => edit((d) => { d.properties.push({ ...newProperty(crypto.randomUUID(), d.persons), name: `投资房 ${d.properties.length + 1}` }); })}>手动加一处投资房</button>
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
        <div><b>{l.key}</b><p className="hint">{showPeriod(l.active)}{l.closed ? "，已还清" : ""}，{l.docIds.length} 份对账单，本财年利息 <b>{money(l.interest)}</b></p></div>
        <Select label={`${l.key} 的用途`} value={where} options={[["", "还没选（不计入）"], ...wp.properties.map((p): [string, string] => [`p:${p.id}`, `投资房：${p.name}`]), ["private", "自住或私人（不可抵）"]]}
          onChange={(v) => set((x) => { delete x.topUpUse; x.purpose = v.startsWith("p:") ? "property" : v === "private" ? "private" : "unset"; x.propertyId = v.startsWith("p:") ? v.slice(2) : undefined; })} />
      </div>
      {s.purpose === "property" && (
        <div className="grid tight">
          {top && (
            <Field wide label={`转贷多借的 ${money(top.extra)} 花在哪里`} hint="看放款之后这笔钱直接付给了谁">{(id) => (
              <Select id={id} value={s.topUpUse ?? ""} onChange={(v) => set((x) => { if (v) x.topUpUse = v; else delete x.topUpUse; })}
                options={[["", "还没选"], ["works", "放款后付了这处房的维修、装修、设备"], ["debt", "还了当初为这处房借的其他钱"], ["mixed", "一部分花在这处房，一部分没有"], ["other", "花在另一处投资房上"], ["savings", "补回以前花掉的积蓄（一般不能抵）"], ["private", "私人用途或自住房（不能抵）"]]} />
            )}</Field>
          )}
          <Field label="用在投资上的比例" hint="有一部分钱花在私人用途就调低">{(id) => <Num id={id} value={s.deductiblePct} max={100} suffix="%" onChange={(v) => set((x) => { x.deductiblePct = v ?? 100; })} />}</Field>
          <div className="field wide">
            <Check checked={!!s.borrowingNone} onChange={(v) => set((x) => { x.borrowingNone = v; if (v) delete x.borrowing; })}>这笔贷款没有设立费、LMI 或抵押登记费</Check>
            <p className="hint">有的话填在下面，超过 $100 的分 5 年抵。<Ext href={SOURCES.rental}>ATO 说明</Ext></p>
          </div>
          {!s.borrowingNone && <>
            <Field label="借款费用总额">{(id) => <Money id={id} value={b?.total} onChange={(v) => (v ? setB({ total: v }) : set((x) => { delete x.borrowing; }))} />}</Field>
            {b && <>
              <Field label="放款日期">{(id) => <DateInput id={id} value={b.start || undefined} onChange={(v) => setB({ start: v ?? "" })} />}</Field>
              <Field label="贷款年限">{(id) => <Num id={id} value={b.termYears} max={40} suffix="年" onChange={(v) => setB({ termYears: v || 30 })} />}</Field>
              <Field label="以前年度已经抵过" hint="看去年税表的 Borrowing expenses">{(id) => <Money id={id} value={b.claimed} onChange={(v) => setB({ claimed: Math.min(v, b.total) })} />}</Field>
            </>}
          </>}
        </div>
      )}
    </div>
  );
}

/** What an agent can have paid for the owner. Interest, borrowing costs and depreciation never come from an agent. */
const SPENT = RENTAL_ORDER.filter((c) => !RENTAL[c].income && !["borrowing", "interest", "declineInValue", "capitalWorks"].includes(c));
const LIFE_HINT = "ATO 定的年限（effective life）。例：分体空调 10 年，热水器、灶具、烤箱 12 年，洗碗机、地毯 8 年，百叶窗 10 年，吊扇 5 年。折旧方法用上面选的那一种。";
const CHOICES: [AssetChoice, string][] = [
  ["repair", "维修：当年全额"], ["immediate", "小额资产：当年全额"], ["pool", "低值资产池：首年 18.75%"], ["life", "新设备：按使用年限折旧"], ["capitalWorks", "结构改造：每年 2.5%"], ["exclude", "不报，或折旧报告已经包含"],
];

function PropertyCard({ p, wp, set, edit, label }: { p: PropertyResult; set: (f: (x: Property) => void) => void; label: string } & Pick<StepProps, "wp" | "edit">) {
  const q = p.property;
  const detail = (key: string, patch: { date?: string; lifeYears?: number }) => set((x) => { const m = (x.assetDetails ??= {}); m[key] = { ...m[key], ...patch }; });
  const carry = (j: number, patch: Partial<CarriedAsset>) => set((x) => { Object.assign(x.carried![j], patch); });
  const groups = RENTAL_ORDER.map((c) => [c, p.lines.filter((l) => l.category === c)] as const).filter(([, l]) => l.length);
  return (
    <section className="card">
      <div className="row head"><h2>{q.name || "未命名物业"}</h2>
        <button className="link" onClick={() => confirm(`删除 ${q.name}？已上传的文件会保留。`) && edit((d) => {
          d.properties = d.properties.filter((x) => x.id !== q.id);
          for (const x of d.docs) if (x.propertyId === q.id) delete x.propertyId;
        })}>删除</button></div>
      <div className="grid">
        <Field label="名称">{(id) => <input id={id} value={q.name} onChange={(e) => set((x) => { x.name = e.target.value; })} />}</Field>
        <Field label="地址" wide hint="账单按街道门牌和单元号匹配">{(id) => <input id={id} value={q.address} onChange={(e) => set((x) => { x.address = e.target.value; })} />}</Field>
        <Field label="首次可出租的日期" hint="招租广告挂出来就算">{(id) => <DateInput id={id} value={q.availableFrom} onChange={(v) => set((x) => { x.availableFrom = v; })} />}</Field>
        <Field label="停止出租的日期" hint="还在出租就空着">{(id) => <DateInput id={id} value={q.availableTo} onChange={(v) => set((x) => { x.availableTo = v; })} />}</Field>
        {p.partYear && (
          <Field label="其余时间，房子在自己手里吗" hint="在自己手里的，利息、市政费、保险、折旧按可出租的天数抵">{(id) => (
            <Select<NonNullable<Property["partYear"]> | ""> id={id} value={q.partYear ?? ""} onChange={(v) => set((x) => { if (v) x.partYear = v; else delete x.partYear; })}
              options={[["", "还没回答（先按分摊算）"], ["private", "在：自住、空着没招租、装修"], ["notOwned", "不在：还没买，或已经卖了"]]} />
          )}</Field>
        )}
        <Field label={`${label} 出租了几周`}>{(id) => <Num id={id} value={q.weeksRented} max={53} suffix="周" onChange={(v) => set((x) => { x.weeksRented = v; })} />}</Field>
        {wp.persons.map((x) => <Field key={x.id} label={`${nameOf(x)}的产权比例`}>{(id) => <Num id={id} value={q.shares[x.id] ?? 0} max={100} suffix="%" onChange={(v) => set((y) => { y.shares[x.id] = v ?? 0; })} />}</Field>)}
        <Field label="折旧方法" hint="第一年选定后不能换">{(id) => <Select id={id} value={q.depreciationMethod} onChange={(v) => set((x) => { x.depreciationMethod = v; })} options={[["DV", "余额递减法（Diminishing value）"], ["PC", "直线法（Prime cost）"]]} />}</Field>
      </div>
      <Check checked={q.strata} onChange={(v) => set((x) => { x.strata = v; })}>公寓或联排，要交物业费（body corporate）</Check>

      {p.assets.map((a) => (
        <div className="callout" key={a.key}>
          <div className="row"><div><b>{a.label}</b> {money(a.amount)}<p className="hint">修好坏掉的是维修；新装、整件更换是资产。小额资产和低值池按每位业主自己出的那份看金额。折旧只适用于新买的设备，二手的不能抵。用过低值池，以后不到 $1,000 的新设备都要放进去。</p></div>
            <Select label={`${a.label} 怎么处理`} value={a.choice ?? ""} options={[["", "还没选（不计入）"], ...CHOICES.filter(([c]) => (c !== "immediate" || a.canImmediate) && (c !== "pool" || a.canPool))]}
              onChange={(v) => set((x) => { if (v) x.assetChoices[a.key] = v as AssetChoice; else delete x.assetChoices[a.key]; })} /></div>
          {(a.choice === "life" || a.choice === "capitalWorks") && (
            <div className="grid tight">
              {!a.date && <Field label={a.choice === "life" ? "开始使用的日期" : "完工日期"} hint="报表上没有日期">{(id) => <DateInput id={id} value={a.typedDate} onChange={(v) => detail(a.key, { date: v })} />}</Field>}
              {a.choice === "life" && <Field label="使用年限" hint={LIFE_HINT}>{(id) => <Num id={id} value={a.lifeYears} max={40} suffix="年" onChange={(v) => detail(a.key, { lifeYears: v || undefined })} />}</Field>}
            </div>
          )}
        </div>
      ))}

      {p.guessed.length > 0 && (
        <div className="callout">
          <b>没认出类别的费用</b>
          <p className="hint">中介报表上的名字对不上任何栏目，先算作维修。抵扣总额不变，但 myTax 要按栏目填。</p>
          {p.guessed.map((g) => (
            <div className="row" key={g.key}><span>{g.label} {money(g.amount)}</span>
              <Select<RentalCategory | ""> label={`${g.label} 的栏目`} value={g.picked ? g.category : ""} options={[["", "还没选（先算作维修）"], ...SPENT.map((c): [RentalCategory, string] => [c, RENTAL[c].zh])]}
                onChange={(v) => set((x) => { const m = (x.lineCategory ??= {}); if (v) m[g.key] = v; else delete m[g.key]; })} /></div>
          ))}
        </div>
      )}

      <table className="lines">
        <thead><tr><th>栏目（整处物业，100%）</th><th>状态</th><th className="r">金额</th></tr></thead>
        <tbody>
          {groups.map(([c, ls]) => <Group key={c} c={c} ls={ls} />)}
          <tr className="total"><th scope="row">收入 {money(p.income)}，支出 {money(p.expenses)}</th><td /><td className="r">{money(p.net)}</td></tr>
        </tbody>
      </table>

      <h3>手动行</h3>
      <p className="hint">文件里没有的、还在等账单先估算的、要扣减的（填负数），都加在这里。</p>
      {q.manual.map((m, j) => (
        <div className="item" key={m.id}>
          <Select label="栏目" value={m.category} options={RENTAL_ORDER.map((c): [RentalCategory, string] => [c, RENTAL[c].zh])} onChange={(v) => set((x) => { x.manual[j].category = v; })} />
          <input aria-label="说明" placeholder="说明，例如：7–9 月市政费，账单还在找" value={m.note} onChange={(e) => set((x) => { x.manual[j].note = e.target.value; })} />
          <Money label="金额" negative value={m.amount} onChange={(v) => set((x) => { x.manual[j].amount = v; })} />
          <Select<Status> label="状态" value={m.status} options={[["estimate", "估算"], ["verified", "有凭证"]]} onChange={(v) => set((x) => { x.manual[j].status = v; })} />
          <button className="link" onClick={() => set((x) => { x.manual.splice(j, 1); })}>删除</button>
        </div>
      ))}
      <button onClick={() => set((x) => { x.manual.push({ id: crypto.randomUUID(), category: "councilRates", amount: 0, status: "estimate", note: "" }); })}>加一行</button>

      <h3>以前年度买的设备、做的工程</h3>
      <p className="hint">往年已经开始抵、今年还没抵完的加在这里，每年的金额会从开始那天重新算出来。折旧报告里已经有的不要再加。</p>
      {(q.carried ?? []).map((c, j) => (
        <div className="item block" key={c.id}>
          <div className="grid tight">
            <Field label="名称">{(id) => <input id={id} placeholder="例如：2024 年换的热水器" value={c.label} onChange={(e) => carry(j, { label: e.target.value })} />}</Field>
            <Field label="成本（整处物业）">{(id) => <Money id={id} value={c.cost} onChange={(v) => carry(j, { cost: v })} />}</Field>
            <Field label="开始使用或完工的日期">{(id) => <DateInput id={id} value={c.date} onChange={(v) => carry(j, { date: v })} />}</Field>
            <Field label="处理方式">{(id) => <Select<CarriedAsset["choice"]> id={id} value={c.choice} onChange={(v) => carry(j, { choice: v })} options={[["pool", "低值资产池"], ["life", "按使用年限折旧"], ["capitalWorks", "结构改造：每年 2.5%"]]} />}</Field>
            {c.choice === "life" && <Field label="使用年限" hint={LIFE_HINT}>{(id) => <Num id={id} value={c.lifeYears} max={40} suffix="年" onChange={(v) => carry(j, { lifeYears: v || undefined })} />}</Field>}
          </div>
          <button className="link" onClick={() => set((x) => { x.carried!.splice(j, 1); })}>删除</button>
        </div>
      ))}
      <button onClick={() => set((x) => { (x.carried ??= []).push({ id: crypto.randomUUID(), label: "", cost: 0, choice: "pool" }); })}>加一项</button>
    </section>
  );
}

function Group({ c, ls }: { c: RentalCategory; ls: Line[] }) {
  const worst: Status = ls.some((l) => l.status === "estimate") ? "estimate" : ls.some((l) => l.status === "review") ? "review" : "verified";
  return (
    <tr>
      <td>
        <details>
          <summary>{RENTAL[c].zh} <small>{RENTAL[c].en}</small></summary>
          <ul>{ls.map((l, i) => <li key={i}><span>{l.label}<small>{l.source}</small></span><span className="amt">{money(l.amount)}</span></li>)}</ul>
        </details>
      </td>
      <td><Tag status={worst} /></td>
      <td className="r">{money(sum(ls.map((l) => l.amount)))}</td>
    </tr>
  );
}
