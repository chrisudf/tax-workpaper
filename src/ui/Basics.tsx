import { RULES } from "../engine/rules.ts";
import { tr } from "../i18n.ts";
import { newPerson, type Person } from "../model.ts";
import { Check, Field, Money, Num, Select } from "./fields.tsx";
import type { StepProps } from "./App.tsx";

export function Basics({ wp, edit }: StepProps) {
  const couple = wp.persons.length > 1;
  return (
    <>
      <p className="lead">{tr("先说清楚报哪一年、谁来报。有配偶就两个人一起填：投资房的比例、医保附加税和私保 rebate 都要看两个人的收入。", "Start with which year you are lodging for and who is lodging. If you have a spouse, fill it in for both of you: rental property shares, the Medicare levy surcharge and the private health insurance rebate all depend on both incomes.")}</p>
      <section className="card grid">
        <Field label={tr("财年", "Income year")}>{(id) => <Select id={id} value={String(wp.fy)} onChange={(v) => edit((d) => { d.fy = +v; })} options={Object.values(RULES).map((y) => [String(y.fy), tr(`${y.label}（${y.period.from.slice(0, 4)} 年 7 月 – ${y.period.to.slice(0, 4)} 年 6 月）`, `${y.label} (July ${y.period.from.slice(0, 4)} – June ${y.period.to.slice(0, 4)})`)])} />}</Field>
        <Field label={tr("几个人报", "Who is lodging")}>{(id) => (
          <Select id={id} value={couple ? "2" : "1"} options={[["1", tr("一个人（没有配偶）", "Just me (no spouse)")], ["2", tr("我和配偶", "Me and my spouse")]]}
            onChange={(v) => edit((d) => {
              if (v === "2" && d.persons.length === 1) {
                d.persons.push(newPerson("p2", ""));
                for (const p of d.properties) p.shares.p2 = 0;
              }
              if (v === "1" && d.persons.length === 2) {
                const gone = d.persons.pop()!;
                for (const p of d.properties) delete p.shares[gone.id];
                for (const x of d.docs) if (x.personId === gone.id) delete x.personId;
              }
            })} />
        )}</Field>
        <Field label={tr("受抚养的孩子", "Dependent children")} hint={tr("影响医保附加税的家庭门槛", "Changes the family threshold for the Medicare levy surcharge")}>{(id) => <Num id={id} value={wp.dependants} max={12} suffix={tr("个", "")} onChange={(v) => edit((d) => { d.dependants = Math.round(v ?? 0); })} />}</Field>
      </section>
      {wp.persons.map((p, i) => <PersonCard key={p.id} p={p} title={i ? tr("配偶", "Spouse") : tr("本人", "You")} set={(f) => edit((d) => f(d.persons[i]))} />)}
      <section className="card">
        <h2>{tr("这个版本能算什么", "What this version covers")}</h2>
        <div className="two">
          <div><h3>{tr("能算", "Covered")}</h3><ul>
            <li>{tr("工资（PAYG）收入和工作支出", "Salary and wage (PAYG) income and work expenses")}</li>
            <li>{tr("个人 ABN（sole trader）：PSI 判断、收支、GST、亏损、小企业抵免", "Sole trader ABN: PSI tests, income and expenses, GST, losses, small business income tax offset")}</li>
            <li>{tr("投资房：租金、费用、贷款利息、折旧", "Rental properties: rent, expenses, loan interest, depreciation")}</li>
            <li>{tr("中途转贷：利息衔接、解押费、没抵完的借款费用", "Refinancing during the year: interest across both loans, discharge fees, borrowing expenses not yet deducted")}</li>
            <li>{tr("私人医保 rebate 和附加税", "Private health insurance rebate and Medicare levy surcharge")}</li>
            <li>{tr("学贷（HELP 等）还款", "Study loan repayments (HELP and others)")}</li>
          </ul></div>
          <div><h3>{tr("不能算", "Not covered")}</h3><ul>
            <li>{tr("公司、信托、合伙、BAS 申报", "Companies, trusts, partnerships, lodging a BAS")}</li>
            <li>{tr("有库存的生意、农业、网约车、同时做几门不相干的生意", "Businesses with trading stock, farming, ride-sourcing, running several unrelated businesses at once")}</li>
            <li>{tr("股票买卖的逐笔资本利得（可以填算好的净额）", "Capital gains worked out trade by trade for shares (you can enter a net amount you have already worked out)")}</li>
            <li>{tr("老年人抵免（SAPTO）、非居民或年中换税务身份、卖房", "Seniors and pensioners tax offset (SAPTO), non-residents or a change of tax residency during the year, selling a property")}</li>
            <li>{tr("家庭的 Medicare levy 低收入减免", "The Medicare levy reduction for low-income families")}</li>
          </ul></div>
        </div>
      </section>
    </>
  );
}

function PersonCard({ p, title, set }: { p: Person; title: string; set: (f: (p: Person) => void) => void }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      <div className="grid">
        <Field label={tr("英文姓名", "Name")} hint={tr("和收入证明、医保单上的一样，用来认文件是谁的", "As it appears on your income statement and health insurance statement. Used to tell whose documents are whose.")}>{(id) => <input id={id} value={p.name} autoComplete="off" onChange={(e) => set((x) => { x.name = e.target.value; })} />}</Field>
        <Field label={tr("年龄", "Age")} hint={tr("到本财年 6 月 30 日为止", "At 30 June of this income year")}>{(id) => <Select id={id} value={p.ageBand} onChange={(v) => set((x) => { x.ageBand = v; })} options={[["under65", tr("65 岁以下", "Under 65")], ["65to69", tr("65–69 岁", "65 to 69")], ["70plus", tr("70 岁以上", "70 or over")]]} />}</Field>
        <Field label={tr("全年有私人医院险吗", "Private hospital cover all year?")} hint={tr("传了医保单就以医保单为准", "If you upload a health insurance statement, the statement is used instead")}>{(id) => (
          <Select id={id} value={p.hospitalAllYear === undefined ? "" : p.hospitalAllYear ? "y" : "n"} options={[["", tr("还没回答", "Not answered")], ["y", tr("有，全年", "Yes, all year")], ["n", tr("没有", "No")]]}
            onChange={(v) => set((x) => { if (v) x.hospitalAllYear = v === "y"; else delete x.hospitalAllYear; })} />
        )}</Field>
      </div>
      <div className="ticks">
        <Check checked={!!p.hasAbnIncome} onChange={(v) => set((x) => { x.hasAbnIncome = v; })}>{tr("有 ABN / contractor 收入", "ABN / contractor income")}</Check>
        <Check checked={!!p.hasHelp} onChange={(v) => set((x) => { x.hasHelp = v; })}>{tr("有 HELP / HECS 学贷", "HELP / HECS study loan")}</Check>
        <Check checked={!!p.fullyRemote} onChange={(v) => set((x) => { x.fullyRemote = v; })}>{tr("全年在家上班", "Worked from home all year")}</Check>
      </div>
      {p.hasHelp && (
        <div className="grid tight">
          <Field label={tr("学贷还欠多少", "Study loan balance")} hint={tr("myGov → ATO → Tax → Accounts → Loan accounts。还款不会超过欠款，不填就不封顶", "myGov → ATO → Tax → Accounts → Loan accounts. The repayment cannot be more than the balance. Leave blank for no cap.")}>{(id) => <Money id={id} value={p.helpDebt} onChange={(v) => set((x) => { if (v) x.helpDebt = v; else delete x.helpDebt; })} />}</Field>
        </div>
      )}
      {p.hasAbnIncome && <p className="hint">{tr("收入、支出和 PSI 测试在第 4 步填。只支持个人名义的 ABN（sole trader）。", "Enter income, expenses and the PSI tests in step 4. Only an ABN you hold as a sole trader is supported.")}</p>}
    </section>
  );
}
