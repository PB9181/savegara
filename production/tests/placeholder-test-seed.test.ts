import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";

import app from "../src/server/app";
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
function seeded() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(read("database/schema.sql"));
  db.exec(read("database/seed-demo.sql"));
  db.exec(read("database/seed-placeholder-test.sql"));
  return db;
}
const one = (db: any, sql: string) => (db.prepare(sql).get() as any).n;

describe("placeholder test seed: 1 vendor per category, 2 deals each", () => {
  it("creates 18 TEST vendors, 36 live deals, 18 valley pins, idempotently", () => {
    const db = seeded();
    db.exec(read("database/seed-placeholder-test.sql")); // paste again: no dupes
    expect(one(db, "SELECT COUNT(*) n FROM vendors WHERE id LIKE 'test_vendor_%'")).toBe(18);
    expect(one(db, "SELECT COUNT(*) n FROM deals WHERE id LIKE 'test_deal_%' AND status='live'")).toBe(36);
    expect(one(db, `SELECT COUNT(*) n FROM vendor_branches
      WHERE id LIKE 'test_branch_%' AND lat BETWEEN 27.5 AND 27.9
        AND lng BETWEEN 85.2 AND 85.5 AND plus_code LIKE '7MV%'`)).toBe(18);
    // Exactly one vendor and two deals in every category.
    const perCat = db.prepare(`SELECT c.slug, COUNT(DISTINCT v.id) vendors, COUNT(d.id) deals
      FROM categories c
      LEFT JOIN deals d ON d.category_id=c.id AND d.id LIKE 'test_deal_%'
      LEFT JOIN vendors v ON v.id=d.vendor_id
      GROUP BY c.slug`).all() as any[];
    expect(perCat).toHaveLength(18);
    for (const row of perCat) expect([row.vendors, row.deals]).toEqual([1, 2]);
    // Distinct areas/pins, pictures, prices, payment + deal-type variety.
    expect(one(db, "SELECT COUNT(DISTINCT area) n FROM vendor_branches WHERE id LIKE 'test_branch_%'")).toBe(18);
    expect(one(db, `SELECT COUNT(*) n FROM deals WHERE id LIKE 'test_deal_%'
      AND photo_keys_json LIKE '%images.unsplash.com%'`)).toBe(36);
    expect(one(db, "SELECT COUNT(DISTINCT payment_mode) n FROM deals WHERE id LIKE 'test_deal_%'")).toBe(3);
    expect(one(db, "SELECT COUNT(DISTINCT deal_type) n FROM deals WHERE id LIKE 'test_deal_%'")).toBe(5);
    expect(one(db, "SELECT COUNT(*) n FROM deal_slots WHERE id LIKE 'test_slot_%'")).toBeGreaterThan(50);
  });

  it("is clearly TEST, consumes no SG-V numbers, and has no usable login", () => {
    const db = seeded();
    expect(one(db, `SELECT COUNT(*) n FROM vendors WHERE id LIKE 'test_vendor_%'
      AND business_name LIKE '[TEST]%' AND vendor_number IS NULL
      AND email LIKE '%@test.savegara.invalid' AND email_verified_at IS NOT NULL`)).toBe(18);
    expect(one(db, `SELECT COUNT(*) n FROM deals WHERE id LIKE 'test_deal_%'
      AND title LIKE '[TEST]%' AND description LIKE '%Not a real offer%'`)).toBe(36);
    expect(one(db, `SELECT COUNT(*) n FROM vendor_staff WHERE id LIKE 'test_staff_%'
      AND password_hash='TEST_DISABLED_NO_LOGIN'`)).toBe(18);
  });

  it("public deals API serves all 36 with pictures and pins", async () => {
    const raw = seeded();
    const prepare = (sql: string) => {
      let params: unknown[] = [];
      const stmt = {
        bind(...p: unknown[]) { params = p; return stmt; },
        async first() { return raw.prepare(sql).get(...(params as any[])) ?? null; },
        async all() { return { results: raw.prepare(sql).all(...(params as any[])) }; },
        async run() { const r = raw.prepare(sql).run(...(params as any[])); return { meta: { changes: Number(r.changes) } }; },
      };
      return stmt;
    };
    const db = { prepare, batch: async (s: any[]) => Promise.all(s.map((x) => x.run())) } as any;
    const res = await app.request("/api/v1/deals?limit=100", {}, { DB: db, APP_ENV: "test" });
    expect(res.status).toBe(200);
    const json = await res.json() as any;
    const test = json.deals.filter((d: any) => d.id.startsWith("test_deal_"));
    expect(test).toHaveLength(36);
    expect(new Set(test.map((d: any) => d.category)).size).toBe(18);
    for (const d of test) {
      expect(d.photoUrl).toContain("images.unsplash.com");
      expect(d.address?.latitude).toBeGreaterThan(27.5);
      expect(d.address?.plusCode).toMatch(/^7MV/);
    }
  });

  it("cleanup removes placeholders and test claims, keeps real/demo rows", () => {
    const db = seeded();
    db.exec(`INSERT INTO claims (id,deal_id,vendor_id,user_id,status,claim_code,payment_mode,created_at,updated_at)
      VALUES ('claim_test_x','test_deal_food_1','test_vendor_food','demo_customer','issued','SG-TEST','pay_at_venue',datetime('now'),datetime('now'));
      INSERT INTO saved_deals (user_id,deal_id,created_at)
      VALUES ('demo_customer','test_deal_food_1',datetime('now'));
      INSERT INTO booking_receipts (id, receipt_number, claim_id, user_id, vendor_id, amount_paisa, vat_paisa, title, issued_at)
      VALUES ('rcpt_test_x','SG-R-TEST','claim_test_x','demo_customer','test_vendor_food',10000,0,'Booking fee receipt',datetime('now'));
      INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
      VALUES ('fee_test_x','test_vendor_spa',1000,2500,'Test',datetime('now'));`);
    db.exec(read("database/seed-placeholder-test-cleanup.sql"));
    db.exec(read("database/seed-placeholder-test-cleanup.sql")); // safe twice
    expect(one(db, "SELECT COUNT(*) n FROM vendors WHERE id LIKE 'test_vendor_%'")).toBe(0);
    expect(one(db, "SELECT COUNT(*) n FROM deals WHERE id LIKE 'test_deal_%'")).toBe(0);
    expect(one(db, "SELECT COUNT(*) n FROM vendor_branches WHERE id LIKE 'test_branch_%'")).toBe(0);
    expect(one(db, "SELECT COUNT(*) n FROM claims WHERE id='claim_test_x'")).toBe(0);
    expect(one(db, "SELECT COUNT(*) n FROM vendors WHERE id='demo_vendor'")).toBe(1);
    expect(one(db, "SELECT COUNT(*) n FROM deals WHERE id='demo_deal'")).toBe(1);
    expect(one(db, "SELECT COUNT(*) n FROM categories")).toBe(18);
  });
});
