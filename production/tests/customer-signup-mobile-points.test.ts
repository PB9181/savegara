import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";
import { mobileSchema, otherNepalMobileForm } from "../src/server/lib";
import { signupErrorMessage } from "../src/shared/signup-errors";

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
    headers: { "content-type": "application/json",
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test" });
  return { status: res.status, json: await res.json() as any };
}
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const cust = (over: Record<string, unknown> = {}) => ({
  name: "Mobile Tester", mobile: "9741234567", email: "mobile.tester@example.com",
  password: "password123", consent: true, ...over });

describe("sign-up mobile: Nepali 96/97/98 numbers", () => {
  it("accepts 96, 97 and 98 numbers, with spaces or dashes, and still accepts +countrycode", () => {
    for (const ok of ["9612345678", "9741234567", "9841234567", "974-123 4567", "+9779741234567", "+46701234567"])
      expect(mobileSchema.safeParse(ok).success, ok).toBe(true);
    expect(mobileSchema.parse("974-123 4567")).toBe("9741234567");
  });

  it("refuses numbers that are not a Nepali mobile", () => {
    for (const bad of ["9512345678", "984123456", "98412345678", "0141234567", "hello"])
      expect(mobileSchema.safeParse(bad).success, bad).toBe(false);
  });

  it("a customer with a 97 number can sign up and sign in", async () => {
    const db = makeD1();
    const signup = await req(db, "/api/v1/auth/customer/signup", { method: "POST", body: cust() });
    expect(signup.status).toBe(201);
    expect(signup.json.user.mobile).toBe("9741234567");
    const login = await req(db, "/api/v1/auth/customer/login", { method: "POST",
      body: { identifier: "9741234567", password: "password123" } });
    expect(login.status).toBe(200);
  });

  it("a refused mobile comes back as an issue on the mobile field", async () => {
    const db = makeD1();
    const bad = await req(db, "/api/v1/auth/customer/signup", { method: "POST", body: cust({ mobile: "9512345678" }) });
    expect(bad.status).toBe(422);
    expect(bad.json.issues[0].path).toBe("mobile");
    expect(bad.json.issues[0].message).toContain("96, 97 or 98");
    expect(bad.json.issues[0].message).not.toContain("international");
  });

  it("98… and +97798… are the same phone: no second account", async () => {
    expect(otherNepalMobileForm("9741234567")).toBe("+9779741234567");
    expect(otherNepalMobileForm("+9779741234567")).toBe("9741234567");
    expect(otherNepalMobileForm("+46701234567")).toBeNull();
    const db = makeD1();
    expect((await req(db, "/api/v1/auth/customer/signup", { method: "POST", body: cust() })).status).toBe(201);
    const plus = await req(db, "/api/v1/auth/customer/signup", { method: "POST",
      body: cust({ mobile: "+9779741234567", email: "second@example.com" }) });
    expect(plus.status).toBe(409);
    expect((await req(db, "/api/v1/auth/customer/signup", { method: "POST",
      body: cust({ mobile: "+9779861234567", email: "third@example.com" }) })).status).toBe(201);
    const local = await req(db, "/api/v1/auth/customer/signup", { method: "POST",
      body: cust({ mobile: "9861234567", email: "fourth@example.com" }) });
    expect(local.status).toBe(409);
    const n = db.raw.prepare("SELECT COUNT(*) n FROM users WHERE email LIKE '%@example.com'").get().n;
    expect(n).toBe(2);
  });
});

describe("sign-up form: plain errors and a Nepali example", () => {
  it("names the wrong field instead of 'Invalid input'", () => {
    const mobile = signupErrorMessage([{ path: "mobile", message: "x" }], "Invalid input");
    expect(mobile).toContain("mobile number");
    expect(mobile).toContain("96, 97 or 98");
    expect(signupErrorMessage([{ path: "email", message: "Invalid email" }], "Invalid input")).toContain("email address");
    expect(signupErrorMessage([{ path: "password", message: "too short" }], "Invalid input")).toContain("at least 8 characters");
    expect(signupErrorMessage([{ path: "name", message: "too short" }], "Invalid input")).toContain("your name");
    expect(signupErrorMessage([{ path: "address.ward", message: "too long" }], "Invalid input")).toContain("address");
    for (const issues of [undefined, [], [{ path: "somethingNew", message: "bad" }]])
      expect(signupErrorMessage(issues, "Invalid input")).not.toBe("Invalid input");
    expect(signupErrorMessage(undefined, "Mobile or email already registered")).toBe("Mobile or email already registered");
  });

  it("customer and vendor sign-up forms show a Nepali example, not +46", () => {
    const customer = read("src/customer/App.tsx");
    const vendor = read("src/vendor/App.tsx");
    expect(customer).toContain("Mobile (10 digits, e.g. 9841234567)");
    expect(vendor).toContain("Mobile (10 digits, e.g. 9841234567)");
    expect(customer).not.toContain("+46…");
    expect(vendor).not.toContain("+46…");
    expect(customer).toContain("signupErrorMessage(e.issues, e.message)");
    expect(read("src/shared/api.ts")).toContain("Array.isArray(data?.issues) ? data.issues : undefined");
  });
});

describe("points on deposit deals", () => {
  async function customerWithPoints(db: any) {
    db.raw.exec("UPDATE users SET points_balance=1000, email_verified_at='2027-01-01T00:00:00.000Z' WHERE mobile='9812345678'");
    const login = await req(db, "/api/v1/auth/customer/login", { method: "POST",
      body: { identifier: "9812345678", password: "demo-customer-password" } });
    expect(login.status).toBe(200);
    return login.json.token as string;
  }
  const balance = (db: any) => db.raw.prepare("SELECT points_balance FROM users WHERE mobile='9812345678'").get().points_balance;

  it("refuses points on a deposit deal and takes nothing", async () => {
    const db = makeD1();
    const token = await customerWithPoints(db);
    const refused = await req(db, "/api/v1/claims", { method: "POST", token,
      body: { dealId: "demo_fee_deal", partySize: 1, redeemPoints: 1000 } });
    expect(refused.status).toBe(422);
    expect(refused.json.error).toBe("points_not_redeemable");
    expect(refused.json.message).toContain("deposit");
    expect(balance(db)).toBe(1000);
    expect(db.raw.prepare("SELECT COUNT(*) n FROM claims WHERE deal_id='demo_fee_deal'").get().n).toBe(0);
    expect(db.raw.prepare("SELECT COUNT(*) n FROM points_ledger WHERE delta < 0").get().n).toBe(0);
    expect(db.raw.prepare("SELECT quantity_claimed FROM deals WHERE id='demo_fee_deal'").get().quantity_claimed).toBe(0);
  });

  it("the same customer can still book the deposit deal without points, and keeps them", async () => {
    const db = makeD1();
    const token = await customerWithPoints(db);
    const claim = await req(db, "/api/v1/claims", { method: "POST", token,
      body: { dealId: "demo_fee_deal", partySize: 1 } });
    expect(claim.status).toBe(201);
    expect(claim.json.claim.feeStatus).toBe("awaiting_payment");
    expect(claim.json.claim.pointsRedeemed).toBe(0);
    expect(claim.json.claim.balanceDuePaisa).toBe(75000);
    expect(balance(db)).toBe(1000);
  });

  it("the buy box does not offer points on deposit deals", () => {
    const customer = read("src/customer/App.tsx");
    expect(customer).toContain("{user && !bookingFeeDeal && pointsBalance >= 100 && maxPointsDiscount > 0 && (");
    expect(customer).toContain("usePoints && !bookingFeeDeal ? pointsBalance : undefined");
  });
});
