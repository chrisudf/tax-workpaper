import type { OtherKind, RentalCategory, WorkItem } from "../model.ts";

/** English names follow the ATO rental worksheet, in its order. */
export const RENTAL: Record<RentalCategory, { en: string; zh: string; income?: boolean }> = {
  rent: { en: "Rental income", zh: "租金收入", income: true },
  otherRent: { en: "Other rental related income", zh: "其他租赁收入（租客付的水费、押金扣款、保险赔款等）", income: true },
  advertising: { en: "Advertising for tenants", zh: "招租广告" },
  bodyCorporate: { en: "Body corporate fees and charges", zh: "物业费（body corporate）" },
  borrowing: { en: "Borrowing expenses", zh: "借款费用" },
  cleaning: { en: "Cleaning", zh: "清洁" },
  councilRates: { en: "Council rates", zh: "市政费" },
  declineInValue: { en: "Deductions for decline in value", zh: "设备折旧（Div 40）" },
  gardening: { en: "Gardening/lawn mowing", zh: "园艺、割草" },
  insurance: { en: "Insurance", zh: "房屋/房东保险" },
  interest: { en: "Interest on loans", zh: "贷款利息" },
  landTax: { en: "Land tax/State charges", zh: "土地税" },
  legal: { en: "Legal expenses", zh: "法律费用" },
  pest: { en: "Pest control", zh: "除虫" },
  agentFees: { en: "Property agent fees/commission", zh: "中介费" },
  repairs: { en: "Repairs and maintenance", zh: "维修保养" },
  capitalWorks: { en: "Capital works deductions", zh: "建筑折旧（Div 43）" },
  stationery: { en: "Stationery, telephone and postage", zh: "文具、电话、邮费" },
  water: { en: "Water charges", zh: "水费" },
  sundry: { en: "Sundry rental expenses", zh: "其他" },
};
export const RENTAL_ORDER = Object.keys(RENTAL) as RentalCategory[];

export const WORK: Record<WorkItem["kind"], { zh: string; en: string; field: string }> = {
  wfh: { zh: "在家办公（固定费率）", en: "Working from home (fixed rate)", field: "Other work-related expenses" },
  phoneInternet: { zh: "电话、网费", en: "Phone and internet", field: "Other work-related expenses" },
  stationery: { zh: "文具、墨盒、电费等", en: "Stationery, printer ink, electricity and similar", field: "Other work-related expenses" },
  equipment: { zh: "电脑、桌椅等设备", en: "Computers, desks, chairs and other equipment", field: "Other work-related expenses" },
  laundry: { zh: "工服和洗衣", en: "Work clothing and laundry", field: "Work-related clothing, laundry and dry-cleaning expenses" },
  selfEducation: { zh: "和现职相关的学习费用", en: "Study related to your current job", field: "Work-related self-education expenses" },
  car: { zh: "工作用车（不含上下班通勤）", en: "Car used for work (not travel between home and work)", field: "Work-related car expenses" },
  union: { zh: "工会费、专业会员费", en: "Union and professional membership fees", field: "Other work-related expenses" },
  other: { zh: "其他工作支出", en: "Other work expenses", field: "Other work-related expenses" },
};

/** effect: what the amount does to the return. withheld: where tax the payer took out goes, for income that can have it.
 *  fieldEn: only where `field` is not a plain myTax name and holds Chinese. */
export const OTHER: Record<OtherKind, { zh: string; en: string; field: string; fieldEn?: string; effect: "income" | "deduction" | "credit"; withheld?: string }> = {
  interest: { zh: "银行利息", en: "Bank interest", field: "Interest – Gross interest", effect: "income", withheld: "Interest – TFN amounts withheld" },
  dividendsUnfranked: { zh: "股息（未完税部分）", en: "Dividends (unfranked amount)", field: "Dividends – Unfranked amount", effect: "income", withheld: "Dividends – TFN amounts withheld" },
  dividendsFranked: { zh: "股息（已完税部分）", en: "Dividends (franked amount)", field: "Dividends – Franked amount", effect: "income" },
  frankingCredits: { zh: "Franking credit", en: "Franking credit", field: "Dividends – Franking credit", effect: "income" },
  foreignIncome: { zh: "海外收入（税前，扣掉相关费用后的净额）", en: "Foreign income (before tax, net of related expenses)", field: "Other net foreign source income", effect: "income" },
  foreignTax: { zh: "海外已缴税", en: "Foreign tax paid", field: "Foreign income tax offset – Offset amount", effect: "credit" },
  capitalGain: { zh: "净资本利得（亏损抵扣和 50% 折扣之后）", en: "Net capital gain (after losses and the 50% discount)", field: "Net capital gain", effect: "income" },
  ess: { zh: "员工股票（ESS）折扣", en: "Employee share scheme (ESS) discount", field: "Employee share schemes – Total assessable discount amount", effect: "income" },
  parentalLeave: { zh: "政府带薪育儿假（Parental Leave Pay）", en: "Government Parental Leave Pay", field: "Salary, wages, allowances, tips, bonuses etc", effect: "income", withheld: "Salary, wages, allowances, tips, bonuses etc – Tax withheld" },
  govAllowance: { zh: "政府津贴（JobSeeker、Youth Allowance、Austudy 等）", en: "Government allowances (JobSeeker, Youth Allowance, Austudy and similar)", field: "Australian Government payments such as JobSeeker, Youth Allowance and Austudy", effect: "income", withheld: "Australian Government payments such as JobSeeker, Youth Allowance and Austudy – Tax withheld" },
  govPension: { zh: "政府养老金、照顾者补助（应税的）", en: "Government pensions and carer payments (taxable)", field: "Australian Government payments such as pensions and carer payments", effect: "income", withheld: "Australian Government payments such as pensions and carer payments – Tax withheld" },
  otherIncome: { zh: "其他应税收入", en: "Other taxable income", field: "Other income", effect: "income", withheld: "Other income – Tax withheld" },
  superDeduction: { zh: "个人税前补 super", en: "Personal super contributions claimed as a deduction", field: "Personal superannuation contributions", effect: "deduction" },
  donations: { zh: "捐款（DGR 机构）", en: "Donations (to DGR organisations)", field: "Gifts or donations", effect: "deduction" },
  taxAffairs: { zh: "上一年付的报税费", en: "Tax return fees paid during the income year", field: "Cost of managing tax affairs – Other expenses", effect: "deduction" },
  debtDeductions: { zh: "投资股票的贷款利息", en: "Interest on loans used to buy shares", field: "海外股票：Other deductions – Debt deductions；澳股：Dividend deductions", fieldEn: "Foreign shares: Other deductions – Debt deductions; Australian shares: Dividend deductions", effect: "deduction" },
  incomeProtection: { zh: "收入保障险保费", en: "Income protection insurance premiums", field: "Other deductions", effect: "deduction" },
  otherDeduction: { zh: "其他抵扣", en: "Other deductions", field: "Other deductions", effect: "deduction" },
};
