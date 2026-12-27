import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app, { vendorNumberLabel } from "../src/server/app";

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
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* csv */ }
  return { status: res.status, json, text };
}
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
async function nexusToken(db: any) {
  const login = await req(db, "/api/v1/nexus/auth/login", { method: "POST",
    body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
  expect(login.status).toBe(200);
  return login.json.token as string;
}
const signup = (db: any, name: string, email: string) => req(db, "/api/v1/vendor/auth/signup", {
  method: "POST", body: { businessName: name, ownerName: "Owner One", email,
    mobile: "9812345678", password: "vendor-pass-123", category: "food",
    contractAccepted: true, signerName: "Owner One" } });

describe("Vendor registry number (SG-V-0001)", () => {
  it("label pads to four digits and grows past 9999", () => {
    expect(vendorNumberLabel(1)).toBe("SG-V-0001");
    expect(vendorNumberLabel(42)).toBe("SG-V-0042");
    expect(vendorNumberLabel(12345)).toBe("SG-V-12345");
    expect(vendorNumberLabel(null)).toBeNull();
  });

  it("signup assigns the next number in joining order, unique forever", async () => {
    const db = makeD1(); // demo vendor is SG-V-0001
    const a = await signup(db, "Balaju Momo House", "balaju@example.com");
    expect(a.status).toBe(201);
    expect(a.json.vendor.vendorNumber).toBe("SG-V-0002");
    const b = await signup(db, "Patan Dental", "patan@example.com");
    expect(b.json.vendor.vendorNumber).toBe("SG-V-0003");
    // Vendor sees own number in /vendor/me
    const me = await req(db, "/api/v1/vendor/me", { token: a.json.token });
    expect(me.json.vendor.vendorNumber).toBe("SG-V-0002");
    // Unique index rejects a duplicate number outright
    expect(() => db.raw.prepare(
      "UPDATE vendors SET vendor_number=2 WHERE id='demo_vendor'").run()).toThrow();
  });

  it("registry search/filter/sort + filtered CSV export, number first", async () => {
    const db = makeD1();
    await signup(db, "Balaju Momo House", "balaju@example.com");
    await signup(db, "Patan Dental", "patan@example.com");
    const token = await nexusToken(db);

    const all = await req(db, "/api/v1/nexus/vendors", { token });
    expect(all.json.total).toBe(3);
    expect(all.json.vendors.map((v: any) => v.vendorNumber))
      .toEqual(["SG-V-0001", "SG-V-0002", "SG-V-0003"]);
    expect(all.json.counts).toMatchObject({ all: 3, pending: 2, active: 1 });

    const byNumber = await req(db, "/api/v1/nexus/vendors?q=SG-V-0002", { token });
    expect(byNumber.json.vendors).toHaveLength(1);
    expect(byNumber.json.vendors[0].businessName).toBe("Balaju Momo House");

    const pending = await req(db, "/api/v1/nexus/vendors?status=pending_approval&category=food", { token });
    expect(pending.json.vendors).toHaveLength(2);
    const none = await req(db, "/api/v1/nexus/vendors?q=zzz-no-match", { token });
    expect(none.json.vendors).toHaveLength(0);
    expect(none.json.total).toBe(3);

    const csv = await req(db, "/api/v1/nexus/export/vendors.csv?status=pending_approval", { token });
    expect(csv.status).toBe(200);
    const lines = csv.text.trim().split("\n");
    expect(lines[0].startsWith('"vendor_number",')).toBe(true);
    expect(lines).toHaveLength(3); // header + 2 pending
    expect(csv.text).toContain("SG-V-0002");
    expect(csv.text).not.toContain("SG-V-0001");

    const guest = await req(db, "/api/v1/nexus/vendors");
    expect(guest.status).toBe(401);
  });

  it("migration 016 backfills existing vendors in joining order", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE vendors (id TEXT PRIMARY KEY, business_name TEXT, created_at TEXT);
      INSERT INTO vendors VALUES ('v_old','Oldest','2026-12-26T00:00:00Z');
      INSERT INTO vendors VALUES ('v_mid','Middle','2026-12-27T00:00:00Z');
      INSERT INTO vendors VALUES ('v_new','Newest','2026-12-27T01:00:00Z');`);
    const sql = read("database/migrations/016-vendor-registry-number.sql")
      .split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
    db.exec(sql);
    const rows = db.prepare("SELECT id, vendor_number FROM vendors ORDER BY vendor_number").all() as any[];
    expect(rows.map((r) => [r.id, r.vendor_number]))
      .toEqual([["v_old", 1], ["v_mid", 2], ["v_new", 3]]);
  });

  it("Nexus design: registry + duplicate aligned, mumbo text gone", () => {
    const ui = read("src/nexus/App.tsx");
    expect(ui).toContain("Vendor registry");
    expect(ui).toContain("pt-vendor-no");
    expect(ui).toContain("Export CSV");
    expect(ui).toContain("Duplicate offer");
    expect(ui).toContain("pt-filter-grid");
    expect(ui).toContain("pt-dup-actions");
    // Mumbo-jumbo removed
    expect(ui).not.toContain("Vendors operate. The platform governs");
    expect(ui).not.toContain("Secure takeover and suspend/reactivate live in CRM");
    expect(ui).not.toContain("Copy creates a paused draft for the chosen vendor. They review");
    expect(ui).not.toContain("Open only when you need it");
    const css = read("src/shared/portal.css");
    expect(css).toContain(".pt-filter-grid");
    expect(css).toContain("height:44px");
    expect(css).toContain(".pt-vendor-no");
  });
});
