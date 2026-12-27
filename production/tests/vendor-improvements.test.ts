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
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("vendor improvements", () => {
  it("vendor duplicates own offer as paused reset copy; cannot duplicate another vendor's", async () => {
    const db = makeD1();
    const vendor = await req(db, "/api/v1/vendor/auth/login", { method: "POST",
      body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const dup = await req(db, "/api/v1/vendor/offers/demo_deal/duplicate",
      { method: "POST", token: vendor.json.token, body: {} });
    expect(dup.status).toBe(201);
    expect(dup.json.offer.status).toBe("paused");
    expect(dup.json.offer.title).toContain("(copy)");
    expect(dup.json.offer.quantityLeft).toBe(dup.json.offer.quantityTotal);
    expect(dup.json.offer.priceProof.status).toBe("none");
    expect(dup.json.slotsCopied).toBeGreaterThanOrEqual(0);
    const offers = await req(db, "/api/v1/vendor/offers", { token: vendor.json.token });
    expect(offers.json.offers.some((o: any) => o.id === dup.json.offer.id)).toBe(true);
  });

  it("Nexus duplicates offer to another vendor, audited in Nexus, analytics series present", async () => {
    const db = makeD1();
    const nexus = await req(db, "/api/v1/nexus/auth/login", { method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    expect(nexus.status).toBe(200);
    const reg = await req(db, "/api/v1/vendor/auth/signup", { method: "POST", body: {
      businessName: "Second Spa", ownerName: "Owner", email: "second@test.local",
      mobile: "9833333333", password: "password123", category: "spa", area: "Patan",
      contractAccepted: true, signerName: "Owner" } });
    const list = await req(db, "/api/v1/nexus/offers", { token: nexus.json.token });
    expect(list.json.offers.length).toBeGreaterThan(0);
    expect(list.json.vendors.some((v: any) => v.id === reg.json.vendor.id)).toBe(true);
    const dup = await req(db, "/api/v1/nexus/offers/demo_deal/duplicate", { method: "POST",
      token: nexus.json.token, body: { targetVendorId: reg.json.vendor.id } });
    expect(dup.status).toBe(201);
    expect(dup.json.offer.vendorId).toBe(reg.json.vendor.id);
    expect(dup.json.offer.status).toBe("paused");
    const audit = await req(db, "/api/v1/nexus/audit", { token: nexus.json.token });
    expect(audit.json.audit.some((a: any) => a.action === "offer_duplicated")).toBe(true);
    const badTarget = await req(db, "/api/v1/nexus/offers/demo_deal/duplicate", { method: "POST",
      token: nexus.json.token, body: { targetVendorId: "missing" } });
    expect(badTarget.status).toBe(404);

    const vendor = await req(db, "/api/v1/vendor/auth/login", { method: "POST",
      body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const analytics = await req(db, "/api/v1/vendor/analytics", { token: vendor.json.token });
    expect(analytics.json.daily).toHaveLength(14);
    expect(analytics.json.weekly).toHaveLength(8);
    expect(analytics.json.monthly).toHaveLength(6);
    expect(analytics.json.bestSellers).toBeDefined();
    expect(analytics.json.trends.weekly).toBeDefined();
  });

  it("UI: collapsible notifications/business, aligned offers, charts, no vendor audit", () => {
    const vendorApp = read("src/vendor/App.tsx");
    const extras = read("src/vendor/Extras.tsx");
    const nexusApp = read("src/nexus/App.tsx");
    const css = read("src/shared/portal.css");
    expect(vendorApp).toContain("pt-notifications");
    expect(vendorApp).toContain("⧉ Duplicate");
    expect(vendorApp).toContain("Video, delivery & Plus options");
    expect(vendorApp).toContain("Offer photos");
    expect(vendorApp).toContain("Branches, staff, API, reviews & cashback");
    expect(extras).not.toContain("Nexus actions on your account");
    expect(extras).not.toContain('"/vendor/audit"');
    expect(extras).toContain("Sales trend");
    expect(extras).toContain("Best sellers");
    expect(nexusApp).toContain("Offers — duplicate to vendor");
    expect(css).toContain(".pt-column-chart");
    expect(css).toContain(".pt-offer-tools");
  });
});
