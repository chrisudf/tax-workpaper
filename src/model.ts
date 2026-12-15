import { tr, type Text } from "./i18n.ts";
/** All money is integer cents. All dates are ISO yyyy-mm-dd strings, so string comparison orders them. */
export type Cents = number;
export type ISODate = string;

/** verified = read from a document; estimate = typed in or assumed; review = read, but needs a decision. */
export type Status = "verified" | "estimate" | "review";

export type RentalCategory =
  | "rent" | "otherRent"
  | "advertising" | "bodyCorporate" | "borrowing" | "cleaning" | "councilRates" | "declineInValue"
  | "gardening" | "insurance" | "interest" | "landTax" | "legal" | "pest" | "agentFees" | "repairs"
  | "capitalWorks" | "stationery" | "water" | "sundry";

export interface Period { from: ISODate; to: ISODate }

export interface IncomeStatement {
  kind: "incomeStatement"; payer: string; name: string; period: Period; ready: boolean;
  gross: Cents; withheld: Cents; rfb: Cents; resc: Cents;
  /** The part of rfb that came from employers exempt from FBT (s 57A): myTax asks for the two apart. */
  rfbExempt?: Cents;
}
export interface RatesNotice {
  kind: "ratesNotice"; address: string; period: Period; issued: ISODate; bill: string;
  opening: Cents; net: Cents;
}
export interface LevyNotice {
  kind: "levyNotice"; scheme: string; unit: string; period: Period; levies: Cents; arrears: Cents; total: Cents;
  /** One-off levies, kept apart because capital ones are not deductible at once. */
  special: Cents;
}
export interface WaterBill {
  kind: "waterBill"; address: string; period: Period; issued: ISODate; current: Cents; total: Cents;
}
export interface AgentLine {
  date?: ISODate; label: string; category: RentalCategory; amount: Cents; capital?: boolean;
  /** No known word in the label: the category is repairs only because most such rows are. */
  guessed?: boolean;
}
export interface AgentStatement {
  kind: "agentStatement"; address: string; period: Period; lines: AgentLine[];
  /** Totals printed on the statement, used to prove that every line was read. */
  printedIncome: Cents; printedExpense: Cents;
}
export type LoanTxnType = "interest" | "fee" | "drawdown" | "repayment" | "other";
export interface LoanTxn { date: ISODate; type: LoanTxnType; amount: Cents; desc: string }
export interface LoanStatement {
  kind: "loanStatement"; lender: string; account: string; period: Period;
  opening: Cents; closing: Cents; txns: LoanTxn[];
  /** Interest for an income year as printed by the bank, up to the statement's end date. Key = FY end year. */
  statedInterest: Record<number, Cents>;
  /** Service charges as printed by the bank; usually loan set-up costs in the drawdown year. */
  statedCharges: Record<number, Cents>;
  rate?: number;
}
export interface InsuranceNotice {
  kind: "insuranceNotice"; address: string; issued: ISODate; annual: Cents; lastYear: Cents;
}
export interface DepreciationSchedule {
  kind: "depreciationSchedule"; address: string;
  /** `from` = the first day the row covers, which is later than 1 July in the year the report starts. */
  rows: { method: "DV" | "PC"; fy: number; from?: ISODate; div40: Cents; div43: Cents }[];
}
export interface HealthStatement {
  kind: "healthStatement"; name: string; fy: number; hospitalDays: number;
  lines: { insurer: string; premium: Cents; rebate: Cents; code: number }[];
}
export type Parsed =
  | IncomeStatement | RatesNotice | LevyNotice | WaterBill | AgentStatement | LoanStatement
  | InsuranceNotice | DepreciationSchedule | HealthStatement;

/** What the user typed about a document no parser could read. `amount` is the bill, or the interest charged in the period. */
export interface TypedEntry {
  kind: "ratesNotice" | "levyNotice" | "waterBill" | "loanStatement";
  from: ISODate; to: ISODate; amount: Cents;
  /** Water only: the day the bill was issued, when it is not the last day of the period. */
  issued?: ISODate;
  /** Loans only. */
  lender?: string; account?: string; opening?: Cents; closing?: Cents;
}
export interface Doc {
  id: string; name: string; hash: string; pages: number;
  parsed: Parsed | null;
  /** `parsed` was built from this, not read from the file. */
  typed?: TypedEntry;
  /** Why the file could not be used, in the user's words: in both languages, or one string in files saved before there were two. */
  problem?: string | Text;
  /** No parser recognises this kind of document. */
  unknown?: boolean;
  propertyId?: string; personId?: string;
}

export interface WorkItem {
  id: string;
  kind: "wfh" | "phoneInternet" | "stationery" | "equipment" | "laundry" | "selfEducation" | "car" | "union" | "other";
  note: string; amount: Cents; hours?: number; date?: ISODate; lifeYears?: number; workPct: number;
}
export type OtherKind =
  | "interest" | "dividendsUnfranked" | "dividendsFranked" | "frankingCredits" | "foreignIncome" | "foreignTax"
  | "capitalGain" | "ess" | "superDeduction" | "donations" | "taxAffairs" | "debtDeductions" | "incomeProtection"
  | "otherIncome" | "otherDeduction" | "parentalLeave" | "govAllowance" | "govPension";
export interface OtherItem {
  id: string; kind: OtherKind; note: string; amount: Cents; status: Status;
  /** Tax the payer already took out, for the kinds of income that can have it. */
  withheld?: Cents;
}

export interface AbnIncome {
  id: string; client: string;
  /** Before any tax was withheld, as invoiced. */
  amount: Cents; gst: boolean;
  /** More than half of the contract pays for the person's own skill and labour. undefined = not answered. */
  psi?: boolean;
  via: "invoice" | "labourHire" | "voluntary" | "noAbn"; withheld: Cents;
}
export type AbnExpenseKind =
  | "materials" | "contractor" | "wages" | "superStaff" | "associatePrincipal" | "associateSupport" | "rentPremises"
  | "homeOccupancy" | "homeHours" | "homeRunning" | "carKm" | "carLogbook" | "asset" | "assetCar" | "repairs" | "interest"
  | "insurance" | "accounting" | "other";
export interface AbnExpense {
  id: string; kind: AbnExpenseKind; note: string; amount: Cents; gst: boolean; businessPct: number;
  hours?: number; km?: number;
  /** Assets: the day it was first used. */
  date?: ISODate;
  /** Only asked when PSI under the rules and other business income are both present. */
  part?: "psi" | "business";
}
/** One sole-trader activity. Yes/no questions stay undefined until answered. */
export interface Abn {
  activity: string; gstRegistered?: boolean;
  income: AbnIncome[]; expenses: AbnExpense[];
  results?: boolean; determination?: boolean; unrelated?: boolean; employment?: boolean; premises?: boolean;
  poolOpening: Cents; priorLoss: Cents; instalments: Cents;
  lossTest?: "profit" | "property" | "assets" | "none";
}

export interface Person {
  id: string; name: string;
  /** Used when there is no readable income statement. */
  manualSalary?: { gross: Cents; withheld: Cents; rfb: Cents; resc: Cents };
  ageBand: "under65" | "65to69" | "70plus";
  /** undefined = not answered */
  hospitalAllYear?: boolean;
  hasAbnIncome?: boolean; hasHelp?: boolean; fullyRemote?: boolean;
  /** What is still owed on the study loan. A repayment never exceeds it. */
  helpDebt?: Cents;
  abn?: Abn;
  work: WorkItem[]; other: OtherItem[];
}
export interface ManualLine { id: string; category: RentalCategory; amount: Cents; status: Status; note: string }
export type AssetChoice = "repair" | "immediate" | "pool" | "life" | "capitalWorks" | "exclude";
/** An asset or building work that started in an earlier year: typed in, or carried over when the year was rolled forward. */
export interface CarriedAsset { id: string; label: string; cost: Cents; date?: ISODate; choice: "pool" | "life" | "capitalWorks"; lifeYears?: number }
export interface Property {
  id: string; name: string; address: string; strata: boolean;
  /** First and last day the property was rented or genuinely available for rent. */
  availableFrom?: ISODate; availableTo?: ISODate; weeksRented?: number;
  /** The rest of the income year: "private" = held but not let (lived in, left empty, renovated); "notOwned" = not bought yet, or sold. */
  partYear?: "private" | "notOwned";
  /** Person id -> ownership %. */
  shares: Record<string, number>;
  depreciationMethod: "DV" | "PC";
  manual: ManualLine[];
  /** key = doc id + ":" + line index */
  assetChoices: Record<string, AssetChoice>;
  /** Same key. The category the user picked for an agent's row whose label was not recognised. */
  lineCategory?: Record<string, RentalCategory>;
  /** Same key. What a treatment needs beyond the choice: the day the asset started, when the statement has no dates, and its effective life. */
  assetDetails?: Record<string, { date?: ISODate; lifeYears?: number }>;
  carried?: CarriedAsset[];
}
export interface LoanSetup {
  purpose: "unset" | "property" | "private" | "shares";
  propertyId?: string; deductiblePct: number;
  borrowing?: { total: Cents; start: ISODate; termYears: number; claimed: Cents };
  borrowingNone?: boolean;
  /** Where the money went when this loan was drawn for more than the one it replaced. */
  topUpUse?: "works" | "debt" | "mixed" | "other" | "savings" | "private";
}
export interface Workpaper {
  version: 1; fy: number; dependants: number;
  persons: Person[]; properties: Property[]; docs: Doc[];
  loans: Record<string, LoanSetup>;
  /** Issue key -> why the user let it pass, and the exact wording they let pass. New facts change the wording and reopen it. */
  settled: Record<string, { note: string; about: string }>;
}

export const newPerson = (id: string, name: string): Person => ({ id, name, ageBand: "under65", work: [], other: [] });
export const newAbn = (): Abn => ({ activity: "", income: [], expenses: [], poolOpening: 0, priorLoss: 0, instalments: 0 });
/** What to call someone who has not typed a name yet. */
export const nameOf = (p: Person) => p.name || (p.id === "p2" ? tr("配偶", "Spouse") : tr("本人", "You"));
export const newProperty = (id: string, persons: Person[]): Property => ({
  id, name: "", address: "", strata: false, depreciationMethod: "DV", manual: [], assetChoices: {},
  // Who owns what is on the title. With two people there is no safe guess, so it starts empty and must be filled in.
  shares: Object.fromEntries(persons.map((p) => [p.id, persons.length === 1 ? 100 : 0])),
});
export const newWorkpaper = (): Workpaper => ({
  version: 1, fy: 2026, dependants: 0, persons: [newPerson("p1", "")], properties: [], docs: [], loans: {}, settled: {},
});
export const loanKey = (s: { lender: string; account: string }) => `${s.lender} ${s.account}`;
