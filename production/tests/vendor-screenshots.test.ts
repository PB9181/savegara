import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite available Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";
import { CONTRACT_WHY_US } from "../src/shared/vendor-contract";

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
    headers: {
      "content-type": "application/json",
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test" });
  return { status: res.status, json: await res.json() as any };
}

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const daysAgo = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

describe("vendor screenshot fixes", () => {
  it("info notifications dismiss + auto-remove after 7 days; sales/refunds stay", async () => {
    const db = makeD1();
    const vendor = await req(db, "/api/v1/vendor/auth/login", {
      method: "POST",
      body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
    });
    expect(vendor.status).toBe(200);
    const insert = db.raw.prepare(
      `INSERT INTO notifications
       (id, recipient_kind, recipient_id, kind, title, body, created_at)
       VALUES (?, 'vendor', 'demo_vendor', ?, ?, 'body', ?)`);
    insert.run("note_old_info", "password_security", "Old password notice", daysAgo(8));
    insert.run("note_fresh_info", "password_security", "Password was reset", daysAgo(1));
    insert.run("note_old_sale", "claim_new", "New sale", daysAgo(30));
    insert.run("note_old_refund", "claim_cancelled", "Customer cancelled / refund", daysAgo(30));
    insert.run("note_old_payout", "payout_paid", "Payout paid", daysAgo(30));

    const first = await req(db, "/api/v1/notifications", { token: vendor.json.token });
    const ids = first.json.notifications.map((n: any) => n.id);
    expect(ids).not.toContain("note_old_info");
    expect(ids).toContain("note_fresh_info");
    expect(ids).toContain("note_old_sale");
    expect(ids).toContain("note_old_refund");
    expect(ids).toContain("note_old_payout");
    const fresh = first.json.notifications.find((n: any) => n.id === "note_fresh_info");
    expect(fresh).toMatchObject({ category: "info", dismissible: true });
    expect(new Date(fresh.autoRemoveAt).getTime()).toBeGreaterThan(Date.now());
    expect(first.json.notifications.find((n: any) => n.id === "note_old_sale"))
      .toMatchObject({ category: "important", dismissible: false, autoRemoveAt: null });
    // Expired info is actually deleted, not merely hidden.
    expect(db.raw.prepare("SELECT id FROM notifications WHERE id='note_old_info'").get())
      .toBeUndefined();

    const dismissed = await req(db, "/api/v1/notifications/note_fresh_info/dismiss", {
      method: "POST", token: vendor.json.token, body: {},
    });
    expect(dismissed.status).toBe(200);
    const importantDismiss = await req(db, "/api/v1/notifications/note_old_sale/dismiss", {
      method: "POST", token: vendor.json.token, body: {},
    });
    expect(importantDismiss.status).toBe(409);

    const after = await req(db, "/api/v1/notifications", { token: vendor.json.token });
    expect(after.json.notifications.map((n: any) => n.id)).not.toContain("note_fresh_info");
    expect(after.json.notifications.map((n: any) => n.id)).toContain("note_old_sale");
    expect(after.json.importantUnread).toBeGreaterThanOrEqual(3);
  });

  it("contract is five Why Us one-liners, no repeated promise cards", () => {
    expect(CONTRACT_WHY_US).toHaveLength(5);
    expect(CONTRACT_WHY_US.map(([title]) => title)).toEqual([
      "Join free", "Leave any time", "Sell anywhere",
      "No commission chase", "Money protected",
    ]);
    const panel = read("src/vendor/ContractPanel.tsx");
    expect(panel).toContain('t("vendor.whyTitle")');
    expect(panel).toContain("pt-why-us");
    expect(panel).toContain("Your part:");
    expect(panel).not.toContain("pt-kpi");
    expect(panel).not.toContain("SaveGara promises");
    expect(panel).not.toContain("Vendor promises");
    expect(panel).toContain("Full agreement");
    expect(panel).toContain("Tick every section to sign");
  });

  it("My Offers cards and notification UI are aligned and dismissible", () => {
    const vendorApp = read("src/vendor/App.tsx");
    const batch2 = read("src/vendor/Batch2.tsx");
    const css = read("src/shared/portal.css");
    const migration = read("database/migrations/010-notification-dismissal.sql");
    expect(vendorApp).toContain("pt-offer-card");
    expect(vendorApp).toContain("pt-offer-media");
    expect(vendorApp).toContain("pt-offer-stock");
    expect(vendorApp).toContain("Edit offer");
    expect(vendorApp).toContain("Sales & refunds stay here");
    expect(vendorApp).toContain("auto-removed after 7 days");
    expect(vendorApp).toContain("/dismiss");
    expect(vendorApp).toContain("open={importantUnread > 0}");
    expect(batch2).toContain("pt-offer-tool");
    expect(css).toContain(".pt-offer-main{display:grid;grid-template-columns:190px");
    expect(css).toContain(".pt-why-us li");
    expect(css).toContain(".pt-note-dismiss");
    expect(migration).toContain("dismissed_at");
  });
});
