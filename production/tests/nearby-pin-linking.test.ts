import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";
import { isOutsideNepalPin } from "../src/shared/address";
import { decodePlusCode } from "../src/shared/location-input";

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
async function req(db: any, path: string, opts: any = {}) {
  const res = await app.request(path, {
    method: opts.method ?? "GET",
    headers: { "content-type": "application/json", ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test" });
  return { status: res.status, json: await res.json() as any };
}
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const addBranch = (db: any, id: string, area: string, lat: number, lng: number, primary = 0) =>
  db.raw.prepare(`INSERT INTO vendor_branches (id, vendor_id, name, area, city, lat, lng, is_primary, created_at, updated_at)
    VALUES (?, 'demo_vendor', ?, ?, 'Kathmandu Valley', ?, ?, ?, '2026-12-27T00:00:00Z', '2026-12-27T00:00:00Z')`)
    .run(id, area, area, lat, lng, primary);

describe("Nearby pin linking (27 Dec 2026: Plus Code 9FFW822P+JR)", () => {
  it("9FFW822P+JR is Stockholm, not Thamel — outside-Nepal guard catches it", () => {
    const decoded = decodePlusCode("9FFW822P+JR")!;
    expect(decoded.lat).toBeCloseTo(59.3, 1);
    expect(decoded.lng).toBeCloseTo(18.04, 1);
    expect(isOutsideNepalPin(decoded.lat, decoded.lng)).toBe(true);
    expect(isOutsideNepalPin(27.7154, 85.3123)).toBe(false); // Thamel
  });

  it("map pins include every nearby deal, not only the current list page", async () => {
    const db = makeD1();
    db.raw.exec(readFileSync(join(process.cwd(), "database/seed-booking-fee-trials.sql"), "utf8"));
    const near = await req(db, "/api/v1/deals/nearby?preset=thamel&radius_miles=5&limit=1&page=1");
    expect(near.json.deals).toHaveLength(1);
    expect(near.json.totalNearby).toBeGreaterThan(1);
    expect(near.json.pins).toHaveLength(near.json.totalNearby);
    expect(near.json.pins.every((pin: any) => pin.lat != null && pin.lng != null && pin.dealId)).toBe(true);
  });

  it("pin saved on a non-primary branch makes the deal findable in Nearby", async () => {
    const db = makeD1();
    db.raw.prepare("UPDATE vendor_branches SET lat=NULL, lng=NULL WHERE id='demo_branch'").run();
    addBranch(db, "brn_thamel2", "Thamel", 27.7154, 85.3123);
    const near = await req(db, "/api/v1/deals/nearby?preset=thamel&radius_miles=5");
    const deal = near.json.deals.find((d: any) => d.id === "demo_deal");
    expect(deal).toBeTruthy();
    expect(deal.distanceMiles).toBeLessThan(0.1);
    expect(deal.latitude).toBeCloseTo(27.7154, 4);
    expect(near.json.unlocatedLiveDeals).toBe(0);
    // Deal list also carries the pinned branch coordinates.
    const list = await req(db, "/api/v1/deals");
    expect(list.json.deals.find((d: any) => d.id === "demo_deal").latitude).toBeCloseTo(27.7154, 4);
  });

  it("multi-branch deal shows by nearest branch; branch restriction honoured", async () => {
    const db = makeD1();
    // Primary in Pokhara, second branch in Thamel.
    db.raw.prepare("UPDATE vendor_branches SET lat=28.2096, lng=83.9856, area='Pokhara' WHERE id='demo_branch'").run();
    addBranch(db, "brn_thamel2", "Thamel", 27.7154, 85.3123);
    const thamel = await req(db, "/api/v1/deals/nearby?preset=thamel&radius_miles=5");
    expect(thamel.json.deals.map((d: any) => d.id)).toContain("demo_deal");
    const pokhara = await req(db, "/api/v1/deals/nearby?preset=pokhara&radius_miles=5");
    expect(pokhara.json.deals.map((d: any) => d.id)).toContain("demo_deal");
    // Restrict deal to the Pokhara branch only: Thamel must no longer match.
    db.raw.prepare("UPDATE deals SET branch_ids_json=? WHERE id='demo_deal'")
      .run(JSON.stringify(["demo_branch"]));
    const restricted = await req(db, "/api/v1/deals/nearby?preset=thamel&radius_miles=5");
    expect(restricted.json.deals.map((d: any) => d.id)).not.toContain("demo_deal");
  });

  it("server rejects outside-Nepal branch pins with a clear message", async () => {
    const db = makeD1();
    const login = await req(db, "/api/v1/vendor/auth/login", { method: "POST",
      body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const token = login.json.token;
    expect(token).toBeTruthy();
    const stockholm = decodePlusCode("9FFW822P+JR")!;
    const bad = await req(db, "/api/v1/vendor/branches/demo_branch", { method: "PATCH", token,
      body: { lat: stockholm.lat, lng: stockholm.lng } });
    expect(bad.status).toBe(422);
    expect(bad.json.message).toContain("outside Nepal");
    expect(bad.json.message).toContain("9FFW822P+JR");
    const good = await req(db, "/api/v1/vendor/branches/demo_branch", { method: "PATCH", token,
      body: { lat: 27.7154, lng: 85.3123 } });
    expect(good.status).toBe(200);
    const branches = await req(db, "/api/v1/vendor/branches", { token });
    expect(branches.json.branches[0].pinOutsideNepal).toBe(false);
    expect(branches.json.branches[0].plusCode).toBe("7MV7P886+5W");
  });

  it("migration 015 clears outside pins; UI guards explain GPS-abroad", () => {
    const db = makeD1();
    const stockholm = decodePlusCode("9FFW822P+JR")!;
    db.raw.prepare("UPDATE vendor_branches SET lat=?, lng=?, plus_code='9FFW822P+JR' WHERE id='demo_branch'")
      .run(stockholm.lat, stockholm.lng);
    db.raw.exec(readFileSync(join(process.cwd(), "database/migrations/015-clear-outside-nepal-pins.sql"), "utf8"));
    const row = db.raw.prepare("SELECT lat, lng, plus_code FROM vendor_branches WHERE id='demo_branch'").get() as any;
    expect(row.lat).toBeNull(); expect(row.lng).toBeNull(); expect(row.plus_code).toBeNull();
    const picker = src("src/vendor/PinPicker.tsx");
    expect(picker).toContain("Your GPS is outside Nepal");
    expect(picker).toContain("click the shop building instead");
    expect(src("src/vendor/Extras.tsx")).toContain("pin outside Nepal");
  });
});
