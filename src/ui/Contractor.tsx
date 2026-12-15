import { ABN_EXPENSE, LOSS_TEST, VIA, type AbnResult } from "../engine/abn.ts";
import type { PersonResult } from "../engine/person.ts";
import { SOURCES, type YearRules } from "../engine/rules.ts";
import { say, tr, type Text } from "../i18n.ts";
import { nameOf, newAbn, type Abn, type AbnExpense, type AbnExpenseKind, type AbnIncome, type Person } from "../model.ts";
import { money } from "../util.ts";
import { Check, DateInput, Ext, Field, Money, Num, Select } from "./fields.tsx";

const vias = () => Object.entries(VIA).map(([k, v]): [AbnIncome["via"], string] => [k as AbnIncome["via"], say(v)]);
const kinds = () => Object.entries(ABN_EXPENSE).map(([k, v]): [AbnExpenseKind, string] => [k as AbnExpenseKind, say(v)]);
const tests = () => Object.entries(LOSS_TEST).map(([k, v]): [NonNullable<Abn["lossTest"]> | "", string] => [k as NonNullable<Abn["lossTest"]>, say(v)]);
const VERDICT: Record<AbnResult["psi"], Text> = {
  none: { zh: "没有 PSI，按普通经营收入报。", en: "No PSI. Report it as ordinary business income." },
  unanswered: { zh: "还没答完，先按 PSI 规则适用来算。", en: "Not all answered yet. For now it is calculated as if the PSI rules apply." },
  applies: { zh: "PSI 规则适用：报在 Personal services income，能抵的支出有限制，没有小企业抵免。", en: "The PSI rules apply: report it under Personal services income. Deductions are limited and there is no small business income tax offset." },
  business: { zh: "通过了测试（personal services business）：报在 Business income or losses，按一般经营来抵扣。", en: "You pass a test (personal services business): report it under Business income or losses and claim deductions as an ordinary business does." },
};

/** Yes / no / not answered. An unanswered question must stay visible, so it never defaults to "no". */
const Ask = ({ label, hint, value, onChange }: { label: string; hint?: React.ReactNode; value?: boolean; onChange: (v: boolean | undefined) => void }) => (
  <Field label={label} hint={hint} wide>{(id) => (
    <Select id={id} value={value === undefined ? "" : value ? "y" : "n"} options={[["", tr("还没回答", "Not answered")], ["y", tr("是", "Yes")], ["n", tr("不是", "No")]]} onChange={(v) => onChange(v ? v === "y" : undefined)} />
  )}</Field>
);

export function Contractor({ p, result, rules, set }: { p: Person; result: PersonResult; rules: YearRules; set: (f: (x: Person) => void) => void }) {
  const a = p.abn ?? newAbn(), x = result.abn!;
  const up = (f: (abn: Abn) => void) => set((q) => f((q.abn ??= newAbn())));
  const psi = a.income.filter((i) => i.amount > 0 && i.psi !== false);
  const mixed = new Set(x.lines.filter((l) => l.type === "income").map((l) => l.part)).size === 2;
  const askOthers = a.results === false && !a.determination && x.topShare < 0.8;
  const taxShare = x.turnover > 0 ? result.abnTax / x.turnover : 0;
  const VIAS = vias(), KINDS = kinds(), TESTS = tests();
  return (
    <section className="card">
      <h2>{nameOf(p)} · ABN / contractor</h2>
      <p>{tr("只算个人名义（sole trader）的 ABN。公司、信托、合伙不能用这里；同时做几门不相干的生意也不行，盈亏要分开判断。用 ABN 干活但每天听一家公司安排、按小时领钱，可能其实是员工，那对方该替你预扣税、付 super。", "This covers only an ABN you hold as a sole trader. It does not work for companies, trusts or partnerships, or if you run several unrelated businesses at once, because each one's profit or loss has to be assessed separately. If you work under an ABN but one company directs your work each day and pays you by the hour, you may actually be an employee, and they should be withholding tax and paying super for you.")}</p>
      <div className="grid">
        <Field label={tr("做什么业务", "What the business does")} hint={tr("myTax 要选业务类别", "myTax asks you to choose a business category")}>{(id) => <input id={id} value={a.activity} placeholder={tr("例如：软件开发", "e.g. software development")} onChange={(e) => up((q) => { q.activity = e.target.value; })} />}</Field>
        <Field label={tr("注册 GST 了吗", "Registered for GST?")} hint={tr(<>任意 12 个月到 $75,000 必须注册。<Ext href={SOURCES.gst}>ATO 说明</Ext></>, <>You must register once your turnover reaches $75,000 in any 12 months. <Ext href={SOURCES.gst}>ATO guidance</Ext></>)}>{(id) => (
          <Select id={id} value={a.gstRegistered === undefined ? "" : a.gstRegistered ? "y" : "n"} options={[["", tr("还没回答", "Not answered")], ["n", tr("没有注册", "Not registered")], ["y", tr("已注册", "Registered")]]} onChange={(v) => up((q) => { if (v) q.gstRegistered = v === "y"; else delete q.gstRegistered;
            // Rows added before this was answered start unticked; being registered makes GST the normal case.
            if (v === "y") for (const row of [...q.income, ...q.expenses]) row.gst = true;
          })} />
        )}</Field>
      </div>

      <h3>{tr("收入（每个客户一行）", "Income (one row per client)")}</h3>
      <p className="hint">{tr("填本财年的总额，扣税之前的。同一集团的公司写同一个名字；通过中介接的活，客户写中介。", "Enter the total for this income year, before any tax was withheld. Use the same name for companies in the same group. For work you got through an agency, enter the agency as the client.")}</p>
      {a.income.map((i, j) => {
        const ch = (patch: Partial<AbnIncome>) => up((q) => { Object.assign(q.income[j], patch); });
        return (
          <div className="item block" key={i.id}>
            <div className="item">
              <input aria-label={tr("客户", "Client")} placeholder={tr("客户名字", "Client name")} value={i.client} onChange={(e) => ch({ client: e.target.value })} />
              <Money label={tr("收入金额", "Income amount")} value={i.amount} onChange={(v) => ch({ amount: v })} />
              <Select label={tr("怎么付款", "How you were paid")} value={i.via} options={VIAS} onChange={(v) => ch({ via: v })} />
              <button className="link" onClick={() => up((q) => { q.income.splice(j, 1); })}>{tr("删除", "Delete")}</button>
            </div>
            <div className="grid tight">
              <Field label={tr("一半以上是买你的手艺和时间吗", "Is more than half of it for your skills and time?")}>{(id) => (
                <Select id={id} value={i.psi === undefined ? "" : i.psi ? "y" : "n"} options={[["", tr("还没回答", "Not answered")], ["y", tr("是（PSI）", "Yes (PSI)")], ["n", tr("不是，主要是卖货或出租设备", "No, mainly for selling goods or hiring out equipment")]]} onChange={(v) => ch({ psi: v ? v === "y" : undefined })} />
              )}</Field>
              {(i.via !== "invoice" || i.withheld > 0) && <Field label={tr("已经扣的税", "Tax withheld")}>{(id) => <Money id={id} value={i.withheld} onChange={(v) => ch({ withheld: v })} />}</Field>}
            </div>
            {a.gstRegistered && <Check checked={i.gst} onChange={(v) => ch({ gst: v })}>{tr("金额含 10% GST", "Amount includes 10% GST")}</Check>}
          </div>
        );
      })}
      <button onClick={() => up((q) => { q.income.push({ id: crypto.randomUUID(), client: "", amount: 0, gst: !!q.gstRegistered, via: "invoice", withheld: 0 }); })}>{tr("加一个客户", "Add a client")}</button>

      {psi.some((i) => i.psi) && (
        <>
          <h3>{tr("PSI 测试", "PSI tests")}</h3>
          <p className="hint">{tr(<>决定报在哪一栏、哪些支出能抵。每个财年重新判断一次。<Ext href={SOURCES.psi}>ATO：怎么判断</Ext></>, <>These decide which section the income is reported in and which expenses you can deduct. Work through them again each income year. <Ext href={SOURCES.psi}>ATO: how to work it out</Ext></>)}</p>
          <div className="grid">
            <Ask label={tr("results test：至少 75% 的 PSI 同时满足三条吗？", "Results test: does at least 75% of your PSI meet all three conditions?")} value={a.results} onChange={(v) => up((q) => { q.results = v; })}
              hint={tr(<>按成果付款（不是按小时或按天）；需要的工具自己出；做错了自己花钱改。<Ext href={SOURCES.results}>ATO 例子</Ext></>, <>You are paid to produce a result (not by the hour or the day); you provide the tools and equipment the work needs; you are liable for the cost of fixing any defects in the work. <Ext href={SOURCES.results}>ATO examples</Ext></>)} />
            {a.results === false && <Ask label={tr("ATO 给过你 PSB determination 吗？", "Has the ATO given you a personal services business determination?")} value={a.determination} onChange={(v) => up((q) => { q.determination = v; })} hint={tr("要向 ATO 申请才有，大多数人没有。", "You only have one if you applied to the ATO for it. Most people do not.")} />}
            {askOthers && <>
              <Ask label={tr("有两个以上互不相关的客户，而且是公开招揽来的吗？", "Unrelated clients test: did you have 2 or more clients who are not related to each other, and did you get them by offering your services to the public?")} value={a.unrelated} onChange={(v) => up((q) => { q.unrelated = v; })} hint={tr("自己的网站、广告、公开投标算。劳务中介介绍的不算，熟人介绍一般也不算。", "Your own website, advertising and public tenders count. Work that comes through a labour hire firm does not, and referrals from people you know usually do not either.")} />
              <Ask label={tr("别人做了至少 20% 的主要工作吗？", "Employment test: did other people do at least 20% of the principal work?")} value={a.employment} onChange={(v) => up((q) => { q.employment = v; })} hint={tr("按市场价值算；或者有学徒至少 6 个月。记账、开票不算主要工作。", "Measured by market value. Having an apprentice for at least 6 months also passes. Bookkeeping and invoicing are not principal work.")} />
              <Ask label={tr("全年都有专门的营业场所吗？", "Business premises test: did you have dedicated business premises all year?")} value={a.premises} onChange={(v) => up((q) => { q.premises = v; })} hint={tr(<>只给自己用，主要用来赚 PSI，和家、和客户的地方都分开。家里的书房不算。<Ext href={SOURCES.psiTests}>ATO 说明</Ext></>, <>Used only by you, mainly to earn PSI, and physically separate from your home and from your clients' premises. A study at home does not count. <Ext href={SOURCES.psiTests}>ATO guidance</Ext></>)} />
            </>}
          </div>
          <div className={`callout ${x.psi === "unanswered" ? "fix" : ""}`}><b>{say(VERDICT[x.psi])}</b>{tr(
            <> 最大的客户「{x.topClient || "没写名字"}」占 {(x.topShare * 100).toFixed(0)}%。{a.results === false && !a.determination && x.topShare >= 0.8 && "达到 80%，其他测试不用看。"}</>,
            <> Your largest client ({x.topClient || "no name entered"}) accounts for {(x.topShare * 100).toFixed(0)}% of your PSI.{a.results === false && !a.determination && x.topShare >= 0.8 && " That reaches 80%, so under the 80% rule the other tests do not apply."}</>,
          )}</div>
        </>
      )}

      <h3>{tr("支出", "Expenses")}</h3>
      <p className="hint">{tr("只填为这份生意花的钱。下面“工作支出”里已经报过的不要再填。", "Enter only what you spent for this business. Leave out anything already claimed under \"Work expenses\" below. ")}{a.gstRegistered ? tr("含 GST 的打勾，会自动去掉。", "Tick the ones that include GST and the GST is taken out automatically.") : tr("没注册 GST，就填含 GST 的全价。", "You are not registered for GST, so enter the full price including GST.")}</p>
      {a.expenses.map((e, j) => {
        const ch = (patch: Partial<AbnExpense>) => up((q) => { Object.assign(q.expenses[j], patch); });
        const info = ABN_EXPENSE[e.kind];
        const byAmount = e.kind !== "homeHours" && e.kind !== "carKm";
        const asset = e.kind === "asset" || e.kind === "assetCar";
        return (
          <div className="item block" key={e.id}>
            <div className="item">
              <Select label={tr("支出类型", "Expense type")} value={e.kind} options={KINDS} onChange={(v) => ch({ kind: v, ...((v === "homeHours" || v === "carKm") && { amount: 0 }), ...(v !== "homeHours" && { hours: undefined }), ...(v !== "carKm" && { km: undefined }) })} />
              <input aria-label={tr("说明", "Note")} placeholder={tr("说明", "Note")} value={e.note} onChange={(ev) => ch({ note: ev.target.value })} />
              {byAmount && <Money label={tr("支出金额", "Expense amount")} value={e.amount} onChange={(v) => ch({ amount: v })} />}
              <button className="link" onClick={() => up((q) => { q.expenses.splice(j, 1); })}>{tr("删除", "Delete")}</button>
            </div>
            <div className="grid tight">
              {e.kind === "homeHours" && <Field label={tr("在家做这份生意的小时数", "Hours worked at home for this business")} hint={rules.wfhRate === null ? tr("这个财年的费率 ATO 还没公布", "The ATO has not published the rate for this income year yet") : tr(`每小时 ${rules.wfhRate} 分，要有全年工时记录`, `${rules.wfhRate} cents per hour. You need a record of the hours for the whole year.`)}>{(id) => <Num id={id} value={e.hours} max={6000} suffix={tr("小时", "hours")} onChange={(v) => ch({ hours: v })} />}</Field>}
              {e.kind === "carKm" && <Field label={tr("为生意开的公里数", "Kilometres driven for the business")} hint={tr(`每公里 ${rules.centsPerKm} 分`, `${rules.centsPerKm} cents per kilometre`)}>{(id) => <Num id={id} value={e.km} max={200000} suffix={tr("公里", "km")} onChange={(v) => ch({ km: v })} />}</Field>}
              {byAmount && <Field label={tr("经营用途占比", "Business use")}>{(id) => <Num id={id} value={e.businessPct} max={100} suffix="%" onChange={(v) => ch({ businessPct: v ?? 100 })} />}</Field>}
              {asset && <Field label={tr("开始使用的日期", "Date first used")}>{(id) => <DateInput id={id} value={e.date} onChange={(v) => ch({ date: v })} />}</Field>}
              {mixed && <Field label={tr("属于哪类收入", "Which income it relates to")}>{(id) => <Select id={id} value={e.part ?? ""} options={[["", tr("还没选", "Not chosen")], ["psi", tr("PSI 部分", "PSI")], ["business", tr("其他经营收入", "Other business income")]]} onChange={(v) => ch({ part: v || undefined })} />}</Field>}
            </div>
            {a.gstRegistered && byAmount && !info.noGst && <Check checked={e.gst} onChange={(v) => ch({ gst: v })}>{tr("金额含 10% GST，有 tax invoice", "Amount includes 10% GST and you have a tax invoice")}</Check>}
            {info.hint && <p className="hint">{say(info.hint)}</p>}
          </div>
        );
      })}
      <button onClick={() => up((q) => { q.expenses.push({ id: crypto.randomUUID(), kind: "other", note: "", amount: 0, gst: !!q.gstRegistered, businessPct: 100 }); })}>{tr("加一笔经营支出", "Add a business expense")}</button>
      <p className="hint"><Ext href={SOURCES.psiDeductions}>{tr("ATO：PSI 规则下哪些能抵", "ATO: what you can deduct under the PSI rules")}</Ext> · <Ext href={SOURCES.assets}>{tr("设备一次抵完的规则", "Rules for deducting equipment in full straight away")}</Ext></p>

      {x.net < 0 && x.turnover < 20_000_00 && (
        <Field label={tr("亏损能抵其他收入吗：符合哪一条？", "Can the loss offset your other income? Choose the condition you meet")} wide hint={tr(<>经营收入不到 $20,000，要再符合一条才能抵今年的其他收入。<Ext href={SOURCES.losses}>ATO 说明</Ext></>, <>Your business income is under $20,000, so you need to meet one more condition before the loss can offset your other income this year. <Ext href={SOURCES.losses}>ATO guidance</Ext></>)}>{(id) => (
          <Select id={id} value={a.lossTest ?? ""} options={[["", tr("还没回答", "Not answered")], ...TESTS]} onChange={(v) => up((q) => { if (v) q.lossTest = v; else delete q.lossTest; })} />
        )}</Field>
      )}

      <h3>{tr("以前留下来的，和已经预缴的", "Carried over from earlier years, and tax already paid")}</h3>
      <div className="grid">
        <Field label={tr("今年按季度预缴的税", "Tax paid in instalments this year")} hint={tr("PAYG instalments，BAS 或 IAS 上的 T7 / T9", "PAYG instalments: T7 / T9 on your BAS or IAS")}>{(id) => <Money id={id} value={a.instalments} onChange={(v) => up((q) => { q.instalments = v; })} />}</Field>
        <Field label={tr("资产池期初余额", "Small business pool opening balance")} hint={tr("去年 small business pool 的期末余额，没有就空着", "The closing balance of last year's small business pool. Leave blank if none.")}>{(id) => <Money id={id} value={a.poolOpening} onChange={(v) => up((q) => { q.poolOpening = v; })} />}</Field>
        <Field label={tr("以前年度推迟的亏损", "Deferred losses from earlier years")} hint={tr("同一个生意的，看去年税表的 Loss details", "For the same business. See Loss details on last year's tax return.")}>{(id) => <Money id={id} value={a.priorLoss} onChange={(v) => up((q) => { q.priorLoss = v; })} />}</Field>
      </div>

      {x.lines.length > 0 && (
        <table><tbody>
          <tr><th scope="row">{tr("收入", "Income")}{x.gstCollected > 0 && tr("（已去掉 GST）", " (GST taken out)")}</th><td className="r">{money(x.turnover)}</td></tr>
          <tr><th scope="row">{tr("能抵的支出", "Deductible expenses")}</th><td className="r">{money(x.net - x.turnover)}</td></tr>
          {x.denied.length > 0 && <tr><th scope="row">{tr("PSI 规则下不能抵的（没有计入）", "Not deductible under the PSI rules (left out)")}</th><td className="r">{money(x.denied.reduce((s, d) => s + d.amount, 0))}</td></tr>}
          <tr className="total"><th scope="row">{x.net < 0 ? (x.deferred ? tr("亏损，推迟到以后年度", "Loss, deferred to later years") : tr("亏损，抵今年的其他收入", "Loss, offset against other income this year")) : tr("净收入", "Net income")}</th><td className="r">{money(x.net)}</td></tr>
          {result.abnTax > 0 && <tr><th scope="row">{tr("这份收入带来的税（含 Medicare levy）", "Tax on this income (including Medicare levy)")}</th><td className="r">{money(result.abnTax)}</td></tr>}
        </tbody></table>
      )}
      {taxShare > 0 && <p>{tr(
        <>按今年的数字，每收 $100{x.gstCollected > 0 && "（不含 GST）"} 要留出约 <b>${Math.ceil(taxShare * 100)}</b> 交税。{x.gstCollected > 0 && "GST 另外存，那不是你的钱。"}HELP 还款和医保附加税没有算在里面。</>,
        <>On this year's figures, set aside about <b>${Math.ceil(taxShare * 100)}</b> for tax out of every $100 you receive{x.gstCollected > 0 && " (excluding GST)"}. {x.gstCollected > 0 && "Keep the GST aside as well: it is not your money. "}HELP repayments and the Medicare levy surcharge are not included.</>,
      )}</p>}
    </section>
  );
}
