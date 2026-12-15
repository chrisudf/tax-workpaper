import { tr } from "../i18n.ts";
import type { Parsed } from "../model.ts";
import { parseAgentLedger, parseAgentSummary } from "./agent.ts";
import { parseAnz, parseBoc, parseStGeorge } from "./loans.ts";
import { parseDepreciation, parseHealth, parseIncomeStatement, parseInsurance, parseLevy, parseRates, parseWater } from "./notices.ts";

const NINE = /(?<![\d.,/-])(?<!\d )\d{3} ?\d{3} ?\d{2,3}(?![\d.,/-]*\d)/g;
const isTfn = (s: string) => {
  const d = s.replace(/ /g, "");
  return d.length === 9 && [1, 4, 3, 7, 5, 8, 6, 9, 10].reduce((sum, w, i) => sum + w * +d[i], 0) % 11 === 0;
};
const LABELLED = /\b(TFN|Tax file number)(?![a-z])(\D{0,12})\d{3}[\s-]?\d{3}[\s-]?\d{2,3}\b/gi;
const OTHER_NUMBER = /\b(acct|account|loan|bsb|policy|invoice|reference|crn)\b/i;
/** Tax file numbers are removed before anything else sees the text. A label covers its own line and the two after it, because
 *  forms print the number in the next cell. Elsewhere a spaced number is masked when it passes the TFN check digit. Off the
 *  label's own line, a line about an account or a policy is left alone: those numbers identify the loan. */
export function maskTfn(lines: string[]): string[] {
  let near = 0;
  return lines.map((line) => {
    const label = /\bTFN(?![a-z])|tax file number/i.test(line);
    near = label ? 2 : near - 1;
    if (label) return line.replace(LABELLED, "$1$2*** *** ***").replace(NINE, "*** *** ***");
    if (OTHER_NUMBER.test(line)) return line;
    return line.replace(NINE, (m) => (near >= 0 ? m.includes(" ") || isTfn(m) : m.includes(" ") && isTfn(m)) ? "*** *** ***" : m);
  });
}

const READERS: [RegExp, (pages: string[][]) => Parsed][] = [
  [/Income statements[\s\S]*Employer ABN/, parseIncomeStatement],
  [/Private Health Insurance Statement/, parseHealth],
  [/Summary of Entitlements - Diminishing Value/, parseDepreciation],
  [/Nett Amount Payable[\s\S]*Brisbane City Council Rates & Charges|Brisbane City Council Rates & Charges[\s\S]*Nett Amount Payable/, parseRates],
  [/NOTICE OF CONTRIBUTIONS/, parseLevy],
  [/Urban Utilities[\s\S]*Water and Sewerage/, parseWater],
  [/Income & Expenditure Summary[\s\S]*Residential Properties/, parseAgentSummary],
  [/owner statement[\s\S]*Summary of transactions/i, parseAgentLedger],
  [/St\.George Bank[\s\S]*Loan Acct Number/, parseStGeorge],
  [/ANZ (?:SUPPLEMENTARY|HOME) LOAN STATEMENT/, parseAnz],
  [/Bank of China[\s\S]*STATEMENT OF LOAN ACCOUNT/, parseBoc],
  [/Annual premium[\s\S]*Last year's premium/, parseInsurance],
];

const unknown = () => tr("还不认识这种单据。市政费、物业费、水费、贷款对账单可以点“手工录入”照着填；别的请在核对那一步的手动行里填金额。原件会放进凭证包。",
  'This kind of document is not recognised yet. For council rates, body corporate fees, water charges and loan statements, click "Type it in" and copy the figures across. For anything else, add the amount as a manual row in the "Properties and loans" step. The original goes into the evidence pack.');
export interface ReadResult { parsed: Parsed | null; problem?: string; unknown?: boolean }

export function readDocument(pages: string[][]): ReadResult {
  const masked = pages.map(maskTfn);
  const text = masked.flat().join("\n");
  if (text.trim().length < 40) return { parsed: null, problem: tr("这个 PDF 没有文字层，多半是扫描件或截图，读不出内容。请手动填写。", "This PDF has no text layer. It is probably a scan or a screenshot, so nothing can be read from it. Type the figures in instead.") };
  const hit = READERS.find(([re]) => re.test(text));
  if (!hit) return { parsed: null, unknown: true, problem: unknown() };
  try {
    return { parsed: hit[1](masked) };
  } catch (e) {
    const why = e instanceof Error ? e.message : e;
    return { parsed: null, problem: tr(`认出了单据类型，但数字没读全（${why}）。请手动填写。`, `The type of document was recognised, but not every figure could be read (${why}). Type the figures in instead.`) };
  }
}
