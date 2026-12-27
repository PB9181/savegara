# SaveGara invoicing — Nepal implementation + Sweden requirements

Date checked: 27 Dec 2026. General information, not tax/legal advice.
Confirm with a Nepal accountant/IRD and Swedish accountant/Skatteverket
before relying on either system for statutory filing.

## Nepal — implemented in Nexus → Invoices

- Vendor selected by permanent registry number + name (e.g. `SG-V-0001`).
- Draft → issued invoice with fiscal-year sequence, e.g.
  `SG-INV-2083/84-0001`; credit notes use `SG-CN-2083/84-0001`.
  Nepal fiscal year starts Shrawan 1 (approx. 16 July AD). The code uses
  16 July as the rollover approximation — confirm the exact BS date each
  year with the accountant before issuing around the boundary.
- Lines: description/category, quantity, unit, unit price excl. VAT,
  discount before VAT, VAT rate, taxable amount, VAT amount, line total.
- Standard Nepal VAT is **13%**, shown separately. Only a VAT-registered
  seller may issue a tax invoice/charge VAT. If SaveGara has PAN only,
  leave **VAT-registered off**: invoices then charge 0% and are not called
  Tax Invoice.
- Seller snapshot on every invoice: legal name, registered address,
  PAN/VAT, registration, email/phone, issued-by, bank/eSewa/Khalti/FonePay
  payment details. Enter real details once in Nexus → Settings → Company
  profile; Money → Invoices shows the central summary and links there.
  The same profile feeds Plus payment details, footer, support and vendor
  communication. Bank/wallet details are not in the public footer.
- Buyer snapshot: vendor number/name/email/address/PAN where recorded.
- Invoice/supply/due dates, payment terms, our reference, vendor
  reference/PO, notes, amount in words (NPR, lakh/crore style).
- Instant A4 PDF, email to vendor with PDF attached via Resend, in-app
  vendor notification, vendor can list/download own issued invoices.
- CRM receivables register: search/status filters, invoiced/VAT/received/
  outstanding/overdue/credited totals, CSV export.
- Payments received: partial/full, method, transaction reference, date;
  status becomes partially paid/paid; overdue is derived from due date.
- Issued invoices cannot be edited. Corrections: linked credit note
  (partial/full, reason, VAT reversal) or void only when unpaid/uncredited.
- Audit entries for profile, issue, send, payment, credit note and void.

### Still to confirm in Nepal before live statutory use

1. Legal entity name, registered address, PAN, VAT registration status.
2. Whether IRD computerised billing permission, e-billing format/QR,
   CBMS reporting, printed-copy count, or sector rules apply at SaveGara's
   turnover/model.
3. Exact BS invoice date requirement and fiscal-year boundary handling.
4. Retention period and accountant's preferred chart-of-accounts/export.
5. Whether vendor charges are taxable services, commission, advertising,
   subscription, or another category, and any TDS/withholding treatment.

## Sweden — what the uploaded Fewa/Rara invoice shows

Inspected `FAK-2026-0010` and the invoicing screenshot. The Swedish invoice
already contains the core structure SaveGara copied conceptually:

- Seller name/address, organisationsnummer, momsregistreringsnummer
  (VAT number, `SE` + org number + `01`), “Godkänd för F-skatt”.
- Buyer name/email, invoice date/number, customer number (Kundnr),
  references/order number, payment terms, due date, late interest.
- Lines with quantity/unit/unit price, VAT rate per line, line amount.
- VAT specification grouped by rate (food 12%, alcohol 25% on that
  invoice), totals excl./incl. VAT, Bankgiro + payment reference,
  amount to pay, deposit/remaining-balance message, footer contact/payment/
  company details.

### Swedish invoice requirements checklist

- Sequential unique invoice number; issue date; supply/delivery date if
  different.
- Seller and buyer full names/addresses; seller VAT number; buyer VAT
  number for reverse-charge/intra-EU cases.
- Quantity/nature of goods or extent/nature of services; unit price excl.
  VAT; discounts; taxable amount per VAT rate; VAT rate and VAT amount
  (VAT amount in SEK).
- Swedish VAT rates generally: 25% standard, 12% reduced
  (restaurant/hotel etc.), 6% reduced (books/passenger transport/culture
  etc.), 0%/exempt only where rules allow. Rates/categories change —
  check current Skatteverket guidance, including temporary food-rate rules.
- State **“Godkänd för F-skatt”** if approved for F-tax.
- Aktiebolag invoices should show company name, registered-office town
  (säte) and organisationsnummer.
- Payment details normally Bankgiro/Plusgiro/IBAN + OCR/payment reference,
  due date/terms and late-interest terms if charged.
- Simplified invoice only within the small-amount threshold/rules.
- Public-sector invoices in Sweden must be e-invoices (Peppol BIS Billing).
- Keep accounting records for the statutory retention period (generally
  seven years after the financial year-end) and ensure issued invoices are
  reproducible/immutable; correct with credit invoice (kreditfaktura).
- For the Sweden app, add per-line VAT rates (25/12/6/0), VAT summary by
  rate, öresavrundning (rounding) where used, deposit/partial payments,
  Bankgiro/OCR reference, F-skatt flag, org/VAT numbers, customer register
  with Kundnr, credit invoices, reminders/late interest, SIE/accounting
  export and Peppol if public-sector customers are targeted.

Sources checked 27 Dec 2026 (secondary summaries; verify official text):
Nepal VAT bill format guides summarising VAT Act 2052/VAT Rules 2053;
Swedish invoice guides summarising mervärdesskattelagen and Skatteverket
practice. Official sources to confirm: ird.gov.np and skatteverket.se.
