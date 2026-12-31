import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";
import {
  bookingFeeFromNormalPaisa, customerDiscountBps, feeSplitError, venuePriceFromNormalPaisa,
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
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test" });
  return { status: res.status, json: await res.json() as any };
}

describe("commission split", () => {
  it("uses the 25/10/15 example on normal price NPR 1,000", async () => {
    expect(feeSplitError(2500, 1000)).toBeNull();
    expect(customerDiscountBps(2500, 1000)).toBe(1500);
    expect(venuePriceFromNormalPaisa(100000, 2500)).toBe(75000);
    expect(bookingFeeFromNormalPaisa(100000, 1, 1000)).toBe(10000);

    const db = makeD1();
    const deal = await req(db, "/api/v1/deals/demo_fee_deal");
    expect(deal.json.deal.normalPricePaisa).toBe(100000);
    expect(deal.json.deal.dealPricePaisa).toBe(75000);
    expect(deal.json.deal.bookingFeePaisa).toBe(10000);
    expect(deal.json.deal.agreedDiscountBps).toBe(2500);
    expect(deal.json.deal.commissionRateBps).toBe(1000);
    expect(deal.json.deal.customerDiscountPct).toBe(15);
    expect(deal.json.deal.savingsPaisa).toBe(15000);

    const login = await req(db, "/api/v1/auth/customer/login", {
      method: "POST", body: { identifier: "9812345678", password: "demo-customer-password" },
    });
    const claim = await req(db, "/api/v1/claims", {
      method: "POST", token: login.json.token, body: { dealId: "demo_fee_deal", partySize: 1 },
    });
    expect(claim.status).toBe(201);
    expect(claim.json.claim.bookingFeePaisa).toBe(10000);
    expect(claim.json.claim.balanceDuePaisa).toBe(75000);
    expect(claim.json.claim.bookingFeePaisa + claim.json.claim.balanceDuePaisa).toBe(85000);
  });

  it("auto-applies the vendor default when a vendor creates a deal", async () => {
    const db = makeD1();
    const vendor = await req(db, "/api/v1/vendor/auth/login", {
      method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
    });
    const offer = await req(db, "/api/v1/vendor/offers", {
      method: "POST", token: vendor.json.token,
      body: {
        title: "Auto split facial", normalPricePaisa: 100000, dealPricePaisa: 90000,
        quantityTotal: 4, paymentMode: "token", publish: true,
        termsInclusions: "Facial included", redemptionMethod: "Show code after fee is paid",
      },
    });
    expect(offer.status).toBe(201);
    expect(offer.json.offer.feeModel).toBe("booking_fee");
    expect(offer.json.offer.dealPricePaisa).toBe(75000);
    expect(offer.json.offer.bookingFeePaisa).toBe(10000);
    expect(offer.json.offer.commissionRateBps).toBe(1000);
    expect(offer.json.offer.agreedDiscountBps).toBe(2500);
    expect(offer.json.offer.customerDiscountPct).toBe(15);
    expect(offer.json.offer.feeOverride).toBe(false);
    expect(offer.json.offer.paymentMode).toBe("pay_at_venue");
  });

  it("lets Nexus override commission and agreed discount on one deal", async () => {
    const db = makeD1();
    const nexus = await req(db, "/api/v1/nexus/auth/login", {
      method: "POST", body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" },
    });
    const override = await req(db, "/api/v1/nexus/offers/demo_fee_deal/fee-split", {
      method: "PATCH", token: nexus.json.token,
      body: { agreedDiscountPercent: 30, commissionPercent: 10, reason: "Deal override for test" },
    });
    expect(override.status).toBe(200);
    expect(override.json.feeOverride).toBe(true);
    expect(override.json.dealPricePaisa).toBe(70000);
    expect(override.json.bookingFeePaisa).toBe(10000);
    expect(override.json.customerDiscountBps).toBe(2000);

    const deal = await req(db, "/api/v1/deals/demo_fee_deal");
    expect(deal.json.deal.feeOverride).toBe(true);
    expect(deal.json.deal.agreedDiscountBps).toBe(3000);
    expect(deal.json.deal.dealPricePaisa).toBe(70000);
    expect(deal.json.deal.customerDiscountPct).toBe(20);

    const vendor = await req(db, "/api/v1/vendor/auth/login", {
      method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
    });
    const vendorPatch = await req(db, "/api/v1/nexus/offers/demo_fee_deal/fee-split", {
      method: "PATCH", token: vendor.json.token,
      body: { agreedDiscountPercent: 40, commissionPercent: 5, reason: "Vendor cannot override" },
    });
    expect(vendorPatch.status).toBe(403);
  });

  it("rejects a commission greater than the agreed discount", async () => {
    expect(feeSplitError(2500, 3000)).toMatch(/cannot be greater/);
    const db = makeD1();
    const nexus = await req(db, "/api/v1/nexus/auth/login", {
      method: "POST", body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" },
    });
    const vendorRate = await req(db, "/api/v1/nexus/vendors/demo_vendor/commission", {
      method: "PATCH", token: nexus.json.token,
      body: { agreedDiscountPercent: 10, commissionPercent: 15, reason: "Invalid split" },
    });
    expect(vendorRate.status).toBe(422);
    expect(vendorRate.json.message).toMatch(/cannot be greater/);

    const dealRate = await req(db, "/api/v1/nexus/offers/demo_fee_deal/fee-split", {
      method: "PATCH", token: nexus.json.token,
      body: { agreedDiscountPercent: 10, commissionPercent: 15, reason: "Invalid deal split" },
    });
    expect(dealRate.status).toBe(422);
  });

  it("leaves legacy deals on the old token path", async () => {
    const db = makeD1();
    const deal = await req(db, "/api/v1/deals/demo_deal");
    expect(deal.json.deal.feeModel).toBe("legacy");
    expect(deal.json.deal.paymentMode).toBe("token");
    expect(deal.json.deal.bookingFeePaisa).toBe(0);
    expect(deal.json.deal.dealPricePaisa).toBe(149900);

    const login = await req(db, "/api/v1/auth/customer/login", {
      method: "POST", body: { identifier: "9812345678", password: "demo-customer-password" },
    });
    const claim = await req(db, "/api/v1/claims", {
      method: "POST", token: login.json.token,
      body: { dealId: "demo_deal", slotId: "demo_slot_1", partySize: 1 },
    });
    expect(claim.status).toBe(201);
    expect(claim.json.claim.claimCode).toMatch(/^SG-\d{6}$/);
    expect(claim.json.claim.feeStatus).toBe("none");
  });
});
