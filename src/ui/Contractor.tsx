import { ABN_EXPENSE, LOSS_TEST, VIA, type AbnResult } from "../engine/abn.ts";
import type { PersonResult } from "../engine/person.ts";
import { SOURCES, type YearRules } from "../engine/rules.ts";
import { nameOf, newAbn, type Abn, type AbnExpense, type AbnExpenseKind, type AbnIncome, type Person } from "../model.ts";
import { money } from "../util.ts";
import { Check, DateInput, Ext, Field, Money, Num, Select } from "./fields.tsx";

const VIAS = Object.entries(VIA).map(([k, v]): [AbnIncome["via"], string] => [k as AbnIncome["via"], v.zh]);
const KINDS = Object.entries(ABN_EXPENSE).map(([k, v]): [AbnExpenseKind, string] => [k as AbnExpenseKind, v.zh]);
const TESTS = Object.entries(LOSS_TEST).map(([k, v]): [NonNullable<Abn["lossTest"]> | "", string] => [k as NonNullable<Abn["lossTest"]>, v.zh]);
const VERDICT: Record<AbnResult["psi"], string> = {
  none: "没有 PSI，按普通经营收入报。",
  unanswered: "还没答完，先按 PSI 规则适用来算。",
  applies: "PSI 规则适用：报在 Personal services income，能抵的支出有限制，没有小企业抵免。",
  business: "通过了测试（personal services business）：报在 Business income or losses，按一般经营来抵扣。",
};

/** Yes / no / not answered. An unanswered question must stay visible, so it never defaults to "no". */
const Ask = ({ label, hint, value, onChange }: { label: string; hint?: React.ReactNode; value?: boolean; onChange: (v: boolean | undefined) => void }) => (
  <Field label={label} hint={hint} wide>{(id) => (
    <Select id={id} value={value === undefined ? "" : value ? "y" : "n"} options={[["", "还没回答"], ["y", "是"], ["n", "不是"]]} onChange={(v) => onChange(v ? v === "y" : undefined)} />
  )}</Field>
);

export function Contractor({ p, result, rules, set }: { p: Person; result: PersonResult; rules: YearRules; set: (f: (x: Person) => void) => void }) {
  const a = p.abn ?? newAbn(), x = result.abn!;
  const up = (f: (abn: Abn) => void) => set((q) => f((q.abn ??= newAbn())));
  const psi = a.income.filter((i) => i.amount > 0 && i.psi !== false);
  const mixed = new Set(x.lines.filter((l) => l.type === "income").map((l) => l.part)).size === 2;
  const askOthers = a.results === false && !a.determination && x.topShare < 0.8;
  const taxShare = x.turnover > 0 ? result.abnTax / x.turnover : 0;
  return (
    <section className="card">
      <h2>{nameOf(p)} · ABN / contractor</h2>
      <p>只算个人名义（sole trader）的 ABN。公司、信托、合伙不能用这里；同时做几门不相干的生意也不行，盈亏要分开判断。用 ABN 干活但每天听一家公司安排、按小时领钱，可能其实是员工，那对方该替你预扣税、付 super。</p>
      <div className="grid">
        <Field label="做什么业务" hint="myTax 要选业务类别">{(id) => <input id={id} value={a.activity} placeholder="例如：软件开发" onChange={(e) => up((q) => { q.activity = e.target.value; })} />}</Field>
        <Field label="注册 GST 了吗" hint={<>任意 12 个月到 $75,000 必须注册。<Ext href={SOURCES.gst}>ATO 说明</Ext></>}>{(id) => (
          <Select id={id} value={a.gstRegistered === undefined ? "" : a.gstRegistered ? "y" : "n"} options={[["", "还没回答"], ["n", "没有注册"], ["y", "已注册"]]} onChange={(v) => up((q) => { if (v) q.gstRegistered = v === "y"; else delete q.gstRegistered;
            // Rows added before this was answered start unticked; being registered makes GST the normal case.
            if (v === "y") for (const row of [...q.income, ...q.expenses]) row.gst = true;
          })} />
        )}</Field>
      </div>

      <h3>收入（每个客户一行）</h3>
      <p className="hint">填本财年的总额，扣税之前的。同一集团的公司写同一个名字；通过中介接的活，客户写中介。</p>
      {a.income.map((i, j) => {
        const ch = (patch: Partial<AbnIncome>) => up((q) => { Object.assign(q.income[j], patch); });
        return (
          <div className="item block" key={i.id}>
            <div className="item">
              <input aria-label="客户" placeholder="客户名字" value={i.client} onChange={(e) => ch({ client: e.target.value })} />
              <Money label="收入金额" value={i.amount} onChange={(v) => ch({ amount: v })} />
              <Select label="怎么付款" value={i.via} options={VIAS} onChange={(v) => ch({ via: v })} />
              <button className="link" onClick={() => up((q) => { q.income.splice(j, 1); })}>删除</button>
            </div>
            <div className="grid tight">
              <Field label="一半以上是买你的手艺和时间吗">{(id) => (
                <Select id={id} value={i.psi === undefined ? "" : i.psi ? "y" : "n"} options={[["", "还没回答"], ["y", "是（PSI）"], ["n", "不是，主要是卖货或出租设备"]]} onChange={(v) => ch({ psi: v ? v === "y" : undefined })} />
              )}</Field>
              {(i.via !== "invoice" || i.withheld > 0) && <Field label="已经扣的税">{(id) => <Money id={id} value={i.withheld} onChange={(v) => ch({ withheld: v })} />}</Field>}
            </div>
            {a.gstRegistered && <Check checked={i.gst} onChange={(v) => ch({ gst: v })}>金额含 10% GST</Check>}
          </div>
        );
      })}
      <button onClick={() => up((q) => { q.income.push({ id: crypto.randomUUID(), client: "", amount: 0, gst: !!q.gstRegistered, via: "invoice", withheld: 0 }); })}>加一个客户</button>

      {psi.some((i) => i.psi) && (
        <>
          <h3>PSI 测试</h3>
          <p className="hint">决定报在哪一栏、哪些支出能抵。每个财年重新判断一次。<Ext href={SOURCES.psi}>ATO：怎么判断</Ext></p>
          <div className="grid">
            <Ask label="results test：至少 75% 的 PSI 同时满足三条吗？" value={a.results} onChange={(v) => up((q) => { q.results = v; })}
              hint={<>按成果付款（不是按小时或按天）；需要的工具自己出；做错了自己花钱改。<Ext href={SOURCES.results}>ATO 例子</Ext></>} />
            {a.results === false && <Ask label="ATO 给过你 PSB determination 吗？" value={a.determination} onChange={(v) => up((q) => { q.determination = v; })} hint="要向 ATO 申请才有，大多数人没有。" />}
            {askOthers && <>
              <Ask label="有两个以上互不相关的客户，而且是公开招揽来的吗？" value={a.unrelated} onChange={(v) => up((q) => { q.unrelated = v; })} hint="自己的网站、广告、公开投标算。劳务中介介绍的不算，熟人介绍一般也不算。" />
              <Ask label="别人做了至少 20% 的主要工作吗？" value={a.employment} onChange={(v) => up((q) => { q.employment = v; })} hint="按市场价值算；或者有学徒至少 6 个月。记账、开票不算主要工作。" />
              <Ask label="全年都有专门的营业场所吗？" value={a.premises} onChange={(v) => up((q) => { q.premises = v; })} hint={<>只给自己用，主要用来赚 PSI，和家、和客户的地方都分开。家里的书房不算。<Ext href={SOURCES.psiTests}>ATO 说明</Ext></>} />
            </>}
          </div>
          <div className={`callout ${x.psi === "unanswered" ? "fix" : ""}`}><b>{VERDICT[x.psi]}</b> 最大的客户「{x.topClient || "没写名字"}」占 {(x.topShare * 100).toFixed(0)}%。{a.results === false && !a.determination && x.topShare >= 0.8 && "达到 80%，其他测试不用看。"}</div>
        </>
      )}

      <h3>支出</h3>
      <p className="hint">只填为这份生意花的钱。下面“工作支出”里已经报过的不要再填。{a.gstRegistered ? "含 GST 的打勾，会自动去掉。" : "没注册 GST，就填含 GST 的全价。"}</p>
      {a.expenses.map((e, j) => {
        const ch = (patch: Partial<AbnExpense>) => up((q) => { Object.assign(q.expenses[j], patch); });
        const info = ABN_EXPENSE[e.kind];
        const byAmount = e.kind !== "homeHours" && e.kind !== "carKm";
        const asset = e.kind === "asset" || e.kind === "assetCar";
        return (
          <div className="item block" key={e.id}>
            <div className="item">
              <Select label="支出类型" value={e.kind} options={KINDS} onChange={(v) => ch({ kind: v, ...((v === "homeHours" || v === "carKm") && { amount: 0 }), ...(v !== "homeHours" && { hours: undefined }), ...(v !== "carKm" && { km: undefined }) })} />
              <input aria-label="说明" placeholder="说明" value={e.note} onChange={(ev) => ch({ note: ev.target.value })} />
              {byAmount && <Money label="支出金额" value={e.amount} onChange={(v) => ch({ amount: v })} />}
              <button className="link" onClick={() => up((q) => { q.expenses.splice(j, 1); })}>删除</button>
            </div>
            <div className="grid tight">
              {e.kind === "homeHours" && <Field label="在家做这份生意的小时数" hint={rules.wfhRate === null ? "这个财年的费率 ATO 还没公布" : `每小时 ${rules.wfhRate} 分，要有全年工时记录`}>{(id) => <Num id={id} value={e.hours} max={6000} suffix="小时" onChange={(v) => ch({ hours: v })} />}</Field>}
              {e.kind === "carKm" && <Field label="为生意开的公里数" hint={`每公里 ${rules.centsPerKm} 分`}>{(id) => <Num id={id} value={e.km} max={200000} suffix="公里" onChange={(v) => ch({ km: v })} />}</Field>}
              {byAmount && <Field label="经营用途占比">{(id) => <Num id={id} value={e.businessPct} max={100} suffix="%" onChange={(v) => ch({ businessPct: v ?? 100 })} />}</Field>}
              {asset && <Field label="开始使用的日期">{(id) => <DateInput id={id} value={e.date} onChange={(v) => ch({ date: v })} />}</Field>}
              {mixed && <Field label="属于哪类收入">{(id) => <Select id={id} value={e.part ?? ""} options={[["", "还没选"], ["psi", "PSI 部分"], ["business", "其他经营收入"]]} onChange={(v) => ch({ part: v || undefined })} />}</Field>}
            </div>
            {a.gstRegistered && byAmount && !info.noGst && <Check checked={e.gst} onChange={(v) => ch({ gst: v })}>金额含 10% GST，有 tax invoice</Check>}
            {info.hint && <p className="hint">{info.hint}</p>}
          </div>
        );
      })}
      <button onClick={() => up((q) => { q.expenses.push({ id: crypto.randomUUID(), kind: "other", note: "", amount: 0, gst: !!q.gstRegistered, businessPct: 100 }); })}>加一笔经营支出</button>
      <p className="hint"><Ext href={SOURCES.psiDeductions}>ATO：PSI 规则下哪些能抵</Ext> · <Ext href={SOURCES.assets}>设备一次抵完的规则</Ext></p>

      {x.net < 0 && x.turnover < 20_000_00 && (
        <Field label="亏损能抵其他收入吗：符合哪一条？" wide hint={<>经营收入不到 $20,000，要再符合一条才能抵今年的其他收入。<Ext href={SOURCES.losses}>ATO 说明</Ext></>}>{(id) => (
          <Select id={id} value={a.lossTest ?? ""} options={[["", "还没回答"], ...TESTS]} onChange={(v) => up((q) => { if (v) q.lossTest = v; else delete q.lossTest; })} />
        )}</Field>
      )}

      <h3>以前留下来的，和已经预缴的</h3>
      <div className="grid">
        <Field label="今年按季度预缴的税" hint="PAYG instalments，BAS 或 IAS 上的 T7 / T9">{(id) => <Money id={id} value={a.instalments} onChange={(v) => up((q) => { q.instalments = v; })} />}</Field>
        <Field label="资产池期初余额" hint="去年 small business pool 的期末余额，没有就空着">{(id) => <Money id={id} value={a.poolOpening} onChange={(v) => up((q) => { q.poolOpening = v; })} />}</Field>
        <Field label="以前年度推迟的亏损" hint="同一个生意的，看去年税表的 Loss details">{(id) => <Money id={id} value={a.priorLoss} onChange={(v) => up((q) => { q.priorLoss = v; })} />}</Field>
      </div>

      {x.lines.length > 0 && (
        <table><tbody>
          <tr><th scope="row">收入{x.gstCollected > 0 && "（已去掉 GST）"}</th><td className="r">{money(x.turnover)}</td></tr>
          <tr><th scope="row">能抵的支出</th><td className="r">{money(x.net - x.turnover)}</td></tr>
          {x.denied.length > 0 && <tr><th scope="row">PSI 规则下不能抵的（没有计入）</th><td className="r">{money(x.denied.reduce((s, d) => s + d.amount, 0))}</td></tr>}
          <tr className="total"><th scope="row">{x.net < 0 ? (x.deferred ? "亏损，推迟到以后年度" : "亏损，抵今年的其他收入") : "净收入"}</th><td className="r">{money(x.net)}</td></tr>
          {result.abnTax > 0 && <tr><th scope="row">这份收入带来的税（含 Medicare levy）</th><td className="r">{money(result.abnTax)}</td></tr>}
        </tbody></table>
      )}
      {taxShare > 0 && <p>按今年的数字，每收 $100{x.gstCollected > 0 && "（不含 GST）"} 要留出约 <b>${Math.ceil(taxShare * 100)}</b> 交税。{x.gstCollected > 0 && "GST 另外存，那不是你的钱。"}HELP 还款和医保附加税没有算在里面。</p>}
    </section>
  );
}
