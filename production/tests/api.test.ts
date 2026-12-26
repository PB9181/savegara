import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";

/** Minimal D1 adapter over node:sqlite for local tests only. */
function makeD1(seed = true) {
  const db = new DatabaseSync(":memory:");
  const root = join(process.cwd(), "database");
  db.exec(readFileSync(join(root, "schema.sql"), "utf8"));
  if (seed) db.exec(readFileSync(join(root, "seed-demo.sql"), "utf8"));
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
  return { prepare, batch: async (stmts: any[]) => Promise.all(stmts.map((s) => s.run())) } as unknown as D1Database;
}

let DB: D1Database;
beforeAll(() => { DB = makeD1(); });

async function req(path: string, opts: { method?: string; body?: unknown; token?: string; db?: D1Database; env?: Record<string, unknown> } = {}) {
  const res = await app.request(path, {
    method: opts.method ?? "GET",
    headers: {
      "content-type": "application/json",
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB: opts.db ?? DB, APP_ENV: "test", ...(opts.env ?? {}) });
  return { status: res.status, json: await res.json() as any };
}

describe("SaveGara API v1", () => {
  it("health + categories + deals list/detail with demo seed", async () => {
    expect((await req("/api/v1/health")).json.ok).toBe(true);
    const cats = await req("/api/v1/categories");
    expect(cats.json.categories.some((c: any) => c.slug === "spa")).toBe(true);
    const deals = await req("/api/v1/deals?category=spa");
    expect(deals.json.deals).toHaveLength(1);
    expect(deals.json.deals[0].quantityLeft).toBe(20);
    const detail = await req("/api/v1/deals/demo_deal");
    expect(detail.json.deal.bookableSlots).toHaveLength(2);
    expect(detail.json.deal.bookableSlots[0].capacityLeft).toBe(4);
  });

  it("validation rejects bad signup", async () => {
    const res = await req("/api/v1/auth/customer/signup", {
      method: "POST", body: { name: "X", mobile: "123", password: "short", consent: false },
    });
    expect(res.status).toBe(422);
  });

  it("customer signup → OTP test mode → verify → claim → vendor redeem → notifications", async () => {
    const signup = await req("/api/v1/auth/customer/signup", {
      method: "POST",
      body: { name: "Test Customer", mobile: "+46701234567", password: "password123", consent: true },
    });
    expect(signup.status).toBe(201);
    const token = signup.json.token;

    // Unverified cannot claim token deal
    const blocked = await req("/api/v1/claims", {
      method: "POST", token, body: { dealId: "demo_deal", slotId: "demo_slot_1", partySize: 2 },
    });
    expect(blocked.status).toBe(403);

    const otp = await req("/api/v1/auth/otp/send", {
      method: "POST", token, body: { destination: "+46701234567", channel: "sms" },
    });
    expect(otp.json.testMode).toBe(true);
    const wrong = await req("/api/v1/auth/otp/verify", {
      method: "POST", token, body: { destination: "+46701234567", code: "000000" === otp.json.testCode ? "111111" : "000000" },
    });
    expect(wrong.status).toBe(400);
    const verified = await req("/api/v1/auth/otp/verify", {
      method: "POST", token, body: { destination: "+46701234567", code: otp.json.testCode },
    });
    expect(verified.json.ok).toBe(true);

    const claim = await req("/api/v1/claims", {
      method: "POST", token, body: { dealId: "demo_deal", slotId: "demo_slot_1", partySize: 2 },
    });
    expect(claim.status).toBe(201);
    expect(claim.json.claim.claimCode).toMatch(/^SG-\d{6}$/);
    expect(claim.json.claim.quantityLeft).toBe(18);
    expect(claim.json.claim.commissionPaisa).toBe(29980); // 10% of 2×149900

    // Duplicate active claim refused
    const dup = await req("/api/v1/claims", {
      method: "POST", token, body: { dealId: "demo_deal", slotId: "demo_slot_2", partySize: 1 },
    });
    expect(dup.status).toBe(409);

    // Vendor login + notification + redeem
    const vendor = await req("/api/v1/vendor/auth/login", {
      method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
    });
    expect(vendor.status).toBe(200);
    const vToken = vendor.json.token;
    const notes = await req("/api/v1/notifications", { token: vToken });
    expect(notes.json.notifications.some((n: any) => n.kind === "claim_new")).toBe(true);
    const redeem = await req("/api/v1/vendor/orders/redeem", {
      method: "POST", token: vToken, body: { claimCode: claim.json.claim.claimCode },
    });
    expect(redeem.json.claim.status).toBe("redeemed");
    const again = await req("/api/v1/vendor/orders/redeem", {
      method: "POST", token: vToken, body: { claimCode: claim.json.claim.claimCode },
    });
    expect(again.status).toBe(409);
    const wallet = await req("/api/v1/claims", { token });
    expect(wallet.json.claims[0].status).toBe("redeemed");
  });

  it("pay-at-venue NPR 3,500 claim works for registered unverified customer; production OTP honest", async () => {
    const db = makeD1();
    const vendor = await req("/api/v1/vendor/auth/login", {
      db, method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
    });
    const offer = await req("/api/v1/vendor/offers", {
      db, method: "POST", token: vendor.json.token,
      body: {
        title: "Full Body Massage", normalPricePaisa: 450000, dealPricePaisa: 350000,
        quantityTotal: 10, paymentMode: "pay_at_venue", publish: true,
        termsInclusions: "60 minutes, towels and tea included",
        redemptionMethod: "Show code at the premises.",
      },
    });
    expect(offer.status).toBe(201);
    const dealId = offer.json.offer.id;

    const signup = await req("/api/v1/auth/customer/signup", {
      db, method: "POST",
      body: { name: "Silver Customer", mobile: "+46709998877", password: "password123", consent: true },
    });
    expect(signup.status).toBe(201);
    expect(signup.json.user.mobileVerified).toBe(false);
    const token = signup.json.token;

    // No OTP gate for pay-at-venue, even above the old NPR 2,000 threshold.
    const claim = await req("/api/v1/claims", { db, method: "POST", token, body: { dealId } });
    expect(claim.status).toBe(201);
    expect(claim.json.claim.claimCode).toMatch(/^SG-\d{6}$/);
    expect(claim.json.claim.balanceDuePaisa).toBe(350000);
    expect(claim.json.claim.commissionPaisa).toBe(0);
    expect(claim.json.claim.quantityLeft).toBe(9);
    const wallet = await req("/api/v1/claims", { db, token });
    expect(wallet.json.claims[0].claimCode).toBe(claim.json.claim.claimCode);

    // Production OTP: no provider -> honest 501, no fake/test code leaked.
    const prodOtp = await req("/api/v1/auth/otp/send", {
      db, method: "POST", token, env: { APP_ENV: "production" },
      body: { destination: "+46709998877", channel: "sms" },
    });
    expect(prodOtp.status).toBe(501);
    expect(prodOtp.json.error).toBe("provider_not_connected");
    expect(prodOtp.json.testCode).toBeUndefined();

    // Refusal did not burn the resend window: test-mode send still works.
    const testOtp = await req("/api/v1/auth/otp/send", {
      db, method: "POST", token, body: { destination: "+46709998877", channel: "sms" },
    });
    expect(testOtp.json.testMode).toBe(true);
    expect(testOtp.json.testCode).toMatch(/^\d{6}$/);

    // Codes only go to the account's own mobile.
    const wrongDest = await req("/api/v1/auth/otp/send", {
      db, method: "POST", token, body: { destination: "9811111111", channel: "sms" },
    });
    expect(wrongDest.status).toBe(422);
  });

  it("vendor register pending → Nexus overview + approve", async () => {
    const reg = await req("/api/v1/vendor/auth/signup", {
      method: "POST",
      body: {
        businessName: "New Dental", ownerName: "Owner", email: "dental@test.local",
        mobile: "9822222222", password: "password123", category: "dental",
        area: "Baneshwor", contractAccepted: true, signerName: "Owner",
      },
    });
    expect(reg.status).toBe(201);
    expect(reg.json.vendor.status).toBe("pending_approval");

    const noContract = await req("/api/v1/vendor/auth/signup", {
      method: "POST",
      body: {
        businessName: "No Contract", ownerName: "Owner", email: "nc@test.local",
        mobile: "9833333333", password: "password123", contractAccepted: false, signerName: "Owner",
      },
    });
    expect(noContract.status).toBe(422);

    const nexus = await req("/api/v1/nexus/auth/login", {
      method: "POST", body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" },
    });
    expect(nexus.status).toBe(200);
    const overview = await req("/api/v1/nexus/overview", { token: nexus.json.token });
    expect(overview.json.kpis.pendingVendors).toBeGreaterThanOrEqual(1);
    expect(overview.json.exceptions.pendingVendorApprovals.some((v: any) => v.businessName === "New Dental")).toBe(true);
    const approve = await req(`/api/v1/nexus/vendors/${reg.json.vendor.id}/approve`, {
      method: "POST", token: nexus.json.token, body: {},
    });
    expect(approve.json.vendor.status).toBe("active");

    // Nexus route forbidden for customer token
    const cust = await req("/api/v1/auth/customer/login", {
      method: "POST", body: { identifier: "9812345678", password: "demo-customer-password" },
    });
    expect(cust.status).toBe(200);
    const forbidden = await req("/api/v1/nexus/overview", { token: cust.json.token });
    expect(forbidden.status).toBe(403);
  });

  it("portal v1: vendor offer edit paused reason, sales/money, Nexus CRM/money", async () => {
    const vendor = await req("/api/v1/vendor/auth/login", {
      method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
    });
    const vToken = vendor.json.token;
    const offers = await req("/api/v1/vendor/offers", { token: vToken });
    expect(offers.json.offers.length).toBeGreaterThanOrEqual(1);
    const offerId = offers.json.offers[0].id;
    const paused = await req(`/api/v1/vendor/offers/${offerId}`, {
      method: "PATCH", token: vToken, body: { status: "paused" },
    });
    expect(paused.json.offer.status).toBe("paused");
    expect(paused.json.offer.pausedReason).toContain("Paused by vendor");
    const live = await req(`/api/v1/vendor/offers/${offerId}`, {
      method: "PATCH", token: vToken, body: { publish: true, dealPricePaisa: 100 },
    });
    expect(live.json.offer.status).toBe("live");
    const badPhoto = await req(`/api/v1/vendor/offers/${offerId}`, {
      method: "PATCH", token: vToken, body: { photoUrl: "http://example.com/spa.jpg" },
    });
    expect(badPhoto.status).toBe(422);
    const photo = await req(`/api/v1/vendor/offers/${offerId}`, {
      method: "PATCH", token: vToken, body: { photoUrl: "https://example.com/spa.jpg", publish: true },
    });
    expect(photo.status).toBe(200);
    const dealsWithPhoto = await req("/api/v1/deals");
    const shown = dealsWithPhoto.json.deals.find((d: any) => d.id === offerId);
    expect(shown.photoUrl).toBe("https://example.com/spa.jpg");
    expect(shown.imageUrl).toBe("https://example.com/spa.jpg");
    const sales = await req("/api/v1/vendor/sales", { token: vToken });
    expect(sales.json.redeemedCount).toBeGreaterThanOrEqual(1);
    const money = await req("/api/v1/vendor/money", { token: vToken });
    expect(money.json.note).toContain("Pay-at-venue");
    const biz = await req("/api/v1/vendor/business", {
      method: "PATCH", token: vToken, body: { description: "Demo spa" },
    });
    expect(biz.json.ok).toBe(true);

    const nexus = await req("/api/v1/nexus/auth/login", {
      method: "POST", body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" },
    });
    const crm = await req("/api/v1/nexus/vendors", { token: nexus.json.token });
    expect(crm.json.vendors.length).toBeGreaterThanOrEqual(1);
    expect(crm.json.vendors[0]).toHaveProperty("contractSigned");
    const nMoney = await req("/api/v1/nexus/money", { token: nexus.json.token });
    expect(nMoney.json.note).toContain("read-only");
    const forbidden = await req("/api/v1/nexus/vendors", { token: vToken });
    expect(forbidden.status).toBe(403);
  });
});

describe("Nexus owner bootstrap (one-time setup)", () => {
  const TOKEN = "test-setup-token-that-is-long-enough-1234567890";
  it("status, token guard, create owner once, then permanently disabled", async () => {
    const db = makeD1(false); // fresh production-like DB: no demo nexus user
    const body = { setupToken: TOKEN, name: "Silver Owner", email: "owner@savegara.example", password: "owner-password-123" };

    let r = await req("/api/v1/nexus/setup/status", { db });
    expect(r.json).toEqual({ setupRequired: true, setupConfigured: false });

    // No secret configured -> 503, nothing created
    r = await req("/api/v1/nexus/setup", { db, method: "POST", body });
    expect(r.status).toBe(503);

    // Weak/short secret does not count as configured
    r = await req("/api/v1/nexus/setup", { db, method: "POST", body, env: { SETUP_TOKEN: "short" } });
    expect(r.status).toBe(503);

    r = await req("/api/v1/nexus/setup/status", { db, env: { SETUP_TOKEN: TOKEN } });
    expect(r.json).toEqual({ setupRequired: true, setupConfigured: true });

    // Wrong token -> 401
    r = await req("/api/v1/nexus/setup", { db, method: "POST", env: { SETUP_TOKEN: TOKEN },
      body: { ...body, setupToken: "wrong-token-wrong-token-wrong-token-0000" } });
    expect(r.status).toBe(401);

    // Short owner password rejected
    r = await req("/api/v1/nexus/setup", { db, method: "POST", env: { SETUP_TOKEN: TOKEN },
      body: { ...body, password: "short123" } });
    expect(r.status).toBe(422);

    // Correct token creates nexus_super_admin + working session
    r = await req("/api/v1/nexus/setup", { db, method: "POST", body, env: { SETUP_TOKEN: TOKEN } });
    expect(r.status).toBe(201);
    expect(r.json.nexus.role).toBe("nexus_super_admin");
    expect(r.json.token).toBeTruthy();
    const overview = await req("/api/v1/nexus/overview", { db, token: r.json.token });
    expect(overview.status).toBe(200);

    // Login with the new owner works; password is hashed, not plain
    const login = await req("/api/v1/nexus/auth/login", { db, method: "POST",
      body: { email: body.email, password: body.password } });
    expect(login.status).toBe(200);

    // Permanently disabled afterwards — even with the correct token
    r = await req("/api/v1/nexus/setup/status", { db, env: { SETUP_TOKEN: TOKEN } });
    expect(r.json.setupRequired).toBe(false);
    r = await req("/api/v1/nexus/setup", { db, method: "POST", env: { SETUP_TOKEN: TOKEN },
      body: { ...body, email: "second@savegara.example" } });
    expect(r.status).toBe(409);
  });
});
