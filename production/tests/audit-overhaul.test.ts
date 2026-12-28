import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
function makeD1() {
  const db = new DatabaseSync(":memory:");
  db.exec(read("database/schema.sql")); db.exec(read("database/seed-demo.sql"));
  const prepare = (sql: string) => { let params: unknown[] = []; const stmt = {
    bind(...p: unknown[]) { params = p; return stmt; },
    async first() { return db.prepare(sql).get(...(params as any[])) ?? null; },
    async all() { return { results: db.prepare(sql).all(...(params as any[])) }; },
    async run() { const r = db.prepare(sql).run(...(params as any[]));
      return { meta: { changes: Number(r.changes) } }; } }; return stmt; };
  return { prepare, batch: async (s: any[]) => Promise.all(s.map((x) => x.run())), raw: db } as any;
}
async function req(db: any, path: string, opts: any = {}) {
  const res = await app.request(path, { method: opts.method ?? "GET",
    headers: { "content-type": "application/json", ...(opts.headers ?? {}),
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined },
    { DB: db, APP_ENV: "test" });
  return { status: res.status, headers: res.headers, json: await res.json().catch(() => ({})) as any };
}
const vendorLogin = (db: any, email = "demo-vendor@savegara.local") =>
  req(db, "/api/v1/vendor/auth/login", { method: "POST", body: { email, password: "demo-vendor-password" } });
const nexusLogin = (db: any) => req(db, "/api/v1/nexus/auth/login",
  { method: "POST", body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });

describe("audit overhaul", () => {
  it("route/CSS split, sourcemaps off, design tokens, security headers file", () => {
    expect(read("src/main.tsx")).toContain("lazy(() => import");
    expect(read("vite.config.ts")).toContain("sourcemap: false");
    expect(read("src/shared/tokens.css")).toContain("--sg-muted:");
    expect(read("public/_headers")).toContain("Content-Security-Policy");
    expect(read("database/migrations/024_audit_overhaul.sql")).toContain("auth_attempts");
  });
  it("API security headers + CSRF origin block + totalMatching", async () => {
    const db = makeD1();
    const deals = await req(db, "/api/v1/deals?limit=1");
    expect(deals.status).toBe(200);
    expect(typeof deals.json.totalMatching).toBe("number");
    expect(deals.headers.get("x-content-type-options")).toBe("nosniff");
    expect(deals.headers.get("cache-control")).toContain("no-store");
    const csrf = await req(db, "/api/v1/auth/logout", { method: "POST", body: {},
      headers: { origin: "https://evil.example" } });
    expect(csrf.status).toBe(403);
  });
  it("viewer vendor role is read-only server-side", async () => {
    const db = makeD1(); const raw = db.raw;
    const owner = raw.prepare("SELECT password_hash FROM vendor_staff WHERE vendor_id='demo_vendor' AND role='owner'").get();
    raw.prepare(`INSERT INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
      VALUES ('staff_viewer','demo_vendor','Viewer','viewer@savegara.local',?,'viewer','active','2026-12-28','2026-12-28')`)
      .run(owner.password_hash);
    const login = await vendorLogin(db, "viewer@savegara.local");
    expect(login.status).toBe(200);
    expect((await req(db, "/api/v1/vendor/orders", { token: login.json.token })).status).toBe(200);
    expect((await req(db, "/api/v1/vendor/money", { token: login.json.token })).status).toBe(403);
    expect((await req(db, "/api/v1/vendor/offers/demo_deal", { method: "PATCH",
      token: login.json.token, body: { title: "Hacked title" } })).status).toBe(403);
  });
  it("double decline restores quantity once; guarantee refund needs paid money", async () => {
    const db = makeD1(); const raw = db.raw;
    raw.prepare("UPDATE deals SET quantity_claimed=5 WHERE id='demo_deal'").run();
    raw.prepare(`INSERT INTO users (id,name,mobile,created_at,updated_at)
      VALUES ('cust_x','X','9811111111','2026-12-28','2026-12-28')`).run();
    raw.prepare(`INSERT INTO claims (id,deal_id,vendor_id,user_id,party_size,status,claim_code,
      payment_mode,amount_paid_paisa,payout_status,expires_at,created_at,updated_at)
      VALUES ('claim_x','demo_deal','demo_vendor','cust_x',2,'pending_acceptance','SG-XXXX01',
      'pay_at_venue',0,'none','2099-01-01','2026-12-28','2026-12-28')`).run();
    const v = await vendorLogin(db);
    const first = await req(db, "/api/v1/vendor/orders/claim_x/decline",
      { method: "POST", token: v.json.token, body: { reason: "Fully booked today" } });
    const second = await req(db, "/api/v1/vendor/orders/claim_x/decline",
      { method: "POST", token: v.json.token, body: { reason: "Fully booked today" } });
    expect(first.status).toBe(200); expect(second.status).toBe(409);
    expect(raw.prepare("SELECT quantity_claimed q FROM deals WHERE id='demo_deal'").get().q).toBe(3);
    raw.prepare(`INSERT INTO guarantee_cases (id,claim_id,user_id,reason,status,created_at,updated_at)
      VALUES ('gua_x','claim_x','cust_x','Vendor refused','open','2026-12-28','2026-12-28')`).run();
    const n = await nexusLogin(db);
    const g = await req(db, "/api/v1/nexus/guarantee/gua_x/resolve",
      { method: "POST", token: n.json.token, body: { resolution: "refund", note: "Refund them" } });
    expect(g.status).toBe(409);
  });
  it("takeover does not overwrite Nexus cookie", async () => {
    const db = makeD1(); const n = await nexusLogin(db);
    const t = await req(db, "/api/v1/nexus/vendors/demo_vendor/takeover",
      { method: "POST", token: n.json.token, body: { reason: "Support investigation", confirm: "TAKEOVER" } });
    expect(t.status).toBe(200);
    expect(t.headers.get("set-cookie") ?? "").not.toContain("sg_session=");
    const end = await req(db, `/api/v1/nexus/takeover/${t.json.takeoverId}/end`,
      { method: "POST", token: n.json.token, body: {} });
    expect(end.status).toBe(200);
  });
  it("login throttling after repeated failures", async () => {
    const db = makeD1();
    for (let i = 0; i < 10; i++)
      await req(db, "/api/v1/vendor/auth/login", { method: "POST",
        body: { email: "demo-vendor@savegara.local", password: "wrong-password" } });
    const blocked = await vendorLogin(db);
    expect(blocked.status).toBe(429);
  });
});
