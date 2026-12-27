import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite available Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app, { bookingStage } from "../src/server/app";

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
      async run() {
        const r = db.prepare(sql).run(...(params as any[]));
        return { meta: { changes: Number(r.changes) } };
      },
    };
    return stmt;
  };
  return { prepare, batch: async (s: any[]) => Promise.all(s.map((x) => x.run())), raw: db } as any;
}

async function req(db: any, path: string, opts: any = {}) {
  const res = await app.request(path, {
    method: opts.method ?? "GET",
    headers: { "content-type": "application/json",
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test" });
  return { status: res.status, json: await res.json() as any };
}
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const vendorLogin = (db: any) => req(db, "/api/v1/vendor/auth/login",
  { method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
const customerLogin = (db: any) => req(db, "/api/v1/auth/customer/login",
  { method: "POST", body: { identifier: "9812345678", password: "demo-customer-password" } });

describe("booking journey + Money", () => {
  it("stage mapping is the one dynamic journey", () => {
    expect(bookingStage({ status: "pending_acceptance" })).toBe("awaiting_acceptance");
    expect(bookingStage({ status: "issued" })).toBe("confirmed");
    expect(bookingStage({ status: "issued", checked_in_at: "x" })).toBe("checked_in");
    expect(bookingStage({ status: "redeemed" })).toBe("redeemed");
    expect(bookingStage({ status: "no_show" })).toBe("no_show");
  });

  it("claim → check-in (idempotent) → scan redeem auto-releases + timeline for all parties", async () => {
    const db = makeD1();
    const cust = await customerLogin(db); expect(cust.status).toBe(200);
    const claim = await req(db, "/api/v1/claims", { method: "POST", token: cust.json.token,
      body: { dealId: "demo_deal", slotId: "demo_slot_1", partySize: 1 } });
    expect(claim.status).toBe(201);
    expect(claim.json.claim.stage).toBe("confirmed");
    const code = claim.json.claim.claimCode, id = claim.json.claim.id;
    // Simulate verified token payment held by SaveGara.
    db.raw.prepare("UPDATE claims SET amount_paid_paisa=50000, payout_status='held' WHERE id=?").run(id);

    const vendor = await vendorLogin(db); const vt = vendor.json.token;
    const queue = await req(db, "/api/v1/vendor/orders?stage=action", { token: vt });
    expect(queue.json.counts.confirmed).toBe(1);
    expect(queue.json.orders[0].stageLabel).toContain("Confirmed");

    const checkin = await req(db, "/api/v1/vendor/orders/check-in",
      { method: "POST", token: vt, body: { claimCode: `SAVEGARA:${code}` } });
    expect(checkin.json.claim.stage).toBe("checked_in");
    const again = await req(db, `/api/v1/vendor/orders/${id}/check-in`,
      { method: "POST", token: vt, body: {} });
    expect(again.json.alreadyCheckedIn).toBe(true);
    // Checked-in customer cannot be marked no-show.
    expect((await req(db, `/api/v1/vendor/orders/${id}/no-show`,
      { method: "POST", token: vt, body: {} })).status).toBe(409);

    const redeem = await req(db, "/api/v1/vendor/orders/redeem",
      { method: "POST", token: vt, body: { claimCode: code } });
    expect(redeem.json.claim).toMatchObject({ stage: "redeemed", payoutStatus: "released" });
    expect((await req(db, "/api/v1/vendor/orders/redeem",
      { method: "POST", token: vt, body: { claimCode: code } })).status).toBe(409);

    for (const token of [cust.json.token, vt]) {
      const tl = await req(db, `/api/v1/claims/${id}/timeline`, { token });
      expect(tl.status).toBe(200);
      expect(tl.json.timeline.map((e: any) => e.event))
        .toEqual(["confirmed", "checked_in", "redeemed"]);
    }
    const wallet = await req(db, "/api/v1/claims", { token: cust.json.token });
    expect(wallet.json.claims[0].stageLabel).toContain("Redeemed");
    const notes = await req(db, "/api/v1/notifications", { token: cust.json.token });
    expect(notes.json.notifications.some((n: any) => n.kind === "claim_checked_in")).toBe(true);
    expect(notes.json.notifications.some((n: any) => n.kind === "claim_redeemed")).toBe(true);

    const money = await req(db, "/api/v1/vendor/money", { token: vt });
    expect(money.json.purpose).toContain("passes through SaveGara");
    expect(money.json.summary.readyToPayOutPaisa).toBeGreaterThan(0);
    expect(money.json.summary.readyCount).toBe(1);
    expect(money.json.summary.redeemedSalesPaisa).toBeGreaterThan(0);
    expect(money.json.flow).toHaveLength(4);
    expect(money.json.ledger[0]).toMatchObject({ kind: "released", claimCode: code });
    expect(money.json.payoutDestination.action).toContain("Business");
  });

  it("queue scales: stage filter, search, pagination, bulk accept, no-show keeps held money", async () => {
    const db = makeD1();
    const now = new Date().toISOString();
    const insertUser = db.raw.prepare(`INSERT INTO users
      (id, name, mobile, password_hash, created_at, updated_at)
      VALUES (?, ?, ?, 'x', ?, ?)`);
    const insert = db.raw.prepare(`INSERT INTO claims
      (id, deal_id, vendor_id, user_id, party_size, status, claim_code, payment_mode,
       amount_paid_paisa, vendor_payable_paisa, balance_due_paisa, payout_status,
       created_at, updated_at) VALUES (?, 'demo_deal', 'demo_vendor', ?,
       1, ?, ?, 'token', 50000, 35010, 99900, 'held', ?, ?)`);
    for (let i = 0; i < 120; i++) {
      insertUser.run(`bulk_user_${i}`, `Bulk ${i}`, `9800000${String(100 + i)}`, now, now);
      insert.run(`clm_bulk_${i}`, `bulk_user_${i}`,
        i < 60 ? "pending_acceptance" : "issued",
        `SG-${String(100000 + i)}`, now, now);
    }
    const vendor = await vendorLogin(db); const vt = vendor.json.token;

    const page1 = await req(db, "/api/v1/vendor/orders?stage=action&limit=50", { token: vt });
    expect(page1.json.total).toBe(120);
    expect(page1.json.orders).toHaveLength(50);
    expect(page1.json.orders[0].stage).toBe("awaiting_acceptance"); // action first
    expect(page1.json.counts).toMatchObject({ awaiting_acceptance: 60, confirmed: 60, action: 120 });
    const page3 = await req(db, "/api/v1/vendor/orders?stage=action&limit=50&offset=100", { token: vt });
    expect(page3.json.orders).toHaveLength(20);
    const found = await req(db, "/api/v1/vendor/orders?stage=all&search=SG-100119", { token: vt });
    expect(found.json.orders).toHaveLength(1);

    const awaiting = await req(db, "/api/v1/vendor/orders?stage=awaiting_acceptance&limit=100", { token: vt });
    const bulk = await req(db, "/api/v1/vendor/orders/bulk-accept",
      { method: "POST", token: vt, body: { ids: awaiting.json.orders.map((o: any) => o.id) } });
    expect(bulk.json.accepted).toBe(60);
    const after = await req(db, "/api/v1/vendor/orders?stage=action&limit=1", { token: vt });
    expect(after.json.counts).toMatchObject({ awaiting_acceptance: 0, confirmed: 120 });

    const noShow = await req(db, "/api/v1/vendor/orders/clm_bulk_119/no-show",
      { method: "POST", token: vt, body: { note: "Did not arrive" } });
    expect(noShow.json.claim.stage).toBe("no_show");
    expect(noShow.json.claim.payoutStatus).toBe("held"); // never auto-forfeited
    expect(noShow.json.claim.moneyNote).toContain("Nexus decides");
    const nexusNotes = db.raw.prepare(
      "SELECT kind FROM notifications WHERE recipient_kind='nexus'").all() as any[];
    expect(nexusNotes.some((n) => n.kind === "no_show_held_money")).toBe(true);
    const tl = await req(db, "/api/v1/claims/clm_bulk_119/timeline", { token: vt });
    expect(tl.json.timeline.at(-1)).toMatchObject({ event: "no_show", actorKind: "vendor" });
  });

  it("UI + migration guards: scan, queue tabs, journey, Money purpose", () => {
    const vendorApp = read("src/vendor/App.tsx");
    for (const needle of ["Scan QR with camera", "BarcodeDetector", "Bookings queue",
      "Accept all", "JourneyDots", "BookingTimeline", "Money — earnings through SaveGara",
      "Ready to pay out", "How money moves", "Ledger — every release"])
      expect(vendorApp).toContain(needle);
    const migration = read("database/migrations/011-booking-journey.sql");
    expect(migration).toContain("booking_events");
    expect(migration).toContain("checked_in_at");
    expect(read("src/customer/App.tsx")).toContain("stageLabel");
  });
});
