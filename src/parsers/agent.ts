import type { AgentLine, AgentStatement, RentalCategory } from "../model.ts";
import { tr } from "../i18n.ts";
import { auDate, cents, sum } from "../util.ts";
import { AMT, need } from "./find.ts";

const CATEGORY: [RegExp, RentalCategory][] = [
  [/land tax/i, "landTax"],
  [/water|urban utilities|sewer/i, "water"],
  [/advert|marketing/i, "advertising"],
  [/letting|lease renewal|renewal fee|management|commission|administration|admin fee|inspection/i, "agentFees"],
  [/clean/i, "cleaning"],
  [/garden|lawn|mowing/i, "gardening"],
  [/pest|termite/i, "pest"],
  [/insurance/i, "insurance"],
  [/council|rates/i, "councilRates"],
  [/body corp|strata|levy|levies/i, "bodyCorporate"],
  [/tribunal|legal|qcat/i, "legal"],
  [/postage|petties|sundry|electricity|gas (bill|account|usage|supply)|bank (fee|charge)|compliance|safety check/i, "sundry"],
  [/repair|\bfix|leak|unblock|blocked|plumb|electrician|handyman|maintenance|locksmith|glaz|service call|call ?out/i, "repairs"],
];
const known = (label: string) => CATEGORY.find(([re]) => re.test(label))?.[1];
/** Most rows that match nothing are tradespeople's jobs, so repairs is the guess; the engine asks about it. */
export const categorise = (label: string): RentalCategory => known(label) ?? "repairs";
/** Words that suggest a new or replacement asset instead of a repair. */
const looksCapital = (label: string) =>
  /\binstall|\bnew\b|\bsupply\b|air ?con|hot water (system|unit)|dishwasher|\boven\b|carpet|blinds|renovat|replace\w* (the )?(fence|roof|kitchen|bathroom)/i.test(label);

const expense = (label: string, amount: number, date?: string): AgentLine => {
  const category = categorise(label);
  const capital = category === "repairs" && looksCapital(label);
  return { label, amount, category, ...(date && { date }), ...(capital && { capital }), ...(!capital && !known(label) && { guessed: true }) };
};
const isIncome = (l: AgentLine) => l.category === "rent" || l.category === "otherRent";

/** The lines must add up to the totals the agent printed. Otherwise a row was missed and the file is refused. */
function proven(s: AgentStatement): AgentStatement {
  const income = sum(s.lines.filter(isIncome).map((l) => l.amount));
  const spent = sum(s.lines.filter((l) => !isIncome(l)).map((l) => l.amount));
  if (income !== s.printedIncome || spent !== s.printedExpense) throw new Error(tr("逐行相加和报表合计对不上", "The rows do not add up to the totals printed on the statement"));
  return s;
}

/** "Income & Expenditure Summary" layout: debit, credit and total columns, with GST on its own row. */
export function parseAgentSummary(pages: string[][]): AgentStatement {
  const all = pages.flat();
  const period = all.join("\n").match(/Date (\d{1,2}\/\d{2}\/\d{4}) to (\d{1,2}\/\d{2}\/\d{4})/);
  if (!period) throw new Error(tr("找不到报表期间", "Could not find the statement period"));
  if (all.filter((l) => l === "Property Income").length !== 1) throw new Error(tr("一份报表里有多处物业，请让中介按物业分开出", "This statement covers more than one property. Ask the agent for one statement per property"));
  const start = all.indexOf("Residential Properties");
  const row = new RegExp(`^(.*?) ?(${AMT}) (${AMT}) (${AMT})$`);
  const lines: AgentLine[] = [];
  let mode: "in" | "out" | null = null;
  let printedIncome = 0;
  let printedExpense = 0;
  for (const l of all.slice(start)) {
    if (/^(Property|Owner) Income$/.test(l)) mode = "in";
    else if (/^(Property|Owner) Expenses$/.test(l)) mode = "out";
    else if (/^(PROPERTY BALANCE|Ownership Summary|Owner Payments|Owner Contributions|CLOSING BALANCE)/.test(l)) mode = null;
    const m = mode && l.match(row);
    if (!m) continue;
    const [debit, credit] = [cents(m[2]), cents(m[3])];
    if (!m[1]) {
      // Subtotal row of the block.
      printedIncome += mode === "in" ? credit - debit : credit;
      printedExpense += mode === "in" ? 0 : debit;
    } else if (/^\+ GST$/.test(m[1])) {
      const last = lines.at(-1);
      if (!last || (mode === "out" && credit)) throw new Error(tr("GST 行的位置看不懂", "A GST row is not where it is expected"));
      last.amount += mode === "in" ? credit - debit : debit;
    } else if (mode === "in") {
      lines.push({ label: m[1], amount: credit - debit, category: /rent/i.test(m[1]) ? "rent" : "otherRent" });
    } else {
      // A credit against an expense is money the tenant paid back: income, not a smaller expense.
      // The suffix is saved in the workpaper, so it is always this one; the page translates it when it shows the line.
      if (credit) lines.push({ label: `${m[1]}（租客补偿）`, amount: credit, category: "otherRent" });
      if (debit) lines.push(expense(m[1], debit));
    }
  }
  return proven({
    kind: "agentStatement", address: all[start + 1] ?? "", period: { from: auDate(period[1]), to: auDate(period[2]) },
    lines, printedIncome, printedExpense,
  });
}

/** Ledger layout: one dated row per transaction, and the management fee only in the closing summary. */
export function parseAgentLedger(pages: string[][]): AgentStatement {
  const all = pages.flat();
  const t = all.join("\n");
  const period = t.match(/date range\. (\d{2}-\d{2}-\d{4}) - (\d{2}-\d{2}-\d{4})/);
  if (!period) throw new Error(tr("找不到报表期间", "Could not find the statement period"));
  const heads = all.filter((l) => /^\(\w+\) .*\d{4}$/.test(l));
  if (new Set(heads).size !== 1) throw new Error(tr("一份报表里有多处物业，请让中介按物业分开出", "This statement covers more than one property. Ask the agent for one statement per property"));
  const row = new RegExp(`^(\\d{2}-\\d{2}-\\d{2}) (\\S+) (.+?) (${AMT}) (${AMT}) (${AMT}) (${AMT}) (${AMT})$`);
  const lines: AgentLine[] = [];
  for (const l of all) {
    const m = l.match(row);
    if (!m) continue;
    // Ledger rows carry the lease number between the reference and the description.
    const label = m[3].replace(/^\d{1,4} (?=[A-Za-z])/, "");
    const [incoming, outgoing] = [cents(m[6]), cents(m[7])];
    if (/^Payment to Owner/i.test(label)) continue;
    if (incoming) lines.push({ date: auDate(m[1]), label, amount: incoming, category: /^rent/i.test(label) ? "rent" : "otherRent" });
    else lines.push(expense(label, outgoing, auDate(m[1])));
  }
  for (const m of t.matchAll(/Less ((?:Commission|Management fee|Marketing) on rental receipts \S+) \(Inc GST\) -([\d,.]+)/g))
    if (cents(m[2])) lines.push(expense(m[1], cents(m[2])));
  const num = (re: RegExp, what: string) => cents(need(t, re, what));
  return proven({
    kind: "agentStatement", address: heads[0].replace(/^\(\w+\) /, ""), period: { from: auDate(period[1]), to: auDate(period[2]) }, lines,
    printedIncome: num(/^Total Receipts ([\d,.]+)/m, "Total Receipts"),
    printedExpense:
      num(/^Less Expenses -([\d,.]+)/m, "Expenses") +
      num(/^Less Payments made on behalf of owner -([\d,.]+)/m, tr("代付款", "Payments made on behalf of owner")) +
      num(/Less Commission & Management -([\d,.]+)/, tr("管理费", "Commission & Management")),
  });
}
