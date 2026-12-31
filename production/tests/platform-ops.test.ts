import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";
import {
  FALLBACK_AGREED_DISCOUNT_BPS, FLAT_COMMISSION_BPS, nextAgreedDiscountBps,
} from "../src/server/booking-fee";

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
  it("keeps agreed discount above 10% and falls back to 25% otherwise", () => {
    expect(FLAT_COMMISSION_BPS).toBe(1000);
    expect(FALLBACK_AGREED_DISCOUNT_BPS).toBe(2500);
    expect(nextAgreedDiscountBps(3000)).toBe(3000);
    expect(nextAgreedDiscountBps(1001)).toBe(1001);
    expect(nextAgreedDiscountBps(1000)).toBe(2500);
    expect(nextAgreedDiscountBps(800)).toBe(2500);
    expect(nextAgreedDiscountBps(null)).toBe(2500);
    expect(nextAgreedDiscountBps(undefined)).toBe(2500);
  });

  it("applies flat 10% commission to every non-deleted vendor", async () => {
    const db = makeD1();
    db.raw.prepare(`INSERT INTO vendors (id, vendor_number, business_name, slug, owner_name, email, email_canonical, mobile, category, status, commission_rate_bps, agreed_discount_bps, created_at, updated_at)
      VALUES ('keep_vendor', 2, 'Keep Discount Spa', 'keep-discount-spa', 'Owner', 'keep@test.local', 'keep@test.local', '9822222222', 'spa', 'active', 500, 3000, '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z')`).run();
    db.raw.prepare(`INSERT INTO vendors (id, vendor_number, business_name, slug, owner_name, email, email_canonical, mobile, category, status, commission_rate_bps, agreed_discount_bps, created_at, updated_at)
      VALUES ('low_vendor', 3, 'Low Discount Spa', 'low-discount-spa', 'Owner', 'low@test.local', 'low@test.local', '9833333333', 'spa', 'active', 500, 800, '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z')`).run();
    db.raw.prepare(`INSERT INTO vendors (id, vendor_number, business_name, slug, owner_name, email, email_canonical, mobile, category, status, commission_rate_bps, agreed_discount_bps, created_at, updated_at, deleted_at)
      VALUES ('gone_vendor', 4, 'Gone Spa', 'gone-spa', 'Owner', 'gone@test.local', 'gone@test.local', '9844444444', 'spa', 'active', 500, 3000, '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z', '2026-12-30T00:00:00Z')`).run();

    const nexus = await nexusLogin(db);
    const missing = await req(db, "/api/v1/nexus/vendors/commission-flat", {
      method: "POST", token: nexus.json.token, body: {},
    });
    expect(missing.status).toBe(422);

    const applied = await req(db, "/api/v1/nexus/vendors/commission-flat", {
      method: "POST", token: nexus.json.token, body: { reason: "Flat 10% for every vendor" },
    });
    expect(applied.status).toBe(200);
    expect(applied.json.updated).toBe(2);
    expect(applied.json.unchanged).toBe(1);
    expect(applied.json.skipped).toBe(1);
    expect(applied.json.discountRule).toMatch(/above 10%/);
    expect(applied.json.needsVendorAcceptance).toBe(true);

    const demo = db.raw.prepare("SELECT commission_rate_bps, agreed_discount_bps FROM vendors WHERE id='demo_vendor'").get() as any;
    expect(demo.commission_rate_bps).toBe(1000);
    expect(demo.agreed_discount_bps).toBe(2500);
    const keep = db.raw.prepare("SELECT commission_rate_bps, agreed_discount_bps FROM vendors WHERE id='keep_vendor'").get() as any;
    expect(keep.commission_rate_bps).toBe(1000);
    expect(keep.agreed_discount_bps).toBe(3000);
    const low = db.raw.prepare("SELECT commission_rate_bps, agreed_discount_bps FROM vendors WHERE id='low_vendor'").get() as any;
    expect(low.commission_rate_bps).toBe(1000);
    expect(low.agreed_discount_bps).toBe(2500);
    const gone = db.raw.prepare("SELECT commission_rate_bps, agreed_discount_bps FROM vendors WHERE id='gone_vendor'").get() as any;
    expect(gone.commission_rate_bps).toBe(500);
    expect(gone.agreed_discount_bps).toBe(3000);

    const vendor = await vendorLogin(db);
    const me = await req(db, "/api/v1/vendor/me", { token: vendor.json.token });
    expect(me.json.vendor.feeAgreementAccepted).toBe(true);

    db.raw.prepare("UPDATE vendors SET commission_rate_bps=500, agreed_discount_bps=3000 WHERE id='demo_vendor'").run();
    const changed = await req(db, "/api/v1/nexus/vendors/commission-flat", {
      method: "POST", token: nexus.json.token, body: { reason: "Reset demo vendor to flat 10%" },
    });
    expect(changed.status).toBe(200);
    expect(changed.json.needsVendorAcceptance).toBe(true);
    const after = await req(db, "/api/v1/vendor/me", { token: vendor.json.token });
    expect(after.json.vendor.commissionRateBps).toBe(1000);
    expect(after.json.vendor.agreedDiscountBps).toBe(3000);
    expect(after.json.vendor.feeAgreementAccepted).toBe(false);
    const blocked = await req(db, "/api/v1/vendor/offers", {
      method: "POST", token: vendor.json.token,
      body: {
        title: "Needs re-accept facial", normalPricePaisa: 100000, dealPricePaisa: 90000,
        quantityTotal: 3, paymentMode: "token", publish: true, feeModel: "booking_fee",
        termsInclusions: "Facial included", redemptionMethod: "Show code after fee is paid",
      },
    });
    expect(blocked.status).toBe(409);
    expect(blocked.json.message).toMatch(/accept/i);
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
    expect(card).toContain("to SaveGara");
    expect(card).toContain("at the venue");
    expect(card).toContain("customer discount");
    expect(card).toContain('deal.feeModel === "booking_fee"');
    expect(read("src/nexus/App.tsx")).toContain("Apply 10% commission to all vendors");
    expect(read("src/nexus/App.tsx")).toContain("Retire legacy deals");
    expect(read("src/vendor/App.tsx")).toContain("Onboarding checklist");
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
