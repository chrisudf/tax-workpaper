import { Fragment } from "react";
import { OTHER, WORK } from "../engine/categories.ts";
import { SOURCES } from "../engine/rules.ts";
import { nameOf, type OtherKind, type Person, type WorkItem } from "../model.ts";
import { money } from "../util.ts";
import { Contractor } from "./Contractor.tsx";
import { DateInput, Ext, Field, Money, Num, Select } from "./fields.tsx";
import type { StepProps } from "./App.tsx";

const WORK_KINDS = Object.entries(WORK).map(([k, v]): [WorkItem["kind"], string] => [k as WorkItem["kind"], v.zh]);
const OTHER_KINDS = Object.entries(OTHER).map(([k, v]): [OtherKind, string] => [k as OtherKind, `${{ income: "收入", deduction: "抵扣", credit: "抵免" }[v.effect]}：${v.zh}`]);

export function Work({ wp, r, edit }: StepProps) {
  const rate = r.rules.wfhRate;
  return (
    <>
      <p className="lead">工作支出三条都满足才能报：自己掏的钱、公司没报销；和现在这份工作直接相关；有记录。</p>
      {r.rules.standardDeduction > 0 && (
        <div className="callout"><b>{r.rules.label} 起有 $1,000 标准扣除。</b> 自动给，不用收据。工作支出合计不到 $1,000 的不用逐项报；超过才值得填。工会费、捐款、投资房不受影响。<Ext href={SOURCES.standard}>ATO 说明</Ext></div>
      )}
      {wp.persons.map((p, i) => (
        <Fragment key={p.id}>
          {p.hasAbnIncome && <Contractor p={p} result={r.persons[i]} rules={r.rules} set={(f) => edit((d) => f(d.persons[i]))} />}
          <PersonWork p={p} i={i} rate={rate} edit={edit} taxable={r.persons[i].taxable} marginal={r.persons[i].marginal} />
        </Fragment>
      ))}
      <section className="card">
        <h2>常见的错误</h2>
        <ul>
          <li>用了固定费率，又单独报网费、电话费、电费、墨盒：重复了。</li>
          <li>普通衣服、上下班通勤、健身、午饭：不能报。</li>
          {!r.rules.standardDeduction && <li>“$300 以内不用收据”不是人人都能白拿 $300：钱要真的花了，还要说得出怎么算的。</li>}
          <li>夫妻两人报一样的数字：ATO 一眼能看出来是抄的。</li>
        </ul>
        <p className="hint"><Ext href={SOURCES.wfh}>ATO：在家办公固定费率</Ext></p>
      </section>
    </>
  );
}

function PersonWork({ p, i, rate, edit, taxable, marginal }: { p: Person; i: number; rate: number | null; taxable: number; marginal: number } & Pick<StepProps, "edit">) {
  const set = (f: (x: Person) => void) => edit((d) => f(d.persons[i]));
  return (
    <section className="card">
      <div className="row head"><h2>{nameOf(p)}</h2><p className="hint">应税收入 {money(taxable)}，每多抵 $100 约省 ${(100 * (marginal + (taxable ? 0.02 : 0))).toFixed(0)}</p></div>
      <h3>{p.hasAbnIncome ? "上班的工作支出（和 ABN 无关的）" : "工作支出"}</h3>
      {p.work.map((w, j) => {
        const up = (patch: Partial<WorkItem>) => set((x) => { Object.assign(x.work[j], patch); });
        return (
          <div className="item block" key={w.id}>
            <div className="item">
              <Select label="类型" value={w.kind} options={WORK_KINDS} onChange={(v) => up({ kind: v })} />
              <input aria-label="说明" placeholder={w.kind === "wfh" ? "例如：每周 5 天，有排班表" : "例如：显示器，JB Hi-Fi"} value={w.note} onChange={(e) => up({ note: e.target.value })} />
              {w.kind !== "wfh" && <Money label="金额" value={w.amount} onChange={(v) => up({ amount: v })} />}
              <button className="link" onClick={() => set((x) => { x.work.splice(j, 1); })}>删除</button>
            </div>
            {w.kind === "wfh" && (
              <Field label="全年在家工作的小时数" hint={rate === null ? "这个财年的费率 ATO 还没公布" : `每小时 ${rate} 分。年假、病假、公众假期的小时不算。要有整年的实际工时记录。`}>
                {(id) => <Num id={id} value={w.hours} max={4000} suffix="小时" onChange={(v) => up({ hours: v })} />}
              </Field>
            )}
            {w.kind !== "wfh" && (
              <div className="grid tight">
                <Field label="工作用途占比">{(id) => <Num id={id} value={w.workPct} max={100} suffix="%" onChange={(v) => up({ workPct: v ?? 100 })} />}</Field>
                {w.kind === "equipment" && w.amount > 300_00 && <>
                  <Field label="购买日期">{(id) => <DateInput id={id} value={w.date} onChange={(v) => up({ date: v })} />}</Field>
                  <Field label="使用年限" hint="笔记本 2 年，台式机 4 年，桌椅 10–20 年">{(id) => <Num id={id} value={w.lifeYears} max={40} suffix="年" onChange={(v) => up({ lifeYears: v || undefined })} />}</Field>
                </>}
              </div>
            )}
          </div>
        );
      })}
      <button onClick={() => set((x) => { x.work.push({ id: crypto.randomUUID(), kind: x.work.some((w) => w.kind === "wfh") ? "equipment" : "wfh", note: "", amount: 0, workPct: 100 }); })}>加一笔工作支出</button>

      <h3>其他收入、抵扣和抵免</h3>
      <p className="hint">利息、股息、员工股票、政府补助大多会在 myTax 里预填，填在这里是为了算总数和核对。股票买卖填算好的净资本利得。收入都填税前的数字，被扣过税的另填“已经扣的税”。</p>
      {p.other.map((o, j) => (
        <Fragment key={o.id}>
          <div className="item">
            <Select label="类型" value={o.kind} options={OTHER_KINDS} onChange={(v) => set((x) => { x.other[j].kind = v; if (!OTHER[v].withheld) delete x.other[j].withheld; })} />
            <input aria-label="说明" placeholder="说明" value={o.note} onChange={(e) => set((x) => { x.other[j].note = e.target.value; })} />
            <Money label="金额" value={o.amount} onChange={(v) => set((x) => { x.other[j].amount = v; })} />
            <Select label="状态" value={o.status} options={[["estimate", "估算"], ["verified", "有凭证"]]} onChange={(v) => set((x) => { x.other[j].status = v; })} />
            <button className="link" onClick={() => set((x) => { x.other.splice(j, 1); })}>删除</button>
          </div>
          {OTHER[o.kind].withheld && (
            <div className="item sub">
              <span>其中已经扣的税（没有就空着）</span>
              <Money label="已经扣的税" value={o.withheld} onChange={(v) => set((x) => { x.other[j].withheld = v || undefined; })} />
            </div>
          )}
        </Fragment>
      ))}
      <button onClick={() => set((x) => { x.other.push({ id: crypto.randomUUID(), kind: "interest", note: "", amount: 0, status: "estimate" }); })}>加一项</button>
    </section>
  );
}
