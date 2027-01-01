# Annual Finnish Tax Regulation Update Playbook

Repeatable checklist for adding a new tax year (for example `2028`) to **Toiminimi Flow** every October/November after Finnish authorities publish next-year decisions.

Because all statutory rates, VAT schedules, source links, and highlight text live in a single deeply frozen registry ([`services/taxYears.ts`](../services/taxYears.ts)), adding a new year normally requires editing **only one code file** plus updating docs.

---

## 1. Verify Primary Authority Sources

Never copy figures from third-party blogs without confirming against the responsible Finnish authority in both English and Finnish:

| Domain | Authority | What to verify |
| --- | --- | --- |
| Entrepreneur deduction (*yrittäjävähennys*), mileage (*kilometrikorvaus*), per diems, meal allowance, reduced late-payment interest (*huojennettu viivästyskorko*) | Finnish Tax Administration (*Verohallinto*) - `vero.fi` | Next-year decisions (published Oct-Nov) |
| VAT rates (*ALV*) & filing/exemption thresholds | Verohallinto / Finlex (*Arvonlisäverolaki*) | General & reduced rates, 20 000 EUR exemption, 30 000 EUR / 100 000 EUR thresholds |
| Formula workspace deduction (*työhuonevähennys*) | Verohallinto - `vero.fi` | Tier 1/2/3 amounts & eligibility for *liikkeen- ja ammatinharjoittajat* |
| YEL minimum & base rate | Finnish Centre for Pensions (*ETK*) / *Työeläke.fi* - `etk.fi`, `tyoelake.fi` | Minimum confirmed income, uniform rate, 22 % new-entrepreneur discount |
| YEL unemployment threshold | *Kela* / *Yrittäjäkassa* - `kela.fi` | Minimum YEL income for earnings-related unemployment coverage |
| Public holidays & deadline shifts | `finlex.fi` / Bank of Finland | Confirm no new national banking holiday was enacted |

---

## 2. Add the New Year Entry in `services/taxYears.ts`

1. If VAT rates changed for the new year, create a new frozen array (for example `VAT_RATES_2028_PLUS`) keeping the previous array untouched so historical invoices keep their exact legal VAT options.
2. Copy the latest verified entry in `RAW_TAX_YEARS` (for example `2027`) under the new key (`2028`).
3. Update:
   - `year: 2028`, `effectiveFromYear: 2028`
   - `status: 'verified'` (or `'provisional'` while awaiting final parliamentary enactment)
   - `verifiedAt: 'YYYY-MM-DD'`
   - Changed numeric values inside `rates`
   - `vatRates` and `defaultVatRate`
   - Concise, plain-English `highlights` summary (follow New-User-First rules, no em-dashes)
   - `workspaceStatuteNote` and `sources` URLs
4. Leave older years (`2025`, `2026`, `2027`) untouched so prior closed tax returns remain reproducible.

No UI component edits are required: `TaxYearSwitcher`, `Dashboard`, `TaxCenter`, `DeductionsView`, `InvoiceForm`, `ExpenseForm`, and `SalesSettlementModal` all read directly from `TAX_YEARS`.

---

## 3. Update Documentation

- Update the headline year range and statutory summary tables in [`docs/FINNISH_TAX_ENGINE.md`](FINNISH_TAX_ENGINE.md).
- Confirm zero real personal data or unverified claims appear in tracked docs or tests.

---

## 4. Verify & Ship

Run all gates sequentially (each must exit `0`):

```powershell
npm test
npm run lint
npm run build
.\scripts\check-leaks.ps1
```

The registry invariant test in `services/__tests__/taxYears.test.ts` automatically verifies:
- Every year entry has positive finite rates, a unique descending VAT schedule with one `isStandard` rate, non-empty highlights, `verifiedAt` ISO date, and `https://` source URLs.
- The current calendar year is present and `verified` in `TAX_YEARS`.
- Unpublished future years fall back transparently with `status: 'fallback'`.

---

## How Unpublished Future Years Behave Automatically

If a user switches to or enters a year not yet present in `TAX_YEARS` (for example `2028` on January 1 before verification):
- `resolveTaxYearConfig(2028)` returns the latest verified year's rules with `status: 'fallback'` and `effectiveFromYear: 2027`.
- `Dashboard` and `TaxCenter` automatically display a clear, plain-English notice explaining that `2028` rates are not published yet and `2027` rates are shown as an estimate.
