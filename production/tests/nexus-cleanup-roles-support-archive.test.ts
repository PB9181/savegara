import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite available Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";
import { SITE_TEXT_DEFS } from "../src/shared/site-text";
import { supportSectionFor } from "../src/shared/support-sections";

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
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* non-json */ }
  return { status: res.status, json, text };
}

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

async function nexusToken(db: any) {
  const login = await req(db, "/api/v1/nexus/auth/login", {
    method: "POST",
    body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" },
  });
  expect(login.status).toBe(200);
  return login.json.token as string;
}

describe("Nexus cleanup: roles, support desks, accounting, archive", () => {
  it("site text search finds Nexus account and Nexus consumes those lines", () => {
    const q = "nexus account";
    const found = SITE_TEXT_DEFS.filter((d) =>
      d.label.toLowerCase().includes(q) || d.key.includes(q) ||
      d.default.toLowerCase().includes(q));
    expect(found.map((d) => d.key)).toEqual(expect.arrayContaining([
      "nexus.accountTitle", "nexus.accountIntro",
      "nexus.changePasswordTitle", "nexus.sessionsTitle",
    ]));
    const extras = read("src/nexus/Extras.tsx");
    expect(extras).toContain('t("nexus.accountTitle")');
    expect(extras).toContain('t("nexus.accountIntro")');
    expect(extras).toContain('t("nexus.sessionsTitle")');
    expect(extras).toContain('t("nexus.auditTitle")');
    expect(extras).toContain("Why not Git?");
    expect(extras).toContain("pt-collapse-card");
    const appTsx = read("src/nexus/App.tsx");
    expect(appTsx).toContain("SiteTextProvider");
    expect(appTsx).toContain('{ id: "guide", label: "Where is everything?" }');
    expect(appTsx).toContain("🤝 Partner parked ✓");
    expect(appTsx).toContain("Scratch, wheel & prizes");
    expect(appTsx).toContain("Accounting & payables");
    expect(appTsx).not.toContain("giving a class");
  });

  it("custom role CRUD, assignment and server permission enforcement", async () => {
    const db = makeD1();
    const token = await nexusToken(db);

    const roles = await req(db, "/api/v1/nexus/roles", { token });
    expect(roles.status).toBe(200);
    expect(roles.json.roles.map((r: any) => r.slug)).toEqual(expect.arrayContaining([
      "nexus_super_admin", "platform_admin", "vendor_manager",
      "finance_admin", "support_admin",
    ]));
    expect(roles.json.permissions.map((p: any) => p.key))
      .toContain("money.invoices");

    const created = await req(db, "/api/v1/nexus/roles", {
      method: "POST", token,
      body: {
        name: "Kathmandu checker",
        description: "Vendor review and support replies only",
        permissions: ["dashboard.view", "vendors.view", "vendors.review",
          "support.view", "support.reply", "not.real"],
      },
    });
    expect(created.status).toBe(201);
    expect(created.json.role.isSystem).toBe(false);
    expect(created.json.role.permissions).not.toContain("not.real");
    const roleId = created.json.role.id;

    const user = await req(db, "/api/v1/nexus/users", {
      method: "POST", token,
      body: {
        name: "Checker One", email: "checker@savegara.local",
        password: "temporary-password-123", roleId,
      },
    });
    expect(user.status).toBe(201);
    expect(user.json.user).toMatchObject({ roleId, roleName: "Kathmandu checker" });
    // Simulate the forced first password change having been completed.
    db.raw.prepare("UPDATE nexus_users SET must_change_password=0 WHERE id=?")
      .run(user.json.user.id);

    const login = await req(db, "/api/v1/nexus/auth/login", {
      method: "POST",
      body: { email: "checker@savegara.local", password: "temporary-password-123" },
    });
    expect(login.status).toBe(200);
    const checker = login.json.token;

    const me = await req(db, "/api/v1/nexus/me", { token: checker });
    expect(me.json.nexus.roleName).toBe("Kathmandu checker");
    expect(me.json.nexus.permissions).toContain("vendors.review");
    expect(me.json.nexus.permissions).not.toContain("money.view");

    expect((await req(db, "/api/v1/nexus/overview", { token: checker })).status).toBe(200);
    expect((await req(db, "/api/v1/nexus/documents", { token: checker })).status).toBe(200);
    const money = await req(db, "/api/v1/nexus/money", { token: checker });
    expect(money.status).toBe(403);
    expect(money.json.permission).toBe("money.view");
    expect((await req(db, "/api/v1/nexus/roles", {
      method: "POST", token: checker,
      body: { name: "Nope role", permissions: ["dashboard.view"] },
    })).status).toBe(403);

    const blockedDelete = await req(db, `/api/v1/nexus/roles/${roleId}`,
      { method: "DELETE", token });
    expect(blockedDelete.status).toBe(409);

    const edited = await req(db, `/api/v1/nexus/roles/${roleId}`, {
      method: "PATCH", token,
      body: { permissions: ["dashboard.view", "support.view", "support.reply"] },
    });
    expect(edited.status).toBe(200);
    expect((await req(db, "/api/v1/nexus/documents", { token: checker })).status).toBe(403);

    const deactivated = await req(db, `/api/v1/nexus/roles/${roleId}`, {
      method: "PATCH", token, body: { isActive: false },
    });
    expect(deactivated.status).toBe(200);
    // Deactivated custom role grants nothing; it must not fall back to Support preset.
    expect((await req(db, "/api/v1/nexus/overview", { token: checker })).status).toBe(403);

    const reassigned = await req(db, `/api/v1/nexus/users/${user.json.user.id}`, {
      method: "PATCH", token, body: { roleId: "role_support_admin" },
    });
    expect(reassigned.status).toBe(200);
    const deleted = await req(db, `/api/v1/nexus/roles/${roleId}`,
      { method: "DELETE", token });
    expect(deleted.status).toBe(200);
  });

  it("support desks separate customers, vendors, deals, payments, account and webpage", async () => {
    expect(supportSectionFor({ category: "account", userId: "u" })).toBe("account_password");
    expect(supportSectionFor({ category: "technical", userId: "u" })).toBe("webpage_app");
    expect(supportSectionFor({ category: "booking", userId: "u" })).toBe("deals");

    const db = makeD1();
    const token = await nexusToken(db);
    const now = new Date().toISOString();
    const insert = db.raw.prepare(
      `INSERT INTO support_tickets
       (id,user_id,vendor_id,subject,body,status,category,priority,created_at,updated_at)
       VALUES (?,?,?,?,?,'open',?,'normal',?,?)`);
    insert.run("sup_customer", "demo_customer", null, "Customer help", "x", "customer", now, now);
    insert.run("sup_vendor", null, "demo_vendor", "Vendor help", "x", "vendor", now, now);
    insert.run("sup_deal", "demo_customer", "demo_vendor", "Wrong deal price", "x", "deal", now, now);
    insert.run("sup_pay", "demo_customer", null, "Refund please", "x", "payment_refund", now, now);
    insert.run("sup_pass", "demo_customer", null, "Password reset", "x", "account_password", now, now);
    insert.run("sup_web", "demo_customer", null, "Page not loading", "x", "webpage_app", now, now);

    const all = await req(db, "/api/v1/nexus/support?section=all", { token });
    expect(all.status).toBe(200);
    expect(all.json.sections.map((s: any) => s.id)).toEqual(expect.arrayContaining([
      "customers", "vendors", "deals", "payments",
      "account_password", "webpage_app", "guarantee", "community_reports",
    ]));
    for (const [section, id] of [
      ["customers", "sup_customer"], ["vendors", "sup_vendor"],
      ["deals", "sup_deal"], ["payments", "sup_pay"],
      ["account_password", "sup_pass"], ["webpage_app", "sup_web"],
    ]) {
      const r = await req(db, `/api/v1/nexus/support?section=${section}`, { token });
      expect(r.json.tickets.map((t: any) => t.id)).toContain(id);
      expect(r.json.tickets.every((t: any) => t.section === section)).toBe(true);
    }
    const ui = read("src/nexus/Operations.tsx");
    expect(ui).toContain("pt-support-desks");
    expect(ui).toContain("SUPPORT_CATEGORY_OPTIONS");
  });

  it("Money returns professional accounting data and clear Nepal VAT", async () => {
    const db = makeD1();
    const token = await nexusToken(db);
    const money = await req(db, "/api/v1/nexus/money?days=7", { token });
    expect(money.status).toBe(200);
    expect(money.json.accounting.days).toBe(7);
    expect(money.json.accounting.vat).toMatchObject({
      country: "Nepal", standardRatePct: 13,
    });
    expect(money.json.accounting.vat.explanation).toContain("Nepal VAT is 13%");
    expect(money.json.accounting.accounts.map((a: any) => a.code))
      .toEqual(expect.arrayContaining(["1010", "1020", "1100", "2100", "4000"]));
    expect(Array.isArray(money.json.accounting.dailyClaims)).toBe(true);
    expect(Array.isArray(money.json.accounting.dailyLedger)).toBe(true);
    expect(Array.isArray(money.json.accounting.invoiceAging)).toBe(true);

    const ui = read("src/nexus/App.tsx");
    expect(ui).toContain("Cash through SaveGara");
    expect(ui).toContain("Accounts summary");
    expect(ui).toContain("Yes — Nepal VAT is 13%");
    expect(ui).toContain("Receivables aging");
    const invoices = read("src/nexus/Invoices.tsx");
    expect(invoices).toContain("Yes, Nepal has VAT");
    expect(invoices).toContain("TAX INVOICE");
  });

  it("migration 023 and UI guards cover archive, roles, review and collapsed account", () => {
    const migration = read("database/migrations/023-nexus-roles-support-archive.sql");
    expect(migration).toContain("archived_at");
    expect(migration).toContain("CREATE TABLE IF NOT EXISTS nexus_roles");
    expect(migration).toContain("role_id");
    expect(migration).toContain("idx_support_section");

    const review = read("src/nexus/Batch2.tsx");
    expect(review).toContain("When is this used?");
    expect(review).toContain("No documents waiting — no action needed");
    expect(review).toContain("Reject inflated");

    const operations = read("src/nexus/Operations.tsx");
    expect(operations).toContain("pt-customers");
    expect(operations).toContain("More customer numbers");
    expect(operations).toContain("pt-customer-kpis");

    const roles = read("src/nexus/Upgrade.tsx");
    expect(roles).toContain("Create custom role");
    expect(roles).toContain("pt-permission-groups");
    expect(roles).toContain("Permissions are enforced by the server");

    const css = read("src/shared/portal.css");
    expect(css).toContain(".pt-acct-kpis");
    expect(css).toContain(".pt-support-desks");
    expect(css).toContain(".pt-permission-groups");
    expect(css).toContain(".pt-shell.pt-nexus-shell");
  });
});
