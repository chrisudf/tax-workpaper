import { useState } from "react";
import { newAddresses } from "../engine/index.ts";
import { personOf } from "../engine/person.ts";
import { propertyOf } from "../engine/property.ts";
import { newProperty, type Doc, type Parsed, type Workpaper } from "../model.ts";
import { addressKey, money, showDate, showPeriod } from "../util.ts";
import { fromTyped } from "../parsers/typed.ts";
import { readFile } from "./files.ts";
import { TypedForm } from "./Typed.tsx";
import type { StepProps } from "./App.tsx";

type Kind = Parsed["kind"];
export const KIND: Record<Kind, string> = {
  incomeStatement: "收入证明", healthStatement: "私人医保单", agentStatement: "中介报表", loanStatement: "贷款对账单", ratesNotice: "市政费",
  levyNotice: "物业费", waterBill: "水费", insuranceNotice: "房东保险", depreciationSchedule: "折旧报告",
};
const GUIDE: { kind: Kind; need: string; where: string; rental?: boolean }[] = [
  { kind: "incomeStatement", need: "每个雇主一份，状态是 Tax ready", where: "myGov → ATO → Employment → Income statements，打印成 PDF。截图读不了。" },
  { kind: "healthStatement", need: "每人一份", where: "保险公司 app 或网站的 Tax statement，7 月出。" },
  { kind: "agentStatement", need: "每处房一份，盖住整个财年", where: "请中介发 Financial year statement（Income & Expenditure Summary）。别用 12 份月报。", rental: true },
  { kind: "loanStatement", need: "每笔贷款全年的，包括已经还清的旧贷款", where: "网银的 Statements。转过贷的，旧银行的结清对账单最容易漏，关户后打电话也能要到。", rental: true },
  { kind: "ratesNotice", need: "一年 4 期", where: "市政厅发的 rates notice（目前认 Brisbane City Council）。", rental: true },
  { kind: "levyNotice", need: "公寓、联排：一年 4 期", where: "物业公司发的 Notice of Contributions。", rental: true },
  { kind: "waterBill", need: "自己付的才要；中介代付也可以传来对账", where: "Urban Utilities 账单。", rental: true },
  { kind: "insuranceNotice", need: "一份", where: "房东保险的续保通知，上面会印去年保费。", rental: true },
  { kind: "depreciationSchedule", need: "每处房一份，做过一次就一直能用", where: "工料测量师出的 Tax Depreciation Report。", rental: true },
];

export function describe(d: Doc): string {
  const x = d.parsed;
  if (!x) return d.problem ?? "";
  if (d.typed) return `手工录入：${showPeriod(d.typed)}，${x.kind === "loanStatement" ? `${x.lender} ${x.account}，利息 ` : ""}${money(d.typed.amount)}`;
  switch (x.kind) {
    case "incomeStatement": return `${x.payer}，工资 ${money(x.gross)}，已扣税 ${money(x.withheld)}`;
    case "healthStatement": return `${x.name}，医院险 ${x.hospitalDays} 天`;
    case "agentStatement": return `${x.address}，${showPeriod(x.period)}，收 ${money(x.printedIncome)}，付 ${money(x.printedExpense)}`;
    case "loanStatement": return `${x.lender} ${x.account}，${showPeriod(x.period)}，期末余额 ${money(x.closing)}`;
    case "ratesNotice": return `${x.address}，${showPeriod(x.period)}，应付 ${money(x.net)}${x.opening > 0 ? `，含上期 ${money(x.opening)}` : ""}`;
    case "levyNotice": return `${x.scheme} Unit ${x.unit}，${showPeriod(x.period)}，本期 ${money(x.levies)}${x.arrears ? `，旧欠款 ${money(x.arrears)}` : ""}`;
    case "waterBill": return `${x.address}，${showDate(x.issued)} 出账，${money(x.current)}`;
    case "insuranceNotice": return `${x.address}，新保费 ${money(x.annual)}，去年 ${money(x.lastYear)}`;
    case "depreciationSchedule": return `${x.address}，${x.rows.length} 行`;
  }
}

/** A property created from an address found on a document. */
export function addProperty(d: Workpaper, address: string) {
  const p = newProperty(crypto.randomUUID(), d.persons);
  d.properties.push({ ...p, address, name: address.split(",")[0].trim(), strata: !!addressKey(address)?.unit });
}

export function Upload({ wp, edit, files }: StepProps) {
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [over, setOver] = useState(false);
  const [typing, setTyping] = useState("");

  const take = async (list: FileList | File[]) => {
    const all = [...list];
    if (!all.length || busy) return;
    const known = new Set(wp.docs.map((d) => d.hash));
    const fresh: Doc[] = [];
    const again: string[] = [];
    const failed: string[] = [];
    for (const [i, file] of all.entries()) {
      setBusy(`正在读 ${i + 1} / ${all.length}：${file.name}`);
      const doc = await readFile(file).catch(() => null);
      if (!doc) { failed.push(file.name); continue; }
      files.set(doc.hash, file);
      if (known.has(doc.hash)) again.push(file.name);
      else { known.add(doc.hash); fresh.push(doc); }
    }
    edit((d) => {
      d.docs.push(...fresh);
      // An agent only manages rentals, so those addresses become properties without asking.
      for (const a of newAddresses(d).filter((x) => x.agent)) addProperty(d, a.address);
    });
    setBusy("");
    setNote([fresh.length ? `读了 ${fresh.length} 个文件。` : "", again.length ? `${again.length} 个和已有文件内容完全相同，没有重复加：${again.join("、")}。` : "",
      failed.length ? `${failed.join("、")} 读不了。如果是文件夹，请打开它，全选里面的文件再拖进来。` : ""].join(""));
  };

  const count = (k: Kind) => wp.docs.filter((d) => d.parsed?.kind === k).length;
  const found = newAddresses(wp);
  return (
    <>
      <p className="lead">把这一年的 PDF 一次全拖进来，不用分类。认得出的会自动读数；扫描件、截图和不认识的单据，在下面的文件列表里点“手工录入”，照着原件填期间和金额。</p>
      <label className={`drop ${over ? "over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files); }}>
        <input type="file" multiple disabled={!!busy} onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; void take(l); }} />
        <strong>{busy || "拖到这里，或点一下选文件"}</strong>
        <span>文件不会离开这台电脑。TFN 读到就会打码。</span>
      </label>
      <p role="status" className="hint">{note}</p>

      {found.length > 0 && (
        <section className="card callout">
          <h2>这些地址是投资房吗？</h2>
          <p>账单上出现了还没登记的地址。自住房不用加。</p>
          {found.map((a) => <div className="row" key={a.address}><span>{a.address}</span><button onClick={() => edit((d) => addProperty(d, a.address))}>加为投资房</button></div>)}
        </section>
      )}

      <section className="card">
        <h2>要准备的文件</h2>
        <table className="guide">
          <thead><tr><th>文件</th><th>要几份</th><th>去哪里拿</th><th className="r">已收到</th></tr></thead>
          <tbody>{GUIDE.map((g) => (
            <tr key={g.kind}><th scope="row">{KIND[g.kind]}{g.rental && <small>投资房</small>}</th><td>{g.need}</td><td>{g.where}</td><td className="r"><b className={count(g.kind) ? "got" : "none"}>{count(g.kind) || "—"}</b></td></tr>
          ))}</tbody>
        </table>
      </section>

      {wp.docs.length > 0 && (
        <section className="card">
          <h2>已收到 {wp.docs.length} 个文件</h2>
          <ul className="docs">
            {wp.docs.map((d) => {
              const owner = propertyOf(d, wp.properties)?.name ?? personOf(d, wp.persons)?.name;
              return (
                <li key={d.id}>
                  <span className={`kind ${d.parsed && !d.typed ? "" : "unknown"}`}>{d.parsed ? `${KIND[d.parsed.kind]}${d.typed ? "（手填）" : ""}` : "没读出来"}</span>
                  <div><b>{d.name}</b><p>{describe(d)}{owner && <> → {owner}</>}</p>
                    {typing === d.id && <TypedForm doc={d} properties={wp.properties} close={() => setTyping("")} save={(entry, propertyId) => {
                      edit((w) => {
                        const x = w.docs.find((y) => y.id === d.id)!;
                        Object.assign(x, { parsed: fromTyped(entry), typed: entry });
                        delete x.problem; delete x.unknown;
                        if (propertyId) x.propertyId = propertyId; else delete x.propertyId;
                      });
                      setTyping("");
                    }} />}
                  </div>
                  {(!d.parsed || d.typed) && typing !== d.id && <button className="link" onClick={() => setTyping(d.id)}>{d.typed ? "改" : "手工录入"}</button>}
                  <button className="link" aria-label={`删除 ${d.name}`} onClick={() => { files.delete(d.hash); edit((w) => { w.docs = w.docs.filter((x) => x.id !== d.id); }); }}>删除</button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
