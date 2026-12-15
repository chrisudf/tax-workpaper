import { useState } from "react";
import { statusText } from "../engine/index.ts";
import { tr } from "../i18n.ts";
import type { Doc, Property, TypedEntry } from "../model.ts";
import { fromTyped } from "../parsers/typed.ts";
import { DateInput, Field, Money, Select } from "./fields.tsx";

const kinds = (): [TypedEntry["kind"], string][] => [["ratesNotice", tr("市政费", "Council rates")], ["levyNotice", tr("物业费", "Body corporate fees")], ["waterBill", tr("水费", "Water charges")], ["loanStatement", tr("贷款对账单", "Loan statement")]];

/** Describe a file nobody could read: what it is, the days it covers, the amount. */
export function TypedForm({ doc, properties, save, close }: { doc: Doc; properties: Property[]; save: (entry: TypedEntry, propertyId?: string) => void; close: () => void }) {
  const [e, setE] = useState<TypedEntry>(doc.typed ?? { kind: "ratesNotice", from: "", to: "", amount: 0 });
  const [where, setWhere] = useState(doc.propertyId ?? (properties.length === 1 ? properties[0].id : ""));
  const [bad, setBad] = useState("");
  const up = (patch: Partial<TypedEntry>) => setE((x) => ({ ...x, ...patch }));
  const loan = e.kind === "loanStatement";
  const submit = () => {
    try {
      fromTyped(e);
      if (!loan && !where) throw new Error(tr("请选这张账单是哪处投资房的", "Choose which rental property this bill is for"));
      save(e, loan ? undefined : where);
    } catch (err) { setBad(err instanceof Error ? err.message : String(err)); }
  };
  return (
    <div className="typed">
      <p className="hint">{tr("照着原件填。填的数字会标成“手填/估算”，和读出来的单据一样参加缺期、重复检查，原件照样进凭证包。", `Copy the figures from the original. They are marked "${statusText("estimate")}" and go through the same checks for missing periods and duplicates as documents that were read. The original still goes into the evidence pack.`)}</p>
      <div className="grid tight">
        <Field label={tr("这是什么", "Type of document")}>{(id) => <Select id={id} value={e.kind} options={kinds()} onChange={(v) => up({ kind: v })} />}</Field>
        {!loan && <Field label={tr("哪处投资房", "Which rental property")}>{(id) => <Select id={id} value={where} options={[["", tr("请选", "Choose")], ...properties.map((p): [string, string] => [p.id, p.name || p.address || tr("未命名物业", "Unnamed property")])]} onChange={setWhere} />}</Field>}
        {loan && <Field label={tr("银行", "Bank")}>{(id) => <input id={id} value={e.lender ?? ""} placeholder={tr("例如：CBA", "e.g. CBA")} onChange={(x) => up({ lender: x.target.value })} />}</Field>}
        {loan && <Field label={tr("贷款账号", "Loan account number")} hint={tr("后几位就行；同一笔贷款每次都要填得一样", "The last few digits are enough. Enter it the same way every time for the same loan.")}>{(id) => <input id={id} value={e.account ?? ""} autoComplete="off" onChange={(x) => up({ account: x.target.value })} />}</Field>}
        <Field label={loan ? tr("对账单开始日期", "Statement start date") : tr("计费期开始", "Billing period start")}>{(id) => <DateInput id={id} value={e.from} onChange={(v) => up({ from: v ?? "" })} />}</Field>
        <Field label={loan ? tr("对账单结束日期", "Statement end date") : tr("计费期结束", "Billing period end")}>{(id) => <DateInput id={id} value={e.to} onChange={(v) => up({ to: v ?? "" })} />}</Field>
        <Field label={loan ? tr("这段时间收的利息合计", "Total interest charged in this period") : e.kind === "levyNotice" ? tr("本期物业费（不含旧欠款、特别征收）", "Levies for this period (not arrears or special levies)") : e.kind === "ratesNotice" ? tr("本期费用（不含上期欠款）", "Charges for this period (not the previous balance)") : tr("本期费用", "Charges for this period")}>{(id) => <Money id={id} value={e.amount} onChange={(v) => up({ amount: v })} />}</Field>
        {e.kind === "waterBill" && <Field label={tr("出账日期", "Date issued")} hint={tr("水费按出账日期算财年；不填就当作计费期最后一天", "A water bill belongs to the income year it was issued in. If blank, the last day of the billing period is used.")}>{(id) => <DateInput id={id} value={e.issued} onChange={(v) => up({ issued: v })} />}</Field>}
        {loan && <Field label={tr("期初欠款", "Opening balance owed")}>{(id) => <Money id={id} value={e.opening} onChange={(v) => up({ opening: v })} />}</Field>}
        {loan && <Field label={tr("期末欠款", "Closing balance owed")}>{(id) => <Money id={id} value={e.closing} onChange={(v) => up({ closing: v })} />}</Field>}
      </div>
      {loan && <p className="hint">{tr("只算利息。手续费、转贷时多借的钱、还清的日期，手工录入的对账单看不出来；年中还清或转贷的那笔，尽量用银行的 PDF 原件。", "Only interest is counted. A typed-in statement cannot show fees, extra money borrowed when refinancing, or the date the loan was paid off. For a loan paid off or refinanced during the year, use the bank's original PDF if you can.")}</p>}
      {bad && <p role="alert" className="bad">{bad}</p>}
      <div className="acts"><button onClick={close}>{tr("取消", "Cancel")}</button><button className="primary" onClick={submit}>{tr("用这些数字", "Use these figures")}</button></div>
    </div>
  );
}
