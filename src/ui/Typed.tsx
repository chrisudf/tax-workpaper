import { useState } from "react";
import type { Doc, Property, TypedEntry } from "../model.ts";
import { fromTyped } from "../parsers/typed.ts";
import { DateInput, Field, Money, Select } from "./fields.tsx";

const KINDS: [TypedEntry["kind"], string][] = [["ratesNotice", "市政费"], ["levyNotice", "物业费"], ["waterBill", "水费"], ["loanStatement", "贷款对账单"]];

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
      if (!loan && !where) throw new Error("请选这张账单是哪处投资房的");
      save(e, loan ? undefined : where);
    } catch (err) { setBad(err instanceof Error ? err.message : String(err)); }
  };
  return (
    <div className="typed">
      <p className="hint">照着原件填。填的数字会标成“手填/估算”，和读出来的单据一样参加缺期、重复检查，原件照样进凭证包。</p>
      <div className="grid tight">
        <Field label="这是什么">{(id) => <Select id={id} value={e.kind} options={KINDS} onChange={(v) => up({ kind: v })} />}</Field>
        {!loan && <Field label="哪处投资房">{(id) => <Select id={id} value={where} options={[["", "请选"], ...properties.map((p): [string, string] => [p.id, p.name || p.address || "未命名物业"])]} onChange={setWhere} />}</Field>}
        {loan && <Field label="银行">{(id) => <input id={id} value={e.lender ?? ""} placeholder="例如：CBA" onChange={(x) => up({ lender: x.target.value })} />}</Field>}
        {loan && <Field label="贷款账号" hint="后几位就行；同一笔贷款每次都要填得一样">{(id) => <input id={id} value={e.account ?? ""} autoComplete="off" onChange={(x) => up({ account: x.target.value })} />}</Field>}
        <Field label={loan ? "对账单开始日期" : "计费期开始"}>{(id) => <DateInput id={id} value={e.from} onChange={(v) => up({ from: v ?? "" })} />}</Field>
        <Field label={loan ? "对账单结束日期" : "计费期结束"}>{(id) => <DateInput id={id} value={e.to} onChange={(v) => up({ to: v ?? "" })} />}</Field>
        <Field label={loan ? "这段时间收的利息合计" : e.kind === "levyNotice" ? "本期物业费（不含旧欠款、特别征收）" : e.kind === "ratesNotice" ? "本期费用（不含上期欠款）" : "本期费用"}>{(id) => <Money id={id} value={e.amount} onChange={(v) => up({ amount: v })} />}</Field>
        {e.kind === "waterBill" && <Field label="出账日期" hint="水费按出账日期算财年；不填就当作计费期最后一天">{(id) => <DateInput id={id} value={e.issued} onChange={(v) => up({ issued: v })} />}</Field>}
        {loan && <Field label="期初欠款">{(id) => <Money id={id} value={e.opening} onChange={(v) => up({ opening: v })} />}</Field>}
        {loan && <Field label="期末欠款">{(id) => <Money id={id} value={e.closing} onChange={(v) => up({ closing: v })} />}</Field>}
      </div>
      {loan && <p className="hint">只算利息。手续费、转贷时多借的钱、还清的日期，手工录入的对账单看不出来；年中还清或转贷的那笔，尽量用银行的 PDF 原件。</p>}
      {bad && <p role="alert" className="bad">{bad}</p>}
      <div className="acts"><button onClick={close}>取消</button><button className="primary" onClick={submit}>用这些数字</button></div>
    </div>
  );
}
