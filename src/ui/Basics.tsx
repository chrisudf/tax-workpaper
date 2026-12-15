import { RULES } from "../engine/rules.ts";
import { newPerson, type Person } from "../model.ts";
import { Check, Field, Money, Num, Select } from "./fields.tsx";
import type { StepProps } from "./App.tsx";

export function Basics({ wp, edit }: StepProps) {
  const couple = wp.persons.length > 1;
  return (
    <>
      <p className="lead">先说清楚报哪一年、谁来报。有配偶就两个人一起填：投资房的比例、医保附加税和私保 rebate 都要看两个人的收入。</p>
      <section className="card grid">
        <Field label="财年">{(id) => <Select id={id} value={String(wp.fy)} onChange={(v) => edit((d) => { d.fy = +v; })} options={Object.values(RULES).map((y) => [String(y.fy), `${y.label}（${y.period.from.slice(0, 4)} 年 7 月 – ${y.period.to.slice(0, 4)} 年 6 月）`])} />}</Field>
        <Field label="几个人报">{(id) => (
          <Select id={id} value={couple ? "2" : "1"} options={[["1", "一个人（没有配偶）"], ["2", "我和配偶"]]}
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
        <Field label="受抚养的孩子" hint="影响医保附加税的家庭门槛">{(id) => <Num id={id} value={wp.dependants} max={12} suffix="个" onChange={(v) => edit((d) => { d.dependants = Math.round(v ?? 0); })} />}</Field>
      </section>
      {wp.persons.map((p, i) => <PersonCard key={p.id} p={p} title={i ? "配偶" : "本人"} set={(f) => edit((d) => f(d.persons[i]))} />)}
      <section className="card">
        <h2>这个版本能算什么</h2>
        <div className="two">
          <div><h3>能算</h3><ul><li>工资（PAYG）收入和工作支出</li><li>个人 ABN（sole trader）：PSI 判断、收支、GST、亏损、小企业抵免</li><li>投资房：租金、费用、贷款利息、折旧</li><li>中途转贷：利息衔接、解押费、没抵完的借款费用</li><li>私人医保 rebate 和附加税</li><li>学贷（HELP 等）还款</li></ul></div>
          <div><h3>不能算</h3><ul><li>公司、信托、合伙、BAS 申报</li><li>有库存的生意、农业、网约车、同时做几门不相干的生意</li><li>股票买卖的逐笔资本利得（可以填算好的净额）</li><li>老年人抵免（SAPTO）、非居民或年中换税务身份、卖房</li><li>家庭的 Medicare levy 低收入减免</li></ul></div>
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
        <Field label="英文姓名" hint="和收入证明、医保单上的一样，用来认文件是谁的">{(id) => <input id={id} value={p.name} autoComplete="off" onChange={(e) => set((x) => { x.name = e.target.value; })} />}</Field>
        <Field label="年龄" hint="到本财年 6 月 30 日为止">{(id) => <Select id={id} value={p.ageBand} onChange={(v) => set((x) => { x.ageBand = v; })} options={[["under65", "65 岁以下"], ["65to69", "65–69 岁"], ["70plus", "70 岁以上"]]} />}</Field>
        <Field label="全年有私人医院险吗" hint="传了医保单就以医保单为准">{(id) => (
          <Select id={id} value={p.hospitalAllYear === undefined ? "" : p.hospitalAllYear ? "y" : "n"} options={[["", "还没回答"], ["y", "有，全年"], ["n", "没有"]]}
            onChange={(v) => set((x) => { if (v) x.hospitalAllYear = v === "y"; else delete x.hospitalAllYear; })} />
        )}</Field>
      </div>
      <div className="ticks">
        <Check checked={!!p.hasAbnIncome} onChange={(v) => set((x) => { x.hasAbnIncome = v; })}>有 ABN / contractor 收入</Check>
        <Check checked={!!p.hasHelp} onChange={(v) => set((x) => { x.hasHelp = v; })}>有 HELP / HECS 学贷</Check>
        <Check checked={!!p.fullyRemote} onChange={(v) => set((x) => { x.fullyRemote = v; })}>全年在家上班</Check>
      </div>
      {p.hasHelp && (
        <div className="grid tight">
          <Field label="学贷还欠多少" hint="myGov → ATO → Tax → Accounts → Loan accounts。还款不会超过欠款，不填就不封顶">{(id) => <Money id={id} value={p.helpDebt} onChange={(v) => set((x) => { if (v) x.helpDebt = v; else delete x.helpDebt; })} />}</Field>
        </div>
      )}
      {p.hasAbnIncome && <p className="hint">收入、支出和 PSI 测试在第 4 步填。只支持个人名义的 ABN（sole trader）。</p>}
    </section>
  );
}
