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
  }, { DB: db, APP_ENV: "test" });
  return { status: res.status, json: await res.json() as any };
}
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const DEFAULT = "Only deals inside your chosen distance are shown. Your location is never stored.";

describe("Nearby real cards + editable helper text (27 Dec 2026)", () => {
  it("Nearby renders the real photo DealCard, never dashed text cards", () => {
    const upgrade = read("src/customer/Upgrade.tsx");
    expect(upgrade).toContain('import { DealCard } from "./DealCard"');
    expect(upgrade.match(/<DealCard/g)).toHaveLength(2); // located + unlocated
    expect(upgrade).toContain("distanceLabel=");
    expect(upgrade).not.toContain("directionsUrl="); // Grab only on listings (28 Dec)
    expect(upgrade).not.toContain("sg-claim-card");
    const card = read("src/customer/DealCard.tsx");
    expect(card).toContain("sg-deal-media");
    expect(card).toContain("deal.photoUrl || deal.imageUrl");
    expect(card).toContain("sg-off-badge");
    expect(card).not.toContain("Directions ↗");
    expect(card).toContain("Grab deal");
    // Home uses the same shared card (one card everywhere)
    expect(read("src/customer/App.tsx")).toContain('from "./DealCard"');
  });

  it("helper text is short by default and the long strict-radius copy is gone", async () => {
    const db = makeD1();
    const r = await req(db, "/api/v1/site-status");
    expect(r.json.nearbyHelpText).toBe(DEFAULT);
    const upgrade = read("src/customer/Upgrade.tsx");
    expect(upgrade).not.toContain("Strict radius");
    expect(upgrade).toContain('t("nearby.help")');
    expect(read("src/shared/api.ts")).toContain(DEFAULT);
  });

  it("Nexus can edit the text; empty restores default; guests cannot", async () => {
    const db = makeD1();
    const guest = await req(db, "/api/v1/nexus/settings", {
      method: "PATCH", body: { nearbyHelpText: "Hacked" } });
    expect(guest.status).toBe(401);

    const login = await req(db, "/api/v1/nexus/auth/login", { method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    expect(login.status).toBe(200);
    const token = login.json.token;

    const saved = await req(db, "/api/v1/nexus/settings", {
      method: "PATCH", token, body: { nearbyHelpText: "Deals near you, no location stored." } });
    expect(saved.status).toBe(200);
    expect(saved.json.nearbyHelpText).toBe("Deals near you, no location stored.");
    expect((await req(db, "/api/v1/site-status")).json.nearbyHelpText)
      .toBe("Deals near you, no location stored.");

    const settings = await req(db, "/api/v1/nexus/settings", { token });
    expect(settings.json.nearbyHelpDefault).toBe(DEFAULT);

    const reset = await req(db, "/api/v1/nexus/settings", {
      method: "PATCH", token, body: { nearbyHelpText: "" } });
    expect(reset.json.nearbyHelpText).toBe(DEFAULT);
    expect((await req(db, "/api/v1/site-status")).json.nearbyHelpText).toBe(DEFAULT);

    // Nexus editor exists where Silver is told to look
    const dev = read("src/nexus/DevQa.tsx");
    expect(dev).toContain("Settings → Site text");
    expect(dev).toContain("reset to defaults");
  });
});
