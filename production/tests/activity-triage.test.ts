import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite available Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";
import { activityPriority, activityCategory } from "../src/server/lib";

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
    headers: { "content-type": "application/json",
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test", SETUP_TOKEN: "x".repeat(40) });
  return { status: res.status, json: await res.json() as any };
}
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

async function nexusToken(db: any) {
  const login = await req(db, "/api/v1/nexus/auth/login", { method: "POST",
    body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
  expect(login.status).toBe(200);
  return login.json.token as string;
}
function seed(db: any) {
  const raw = db.raw;
  const ins = raw.prepare(`INSERT INTO activity_events
    (id, actor_kind, actor_id, event_kind, entity_kind, entity_id, summary, created_at,
     priority, category, vendor_id, expires_at, archived_at, archived_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const now = new Date().toISOString();
  const past = new Date(Date.now() - 86400000).toISOString();
  const old = new Date(Date.now() - 40 * 86400000).toISOString();
  ins.run("a_crit", "vendor", "demo_vendor", "claim_declined", "claim", null,
    "Declined massage", now, "critical", "exceptions", "demo_vendor", null, null, null);
  ins.run("a_imp", "vendor", "demo_vendor", "vendor_joined", "vendor", "demo_vendor",
    "New spa joined", now, "important", "vendors", "demo_vendor",
    new Date(Date.now() + 30 * 864e5).toISOString(), null, null);
  ins.run("a_routine", "customer", "u1", "claim", "claim", null, "Claimed momo",
    now, "routine", "bookings", "demo_vendor",
    new Date(Date.now() + 7 * 864e5).toISOString(), null, null);
  ins.run("a_noise_old", "customer", "u1", "scratch_played", null, null, "Scratched",
    old, "noise", "customers", null, past, null, null); // expired -> auto-archive
  ins.run("a_crit_old", "system", null, "support_escalated", null, null, "Old escalation",
    old, "critical", "exceptions", null, null, null, null); // critical never auto-outs
  ins.run("a_archived_old", "customer", "u1", "claim", null, null, "Ancient claim",
    old, "routine", "bookings", null, past,
    new Date(Date.now() - 200 * 864e5).toISOString(), "auto"); // >180d archived -> deleted
}

describe("activity triage classification", () => {
  it("critical/important/routine/noise + categories", () => {
    expect(activityPriority("support_escalated")).toBe("critical");
    expect(activityPriority("claim_no_show")).toBe("critical");
    expect(activityPriority("vendor_joined")).toBe("important");
    expect(activityPriority("claim")).toBe("routine");
    expect(activityPriority("scratch_played")).toBe("noise");
    expect(activityCategory("payout_marked_paid")).toBe("money");
    expect(activityCategory("redeem")).toBe("bookings");
  });
});

describe("nexus activity inbox", () => {
  it("default needs-action, filters, search, grouping, pagination, auto-out", async () => {
    const db = makeD1(); const token = await nexusToken(db); seed(db);
    const def = await req(db, "/api/v1/nexus/activity", { token });
    expect(def.status).toBe(200);
    const ids = def.json.activity.map((a: any) => a.id);
    expect(ids).toContain("a_crit"); expect(ids).toContain("a_imp");
    expect(ids).toContain("a_crit_old"); // critical kept despite age
    expect(ids).not.toContain("a_routine"); expect(ids).not.toContain("a_noise_old");
    expect(def.json.counts.needsAction).toBeGreaterThanOrEqual(3);
    expect(def.json.swept.autoArchived).toBeGreaterThanOrEqual(1);
    expect(def.json.swept.deleted).toBe(1);
    // archived view has the auto-archived noise, ancient deleted gone
    const arch = await req(db, "/api/v1/nexus/activity?view=archived", { token });
    expect(arch.json.activity.map((a: any) => a.id)).toContain("a_noise_old");
    expect(arch.json.activity.map((a: any) => a.id)).not.toContain("a_archived_old");
    // filters + search + vendor + group + pagination
    const routine = await req(db, "/api/v1/nexus/activity?view=all&priority=routine", { token });
    expect(routine.json.activity.every((a: any) => a.priority === "routine")).toBe(true);
    const search = await req(db, "/api/v1/nexus/activity?view=all&q=momo", { token });
    expect(search.json.activity.map((a: any) => a.id)).toContain("a_routine");
    const byVendor = await req(db, "/api/v1/nexus/activity?view=all&vendorId=demo_vendor", { token });
    expect(byVendor.json.activity.every((a: any) => a.vendorId === "demo_vendor")).toBe(true);
    expect(byVendor.json.vendors.some((v: any) => v.id === "demo_vendor")).toBe(true);
    const grouped = await req(db, "/api/v1/nexus/activity?view=all&group=vendor", { token });
    expect(grouped.json.groups.length).toBeGreaterThan(0);
    const page = await req(db, "/api/v1/nexus/activity?view=all&pageSize=1&page=2", { token });
    expect(page.json.activity.length).toBe(1); expect(page.json.pages).toBeGreaterThan(1);
    // overview = crucial only
    const ov = await req(db, "/api/v1/nexus/overview", { token });
    expect(ov.json.activity.every((a: any) => ["critical", "important"].includes(a.priority))).toBe(true);
    expect(ov.json.activityCounts.needsAction).toBeGreaterThanOrEqual(3);
  });

  it("bulk archive keeps critical unless explicitly selected; restore works", async () => {
    const db = makeD1(); const token = await nexusToken(db); seed(db);
    const bulk = await req(db, "/api/v1/nexus/activity/archive",
      { token, method: "POST", body: { filters: {} } });
    expect(bulk.json.archived).toBeGreaterThanOrEqual(2);
    const left = await req(db, "/api/v1/nexus/activity", { token });
    expect(left.json.activity.every((a: any) => a.priority === "critical")).toBe(true);
    const one = await req(db, "/api/v1/nexus/activity/archive",
      { token, method: "POST", body: { ids: ["a_crit"] } });
    expect(one.json.archived).toBe(1);
    const restore = await req(db, "/api/v1/nexus/activity/a_crit/unarchive",
      { token, method: "POST", body: {} });
    expect(restore.json.ok).toBe(true);
    const forbidden = await req(db, "/api/v1/nexus/activity", {});
    expect(forbidden.status).toBe(401);
  });

  it("UI + migration guards", () => {
    const ui = read("src/nexus/App.tsx");
    for (const t of ["Needs action", "Archive matching (keep critical)", "Group by company",
      "All companies", "never auto-archives"]) expect(ui).toContain(t);
    const mig = read("database/migrations/013-activity-triage.sql");
    for (const t of ["priority", "archived_at", "vendor_id", "idx_activity_live"])
      expect(mig).toContain(t);
  });
});
