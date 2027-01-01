import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";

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
  return { prepare, batch: async (stmts: any[]) => Promise.all(stmts.map((s) => s.run())), raw: db } as any;
}

async function req(db: any, path: string, opts: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await app.request(path, {
    method: opts.method ?? "GET",
    headers: {
      "content-type": "application/json",
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test" });
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/json"))
    return { status: res.status, json: await res.json() as any, text: "", headers: res.headers };
  return { status: res.status, json: null as any, text: await res.text(), headers: res.headers };
}

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

async function nexusLogin(db: any) {
  return req(db, "/api/v1/nexus/auth/login", {
    method: "POST", body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" },
  });
}
async function vendorLogin(db: any) {
  return req(db, "/api/v1/vendor/auth/login", {
    method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
  });
}

describe("platform ops", () => {
  it("lets two vendors keep different commissions and one deal override its vendor commission", async () => {
    const db = makeD1();
    db.raw.prepare(`INSERT INTO vendors (id, vendor_number, business_name, slug, owner_name, email, email_canonical, mobile, category, status, commission_rate_bps, agreed_discount_bps, created_at, updated_at)
      VALUES ('other_vendor', 2, 'Other Spa', 'other-spa', 'Owner', 'other@test.local', 'other@test.local', '9822222222', 'spa', 'active', 800, 2000, '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z')`).run();

    const nexus = await nexusLogin(db);
    const gone = await req(db, "/api/v1/nexus/vendors/commission-flat", {
      method: "POST", token: nexus.json.token, body: { reason: "Flat route should be gone" },
    });
    expect(gone.status).toBe(404);

    const demoRate = await req(db, "/api/v1/nexus/vendors/demo_vendor/commission", {
      method: "PATCH", token: nexus.json.token,
      body: { agreedDiscountPercent: 25, commissionPercent: 12, reason: "Demo vendor commission 12%" },
    });
    expect(demoRate.status).toBe(200);
    expect(demoRate.json.commissionRateBps).toBe(1200);

    const otherRate = await req(db, "/api/v1/nexus/vendors/other_vendor/commission", {
      method: "PATCH", token: nexus.json.token,
      body: { agreedDiscountPercent: 20, commissionPercent: 6, reason: "Other vendor commission 6%" },
    });
    expect(otherRate.status).toBe(200);
    expect(otherRate.json.commissionRateBps).toBe(600);

    const demo = db.raw.prepare("SELECT commission_rate_bps, agreed_discount_bps FROM vendors WHERE id='demo_vendor'").get() as any;
    const other = db.raw.prepare("SELECT commission_rate_bps, agreed_discount_bps FROM vendors WHERE id='other_vendor'").get() as any;
    expect(demo.commission_rate_bps).toBe(1200);
    expect(other.commission_rate_bps).toBe(600);
    expect(demo.commission_rate_bps).not.toBe(other.commission_rate_bps);

    const vendor = await vendorLogin(db);
    const accepted = await req(db, "/api/v1/vendor/fee-agreement/accept", {
      method: "POST", token: vendor.json.token, body: { signerName: "Demo Owner" },
    });
    expect(accepted.status).toBe(200);

    const override = await req(db, "/api/v1/nexus/offers/demo_fee_deal/fee-split", {
      method: "PATCH", token: nexus.json.token,
      body: { agreedDiscountPercent: 25, commissionPercent: 5, reason: "Deal commission override" },
    });
    expect(override.status).toBe(200);
    expect(override.json.feeOverride).toBe(true);
    expect(override.json.commissionRateBps).toBe(500);
    expect(override.json.commissionRateBps).not.toBe(demo.commission_rate_bps);

    const deal = await req(db, "/api/v1/deals/demo_fee_deal");
    expect(deal.json.deal.commissionRateBps).toBe(500);
    expect(deal.json.deal.feeOverride).toBe(true);
    const vendorAfter = db.raw.prepare("SELECT commission_rate_bps FROM vendors WHERE id='demo_vendor'").get() as any;
    expect(vendorAfter.commission_rate_bps).toBe(1200);

    const vendorPatch = await req(db, "/api/v1/nexus/vendors/demo_vendor/commission", {
      method: "PATCH", token: vendor.json.token,
      body: { agreedDiscountPercent: 25, commissionPercent: 4, reason: "Vendor cannot edit rates" },
    });
    expect(vendorPatch.status).toBe(403);
  });


  it("soft-deletes unclaimed legacy deals and pauses claimed ones", async () => {
    const db = makeD1();
    const vendor = await vendorLogin(db);
    db.raw.prepare("DELETE FROM vendor_fee_agreements WHERE vendor_id='demo_vendor'").run();
    const created = await req(db, "/api/v1/vendor/offers", {
      method: "POST", token: vendor.json.token,
      body: {
        title: "Unclaimed legacy facial", normalPricePaisa: 200000, dealPricePaisa: 150000,
        quantityTotal: 5, paymentMode: "pay_at_venue", publish: true,
        termsInclusions: "Facial included", redemptionMethod: "Show code at venue",
      },
    });
    expect(created.status).toBe(201);
    expect(created.json.offer.feeModel).toBe("legacy");
    const unclaimedId = created.json.offer.id;

    const customer = await req(db, "/api/v1/auth/customer/login", {
      method: "POST", body: { identifier: "9812345678", password: "demo-customer-password" },
    });
    const claim = await req(db, "/api/v1/claims", {
      method: "POST", token: customer.json.token,
      body: { dealId: "demo_deal", slotId: "demo_slot_1", partySize: 1 },
    });
    expect(claim.status).toBe(201);

    const nexus = await nexusLogin(db);
    const retired = await req(db, "/api/v1/nexus/offers/retire-legacy", {
      method: "POST", token: nexus.json.token, body: { reason: "Retire unused legacy deals" },
    });
    expect(retired.status).toBe(200);
    expect(retired.json.deleted.some((d: any) => d.id === unclaimedId)).toBe(true);
    expect(retired.json.paused.some((d: any) => d.id === "demo_deal")).toBe(true);
    expect(retired.json.keptBookingFee).toBeGreaterThanOrEqual(1);

    const deletedRow = db.raw.prepare("SELECT deleted_at, status FROM deals WHERE id=?").get(unclaimedId) as any;
    expect(deletedRow.deleted_at).toBeTruthy();
    expect(deletedRow.status).toBe("ended");
    const pausedRow = db.raw.prepare("SELECT deleted_at, status, paused_reason FROM deals WHERE id='demo_deal'").get() as any;
    expect(pausedRow.deleted_at).toBeNull();
    expect(pausedRow.status).toBe("paused");
    expect(pausedRow.paused_reason).toMatch(/claims, receipts, or payments/);
    const feeDeal = db.raw.prepare("SELECT deleted_at, status, fee_model FROM deals WHERE id='demo_fee_deal'").get() as any;
    expect(feeDeal.deleted_at).toBeNull();
    expect(feeDeal.fee_model).toBe("booking_fee");
    expect(feeDeal.status).toBe("live");
    const claimRow = db.raw.prepare("SELECT id, deal_id FROM claims WHERE id=?").get(claim.json.claim.id) as any;
    expect(claimRow.deal_id).toBe("demo_deal");
  });

  it("shows booking-fee amounts on customer deal cards and keeps Nexus buttons", () => {
    const card = read("src/customer/DealCard.tsx");
    expect(card).toContain("customerPricePaisa");
    expect(card).not.toContain("Deposit to book");
    expect(card).not.toContain("off the normal price");
    expect(card).toContain('deal.feeModel === "booking_fee"');
    const nexus = read("src/nexus/App.tsx");
    expect(nexus).not.toContain("Apply 10% commission to all vendors");
    expect(nexus).not.toContain("commission-flat");
    expect(nexus).toContain("Each vendor’s commission is set in Manage. Deals can use a different commission with Save deal override.");
    expect(nexus).toContain("Save deal override");
    expect(nexus).toContain("Retire legacy deals");
    expect(read("src/nexus/Extras.tsx")).toContain("Save booking-fee split");
    expect(read("src/vendor/App.tsx")).toContain("Onboarding checklist");
    expect(read("src/vendor/App.tsx")).toContain("You can see these rates. You cannot edit them.");
  });


  it("lists confirmed booking-fee receipts on the ledger after payment confirm", async () => {
    const db = makeD1();
    const customer = await req(db, "/api/v1/auth/customer/login", {
      method: "POST", body: { identifier: "9812345678", password: "demo-customer-password" },
    });
    const claim = await req(db, "/api/v1/claims", {
      method: "POST", token: customer.json.token, body: { dealId: "demo_fee_deal", partySize: 1 },
    });
    expect(claim.status).toBe(201);
    const paid = await req(db, `/api/v1/claims/${claim.json.claim.id}/booking-fee/pay`, {
      method: "POST", token: customer.json.token,
      body: { provider: "esewa", transactionRef: "ESEWA-LEDGER-1" },
    });
    expect(paid.status).toBe(200);
    const nexus = await nexusLogin(db);
    const queue = await req(db, "/api/v1/nexus/booking-fees", { token: nexus.json.token });
    const pending = queue.json.pending.find((p: any) => p.transactionRef === "ESEWA-LEDGER-1");
    expect(pending).toBeTruthy();
    const verified = await req(db, `/api/v1/nexus/booking-fees/${pending.id}/verify`, {
      method: "POST", token: nexus.json.token, body: { approve: true },
    });
    expect(verified.status).toBe(200);

    const ledger = await req(db, "/api/v1/nexus/money/booking-fee-ledger", { token: nexus.json.token });
    expect(ledger.status).toBe(200);
    expect(ledger.json.entries.some((e: any) => e.receiptNumber === verified.json.receiptNumber)).toBe(true);
    expect(ledger.json.totals.confirmedCount).toBeGreaterThanOrEqual(1);
    const csv = await req(db, "/api/v1/nexus/export/booking-fee-ledger.csv", { token: nexus.json.token });
    expect(csv.status).toBe(200);
    expect(csv.text).toContain(verified.json.receiptNumber);

    const pdf = await app.request(`/api/v1/receipts/${verified.json.receiptNumber}/pdf`, {
      headers: { authorization: `Bearer ${customer.json.token}` },
    }, { DB: db, APP_ENV: "test" });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toContain("application/pdf");
  });
});
