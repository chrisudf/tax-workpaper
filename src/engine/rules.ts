import type { Text } from "../i18n.ts";
import type { Period } from "../model.ts";

/** Every number here was read from the linked ATO page on 15 Dec 2026, unless the comment says otherwise. */
export interface YearRules {
  fy: number; label: string; period: Period;
  brackets: { over: number; rate: number }[];
  medicareLower: number;
  tiers: { single: [number, number, number]; family: [number, number, number] };
  /** Rebate % by tier (base to 3), for premiums paid before and from 1 April. */
  phi: Record<"under65" | "65to69" | "70plus", { before: number[]; after: number[] | null }>;
  /** Cents per hour. null = the ATO has not published it. */
  wfhRate: number | null;
  /** Cents per km for a car, up to 5,000 km. */
  centsPerKm: number;
  /** Cents. Business assets that cost less are written off at once; also the low-pool limit. */
  assetLimit: number;
  /** Cents. Most of a passenger car's cost that can be depreciated. */
  carLimit: number;
  /** Cents. 0 = does not exist in that year. */
  standardDeduction: number;
  /** Study loan repayments, in dollars of repayment income: nothing up to `min`, 15% from there to `upper`, 17% above. */
  help: { min: number; upper: number };
  /** Figures that stand in for something the ATO has not published yet. */
  provisional: Text[];
}

const ATO = "https://www.ato.gov.au/individuals-and-families";
export const SOURCES = {
  rates: "https://www.ato.gov.au/tax-rates-and-codes/tax-rates-australian-residents",
  medicare: `${ATO}/medicare-and-private-health-insurance/medicare-levy/medicare-levy-reduction/medicare-levy-reduction-for-low-income-earners`,
  mls: `${ATO}/medicare-and-private-health-insurance/medicare-levy-surcharge/medicare-levy-surcharge-income-thresholds-and-rates`,
  fito: "https://www.ato.gov.au/forms-and-instructions/foreign-income-tax-offset-rules-guide-2026/calculate-your-fito-or-offset-limit",
  /** Who is exempt, including a spouse whose own income is $28,011 or less. */
  mlsExempt: "https://www.ato.gov.au/forms-and-instructions/individual-tax-return-2026-instructions/medicare-levy-questions-m1-m2-individual-tax-return-2026/m2-medicare-levy-surcharge-2026",
  phi: `${ATO}/medicare-and-private-health-insurance/private-health-insurance-rebate/income-thresholds-and-rates-for-the-private-health-insurance-rebate`,
  /** The $700 / $37,500 / $45,000 / $66,667 scale itself was confirmed from secondary sources only. */
  lito: `${ATO}/income-deductions-offsets-and-records/tax-offsets/low-income-tax-offset`,
  help: "https://www.ato.gov.au/tax-rates-and-codes/study-and-training-support-loans-rates-and-repayment-thresholds",
  wfh: `${ATO}/income-deductions-offsets-and-records/deductions-you-can-claim/work-related-deductions/working-from-home-expenses/fixed-rate-method`,
  standard: `${ATO}/income-deductions-offsets-and-records/deductions-you-can-claim/work-related-deductions/standard-deduction-for-work-related-expenses`,
  rental: "https://www.ato.gov.au/forms-and-instructions/rental-properties-2026/rental-expenses",
  psi: "https://www.ato.gov.au/businesses-and-organisations/income-deductions-and-concessions/personal-services-income/working-out-if-the-psi-rules-apply/work-out-if-the-psi-rules-apply-to-you",
  results: "https://www.ato.gov.au/businesses-and-organisations/income-deductions-and-concessions/personal-services-income/working-out-if-the-psi-rules-apply/results-test",
  psiTests: "https://www.ato.gov.au/businesses-and-organisations/income-deductions-and-concessions/personal-services-income/working-out-if-the-psi-rules-apply/self-assessing-as-a-psb",
  psiDeductions: "https://www.ato.gov.au/businesses-and-organisations/income-deductions-and-concessions/personal-services-income/what-to-do-when-the-psi-rules-apply/claiming-deductions-when-receiving-psi",
  gst: "https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst/registering-for-gst",
  losses: "https://www.ato.gov.au/businesses-and-organisations/income-deductions-and-concessions/losses/non-commercial-losses/offset-or-defer-the-loss-individuals-or-sole-traders",
  smallBusiness: "https://www.ato.gov.au/businesses-and-organisations/income-deductions-and-concessions/income-and-deductions-for-business/concessions-offsets-and-rebates/small-business-income-tax-offset",
  assets: "https://www.ato.gov.au/businesses-and-organisations/income-deductions-and-concessions/depreciation-and-capital-expenses-and-allowances/simpler-depreciation-for-small-business/instant-asset-write-off",
  myTaxRent: `${ATO}/your-tax-return/instructions-to-complete-your-tax-return/mytax-instructions/2026/income/australian-income-or-losses-from-investments-or-property/rent`,
} as const;

export const RULES: Record<number, YearRules> = {
  2026: {
    fy: 2026, label: "2025–26", period: { from: "2025-07-01", to: "2026-06-30" },
    brackets: [{ over: 18_200, rate: 0.16 }, { over: 45_000, rate: 0.3 }, { over: 135_000, rate: 0.37 }, { over: 190_000, rate: 0.45 }],
    medicareLower: 28_011,
    tiers: { single: [101_000, 118_000, 158_000], family: [202_000, 236_000, 316_000] },
    phi: {
      under65: { before: [24.288, 16.192, 8.095, 0], after: [24.118, 16.079, 8.038, 0] },
      "65to69": { before: [28.337, 20.24, 12.143, 0], after: [28.139, 20.098, 12.058, 0] },
      "70plus": { before: [32.385, 24.288, 16.192, 0], after: [32.158, 24.118, 16.079, 0] },
    },
    wfhRate: 70, centsPerKm: 88, assetLimit: 20_000_00, carLimit: 69_674_00, standardDeduction: 0, help: { min: 67_000, upper: 125_000 }, provisional: [],
  },
  2027: {
    fy: 2027, label: "2026–27", period: { from: "2026-07-01", to: "2027-06-30" },
    brackets: [{ over: 18_200, rate: 0.15 }, { over: 45_000, rate: 0.3 }, { over: 135_000, rate: 0.37 }, { over: 190_000, rate: 0.45 }],
    medicareLower: 28_011,
    tiers: { single: [105_000, 123_000, 164_000], family: [210_000, 246_000, 328_000] },
    phi: {
      under65: { before: [24.118, 16.079, 8.038, 0], after: null },
      "65to69": { before: [28.139, 20.098, 12.058, 0], after: null },
      "70plus": { before: [32.158, 24.118, 16.079, 0], after: null },
    },
    wfhRate: null, centsPerKm: 91, assetLimit: 20_000_00, carLimit: 69_883_00, standardDeduction: 1_000_00, help: { min: 69_528, upper: 129_717 },
    provisional: [
      { zh: "Medicare levy 低收入门槛暂用 2025–26 的数字", en: "the Medicare levy low-income thresholds use the 2025–26 figures for now" },
      { zh: "WFH 固定费率 ATO 还没公布", en: "the ATO has not published the working-from-home fixed rate" },
      { zh: "2027 年 4 月 1 日后的私保 rebate 比例还没公布", en: "the private health insurance rebate percentages from 1 April 2027 are not published" },
    ],
  },
};
export const fyOf = (d: string) => +d.slice(0, 4) + (d.slice(5) >= "07-01" ? 1 : 0);
