import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";
import { depositVerificationRefusal } from "../src/server/booking-fee";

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
async function req(db: any, path: string, opts: { method?: string; body?: unknown;
  token?: string; env?: Record<string, unknown> } = {}) {
  const res = await app.request(path, {
    method: opts.method ?? "GET",
    headers: { "content-type": "application/json",
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test", ...(opts.env ?? {}) });
  return { status: res.status, json: await res.json() as any };
}
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const SMS_ENV = { SMS_API_URL: "https://sms.example.test/send", SMS_API_KEY: "sms-test-key" };

async function newCustomer(db: any, mobile = "9741234567", email = "deposit.tester@example.com") {
  const signup = await req(db, "/api/v1/auth/customer/signup", { method: "POST",
    body: { name: "Deposit Tester", mobile, email, password: "password123", consent: true } });
  expect(signup.status).toBe(201);
  expect(signup.json.user.mobileVerified).toBe(false);
  expect(signup.json.user.emailVerified).toBe(false);
  return { token: signup.json.token as string, emailToken: signup.json.emailVerification.testToken as string };
}
async function verifyEmail(db: any, emailToken: string) {
  const done = await req(db, "/api/v1/auth/email-verification/verify", { method: "POST", body: { token: emailToken } });
  expect(done.status).toBe(200);
}
const book = (db: any, token: string, env?: Record<string, unknown>) =>
  req(db, "/api/v1/claims", { method: "POST", token, env, body: { dealId: "demo_fee_deal", partySize: 1 } });
const pay = (db: any, token: string, claimId: string, env?: Record<string, unknown>) =>
  req(db, `/api/v1/claims/${claimId}/booking-fee/pay`, { method: "POST", token, env,
    body: { provider: "esewa", transactionRef: "ESEWA-STANDIN-1" } });

describe("deposit booking while no SMS provider is connected: verified email stands in for mobile", () => {
  it("the rule itself", () => {
    const none = { mobile_verified_at: null, email_verified_at: null };
    const emailOnly = { mobile_verified_at: null, email_verified_at: "2027-01-01T00:00:00.000Z" };
    const mobileOnly = { mobile_verified_at: "2027-01-01T00:00:00.000Z", email_verified_at: null };
    expect(depositVerificationRefusal({} as any, none)?.error).toBe("email_verification_required");
    expect(depositVerificationRefusal({} as any, emailOnly)).toBeNull();
    expect(depositVerificationRefusal({} as any, mobileOnly)).toBeNull();
    expect(depositVerificationRefusal(SMS_ENV as any, none)?.error).toBe("verification_required");
    expect(depositVerificationRefusal(SMS_ENV as any, emailOnly)?.error).toBe("verification_required");
    expect(depositVerificationRefusal(SMS_ENV as any, mobileOnly)).toBeNull();
    // Half a provider is no provider.
    expect(depositVerificationRefusal({ SMS_API_URL: SMS_ENV.SMS_API_URL } as any, emailOnly)).toBeNull();
    expect(depositVerificationRefusal(SMS_ENV as any, null)?.error).toBe("verification_required");
  });

  it("unverified customer is sent to verify email, not mobile", async () => {
    const db = makeD1();
    const { token } = await newCustomer(db);
    const blocked = await book(db, token);
    expect(blocked.status).toBe(403);
    expect(blocked.json.error).toBe("email_verification_required");
    expect(blocked.json.message).toContain("Verify your email");
    expect(blocked.json.message).not.toContain("OTP");
    expect(db.raw.prepare("SELECT COUNT(*) n FROM claims WHERE deal_id='demo_fee_deal'").get().n).toBe(0);
  });

  it("email-verified customer with an unverified 97 mobile books, pays and gets the code", async () => {
    const db = makeD1();
    const { token, emailToken } = await newCustomer(db);
    await verifyEmail(db, emailToken);
    expect(db.raw.prepare("SELECT mobile_verified_at FROM users WHERE mobile='9741234567'").get().mobile_verified_at).toBeNull();

    const claim = await book(db, token);
    expect(claim.status).toBe(201);
    expect(claim.json.claim.feeStatus).toBe("awaiting_payment");
    expect(claim.json.claim.claimCode).toBeNull();

    const paid = await pay(db, token, claim.json.claim.id);
    expect(paid.status).toBe(200);
    expect(paid.json.feeStatus).toBe("pending_verification");

    const nexus = await req(db, "/api/v1/nexus/auth/login", { method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    const queue = await req(db, "/api/v1/nexus/booking-fees", { token: nexus.json.token });
    const confirmed = await req(db, `/api/v1/nexus/booking-fees/${queue.json.pending[0].id}/verify`, {
      method: "POST", token: nexus.json.token, body: { approve: true } });
    expect(confirmed.json.feeStatus).toBe("paid");
    expect(confirmed.json.claimCode).toMatch(/^SG-\d{6}$/);
  });

  it("with an SMS provider connected, mobile verification is required again", async () => {
    const db = makeD1();
    const { token, emailToken } = await newCustomer(db);
    await verifyEmail(db, emailToken);

    const blocked = await book(db, token, SMS_ENV);
    expect(blocked.status).toBe(403);
    expect(blocked.json.error).toBe("verification_required");
    expect(blocked.json.message).toBe("Verify your mobile with OTP before paying the booking fee");

    // A booking made before the provider was connected cannot be paid
    // afterwards without the mobile being verified.
    const claim = await book(db, token);
    expect(claim.status).toBe(201);
    const payBlocked = await pay(db, token, claim.json.claim.id, SMS_ENV);
    expect(payBlocked.status).toBe(403);
    expect(payBlocked.json.error).toBe("verification_required");
    expect(payBlocked.json.message).toBe("Verify your mobile with OTP before paying the booking fee");

    db.raw.exec("UPDATE users SET mobile_verified_at='2027-01-02T00:00:00.000Z' WHERE mobile='9741234567'");
    expect((await pay(db, token, claim.json.claim.id, SMS_ENV)).status).toBe(200);
  });

  it("the pay step refuses an unverified customer and asks for email", async () => {
    const db = makeD1();
    const { token, emailToken } = await newCustomer(db);
    await verifyEmail(db, emailToken);
    const claim = await book(db, token);
    expect(claim.status).toBe(201);
    db.raw.exec("UPDATE users SET email_verified_at=NULL WHERE mobile='9741234567'");
    const refused = await pay(db, token, claim.json.claim.id);
    expect(refused.status).toBe(403);
    expect(refused.json.error).toBe("email_verification_required");
  });

  it("token/prepay deals still need a verified mobile, with or without a provider", () => {
    const server = read("src/server/app.ts");
    expect(server).toContain(`deal.payment_mode !== "pay_at_venue" && !user.mobile_verified_at`);
    expect(server).toContain("Verify your mobile first for token/prepay deals");
  });

  it("site-status tells the app whether SMS verification is available", async () => {
    const db = makeD1();
    const off = await req(db, "/api/v1/site-status");
    expect(off.json.signupProtection.smsVerificationAvailable).toBe(false);
    const on = await req(db, "/api/v1/site-status", { env: SMS_ENV });
    expect(on.json.signupProtection.smsVerificationAvailable).toBe(true);
  });

  it("production without a provider: sending a mobile code is refused with a message that points to email", async () => {
    const db = makeD1();
    const { token } = await newCustomer(db);
    const otp = await req(db, "/api/v1/auth/otp/send", { method: "POST", token,
      env: { APP_ENV: "production" }, body: { destination: "9741234567", channel: "sms" } });
    expect(otp.status).toBe(501);
    expect(otp.json.error).toBe("provider_not_connected");
    expect(otp.json.message).toContain("verified email is enough to book and pay the deposit");
    expect(otp.json.message).not.toContain("pay-at-venue");
    expect(otp.json.testCode).toBeUndefined();
  });

  it("buy box leads to verify email, not to a Send code button", () => {
    const customer = read("src/customer/App.tsx");
    expect(customer).toContain(`if (bookingFeeDeal && !smsVerification) return u.emailVerified ? null : "email";`);
    expect(customer).toContain(`smsVerification={site?.signupProtection?.smsVerificationAvailable === true}`);
    expect(customer).toContain("Book — verify email and pay the deposit");
    expect(customer).toContain("<h3>Verify your email to book</h3>");
    expect(customer).toContain(`e.code === "email_verification_required"`);
    expect(customer).not.toContain("Book — verify mobile and pay the deposit");
  });
});
