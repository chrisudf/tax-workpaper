/** Invented people, addresses, accounts and amounts, in the line layout pdf.js produces from the real documents. */
export const incomeStatement = (o: { ready?: boolean; gross?: string } = {}) => [[
  "Income statements", "Name Alex Sample", "TFN 123 456 789", "EXAMPLE PTY LTD (Financial year 2025-26)", "Employer ABN 11 111 111 111",
  o.ready === false ? "Status Year to date" : "Status Tax ready", "Period 01/07/2025 - 30/06/2026", `Total gross amount $${o.gross ?? "100,000.00"}`, "PAYGW amount $22,000.00",
  "Reportable fringe benefits - Taxable employer $2,000.00", "Reportable Employer Super Contribution $0.00",
]];
export const rates = (o: { period?: string; issued?: string; opening?: string; council?: string; net?: string; bill?: string; address?: string } = {}) => [[
  `Property Location ${o.address ?? "12 WATTLE ST"} ${o.bill ?? "5800 1000 0000 001"}`, `Issue Date ${o.issued ?? "1 Jul 2025"}`,
  `Opening Balance ${o.opening ?? "0.00"}`, `Brisbane City Council Rates & Charges ${o.council ?? "450.00"}`, "State Government Charges 50.00",
  `Nett Amount Payable ${o.net ?? "500.00"}`,
], ["Property Location 12 WATTLE ST", `Period: ${o.period ?? "1 Jul 2025 - 30 Sep 2025"}`]];
export const levy = (special = false) => [[
  "NOTICE OF CONTRIBUTIONS", "EXAMPLE GARDENS CTS 12345", "Lot No 7 Unit No 7",
  "Admin Fund - General 01/07/25 to 30/09/25 01/07/2025 600.00 0.00 600.00", "Sink. Fund - General 01/07/25 to 30/09/25 01/07/2025 100.00 0.00 100.00",
  ...(special ? ["Special Levy - Roof 01/07/25 to 30/09/25 01/07/2025 3,000.00 0.00 3,000.00"] : []),
  "ARREARS - PAYABLE NOW 650.00 0.00 650.00", `Totals (Levies include GST) ${special ? "4,350.00 0.00 4,350.00" : "1,350.00 0.00 1,350.00"}`,
]];
export const water = [[
  "Urban Utilities", "Date issued 10/10/2025", "Property Location: 12 WATTLE STREET", "SAMPLEVILLE 4000", "Total due $300.00",
  "Water and Sewerage", "YOUR CHARGES for 09/07/2025 - 06/10/2025", "Your total charges 300.00 - 0.00 $300.00",
]];
export const insurance = (issued = "5 June 2026") => [[issued, "Address: 12 Wattle St, Sampleville QLD 4000", "Annual premium $1,200.00", "Last year's premium* $1,100.00"]];
export const depreciation = [[
  "3. Summary of Entitlements - Diminishing Value Method . . . . 6", "Property Address 12 Wattle Street Sampleville, QLD 4000",
], [
  "3. Summary of Entitlements - Diminishing Value Method",
  "1 1/3/2025 to 30/6/2025 (122 days) 300.00 20.00 320.00 1,000.00 1,320.00 0.00 0.00",
  "2 1/7/2025 to 30/6/2026 900.00 100.00 1,000.00 3,000.00 4,000.00 0.00 0.00",
  "4. Summary of Entitlements - Prime Cost Method",
  "2 1/7/2025 to 30/6/2026 500.00 100.00 600.00 3,000.00 3,600.00 0.00 0.00",
  "5. Something else",
  "2 1/7/2025 to 30/6/2026 1.00 1.00 2.00 3.00 5.00 0.00 0.00",
]];
export const agentSummary = [[
  "Income & Expenditure Summary", "Date 1/07/2025 to 30/06/2026", "Residential Properties", "12 Wattle Street, Sampleville, QLD 4000",
  "Property Income", "Residential Rent $0.00 $30,000.00 $30,000.00", "$0.00 $30,000.00 $30,000.00",
  "Property Expenses", "Cleaning $100.00 $0.00 $100.00", "+ GST $10.00 $0.00 $10.00", "Residential Management Fee $1,500.00 $0.00 $1,500.00", "+ GST $150.00 $0.00 $150.00",
  "Water Rates $800.00 $200.00 $600.00", "$2,560.00 $200.00 $2,360.00", "PROPERTY BALANCE: $27,640.00", "Owner Payments", "Withdrawal $27,640.00 $0.00 $27,640.00",
]];
export const agentLedger = [[
  "Owner statement", "Transactions in date range. 01-07-2025 - 30-06-2026", "Summary of transactions", "(OWN1) U7 / 9 Banksia Pl, Sampleville, QLD 4000",
  "04-07-25 R1001 55 Rent Paid 04-07-2025 - 10-07-2025 500.00 0.00 500.00 0.00 500.00",
  "05-07-25 P2001 Payment to Owner 400.00 0.00 0.00 400.00 100.00",
  "06-07-25 P2002 Fix leaking tap 100.00 10.00 0.00 110.00 -10.00",
  "07-07-25 R1002 55 TENANT WATER USAGE PAYMENT 40.00 0.00 40.00 0.00 30.00",
  "08-07-25 P2003 Install 5 electric smoke alarms 400.00 40.00 0.00 440.00 0.00",
  "09-07-25 P2004 URBAN UTILITIES 120.00 0.00 0.00 120.00 0.00",
  "Total Receipts 540.00", "Less Expenses -550.00", "Less Payments made on behalf of owner -120.00",
  "Less Commission on rental receipts %6.0 (Inc GST) -33.00", "Less Commission & Management -33.00",
]];
/** The ledger with more expense rows, each [label, amount paid]; `expenses` is the new "Less Expenses" total. */
export const agentLedgerWith = (rows: [string, string][], expenses: string) => [agentLedger[0].flatMap((l) =>
  l.startsWith("Total Receipts") ? [...rows.map(([label, paid], i) => `10-07-25 P30${i} ${label} ${paid} 0.00 0.00 ${paid} 0.00`), l] : [l.startsWith("Less Expenses") ? `Less Expenses -${expenses}` : l])];
export const stGeorge = [[
  "St.George Bank", "Loan Acct Number S411 1112223 00", "BSB/Acct ID No. 114-911 111222300", "Statement Start Date 01/07/2025", "Statement End Date 30/11/2025",
  "300,000.00 + $2,000.00 + 350.00 - 302,350.00 = 0.00",
  "01 Jul 2025 Opening Balance 300,000.00", "Interest Rate 5.500% PA",
  "01 Aug 2025 INTEREST 1,500.00 301,500.00", "02 Aug 2025 REPAYMT A/C TFR 2,000.00 299,500.00",
  "20 Nov 2025 DISCHARGE INT 500.00 300,000.00", "20 Nov 2025 LOAN DISCHARGE FEE 350.00 300,350.00", "20 Nov 2025 LOAN REPAYMENT 300,350.00 0.00",
]];
/** The same loan with $50,000 taken out on 10 September under a name that does not say "redraw". */
export const stGeorgeWithdrawal = [[
  ...stGeorge[0].slice(0, 5), "300,000.00 + $2,000.00 + 50,350.00 - 352,350.00 = 0.00", ...stGeorge[0].slice(6, 10),
  "10 Sep 2025 INTERNET WITHDRAWAL 50,000.00 349,500.00",
  "20 Nov 2025 DISCHARGE INT 500.00 350,000.00", "20 Nov 2025 LOAN DISCHARGE FEE 350.00 350,350.00", "20 Nov 2025 LOAN REPAYMENT 350,350.00 0.00",
]];
export const anz = [[
  "ANZ HOME LOAN STATEMENT", "Account number 1234-56789", "09 DECEMBER 2025 TO 09 FEBRUARY 2026", "Opening balance -$200,000.00", "Closing balance $0.00", "Total interest -$1,700.00",
  "09 DEC INT RATE ON BORROWINGS 5.97% blank blank",
  "20 DEC INTEREST 900.00 blank 200,900.00DR", "20 JAN INTEREST 800.00 blank 201,700.00DR", "05 FEB TRANSFER blank 201,700.00 0.00", "05 FEB LOAN CLOSED blank blank",
  "Yearly summary Financial year ending 30/06/2025 ($) Financial year from 01/07/2025 ($)", "Interest paid on borrowings 8,000.00 6,000.00", "Services charges posted 2,000.00",
]];
export const boc = (o: { from?: string; to?: string; rows?: string[] } = {}) => [[
  "Bank of China(Australia)Limited", "STATEMENT OF LOAN ACCOUNT/中国银行贷款明细单", "Account No./账号:100000000000001",
  `From(YYYYMMDD)/起始日期:${o.from ?? "20260201"}`, `To(YYYYMMDD)/截止日期:${o.to ?? "20260228"}`, "个人贷款 AUD 250,000.00 5.23",
  ...(o.rows ?? ["260218 260218 0066 0.00 -1,000.00 -0.05 -250,000.00", "260219 260219 0018 500.00 1,000.00 0.05 -249,500.00"]),
]];
export const health = [[
  "Private Health Insurance Statement 1 July 2025 to 30 June 2026", "Mx Alex Sample", "B ABC C 12345 J $1,000 K $200 L 30", "B ABC C 12345 J $400 K $80 L 31",
  "Number of days this policy provided private patient hospital cover A 365",
]];
