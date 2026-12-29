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
      async run() { const r = db.prepare(sql).run(...(params as any[]));
        return { meta: { changes: Number(r.changes) } }; },
    };
    return stmt;
  };
  return { prepare, batch: async (stmts: any[]) => Promise.all(stmts.map((s) => s.run())),
    raw: db } as unknown as D1Database;
}
async function req(db: D1Database, path: string,
  opts: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await app.request(path, {
    method: opts.method ?? "GET",
    headers: { "content-type": "application/json",
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test" });
  return { status: res.status, json: await res.json() as any };
}
const src = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("profile/rewards cleanup", () => {
  it("signup saves address + interests and notifies the inviter on join", async () => {
    const db = makeD1();
    const inviter = await req(db, "/api/v1/auth/customer/signup", { method: "POST", body: {
      name: "Inviter", mobile: "9841111111", email: "u9841111111@example.com", password: "password123", consent: true } });
    expect(inviter.status).toBe(201);
    const code = inviter.json.user.referralCode ??
      (await req(db, "/api/v1/referral/me", { token: inviter.json.token })).json.referralCode;
    const friend = await req(db, "/api/v1/auth/customer/signup", { method: "POST", body: {
      name: "Friend", mobile: "9842222223", email: "friend@example.com",
      password: "password123", consent: true, referralCode: code,
      interestCategorySlugs: ["food", "spa", "food"],
      address: { label: "Home", area: "Thamel", municipality: "Kathmandu Metropolitan",
        ward: "26", tole: "Jyatha", landmark: "Garden of Dreams",
        directionsNote: "Blue gate", city: "Kathmandu Valley", lat: 27.7166, lng: 85.3117 },
    } });
    expect(friend.status).toBe(201);
    const addresses = await req(db, "/api/v1/addresses", { token: friend.json.token });
    expect(addresses.json.addresses).toHaveLength(1);
    expect(addresses.json.addresses[0]).toMatchObject({ label: "Home", area: "Thamel",
      ward: "26", tole: "Jyatha", landmark: "Garden of Dreams", isDefault: true });
    expect(addresses.json.addresses[0].plusCode).toMatch(/^7MV7/);
    const alerts = await req(db, "/api/v1/alerts", { token: friend.json.token });
    expect(alerts.json.alerts.map((a: any) => a.categorySlug).sort()).toEqual(["food", "spa"]);
    const notes = await req(db, "/api/v1/notifications", { token: inviter.json.token });
    expect(notes.json.notifications.some((n: any) => n.kind === "referral_joined")).toBe(true);
  });

  it("Nexus controls Weekly/Monthly Drops; customer enters a specific drop", async () => {
    const db = makeD1();
    const nexus = await req(db, "/api/v1/nexus/auth/login", { method: "POST", body: {
      email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    const nt = nexus.json.token;
    const config = await req(db, "/api/v1/nexus/rewards/config", { method: "PUT", token: nt, body: {
      weeklyDropEnabled: true, weeklyDropTitle: "Friday Weekly Drop",
      weeklyDropPrize: "Free spa session", monthlyDropEnabled: true,
      monthlyDropTitle: "Big Monthly Drop", monthlyDropPrize: "Travel voucher" } });
    expect(config.status).toBe(200);
    expect(config.json.config.weeklyDropTitle).toBe("Friday Weekly Drop");
    const weekly = await req(db, "/api/v1/nexus/draws", { method: "POST", token: nt, body: {
      title: "Friday Weekly Drop", prizeDescription: "Free spa session", cadence: "weekly" } });
    const monthly = await req(db, "/api/v1/nexus/draws", { method: "POST", token: nt, body: {
      title: "Big Monthly Drop", prizeDescription: "Travel voucher", cadence: "monthly" } });
    expect(weekly.json.draw.cadence).toBe("weekly");
    expect(monthly.json.draw.cadence).toBe("monthly");

    const cust = await req(db, "/api/v1/auth/customer/signup", { method: "POST", body: {
      name: "Player", mobile: "9843333333", email: "u9843333333@example.com", password: "password123", consent: true } });
    await req(db, "/api/v1/auth/email-verification/verify", { method: "POST",
      body: { token: cust.json.emailVerification.testToken } });
    const me = await req(db, "/api/v1/rewards/me", { token: cust.json.token });
    expect(me.json.drops.weekly.draw.id).toBe(weekly.json.draw.id);
    expect(me.json.drops.monthly.draw.id).toBe(monthly.json.draw.id);
    const entered = await req(db, "/api/v1/rewards/draw/enter", { method: "POST",
      token: cust.json.token, body: { drawId: monthly.json.draw.id } });
    expect(entered.status).toBe(201);
    expect(entered.json.draw.cadence).toBe("monthly");

    await req(db, "/api/v1/nexus/rewards/config", { method: "PUT", token: nt,
      body: { weeklyDropEnabled: false } });
    const paused = await req(db, "/api/v1/rewards/draw/enter", { method: "POST",
      token: cust.json.token, body: { drawId: weekly.json.draw.id } });
    expect(paused.status).toBe(409);
    const after = await req(db, "/api/v1/rewards/me", { token: cust.json.token });
    expect(after.json.drops.weekly).toMatchObject({ enabled: false, draw: null });
  });

  it("profile is compact; signup owns address/interests; rewards are visual cards", () => {
    const app = src("src/customer/App.tsx");
    const extras = src("src/customer/Extras.tsx");
    const upgrade = src("src/customer/Upgrade.tsx");
    const vendor = src("src/vendor/Extras.tsx") + src("src/vendor/App.tsx");
    const nexus = src("src/nexus/App.tsx");
    const migration = src("database/migrations/019-profile-rewards-cleanup.sql");

    expect(app).toContain("sg-profile-hero");
    expect(app).toContain('📱 {t("profile.verifyMobile")}');
    expect(app).not.toContain("Mobile not verified yet");
    expect(app).not.toContain("Pay-at-venue deals can be claimed with your account");
    expect(app).not.toContain("function ChangePassword");
    expect(app).not.toContain("<AddressBook");
    expect(app).toContain('t("auth.interestsTitle")');
    expect(app).toContain('t("auth.addressTitle")');
    for (const field of ["Municipality", "Ward", "Tole", "Landmark", "Directions", "Add GPS pin"])
      expect(app).toContain(field);
    expect(app).toContain('t("rewards.title")');
    expect(app).toContain('dropCard("weekly")');
    expect(app).toContain('dropCard("monthly")');
    expect(extras).toContain("sg-interest-grid");
    expect(extras).not.toContain("Bill cashback");
    expect(upgrade).toContain("Share invite");
    expect(upgrade).toContain('t("invite.text")');
    expect(upgrade).not.toContain("My addresses");
    expect(vendor.toLowerCase()).not.toContain("cashback");
    expect(nexus).toContain("Weekly Drop on");
    expect(nexus).toContain("Monthly Drop on");
    expect(nexus).toContain("Create Weekly / Monthly Drop");
    expect(migration).toContain("DROP TABLE IF EXISTS bill_cashback_claims");
    expect(migration).toContain("ADD COLUMN cadence");
  });
});
