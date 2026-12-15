import { useState } from "react";
import { newAddresses } from "../engine/index.ts";
import { personOf } from "../engine/person.ts";
import { propertyOf } from "../engine/property.ts";
import { say, told, tr, type Text } from "../i18n.ts";
import { newProperty, type Doc, type Parsed, type Workpaper } from "../model.ts";
import { addressKey, money, showDate, showPeriod } from "../util.ts";
import { fromTyped } from "../parsers/typed.ts";
import { readFile } from "./files.ts";
import { TypedForm } from "./Typed.tsx";
import type { StepProps } from "./App.tsx";

type Kind = Parsed["kind"];
export const KIND: Record<Kind, Text> = {
  incomeStatement: { zh: "收入证明", en: "Income statement" }, healthStatement: { zh: "私人医保单", en: "Private health insurance statement" },
  agentStatement: { zh: "中介报表", en: "Agent statement" }, loanStatement: { zh: "贷款对账单", en: "Loan statement" }, ratesNotice: { zh: "市政费", en: "Council rates" },
  levyNotice: { zh: "物业费", en: "Body corporate fees" }, waterBill: { zh: "水费", en: "Water charges" }, insuranceNotice: { zh: "房东保险", en: "Landlord insurance" },
  depreciationSchedule: { zh: "折旧报告", en: "Depreciation schedule" },
};
const guide = (): { kind: Kind; need: string; where: string; rental?: boolean }[] => [
  { kind: "incomeStatement", need: tr("每个雇主一份，状态是 Tax ready", "One per employer, with the status Tax ready"), where: tr("myGov → ATO → Employment → Income statements，打印成 PDF。截图读不了。", "myGov → ATO → Employment → Income statements, then print to PDF. Screenshots cannot be read.") },
  { kind: "healthStatement", need: tr("每人一份", "One per person"), where: tr("保险公司 app 或网站的 Tax statement，7 月出。", "The Tax statement in your insurer's app or on its website, issued in July.") },
  { kind: "agentStatement", need: tr("每处房一份，盖住整个财年", "One per property, covering the whole income year"), where: tr("请中介发 Financial year statement（Income & Expenditure Summary）。别用 12 份月报。", "Ask your agent for the Financial year statement (Income & Expenditure Summary). Do not use the 12 monthly statements."), rental: true },
  { kind: "loanStatement", need: tr("每笔贷款全年的，包括已经还清的旧贷款", "The whole year for every loan, including old loans already paid off"), where: tr("网银的 Statements。转过贷的，旧银行的结清对账单最容易漏，关户后打电话也能要到。", "Statements in internet banking. If you refinanced, the old bank's final statement is the one most often missed. You can still ask for it by phone after the account is closed."), rental: true },
  { kind: "ratesNotice", need: tr("一年 4 期", "4 a year"), where: tr("市政厅发的 rates notice（目前认 Brisbane City Council）。", "The rates notice from your council (only Brisbane City Council is recognised for now)."), rental: true },
  { kind: "levyNotice", need: tr("公寓、联排：一年 4 期", "Units and townhouses: 4 a year"), where: tr("物业公司发的 Notice of Contributions。", "The Notice of Contributions from the body corporate manager."), rental: true },
  { kind: "waterBill", need: tr("自己付的才要；中介代付也可以传来对账", "Only if you pay it yourself. If the agent pays it, you can still upload it for checking"), where: tr("Urban Utilities 账单。", "The Urban Utilities bill."), rental: true },
  { kind: "insuranceNotice", need: tr("一份", "One"), where: tr("房东保险的续保通知，上面会印去年保费。", "The renewal notice for your landlord insurance. It shows last year's premium."), rental: true },
  { kind: "depreciationSchedule", need: tr("每处房一份，做过一次就一直能用", "One per property. Once prepared, it covers every later year"), where: tr("工料测量师出的 Tax Depreciation Report。", "The Tax Depreciation Report from a quantity surveyor."), rental: true },
];

export function describe(d: Doc): string {
  const x = d.parsed;
  if (!x) return told(d.problem);
  if (d.typed) return tr(`手工录入：${showPeriod(d.typed)}，${x.kind === "loanStatement" ? `${x.lender} ${x.account}，利息 ` : ""}${money(d.typed.amount)}`, `Typed in: ${showPeriod(d.typed)}, ${x.kind === "loanStatement" ? `${x.lender} ${x.account}, interest ` : ""}${money(d.typed.amount)}`);
  switch (x.kind) {
    case "incomeStatement": return tr(`${x.payer}，工资 ${money(x.gross)}，已扣税 ${money(x.withheld)}`, `${x.payer}, salary ${money(x.gross)}, tax withheld ${money(x.withheld)}`);
    case "healthStatement": return tr(`${x.name}，医院险 ${x.hospitalDays} 天`, `${x.name}, hospital cover for ${x.hospitalDays} days`);
    case "agentStatement": return tr(`${x.address}，${showPeriod(x.period)}，收 ${money(x.printedIncome)}，付 ${money(x.printedExpense)}`, `${x.address}, ${showPeriod(x.period)}, income ${money(x.printedIncome)}, expenses ${money(x.printedExpense)}`);
    case "loanStatement": return tr(`${x.lender} ${x.account}，${showPeriod(x.period)}，期末余额 ${money(x.closing)}`, `${x.lender} ${x.account}, ${showPeriod(x.period)}, closing balance ${money(x.closing)}`);
    case "ratesNotice": return tr(`${x.address}，${showPeriod(x.period)}，应付 ${money(x.net)}${x.opening > 0 ? `，含上期 ${money(x.opening)}` : ""}`, `${x.address}, ${showPeriod(x.period)}, payable ${money(x.net)}${x.opening > 0 ? `, including ${money(x.opening)} from the previous period` : ""}`);
    case "levyNotice": return tr(`${x.scheme} Unit ${x.unit}，${showPeriod(x.period)}，本期 ${money(x.levies)}${x.arrears ? `，旧欠款 ${money(x.arrears)}` : ""}`, `${x.scheme} Unit ${x.unit}, ${showPeriod(x.period)}, this period ${money(x.levies)}${x.arrears ? `, arrears ${money(x.arrears)}` : ""}`);
    case "waterBill": return tr(`${x.address}，${showDate(x.issued)} 出账，${money(x.current)}`, `${x.address}, issued ${showDate(x.issued)}, ${money(x.current)}`);
    case "insuranceNotice": return tr(`${x.address}，新保费 ${money(x.annual)}，去年 ${money(x.lastYear)}`, `${x.address}, new premium ${money(x.annual)}, last year ${money(x.lastYear)}`);
    case "depreciationSchedule": return tr(`${x.address}，${x.rows.length} 行`, `${x.address}, ${x.rows.length} rows`);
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
      setBusy(tr(`正在读 ${i + 1} / ${all.length}：${file.name}`, `Reading ${i + 1} / ${all.length}: ${file.name}`));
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
    setNote([fresh.length ? tr(`读了 ${fresh.length} 个文件。`, `Read ${fresh.length} ${fresh.length === 1 ? "file" : "files"}.`) : "",
      again.length ? tr(`${again.length} 个和已有文件内容完全相同，没有重复加：${again.join("、")}。`, `${again.length === 1 ? "1 file is" : `${again.length} files are`} identical to one already here, so not added again: ${again.join(", ")}.`) : "",
      failed.length ? tr(`${failed.join("、")} 读不了。如果是文件夹，请打开它，全选里面的文件再拖进来。`, `Could not read ${failed.join(", ")}. If it is a folder, open it, select all the files inside and drag them in.`) : ""].filter(Boolean).join(tr("", " ")));
  };

  const count = (k: Kind) => wp.docs.filter((d) => d.parsed?.kind === k).length;
  const found = newAddresses(wp);
  return (
    <>
      <p className="lead">{tr("把这一年的 PDF 一次全拖进来，不用分类。认得出的会自动读数；扫描件、截图和不认识的单据，在下面的文件列表里点“手工录入”，照着原件填期间和金额。", "Drag in all of this year's PDFs at once. There is no need to sort them. Documents that are recognised are read automatically. For scans, screenshots and documents that are not recognised, click \"Type it in\" in the file list below and copy the period and amount from the original.")}</p>
      <label className={`drop ${over ? "over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files); }}>
        <input type="file" multiple disabled={!!busy} onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; void take(l); }} />
        <strong>{busy || tr("拖到这里，或点一下选文件", "Drag files here, or click to choose")}</strong>
        <span>{tr("文件不会离开这台电脑。TFN 读到就会打码。", "Files never leave this computer. Any TFN that is read is masked.")}</span>
      </label>
      <p role="status" className="hint">{note}</p>

      {found.length > 0 && (
        <section className="card callout">
          <h2>{tr("这些地址是投资房吗？", "Are these addresses rental properties?")}</h2>
          <p>{tr("账单上出现了还没登记的地址。自住房不用加。", "Your documents show addresses that are not set up yet. Do not add your own home.")}</p>
          {found.map((a) => <div className="row" key={a.address}><span>{a.address}</span><button onClick={() => edit((d) => addProperty(d, a.address))}>{tr("加为投资房", "Add as rental")}</button></div>)}
        </section>
      )}

      <section className="card">
        <h2>{tr("要准备的文件", "Documents to collect")}</h2>
        <table className="guide">
          <thead><tr><th>{tr("文件", "Document")}</th><th>{tr("要几份", "How many")}</th><th>{tr("去哪里拿", "Where to get it")}</th><th className="r">{tr("已收到", "Received")}</th></tr></thead>
          <tbody>{guide().map((g) => (
            <tr key={g.kind}><th scope="row">{say(KIND[g.kind])}{g.rental && <small>{tr("投资房", "Rental property")}</small>}</th><td>{g.need}</td><td>{g.where}</td><td className="r"><b className={count(g.kind) ? "got" : "none"}>{count(g.kind) || "—"}</b></td></tr>
          ))}</tbody>
        </table>
      </section>

      {wp.docs.length > 0 && (
        <section className="card">
          <h2>{tr(`已收到 ${wp.docs.length} 个文件`, `${wp.docs.length} ${wp.docs.length === 1 ? "file" : "files"} received`)}</h2>
          <ul className="docs">
            {wp.docs.map((d) => {
              const owner = propertyOf(d, wp.properties)?.name ?? personOf(d, wp.persons)?.name;
              return (
                <li key={d.id}>
                  <span className={`kind ${d.parsed && !d.typed ? "" : "unknown"}`}>{d.parsed ? `${say(KIND[d.parsed.kind])}${d.typed ? tr("（手填）", " (typed)") : ""}` : tr("没读出来", "Not read")}</span>
                  <div><b>{d.name}</b><p>{describe(d)}{owner && <>{tr(" → ", " → ")}{owner}</>}</p>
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
                  {(!d.parsed || d.typed) && typing !== d.id && <button className="link" onClick={() => setTyping(d.id)}>{d.typed ? tr("改", "Edit") : tr("手工录入", "Type it in")}</button>}
                  <button className="link" aria-label={tr(`删除 ${d.name}`, `Delete ${d.name}`)} onClick={() => { files.delete(d.hash); edit((w) => { w.docs = w.docs.filter((x) => x.id !== d.id); }); }}>{tr("删除", "Delete")}</button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
