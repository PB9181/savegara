import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildInvoicePdf } from "../src/server/pdf";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("invoice design — clean sections, light SaveGara", () => {
  it("form: numbered sections, aligned line grid, totals box, due preview", () => {
    const ui = read("src/nexus/Invoices.tsx");
    for (const s of ["New vendor invoice", "SaveGara → vendor", "Dates, terms",
      "prices excl. VAT, one line per charge", "Line total", "Total due NPR",
      "Due date (calculated)", "Invoice register", "Record payment received",
      "Credit note / void", "Issue + email PDF to vendor"]) {
      expect(ui).toContain(s);
    }
    const css = read("src/shared/portal.css");
    for (const s of [".pt-inv-section", ".pt-inv-eyebrow", ".pt-inv-line{",
      ".pt-inv-totals", ".pt-inv-stats", "@media(max-width:900px)"]) {
      expect(css).toContain(s);
    }
  });

  it("PDF: designed A4 invoice, not a plain table", () => {
    const pdf = new TextDecoder().decode(buildInvoicePdf({
      documentTitle: "Tax Invoice", number: "SG-INV-2083/84-0001",
      issueDate: "2026-12-27", supplyDate: "2026-12-27", dueDate: "2027-01-26",
      vendorNumber: "SG-V-0001", vendorName: "Thamel Spa and Sauna",
      vendorEmail: "vendor@example.com", vendorAddress: "Thamel, Kathmandu",
      vendorPan: "123456789", reference: "Dec featured", customerReference: "PO-7",
      seller: { legalName: "SaveGara Pvt. Ltd.", address: "Kathmandu, Nepal",
        panVat: "987654321", email: "billing@savegara.com", vatRegistered: true,
        issuedBy: "Silver" },
      lines: [
        { description: "Featured deal — January", quantity: 1, unit: "service",
          unitPrice: "NPR 10,000", discount: "NPR 1,000", vatRate: "13%",
          taxable: "NPR 9,000", vat: "NPR 1,170", total: "NPR 10,170" },
        { description: "Vendor onboarding support", quantity: 2, unit: "hour",
          unitPrice: "NPR 1,500", discount: "NPR 0", vatRate: "13%",
          taxable: "NPR 3,000", vat: "NPR 390", total: "NPR 3,390" },
      ],
      subtotal: "NPR 13,000", discount: "NPR 1,000", taxable: "NPR 12,000",
      vat: "NPR 1,560", total: "NPR 13,560", paid: "NPR 5,000",
      balance: "NPR 8,560", notes: "Thank you.",
      paymentInstructions: "Bank transfer, ref invoice number.",
    }));
    expect(pdf.startsWith("%PDF")).toBe(true);
    for (const s of ["TAX INVOICE", "SG-INV-2083/84-0001", "SELLER", "BILL TO",
      "SG-V-0001", "INVOICE DATE", "DUE DATE", "Description", "TOTAL NPR",
      "BALANCE DUE NPR", "PAYMENT", "ISSUED BY", "SaveGara"]) {
      expect(pdf).toContain(s);
    }
    // Indigo brand + lavender panel fills are drawn as rects
    expect(pdf).toContain("0.267 0.231 0.471 rg");
    expect(pdf).toContain("0.961 0.953 0.980 rg");
    expect(pdf).toContain(" re f");
  });
});
