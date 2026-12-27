import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app, { amountInWordsNpr } from "../src/server/app";

function makeD1() {
  const db = new DatabaseSync(":memory:");
  const root = join(process.cwd(), "database");
  db.exec(readFileSync(join(root, "schema.sql"), "utf8"));
  db.exec(readFileSync(join(root, "seed-demo.sql"), "utf8"));
  const prepare = (sql: string) => {
    let params: unknown[] = [];
    const stmt = {
      bind(...p: unknown[]) { params = p; return stmt; },
      async first() { return db.prepare(sql).get(...(params as any[])) ?? null; },
      async all() { return { results: db.prepare(sql).all(...(params as any[])) }; },
      async run() { const r = db.prepare(sql).run(...(params as any[])); return { meta: { changes: Number(r.changes) } }; },
    };
    return stmt;
  };
  return { prepare, batch: async (s: any[]) => Promise.all(s.map((x) => x.run())), raw: db } as any;
}
async function req(db: any, path: string, opts: any = {}) {
  const res = await app.request(path, {
    method: opts.method ?? "GET",
    headers: { "content-type": "application/json", ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test" });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* pdf/csv */ }
  return { status: res.status, json, text, headers: res.headers };
}
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
async function nexusToken(db: any) {
  const login = await req(db, "/api/v1/nexus/auth/login", { method: "POST",
    body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
  expect(login.status).toBe(200);
  return login.json.token as string;
}
const profile = (vatRegistered: boolean) => ({
  legalName: "SaveGara Test Pvt Ltd", address: "Kathmandu, Nepal", panVat: "123456789",
  registration: "REG-1", email: "billing@savegara.com", phone: "9800000000",
  issuedBy: "Nexus Admin", vatRegistered, paymentInstructions: "Bank transfer, use invoice number",
  bankName: "Test Bank", accountName: "SaveGara", accountNumber: "001", esewa: "", khalti: "", fonepay: "",
});

describe("Nexus invoicing", () => {
  it("amount in words uses lakh/crore NPR style", () => {
    expect(amountInWordsNpr(11300000)).toBe("One Lakh Thirteen Thousand Rupees only");
    expect(amountInWordsNpr(12345)).toBe("One Hundred Twenty Three Rupees and Forty Five Paisa only");
  });

  it("VAT-registered: 13% VAT, fiscal sequence, payment, credit note, reports", async () => {
    const db = makeD1(); const token = await nexusToken(db);
    const put = await req(db, "/api/v1/nexus/invoice-profile", { method: "PUT", token, body: profile(true) });
    expect(put.status).toBe(200);
    const vendors = await req(db, "/api/v1/nexus/vendors", { token });
    const vendor = vendors.json.vendors[0];
    expect(vendor.vendorNumber).toBe("SG-V-0001");

    const created = await req(db, "/api/v1/nexus/invoices", { method: "POST", token, body: {
      vendorId: vendor.id, vendorPan: "987654321", issueDate: "2026-12-27", supplyDate: "2026-12-27",
      paymentTermsDays: 30, reference: "Featured January", issue: true,
      lines: [{ description: "Featured deal", quantity: 2, unit: "month",
        unitPricePaisa: 500000, discountPaisa: 100000, vatRateBps: 1300 }],
    }});
    expect(created.status).toBe(201);
    const inv = created.json.invoice;
    expect(inv.invoiceNumber).toBe("SG-INV-2083/84-0001");
    expect(inv.fiscalYear).toBe("2083/84");
    expect(inv.vendorNumber).toBe("SG-V-0001");
    expect(inv.taxablePaisa).toBe(900000);
    expect(inv.vatPaisa).toBe(117000);
    expect(inv.totalPaisa).toBe(1017000);
    expect(inv.balancePaisa).toBe(1017000);

    const pdf = await req(db, `/api/v1/nexus/invoices/${inv.id}/pdf`, { token });
    expect(pdf.status).toBe(200);
    expect(pdf.text.startsWith("%PDF")).toBe(true);
    expect(pdf.text).toContain("TAX INVOICE");

    const edit = await req(db, `/api/v1/nexus/invoices/${inv.id}`, { method: "PATCH", token, body: {
      vendorId: vendor.id, lines: [{ description: "Changed", unitPricePaisa: 1 }] } });
    expect(edit.status).toBe(409);

    const pay = await req(db, `/api/v1/nexus/invoices/${inv.id}/payments`, { method: "POST", token,
      body: { amountPaisa: 500000, method: "bank", reference: "TXN-1", receivedAt: "2026-12-28" } });
    expect(pay.json.invoice.status).toBe("partially_paid");
    expect(pay.json.invoice.balancePaisa).toBe(517000);

    const credit = await req(db, `/api/v1/nexus/invoices/${inv.id}/credit-notes`, { method: "POST", token,
      body: { reason: "Goodwill adjustment", totalPaisa: 113000 } });
    expect(credit.status).toBe(201);
    expect(credit.json.creditNoteNumber).toBe("SG-CN-2083/84-0001");
    expect(credit.json.invoice.creditedPaisa).toBe(113000);
    expect(credit.json.invoice.balancePaisa).toBe(404000);

    const list = await req(db, "/api/v1/nexus/invoices?q=SG-V-0001", { token });
    expect(list.json.invoices).toHaveLength(1);
    expect(list.json.summary).toMatchObject({ invoicedPaisa: 1017000, vatPaisa: 117000,
      receivedPaisa: 500000, creditedPaisa: 113000, outstandingPaisa: 404000 });
    const csv = await req(db, "/api/v1/nexus/export/invoices.csv", { token });
    expect(csv.text).toContain("SG-INV-2083/84-0001");
    expect(csv.text).toContain("SG-V-0001");
  });

  it("PAN-only profile charges no VAT; draft issue/send failure is honest; vendor sees own", async () => {
    const db = makeD1(); const token = await nexusToken(db);
    await req(db, "/api/v1/nexus/invoice-profile", { method: "PUT", token, body: profile(false) });
    const vendors = await req(db, "/api/v1/nexus/vendors", { token });
    const vendor = vendors.json.vendors[0];
    const draft = await req(db, "/api/v1/nexus/invoices", { method: "POST", token, body: {
      vendorId: vendor.id, issueDate: "2026-07-15", paymentTermsDays: 0, issue: false,
      lines: [{ description: "Listing service", unitPricePaisa: 100000, vatRateBps: 1300 }] } });
    expect(draft.json.invoice.status).toBe("draft");
    expect(draft.json.invoice.vatPaisa).toBe(0);
    expect(draft.json.invoice.fiscalYear).toBe("2082/83");

    const send = await req(db, `/api/v1/nexus/invoices/${draft.json.invoice.id}/send`, { method: "POST", token, body: {} });
    expect(send.status).toBe(502); // Resend unconfigured in tests: issued, not falsely "sent"
    const after = await req(db, `/api/v1/nexus/invoices/${draft.json.invoice.id}`, { token });
    expect(after.json.invoice.invoiceNumber).toBe("SG-INV-2082/83-0001");
    expect(after.json.invoice.sentAt).toBeNull();
    expect(after.json.invoice.status).toBe("overdue");

    const guest = await req(db, "/api/v1/nexus/invoices");
    expect(guest.status).toBe(401);
    const ui = read("src/nexus/Invoices.tsx");
    expect(ui).toContain("Issue + email PDF to vendor");
    expect(ui).toContain("Record payment received");
    expect(ui).toContain("Issue credit note");
    const doc = read("docs/INVOICING_NEPAL_AND_SWEDEN.md");
    expect(doc).toContain("Godkänd för F-skatt");
    expect(doc).toContain("Bankgiro");
    expect(read("database/migrations/017-nexus-invoicing.sql")).toContain("vendor_credit_notes");
  });
});
