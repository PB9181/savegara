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
  it("notifications archive after seen/info/important windows and restore", async () => {
    const db = makeD1();
    const vendor = await req(db, "/api/v1/vendor/auth/login", {
      method: "POST",
      body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
    });
    expect(vendor.status).toBe(200);
    const insert = db.raw.prepare(
      `INSERT INTO notifications
       (id, recipient_kind, recipient_id, kind, title, body, read_at, created_at)
       VALUES (?, 'vendor', 'demo_vendor', ?, ?, 'body', ?, ?)`);
    insert.run("note_seen_old", "claim_new", "Seen sale", daysAgo(2), daysAgo(3));
    insert.run("note_old_info", "password_security", "Old password notice", null, daysAgo(4));
    insert.run("note_fresh_info", "password_security", "Password was reset", null, daysAgo(1));
    insert.run("note_old_sale", "claim_new", "New sale", null, daysAgo(8));
    insert.run("note_recent_sale", "claim_new", "Recent sale", null, daysAgo(2));
    insert.run("note_old_refund", "claim_cancelled", "Customer cancelled / refund", null, daysAgo(8));

    const first = await req(db, "/api/v1/notifications", { token: vendor.json.token });
    const ids = first.json.notifications.map((n: any) => n.id);
    expect(ids).not.toContain("note_seen_old"); // seen >24h
    expect(ids).not.toContain("note_old_info"); // unseen info >72h
    expect(ids).not.toContain("note_old_sale"); // unseen important >7d
    expect(ids).not.toContain("note_old_refund");
    expect(ids).toContain("note_fresh_info");
    expect(ids).toContain("note_recent_sale");
    expect(first.json.archiveRule).toContain("Seen -> archived after 24 hours");
    expect(first.json.archivedCount).toBeGreaterThanOrEqual(4);
    const fresh = first.json.notifications.find((n: any) => n.id === "note_fresh_info");
    expect(fresh).toMatchObject({ category: "info", dismissible: true, archived: false });
    expect(new Date(fresh.autoArchiveAt).getTime()).toBeGreaterThan(Date.now());
    expect(first.json.notifications.find((n: any) => n.id === "note_recent_sale"))
      .toMatchObject({ category: "important", dismissible: true, archived: false });

    const archived = await req(db, "/api/v1/notifications?view=archived",
      { token: vendor.json.token });
    expect(archived.json.notifications.map((n: any) => n.id))
      .toEqual(expect.arrayContaining(
        ["note_seen_old", "note_old_info", "note_old_sale", "note_old_refund"]));
    // Archiving is recoverable, not deletion.
    expect(db.raw.prepare("SELECT archived_at FROM notifications WHERE id='note_old_info'").get())
      .toMatchObject({ archived_at: expect.any(String) });

    const dismissed = await req(db, "/api/v1/notifications/note_recent_sale/dismiss", {
      method: "POST", token: vendor.json.token, body: {},
    });
    expect(dismissed.status).toBe(200);
    expect(dismissed.json.message).toContain("Archived");
    const restored = await req(db, "/api/v1/notifications/note_recent_sale/restore", {
      method: "POST", token: vendor.json.token, body: {},
    });
    expect(restored.status).toBe(200);

    const seen = await req(db, "/api/v1/notifications/read-all", {
      method: "POST", token: vendor.json.token, body: {},
    });
    expect(seen.status).toBe(200);
    const archiveSeen = await req(db, "/api/v1/notifications/archive-seen", {
      method: "POST", token: vendor.json.token, body: {},
    });
    expect(archiveSeen.status).toBe(200);
    const after = await req(db, "/api/v1/notifications", { token: vendor.json.token });
    expect(after.json.notifications).toHaveLength(0);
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
    expect(vendorApp).toContain("Seen archives after 24h");
    expect(vendorApp).toContain("unseen archives after 72 hours");
    expect(vendorApp).toContain("Archive seen now");
    expect(vendorApp).toContain("/restore");
    expect(vendorApp).toContain("/dismiss");
    expect(vendorApp).toContain("open={importantUnread > 0}");
    expect(batch2).toContain("pt-offer-tool");
    expect(css).toContain(".pt-offer-main{display:grid;grid-template-columns:190px");
    expect(css).toContain(".pt-why-us li");
    expect(css).toContain(".pt-note-dismiss");
    expect(migration).toContain("dismissed_at");
  });
});
