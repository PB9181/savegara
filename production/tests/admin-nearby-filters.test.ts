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
      async run() { const r = db.prepare(sql).run(...(params as any[])); return { meta: { changes: Number(r.changes) } }; },
    };
    return stmt;
  };
  return { prepare, batch: async (s: any[]) => Promise.all(s.map((x) => x.run())), raw: db } as any;
}
async function req(db: any, path: string) {
  const res = await app.request(path, {}, { DB: db, APP_ENV: "test" });
  return { status: res.status, json: await res.json() as any };
}
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("Admin access + strict Nearby + ratings/filters (27 Dec 2026)", () => {
  it("Nearby radius is strict: Pokhara/Kirtipur 1 mile excludes Thamel deal", async () => {
    const db = makeD1();
    for (const preset of ["pokhara", "kirtipur"]) {
      const r = await req(db, `/api/v1/deals/nearby?preset=${preset}&radius_miles=1`);
      expect(r.json.deals, preset).toHaveLength(0);
      expect(r.json.unlocatedDeals, preset).toHaveLength(0);
      expect(r.json.strictRadius).toBe(true);
    }
    const thamel = await req(db, "/api/v1/deals/nearby?preset=thamel&radius_miles=1");
    expect(thamel.json.deals.map((d: any) => d.id)).toContain("demo_deal");
  });

  it("unpinned deals never mix into radius results; separate only on request", async () => {
    const db = makeD1();
    db.raw.prepare("UPDATE vendor_branches SET lat=NULL, lng=NULL").run();
    const strict = await req(db, "/api/v1/deals/nearby?preset=pokhara&radius_miles=1");
    expect(strict.json.deals).toHaveLength(0);
    expect(strict.json.unlocatedDeals).toHaveLength(0);
    expect(strict.json.unlocatedLiveDeals).toBeGreaterThanOrEqual(1);
    const shown = await req(db,
      "/api/v1/deals/nearby?preset=pokhara&radius_miles=1&include_unlocated=1");
    expect(shown.json.deals).toHaveLength(0);
    expect(shown.json.unlocatedDeals.length).toBeGreaterThanOrEqual(1);
    expect(shown.json.unlocatedDeals[0].distanceKm).toBeUndefined();
  });

  it("filters work: search/area/category/price/discount/payment/rating/ending sort", async () => {
    const db = makeD1();
    const ids = async (q: string) =>
      (await req(db, `/api/v1/deals?${q}`)).json.deals.map((d: any) => d.id);
    expect(await ids("search=Thamel")).toContain("demo_deal");       // area in search
    expect(await ids("search=Spa")).toContain("demo_deal");          // category/vendor
    expect(await ids("area=kathmandu")).toContain("demo_deal");      // city in area filter
    expect(await ids("area=Pokhara")).not.toContain("demo_deal");
    expect(await ids("category=spa")).toContain("demo_deal");
    expect(await ids("category=food")).not.toContain("demo_deal");
    expect(await ids("max_price_paisa=100000")).not.toContain("demo_deal");
    expect(await ids("max_price_paisa=200000")).toContain("demo_deal");
    expect(await ids("min_discount=60")).not.toContain("demo_deal"); // 50% off
    expect(await ids("min_discount=40")).toContain("demo_deal");
    expect(await ids("payment_mode=token")).toContain("demo_deal");
    expect(await ids("payment_mode=pay_at_venue")).not.toContain("demo_deal");
    expect(await ids("bookable=1")).toContain("demo_deal");
    expect(await ids("delivery=1")).not.toContain("demo_deal");
    // No verified reviews yet: min_rating excludes, top-rated still lists last
    expect(await ids("min_rating=4")).not.toContain("demo_deal");
    expect(await ids("sort=rating")).toContain("demo_deal");
    // Verified review (claim-linked) makes rating filter + sort meaningful
    db.raw.prepare(`INSERT INTO claims (id, deal_id, vendor_id, user_id, claim_code,
      status, party_size, balance_due_paisa, payment_mode, created_at, updated_at)
      VALUES ('cl1','demo_deal','demo_vendor','demo_customer','SG-TEST1','redeemed',1,0,'token',datetime('now'),datetime('now'))`).run();
    db.raw.prepare(`INSERT INTO reviews (id, claim_id, deal_id, vendor_id, user_id, rating, status, created_at)
      VALUES ('rev1','cl1','demo_deal','demo_vendor','demo_customer',5,'published',datetime('now'))`).run();
    expect(await ids("min_rating=4")).toContain("demo_deal");
    const top = await req(db, "/api/v1/deals?sort=rating");
    expect(top.json.deals[0].rating).toBe(5);
    expect(top.json.deals[0].reviewCount).toBe(1);
    const reviews = await req(db, "/api/v1/deals/demo_deal/reviews");
    expect(reviews.json.howRatingsWork).toContain("redeemed");
    expect(reviews.json.reviews[0].verified).toBe(true);
    // Ending-soon: deals with an expiry come before no-expiry deals
    db.raw.prepare("UPDATE deals SET expires_at=NULL WHERE id='demo_deal'").run();
    db.raw.prepare(`INSERT INTO deals (id, vendor_id, category_id, title, status,
      normal_price_paisa, deal_price_paisa, quantity_total, quantity_claimed, payment_mode,
      expires_at, created_at, updated_at) VALUES ('deal_ending','demo_vendor','cat_spa',
      'Ending soon deal','live',100000,50000,5,0,'pay_at_venue',
      datetime('now','+1 day'),datetime('now'),datetime('now'))`).run();
    const ending = await ids("sort=ending");
    expect(ending[0]).toBe("deal_ending");
  });

  it("Admin link visible in customer + vendor portal; /admin alias routes to Nexus", () => {
    const customer = src("src/customer/App.tsx");
    expect(customer).toContain('href="/nexus">🔐 Admin</a>');
    expect(customer).toContain("sg-mobile-admin");
    expect(customer).toContain("Admin (Nexus)");
    expect(src("src/vendor/App.tsx")).toContain('href="/nexus">🔐 Admin</a>');
    expect(src("src/main.tsx")).toContain('path.startsWith("/admin")');
  });

  it("Nearby is a highlighted homepage section, not a nav page", () => {
    const customer = src("src/customer/App.tsx");
    expect(customer).toContain("<Nearby embedded");
    expect(customer).not.toContain('["nearby", "📍", "Nearby"]');
    expect(customer).not.toContain('tab === "nearby"');
    expect(src("src/customer/app.css")).toContain(".sg-nearby-home");
    const upgrade = src("src/customer/Upgrade.tsx");
    expect(upgrade).not.toContain("Strict radius");
    expect(upgrade).toContain('t("nearby.help")');
    expect(upgrade).toContain("showUnlocated");
    expect(customer).toContain("verified customers only");
    expect(customer).toContain('t("filters.rating")');
  });
});
