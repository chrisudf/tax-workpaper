import { strToU8, zipSync } from "fflate";
import { fillingSheet, statusText, toCsv, type Result } from "../engine/index.ts";
import { RULES } from "../engine/rules.ts";
import { inLang, say, tr, type Text } from "../i18n.ts";
import type { Doc, Workpaper } from "../model.ts";
import { readDocument } from "../parsers/index.ts";

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
async function sha256(data: ArrayBuffer): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const NOT_PDF: Text = {
  zh: "不是 PDF，读不了里面的数字。请点“手工录入”照着填，文件会放进凭证包。",
  en: 'This is not a PDF, so its figures cannot be read. Click "Type it in" and copy them across. The file goes into the evidence pack.',
};
const LOCKED: Text = {
  zh: "PDF 有密码。请用浏览器打开后“打印 → 另存为 PDF”，再传没有密码的那份。",
  en: 'This PDF has a password. Open it in your browser, choose "Print → Save as PDF", then upload the copy without a password.',
};
const DAMAGED: Text = { zh: "PDF 打不开，文件可能坏了。请重新下载一份。", en: "This PDF cannot be opened. The file may be damaged. Download it again." };

export async function readFile(file: File): Promise<Doc> {
  const data = await file.arrayBuffer();
  const doc: Doc = { id: crypto.randomUUID(), name: file.name, hash: await sha256(data), pages: 0, parsed: null };
  if (!/\.pdf$/i.test(file.name)) return { ...doc, problem: { ...NOT_PDF } };
  try {
    const { readPdf } = await import("../pdf/browser.ts");
    const pages = await readPdf(new Uint8Array(data));
    // Read once per language: the reason a file could not be used is kept in both. The figures are the same either way.
    const zh = inLang("zh", () => readDocument(pages));
    const en = inLang("en", () => readDocument(pages));
    const problem = zh.problem && en.problem ? { zh: zh.problem, en: en.problem } : undefined;
    return { ...doc, pages: pages.length, ...zh, ...(problem && { problem }) };
  } catch (e) {
    const locked = e instanceof Error && e.name === "PasswordException";
    return { ...doc, problem: { ...(locked ? LOCKED : DAMAGED) } };
  }
}

export const saveProject = (wp: Workpaper) => download(tr(`报税底稿-${RULES[wp.fy].label}.taxwork.json`, `tax-workpaper-${RULES[wp.fy].label}.taxwork.json`), JSON.stringify(wp), "application/json");
export function openProject(text: string): Workpaper {
  const w = JSON.parse(text) as Workpaper;
  const ok = w?.version === 1 && RULES[w.fy] && Array.isArray(w.persons) && w.persons.length > 0 && Array.isArray(w.properties) && Array.isArray(w.docs) && typeof w.loans === "object" && typeof w.settled === "object";
  if (!ok) throw new Error(tr("不是报税底稿的进度文件", "This is not a saved progress file from this tool"));
  // Files saved before notes remembered what they were about: keep the note, but ask again.
  for (const [k, v] of Object.entries(w.settled)) if (typeof v === "string") {
    delete w.settled[k];
    w.settled[k.startsWith("unread:") ? "unread" : k] = { note: v, about: "" };
  }
  return w;
}

const FOLDER: Record<string, Text> = {
  incomeStatement: { zh: "1-收入", en: "1-Income" }, healthStatement: { zh: "2-私人医保", en: "2-Private health insurance" },
  agentStatement: { zh: "3-投资房/中介报表", en: "3-Rental property/Agent statements" }, loanStatement: { zh: "3-投资房/贷款", en: "3-Rental property/Loans" },
  ratesNotice: { zh: "3-投资房/市政费", en: "3-Rental property/Council rates" }, levyNotice: { zh: "3-投资房/物业费", en: "3-Rental property/Body corporate fees" },
  waterBill: { zh: "3-投资房/水费", en: "3-Rental property/Water charges" }, insuranceNotice: { zh: "3-投资房/保险", en: "3-Rental property/Insurance" },
  depreciationSchedule: { zh: "3-投资房/折旧报告", en: "3-Rental property/Depreciation schedule" },
};
export async function evidenceZip(wp: Workpaper, r: Result, files: Map<string, File>): Promise<void> {
  const out: Record<string, Uint8Array> = {
    [tr("填写表.csv", "Filling sheet.csv")]: strToU8(toCsv(fillingSheet(r))),
    [tr("对账记录.txt", "Checks.txt")]: strToU8("﻿" + r.issues.map((i) => `${i.settled ? tr("[已处理]", "[Settled]") : `[${i.level === "fix" ? tr("必须处理", "Must fix") : i.level === "check" ? tr("要确认", "To confirm") : tr("提示", "Note")}]`} ${i.title}\r\n  ${i.detail}${i.settled ? `\r\n  ${tr("处理说明：", "Note: ")}${i.settled}` : ""}`).join("\r\n\r\n")),
  };
  for (const d of wp.docs) {
    const file = files.get(d.hash);
    if (!file) continue;
    const folder = d.parsed ? say(FOLDER[d.parsed.kind]) : tr("9-其他凭证", "9-Other evidence");
    const safe = d.name.replace(/[\\/:*?"<>|]/g, "_");
    let path = `${folder}/${safe}`;
    for (let n = 2; out[path]; n++) path = `${folder}/${n}-${safe}`;
    out[path] = new Uint8Array(await file.arrayBuffer());
  }
  download(tr(`报税凭证-${r.rules.label}.zip`, `tax-evidence-${r.rules.label}.zip`), zipSync(out, { level: 0 }) as Uint8Array<ArrayBuffer>, "application/zip");
}
export { statusText };
