import { Fragment } from "react";
import { OTHER, WORK } from "../engine/categories.ts";
import { SOURCES } from "../engine/rules.ts";
import { say, tr } from "../i18n.ts";
import { nameOf, type OtherKind, type Person, type WorkItem } from "../model.ts";
import { money } from "../util.ts";
import { Contractor } from "./Contractor.tsx";
import { DateInput, Ext, Field, Money, Num, Select } from "./fields.tsx";
import type { StepProps } from "./App.tsx";

const workKinds = () => Object.entries(WORK).map(([k, v]): [WorkItem["kind"], string] => [k as WorkItem["kind"], say(v)]);
const otherKinds = () => Object.entries(OTHER).map(([k, v]): [OtherKind, string] => [k as OtherKind, tr(`${{ income: "收入", deduction: "抵扣", credit: "抵免" }[v.effect]}：${v.zh}`, `${{ income: "Income", deduction: "Deductions", credit: "Offsets and credits" }[v.effect]}: ${v.en}`)]);

export function Work({ wp, r, edit }: StepProps) {
  const rate = r.rules.wfhRate;
  return (
    <>
      <p className="lead">{tr("工作支出三条都满足才能报：自己掏的钱、公司没报销；和现在这份工作直接相关；有记录。", "You can claim a work expense only if all three are true: you paid for it yourself and were not reimbursed; it relates directly to your current job; you have a record of it.")}</p>
      {r.rules.standardDeduction > 0 && (
        <div className="callout">{tr(
          <><b>{r.rules.label} 起有 $1,000 标准扣除。</b> 自动给，不用收据。工作支出合计不到 $1,000 的不用逐项报；超过才值得填。工会费、捐款、投资房不受影响。<Ext href={SOURCES.standard}>ATO 说明</Ext></>,
          <><b>From {r.rules.label} there is a $1,000 standard deduction.</b> You get it automatically, with no receipts. If your work expenses total less than $1,000 you do not need to list them. They are only worth entering if they come to more. Union fees, donations and rental properties are not affected. <Ext href={SOURCES.standard}>ATO guidance</Ext></>,
        )}</div>
      )}
      {wp.persons.map((p, i) => (
        <Fragment key={p.id}>
          {p.hasAbnIncome && <Contractor p={p} result={r.persons[i]} rules={r.rules} set={(f) => edit((d) => f(d.persons[i]))} />}
          <PersonWork p={p} i={i} rate={rate} edit={edit} taxable={r.persons[i].taxable} marginal={r.persons[i].marginal} />
        </Fragment>
      ))}
      <section className="card">
        <h2>{tr("常见的错误", "Common mistakes")}</h2>
        <ul>
          <li>{tr("用了固定费率，又单独报网费、电话费、电费、墨盒：重复了。", "Using the fixed rate and also claiming internet, phone, electricity or printer ink separately: that claims the same cost twice.")}</li>
          <li>{tr("普通衣服、上下班通勤、健身、午饭：不能报。", "Ordinary clothes, travel between home and work, the gym, lunch: you cannot claim these.")}</li>
          {!r.rules.standardDeduction && <li>{tr("“$300 以内不用收据”不是人人都能白拿 $300：钱要真的花了，还要说得出怎么算的。", "\"No receipts needed up to $300\" does not mean everyone gets $300 for free: you must have actually spent the money and be able to show how you worked it out.")}</li>}
          <li>{tr("夫妻两人报一样的数字：ATO 一眼能看出来是抄的。", "Both of you claiming identical figures: the ATO can see at a glance that they were copied.")}</li>
        </ul>
        <p className="hint"><Ext href={SOURCES.wfh}>{tr("ATO：在家办公固定费率", "ATO: working from home fixed rate")}</Ext></p>
      </section>
    </>
  );
}

function PersonWork({ p, i, rate, edit, taxable, marginal }: { p: Person; i: number; rate: number | null; taxable: number; marginal: number } & Pick<StepProps, "edit">) {
  const set = (f: (x: Person) => void) => edit((d) => f(d.persons[i]));
  const saved = (100 * (marginal + (taxable ? 0.02 : 0))).toFixed(0);
  const kinds = workKinds(), others = otherKinds();
  return (
    <section className="card">
      <div className="row head"><h2>{nameOf(p)}</h2><p className="hint">{tr(`应税收入 ${money(taxable)}，每多抵 $100 约省 $${saved}`, `Taxable income ${money(taxable)}. Each extra $100 of deductions saves about $${saved}`)}</p></div>
      <h3>{p.hasAbnIncome ? tr("上班的工作支出（和 ABN 无关的）", "Work expenses as an employee (not for your ABN)") : tr("工作支出", "Work expenses")}</h3>
      {p.work.map((w, j) => {
        const up = (patch: Partial<WorkItem>) => set((x) => { Object.assign(x.work[j], patch); });
        return (
          <div className="item block" key={w.id}>
            <div className="item">
              <Select label={tr("类型", "Type")} value={w.kind} options={kinds} onChange={(v) => up({ kind: v })} />
              <input aria-label={tr("说明", "Note")} placeholder={w.kind === "wfh" ? tr("例如：每周 5 天，有排班表", "e.g. 5 days a week, with a roster") : tr("例如：显示器，JB Hi-Fi", "e.g. monitor, JB Hi-Fi")} value={w.note} onChange={(e) => up({ note: e.target.value })} />
              {w.kind !== "wfh" && <Money label={tr("金额", "Amount")} value={w.amount} onChange={(v) => up({ amount: v })} />}
              <button className="link" onClick={() => set((x) => { x.work.splice(j, 1); })}>{tr("删除", "Delete")}</button>
            </div>
            {w.kind === "wfh" && (
              <Field label={tr("全年在家工作的小时数", "Hours worked from home in the year")} hint={rate === null ? tr("这个财年的费率 ATO 还没公布", "The ATO has not published the rate for this income year yet") : tr(`每小时 ${rate} 分。年假、病假、公众假期的小时不算。要有整年的实际工时记录。`, `${rate} cents per hour. Hours on annual leave, sick leave and public holidays do not count. You need a record of the actual hours for the whole year.`)}>
                {(id) => <Num id={id} value={w.hours} max={4000} suffix={tr("小时", "hours")} onChange={(v) => up({ hours: v })} />}
              </Field>
            )}
            {w.kind !== "wfh" && (
              <div className="grid tight">
                <Field label={tr("工作用途占比", "Work use")}>{(id) => <Num id={id} value={w.workPct} max={100} suffix="%" onChange={(v) => up({ workPct: v ?? 100 })} />}</Field>
                {w.kind === "equipment" && w.amount > 300_00 && <>
                  <Field label={tr("购买日期", "Purchase date")}>{(id) => <DateInput id={id} value={w.date} onChange={(v) => up({ date: v })} />}</Field>
                  <Field label={tr("使用年限", "Effective life")} hint={tr("笔记本 2 年，台式机 4 年，桌椅 10–20 年", "Laptop 2 years, desktop 4 years, desks and chairs 10–20 years")}>{(id) => <Num id={id} value={w.lifeYears} max={40} suffix={tr("年", "years")} onChange={(v) => up({ lifeYears: v || undefined })} />}</Field>
                </>}
              </div>
            )}
          </div>
        );
      })}
      <button onClick={() => set((x) => { x.work.push({ id: crypto.randomUUID(), kind: x.work.some((w) => w.kind === "wfh") ? "equipment" : "wfh", note: "", amount: 0, workPct: 100 }); })}>{tr("加一笔工作支出", "Add a work expense")}</button>

      <h3>{tr("其他收入、抵扣和抵免", "Other income, deductions, offsets and credits")}</h3>
      <p className="hint">{tr("利息、股息、员工股票、政府补助大多会在 myTax 里预填，填在这里是为了算总数和核对。股票买卖填算好的净资本利得。收入都填税前的数字，被扣过税的另填“已经扣的税”。", "Interest, dividends, employee shares and government payments are mostly pre-filled in myTax. Enter them here so the totals are right and you can check them. For share trades, enter the net capital gain you have already worked out. Enter all income before tax. If tax was taken out, enter it separately under \"Tax withheld\".")}</p>
      {p.other.map((o, j) => (
        <Fragment key={o.id}>
          <div className="item">
            <Select label={tr("类型", "Type")} value={o.kind} options={others} onChange={(v) => set((x) => { x.other[j].kind = v; if (!OTHER[v].withheld) delete x.other[j].withheld; })} />
            <input aria-label={tr("说明", "Note")} placeholder={tr("说明", "Note")} value={o.note} onChange={(e) => set((x) => { x.other[j].note = e.target.value; })} />
            <Money label={tr("金额", "Amount")} value={o.amount} onChange={(v) => set((x) => { x.other[j].amount = v; })} />
            <Select label={tr("状态", "Status")} value={o.status} options={[["estimate", tr("估算", "Estimate")], ["verified", tr("有凭证", "Documented")]]} onChange={(v) => set((x) => { x.other[j].status = v; })} />
            <button className="link" onClick={() => set((x) => { x.other.splice(j, 1); })}>{tr("删除", "Delete")}</button>
          </div>
          {OTHER[o.kind].withheld && (
            <div className="item sub">
              <span>{tr("其中已经扣的税（没有就空着）", "Tax withheld from this amount (leave blank if none)")}</span>
              <Money label={tr("已经扣的税", "Tax withheld")} value={o.withheld} onChange={(v) => set((x) => { x.other[j].withheld = v || undefined; })} />
            </div>
          )}
        </Fragment>
      ))}
      <button onClick={() => set((x) => { x.other.push({ id: crypto.randomUUID(), kind: "interest", note: "", amount: 0, status: "estimate" }); })}>{tr("加一项", "Add an item")}</button>
    </section>
  );
}
