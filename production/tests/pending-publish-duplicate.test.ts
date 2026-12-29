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
const nexus = async (db: any) => (await req(db, "/api/v1/nexus/auth/login", { method: "POST",
  body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } })).json.token;
const signup = (db: any, email: string) => req(db, "/api/v1/vendor/auth/signup", { method: "POST", body: {
  businessName: "Gate Spa", ownerName: "Owner", email, mobile: "9844444444",
  password: "password123", category: "spa", area: "Thamel",
  contractAccepted: true, signerName: "Owner" } });
const offerBody = { title: "Gate massage", categorySlug: "spa", normalPricePaisa: 300000,
  dealPricePaisa: 150000, quantityTotal: 10, paymentMode: "pay_at_venue",
  termsInclusions: "60 min", redemptionMethod: "Show code", publish: true };

describe("pending approval discrepancy", () => {
  it("notice clears on approve; counter and notifications agree; still-pending stays", async () => {
    const db = makeD1(); const nt = await nexus(db);
    const a = await signup(db, "a@gate.local");
    const b = await signup(db, "b@gate.local");
    let ov = await req(db, "/api/v1/nexus/overview", { token: nt });
    expect(ov.json.kpis.pendingVendors).toBe(2);
    let notes = await req(db, "/api/v1/notifications", { token: nt });
    expect(notes.json.notifications.filter((n: any) => n.kind === "vendor_joined")).toHaveLength(2);

    const approved = await req(db, `/api/v1/nexus/vendors/${a.json.vendor.id}/approve`,
      { method: "POST", token: nt, body: {} });
    expect(approved.status).toBe(200);
    ov = await req(db, "/api/v1/nexus/overview", { token: nt });
    expect(ov.json.kpis.pendingVendors).toBe(1);
    notes = await req(db, "/api/v1/notifications", { token: nt });
    const joined = notes.json.notifications.filter((n: any) => n.kind === "vendor_joined");
    expect(joined).toHaveLength(1); // only B, still genuinely pending
    expect(joined[0].entityId).toBe(b.json.vendor.id);

    // Stale historical notice (approved vendor, old date) sweeps on load too.
    db.raw.prepare(`INSERT INTO notifications (id, recipient_kind, recipient_id, kind, title, body, entity_kind, entity_id, created_at)
      VALUES ('n_stale','nexus','nexus','vendor_joined','New vendor: Gate Spa','Pending Nexus approval','vendor',?,'2026-12-26T12:50:00Z')`)
      .run(a.json.vendor.id);
    notes = await req(db, "/api/v1/notifications", { token: nt });
    expect(notes.json.notifications.some((n: any) => n.id === "n_stale")).toBe(false);
    expect(read("database/migrations/014-resolved-pending-notifications.sql")).toContain("vendor_joined");
  });
});

describe("publish gate: approval + contract, drafts clarified", () => {
  it("pending vendor: publish saves paused draft with reason, customers cannot see it", async () => {
    const db = makeD1();
    const reg = await signup(db, "pending@gate.local");
    const me = await req(db, "/api/v1/vendor/me", { token: reg.json.token });
    expect(me.json.vendor.publishGate).toMatchObject({ approved: false, contractSigned: true, canPublish: false });
    const created = await req(db, "/api/v1/vendor/offers",
      { method: "POST", token: reg.json.token, body: offerBody });
    expect(created.status).toBe(201);
    expect(created.json.offer.status).toBe("paused");
    expect(created.json.offer.pausedReason).toContain("Draft only");
    expect(created.json.publishBlocked.join(" ")).toContain("Nexus approval");
    const pub = await req(db, "/api/v1/deals");
    expect(pub.json.deals.some((d: any) => d.id === created.json.offer.id)).toBe(false);
  });

  it("approved but unsigned cannot publish; signing unlocks the same draft", async () => {
    const db = makeD1(); const nt = await nexus(db);
    const reg = await signup(db, "unsigned@gate.local");
    await req(db, `/api/v1/nexus/vendors/${reg.json.vendor.id}/approve`, { method: "POST", token: nt, body: {} });
    // Simulate agreement version change: acceptance no longer current.
    db.raw.prepare("DELETE FROM contract_acceptances WHERE vendor_id=?").run(reg.json.vendor.id);
    const created = await req(db, "/api/v1/vendor/offers",
      { method: "POST", token: reg.json.token, body: offerBody });
    expect(created.json.offer.status).toBe("paused");
    expect(created.json.publishBlocked.join(" ")).toContain("not signed");
    const patch = await req(db, `/api/v1/vendor/offers/${created.json.offer.id}`,
      { method: "PATCH", token: reg.json.token, body: { publish: true } });
    expect(patch.json.offer.status).toBe("paused");

    await req(db, "/api/v1/vendor/contract/accept", { method: "POST", token: reg.json.token,
      body: { signerName: "Owner", contractAccepted: true } });
    // Email verification is also a publish gate (025).
    const stillPaused = await req(db, `/api/v1/vendor/offers/${created.json.offer.id}`,
      { method: "PATCH", token: reg.json.token, body: { publish: true } });
    expect(stillPaused.json.offer.status).toBe("paused");
    expect(stillPaused.json.publishBlocked.join(" ")).toContain("email not verified");
    await req(db, "/api/v1/auth/email-verification/verify", { method: "POST",
      body: { token: reg.json.emailVerification.testToken } });
    const live = await req(db, `/api/v1/vendor/offers/${created.json.offer.id}`,
      { method: "PATCH", token: reg.json.token, body: { publish: true } });
    expect(live.json.offer.status).toBe("live");
    expect(live.json.publishBlocked).toEqual([]);
  });
});

describe("duplicate + explanations UI", () => {
  it("Nexus duplicate collapsed with filters/close; plain-English price proof/documents/website", () => {
    const nexusApp = read("src/nexus/App.tsx");
    expect(nexusApp).toContain("✕ Close");
    expect(nexusApp).toContain("From vendor");
    expect(nexusApp).toContain("Show 10 more");
    expect(nexusApp).toContain("cannot disagree");
    const vendorApp = read("src/vendor/App.tsx");
    expect(vendorApp).toContain("Drafts only for now");
    expect(vendorApp).toContain("Go live locked");
    const batch2 = read("src/vendor/Batch2.tsx");
    expect(batch2).toContain("What is price proof?");
    expect(batch2).toContain("My own website / social page");
    expect(batch2).toContain("not SaveGara");
    expect(batch2).toContain("Nothing is required to create drafts");
    expect(batch2).toContain("citizenship only if you trade as an individual");
    const nexusBatch2 = read("src/nexus/Batch2.tsx");
    expect(nexusBatch2).toContain("never SaveGara");
  });
});
