import { Fragment } from "react";
import { fillingSheet, toCsv, type SheetRow } from "../engine/index.ts";
import { canRoll, rollForward } from "../engine/roll.ts";
import type { PersonResult } from "../engine/person.ts";
import { RULES, SOURCES } from "../engine/rules.ts";
import { nameOf } from "../model.ts";
import { money, sum } from "../util.ts";
import { download, evidenceZip, saveProject } from "./files.ts";
import { Ext, Tag } from "./fields.tsx";
import type { StepProps } from "./App.tsx";

export function Outcome({ wp, r, files, go, edit }: StepProps) {
  const nextYear = RULES[wp.fy + 1]?.label;
  const roll = () => {
    if (!confirm(`会先把 ${r.rules.label} 的进度存成文件，再把页面换成 ${nextYear} 的底稿。\n\n带过去：人、房子、贷款设置、贷款对账单、折旧报告、没折完的资产、借款费用已抵的部分、ABN 资产池和推迟的亏损。\n清空：今年的金额、其他单据、对账记录。\n\n继续吗？`)) return;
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
      {must.length > 0 && <div className="callout fix"><b>还有 {must.length} 项必须处理，下面的数字还不能用来申报。</b> <button className="link" onClick={() => go(4)}>去对账</button></div>}
      <div className="results">{r.persons.map((p) => <PersonCard key={p.person.id} p={p} label={r.rules.label} />)}</div>

      <section className="card">
        <div className="row head"><h2>myTax 填写表</h2>
          <div className="acts">
            <button onClick={() => download(`填写表-${r.rules.label}.csv`, toCsv(rows), "text/csv")}>导出 CSV</button>
            <button onClick={() => print()}>打印</button>
            <button className="primary" disabled={!wp.docs.length} onClick={() => void evidenceZip(wp, r, files)}>下载凭证包</button>
          </div></div>
        <p>左边是 myTax 里的栏目名，照着填。投资房的金额是整处物业的，myTax 会按产权比例自己算，<b>两个人都填同样的数字</b>。预填的数字和这里不一样时，先查清原因再改。 <Ext href={SOURCES.myTaxRent}>ATO：Rent 怎么填</Ext></p>
        <p className="hint">凭证包里是原始文件，上面有 TFN、账号和地址，别随便发给人。凭证要保存 5 年。{lost > 0 && ` 有 ${lost} 个文件这次没有打开原件，不会进凭证包；把同样的文件再拖进第 2 步就行。`}</p>
        <table className="sheet">
          <thead><tr><th>myTax 栏目</th><th>说明</th><th className="r">填写</th><th>状态</th></tr></thead>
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
        <h2>明年接着用</h2>
        <p>报完之后可以把这份底稿转成下一年的：人、房子、贷款设置和没折完的资产都带过去，不用重填；今年的金额和单据清空。转之前会先存一份今年的进度文件。</p>
        <button disabled={!canRoll(wp) || must.length > 0} onClick={roll}>{nextYear ? `转到 ${nextYear} 财年` : "下一个财年的规则还没有"}</button>
        {canRoll(wp) && must.length > 0 && <p className="hint">还有必须处理的问题：结转的数字要从今年的结果里取，处理完才能转。</p>}
      </section>
      <section className="card"><h2>规则来源</h2>
        <p>{r.rules.label} 的税率和门槛在 2026 年 12 月 15 日对照 ATO 网页核过：<Ext href={SOURCES.rates}>税率</Ext>、<Ext href={SOURCES.medicare}>Medicare levy 减免</Ext>、<Ext href={SOURCES.mls}>医保附加税</Ext>、<Ext href={SOURCES.phi}>私保 rebate</Ext>、<Ext href={SOURCES.help}>学贷还款</Ext>、<Ext href={SOURCES.fito}>海外税抵免上限</Ext>、<Ext href={SOURCES.rental}>投资房费用</Ext>、<Ext href={SOURCES.psi}>PSI</Ext>、<Ext href={SOURCES.losses}>经营亏损</Ext>、<Ext href={SOURCES.smallBusiness}>小企业抵免</Ext>、<Ext href={SOURCES.assets}>设备折旧</Ext>。低收入抵免（LITO）的公式只查到二手资料。</p>
      </section>
    </>
  );
}

function PersonCard({ p, label }: { p: PersonResult; label: string }) {
  const of = (s: string) => sum(p.lines.filter((l) => l.section === s).map((l) => l.amount));
  const rows: [string, number | null][] = [
    ["收入", of("income")], ["投资房净额（自己的份额）", p.rentNet], ["ABN 净收入", p.abn?.counted ?? 0], ["抵扣", -of("deduction")], ["应税收入", p.taxable],
    ["所得税", -p.tax], ["低收入抵免", p.lito], ["小企业抵免", p.smallBusiness], ["Medicare levy", -p.medicare], ["医保附加税（MLS）", -p.mls], ["私保 rebate 调整", p.rebate],
    ["海外税抵免和 franking credit", p.credits], ["学贷还款（HELP 等）", -p.help], ["已预扣税", p.withheld], ["已按季度预缴", p.instalments],
  ];
  return (
    <section className="card">
      <h2>{nameOf(p.person)} <small>{label}</small></h2>
      <p className={`big ${p.outcome < 0 ? "pay" : "refund"}`}>{p.outcome < 0 ? "要补" : "可退"} {money(Math.abs(p.outcome))}</p>
      <table><tbody>{rows.filter(([t, v]) => v || t === "应税收入").map(([t, v]) => <tr key={t} className={t === "应税收入" ? "total" : ""}><th scope="row">{t}</th><td className="r">{v === null ? "还算不了" : money(v)}</td></tr>)}</tbody></table>
      <p className="hint">估算，以 ATO 的 notice of assessment 为准。</p>
    </section>
  );
}
