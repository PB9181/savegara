import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";

import app from "../src/server/app";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const one = (db: any, sql: string) => (db.prepare(sql).get() as any).n;

function seeded() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(read("database/schema.sql"));
  db.exec(read("database/seed-demo.sql"));
  db.exec(read("database/seed-booking-fee-trials.sql"));
  return db;
}

describe("booking-fee trial seed: 1 vendor and 2 deals per category", () => {
  it("creates 18 trial vendors and 36 live booking-fee deals with pictures", () => {
    const db = seeded();
    db.exec(read("database/seed-booking-fee-trials.sql"));
    expect(one(db, "SELECT COUNT(*) n FROM vendors WHERE id LIKE 'test_vendor_%'")).toBe(18);
    expect(one(db, "SELECT COUNT(*) n FROM deals WHERE id LIKE 'test_deal_%' AND status='live' AND fee_model='booking_fee'")).toBe(36);
    expect(one(db, "SELECT COUNT(DISTINCT commission_rate_bps) n FROM vendors WHERE id LIKE 'test_vendor_%'")).toBeGreaterThan(8);
    expect(one(db, "SELECT COUNT(DISTINCT normal_price_paisa) n FROM deals WHERE id LIKE 'test_deal_%'")).toBeGreaterThan(20);
    expect(one(db, `SELECT COUNT(*) n FROM deals WHERE id LIKE 'test_deal_%'
      AND photo_keys_json LIKE '%images.unsplash.com%'`)).toBe(36);
    const perCat = db.prepare(`SELECT c.slug, COUNT(DISTINCT v.id) vendors, COUNT(d.id) deals
      FROM categories c
      LEFT JOIN deals d ON d.category_id=c.id AND d.id LIKE 'test_deal_%'
      LEFT JOIN vendors v ON v.id=d.vendor_id
      GROUP BY c.slug`).all() as any[];
    expect(perCat).toHaveLength(18);
    for (const row of perCat) expect([row.vendors, row.deals]).toEqual([1, 2]);
    expect(one(db, `SELECT COUNT(*) n FROM deals d
      JOIN vendors v ON v.id=d.vendor_id
      WHERE d.id LIKE 'test_deal_%' AND d.fee_override=1
        AND d.commission_rate_bps <> v.commission_rate_bps`)).toBe(18);
    expect(one(db, `SELECT COUNT(*) n FROM vendor_fee_agreements a
      JOIN vendors v ON v.id=a.vendor_id
      WHERE a.vendor_id LIKE 'test_vendor_%'
        AND a.commission_rate_bps=v.commission_rate_bps
        AND a.agreed_discount_bps=v.agreed_discount_bps`)).toBe(18);
    expect(one(db, "SELECT COUNT(*) n FROM deals WHERE id='demo_deal'")).toBe(1);
  });

  it("public deals API returns the trial booking-fee prices", async () => {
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
    const spa = json.deals.find((d: any) => d.id === "test_deal_spa_1");
    expect(spa.feeModel).toBe("booking_fee");
    expect(spa.normalPricePaisa).toBe(500000);
    expect(spa.dealPricePaisa).toBe(375000);
    expect(spa.bookingFeePaisa).toBe(50000);
    expect(spa.customerDiscountPct).toBe(15);
    expect(spa.photoUrl).toContain("images.unsplash.com");
    const spa2 = json.deals.find((d: any) => d.id === "test_deal_spa_2");
    expect(spa2.commissionRateBps).toBe(600);
    expect(spa2.bookingFeePaisa).toBe(13200);
  });

  it("cleanup removes the trial vendors and leaves the demo vendor", () => {
    const db = seeded();
    db.exec(read("database/seed-placeholder-test-cleanup.sql"));
    expect(one(db, "SELECT COUNT(*) n FROM vendors WHERE id LIKE 'test_vendor_%'")).toBe(0);
    expect(one(db, "SELECT COUNT(*) n FROM deals WHERE id LIKE 'test_deal_%'")).toBe(0);
    expect(one(db, "SELECT COUNT(*) n FROM vendor_fee_agreements WHERE vendor_id LIKE 'test_vendor_%'")).toBe(0);
    expect(one(db, "SELECT COUNT(*) n FROM vendors WHERE id='demo_vendor'")).toBe(1);
  });
});
