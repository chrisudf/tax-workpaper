import type { Parsed } from "../model.ts";
import { parseAgentLedger, parseAgentSummary } from "./agent.ts";
import { parseAnz, parseBoc, parseStGeorge } from "./loans.ts";
import { parseDepreciation, parseHealth, parseIncomeStatement, parseInsurance, parseLevy, parseRates, parseWater } from "./notices.ts";

/** Tax file numbers are removed before anything else sees the text. */
export const maskTfn = (line: string) =>
  line.replace(/\b(TFN|Tax file number)\b(\D{0,12})\d{3}\s?\d{3}\s?\d{2,3}\b/gi, "$1$2*** *** ***");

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

const UNKNOWN = "还不认识这种单据。需要的话请手动填写金额，原件会放进凭证包。";
export interface ReadResult { parsed: Parsed | null; problem?: string; unknown?: boolean }

export function readDocument(pages: string[][]): ReadResult {
  const masked = pages.map((p) => p.map(maskTfn));
  const text = masked.flat().join("\n");
  if (text.trim().length < 40) return { parsed: null, problem: "这个 PDF 没有文字层，多半是扫描件或截图，读不出内容。请手动填写。" };
  const hit = READERS.find(([re]) => re.test(text));
  if (!hit) return { parsed: null, unknown: true, problem: UNKNOWN };
  try {
    return { parsed: hit[1](masked) };
  } catch (e) {
    return { parsed: null, problem: `认出了单据类型，但数字没读全（${e instanceof Error ? e.message : e}）。请手动填写。` };
  }
}
