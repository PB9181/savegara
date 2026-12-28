import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite available Node 22.5+/24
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
// Nepal (Asia/Kathmandu, UTC+5:45) calendar date, offset by whole days.
const nptDate = (offsetDays: number) => {
  const d = new Date(Date.now() + (5 * 60 + 45) * 60000 + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
};

function seedBookings(db: any) {
  const raw = db.raw;
  // Second offering/package for the same vendor.
  raw.prepare(`INSERT INTO deals (id, vendor_id, category_id, title, description, status,
    normal_price_paisa, deal_price_paisa, quantity_total, quantity_claimed, payment_mode,
    token_amount_paisa, terms_inclusions, redemption_method, bookable, expires_at, created_at, updated_at)
    VALUES ('deal_pkg2','demo_vendor','cat_food','[DEMO] Momo Package','x','live',
    100000,50000,50,0,'pay_at_venue',0,'','Show code',1,'2099-01-01T00:00:00Z',
    '2026-12-26T00:00:00Z','2026-12-26T00:00:00Z')`).run();
  const slot = raw.prepare(`INSERT INTO deal_slots (id, deal_id, branch_id, slot_date, starts_at, ends_at, capacity, booked, is_peak, created_at, updated_at)
    VALUES (?,?, 'demo_branch', ?, '10:00','11:00', 20, 0, 0, '2026-12-26T00:00:00Z','2026-12-26T00:00:00Z')`);
  slot.run("slot_yday", "demo_deal", nptDate(-1));
  slot.run("slot_today", "demo_deal", nptDate(0));
  slot.run("slot_tmrw", "demo_deal", nptDate(1));
  slot.run("slot_pkg_today", "deal_pkg2", nptDate(0));
  slot.run("slot_pkg_past", "deal_pkg2", nptDate(-5));
  // One active claim per deal+customer, so each booking gets its own customer.
  const user = raw.prepare(`INSERT INTO users (id, name, mobile, created_at, updated_at)
    VALUES (?,?,?, '2026-12-26T00:00:00Z','2026-12-26T00:00:00Z')`);
  let n = 0;
  const claim = { run: (id: string, deal: string, slotId: string, status: string, code: string, exp: string) => {
    n++; user.run(`cust_${n}`, `Customer ${n}`, `98000000${String(n).padStart(2, "0")}`);
    raw.prepare(`INSERT INTO claims (id, deal_id, vendor_id, user_id, branch_id, slot_id,
      party_size, status, claim_code, payment_mode, expires_at, created_at, updated_at)
      VALUES (?,?, 'demo_vendor',?,'demo_branch',?,1,?,?,'pay_at_venue',?,
      '2026-12-26T00:00:00Z','2026-12-26T00:00:00Z')`).run(id, deal, `cust_${n}`, slotId, status, code, exp);
  } };
  const future = "2099-01-01T00:00:00Z";
  claim.run("c_yday_unused", "demo_deal", "slot_yday", "issued", "SG-YDAY01", future);
  claim.run("c_yday_used", "demo_deal", "slot_yday", "redeemed", "SG-YDAY02", future);
  claim.run("c_today", "demo_deal", "slot_today", "issued", "SG-TODAY1", future);
  claim.run("c_tmrw", "demo_deal", "slot_tmrw", "pending_acceptance", "SG-TMRW01", future);
  claim.run("c_pkg_today", "deal_pkg2", "slot_pkg_today", "issued", "SG-PKG001", future);
  claim.run("c_pkg_past_unused", "deal_pkg2", "slot_pkg_past", "issued", "SG-PKG002", future);
  claim.run("c_expired_unused", "demo_deal", "slot_tmrw", "issued", "SG-EXP001", "2020-01-01T00:00:00Z");
}
const codes = (r: any) => r.json.orders.map((o: any) => o.claimCode).sort();

describe("vendor Bookings date + offering filters", () => {
  it("today / tomorrow / yesterday / upcoming / past / specific date (Nepal time)", async () => {
    const db = makeD1(); seedBookings(db);
    const login = await req(db, "/api/v1/vendor/auth/login",
      { method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const t = login.json.token; expect(login.status).toBe(200);
    const get = (qs: string) => req(db, `/api/v1/vendor/orders?stage=all&${qs}`, { token: t });

    expect(codes(await get("when=today"))).toEqual(["SG-PKG001", "SG-TODAY1"]);
    expect(codes(await get("when=tomorrow"))).toEqual(["SG-EXP001", "SG-TMRW01"]);
    expect(codes(await get("when=yesterday"))).toEqual(["SG-YDAY01", "SG-YDAY02"]);
    expect(codes(await get("when=upcoming"))).toEqual(["SG-EXP001", "SG-PKG001", "SG-TMRW01", "SG-TODAY1"]);
    expect(codes(await get("when=past"))).toEqual(["SG-PKG002", "SG-YDAY01", "SG-YDAY02"]);
    expect(codes(await get(`when=date&date=${nptDate(-5)}`))).toEqual(["SG-PKG002"]);
    expect((await get("when=all")).json.total).toBe(7);
    const today = await get("when=today");
    expect(today.json.whenCounts).toMatchObject({ all: 7, today: 2, tomorrow: 2, yesterday: 2, past: 3 });
    expect(today.json.orders[0].bookingDate).toBe(nptDate(0));
  });

  it("past unused = active bookings whose date/expiry passed; redeemed excluded", async () => {
    const db = makeD1(); seedBookings(db);
    const login = await req(db, "/api/v1/vendor/auth/login",
      { method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const r = await req(db, "/api/v1/vendor/orders?stage=all&when=past_unused", { token: login.json.token });
    expect(codes(r)).toEqual(["SG-EXP001", "SG-PKG002", "SG-YDAY01"]);
    expect(r.json.orders.every((o: any) => o.pastUnused)).toBe(true);
    expect(r.json.whenCounts.past_unused).toBe(3);
  });

  it("offering/package filter + picker counts, combined with date and stage", async () => {
    const db = makeD1(); seedBookings(db);
    const login = await req(db, "/api/v1/vendor/auth/login",
      { method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const t = login.json.token;
    const pkg = await req(db, "/api/v1/vendor/orders?stage=all&dealId=deal_pkg2", { token: t });
    expect(codes(pkg)).toEqual(["SG-PKG001", "SG-PKG002"]);
    expect(pkg.json.offers).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "deal_pkg2", bookings: 2 }),
      expect.objectContaining({ id: "demo_deal", bookings: 5 }),
    ]));
    const combo = await req(db, "/api/v1/vendor/orders?stage=confirmed&when=today&dealId=demo_deal", { token: t });
    expect(codes(combo)).toEqual(["SG-TODAY1"]);
    expect(combo.json.counts.confirmed).toBe(1);
    // Search still works across filters; unknown offering = empty, not error.
    expect(codes(await req(db, "/api/v1/vendor/orders?stage=all&search=PKG002", { token: t }))).toEqual(["SG-PKG002"]);
    expect((await req(db, "/api/v1/vendor/orders?stage=all&dealId=nope", { token: t })).json.total).toBe(0);
  });

  it("UI: renamed Bookings, date chips, offering picker, clear filters", () => {
    const ui = read("src/vendor/App.tsx");
    expect(ui).toContain('bookings: t("vendor.bookings")');
    expect(ui).not.toContain("Today bookings");
    for (const label of ["All dates", "Tomorrow", "Yesterday", "Upcoming", "Past unused",
      "Offering / package", "Specific date", "Clear filters", "All offerings"])
      expect(ui).toContain(label);
    expect(read("database/migrations/012-booking-filters.sql")).toContain("idx_claims_vendor_deal_status");
  });
});
