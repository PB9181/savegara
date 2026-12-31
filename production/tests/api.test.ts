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
  return { prepare, batch: async (stmts: any[]) => Promise.all(stmts.map((s) => s.run())), raw: db } as unknown as D1Database;
}

/** Minimal in-memory R2 adapter for local tests only. */
function makeR2() {
  const objects = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  return {
    objects,
    async put(key: string, value: any, opts?: any) {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      objects.set(key, { bytes, contentType: opts?.httpMetadata?.contentType });
      return { key, size: bytes.length };
    },
    async get(key: string) {
      const o = objects.get(key);
      if (!o) return null;
      return {
        body: o.bytes, size: o.bytes.length, httpEtag: `"${key}-${o.bytes.length}"`,
        httpMetadata: { contentType: o.contentType },
      };
    },
    async delete(key: string) { objects.delete(key); },
  } as unknown as R2Bucket & { objects: Map<string, any> };
}

let DB: D1Database;
beforeAll(() => { DB = makeD1(); });

/** Demo vendor has accepted the booking-fee split. Tests that still cover
 *  the legacy pay-at-venue / token path clear that acceptance first. */
function keepLegacyOffers(db: any) {
  db.raw.prepare("DELETE FROM vendor_fee_agreements WHERE vendor_id='demo_vendor'").run();
}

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
    expect(deals.json.deals.some((d: any) => d.id === "demo_deal" && d.quantityLeft === 20)).toBe(true);
    expect(deals.json.deals.some((d: any) => d.id === "demo_fee_deal" && d.feeModel === "booking_fee")).toBe(true);
    const detail = await req("/api/v1/deals/demo_deal");
    expect(detail.json.deal.bookableSlots).toHaveLength(2);
    expect(detail.json.deal.bookableSlots[0].capacityLeft).toBe(4);
  });

  it("guest /me is 200 user:null, presented bad token still 401", async () => {
    const guest = await req("/api/v1/me");
    expect(guest.status).toBe(200); expect(guest.json.user).toBeNull();
    expect((await req("/api/v1/me", { token: "not-a-session" })).status).toBe(401);
  });

  it("validation rejects bad signup", async () => {
    const res = await req("/api/v1/auth/customer/signup", {
      method: "POST", body: { name: "X", mobile: "123", email: "u123@example.com", password: "short", consent: false },
    });
    expect(res.status).toBe(422);
  });

  it("customer signup → OTP test mode → verify → claim → vendor redeem → notifications", async () => {
    const signup = await req("/api/v1/auth/customer/signup", {
      method: "POST",
      body: { name: "Test Customer", mobile: "+46701234567", email: "u46701234567@example.com", password: "password123", consent: true },
    });
    expect(signup.status).toBe(201);
    const token = signup.json.token;
    expect(signup.json.emailVerification.sent).toBe(false); // no Resend in test env
    expect((await req("/api/v1/auth/email-verification/verify", {
      method: "POST", body: { token: signup.json.emailVerification.testToken },
    })).status).toBe(200);

    // Mobile-unverified cannot claim token deal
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
    keepLegacyOffers(db);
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
      body: { name: "Silver Customer", mobile: "+46709998877", email: "u46709998877@example.com", password: "password123", consent: true },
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
    expect(nMoney.json.note).toContain("does not move money itself");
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

describe("R2 direct offer photo upload", () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const WEBP = new Uint8Array([...Buffer.from("RIFF"), 4, 0, 0, 0, ...Buffer.from("WEBP"), 1, 2]);

  async function upload(db: D1Database, media: any, token: string, offerId: string,
                        bytes: Uint8Array, name = "spa.jpg", type = "image/jpeg") {
    const form = new FormData();
    form.append("photo", new File([bytes as any], name, { type }));
    const res = await app.request(`/api/v1/vendor/offers/${offerId}/photo`, {
      method: "POST", headers: { authorization: `Bearer ${token}` }, body: form,
    }, { DB: db, APP_ENV: "test", ...(media ? { MEDIA: media } : {}) });
    return { status: res.status, json: await res.json() as any };
  }

  it("upload -> stored in R2 -> customer deals + /media serve it; guards hold", async () => {
    const db = makeD1(); const media = makeR2();
    const vendor = await req("/api/v1/vendor/auth/login", {
      db, method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
    });
    const vToken = vendor.json.token;
    const offer = await req("/api/v1/vendor/offers", {
      db, method: "POST", token: vToken,
      body: { title: "Photo Massage", normalPricePaisa: 450000, dealPricePaisa: 350000,
        quantityTotal: 10, paymentMode: "pay_at_venue", publish: true,
        termsInclusions: "60 minutes included", redemptionMethod: "Show code." },
    });
    const offerId = offer.json.offer.id;

    // No MEDIA binding -> honest 503
    expect((await upload(db, null, vToken, offerId, PNG, "a.png", "image/png")).status).toBe(503);
    // Fake image (bad magic bytes, lying content-type) -> 422, nothing stored
    const fake = await upload(db, media, vToken, offerId, new TextEncoder().encode("not an image"));
    expect(fake.status).toBe(422); expect(media.objects.size).toBe(0);
    // Over 5 MB -> 413
    const big = new Uint8Array(5 * 1024 * 1024 + 1); big.set(PNG);
    expect((await upload(db, media, vToken, offerId, big, "big.png", "image/png")).status).toBe(413);
    // Another vendor's offer -> 403
    const other = await req("/api/v1/vendor/auth/signup", { db, method: "POST", body: {
      businessName: "Other Spa", ownerName: "Other Owner", email: "other@test.local", mobile: "9844444444",
      password: "password123", contractAccepted: true, signerName: "Other Owner" } });
    expect((await upload(db, media, other.json.token, offerId, PNG, "a.png", "image/png")).status).toBe(403);

    // Real PNG (declared jpeg on purpose: sniffed type wins)
    const up = await upload(db, media, vToken, offerId, PNG, "spa.jpg", "image/jpeg");
    expect(up.status).toBe(201);
    expect(up.json.photoUrl).toMatch(new RegExp(`^/media/offers/[^/]+/${offerId}/[0-9a-f-]+\\.png$`));
    expect(media.objects.size).toBe(1);

    // Customer deals list resolves the R2 key to the /media URL
    const deals = await req("/api/v1/deals", { db });
    const shown = deals.json.deals.find((d: any) => d.id === offerId);
    expect(shown.photoUrl).toBe(up.json.photoUrl);
    expect(shown.imageUrl).toBe(up.json.photoUrl);

    // /media serves exact bytes with sniffed type + immutable cache
    const served = await app.request(up.json.photoUrl, {}, { DB: db, APP_ENV: "test", MEDIA: media });
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(served.headers.get("cache-control")).toContain("immutable");
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG);
    // ETag revalidation + traversal/unknown keys refused
    const etag = served.headers.get("etag")!;
    const cached = await app.request(up.json.photoUrl,
      { headers: { "if-none-match": etag } }, { DB: db, APP_ENV: "test", MEDIA: media });
    expect(cached.status).toBe(304);
    for (const bad of ["/media/../secret", "/media/offers/x/y/z.gif", "/media/offers/x/y/missing.png"]) {
      const r = await app.request(bad, {}, { DB: db, APP_ENV: "test", MEDIA: media });
      expect(r.status).toBe(404);
    }

    // Gallery appends (parity batch 2): WebP becomes photo #2, PNG kept
    const up2 = await upload(db, media, vToken, offerId, WEBP, "spa.webp", "image/webp");
    expect(up2.status).toBe(201); expect(up2.json.photoUrl).toMatch(/\.webp$/);
    expect(up2.json.photoUrls).toHaveLength(2);
    expect(media.objects.size).toBe(2);
    const patch = await req(`/api/v1/vendor/offers/${offerId}`, {
      db, method: "PATCH", token: vToken, body: { photoUrl: up2.json.photoUrl, publish: true } });
    expect(patch.status).toBe(200);
    const deals2 = await req("/api/v1/deals", { db });
    expect(deals2.json.deals.find((d: any) => d.id === offerId).photoUrl).toBe(up2.json.photoUrl);

    // JPEG sniffing too
    const up3 = await upload(db, media, vToken, offerId, JPEG, "spa.png", "image/png");
    expect(up3.json.photoUrl).toMatch(/\.jpg$/);
  });
});

describe("Plus manual payment + scratch/draw + Ask SaveGara chat", () => {
  it("subscribe -> Nexus verify -> member; scratch once/day; draw enter + winner; chat grounded", async () => {
    const db = makeD1();
    const signup = await req("/api/v1/auth/customer/signup", { db, method: "POST",
      body: { name: "Plus Tester", mobile: "9844444444", email: "u9844444444@example.com", password: "password123", consent: true } });
    expect(signup.status).toBe(201);
    const token = signup.json.token;
    await req("/api/v1/auth/email-verification/verify", { db, method: "POST",
      body: { token: signup.json.emailVerification.testToken } });

    // Plans honest: manual payment. Demo seed publishes local payment details.
    const plans = await req("/api/v1/plus/plans", { db });
    expect(plans.json.plans).toEqual(expect.arrayContaining([
      expect.objectContaining({ plan: "monthly", pricePaisa: 29900 }),
      expect.objectContaining({ plan: "yearly", pricePaisa: 249900 })]));
    expect(plans.json.payment.mode).toBe("manual");
    expect(plans.json.payment.detailsPublished).toBe(true);

    const sub = await req("/api/v1/plus/subscribe", { db, method: "POST", token,
      body: { plan: "monthly", provider: "esewa", transactionRef: "TXN-PLUS-1" } });
    expect(sub.status).toBe(201);
    expect(sub.json.status).toBe("pending_payment");
    // Duplicate pending + duplicate txn refused
    expect((await req("/api/v1/plus/subscribe", { db, method: "POST", token,
      body: { plan: "yearly", provider: "khalti", transactionRef: "TXN-PLUS-2" } })).status).toBe(409);
    let me = await req("/api/v1/plus/me", { db, token });
    expect(me.json.isMember).toBe(false);
    expect(me.json.plus.status).toBe("pending_payment");

    const nexus = await req("/api/v1/nexus/auth/login", { db, method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    const nToken = nexus.json.token;
    const pending = await req("/api/v1/nexus/plus/pending", { db, token: nToken });
    expect(pending.json.pending).toHaveLength(1);
    expect(pending.json.pending[0].transactionRef).toBe("TXN-PLUS-1");
    const verify = await req(`/api/v1/nexus/plus/${sub.json.subscription.id}/verify`,
      { db, method: "POST", token: nToken, body: { approve: true } });
    expect(verify.json.subscription.status).toBe("active");
    // Re-verify refused; customer now member with rotating card code
    expect((await req(`/api/v1/nexus/plus/${sub.json.subscription.id}/verify`,
      { db, method: "POST", token: nToken, body: { approve: true } })).status).toBe(409);
    me = await req("/api/v1/plus/me", { db, token });
    expect(me.json.isMember).toBe(true);
    expect(me.json.cardCode).toMatch(/^SGP-[0-9A-F]{8}$/);
    expect((await req("/api/v1/plus/subscribe", { db, method: "POST", token,
      body: { plan: "monthly", provider: "esewa", transactionRef: "TXN-PLUS-3" } })).status).toBe(409);

    // Scratch: once per Nepal day, points/entry/none all honest shapes
    const scratch = await req("/api/v1/rewards/scratch", { db, method: "POST", token, body: {} });
    expect(scratch.status).toBe(201);
    expect(["points", "draw_entry", "none"]).toContain(scratch.json.prizeKind);
    expect((await req("/api/v1/rewards/scratch", { db, method: "POST", token, body: {} })).status).toBe(409);
    const rewards = await req("/api/v1/rewards/me", { db, token });
    expect(rewards.json.scratch.playedToday).toBe(true);
    expect(rewards.json.plus.isMember).toBe(true);
    if (scratch.json.prizeKind === "points")
      expect(rewards.json.pointsBalance).toBe(scratch.json.pointsAwarded);

    // Draw: none open -> honest 404; Nexus creates; free entry once; winner drawn once
    expect((await req("/api/v1/rewards/draw/enter", { db, method: "POST", token, body: {} })).status)
      .toBe(scratch.json.prizeKind === "draw_entry" ? 404 : 404);
    const draw = await req("/api/v1/nexus/draws", { db, method: "POST", token: nToken,
      body: { title: "Launch Draw", prizeDescription: "Free spa session" } });
    expect(draw.status).toBe(201);
    const enter = await req("/api/v1/rewards/draw/enter", { db, method: "POST", token, body: {} });
    expect(enter.status).toBe(201);
    expect(enter.json.draw.myEntries).toBe(3); // 1 free + 2 Plus bonus entries
    expect((await req("/api/v1/rewards/draw/enter", { db, method: "POST", token, body: {} })).status).toBe(409);
    const winner = await req(`/api/v1/nexus/draws/${draw.json.draw.id}/draw-winner`,
      { db, method: "POST", token: nToken, body: {} });
    expect(winner.status).toBe(200);
    expect(winner.json.winner.name).toBe("Plus Tester");
    expect((await req(`/api/v1/nexus/draws/${draw.json.draw.id}/draw-winner`,
      { db, method: "POST", token: nToken, body: {} })).status).toBe(409);
    const nexusRewards = await req("/api/v1/nexus/rewards", { db, token: nToken });
    expect(nexusRewards.json.draws[0].winnerName).toBe("Plus Tester");
    expect(nexusRewards.json.scratchPlaysToday).toBe(1);

    // Chat grounded in live demo deal + wallet + Plus; never invents
    const chat = await req("/api/v1/chat", { db, method: "POST", body: { message: "spa deal chha?" } });
    expect(chat.json.source).toBe("live-guide");
    expect(chat.json.deals.length).toBeGreaterThanOrEqual(1);
    expect(chat.json.reply).toContain("NPR");
    const cheapest = await req("/api/v1/chat", { db, method: "POST", body: { message: "sasto deal" } });
    expect(cheapest.json.deals.length).toBeGreaterThanOrEqual(1);
    const wallet = await req("/api/v1/chat", { db, method: "POST", token, body: { message: "my wallet code" } });
    expect(wallet.json.reply).toContain("no active claims");
    const plusChat = await req("/api/v1/chat", { db, method: "POST", token, body: { message: "Plus kati?" } });
    expect(plusChat.json.reply).toContain("NPR 299");
    expect(plusChat.json.reply).toContain("member until");
    const none = await req("/api/v1/chat", { db, method: "POST", body: { message: "helicopter tour pokhara" } });
    expect(none.json.reply).toMatch(/chhaina|No live deal matches|No deals/);
    const esc = await req("/api/v1/chat/escalate", { db, method: "POST", token,
      body: { message: "Vendor dishonoured my deal", transcript: "user: help" } });
    expect(esc.status).toBe(201);
    expect(esc.json.ticketId).toMatch(/^tkt_/);
  });

  it("Plus reject path frees customer to resubmit", async () => {
    const db = makeD1();
    const signup = await req("/api/v1/auth/customer/signup", { db, method: "POST",
      body: { name: "Reject Tester", mobile: "9855555555", email: "u9855555555@example.com", password: "password123", consent: true } });
    const token = signup.json.token;
    await req("/api/v1/auth/email-verification/verify", { db, method: "POST",
      body: { token: signup.json.emailVerification.testToken } });
    const sub = await req("/api/v1/plus/subscribe", { db, method: "POST", token,
      body: { plan: "yearly", provider: "bank", transactionRef: "TXN-BAD-1" } });
    const nexus = await req("/api/v1/nexus/auth/login", { db, method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    const reject = await req(`/api/v1/nexus/plus/${sub.json.subscription.id}/verify`,
      { db, method: "POST", token: nexus.json.token, body: { approve: false } });
    expect(reject.json.subscription.status).toBe("cancelled");
    const again = await req("/api/v1/plus/subscribe", { db, method: "POST", token,
      body: { plan: "monthly", provider: "esewa", transactionRef: "TXN-GOOD-2" } });
    expect(again.status).toBe(201);
  });
});

describe("Batch A delivery", () => {
  it("vendor settings, quote math, delivery claim, dispatch status", async () => {
    const db = makeD1();
    keepLegacyOffers(db);
    const vendor = await req("/api/v1/vendor/auth/login", { db, method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const vt = vendor.json.token;
    const settings = await req("/api/v1/vendor/delivery-settings", { db, method: "PATCH", token: vt, body: {
      partners: ["pathao", "business_rider"], areas: "Thamel", prepMinutes: 20,
      freeThresholdPaisa: 500000, baseFeePaisa: 8000, includedKm: 2, perKmPaisa: 2500,
      peakSurchargePaisa: 0, expressSurchargePaisa: 5000 } });
    expect(settings.status).toBe(200);
    const offer = await req("/api/v1/vendor/offers", { db, method: "POST", token: vt, body: {
      title: "Momo delivery deal", normalPricePaisa: 50000, dealPricePaisa: 30000, quantityTotal: 10,
      paymentMode: "pay_at_venue", publish: true, deliveryMode: "both", deliveryAreas: "Thamel",
      termsInclusions: "10 pcs momo", redemptionMethod: "Show code or delivery address" } });
    expect(offer.status).toBe(201);
    const dealId = offer.json.offer.id;
    const quote = await req("/api/v1/delivery/quote", { db, method: "POST", body: { dealId, distanceKm: 5, partner: "cheapest" } });
    expect(quote.status).toBe(200);
    // business rider 0.8 x (80 + 3km*25) = NPR 124, unless peak surcharge 0 set
    expect(quote.json.quote.feePaisa).toBe(12400);
    expect(quote.json.quote.options).toHaveLength(2);
    const cust = await req("/api/v1/auth/customer/signup", { db, method: "POST",
      body: { name: "Delivery Cust", mobile: "9841111111", email: "u9841111111@example.com", password: "password123", consent: true } });
    const claim = await req("/api/v1/claims", { db, method: "POST", token: cust.json.token, body: {
      dealId, fulfillment: "delivery", deliveryPartner: "business_rider", deliveryDistanceKm: 5,
      deliveryAddress: "Thamel, near Mandala Street" } });
    expect(claim.status).toBe(201);
    expect(claim.json.claim.delivery.feePaisa).toBe(12400);
    expect(claim.json.claim.balanceDuePaisa).toBe(30000 + 12400);
    const wallet = await req("/api/v1/claims", { db, token: cust.json.token });
    expect(wallet.json.claims[0].delivery.status).toBe("requested");
    const dispatched = await req(`/api/v1/vendor/orders/${claim.json.claim.id}/delivery`, { db, method: "PATCH", token: vt, body: { status: "dispatched" } });
    expect(dispatched.json.status).toBe("dispatched");
    const visitOnly = await req("/api/v1/delivery/quote", { db, method: "POST", body: { dealId: "demo_deal", distanceKm: 2 } });
    expect(visitOnly.status).toBe(422);
  });
});

describe("Batch B reviews/alerts/community", () => {
  it("verified review, saved/alert match, community moderation flow; bill cashback retired", async () => {
    const db = makeD1();
    const vendor = await req("/api/v1/vendor/auth/login", { db, method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const vt = vendor.json.token;
    const cust = await req("/api/v1/auth/customer/signup", { db, method: "POST",
      body: { name: "Batch B", mobile: "9842222222", email: "u9842222222@example.com", password: "password123", consent: true } });
    const ct = cust.json.token;
    await req("/api/v1/auth/email-verification/verify", { db, method: "POST",
      body: { token: cust.json.emailVerification.testToken } });
    // claim + redeem demo deal needs OTP verify (token deal)
    const otp = await req("/api/v1/auth/otp/send", { db, method: "POST", token: ct, body: { destination: "9842222222", channel: "sms" } });
    await req("/api/v1/auth/otp/verify", { db, method: "POST", token: ct, body: { destination: "9842222222", code: otp.json.testCode } });
    const claim = await req("/api/v1/claims", { db, method: "POST", token: ct, body: { dealId: "demo_deal", slotId: "demo_slot_1" } });
    expect(claim.status).toBe(201);
    const earlyReview = await req(`/api/v1/claims/${claim.json.claim.id}/review`, { db, method: "POST", token: ct, body: { rating: 5 } });
    expect(earlyReview.status).toBe(422);
    await req("/api/v1/vendor/orders/redeem", { db, method: "POST", token: vt, body: { claimCode: claim.json.claim.claimCode } });
    const review = await req(`/api/v1/claims/${claim.json.claim.id}/review`, { db, method: "POST", token: ct, body: { rating: 5, body: "Great massage" } });
    expect(review.status).toBe(201);
    const reviews = await req("/api/v1/deals/demo_deal/reviews", { db });
    expect(reviews.json.count).toBe(1); expect(reviews.json.reviews[0].verified).toBe(true);
    const reply = await req(`/api/v1/vendor/reviews/${review.json.reviewId}/reply`, { db, method: "PATCH", token: vt, body: { reply: "Dhanyabad!" } });
    expect(reply.json.ok).toBe(true);
    // saved + alert
    await req("/api/v1/saved/demo_deal", { db, method: "POST", token: ct, body: { targetPricePaisa: 200000 } });
    const saved = await req("/api/v1/saved", { db, token: ct });
    expect(saved.json.saved[0].priceWatchHit).toBe(true);
    await req("/api/v1/alerts", { db, method: "POST", token: ct, body: { keyword: "massage" } });
    const alerts = await req("/api/v1/alerts", { db, token: ct });
    expect(alerts.json.matches.length).toBeGreaterThanOrEqual(1);
    // community pending not public
    const com = await req("/api/v1/community", { db, method: "POST", token: ct,
      body: { title: "Cheap dental cleaning", vendorName: "City Dental", area: "Baneshwor", dealPricePaisa: 99900 } });
    expect(com.json.status).toBe("pending");
    const pub = await req("/api/v1/community", { db });
    expect(pub.json.community).toHaveLength(0);
    // Bill cashback retired: routes are gone, no points can be minted.
    expect((await req("/api/v1/cashback/bill", { db, method: "POST", token: ct,
      body: { vendorId: "demo_vendor", billRef: "BILL-001", billAmountPaisa: 200000 } })).status).toBe(404);
    expect((await req("/api/v1/vendor/cashback", { db, token: vt })).status).toBe(404);
    const me = await req("/api/v1/me", { db, token: ct });
    expect(me.json.user.pointsBalance).toBe(0);
  });
});

describe("Batch C Nexus CRM/takeover/support", () => {
  it("crm note/stage, suspend, takeover audit+revoke, analytics, guarantee resolve, community approve", async () => {
    const db = makeD1();
    const nexus = await req("/api/v1/nexus/auth/login", { db, method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    const nt = nexus.json.token;
    const vendors = await req("/api/v1/nexus/vendors", { db, token: nt });
    const vendorId = vendors.json.vendors[0].id;
    const crmPatch = await req(`/api/v1/nexus/crm/vendors/${vendorId}`, { db, method: "PATCH", token: nt,
      body: { stage: "active", note: "Visited Thamel, happy with claims" } });
    expect(crmPatch.json.ok).toBe(true);
    const crm = await req(`/api/v1/nexus/crm/vendors/${vendorId}`, { db, token: nt });
    expect(crm.json.crm.stage).toBe("active");
    expect(crm.json.notes[0].body).toContain("Thamel");
    // takeover requires typed confirm; demo nexus role check
    const bad = await req(`/api/v1/nexus/vendors/${vendorId}/takeover`, { db, method: "POST", token: nt,
      body: { reason: "fix offer", confirm: "yes" } });
    expect([403, 422]).toContain(bad.status);
    const take = await req(`/api/v1/nexus/vendors/${vendorId}/takeover`, { db, method: "POST", token: nt,
      body: { reason: "Fix paused offer for vendor", confirm: "TAKEOVER" } });
    if (take.status === 200) {
      expect(take.json.banner).toContain("TAKEOVER");
      const asVendor = await req("/api/v1/vendor/me", { db, token: take.json.vendorToken });
      expect(asVendor.status).toBe(200);
      const audit = await req("/api/v1/vendor/audit", { db, token: take.json.vendorToken });
      expect(audit.json.audit.some((a: any) => a.action === "takeover_start")).toBe(true);
      const end = await req(`/api/v1/nexus/takeover/${take.json.takeoverId}/end`, { db, method: "POST", token: nt, body: {} });
      expect(end.json.ended).toBe(true);
      const revoked = await req("/api/v1/vendor/me", { db, token: take.json.vendorToken });
      expect(revoked.status).toBe(401);
    } else {
      // demo nexus is not super_admin in seed: guard holds, documented
      expect(take.status).toBe(403);
    }
    const analytics = await req("/api/v1/nexus/analytics", { db, token: nt });
    expect(analytics.json.funnel.live_deals).toBeGreaterThanOrEqual(1);
    const customers = await req("/api/v1/nexus/customers", { db, token: nt });
    expect(customers.json.customers.length).toBeGreaterThanOrEqual(1);
    // guarantee: customer claims demo deal then opens case
    const cust = await req("/api/v1/auth/customer/signup", { db, method: "POST",
      body: { name: "Guarantee Cust", mobile: "9843333333", email: "u9843333333@example.com", password: "password123", consent: true } });
    await req("/api/v1/auth/email-verification/verify", { db, method: "POST",
      body: { token: cust.json.emailVerification.testToken } });
    const otp = await req("/api/v1/auth/otp/send", { db, method: "POST", token: cust.json.token, body: { destination: "9843333333", channel: "sms" } });
    await req("/api/v1/auth/otp/verify", { db, method: "POST", token: cust.json.token, body: { destination: "9843333333", code: otp.json.testCode } });
    const claim = await req("/api/v1/claims", { db, method: "POST", token: cust.json.token, body: { dealId: "demo_deal", slotId: "demo_slot_2" } });
    const gua = await req(`/api/v1/claims/${claim.json.claim.id}/guarantee`, { db, method: "POST", token: cust.json.token,
      body: { reason: "Vendor refused to honour the deal price" } });
    expect(gua.status).toBe(201);
    const resolved = await req(`/api/v1/nexus/guarantee/${gua.json.id}/resolve`, { db, method: "POST", token: nt,
      body: { resolution: "points_credit", points: 200 } });
    expect(resolved.json.resolution).toBe("points_credit");
    const me = await req("/api/v1/me", { db, token: cust.json.token });
    expect(me.json.user.pointsBalance).toBe(200);
    // community approve awards scout points
    const com = await req("/api/v1/community", { db, method: "POST", token: cust.json.token,
      body: { title: "Spotted spa deal", vendorName: "Spa X", dealPricePaisa: 100000 } });
    const mod = await req(`/api/v1/nexus/community/${com.json.id}/moderate`, { db, method: "POST", token: nt, body: { approve: true } });
    expect(mod.json.status).toBe("approved");
    const pub = await req("/api/v1/community", { db });
    expect(pub.json.community).toHaveLength(1);
    const vote = await req(`/api/v1/community/${com.json.id}/vote`, { db, method: "POST", token: cust.json.token, body: {} });
    expect(vote.json.votes).toBe(1);
  });
});

describe("Batch D vendor analytics/staff/API + Plus promo/early", () => {
  it("analytics peak/offpeak, staff, api key integration, promo trial, early access gate", async () => {
    const db = makeD1();
    keepLegacyOffers(db);
    const vendor = await req("/api/v1/vendor/auth/login", { db, method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const vt = vendor.json.token;
    const analytics = await req("/api/v1/vendor/analytics", { db, token: vt });
    expect(analytics.json.periods.total).toBeDefined();
    expect(analytics.json.hourly).toHaveLength(24);
    expect(analytics.json.recommendations.length).toBeGreaterThan(0);
    const branch = await req("/api/v1/vendor/branches", { db, method: "POST", token: vt,
      body: { name: "Patan Branch", area: "Jhamsikhel", city: "Kathmandu Valley" } });
    expect(branch.status).toBe(201);
    const staff = await req("/api/v1/vendor/staff", { db, method: "POST", token: vt,
      body: { name: "Counter Staff", email: "staff@test.local", password: "password123", role: "staff" } });
    expect(staff.status).toBe(201);
    const staffLogin = await req("/api/v1/vendor/auth/login", { db, method: "POST",
      body: { email: "staff@test.local", password: "password123" } });
    expect(staffLogin.json.role).toBe("staff");
    const staffKey = await req("/api/v1/vendor/api-keys", { db, method: "POST", token: staffLogin.json.token,
      body: { name: "Nope" } });
    expect(staffKey.status).toBe(403);
    const key = await req("/api/v1/vendor/api-keys", { db, method: "POST", token: vt,
      body: { name: "POS", scopes: ["offers:read"] } });
    expect(key.status).toBe(201);
    expect(key.json.apiKey).toMatch(/^sg_live_/);
    const integration = await app.request("/api/v1/integration/offers",
      { headers: { "x-api-key": key.json.apiKey } }, { DB: db, APP_ENV: "test" });
    expect(integration.status).toBe(200);
    const badKey = await app.request("/api/v1/integration/offers",
      { headers: { "x-api-key": "sg_live_wrong" } }, { DB: db, APP_ENV: "test" });
    expect(badKey.status).toBe(401);
    // promo trial + early access
    const nexus = await req("/api/v1/nexus/auth/login", { db, method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    const promo = await req("/api/v1/nexus/plus/promos", { db, method: "POST", token: nexus.json.token,
      body: { code: "FOUNDING30", trialDays: 30, maxRedemptions: 100 } });
    expect(promo.status).toBe(201);
    const earlyOffer = await req("/api/v1/vendor/offers", { db, method: "POST", token: vt, body: {
      title: "Plus early spa", normalPricePaisa: 200000, dealPricePaisa: 100000, quantityTotal: 5,
      paymentMode: "pay_at_venue", publish: true, plusEarlyAccessMinutes: 600, memberPricePaisa: 90000,
      termsInclusions: "60 min", redemptionMethod: "Show code" } });
    expect(earlyOffer.status).toBe(201);
    const cust = await req("/api/v1/auth/customer/signup", { db, method: "POST",
      body: { name: "Early Cust", mobile: "9844444444", email: "u9844444444@example.com", password: "password123", consent: true } });
    const blocked = await req("/api/v1/claims", { db, method: "POST", token: cust.json.token,
      body: { dealId: earlyOffer.json.offer.id } });
    expect(blocked.status).toBe(403);
    expect(blocked.json.error).toBe("plus_early_access");
    const redeem = await req("/api/v1/plus/promo/redeem", { db, method: "POST", token: cust.json.token,
      body: { code: "founding30" } });
    expect(redeem.json.kind).toBe("trial");
    const claim = await req("/api/v1/claims", { db, method: "POST", token: cust.json.token,
      body: { dealId: earlyOffer.json.offer.id } });
    expect(claim.status).toBe(201);
    expect(claim.json.claim.balanceDuePaisa).toBe(90000); // member price
    const settings = await req("/api/v1/nexus/settings", { db, method: "PATCH", token: nexus.json.token,
      body: { foundingPriceTest: true, paymentDetails: { esewa: "98XXXXXXXX" } } });
    expect(settings.json.plusPrices.monthlyPaisa).toBe(19900);
    const plans = await req("/api/v1/plus/plans", { db });
    expect(plans.json.payment.detailsPublished).toBe(true);
  });
});

describe("Password change + Nexus one-time reset tokens (no email provider)", () => {
  it("customer/vendor/Nexus change, vendor+customer forgot via Nexus token, break-glass", async () => {
    const db: any = makeD1();
    // Migration 005 is idempotent on top of schema.sql.
    const migration = readFileSync(join(process.cwd(), "database", "migrations", "005-password-reset.sql"), "utf8");
    db.raw.exec(migration); db.raw.exec(migration);

    // --- customer profile change: current required, other sessions revoked
    const signup = await req("/api/v1/auth/customer/signup", { db, method: "POST",
      body: { name: "Pw Customer", mobile: "9844444444", email: "pw@test.local", password: "customer-old-1", consent: true } });
    expect(signup.status).toBe(201);
    const custToken = signup.json.token;
    const second = await req("/api/v1/auth/customer/login", { db, method: "POST",
      body: { identifier: "9844444444", password: "customer-old-1" } });
    expect(second.status).toBe(200);
    expect((await req("/api/v1/auth/password/change", { db, method: "POST", token: custToken,
      body: { currentPassword: "wrong-password", newPassword: "customer-new-1" } })).status).toBe(401);
    expect((await req("/api/v1/auth/password/change", { db, method: "POST", token: custToken,
      body: { currentPassword: "customer-old-1", newPassword: "customer-old-1" } })).status).toBe(422);
    const changed = await req("/api/v1/auth/password/change", { db, method: "POST", token: custToken,
      body: { currentPassword: "customer-old-1", newPassword: "customer-new-1" } });
    expect(changed.status).toBe(200);
    expect(changed.json.otherSessionsRevoked).toBeGreaterThanOrEqual(1);
    expect((await req("/api/v1/me", { db, token: second.json.token })).status).toBe(401);
    expect((await req("/api/v1/me", { db, token: custToken })).status).toBe(200);
    expect((await req("/api/v1/auth/customer/login", { db, method: "POST",
      body: { identifier: "9844444444", password: "customer-old-1" } })).status).toBe(401);
    expect((await req("/api/v1/auth/customer/login", { db, method: "POST",
      body: { identifier: "pw@test.local", password: "customer-new-1" } })).status).toBe(200);

    // --- forgot request: generic answer, no enumeration, ticket for Nexus
    const knownReq = await req("/api/v1/auth/password-reset/request", { db, method: "POST",
      body: { kind: "vendor", identifier: "demo-vendor@savegara.local", contactNote: "Call owner mobile" } });
    const unknownReq = await req("/api/v1/auth/password-reset/request", { db, method: "POST",
      body: { kind: "vendor", identifier: "nobody@test.local" } });
    expect(knownReq.status).toBe(202);
    expect(unknownReq.status).toBe(202);
    expect(unknownReq.json.message).toBe(knownReq.json.message);
    expect(knownReq.json.message).toContain("No reset email/SMS was sent");

    const nexus = await req("/api/v1/nexus/auth/login", { db, method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    expect(nexus.status).toBe(200);
    const nToken = nexus.json.token;
    const support = await req("/api/v1/nexus/support", { db, token: nToken });
    const resetTickets = support.json.tickets.filter((t: any) => t.subject.startsWith("Password reset request"));
    expect(resetTickets).toHaveLength(1);
    expect(resetTickets[0].vendorId).toBe("demo_vendor");
    expect(resetTickets[0].vendorName).toContain("[DEMO]");

    // --- vendor token issuance: identity confirmation + super-admin only
    expect((await req("/api/v1/nexus/vendors/demo_vendor/password-reset-token", { db, method: "POST", token: nToken,
      body: { reason: "Called owner on registered mobile" } })).status).toBe(422);
    const issued = await req("/api/v1/nexus/vendors/demo_vendor/password-reset-token", { db, method: "POST", token: nToken,
      body: { reason: "Called owner on registered mobile, confirmed last deal", identityVerified: true } });
    expect(issued.status).toBe(201);
    const plain = issued.json.resetToken as string;
    expect(plain).toMatch(/^SGPR-[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}$/);
    expect(issued.json.warning).toContain("Shown once");
    // Stored hashed only, never plain.
    const stored = db.raw.prepare("SELECT token_hash FROM password_reset_tokens ORDER BY created_at DESC").get();
    expect(stored.token_hash).not.toContain(plain.replaceAll("-", ""));
    expect(stored.token_hash).toMatch(/^[0-9a-f]{64}$/);
    // Cooldown on re-issue.
    expect((await req("/api/v1/nexus/vendors/demo_vendor/password-reset-token", { db, method: "POST", token: nToken,
      body: { reason: "Again please, verified owner", identityVerified: true } })).status).toBe(429);

    // Wrong identifier / wrong token are generic failures.
    expect((await req("/api/v1/auth/password-reset/redeem", { db, method: "POST",
      body: { kind: "vendor", identifier: "other@test.local", token: plain, newPassword: "vendor-new-123" } })).status).toBe(400);
    expect((await req("/api/v1/auth/password-reset/redeem", { db, method: "POST",
      body: { kind: "vendor", identifier: "demo-vendor@savegara.local", token: "SGPR-00000-00000-00000-00000", newPassword: "vendor-new-123" } })).status).toBe(400);
    // Correct token (typed lowercase, no hyphens) resets once.
    const redeemed = await req("/api/v1/auth/password-reset/redeem", { db, method: "POST",
      body: { kind: "vendor", identifier: "demo-vendor@savegara.local",
        token: plain.toLowerCase().replaceAll("-", ""), newPassword: "vendor-new-123" } });
    expect(redeemed.status).toBe(200);
    expect((await req("/api/v1/auth/password-reset/redeem", { db, method: "POST",
      body: { kind: "vendor", identifier: "demo-vendor@savegara.local", token: plain, newPassword: "vendor-new-456" } })).status).toBe(400);
    expect((await req("/api/v1/vendor/auth/login", { db, method: "POST",
      body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } })).status).toBe(401);
    const vendor = await req("/api/v1/vendor/auth/login", { db, method: "POST",
      body: { email: "demo-vendor@savegara.local", password: "vendor-new-123" } });
    expect(vendor.status).toBe(200);
    // Vendor-visible audit shows issuance + redemption, never the token.
    const vAudit = await req("/api/v1/vendor/audit", { db, token: vendor.json.token });
    const actions = vAudit.json.audit.map((a: any) => a.action);
    expect(actions).toContain("password_reset_token_issued");
    expect(actions).toContain("password_reset_redeemed");
    expect(JSON.stringify(vAudit.json)).not.toContain(plain);

    // Vendor signed-in change works; takeover session cannot change it.
    expect((await req("/api/v1/auth/password/change", { db, method: "POST", token: vendor.json.token,
      body: { currentPassword: "vendor-new-123", newPassword: "vendor-new-789" } })).status).toBe(200);
    const takeover = await req("/api/v1/nexus/vendors/demo_vendor/takeover", { db, method: "POST", token: nToken,
      body: { reason: "Check portal for vendor", confirm: "TAKEOVER" } });
    expect(takeover.status).toBe(200);
    expect((await req("/api/v1/auth/password/change", { db, method: "POST", token: takeover.json.vendorToken,
      body: { currentPassword: "vendor-new-789", newPassword: "vendor-hijack-1" } })).status).toBe(403);
    await req(`/api/v1/nexus/takeover/${takeover.json.takeoverId}/end`, { db, method: "POST", token: nToken, body: {} });

    // --- customer reset token issued by Nexus
    const custIssued = await req(`/api/v1/nexus/customers/${signup.json.user.id}/password-reset-token`,
      { db, method: "POST", token: nToken,
        body: { reason: "Verified mobile + last claim on call", identityVerified: true } });
    expect(custIssued.status).toBe(201);
    expect((await req("/api/v1/auth/password-reset/redeem", { db, method: "POST",
      body: { kind: "customer", identifier: "9844444444", token: custIssued.json.resetToken,
        newPassword: "customer-reset-1" } })).status).toBe(200);
    expect((await req("/api/v1/auth/customer/login", { db, method: "POST",
      body: { identifier: "9844444444", password: "customer-reset-1" } })).status).toBe(200);

    // --- Nexus: self-issue forbidden; other user via token; non-super cannot issue
    const me = await req("/api/v1/nexus/me", { db, token: nToken });
    expect(me.json.nexus.role).toBe("nexus_super_admin");
    expect((await req(`/api/v1/nexus/users/${me.json.nexus.id}/password-reset-token`,
      { db, method: "POST", token: nToken,
        body: { reason: "Trying to reset myself here", identityVerified: true } })).status).toBe(403);
    // Second Nexus user reusing the demo hash (password: demo-nexus-password).
    const demoHash = db.raw.prepare("SELECT password_hash FROM nexus_users WHERE id='demo_nexus'").get().password_hash;
    db.raw.prepare(`INSERT INTO nexus_users (id, name, email, password_hash, role, status, created_at, updated_at)
      VALUES ('nexus_second', 'Second Admin', 'second@savegara.local', ?, 'support_admin', 'active', ?, ?)`)
      .run(demoHash, new Date().toISOString(), new Date().toISOString());
    const secondNexus = await req("/api/v1/nexus/auth/login", { db, method: "POST",
      body: { email: "second@savegara.local", password: "demo-nexus-password" } });
    expect(secondNexus.status).toBe(200);
    expect((await req("/api/v1/nexus/vendors/demo_vendor/password-reset-token",
      { db, method: "POST", token: secondNexus.json.token,
        body: { reason: "Support admin trying to issue", identityVerified: true } })).status).toBe(403);
    const nexusIssued = await req("/api/v1/nexus/users/nexus_second/password-reset-token",
      { db, method: "POST", token: nToken,
        body: { reason: "Verified second admin in person", identityVerified: true } });
    expect(nexusIssued.status).toBe(201);
    // Nexus policy is 12+ and a short password does not burn the token.
    expect((await req("/api/v1/auth/password-reset/redeem", { db, method: "POST",
      body: { kind: "nexus", identifier: "second@savegara.local", token: nexusIssued.json.resetToken,
        newPassword: "short123" } })).status).toBe(422);
    expect((await req("/api/v1/auth/password-reset/redeem", { db, method: "POST",
      body: { kind: "nexus", identifier: "second@savegara.local", token: nexusIssued.json.resetToken,
        newPassword: "second-new-password" } })).status).toBe(200);
    expect((await req("/api/v1/nexus/overview", { db, token: secondNexus.json.token })).status).toBe(401);
    expect((await req("/api/v1/nexus/auth/login", { db, method: "POST",
      body: { email: "second@savegara.local", password: "second-new-password" } })).status).toBe(200);

    // --- expiry + attempt limit invalidate tokens
    db.raw.prepare("UPDATE password_reset_tokens SET created_at=? WHERE account_id=?")
      .run(new Date(Date.now() - 120_000).toISOString(), signup.json.user.id);
    const expiring = await req(`/api/v1/nexus/customers/${signup.json.user.id}/password-reset-token`,
      { db, method: "POST", token: nToken,
        body: { reason: "Verified customer again on call", identityVerified: true } });
    expect(expiring.status).toBe(201);
    db.raw.prepare("UPDATE password_reset_tokens SET expires_at=? WHERE token_hash=(SELECT token_hash FROM password_reset_tokens ORDER BY created_at DESC LIMIT 1)")
      .run(new Date(Date.now() - 1000).toISOString());
    expect((await req("/api/v1/auth/password-reset/redeem", { db, method: "POST",
      body: { kind: "customer", identifier: "9844444444", token: expiring.json.resetToken,
        newPassword: "customer-reset-2" } })).status).toBe(400);

    // Superseded tokens die; 5 wrong attempts invalidate the live token.
    const backdate = () => db.raw.prepare("UPDATE password_reset_tokens SET created_at=? WHERE account_id=?")
      .run(new Date(Date.now() - 120_000).toISOString(), signup.json.user.id);
    backdate();
    const firstToken = await req(`/api/v1/nexus/customers/${signup.json.user.id}/password-reset-token`,
      { db, method: "POST", token: nToken,
        body: { reason: "Verified customer, first token", identityVerified: true } });
    backdate();
    const secondToken = await req(`/api/v1/nexus/customers/${signup.json.user.id}/password-reset-token`,
      { db, method: "POST", token: nToken,
        body: { reason: "Verified customer, replacement token", identityVerified: true } });
    expect(secondToken.status).toBe(201);
    expect((await req("/api/v1/auth/password-reset/redeem", { db, method: "POST",
      body: { kind: "customer", identifier: "9844444444", token: firstToken.json.resetToken,
        newPassword: "customer-reset-3" } })).status).toBe(400);
    for (let i = 0; i < 5; i++) {
      expect((await req("/api/v1/auth/password-reset/redeem", { db, method: "POST",
        body: { kind: "customer", identifier: "9844444444", token: "SGPR-11111-11111-11111-11111",
          newPassword: "customer-reset-3" } })).status).toBe(400);
    }
    expect((await req("/api/v1/auth/password-reset/redeem", { db, method: "POST",
      body: { kind: "customer", identifier: "9844444444", token: secondToken.json.resetToken,
        newPassword: "customer-reset-3" } })).status).toBe(400);

    // --- Nexus signed-in change (12+) then sole-owner break-glass
    expect((await req("/api/v1/auth/password/change", { db, method: "POST", token: nToken,
      body: { currentPassword: "demo-nexus-password", newPassword: "short123" } })).status).toBe(422);
    expect((await req("/api/v1/auth/password/change", { db, method: "POST", token: nToken,
      body: { currentPassword: "demo-nexus-password", newPassword: "nexus-changed-123" } })).status).toBe(200);
    // Break-glass off without the secret, wrong secret refused, right secret resets.
    expect((await req("/api/v1/nexus/auth/password-reset/break-glass", { db, method: "POST",
      body: { email: "demo-nexus@savegara.local", setupToken: "x".repeat(40), newPassword: "nexus-breakglass-1" } })).status).toBe(503);
    const secret = "test-break-glass-secret-0123456789abcdef";
    expect((await req("/api/v1/nexus/auth/password-reset/break-glass", { db, method: "POST",
      env: { SETUP_TOKEN: secret },
      body: { email: "demo-nexus@savegara.local", setupToken: "wrong-secret-value-0123456789abcd", newPassword: "nexus-breakglass-1" } })).status).toBe(401);
    const bg = await req("/api/v1/nexus/auth/password-reset/break-glass", { db, method: "POST",
      env: { SETUP_TOKEN: secret },
      body: { email: "demo-nexus@savegara.local", setupToken: secret, newPassword: "nexus-breakglass-1" } });
    expect(bg.status).toBe(200);
    expect(bg.json.message).toContain("delete the SETUP_TOKEN secret");
    expect((await req("/api/v1/nexus/overview", { db, token: nToken })).status).toBe(401);
    expect((await req("/api/v1/nexus/auth/login", { db, method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "nexus-changed-123" } })).status).toBe(401);
    expect((await req("/api/v1/nexus/auth/login", { db, method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "nexus-breakglass-1" } })).status).toBe(200);
  });
});

describe("Self-service password reset by email (Resend)", () => {
  const RESEND_ENV = {
    RESEND_API_KEY: "re_test_key_0123456789",
    EMAIL_FROM: "SaveGara <no-reply@savegara.com>",
    APP_BASE_URL: "https://app.savegara.com",
  };
  /** Capture Resend API calls instead of sending real email. */
  function stubResend(status = 200) {
    const calls: { url: string; init: any }[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (url: any, init: any) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify(status === 200 ? { id: "email_test_1" } : { message: "domain not verified" }),
        { status, headers: { "content-type": "application/json" } });
    }) as any;
    return { calls, restore: () => { globalThis.fetch = original; } };
  }
  const linkToken = (call: any) =>
    JSON.parse(call.init.body).text.match(/reset-password\?token=([0-9a-f]{64})/)[1];

  it("vendor/customer/Nexus forgot → emailed link → reset; generic, hashed, single-use, rate-limited", async () => {
    const db: any = makeD1();
    const resend = stubResend();
    try {
      // Status endpoint: configured vs not, reveals nothing about accounts.
      expect((await req("/api/v1/auth/password-reset/status", { db, env: RESEND_ENV })).json.emailResetAvailable).toBe(true);
      expect((await req("/api/v1/auth/password-reset/status", { db })).json.emailResetAvailable).toBe(false);

      // --- vendor: known vs unknown identical generic 202, one email sent
      const vendorLogin = await req("/api/v1/vendor/auth/login", { db, method: "POST",
        body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
      expect(vendorLogin.status).toBe(200);
      const known = await req("/api/v1/auth/password-reset/request", { db, method: "POST", env: RESEND_ENV,
        body: { kind: "vendor", identifier: "demo-vendor@savegara.local" } });
      const unknown = await req("/api/v1/auth/password-reset/request", { db, method: "POST", env: RESEND_ENV,
        body: { kind: "vendor", identifier: "nobody@test.local" } });
      expect(known.status).toBe(202);
      expect(unknown.status).toBe(202);
      expect(unknown.json).toEqual(known.json);
      expect(known.json.message).toContain("reset link has been sent");
      expect(resend.calls).toHaveLength(1);
      const call = resend.calls[0];
      expect(call.url).toBe("https://api.resend.com/emails");
      expect(call.init.headers.authorization).toBe("Bearer re_test_key_0123456789");
      const sent = JSON.parse(call.init.body);
      expect(sent.from).toBe("SaveGara <no-reply@savegara.com>");
      expect(sent.to).toEqual(["demo-vendor@savegara.local"]);
      expect(sent.text).toContain("https://app.savegara.com/reset-password?token=");
      expect(sent.html).toContain("Reset my password");
      const vendorToken = linkToken(call);
      // Stored hashed only, never the plain token.
      const stored = db.raw.prepare(
        "SELECT token_hash, reason, created_by_nexus_id FROM password_reset_tokens ORDER BY created_at DESC").get();
      expect(stored.token_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(stored.token_hash).not.toBe(vendorToken);
      expect(stored.reason).toBe("self_service_email");
      expect(stored.created_by_nexus_id).toBeNull();

      // Immediate second request: generic, NO second email, first link lives.
      const again = await req("/api/v1/auth/password-reset/request", { db, method: "POST", env: RESEND_ENV,
        body: { kind: "vendor", identifier: "demo-vendor@savegara.local" } });
      expect(again.json).toEqual(known.json);
      expect(resend.calls).toHaveLength(1);

      // Wrong token generic 400; same-as-old 422 without burning the link.
      expect((await req("/api/v1/auth/password-reset/redeem-link", { db, method: "POST",
        body: { token: "0".repeat(64), newPassword: "vendor-emailed-1" } })).status).toBe(400);
      expect((await req("/api/v1/auth/password-reset/redeem-link", { db, method: "POST",
        body: { token: vendorToken, newPassword: "demo-vendor-password" } })).status).toBe(422);
      const redeemed = await req("/api/v1/auth/password-reset/redeem-link", { db, method: "POST",
        body: { token: vendorToken, newPassword: "vendor-emailed-1" } });
      expect(redeemed.status).toBe(200);
      expect(redeemed.json.kind).toBe("vendor");
      expect(redeemed.json.signInPath).toBe("/vendor");
      // Single use + all sessions revoked + old password dead.
      expect((await req("/api/v1/auth/password-reset/redeem-link", { db, method: "POST",
        body: { token: vendorToken, newPassword: "vendor-emailed-2" } })).status).toBe(400);
      expect((await req("/api/v1/vendor/me", { db, token: vendorLogin.json.token })).status).toBe(401);
      expect((await req("/api/v1/vendor/auth/login", { db, method: "POST",
        body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } })).status).toBe(401);
      expect((await req("/api/v1/vendor/auth/login", { db, method: "POST",
        body: { email: "demo-vendor@savegara.local", password: "vendor-emailed-1" } })).status).toBe(200);

      // --- customer: identifier may be mobile, link goes to account email
      const signup = await req("/api/v1/auth/customer/signup", { db, method: "POST",
        body: { name: "Email Cust", mobile: "9845555555", email: "cust@test.local",
          password: "customer-old-1", consent: true } });
      expect(signup.status).toBe(201);
      const custReq = await req("/api/v1/auth/password-reset/request", { db, method: "POST", env: RESEND_ENV,
        body: { kind: "customer", identifier: "9845555555" } });
      expect(custReq.status).toBe(202);
      expect(resend.calls).toHaveLength(2);
      expect(JSON.parse(resend.calls[1].init.body).to).toEqual(["cust@test.local"]);
      const custToken = linkToken(resend.calls[1]);
      // Expired link refused.
      db.raw.prepare("UPDATE password_reset_tokens SET expires_at=? WHERE reason='self_service_email' AND account_id=?")
        .run(new Date(Date.now() - 1000).toISOString(), signup.json.user.id);
      expect((await req("/api/v1/auth/password-reset/redeem-link", { db, method: "POST",
        body: { token: custToken, newPassword: "customer-emailed-1" } })).status).toBe(400);
      // Fresh link (backdate cooldown) resets.
      db.raw.prepare("UPDATE password_reset_tokens SET created_at=? WHERE account_id=?")
        .run(new Date(Date.now() - 120_000).toISOString(), signup.json.user.id);
      await req("/api/v1/auth/password-reset/request", { db, method: "POST", env: RESEND_ENV,
        body: { kind: "customer", identifier: "cust@test.local" } });
      expect(resend.calls).toHaveLength(3);
      const custToken2 = linkToken(resend.calls[2]);
      expect(custToken2).not.toBe(custToken);
      expect((await req("/api/v1/auth/password-reset/redeem-link", { db, method: "POST",
        body: { token: custToken2, newPassword: "customer-emailed-1" } })).status).toBe(200);
      expect((await req("/api/v1/auth/customer/login", { db, method: "POST",
        body: { identifier: "9845555555", password: "customer-emailed-1" } })).status).toBe(200);

      // --- legacy customer with NO email (pre-025): generic 202, no email,
      // Nexus ticket fallback. New signups cannot do this: email is required.
      expect((await req("/api/v1/auth/customer/signup", { db, method: "POST",
        body: { name: "No Email Cust", mobile: "9846666666", password: "customer-old-1", consent: true } })).status).toBe(422);
      db.raw.prepare(`INSERT INTO users (id,name,mobile,password_hash,consent_at,created_at,updated_at)
        VALUES ('legacy_no_email','No Email Cust','9846666666','x',?,?,?)`)
        .run(new Date().toISOString(), new Date().toISOString(), new Date().toISOString());
      const noEmailReq = await req("/api/v1/auth/password-reset/request", { db, method: "POST", env: RESEND_ENV,
        body: { kind: "customer", identifier: "9846666666", contactNote: "Call my mobile" } });
      expect(noEmailReq.status).toBe(202);
      expect(noEmailReq.json).toEqual(known.json);
      expect(resend.calls).toHaveLength(3);
      const ticket = db.raw.prepare(
        "SELECT body FROM support_tickets WHERE subject='Password reset request (customer)' ORDER BY created_at DESC").get();
      expect(ticket.body).toContain("no email address on the account");

      // --- Nexus: emailed link, 12+ policy without burning the token
      const nexusReq = await req("/api/v1/auth/password-reset/request", { db, method: "POST", env: RESEND_ENV,
        body: { kind: "nexus", identifier: "demo-nexus@savegara.local" } });
      expect(nexusReq.status).toBe(202);
      expect(resend.calls).toHaveLength(4);
      expect(JSON.parse(resend.calls[3].init.body).to).toEqual(["demo-nexus@savegara.local"]);
      const nexusToken = linkToken(resend.calls[3]);
      expect((await req("/api/v1/auth/password-reset/redeem-link", { db, method: "POST",
        body: { token: nexusToken, newPassword: "short123" } })).status).toBe(422);
      const nexusRedeemed = await req("/api/v1/auth/password-reset/redeem-link", { db, method: "POST",
        body: { token: nexusToken, newPassword: "nexus-emailed-123" } });
      expect(nexusRedeemed.status).toBe(200);
      expect(nexusRedeemed.json.signInPath).toBe("/nexus");
      expect((await req("/api/v1/nexus/auth/login", { db, method: "POST",
        body: { email: "demo-nexus@savegara.local", password: "nexus-emailed-123" } })).status).toBe(200);

      // Audit trail: sent + redeemed by email link, token never in audit.
      const audits = db.raw.prepare(
        "SELECT action, details_json FROM audit_log WHERE action LIKE 'password_reset%'").all();
      const actions = audits.map((a: any) => a.action);
      expect(actions).toContain("password_reset_email_sent");
      expect(actions).toContain("password_reset_redeemed");
      expect(JSON.stringify(audits)).not.toContain(vendorToken);
      expect(JSON.stringify(audits)).toContain("email_link");
    } finally { resend.restore(); }
  });

  it("Resend failure: generic 202, token invalidated, Nexus fallback ticket", async () => {
    const db: any = makeD1();
    const resend = stubResend(403);
    try {
      const r = await req("/api/v1/auth/password-reset/request", { db, method: "POST", env: RESEND_ENV,
        body: { kind: "vendor", identifier: "demo-vendor@savegara.local" } });
      expect(r.status).toBe(202);
      expect(r.json.message).toContain("reset link has been sent"); // generic: no enumeration via failure either
      expect(resend.calls).toHaveLength(1);
      const row = db.raw.prepare(
        "SELECT invalidated_at, used_at FROM password_reset_tokens ORDER BY created_at DESC").get();
      expect(row.invalidated_at).not.toBeNull();
      expect(row.used_at).toBeNull();
      const ticket = db.raw.prepare(
        "SELECT body FROM support_tickets WHERE subject='Password reset request (vendor)'").get();
      expect(ticket.body).toContain("email provider rejected the send");
      // Even the (undelivered) link token cannot be redeemed.
      const token = linkToken(resend.calls[0]);
      expect((await req("/api/v1/auth/password-reset/redeem-link", { db, method: "POST",
        body: { token, newPassword: "vendor-emailed-1" } })).status).toBe(400);
    } finally { resend.restore(); }
  });

  it("not configured: honest message, no email attempted, Nexus ticket fallback", async () => {
    const db: any = makeD1();
    const resend = stubResend();
    try {
      const r = await req("/api/v1/auth/password-reset/request", { db, method: "POST",
        body: { kind: "nexus", identifier: "demo-nexus@savegara.local" } });
      expect(r.status).toBe(202);
      expect(r.json.emailResetAvailable).toBe(false);
      expect(r.json.message).toContain("No reset email/SMS was sent");
      expect(resend.calls).toHaveLength(0);
      const ticket = db.raw.prepare(
        "SELECT body FROM support_tickets WHERE subject='Password reset request (nexus)'").get();
      expect(ticket.body).toContain("email provider not configured yet");
    } finally { resend.restore(); }
  });

  it("vendor agreement v2.1 portal sign: public text, signup acceptance, re-accept after version change", async () => {
    const db: any = makeD1();
    const pub = await req("/api/v1/vendor-contract", { db });
    expect(pub.status).toBe(200);
    expect(pub.json.version).toBe("2.1-draft");
    expect(pub.json.sections.join(" ")).toContain("No binding period");
    expect(pub.json.sections.join(" ")).toContain("pay-at-venue deals have no commission");
    expect(pub.json.summaryNp).toContain("bandhan chhaina");
    expect(pub.json.onePage.promises.flat().join(" ")).toContain("No binding period");
    expect(pub.json.fullClauses).toHaveLength(14);
    expect(pub.json.downloads.onePagePdf).toBe("/contracts/savegara-vendor-contract-one-page.pdf");
    expect(pub.json.downloads.summaryAndFullPdf).toContain("summary-and-full");
    expect(pub.json.contentHash).toMatch(/^[0-9a-f]{64}$/);

    const reg = await req("/api/v1/vendor/auth/signup", { db, method: "POST", body: {
      businessName: "Growth Spa", ownerName: "Owner", email: "growth@test.local",
      mobile: "9844444444", password: "password123", category: "spa",
      contractAccepted: true, signerName: "Owner" } });
    expect(reg.status).toBe(201);
    const me = await req("/api/v1/vendor/me", { db, token: reg.json.token });
    expect(me.json.vendor.contractSigned).toBe(true);
    expect(me.json.vendor.contractVersion).toBe("2.1-draft");
    expect(me.json.vendor.contractAcceptance.signerName).toBe("Owner");
    expect(me.json.vendor.contractAcceptance.acceptedAt).toBeTruthy();
    expect(me.json.vendor.contractAcceptance.contentHash).toBe(pub.json.contentHash);
    const acc = db.raw.prepare(
      "SELECT ca.content_hash, ct.version FROM contract_acceptances ca JOIN contracts ct ON ct.id=ca.contract_id WHERE ca.vendor_id=?")
      .get(reg.json.vendor.id);
    expect(acc.version).toBe("2.1-draft");
    expect(acc.content_hash).toMatch(/^[0-9a-f]{64}$/);

    // Simulate an older-version-only vendor: current version shows unsigned,
    // then the accept endpoint signs it. Unauthenticated accept is refused.
    db.raw.prepare("DELETE FROM contract_acceptances WHERE vendor_id=?").run(reg.json.vendor.id);
    const me2 = await req("/api/v1/vendor/me", { db, token: reg.json.token });
    expect(me2.json.vendor.contractSigned).toBe(false);
    expect((await req("/api/v1/vendor/contract/accept", { db, method: "POST",
      body: { signerName: "Owner", contractAccepted: true } })).status).toBe(401);
    const accept = await req("/api/v1/vendor/contract/accept", { db, method: "POST", token: reg.json.token,
      body: { signerName: "Owner", contractAccepted: true } });
    expect(accept.status).toBe(200);
    expect(accept.json.contractSigned).toBe(true);
    expect(accept.json.contractAcceptance.signerName).toBe("Owner");
    expect(accept.json.contractAcceptance.version).toBe("2.1-draft");
    // Idempotent re-sign keeps original record, no duplicate row.
    const again = await req("/api/v1/vendor/contract/accept", { db, method: "POST", token: reg.json.token,
      body: { signerName: "Someone Else", contractAccepted: true } });
    expect(again.json.contractAcceptance.signerName).toBe("Owner");
    expect(db.raw.prepare("SELECT COUNT(*) n FROM contract_acceptances WHERE vendor_id=?").get(reg.json.vendor.id).n).toBe(1);
    const me3 = await req("/api/v1/vendor/me", { db, token: reg.json.token });
    expect(me3.json.vendor.contractSigned).toBe(true);
  });

  it("parity batch1: slots, accept/decline, private messages, filters, payout mark-paid", async () => {
    const db: any = makeD1();
    keepLegacyOffers(db);
    const vendor = await req("/api/v1/vendor/auth/login", { db, method: "POST",
      body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const vToken = vendor.json.token;
    const offer = await req("/api/v1/vendor/offers", { db, method: "POST", token: vToken, body: {
      title: "Parity Slot Massage", normalPricePaisa: 400000, dealPricePaisa: 200000,
      quantityTotal: 10, paymentMode: "pay_at_venue", publish: true, bookable: true, acceptRequired: true,
      termsInclusions: "60 minutes included", redemptionMethod: "Show QR/code at reception",
      expiresAt: new Date(Date.now() + 12 * 3600_000).toISOString(),
    } });
    expect(offer.status).toBe(201);
    const dealId = offer.json.offer.id;
    const slot = await req(`/api/v1/vendor/offers/${dealId}/slots`, { db, method: "POST", token: vToken,
      body: { date: "2027-01-05", startsAt: "10:00", endsAt: "11:00", capacity: 2 } });
    expect(slot.status).toBe(201);
    expect(slot.json.slot.capacityLeft).toBe(2);
    const dupSlot = await req(`/api/v1/vendor/offers/${dealId}/slots`, { db, method: "POST", token: vToken,
      body: { date: "2027-01-05", startsAt: "10:00", capacity: 2 } });
    expect(dupSlot.status).toBe(409);
    const detail = await req(`/api/v1/deals/${dealId}`, { db });
    expect(detail.json.deal.bookable).toBe(true);
    expect(detail.json.deal.acceptRequired).toBe(true);
    expect(detail.json.deal.bookableSlots).toHaveLength(1);
    // richer filters
    const filtered = await req("/api/v1/deals?payment_mode=pay_at_venue&bookable=1&ending_within_hours=24&min_discount=40&max_price_paisa=250000", { db });
    expect(filtered.json.deals.some((d: any) => d.id === dealId)).toBe(true);
    const excluded = await req("/api/v1/deals?payment_mode=token&bookable=1", { db });
    expect(excluded.json.deals.some((d: any) => d.id === dealId)).toBe(false);

    const cust = await req("/api/v1/auth/customer/signup", { db, method: "POST",
      body: { name: "Parity Customer", mobile: "+46701112233", email: "u46701112233@example.com", password: "password123", consent: true } });
    const cToken = cust.json.token;
    const claim = await req("/api/v1/claims", { db, method: "POST", token: cToken,
      body: { dealId, slotId: slot.json.slot.id, partySize: 2 } });
    expect(claim.status).toBe(201);
    expect(claim.json.claim.status).toBe("pending_acceptance");
    // private messaging both ways; stranger cannot read
    const msg = await req(`/api/v1/claims/${claim.json.claim.id}/messages`, { db, method: "POST", token: cToken,
      body: { body: "Can we come 10 minutes late?" } });
    expect(msg.status).toBe(201);
    const vMsgs = await req(`/api/v1/claims/${claim.json.claim.id}/messages`, { db, token: vToken });
    expect(vMsgs.json.messages[0].body).toContain("10 minutes");
    expect(JSON.stringify(vMsgs.json)).not.toContain("+46701112233");
    const stranger = await req("/api/v1/auth/customer/signup", { db, method: "POST",
      body: { name: "Stranger", mobile: "+46704445566", email: "u46704445566@example.com", password: "password123", consent: true } });
    expect((await req(`/api/v1/claims/${claim.json.claim.id}/messages`, { db, token: stranger.json.token })).status).toBe(404);
    // decline restores quantity + slot, reason becomes message
    const decline = await req(`/api/v1/vendor/orders/${claim.json.claim.id}/decline`, { db, method: "POST", token: vToken,
      body: { reason: "Therapist sick today" } });
    expect(decline.json.claim.status).toBe("cancelled");
    const slotsAfter = await req(`/api/v1/vendor/offers/${dealId}/slots`, { db, token: vToken });
    expect(slotsAfter.json.slots[0].booked).toBe(0);
    const detailAfter = await req(`/api/v1/deals/${dealId}`, { db });
    expect(detailAfter.json.deal.quantityLeft).toBe(10);
    const cMsgs = await req(`/api/v1/claims/${claim.json.claim.id}/messages`, { db, token: cToken });
    expect(cMsgs.json.messages.some((m: any) => m.body.includes("Therapist sick"))).toBe(true);

    // claim again -> accept -> redeem by QR payload
    const claim2 = await req("/api/v1/claims", { db, method: "POST", token: cToken,
      body: { dealId, slotId: slot.json.slot.id, partySize: 1 } });
    expect(claim2.status).toBe(201);
    const accept = await req(`/api/v1/vendor/orders/${claim2.json.claim.id}/accept`, { db, method: "POST", token: vToken, body: {} });
    expect(accept.json.claim.status).toBe("issued");
    const redeem = await req("/api/v1/vendor/orders/redeem", { db, method: "POST", token: vToken,
      body: { claimCode: `SAVEGARA:${claim2.json.claim.claimCode}` } });
    expect(redeem.json.claim.status).toBe("redeemed");

    // payout mark-paid: seed a released payout, Nexus records actual send
    db.raw.prepare("UPDATE claims SET payout_status='released', vendor_payable_paisa=150000, commission_paisa=20000 WHERE id=?")
      .run(claim2.json.claim.id);
    const nexus = await req("/api/v1/nexus/auth/login", { db, method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    const money = await req("/api/v1/nexus/money", { db, token: nexus.json.token });
    expect(money.json.payoutQueue.some((q: any) => q.claimId === claim2.json.claim.id)).toBe(true);
    const noConfirm = await req(`/api/v1/nexus/payouts/${claim2.json.claim.id}/mark-paid`, { db, method: "POST",
      token: nexus.json.token, body: { method: "bank", reference: "TXN-1" } });
    expect(noConfirm.status).toBe(422);
    const paid = await req(`/api/v1/nexus/payouts/${claim2.json.claim.id}/mark-paid`, { db, method: "POST",
      token: nexus.json.token, body: { method: "bank", reference: "TXN-123", confirmSent: true } });
    expect(paid.json.payoutStatus).toBe("paid_out");
    const paidAgain = await req(`/api/v1/nexus/payouts/${claim2.json.claim.id}/mark-paid`, { db, method: "POST",
      token: nexus.json.token, body: { method: "bank", reference: "TXN-124", confirmSent: true } });
    expect(paidAgain.status).toBe(409);
    const ledger = db.raw.prepare("SELECT entry_kind, method, reference FROM payout_ledger WHERE claim_id=? AND entry_kind='paid_out'").get(claim2.json.claim.id);
    expect(ledger.reference).toBe("TXN-123");
    const vNotes = await req("/api/v1/notifications", { db, token: vToken });
    expect(vNotes.json.notifications.some((n: any) => n.kind === "payout_paid")).toBe(true);
  });

});

describe("Parity batch 2: copywriter, gallery/video, price proof, documents/hours/payout, CSV, SEO", () => {
  it("full batch2 flow with honest limits", async () => {
    const db = makeD1(); const media = makeR2();
    const vendor = await req("/api/v1/vendor/auth/login", { db, method: "POST",
      body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const vToken = vendor.json.token;
    const nexus = await req("/api/v1/nexus/auth/login", { db, method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    const nToken = nexus.json.token;
    const vendorId = vendor.json.vendor.id;

    // Copywriter: template, labelled not-AI, uses only typed facts
    const copy = await req("/api/v1/vendor/copywriter", { db, method: "POST", token: vToken, body: {
      title: "Full Body Massage", normalPricePaisa: 450000, dealPricePaisa: 350000,
      inclusions: "60 minutes, towel and tea", language: "roman_np" } });
    expect(copy.status).toBe(200);
    expect(copy.json.engine).toBe("template"); expect(copy.json.aiModel).toBe(false);
    expect(copy.json.discountPct).toBe(22);
    expect(copy.json.variants.length).toBeGreaterThanOrEqual(2);
    expect(copy.json.honestNote).toContain("not an AI model");
    expect((await req("/api/v1/vendor/copywriter", { db, method: "POST", body: { title: "No auth offer" } })).status).toBe(401);

    // Multi-photo + video offer; bad video refused
    const badVideo = await req("/api/v1/vendor/offers", { db, method: "POST", token: vToken, body: {
      title: "Bad Video Deal", normalPricePaisa: 200000, dealPricePaisa: 100000, quantityTotal: 5,
      paymentMode: "pay_at_venue", termsInclusions: "Included items listed",
      redemptionMethod: "Show code", videoUrl: "https://evil.example/movie.mov" } });
    expect(badVideo.status).toBe(422);
    const offer = await req("/api/v1/vendor/offers", { db, method: "POST", token: vToken, body: {
      title: "Gallery Massage", normalPricePaisa: 450000, dealPricePaisa: 350000, quantityTotal: 10,
      paymentMode: "pay_at_venue", publish: true,
      termsInclusions: "60 minutes, towel and tea", redemptionMethod: "Show Wallet code",
      photoUrls: ["https://example.com/a.jpg", "https://example.com/b.jpg", "https://example.com/a.jpg"],
      videoUrl: "https://youtube.com/watch?v=abc123XYZ" } });
    expect(offer.status).toBe(201);
    const dealId = offer.json.offer.id;
    let detail = await req(`/api/v1/deals/${dealId}`, { db });
    expect(detail.json.deal.photoUrls).toEqual(["https://example.com/a.jpg", "https://example.com/b.jpg"]);
    expect(detail.json.deal.videoUrl).toContain("youtube.com");
    expect(detail.json.deal.priceProof.status).toBe("none");

    // Price proof: attest -> Nexus queue -> verify -> badge; price change resets
    const attest = await req(`/api/v1/vendor/offers/${dealId}/price-proof`, { db, method: "POST", token: vToken, body: {
      attested: true, signerName: "Demo Owner", source: "menu", evidenceUrl: "https://example.com/menu.jpg" } });
    expect(attest.json.priceProof.status).toBe("attested");
    const queue = await req("/api/v1/nexus/price-proof", { db, token: nToken });
    expect(queue.json.items.some((i: any) => i.dealId === dealId && i.status === "attested")).toBe(true);
    const verify = await req(`/api/v1/nexus/deals/${dealId}/price-proof/verify`, { db, method: "POST", token: nToken,
      body: { decision: "verified" } });
    expect(verify.json.decision).toBe("verified");
    detail = await req(`/api/v1/deals/${dealId}`, { db });
    expect(detail.json.deal.priceProof.status).toBe("verified");
    await req(`/api/v1/vendor/offers/${dealId}`, { db, method: "PATCH", token: vToken,
      body: { normalPricePaisa: 500000 } });
    detail = await req(`/api/v1/deals/${dealId}`, { db });
    expect(detail.json.deal.priceProof.status).toBe("none");

    // Hours/PAN save; payout refused without encryption secret (nothing stored)
    const noKey = await req("/api/v1/vendor/profile-details", { db, method: "PATCH", token: vToken, body: {
      panOrRegistration: "301234567",
      openingHours: { mon: { open: "09:00", close: "21:00" }, sat: { closed: true } },
      holidays: ["Dashain — closed 3 days"],
      payoutMethod: "bank", payoutAccountName: "Demo Spa", payoutDetails: "01234567890123" } });
    expect(noKey.status).toBe(503);
    expect(noKey.json.error).toBe("payout_encryption_not_configured");
    let me = await req("/api/v1/vendor/me", { db, token: vToken });
    expect(me.json.vendor.payout.configured).toBe(false);

    // With secret: encrypted at rest, masked in portal, Nexus decrypts audited
    const KEY = { PAYOUT_ENCRYPTION_KEY: "test-payout-key-that-is-long-enough-123456" };
    const saved = await req("/api/v1/vendor/profile-details", { db, method: "PATCH", token: vToken, env: KEY, body: {
      panOrRegistration: "301234567",
      openingHours: { mon: { open: "09:00", close: "21:00" }, sat: { closed: true } },
      holidays: ["Dashain — closed 3 days"],
      payoutMethod: "bank", payoutAccountName: "Demo Spa", payoutDetails: "01234567890123" } });
    expect(saved.status).toBe(200);
    expect(saved.json.payout.masked).toBe("****0123");
    const stored = (db as any).raw.prepare("SELECT payout_details_encrypted FROM vendors WHERE id=?").get(vendorId);
    expect(stored.payout_details_encrypted).toMatch(/^aesgcm:/);
    expect(stored.payout_details_encrypted).not.toContain("01234567890123");
    me = await req("/api/v1/vendor/me", { db, token: vToken });
    expect(me.json.vendor.openingHours.mon.open).toBe("09:00");
    expect(me.json.vendor.payout.masked).toBe("****0123");
    expect(JSON.stringify(me.json)).not.toContain("01234567890123");
    detail = await req(`/api/v1/deals/${dealId}`, { db });
    expect(detail.json.deal.openingHours.mon.close).toBe("21:00");
    const full = await req(`/api/v1/nexus/vendors/${vendorId}/payout-details`, { db, token: nToken, env: KEY });
    expect(full.json.details).toBe("01234567890123");
    const vendorList = await req("/api/v1/nexus/vendors", { db, token: nToken });
    expect(JSON.stringify(vendorList.json)).not.toContain("01234567890123");

    // Documents: upload PDF, private download, Nexus verify, stranger blocked
    const pdf = new TextEncoder().encode("%PDF-1.4 fake registration");
    const form = new FormData();
    form.append("kind", "registration");
    form.append("document", new File([pdf as any], "registration.pdf", { type: "application/pdf" }));
    const upRes = await app.request("/api/v1/vendor/documents",
      { method: "POST", headers: { authorization: `Bearer ${vToken}` }, body: form },
      { DB: db, APP_ENV: "test", MEDIA: media });
    const up = { status: upRes.status, json: await upRes.json() as any };
    expect(up.status).toBe(201); expect(up.json.document.status).toBe("submitted");
    const docId = up.json.document.id;
    const anon = await app.request(`/api/v1/documents/${docId}/download`, {}, { DB: db, APP_ENV: "test", MEDIA: media });
    expect(anon.status).toBe(404);
    const dl = await app.request(`/api/v1/documents/${docId}/download`,
      { headers: { authorization: `Bearer ${nToken}` } }, { DB: db, APP_ENV: "test", MEDIA: media });
    expect(dl.status).toBe(200);
    expect(await dl.text()).toContain("%PDF-1.4");
    const review = await req(`/api/v1/nexus/documents/${docId}/review`, { db, method: "POST", token: nToken,
      body: { decision: "verified" } });
    expect(review.json.decision).toBe("verified");
    const docs = await req("/api/v1/vendor/documents", { db, token: vToken });
    expect(docs.json.documents[0].status).toBe("verified");

    // CSV exports: auth, headers, formula guard, no payout secrets
    const csvRes = await app.request("/api/v1/vendor/export/offers.csv",
      { headers: { authorization: `Bearer ${vToken}` } }, { DB: db, APP_ENV: "test" });
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    const csv = await csvRes.text();
    expect(csv).toContain("Gallery Massage"); expect(csv).toContain("normal_npr");
    const nexusCsv = await app.request("/api/v1/nexus/export/vendors.csv",
      { headers: { authorization: `Bearer ${nToken}` } }, { DB: db, APP_ENV: "test" });
    const nexusCsvText = await nexusCsv.text();
    expect(nexusCsvText).toContain("****0123");
    expect(nexusCsvText).not.toContain("01234567890123");
    expect((await app.request("/api/v1/nexus/export/claims.csv", {}, { DB: db, APP_ENV: "test" })).status).toBe(401);

    // SEO: robots + sitemap with live deal and categories
    const robots = await app.request("/robots.txt", {}, { DB: db, APP_ENV: "test" });
    expect(await robots.text()).toContain("Sitemap:");
    const sitemap = await app.request("/sitemap.xml", {}, { DB: db, APP_ENV: "test" });
    const xml = await sitemap.text();
    expect(sitemap.headers.get("content-type")).toContain("application/xml");
    expect(xml).toContain(`?deal=${dealId}`);
    expect(xml).toContain("?category=dental");
  });
});

describe("Final polish: PDF, Dev/QA, Coming Soon, points redeem, webhooks, claim email, push honesty", () => {
  it("full final-polish flow", async () => {
    const db = makeD1();
    keepLegacyOffers(db);
    const vendor = await req("/api/v1/vendor/auth/login", { db, method: "POST",
      body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const vToken = vendor.json.token;
    const nexus = await req("/api/v1/nexus/auth/login", { db, method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    const nToken = nexus.json.token;
    const signup = await req("/api/v1/auth/customer/signup", { db, method: "POST", body: {
      name: "Points Customer", mobile: "+9779812345678", email: "points@example.com",
      password: "password123", consent: true } });
    const cToken = signup.json.token, userId = signup.json.user.id;
    await req("/api/v1/auth/email-verification/verify", { db, method: "POST",
      body: { token: signup.json.emailVerification.testToken } });
    (db as any).raw.prepare("UPDATE users SET points_balance=1000 WHERE id=?").run(userId);

    // Site status + push honesty
    let status = await req("/api/v1/site-status", { db });
    expect(status.json.comingSoon).toBe(false);
    expect(status.json.notifications.push.available).toBe(false);
    expect(status.json.points.pointsPer10Npr).toBe(100);
    const channels = await req("/api/v1/notifications/channels", { db });
    expect(channels.json.push.available).toBe(false);
    expect(channels.json.email.available).toBe(false);
    const pushSub = await req("/api/v1/notifications/push/subscribe", { db, method: "POST", token: cToken, body: {} });
    expect(pushSub.status).toBe(501); expect(pushSub.json.error).toBe("push_not_connected");

    // Rewards catalogue
    const rewards = await req("/api/v1/rewards/me", { db, token: cToken });
    expect(rewards.json.pointsCatalogue.redeemableNowPaisa).toBe(10000);
    expect(rewards.json.pointsCatalogue.how).toContain("100 points = NPR 10");

    // Accept-required pay-at-venue offer NPR 1,000
    const offer = await req("/api/v1/vendor/offers", { db, method: "POST", token: vToken, body: {
      title: "Points Test Deal", normalPricePaisa: 200000, dealPricePaisa: 100000, quantityTotal: 5,
      paymentMode: "pay_at_venue", publish: true, acceptRequired: true,
      termsInclusions: "Everything included", redemptionMethod: "Show Wallet code" } });
    expect(offer.status).toBe(201);
    const dealId = offer.json.offer.id;

    // Webhook: unsafe URL refused, good one created
    const badHook = await req("/api/v1/vendor/webhooks", { db, method: "POST", token: vToken,
      body: { url: "https://127.0.0.1/hook", events: ["claim_new"] } });
    expect(badHook.status).toBe(422);
    const hook = await req("/api/v1/vendor/webhooks", { db, method: "POST", token: vToken,
      body: { url: "https://pos.example.com/savegara", events: ["claim_new", "claim_declined"] } });
    expect(hook.status).toBe(201);
    expect(hook.json.note).toContain("retry");

    // Mock fetch: Resend + webhook endpoint (first webhook attempt fails)
    const realFetch = globalThis.fetch;
    const emailCalls: any[] = []; let hookCalls = 0; const hookHeaders: any[] = [];
    globalThis.fetch = (async (url: any, init: any) => {
      if (String(url).includes("api.resend.com")) {
        emailCalls.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ id: "email_1" }), { status: 200 });
      }
      hookCalls++; hookHeaders.push(init.headers);
      return new Response("no", { status: hookCalls === 1 ? 500 : 200 });
    }) as any;
    const EMAIL_ENV = { RESEND_API_KEY: "re_test_key", EMAIL_FROM: "SaveGara <no-reply@savegara.com>" };
    try {
      // Claim redeeming 500 pts = NPR 50 off (cap 20% of NPR 1,000 = NPR 200)
      const claim = await req("/api/v1/claims", { db, method: "POST", token: cToken, env: EMAIL_ENV,
        body: { dealId, redeemPoints: 500 } });
      expect(claim.status).toBe(201);
      expect(claim.json.claim.pointsRedeemed).toBe(500);
      expect(claim.json.claim.pointsDiscountPaisa).toBe(5000);
      expect(claim.json.claim.balanceDuePaisa).toBe(95000);
      expect(claim.json.claim.emailNotification).toBe("sent");
      const claimId = claim.json.claim.id;
      // background jobs: give microtasks a tick
      await new Promise((r) => setTimeout(r, 30));
      expect(emailCalls.length).toBe(2); // vendor + customer
      expect(emailCalls.map((e) => e.to[0]).sort()).toEqual(
        ["demo-vendor@savegara.local", "points@example.com"]);
      expect(JSON.stringify(emailCalls)).toContain(claim.json.claim.claimCode);
      let balance = (db as any).raw.prepare("SELECT points_balance FROM users WHERE id=?").get(userId);
      expect(balance.points_balance).toBe(500);

      // Webhook first attempt failed -> recorded, manual retry delivers
      let deliveries = await req("/api/v1/vendor/webhook-deliveries", { db, token: vToken });
      expect(deliveries.json.deliveries).toHaveLength(1);
      expect(deliveries.json.deliveries[0].event).toBe("claim_new");
      expect(deliveries.json.deliveries[0].status).toBe("failed");
      expect(deliveries.json.deliveries[0].nextRetryAt).toBeTruthy();
      expect(hookHeaders[0]["x-savegara-signature"]).toMatch(/^sha256=[0-9a-f]{64}$/);
      const retry = await req(`/api/v1/vendor/webhook-deliveries/${deliveries.json.deliveries[0].id}/retry`,
        { db, method: "POST", token: vToken, body: {} });
      expect(retry.json.ok).toBe(true);
      expect(retry.json.delivery.status).toBe("delivered");
      const again = await req(`/api/v1/vendor/webhook-deliveries/${deliveries.json.deliveries[0].id}/retry`,
        { db, method: "POST", token: vToken, body: {} });
      expect(again.status).toBe(409);

      // Decline refunds points + emails + webhook
      const decline = await req(`/api/v1/vendor/orders/${claimId}/decline`,
        { db, method: "POST", token: vToken, env: EMAIL_ENV, body: { reason: "Fully booked today" } });
      expect(decline.json.claim.pointsRefunded).toBe(500);
      await new Promise((r) => setTimeout(r, 30));
      balance = (db as any).raw.prepare("SELECT points_balance FROM users WHERE id=?").get(userId);
      expect(balance.points_balance).toBe(1000);
      expect(emailCalls.length).toBe(4);
      deliveries = await req("/api/v1/vendor/webhook-deliveries", { db, token: vToken });
      expect(deliveries.json.deliveries.some((d: any) => d.event === "claim_declined" && d.status === "delivered")).toBe(true);

      // Points below block refused honestly
      const tooFew = await req("/api/v1/claims", { db, method: "POST", token: cToken,
        body: { dealId, redeemPoints: 50 } });
      expect(tooFew.status).toBe(422);
      expect(tooFew.json.error).toBe("points_not_redeemable");
    } finally { globalThis.fetch = realFetch; }

    // PDF reports: auth + valid PDF bytes + content
    const pdfRes = await app.request("/api/v1/vendor/export/orders.pdf",
      { headers: { authorization: `Bearer ${vToken}` } }, { DB: db, APP_ENV: "test" });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-type")).toBe("application/pdf");
    const pdfText = await pdfRes.text();
    expect(pdfText.startsWith("%PDF-1.4")).toBe(true);
    expect(pdfText).toContain("Points Test Deal");
    expect(pdfText).toContain("%%EOF");
    const nexusPdf = await app.request("/api/v1/nexus/export/payouts.pdf",
      { headers: { authorization: `Bearer ${nToken}` } }, { DB: db, APP_ENV: "test" });
    expect(nexusPdf.status).toBe(200);
    expect((await app.request("/api/v1/nexus/export/claims.pdf", {}, { DB: db, APP_ENV: "test" })).status).toBe(401);
    expect((await app.request("/api/v1/vendor/export/money.pdf", {}, { DB: db, APP_ENV: "test" })).status).toBe(401);

    // Dev/QA: nexus only, checks + launch + checklist persist
    expect((await req("/api/v1/nexus/dev", { db })).status).toBe(401);
    expect((await req("/api/v1/nexus/dev", { db, token: vToken })).status).toBe(403);
    let dev = await req("/api/v1/nexus/dev", { db, token: nToken, env: EMAIL_ENV });
    expect(dev.json.checks.find((x: any) => x.id === "email").ok).toBe(true);
    expect(dev.json.checks.find((x: any) => x.id === "push").ok).toBe(false);
    expect(dev.json.checks.find((x: any) => x.id === "migration007").ok).toBe(true);
    expect(dev.json.launch.liveDeals).toBeGreaterThanOrEqual(1);
    expect(dev.json.qa.length).toBeGreaterThanOrEqual(10);
    await req("/api/v1/nexus/dev", { db, method: "PATCH", token: nToken, body: { qa: { qa_0: true } } });
    dev = await req("/api/v1/nexus/dev", { db, token: nToken });
    expect(dev.json.qa[0].done).toBe(true);

    // Coming Soon: ON blocks claims + status, OFF restores
    await req("/api/v1/nexus/dev", { db, method: "PATCH", token: nToken, body: { comingSoon: true } });
    status = await req("/api/v1/site-status", { db });
    expect(status.json.comingSoon).toBe(true);
    const blocked = await req("/api/v1/claims", { db, method: "POST", token: cToken, body: { dealId } });
    expect(blocked.status).toBe(503); expect(blocked.json.error).toBe("coming_soon");
    // Vendor can still list while gated
    const gatedOffer = await req("/api/v1/vendor/offers", { db, method: "POST", token: vToken, body: {
      title: "Listed While Gated", normalPricePaisa: 100000, dealPricePaisa: 50000, quantityTotal: 3,
      paymentMode: "pay_at_venue", termsInclusions: "Included", redemptionMethod: "Show code" } });
    expect(gatedOffer.status).toBe(201);
    await req("/api/v1/nexus/dev", { db, method: "PATCH", token: nToken, body: { comingSoon: false } });
    const reopened = await req("/api/v1/claims", { db, method: "POST", token: cToken, body: { dealId } });
    expect(reopened.status).toBe(201);
  });
});

describe("Upgrade: nearby, dynamic categories, sorting, referral, refunds, roles", () => {
  it("full upgrade flow", async () => {
    const db = makeD1();
    keepLegacyOffers(db);
    const login = async (path: string, body: any) =>
      (await req(path, { db, method: "POST", body })).json.token;
    const vToken = await login("/api/v1/vendor/auth/login",
      { email: "demo-vendor@savegara.local", password: "demo-vendor-password" });
    const nToken = await login("/api/v1/nexus/auth/login",
      { email: "demo-nexus@savegara.local", password: "demo-nexus-password" });

    // Dynamic categories: create subcategory, tree, deactivate hides, delete guard
    const sub = await req("/api/v1/nexus/categories", { db, method: "POST", token: nToken,
      body: { name: "Massage", icon: "💆", parentId: "cat_spa", sortOrder: 4 } });
    expect(sub.status).toBe(201); expect(sub.json.category.slug).toBe("massage");
    let cats = await req("/api/v1/categories", { db });
    const spa = cats.json.tree.find((c: any) => c.slug === "spa");
    expect(spa.children.some((c: any) => c.slug === "massage")).toBe(true);
    expect(cats.json.categories.some((c: any) => c.slug === "electronics")).toBe(true);
    const cycle = await req(`/api/v1/nexus/categories/cat_spa`, { db, method: "PATCH", token: nToken,
      body: { parentId: sub.json.category.id } });
    expect(cycle.status).toBe(422);

    // Multi-category flash offer, biggest discount
    const offer = await req("/api/v1/vendor/offers", { db, method: "POST", token: vToken, body: {
      title: "Flash Massage 70 Off", categorySlugs: ["massage", "beauty", "lifestyle"],
      dealType: "flash_sale", normalPricePaisa: 1000000, dealPricePaisa: 300000,
      quantityTotal: 10, paymentMode: "pay_at_venue", publish: true,
      termsInclusions: "60 min massage", redemptionMethod: "Show Wallet QR" } });
    expect(offer.status).toBe(201);
    const dealId = offer.json.offer.id;
    for (const slug of ["massage", "beauty", "spa"]) { // spa = parent roll-up
      const list = await req(`/api/v1/deals?category=${slug}`, { db });
      expect(list.json.deals.some((d: any) => d.id === dealId), slug).toBe(true);
    }
    const flash = await req("/api/v1/deals?flash=1&sort=savings", { db });
    expect(flash.json.deals[0].id).toBe(dealId);
    expect(flash.json.deals[0].discountPct).toBe(70);
    expect(flash.json.deals[0].savingsPaisa).toBe(700000);
    expect(flash.json.deals[0].categories).toEqual(expect.arrayContaining(["massage", "beauty"]));
    const byDiscount = await req("/api/v1/deals?sort=discount", { db });
    expect(byDiscount.json.deals[0].id).toBe(dealId);
    const delUsed = await req(`/api/v1/nexus/categories/${sub.json.category.id}`,
      { db, method: "DELETE", token: nToken });
    expect(delUsed.status).toBe(409);

    // Nearby: demo branch in Thamel; 1 mile in, 0.01 mile out; preset works
    const near = await req("/api/v1/deals/nearby?lat=27.7154&lng=85.3123&radius_miles=1", { db });
    expect(near.json.deals.some((d: any) => d.id === dealId)).toBe(true);
    expect(near.json.deals[0].distanceKm).toBeLessThan(0.1);
    expect(near.json.privacy).toContain("not stored");
    const far = await req("/api/v1/deals/nearby?preset=pokhara&radius_km=5", { db });
    expect(far.json.deals).toHaveLength(0);
    const badRadius = await req("/api/v1/deals/nearby?lat=27.7&lng=85.3&radius_km=9999", { db });
    expect(badRadius.status).toBe(422);
    // Branch coordinates patch (vendor sets exact shop pin)
    const branches = await req("/api/v1/vendor/branches", { db, token: vToken });
    const patched = await req(`/api/v1/vendor/branches/${branches.json.branches[0].id}`,
      { db, method: "PATCH", token: vToken, body: { lat: 27.716, lng: 85.313 } });
    expect(patched.json.ok).toBe(true);

    // Referral: both +100 on referred customer's first redemption
    const referrer = await req("/api/v1/auth/customer/signup", { db, method: "POST", body: {
      name: "Referrer One", mobile: "+9779800000001", email: "u9779800000001@example.com", password: "password123", consent: true } });
    const meRef = await req("/api/v1/me", { db, token: referrer.json.token });
    const code = meRef.json.user.referralCode;
    const friend = await req("/api/v1/auth/customer/signup", { db, method: "POST", body: {
      name: "Friend Two", mobile: "+9779800000002", email: "u9779800000002@example.com", password: "password123", consent: true,
      referralCode: code } });
    expect(friend.status).toBe(201);
    let refStats = await req("/api/v1/referral/me", { db, token: referrer.json.token });
    expect(refStats.json.pending).toBe(1);
    // Save deal -> personalised recommendations mention category
    await req(`/api/v1/saved/${dealId}`, { db, method: "POST", token: friend.json.token, body: {} });
    const recs = await req("/api/v1/recommendations", { db, token: friend.json.token });
    expect(recs.json.personalised).toBe(true);
    expect(recs.json.deals.some((d: any) => d.id === dealId)).toBe(true);
    const claim = await req("/api/v1/claims", { db, method: "POST", token: friend.json.token,
      body: { dealId } });
    expect(claim.status).toBe(201);
    const redeem = await req("/api/v1/vendor/orders/redeem", { db, method: "POST", token: vToken,
      body: { claimCode: `SAVEGARA:${claim.json.claim.claimCode}` } });
    expect(redeem.json.ok).toBe(true);
    refStats = await req("/api/v1/referral/me", { db, token: referrer.json.token });
    expect(refStats.json.rewarded).toBe(1); expect(refStats.json.pointsEarned).toBe(100);
    const friendMe = await req("/api/v1/me", { db, token: friend.json.token });
    expect(friendMe.json.user.pointsBalance).toBe(100);

    // Cancel -> refund queue -> finance marks refunded; support role blocked
    const buyer = await req("/api/v1/auth/customer/signup", { db, method: "POST", body: {
      name: "Buyer Three", mobile: "+9779800000003", email: "u9779800000003@example.com", password: "password123", consent: true } });
    const claim2 = await req("/api/v1/claims", { db, method: "POST", token: buyer.json.token,
      body: { dealId } });
    (db as any).raw.prepare("UPDATE claims SET amount_paid_paisa=50000, payout_status='held' WHERE id=?")
      .run(claim2.json.claim.id);
    const cancel = await req(`/api/v1/claims/${claim2.json.claim.id}/cancel`,
      { db, method: "POST", token: buyer.json.token, body: { reason: "Plans changed" } });
    expect(cancel.json.refund.status).toBe("refund_due");
    expect(cancel.json.refund.amountPaisa).toBe(50000);
    const queue = await req("/api/v1/nexus/refunds", { db, token: nToken });
    expect(queue.json.refunds).toHaveLength(1);
    const support = await req("/api/v1/nexus/users", { db, method: "POST", token: nToken, body: {
      name: "Support Sam", email: "support@savegara.local",
      password: "support-password-1", role: "support_admin" } });
    expect(support.status).toBe(201);
    const sToken = await login("/api/v1/nexus/auth/login",
      { email: "support@savegara.local", password: "support-password-1" });
    expect((await req("/api/v1/nexus/categories", { db, method: "POST", token: sToken,
      body: { name: "Nope Cat" } })).status).toBe(403);
    expect((await req(`/api/v1/nexus/refunds/${claim2.json.claim.id}/mark-refunded`,
      { db, method: "POST", token: sToken,
        body: { method: "eSewa", reference: "X1", confirmSent: true } })).status).toBe(403);
    const marked = await req(`/api/v1/nexus/refunds/${claim2.json.claim.id}/mark-refunded`,
      { db, method: "POST", token: nToken,
        body: { method: "eSewa", reference: "ESEWA123", confirmSent: true } });
    expect(marked.json.payoutStatus).toBe("refunded");
    // Analytics revenue + popular
    const analytics = await req("/api/v1/nexus/analytics", { db, token: nToken });
    expect(analytics.json.revenue).toBeTruthy();
    expect(analytics.json.popularDeals.length).toBeGreaterThan(0);
    // Deactivate hides from public categories
    await req(`/api/v1/nexus/categories/${sub.json.category.id}`,
      { db, method: "PATCH", token: nToken, body: { isActive: false } });
    cats = await req("/api/v1/categories", { db });
    expect(cats.json.categories.some((c: any) => c.slug === "massage")).toBe(false);
  });

  it("009 Nepal free-pin: saved addresses, branch pin/Plus Code, Nearby fallback, category backfill", async () => {
    const db = makeD1();
    const login = async (path: string, body: any) =>
      (await req(path, { db, method: "POST", body })).json.token;
    const vToken = await login("/api/v1/vendor/auth/login",
      { email: "demo-vendor@savegara.local", password: "demo-vendor-password" });
    const cust = await req("/api/v1/auth/customer/signup", { db, method: "POST", body: {
      name: "Pin Customer", mobile: "+9779800000010", email: "u9779800000010@example.com", password: "password123", consent: true } });
    const cToken = cust.json.token;

    // Saved address: pin + ward/tole/landmark -> Plus Code + formatted + directions
    const addr = await req("/api/v1/addresses", { db, method: "POST", token: cToken, body: {
      label: "Home", area: "Thamel", municipality: "Kathmandu Metropolitan", ward: "26",
      tole: "Jyatha Tole", landmark: "Garden of Dreams gate", lat: 27.7154, lng: 85.3123,
      isDefault: true } });
    expect(addr.status).toBe(201);
    expect(addr.json.address.plusCode).toBe("7MV7P886+5W");
    expect(addr.json.address.formatted).toContain("Ward 26");
    expect(addr.json.address.formatted).toContain("near Garden of Dreams gate");
    expect(addr.json.address.directionsUrl).toContain("google.com/maps/dir");
    const empty = await req("/api/v1/addresses", { db, method: "POST", token: cToken, body: { label: "X" } });
    expect(empty.status).toBe(422);
    expect((await req("/api/v1/addresses", { db })).status).toBe(401);
    const list = await req("/api/v1/addresses", { db, token: cToken });
    expect(list.json.addresses).toHaveLength(1);
    expect(list.json.addresses[0].isDefault).toBe(true);

    // Vendor branch pin + ward/landmark -> deal carries formatted address
    const branches = await req("/api/v1/vendor/branches", { db, token: vToken });
    const patch = await req(`/api/v1/vendor/branches/${branches.json.branches[0].id}`,
      { db, method: "PATCH", token: vToken, body: { ward: "26", tole: "Jyatha",
        landmark: "Garden of Dreams", municipality: "Kathmandu Metropolitan" } });
    expect(patch.json.ok).toBe(true);
    const deals = await req("/api/v1/deals?category=dental,health,spa", { db });
    expect(deals.json.totalLive).toBeGreaterThanOrEqual(1);
    expect(deals.json.deals[0].address.formatted).toContain("Ward 26");
    expect(deals.json.deals[0].address.plusCode).toBe("7MV7P886+5W");
    const cats = await req("/api/v1/categories", { db });
    for (const slug of ["dental","spa","lifestyle","electronics","travel"])
      expect(cats.json.categories.some((c: any) => c.slug === slug), slug).toBe(true);
    expect(cats.json.categories.find((c: any) => c.slug === "spa").dealCount).toBeGreaterThanOrEqual(1);

    // Nearby strict radius: remove pin -> NOT mixed into radius results;
    // separate unlocated list only on explicit include_unlocated=1.
    (db as any).raw.prepare("UPDATE vendor_branches SET lat=NULL, lng=NULL, plus_code=NULL").run();
    const strictNear = await req("/api/v1/deals/nearby?preset=thamel&radius_km=5", { db });
    expect(strictNear.json.deals).toHaveLength(0);
    expect(strictNear.json.unlocatedDeals).toHaveLength(0);
    expect(strictNear.json.unlocatedLiveDeals).toBeGreaterThanOrEqual(1);
    const near = await req("/api/v1/deals/nearby?preset=thamel&radius_km=5&include_unlocated=1", { db });
    expect(near.json.deals).toHaveLength(0);
    expect(near.json.unlocatedDeals.length).toBeGreaterThanOrEqual(1);
    expect(near.json.unlocatedDeals[0].distanceKm).toBeUndefined();
    expect(near.json.unlocatedDeals[0].areaMatch).toBe(true);
    expect(near.json.unlocatedDeals[0].address.formatted).toContain("Thamel");
    const presets = await req("/api/v1/locations/presets", { db });
    expect(presets.json.googleMaps.apiConfigured).toBe(false);
    expect(presets.json.presets[0].plusCode).toMatch(/\+/);

    // Migration 009 backfill: uncategorised massage deal -> spa
    (db as any).raw.prepare("UPDATE deals SET category_id=NULL WHERE id='demo_deal'").run();
    (db as any).raw.prepare("DELETE FROM deal_categories WHERE deal_id='demo_deal'").run();
    const mig = readFileSync(join(process.cwd(), "database/migrations/009-nepal-pin-address-landing.sql"), "utf8");
    // schema.sql already has 009 columns/table; run only category backfill part
    (db as any).raw.exec(mig.slice(mig.indexOf("-- Every default category")));
    const row = (db as any).raw.prepare("SELECT category_id FROM deals WHERE id='demo_deal'").get();
    expect(row.category_id).toBe("cat_spa");
    const spaDeals = await req("/api/v1/deals?category=spa", { db });
    expect(spaDeals.json.deals.some((d: any) => d.id === "demo_deal")).toBe(true);

    // Delete saved address; other customer cannot
    const other = await req("/api/v1/auth/customer/signup", { db, method: "POST", body: {
      name: "Other Cust", mobile: "+9779800000011", email: "u9779800000011@example.com", password: "password123", consent: true } });
    expect((await req(`/api/v1/addresses/${addr.json.address.id}`,
      { db, method: "DELETE", token: other.json.token })).status).toBe(404);
    expect((await req(`/api/v1/addresses/${addr.json.address.id}`,
      { db, method: "DELETE", token: cToken })).json.ok).toBe(true);
  });
});
