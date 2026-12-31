# Finnish Tax Engine & Verohallinto Compliance (2026)
## Project: Toiminimi Flow

---

## 1. Regulatory Framework

Toiminimi Flow is tailored for Finnish individual sole proprietors (*toiminimi / ammatin- ja liikkeenharjoittaja*) operating under:
1. **The Accounting Act (*Kirjanpitolaki 1336/1997*)**: Chapter 7 permits natural persons to maintain single-entry cash-basis bookkeeping (*maksuperusteinen yhdenkertainen kirjanpito*).
2. **The Business Tax Act (*Laki elinkeinotulon verottamisesta / EVL 360/1968*)**: Governs taxable business turnover, deductible expenses, and depreciation.
3. **The Value Added Tax Act (*Arvonlisäverolaki / AVL 1501/1993*)**: Governs sales tax collection, deductible input VAT, and filing thresholds.
4. **Verohallinto 2026 Decisions**: Annual statutory allowances for travel expenses and home office deductions.
5. **Self-Employed Persons' Pensions Act (*Yrittäjän eläkelaki / YEL 1272/2006*)**: Governs statutory pension, social security insurance, and Kela unemployment thresholds.

All statutory constants and calculation methods are codified in [`services/veroTaxEngine.ts`](../services/veroTaxEngine.ts).

---

## 2. Business Tax Return Form 5 (Lomake 5) Mapping

The Form 5 engine translates all invoices, card settlements, expenses, and travel logs into official OmaVero fields:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                    VERO FORM 5 (LOMAKE 5) CALCULATION ENGINE                │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
     ┌─────────────────────────────────┴─────────────────────────────────┐
     ▼                                                                   ▼
[NET SALES & INCOME]                                            [DEDUCTIBLE EXPENSES]
Net sales (ALV 0 %): Invoices + Settlements                     Materials and supplies
Grants and subsidies (Starttiraha - ALV 0 %)                    Other deductible expenses & fees
                                                                Additional deductions (Travel + Workspace)
     │                                                                   │
     └─────────────────────────────────┬─────────────────────────────────┘
                                       ▼
                     [BUSINESS INCOME BEFORE DEDUCTION]
                Total Income - Total Direct & Additional Deductions
                                       │
                                       ▼
             [AUTOMATIC 5 % ENTREPRENEUR DEDUCTION (YRITTÄJÄVÄHENNYS)]
              Calculated automatically by Vero (not entered manually)
                                       │
                                       ▼
                        [TAXABLE BUSINESS INCOME]
                    95 % of positive business income
```

### Form 5 Section Specification
> [!NOTE]
> The official Finnish Tax Administration Form 5 (*3049*) uses named sections rather than corporate 3-digit box codes. Internal software codes (`300`, `340`, `350`, `374`, `378`) are shown only as legacy bookkeeping references. **Entrepreneur deduction (*yrittäjävähennys*)** is calculated automatically by Vero and is not entered manually on Form 5.

| Form 5 Section (EN) | Official Finnish Label | Engine Source | Note |
| :--- | :--- | :--- | :--- |
| **Net sales** | *Liikevaihto* | Net invoice items + Net POS settlements | Reported net of VAT (ALV 0 %). |
| **Grants and subsidies** | *Saadut tuet ja avustukset* | `ExpenseCategory.GRANT` | Start-up grant (*starttiraha*) / public subsidies. ALV 0 %, taxable business income. |
| **Materials and supplies** | *Aineet ja tarvikkeet* | `ExpenseCategory.MATERIALS` | Physical goods and supplies used in trade. |
| **Other deductible expenses** | *Muut vähennyskelpoiset kulut* | Software, Phone, Internet, YEL, Marketing, Travel, Bank/POS fees | All general deductible business overhead. |
| **Additional deductions** | *Lisävähennykset* | Driver's log (*ajopäiväkirja*) + Workspace deduction (*työhuonevähennys*) | Temporary business trips & workspace deductions. |
| **Entrepreneur deduction** | *Yrittäjävähennys* | `businessResult * 0.05` | **5 % deduction** calculated automatically by Vero on positive business income. |

---

## 3. Cash-Basis vs Accrual Income Modes (*Maksuperusteinen vs Suoriteperusteinen*)

Under the Finnish Accounting Act (*Kirjanpitolaki 1336/1997*, Ch. 7, § 2), sole traders keeping single-entry books are legally entitled to calculate income on a **cash basis** (*maksuperusteinen*):
- **Cash-basis (`paid_only`)**: Revenue is recognized only when customer funds actually reach the business bank account. Unpaid invoices are tracked separately as receivables and excluded from immediate tax reserves.
- **Accrual-basis (`all_issued`)**: All issued invoices are recognized as turnover regardless of payment status.

Toiminimi Flow supports both modes seamlessly with real-time recalculation in [`veroTaxEngine.calculateLedgerSummary`](../services/veroTaxEngine.ts).

---

## 4. Value Added Tax (ALV) Engine

Finland operates with updated VAT statutes:

| Rate | Statutory Category | Engine Configuration |
| :--- | :--- | :--- |
| **25.5 %** | General VAT rate (*yleinen verokanta*, since 1.9.2024) | IT services, consulting, general goods, SaaS, professional trade. |
| **13.5 %** | Reduced VAT rate (*alennettu verokanta*, since 1.1.2026) | Groceries, restaurant meals, books, passenger transport, accommodation. |
| **10.0 %** | Reduced VAT rate (*alennettu verokanta*) | Newspapers and subscribed periodicals. |
| **0.0 %** | Zero rate / Tax-exempt | EU B2B reverse charge (*käännetty verovelvollisuus*), exports, start-up grant (*starttiraha*). |

- **VAT Exemption Threshold**: Annual turnover under **€20,000 / year** qualifies for small business VAT exemption.
- **VAT Return Filing Deadlines**:
  - Annual: February 28 of following year (for turnover < €30,000).
  - Quarterly: 12th of the second month after quarter end (May 12, Aug 12, Nov 12, Feb 12).
  - Monthly: 12th of the second month.

---

## 5. Additional Deductions (Form 5 - *Lisävähennykset*)

### Kilometre Allowance & Driver's Log (*Kilometrikorvaus / Ajopäiväkirja*)
- When using a private car for business trips (client visits, deliveries):
  - **2026 Base Rate**: **€0.55 / km** (2025: €0.59 / km).
  - **Passenger Allowance**: **+€0.04 / km** per additional business-related passenger.
  - **Trailer Allowance**: **+€0.09 / km** when towing heavy equipment/trailer.
- Commuting between home and a permanent primary office is personal travel (claimed on personal tax return, not Form 5). Trips from a home office directly to client locations or project sites are 100% deductible business trips!

### Workspace Deduction (*Työhuonevähennys*)
> [!IMPORTANT]
> **2026 Legal Statute Preservation**: While wage earners (*palkansaajat*) can no longer claim the formula workspace deduction as of 1.1.2026, **self-employed business operators (*liikkeen- ja ammatinharjoittajat*) retain the right to claim formula workspace deductions on Form 5**.

- **Tier 1 (€980 / year)**: Working remotely from home more than 50% of working days.
- **Tier 2 (€490 / year)**: Working remotely from home 25% to 50% of working days.
- **Tier 3 (€245 / year)**: Occasional or part-time remote work (up to 1 day per week).

---

## 6. Self-Employed Pension Insurance (YEL 2026)

- **Mandatory YEL Threshold (2026)**: Confirmed work income exceeding **€9,423.09 / year** (~€785.26 / month) for entrepreneurial activities exceeding 4 months.
- **Unemployment Security Threshold (2026)**: Confirmed work income exceeding **€15,481 / year** for Yrittäjäkassa / Kela earnings-related coverage.
- **Statutory Contribution Rates**:
  - Base rate: **24.4%** for ages 18–52 and 63–69 (or **25.9%** for ages 53–62).
  - First-time entrepreneurs receive a **22% statutory discount** for the initial 48 months (effective base rate ~**19.03%**).
- **Tax Deductibility**: 100% deductible as an operating expense on Form 5 (Other deductible expenses) or individual tax return (Form 1A).

---

## 7. The "Toiminimi Tax Safe" Formula

Sole traders pay individual income tax via advance bank installments (**Prepayments / *Ennakkovero***) rather than per-invoice withholding.

To protect entrepreneurs from back taxes (*jäännösvero*), the Tax Safe calculates the exact cash buffer to hold in reserve:

$$\text{Net Operating Profit} = \text{Total Net Inflows} - \text{Total Direct Net Expenses}$$

$$\text{Business Result} = \max(0, \text{Net Operating Profit} - \text{Additional Deductions})$$

$$\text{Taxable Business Income} = \text{Business Result} \times 0.95 \quad \text{(after 5\% Entrepreneur Deduction)}$$

$$\text{Estimated Prepayments} = \text{Taxable Business Income} \times \left(\frac{\text{Personal Tax Rate}}{100}\right)$$

$$\text{Total Tax Safe Reserve} = \max(0, \text{VAT Payable}) + \text{Estimated Prepayments}$$

$$\mathbf{Safe\ to\ Withdraw} = \max(0, \text{Actual Gross Cash Inflows} - \text{Direct Expenses} - \text{Total Tax Safe Reserve})$$

This single metric helps sole traders estimate how much money can be transferred to personal accounts as private withdrawals (*yksityisotot*).

---

## 8. Finnish Localization & Vero Terminology Guidelines

### A. Number, Currency & Temporal Standards (SFS 4175)
To comply with the Finnish national standard **SFS 4175** and Finnish Tax Administration filing rules:
1. **Numbers**: Space as thousands separator, comma as decimal (`18 255,00`).
2. **Currency**: Trailing symbol separated by non-breaking space (`18 255,00\u00A0€`).
3. **Dates**: Day-month-year separated by dots with no leading zeroes (`23.10.2026`).
4. **Times**: 24-hour clock separated by a period (`klo 18.45` or `18.45`).
5. **MyTax Clipboard Compatibility**: When copying calculated numbers to clipboard for OmaVero (Form 5 sections), the clipboard string must format decimals with a comma `,` (e.g. `2450,00`), ensuring OmaVero form inputs accept the pasted figure without syntax rejection.
6. **Payment Reference Grouping**: Domestic Finnish *viitenumero* uses 5-digit blocks right-to-left (`12345 67890`); ISO 11649 `RF` Creditor References use 4-character blocks (`RF18 5390 0754 7034`).

### B. The English + Vero Finnish Hybrid Convention
All user interface copy uses English for global accessibility, while retaining exact Finnish legal and tax terms in parentheses or badges. This ensures users can correlate any value directly to their official OmaVero submission documents. See [`docs/DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md) for the complete terminology alignment table.

### C. Invoicing & SEPA Payment Standards (`services/paymentCodeService.ts`)
- **Statutory Invoice Breakdown (Value Added Tax Act / *AVL* § 209 e)**: Each line item displays quantity with unit, net unit price (*à-hinta alv 0 %*), net total, VAT rate, and gross total, supported by a per-rate VAT summary. Per-item `vatIncluded` toggles default to `false` (prices exclude VAT) on new items while preserving `true` for legacy items without the flag.
- **EU SEPA QR Code (EPC069-12 v3.1)**: Rendered offline as crisp vector rectangles in both React (`<svg>`) and `jsPDF` (`doc.rect()`). Control characters are stripped to prevent line injection, payloads stay within 331 UTF-8 bytes without splitting multi-byte characters (`ä`, `ö`, `å`), and only valid ISO 11649 `RF` references occupy structured Line 10 (domestic *viitenumero* maps to unstructured Line 11).
- **EU Verification of Payee (VoP)**: Bank accounts support an optional `accountHolderName` (falling back to business name) propagated to EPC QR Line 6 and the PDF payment slip so payer banks match the registered account holder name.
- **Finnish Bank Bar Code (*Pankkiviivakoodi*, Finanssiala ry)**: Generated **only for `FI` IBANs** (strictly omitted for non-`FI` IBANs such as `LT` or `BE`). Uses ISO/IEC 15417 **Code-128C** encoding for the 54-digit Version 4 (domestic *viitenumero*) or Version 5 (`RF`) virtual bar code (*virtuaaliviivakoodi*). PDF output targets **105 mm** bar length (spec: `70–105 mm`), **12 mm** height (spec: `10.0–12.7 mm`), **>= 20 mm** left/right quiet zones centered on A4, and a `3.5 mm` gap to the human-readable 54-digit line (spec: `<= 5.0 mm`). Screen preview enforces `>= 1 px` per module with `20`-module quiet zones.
- **Synthetic Test Identifiers**: Use only mathematically valid synthetic placeholders in docs and automated tests (`FI21 1234 5600 0007 85`, `LT12 1000 0111 0100 1000`, `1234567-8`, `RF18 5390 0754 7034`).
