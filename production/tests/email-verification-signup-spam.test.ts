import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app, { canonicalEmail, isDisposableEmail } from "../src/server/app";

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
  token?: string; env?: Record<string, unknown>; ip?: string } = {}) {
  const res = await app.request(path, {
    method: opts.method ?? "GET",
    headers: { "content-type": "application/json",
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.ip ? { "cf-connecting-ip": opts.ip } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test", ...(opts.env ?? {}) });
  return { status: res.status, json: await res.json() as any };
}
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const cust = (over: Record<string, unknown> = {}) => ({
  name: "Spam Tester", mobile: "9849999999", email: "tester@example.com",
  password: "password123", consent: true, ...over });
const RESEND_ENV = { RESEND_API_KEY: "re_test_key",
  EMAIL_FROM: "SaveGara <no-reply@savegara.com>", APP_BASE_URL: "https://app.savegara.com" };
function stubFetch(handler: (url: string, init: any) => Response) {
  const calls: { url: string; init: any }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  }) as any;
  return { calls, restore: () => { globalThis.fetch = original; } };
}

describe("signup: both email + mobile, spam filter", () => {
  it("canonical + disposable helpers", () => {
    expect(canonicalEmail("Prakash.B+deals@GoogleMail.com")).toBe("prakashb@gmail.com");
    expect(canonicalEmail("a+tag@example.com")).toBe("a@example.com");
    expect(isDisposableEmail("x@mailinator.com")).toBe(true);
    expect(isDisposableEmail("x@sub.mailinator.com")).toBe(true);
    expect(isDisposableEmail("x@gmail.com")).toBe(false);
  });

  it("customer: email required, disposable + honeypot blocked, canonical duplicate blocked", async () => {
    const db = makeD1();
    expect((await req(db, "/api/v1/auth/customer/signup", { method: "POST",
      body: { name: "No Email", mobile: "9849999998", password: "password123", consent: true } })).status).toBe(422);
    expect((await req(db, "/api/v1/auth/customer/signup", { method: "POST",
      body: { name: "No Mobile", email: "a@example.com", password: "password123", consent: true } })).status).toBe(422);
    const disposable = await req(db, "/api/v1/auth/customer/signup", { method: "POST",
      body: cust({ email: "bot@mailinator.com" }) });
    expect(disposable.status).toBe(422);
    expect(disposable.json.error).toBe("disposable_email");
    const honeypot = await req(db, "/api/v1/auth/customer/signup", { method: "POST",
      body: cust({ website: "https://spam.example" }) });
    expect(honeypot.status).toBe(422);
    expect(honeypot.json.error).toBe("spam_blocked");

    const first = await req(db, "/api/v1/auth/customer/signup", { method: "POST",
      body: cust({ email: "prakash.b@gmail.com" }) });
    expect(first.status).toBe(201);
    expect(first.json.user.emailVerified).toBe(false);
    expect(first.json.emailVerification).toMatchObject({ required: true, verified: false,
      expiresInHours: 24 });
    expect(first.json.emailVerification.phone.smsVerificationAvailable).toBe(false);
    // Same Gmail inbox via dots/+tag + different mobile = duplicate.
    const dupe = await req(db, "/api/v1/auth/customer/signup", { method: "POST",
      body: cust({ mobile: "9849999997", email: "prakashb+deals@googlemail.com" }) });
    expect(dupe.status).toBe(409);
  });

  it("verification link emailed via Resend, hashed, single-use, expiry + resend cooldown", async () => {
    const db = makeD1();
    const stub = stubFetch(() => new Response(JSON.stringify({ id: "email_1" }),
      { status: 200, headers: { "content-type": "application/json" } }));
    try {
      const signup = await req(db, "/api/v1/auth/customer/signup", { method: "POST",
        env: RESEND_ENV, body: cust() });
      expect(signup.status).toBe(201);
      expect(signup.json.emailVerification.sent).toBe(true);
      expect(stub.calls).toHaveLength(1);
      const sent = JSON.parse(stub.calls[0].init.body);
      expect(sent.to).toEqual(["tester@example.com"]);
      expect(sent.subject).toContain("Verify");
      const token = sent.text.match(/verify-email\?token=([0-9a-f]{64})/)[1];
      const stored = db.raw.prepare(
        "SELECT token_hash, expires_at FROM email_verification_tokens").get();
      expect(stored.token_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(stored.token_hash).not.toBe(token);
      expect(Date.parse(stored.expires_at) - Date.now()).toBeGreaterThan(23 * 3600_000);

      // Resend inside 60s cooldown refused (signed in).
      const cooled = await req(db, "/api/v1/auth/email-verification/resend",
        { method: "POST", token: signup.json.token, env: RESEND_ENV, body: {} });
      expect(cooled.status).toBe(429);

      // Wrong token, then real token once, then reuse refused.
      expect((await req(db, "/api/v1/auth/email-verification/verify",
        { method: "POST", body: { token: "0".repeat(64) } })).status).toBe(400);
      const ok = await req(db, "/api/v1/auth/email-verification/verify",
        { method: "POST", body: { token } });
      expect(ok.status).toBe(200);
      expect(ok.json).toMatchObject({ kind: "customer", emailVerified: true, signInPath: "/" });
      expect((await req(db, "/api/v1/auth/email-verification/verify",
        { method: "POST", body: { token } })).status).toBe(400);
      const me = await req(db, "/api/v1/me", { token: signup.json.token });
      expect(me.json.user.emailVerified).toBe(true);
      const again = await req(db, "/api/v1/auth/email-verification/resend",
        { method: "POST", token: signup.json.token, env: RESEND_ENV, body: {} });
      expect(again.json.alreadyVerified).toBe(true);
    } finally { stub.restore(); }
  });

  it("expired link refused; signed-out resend is generic (no enumeration)", async () => {
    const db = makeD1();
    const signup = await req(db, "/api/v1/auth/customer/signup", { method: "POST", body: cust() });
    db.raw.prepare("UPDATE email_verification_tokens SET expires_at=?")
      .run(new Date(Date.now() - 1000).toISOString());
    const expired = await req(db, "/api/v1/auth/email-verification/verify", { method: "POST",
      body: { token: signup.json.emailVerification.testToken } });
    expect(expired.status).toBe(400);
    expect(expired.json.error).toBe("expired_token");
    // Backdate past cooldown, signed-out resend: known + unknown identical.
    db.raw.prepare("UPDATE email_verification_tokens SET created_at=?")
      .run(new Date(Date.now() - 120_000).toISOString());
    const known = await req(db, "/api/v1/auth/email-verification/resend", { method: "POST",
      body: { kind: "customer", email: "tester@example.com" } });
    const unknown = await req(db, "/api/v1/auth/email-verification/resend", { method: "POST",
      body: { kind: "customer", email: "nobody@example.com" } });
    expect(known.status).toBe(202);
    expect(unknown.json).toEqual(known.json);
  });

  it("unverified limits: scratch/Plus/support locked, verify unlocks", async () => {
    const db = makeD1();
    const signup = await req(db, "/api/v1/auth/customer/signup", { method: "POST", body: cust() });
    const token = signup.json.token;
    for (const [path, body] of [
      ["/api/v1/rewards/scratch", {}],
      ["/api/v1/plus/subscribe", { plan: "monthly", provider: "esewa", transactionRef: "TXN-SPAM-1" }],
      ["/api/v1/support/tickets", { subject: "Vendor refused entry", body: "My code was refused" }],
      ["/api/v1/community", { title: "Spotted deal", vendorName: "Cafe", area: "Thamel" }],
    ] as const) {
      const r = await req(db, path, { method: "POST", token, body });
      expect(r.status, path).toBe(403);
      expect(r.json.error).toBe("email_verification_required");
    }
    await req(db, "/api/v1/auth/email-verification/verify", { method: "POST",
      body: { token: signup.json.emailVerification.testToken } });
    expect((await req(db, "/api/v1/rewards/scratch",
      { method: "POST", token, body: {} })).status).toBe(201);
  });

  it("signup rate limit per IP", async () => {
    const db = makeD1();
    for (let i = 0; i < 10; i++) {
      const r = await req(db, "/api/v1/auth/customer/signup", { method: "POST", ip: "203.0.113.9",
        body: cust({ mobile: `98499999${String(i).padStart(2, "0")}`,
          email: `rate${i}@example.com` }) });
      expect(r.status).toBe(201);
    }
    const blocked = await req(db, "/api/v1/auth/customer/signup", { method: "POST", ip: "203.0.113.9",
      body: cust({ mobile: "9849999911", email: "rate11@example.com" }) });
    expect(blocked.status).toBe(429);
    expect(blocked.json.error).toBe("rate_limited");
  });

  it("Turnstile enforced only when secret configured", async () => {
    const db = makeD1();
    const env = { TURNSTILE_SECRET_KEY: "secret", TURNSTILE_SITE_KEY: "site-key" };
    const status = await req(db, "/api/v1/site-status", { env });
    expect(status.json.signupProtection.turnstileSiteKey).toBe("site-key");
    expect(status.json.signupProtection.smsVerificationAvailable).toBe(false);
    const missing = await req(db, "/api/v1/auth/customer/signup",
      { method: "POST", env, body: cust() });
    expect(missing.status).toBe(422);
    expect(missing.json.error).toBe("captcha_required");
    const stub = stubFetch((url) => url.includes("siteverify")
      ? new Response(JSON.stringify({ success: true }), { status: 200 })
      : new Response("{}", { status: 200 }));
    try {
      const ok = await req(db, "/api/v1/auth/customer/signup",
        { method: "POST", env, body: cust({ turnstileToken: "tok" }) });
      expect(ok.status).toBe(201);
    } finally { stub.restore(); }
  });

  it("vendor: verification email + publish gate; SMS OTP honest, email OTP real", async () => {
    const db = makeD1();
    const reg = await req(db, "/api/v1/vendor/auth/signup", { method: "POST", body: {
      businessName: "Verify Spa", ownerName: "Owner", email: "verify@spa.example.com",
      mobile: "9848888888", password: "vendor-pass-123", category: "spa",
      contractAccepted: true, signerName: "Owner" } });
    expect(reg.status).toBe(201);
    expect(reg.json.vendor.emailVerified).toBe(false);
    const me = await req(db, "/api/v1/vendor/me", { token: reg.json.token });
    expect(me.json.vendor.emailVerified).toBe(false);
    expect(me.json.vendor.publishGate).toMatchObject({ emailVerified: false, canPublish: false });
    expect(me.json.vendor.publishGate.reasons.join(" ")).toContain("email not verified");
    const ok = await req(db, "/api/v1/auth/email-verification/verify", { method: "POST",
      body: { token: reg.json.emailVerification.testToken } });
    expect(ok.json).toMatchObject({ kind: "vendor", signInPath: "/vendor" });
    const me2 = await req(db, "/api/v1/vendor/me", { token: reg.json.token });
    expect(me2.json.vendor.emailVerified).toBe(true);

    // SMS: honest 501 in production. Email code: real send via Resend stub.
    const custSignup = await req(db, "/api/v1/auth/customer/signup", { method: "POST", body: cust() });
    const sms = await req(db, "/api/v1/auth/otp/send", { method: "POST",
      token: custSignup.json.token, env: { APP_ENV: "production" },
      body: { destination: "9849999999", channel: "sms" } });
    expect(sms.status).toBe(501);
    expect(sms.json.message).toContain("SMS provider not connected");
    const stub = stubFetch(() => new Response(JSON.stringify({ id: "e1" }), { status: 200 }));
    try {
      const emailOtp = await req(db, "/api/v1/auth/otp/send", { method: "POST",
        token: custSignup.json.token, env: { APP_ENV: "production", ...RESEND_ENV },
        body: { destination: "tester@example.com", channel: "email" } });
      expect(emailOtp.status).toBe(200);
      expect(emailOtp.json.testCode).toBeUndefined();
      const code = JSON.parse(stub.calls[0].init.body).text.match(/code is (\d{6})/)[1];
      const verified = await req(db, "/api/v1/auth/otp/verify", { method: "POST",
        token: custSignup.json.token, body: { destination: "tester@example.com", code } });
      expect(verified.json).toMatchObject({ ok: true, verified: "email" });
    } finally { stub.restore(); }
  });

  it("migration 025 + UI guards", () => {
    const mig = read("database/migrations/025-email-verification-signup-spam.sql");
    expect(mig).toContain("email_verification_tokens");
    expect(mig).toContain("email_verified_at = created_at"); // grandfather existing
    expect(read("database/schema.sql")).toContain("email_canonical");
    const customer = read("src/customer/App.tsx");
    expect(customer).toContain("Email — we email a verification link");
    expect(customer).toContain("Resend verification email");
    expect(customer).not.toContain("Email (optional)");
    const vendor = read("src/vendor/App.tsx");
    expect(vendor).toContain("VendorEmailVerifyBanner");
    expect(read("src/main.tsx")).toContain("/verify-email");
    expect(read("src/shared/VerifyEmailPage.tsx")).toContain("Verify my email");
    expect(read("docs/API_ROUTES.md")).toContain("email-verification/verify");
  });
});
