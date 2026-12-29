import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app, { assessChatEscalation } from "../src/server/app";
import { chooseVoice, cleanSpeechText } from "../src/customer/voice";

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
    raw: db } as unknown as D1Database & { raw: any };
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
async function signup(db: D1Database, mobile = "9844444444") {
  const r = await req(db, "/api/v1/auth/customer/signup", { method: "POST", body: {
    name: "Points Tester", mobile, email: `p${mobile}@example.com`,
    password: "password123", consent: true } });
  expect(r.status).toBe(201);
  await req(db, "/api/v1/auth/email-verification/verify", { method: "POST",
    body: { token: r.json.emailVerification.testToken } });
  return r.json;
}
async function nexusToken(db: D1Database) {
  const r = await req(db, "/api/v1/nexus/auth/login", { method: "POST", body: {
    email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
  expect(r.status).toBe(200);
  return r.json.token as string;
}

describe("wheel, points, Ask gate and voice", () => {
  it("points ledger explains earn/redeem/return for customer and Nexus", async () => {
    const db = makeD1();
    const cust = await signup(db);
    const userId = cust.user.id;
    // Seed a realistic history through the same table production writes to.
    db.raw.prepare("UPDATE users SET points_balance=150 WHERE id=?").run(userId);
    const insert = db.raw.prepare(`INSERT INTO points_ledger
      (id,user_id,delta,reason,entity_kind,entity_id,balance_after,note,actor_kind,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`);
    insert.run("pts_1", userId, 100, "referral", "referral", "ref_1", 100,
      "Friend redeemed", "system", "2026-12-20T00:00:00.000Z");
    insert.run("pts_2", userId, 100, "scratch_win", "rewards", "scr_1", 200,
      null, "system", "2026-12-21T00:00:00.000Z");
    insert.run("pts_3", userId, -100, "claim_redeem", "claim", "clm_1", 100,
      "100 points = NPR 10 off", "customer", "2026-12-22T00:00:00.000Z");
    insert.run("pts_4", userId, 50, "claim_cancelled_refund", "claim", "clm_2", 150,
      null, "customer", "2026-12-23T00:00:00.000Z");

    const me = await req(db, "/api/v1/rewards/me", { token: cust.token });
    expect(me.status).toBe(200);
    expect(me.json.pointsBalance).toBe(150);
    expect(me.json.pointsSummary).toMatchObject({
      balance: 150, earned: 200, redeemed: 100, returned: 50,
      redeemableNowPaisa: 1000 });
    expect(me.json.pointsSummary.rules.redeem).toContain("100 points = NPR 10");
    expect(me.json.pointsLedger).toHaveLength(4);
    expect(me.json.pointsLedger[0]).toMatchObject({
      label: "Points returned — claim cancelled", delta: 50, balanceAfter: 150 });

    const nt = await nexusToken(db);
    const admin = await req(db, `/api/v1/nexus/customers/${userId}/points`, { token: nt });
    expect(admin.status).toBe(200);
    expect(admin.json.customer.name).toBe("Points Tester");
    expect(admin.json.summary).toMatchObject({ earned: 200, redeemed: 100, returned: 50 });
    expect(admin.json.byReason.map((r: any) => r.reason)).toContain("claim_redeem");
    const redeemed = await req(db,
      `/api/v1/nexus/customers/${userId}/points?type=redeemed`, { token: nt });
    expect(redeemed.json.ledger).toHaveLength(1);
    expect(redeemed.json.ledger[0].delta).toBe(-100);

    const customers = await req(db, "/api/v1/nexus/customers?q=Points%20Tester", { token: nt });
    expect(customers.json.customers[0]).toMatchObject({
      pointsBalance: 150, pointsEarned: 200, pointsRedeemed: 100 });
    expect(customers.json.summary.pointsOutstanding).toBeGreaterThanOrEqual(150);
  });

  it("Ask solves first; spam/generic/duplicate/rate-limit create no extra tickets", async () => {
    const db = makeD1();
    const cust = await signup(db, "9845555556");
    const nt = await nexusToken(db);

    const talk = await req(db, "/api/v1/chat", { method: "POST", token: cust.token,
      body: { message: "talk to a person" } });
    expect(talk.json).toMatchObject({ resolved: false, needsHuman: false,
      suggestedAction: "describe_issue" });
    expect(assessChatEscalation("help").ok).toBe(false);
    expect(assessChatEscalation("buy followers https://spam.example.com now please").ok).toBe(false);
    expect(assessChatEscalation(
      "Vendor refused my claim code ABC123 today and asked full price").ok).toBe(true);

    const generic = await req(db, "/api/v1/chat/escalate", { method: "POST",
      token: cust.token, body: { message: "help me", attemptedResolution: true,
        stillNeedsHuman: true } });
    expect(generic.status).toBe(422);
    expect(generic.json.ticketCreated).toBe(false);

    const genuineBody = {
      message: "Vendor refused my claim code ABC123 today and asked me to pay full price",
      transcript: "user: vendor refused\nbot: guarantee explained",
      attemptedResolution: true, stillNeedsHuman: true, claimCode: "ABC123" };
    const genuine = await req(db, "/api/v1/chat/escalate", { method: "POST",
      token: cust.token, body: genuineBody });
    expect(genuine.status).toBe(201);
    expect(genuine.json.ticketCreated).toBe(true);

    const duplicate = await req(db, "/api/v1/chat/escalate", { method: "POST",
      token: cust.token, body: genuineBody });
    expect(duplicate.status).toBe(200);
    expect(duplicate.json).toMatchObject({ ticketCreated: false, duplicate: true,
      ticketId: genuine.json.ticketId });

    for (const message of [
      "My payment through eSewa was charged twice yesterday for a token deal",
      "I cannot login because the OTP verification code never arrives on my mobile",
    ]) {
      const r = await req(db, "/api/v1/chat/escalate", { method: "POST",
        token: cust.token, body: { message, attemptedResolution: true,
          stillNeedsHuman: true } });
      expect(r.status).toBe(201);
    }
    const limited = await req(db, "/api/v1/chat/escalate", { method: "POST",
      token: cust.token, body: {
        message: "The booking slot page shows an error and my confirmed code disappeared",
        attemptedResolution: true, stillNeedsHuman: true } });
    expect(limited.status).toBe(429);
    expect(limited.json.ticketCreated).toBe(false);

    const support = await req(db, "/api/v1/nexus/support?view=all&pageSize=25", { token: nt });
    const mine = support.json.tickets.filter((t: any) => t.customerName === "Points Tester");
    expect(mine).toHaveLength(3);
    expect(mine[0].contactPhone).toBe("9845555556");
    expect(mine[0].spamScore).toBeGreaterThanOrEqual(0);

    const one = await req(db, `/api/v1/nexus/support/${genuine.json.ticketId}/resolve-delete`,
      { method: "POST", token: nt, body: { reason: "Handled by phone and removed." } });
    expect(one.json).toMatchObject({ ok: true, status: "resolved", deleted: true });
    const rest = mine.filter((t: any) => t.id !== genuine.json.ticketId).map((t: any) => t.id);
    const bulk = await req(db, "/api/v1/nexus/support/resolve-delete-bulk",
      { method: "POST", token: nt, body: { ids: rest, reason: "Queue cleaned." } });
    expect(bulk.json.deleted).toBe(2);
    const after = await req(db, "/api/v1/nexus/support?view=all&pageSize=25", { token: nt });
    expect(after.json.tickets.filter((t: any) => t.customerName === "Points Tester"))
      .toHaveLength(0);
    expect(after.json.counts.openTickets).toBe(0);
  });

  it("tickets are registered-customer only; guests get email/call route", async () => {
    const db = makeD1();
    const message = "Vendor refused my paid booking code XYZ987 at the venue today";
    const guest = await req(db, "/api/v1/chat/escalate", { method: "POST",
      body: { message, attemptedResolution: true, stillNeedsHuman: true,
        contactName: "Guest", contactPhone: "9846666666" } });
    expect(guest.status).toBe(401);
    expect(guest.json).toMatchObject({ error: "registered_customers_only",
      ticketCreated: false });
    expect(guest.json.message).toContain("Sign in");
  });

  it("wheel is always visible; voice helpers and UI are wired honestly", () => {
    const app = src("src/customer/App.tsx");
    const voice = src("src/customer/voice.ts");
    const nexus = src("src/nexus/Operations.tsx");
    const migration = src("database/migrations/020-wheel-points-support-voice.sql");
    expect(app).toContain('t("rewards.wheelTitle")');
    expect(app).toContain("Wheel is here — entries open when Nexus publishes a real prize");
    expect(app).toContain("{wheelCard}");
    expect(app).toContain("Your points");
    expect(app).toContain("pointsLedger");
    expect(app).not.toContain("Did that solve it?");
    expect(app).not.toContain("Still need a person");
    expect(app).toContain("Auto · नेपाली + English");
    expect(app).toContain("Open a ticket");
    expect(app).toContain("🎤 Speak");
    expect(app).toContain("Voice answers on");
    expect(app).toContain("SaveGara receives only the text question");
    expect(voice).toContain("webkitSpeechRecognition");
    expect(voice).toContain("SpeechSynthesisUtterance");
    expect(nexus).toContain("Points ledger");
    expect(nexus).toContain("Resolve + delete selected");
    expect(nexus).toContain("WhatsApp");
    expect(migration).toContain("ADD COLUMN balance_after");
    expect(migration).toContain("ADD COLUMN deleted_at");
    expect(cleanSpeechText("🎉 **100 points** = NPR 10 • grab")).toBe("100 points = NPR 10 grab");
    expect(chooseVoice([
      { name: "US", lang: "en-US" }, { name: "Nepal", lang: "en-NP" },
    ], "en-NP")?.name).toBe("Nepal");
  });
});
