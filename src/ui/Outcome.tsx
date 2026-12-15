import { Fragment } from "react";
import { fillingSheet, toCsv, type SheetRow } from "../engine/index.ts";
import { canRoll, rollForward } from "../engine/roll.ts";
import type { PersonResult } from "../engine/person.ts";
import { tr } from "../i18n.ts";
import { RULES, SOURCES } from "../engine/rules.ts";
import { nameOf } from "../model.ts";
import { money, sum } from "../util.ts";
import { download, evidenceZip, saveProject } from "./files.ts";
import { Ext, Tag } from "./fields.tsx";
import type { StepProps } from "./App.tsx";

export function Outcome({ wp, r, files, go, edit }: StepProps) {
  const nextYear = RULES[wp.fy + 1]?.label;
  const roll = () => {
    if (!confirm(tr(
      `会先把 ${r.rules.label} 的进度存成文件，再把页面换成 ${nextYear} 的底稿。\n\n带过去：人、房子、贷款设置、贷款对账单、折旧报告、没折完的资产、借款费用已抵的部分、ABN 资产池和推迟的亏损。\n清空：今年的金额、其他单据、对账记录。\n\n继续吗？`,
      `This first saves your ${r.rules.label} progress as a file, then switches the page to a ${nextYear} workpaper.\n\nCarried over: people, properties, loan settings, loan statements, depreciation reports, assets not fully depreciated, borrowing expenses already deducted, the ABN asset pool and deferred losses.\nCleared: this year's amounts, other documents, the record of your checks.\n\nContinue?`,
    ))) return;
    saveProject(wp);
    edit((d) => { Object.assign(d, rollForward(d)); });
    go(0);
  };
  const rows = fillingSheet(r);
  const must = r.issues.filter((i) => i.level === "fix" && !i.settled);
  const lost = wp.docs.filter((d) => !files.has(d.hash)).length;
  const sections = [...new Set(rows.map((x) => x.section))].map((s): [string, SheetRow[]] => [s, rows.filter((x) => x.section === s)]);
  return (
    <>
      {must.length > 0 && <div className="callout fix"><b>{tr(`还有 ${must.length} 项必须处理，下面的数字还不能用来申报。`, `${must.length} ${must.length === 1 ? "item" : "items"} you must fix first. The figures below are not ready to lodge.`)}</b> <button className="link" onClick={() => go(4)}>{tr("去对账", "Go to Checks")}</button></div>}
      <div className="results">{r.persons.map((p) => <PersonCard key={p.person.id} p={p} label={r.rules.label} />)}</div>

      <section className="card">
        <div className="row head"><h2>{tr("myTax 填写表", "myTax filling sheet")}</h2>
          <div className="acts">
            <button onClick={() => download(tr(`填写表-${r.rules.label}.csv`, `filling-sheet-${r.rules.label}.csv`), toCsv(rows), "text/csv")}>{tr("导出 CSV", "Export CSV")}</button>
            <button onClick={() => print()}>{tr("打印", "Print")}</button>
            <button className="primary" disabled={!wp.docs.length} onClick={() => void evidenceZip(wp, r, files)}>{tr("下载凭证包", "Download evidence pack")}</button>
          </div></div>
        <p>{tr(
          <>左边是 myTax 里的栏目名，照着填。投资房的金额是整处物业的，myTax 会按产权比例自己算，<b>两个人都填同样的数字</b>。预填的数字和这里不一样时，先查清原因再改。 <Ext href={SOURCES.myTaxRent}>ATO：Rent 怎么填</Ext></>,
          <>The left column shows the field names in myTax. Enter the amounts as shown. Rental property amounts are for the whole property and myTax works out each share from the ownership percentage, so <b>both of you enter the same figures</b>. If a pre-filled figure differs from the one here, find out why before you change it. <Ext href={SOURCES.myTaxRent}>ATO: how to complete Rent</Ext></>,
        )}</p>
        <p className="hint">{tr("凭证包里是原始文件，上面有 TFN、账号和地址，别随便发给人。凭证要保存 5 年。", "The evidence pack holds the original files, which show your TFN, account numbers and address, so be careful who you send it to. Keep your records for 5 years.")}{lost > 0 && tr(
          ` 有 ${lost} 个文件这次没有打开原件，不会进凭证包；把同样的文件再拖进第 2 步就行。`,
          ` For ${lost} ${lost === 1 ? "file" : "files"} the original was not opened this time, so the evidence pack will not include ${lost === 1 ? "it" : "them"}. Drop the same ${lost === 1 ? "file" : "files"} into step 2 again to add ${lost === 1 ? "it" : "them"}.`,
        )}</p>
        <table className="sheet">
          <thead><tr><th>{tr("myTax 栏目", "myTax field")}</th><th>{tr("说明", "Note")}</th><th className="r">{tr("填写", "Enter")}</th><th>{tr("状态", "Status")}</th></tr></thead>
          <tbody>{sections.map(([s, list]) => (
            <Fragment key={s}>
              <tr className="sec"><th colSpan={4}>{s}</th></tr>
              {list.map((x, i) => (
                <tr key={i}><th scope="row" lang="en">{x.field}</th><td>{x.label}{x.source && <small>{x.source}</small>}</td><td className="r">{x.status ? Number(x.value).toLocaleString("en-AU", { minimumFractionDigits: 2 }) : x.value}</td><td>{x.status && <Tag status={x.status} />}</td></tr>
              ))}
            </Fragment>
          ))}</tbody>
        </table>
      </section>
      <section className="card">
        <h2>{tr("明年接着用", "Use it again next year")}</h2>
        <p>{tr("报完之后可以把这份底稿转成下一年的：人、房子、贷款设置和没折完的资产都带过去，不用重填；今年的金额和单据清空。转之前会先存一份今年的进度文件。", "After you lodge, you can roll this workpaper forward to the next income year. People, properties, loan settings and assets not fully depreciated carry over, so you do not enter them again. This year's amounts and documents are cleared. A progress file for this year is saved first.")}</p>
        <button disabled={!canRoll(wp) || must.length > 0} onClick={roll}>{nextYear ? tr(`转到 ${nextYear} 财年`, `Roll forward to ${nextYear}`) : tr("下一个财年的规则还没有", "No rules yet for the next income year")}</button>
        {canRoll(wp) && must.length > 0 && <p className="hint">{tr("还有必须处理的问题：结转的数字要从今年的结果里取，处理完才能转。", "There are still items you must fix. The figures carried over come from this year's result, so fix them before you roll forward.")}</p>}
      </section>
      <section className="card"><h2>{tr("规则来源", "Sources")}</h2>
        <p>{tr(
          <>{r.rules.label} 的税率和门槛在 2026 年 12 月 15 日对照 ATO 网页核过：<Ext href={SOURCES.rates}>税率</Ext>、<Ext href={SOURCES.medicare}>Medicare levy 减免</Ext>、<Ext href={SOURCES.mls}>医保附加税</Ext>、<Ext href={SOURCES.phi}>私保 rebate</Ext>、<Ext href={SOURCES.help}>学贷还款</Ext>、<Ext href={SOURCES.fito}>海外税抵免上限</Ext>、<Ext href={SOURCES.rental}>投资房费用</Ext>、<Ext href={SOURCES.psi}>PSI</Ext>、<Ext href={SOURCES.losses}>经营亏损</Ext>、<Ext href={SOURCES.smallBusiness}>小企业抵免</Ext>、<Ext href={SOURCES.assets}>设备折旧</Ext>。低收入抵免（LITO）的公式只查到二手资料。</>,
          <>The {r.rules.label} rates and thresholds were checked against the ATO website on 15 December 2026: <Ext href={SOURCES.rates}>tax rates</Ext>, <Ext href={SOURCES.medicare}>Medicare levy reduction</Ext>, <Ext href={SOURCES.mls}>Medicare levy surcharge</Ext>, <Ext href={SOURCES.phi}>private health insurance rebate</Ext>, <Ext href={SOURCES.help}>study loan repayments</Ext>, <Ext href={SOURCES.fito}>foreign income tax offset limit</Ext>, <Ext href={SOURCES.rental}>rental property expenses</Ext>, <Ext href={SOURCES.psi}>PSI</Ext>, <Ext href={SOURCES.losses}>business losses</Ext>, <Ext href={SOURCES.smallBusiness}>small business income tax offset</Ext>, <Ext href={SOURCES.assets}>depreciating assets</Ext>. The formula for the low income tax offset (LITO) was found only in secondary sources.</>,
        )}</p>
      </section>
    </>
  );
}

function PersonCard({ p, label }: { p: PersonResult; label: string }) {
  const of = (s: string) => sum(p.lines.filter((l) => l.section === s).map((l) => l.amount));
  const taxable = tr("应税收入", "Taxable income");
  const rows: [string, number | null][] = [
    [tr("收入", "Income"), of("income")], [tr("投资房净额（自己的份额）", "Net rental property income (own share)"), p.rentNet], [tr("ABN 净收入", "ABN net income"), p.abn?.counted ?? 0], [tr("抵扣", "Deductions"), -of("deduction")], [taxable, p.taxable],
    [tr("所得税", "Income tax"), -p.tax], [tr("低收入抵免", "Low income tax offset"), p.lito], [tr("小企业抵免", "Small business income tax offset"), p.smallBusiness], ["Medicare levy", -p.medicare], [tr("医保附加税（MLS）", "Medicare levy surcharge (MLS)"), -p.mls], [tr("私保 rebate 调整", "Private health insurance rebate adjustment"), p.rebate],
    [tr("海外税抵免和 franking credit", "Foreign income tax offset and franking credit"), p.credits], [tr("学贷还款（HELP 等）", "Study loan repayment (HELP and others)"), -p.help], [tr("已预扣税", "Tax withheld"), p.withheld], [tr("已按季度预缴", "PAYG instalments paid"), p.instalments],
  ];
  return (
    <section className="card">
      <h2>{nameOf(p.person)} <small>{label}</small></h2>
      <p className={`big ${p.outcome < 0 ? "pay" : "refund"}`}>{p.outcome < 0 ? tr("要补", "To pay") : tr("可退", "Refund")} {money(Math.abs(p.outcome))}</p>
      <table><tbody>{rows.filter(([t, v]) => v || t === taxable).map(([t, v]) => <tr key={t} className={t === taxable ? "total" : ""}><th scope="row">{t}</th><td className="r">{v === null ? tr("还算不了", "Cannot be worked out yet") : money(v)}</td></tr>)}</tbody></table>
      <p className="hint">{tr("估算，以 ATO 的 notice of assessment 为准。", "This is an estimate. The figure on your ATO notice of assessment is the one that counts.")}</p>
    </section>
  );
}
