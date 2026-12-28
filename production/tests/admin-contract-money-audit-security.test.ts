import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";
import { totpCode } from "../src/server/security";

const KEY = { PAYOUT_ENCRYPTION_KEY: "test-account-key-that-is-long-enough-123456" };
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
  }, { DB: db, APP_ENV: "test", ...KEY });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* pdf/csv */ }
  return { status: res.status, json, text, headers: res.headers };
}
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
async function nexusToken(db: any) {
  const login = await req(db, "/api/v1/nexus/auth/login", { method: "POST",
    body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
  expect(login.status).toBe(200);
  return login.json.token as string;
}
const signup = (db: any, name = "Balaju Momo House", email = "balaju@example.com") =>
  req(db, "/api/v1/vendor/auth/signup", { method: "POST", body: {
    businessName: name, ownerName: "Owner One", email, mobile: "9812345678",
    password: "vendor-pass-123", category: "food", contractAccepted: true,
    signerName: "Owner One" } });

describe("Admin contract signed workflow", () => {
  it("signed vendor lands in Today queue, signed copy downloads, acknowledge parks partner", async () => {
    const db = makeD1();
    const vendor = await signup(db);
    expect(vendor.status).toBe(201);
    const vendorId = vendor.json.vendor.id;
    const token = await nexusToken(db);

    const overview = await req(db, "/api/v1/nexus/overview", { token });
    const queued = overview.json.exceptions.contractSignings
      .find((v: any) => v.id === vendorId);
    expect(queued).toMatchObject({ businessName: "Balaju Momo House",
      signerName: "Owner One", status: "pending_approval" });
    expect(queued.nextAction.code).toBe("approve_vendor");
    expect(overview.json.kpis.contractNeedsAck).toBeGreaterThanOrEqual(2); // demo + new

    const registry = await req(db,
      "/api/v1/nexus/vendors?contract=needs_acknowledgement&q=Balaju", { token });
    expect(registry.json.vendors).toHaveLength(1);
    expect(registry.json.vendors[0]).toMatchObject({
      contractStatus: "needs_acknowledgement", contractSigned: true });
    expect(registry.json.vendors[0].nextAction.label).toContain("Approve");

    const nexusPdf = await req(db,
      `/api/v1/nexus/vendors/${vendorId}/contract/signed-copy.pdf`, { token });
    expect(nexusPdf.status).toBe(200);
    expect(nexusPdf.text.startsWith("%PDF")).toBe(true);
    expect(nexusPdf.text).toContain("Balaju Momo House");
    expect(nexusPdf.text).toContain("Waiting for Nexus acknowledgement");
    const vendorPdf = await req(db, "/api/v1/vendor/contract/signed-copy.pdf",
      { token: vendor.json.token });
    expect(vendorPdf.status).toBe(200);
    expect(vendorPdf.text).toContain("Owner One");

    const ack = await req(db, `/api/v1/nexus/vendors/${vendorId}/contract/acknowledge`,
      { token, method: "POST", body: { note: "Checked signer and parked." } });
    expect(ack.status).toBe(200);
    expect(ack.json.contractAcceptance.acknowledgedAt).toBeTruthy();
    expect(ack.json.nextAction.code).toBe("approve_vendor");

    const again = await req(db, `/api/v1/nexus/vendors/${vendorId}/contract/acknowledge`,
      { token, method: "POST", body: {} });
    expect(again.json.alreadyAcknowledged).toBe(true);

    const after = await req(db, "/api/v1/nexus/overview", { token });
    expect(after.json.exceptions.contractSignings.some((v: any) => v.id === vendorId))
      .toBe(false);
    const parked = await req(db, "/api/v1/nexus/vendors?contract=acknowledged&q=Balaju",
      { token });
    expect(parked.json.vendors[0].contractStatus).toBe("acknowledged");

    const detail = await req(db, `/api/v1/nexus/crm/vendors/${vendorId}`, { token });
    expect(detail.json.contract.acknowledgementNote).toBe("Checked signer and parked.");
    expect(detail.json.crm.stage).toBe("onboarded");
    expect(detail.json.nextAction.code).toBe("approve_vendor");
    expect(detail.json.audit.some((a: any) => a.action === "contract_acknowledged"))
      .toBe(true);

    const approved = await req(db, `/api/v1/nexus/vendors/${vendorId}/approve`,
      { token, method: "POST", body: {} });
    expect(approved.status).toBe(200);
    const detail2 = await req(db, `/api/v1/nexus/crm/vendors/${vendorId}`, { token });
    expect(detail2.json.nextAction.code).toBe("finish_setup");
    expect(detail2.json.nextAction.label).toContain("Partner parked");
  });

  it("unsigned vendor cannot be acknowledged; reminder is recorded", async () => {
    const db = makeD1();
    const vendor = await signup(db, "Unsigned Dental", "unsigned@example.com");
    const vendorId = vendor.json.vendor.id;
    db.raw.prepare("DELETE FROM contract_acceptances WHERE vendor_id=?").run(vendorId);
    const token = await nexusToken(db);
    const ack = await req(db, `/api/v1/nexus/vendors/${vendorId}/contract/acknowledge`,
      { token, method: "POST", body: {} });
    expect(ack.status).toBe(409);
    const remind = await req(db, `/api/v1/nexus/vendors/${vendorId}/contract/remind`,
      { token, method: "POST", body: {} });
    expect(remind.status).toBe(200);
    expect(remind.json.emailed).toBe(false); // no Resend in tests, honest
    const audit = await req(db, "/api/v1/nexus/audit?action=contract_reminder_sent", { token });
    expect(audit.json.total).toBe(1);
  });
});

describe("Money cash desk", () => {
  it("summary, actions, search and ledger pagination explain every queue", async () => {
    const db = makeD1();
    const now = new Date().toISOString();
    db.raw.prepare(`INSERT INTO users (id,name,mobile,created_at,updated_at)
      VALUES ('money_user','Money User','9811111111',?,?)`).run(now, now);
    const claim = (id: string, status: string, payout: string, paid: number,
      payable: number, commission: number, mode = "token") =>
      db.raw.prepare(`INSERT INTO claims
        (id,deal_id,vendor_id,user_id,status,claim_code,payment_mode,amount_paid_paisa,
         commission_paisa,vendor_payable_paisa,payout_status,redeemed_at,created_at,updated_at)
        VALUES (?,'demo_deal','demo_vendor','money_user',?,?,?, ?,?,?,?, ?,?,?)`)
        .run(id, status, `SG-${id}`, mode, paid, commission, payable, payout,
          status === "redeemed" ? now : null, now, now);
    claim("held1", "issued", "held", 100000, 90000, 10000);
    claim("rel1", "redeemed", "released", 200000, 180000, 20000);
    claim("paid1", "redeemed", "paid_out", 50000, 45000, 5000);
    claim("ref1", "cancelled", "refund_due", 70000, 0, 0);
    claim("venue1", "redeemed", "none", 0, 0, 0, "pay_at_venue");
    db.raw.prepare(`INSERT INTO plus_subscriptions
      (id,user_id,plan,price_paisa,status,created_at,updated_at)
      VALUES ('plus_pending','money_user','monthly',29900,'pending_payment',?,?)`)
      .run(now, now);
    db.raw.prepare(`INSERT INTO vendor_invoices
      (id,invoice_number,vendor_id,vendor_name,status,issue_date,due_date,total_paisa,
       paid_paisa,credited_paisa,created_at,updated_at)
      VALUES ('inv1','SG-INV-1','demo_vendor','Demo','issued','2026-12-01','2026-12-10',
        113000,13000,0,?,?)`).run(now, now);
    for (let i = 0; i < 30; i++)
      db.raw.prepare(`INSERT INTO payout_ledger
        (id,vendor_id,entry_kind,amount_paisa,reference,created_at)
        VALUES (?,'demo_vendor','released',1000,?,?)`)
        .run(`ledger_${i}`, `REF-${i}`, now);

    const token = await nexusToken(db);
    const money = await req(db, "/api/v1/nexus/money", { token });
    expect(money.status).toBe(200);
    expect(money.json.summary).toMatchObject({
      held: { count: 1, vendorPayablePaisa: 90000 },
      released: { count: 1, vendorPayablePaisa: 180000 },
      refundDue: { count: 1, customerPaidPaisa: 70000 },
      commissionEarnedPaisa: 25000,
      plusPendingCount: 1, invoiceOutstandingPaisa: 100000,
      invoiceOverdueCount: 1, payAtVenueRedeemed: 1,
    });
    expect(money.json.actions.map((a: any) => a.code))
      .toEqual(["pay_vendors", "refund_customers", "verify_plus", "chase_invoices"]);
    expect(money.json.guide.flows.join(" ")).toContain("Pay at venue");
    expect(money.json.ledger).toHaveLength(25);
    expect(money.json.pages).toBe(2);

    const searched = await req(db, "/api/v1/nexus/money?q=REF-29&ledgerKind=released",
      { token });
    expect(searched.json.ledger).toHaveLength(1);
    expect(searched.json.payoutQueue).toHaveLength(0);

    const paid = await req(db, "/api/v1/nexus/payouts/rel1/mark-paid",
      { token, method: "POST",
        body: { method: "bank", reference: "BANK-123", confirmSent: true } });
    expect(paid.status).toBe(200);
    const audit = await req(db, "/api/v1/nexus/audit?action=payout_marked_paid", { token });
    expect(audit.json.audit[0].details).toMatchObject({ reference: "BANK-123" });
  });
});

describe("Audit log at scale", () => {
  it("filters, facets, pagination and CSV export", async () => {
    const db = makeD1();
    const rows: [string, string, string][] = [
      ["a1", "payout_marked_paid", "2026-12-28T01:00:00Z"],
      ["a2", "contract_acknowledged", "2026-12-28T02:00:00Z"],
      ["a3", "nexus_totp_enabled", "2026-12-27T02:00:00Z"],
      ["a4", "takeover_start", "2026-12-26T02:00:00Z"],
    ];
    for (const [id, action, at] of rows)
      db.raw.prepare(`INSERT INTO audit_log
        (id,actor_kind,actor_id,action,entity_kind,entity_id,vendor_id,reason,details_json,vendor_visible,created_at)
        VALUES (?,'nexus','demo_nexus',?,'vendor','demo_vendor','demo_vendor','Checked','{"x":1}',1,?)`)
        .run(id, action, at);
    const token = await nexusToken(db);

    const all = await req(db, "/api/v1/nexus/audit?pageSize=10", { token });
    expect(all.json.total).toBeGreaterThanOrEqual(4);
    expect(all.json.summary.total).toBe(all.json.total);
    expect(all.json.facets.actions.length).toBeGreaterThanOrEqual(4);

    const money = await req(db, "/api/v1/nexus/audit?category=money", { token });
    expect(money.json.audit.every((a: any) => a.category === "money")).toBe(true);
    expect(money.json.audit.some((a: any) => a.action === "payout_marked_paid")).toBe(true);

    const critical = await req(db, "/api/v1/nexus/audit?severity=critical", { token });
    expect(critical.json.audit.some((a: any) => a.action === "takeover_start")).toBe(true);
    expect(critical.json.audit.every((a: any) => a.severity === "critical")).toBe(true);

    const searched = await req(db, "/api/v1/nexus/audit?q=contract_acknowledged", { token });
    expect(searched.json.total).toBe(1);
    expect(searched.json.audit[0]).toMatchObject({
      category: "vendors", severity: "important", vendorVisible: true });
    expect(searched.json.audit[0].details).toEqual({ x: 1 });

    const csv = await req(db, "/api/v1/nexus/export/audit.csv?category=security", { token });
    expect(csv.status).toBe(200);
    expect(csv.text).toContain("nexus_totp_enabled");
    expect(csv.text).not.toContain("payout_marked_paid");
  });
});

describe("My account company standard", () => {
  it("sessions can be listed and revoked", async () => {
    const db = makeD1();
    const first = await nexusToken(db);
    const second = await nexusToken(db);
    const security = await req(db, "/api/v1/nexus/me/security", { token: second });
    expect(security.json.sessions).toHaveLength(2);
    expect(security.json.sessions.filter((s: any) => s.current)).toHaveLength(1);
    const revoke = await req(db, "/api/v1/nexus/me/sessions/revoke-others",
      { token: second, method: "POST", body: {} });
    expect(revoke.json.revoked).toBe(1);
    expect((await req(db, "/api/v1/nexus/me", { token: first })).status).toBe(401);
    expect((await req(db, "/api/v1/nexus/me", { token: second })).status).toBe(200);
  });

  it("TOTP setup, login challenge, recovery code and disable", async () => {
    const db = makeD1();
    const token = await nexusToken(db);
    const wrong = await req(db, "/api/v1/nexus/me/2fa/setup",
      { token, method: "POST", body: { currentPassword: "wrong-password" } });
    expect(wrong.status).toBe(401);

    const setup = await req(db, "/api/v1/nexus/me/2fa/setup",
      { token, method: "POST", body: { currentPassword: "demo-nexus-password" } });
    expect(setup.status).toBe(200);
    expect(setup.json.otpauthUrl).toContain("otpauth://totp/");
    const stored = db.raw.prepare(
      "SELECT totp_pending_secret_encrypted FROM nexus_users WHERE id='demo_nexus'").get() as any;
    expect(stored.totp_pending_secret_encrypted).toMatch(/^aesgcm:/);
    expect(stored.totp_pending_secret_encrypted).not.toContain(setup.json.secret);

    const confirm = await req(db, "/api/v1/nexus/me/2fa/confirm",
      { token, method: "POST", body: { code: await totpCode(setup.json.secret) } });
    expect(confirm.status).toBe(200);
    expect(confirm.json.recoveryCodes).toHaveLength(10);

    const login = await req(db, "/api/v1/nexus/auth/login", { method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    expect(login.json.requires2fa).toBe(true);
    expect(login.json.token).toBeUndefined();

    const bad = await req(db, "/api/v1/nexus/auth/login/2fa", { method: "POST",
      body: { challengeToken: login.json.challengeToken, code: "000000" } });
    // 000000 could theoretically be the live code; only assert rejection when it is not.
    if ((await totpCode(setup.json.secret)) !== "000000") expect(bad.status).toBe(401);

    const recovered = await req(db, "/api/v1/nexus/auth/login/2fa", { method: "POST",
      body: { challengeToken: login.json.challengeToken,
        code: confirm.json.recoveryCodes[0] } });
    expect(recovered.status).toBe(200);
    expect(recovered.json.warning).toContain("Recovery code used");

    const login2 = await req(db, "/api/v1/nexus/auth/login", { method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    const reuse = await req(db, "/api/v1/nexus/auth/login/2fa", { method: "POST",
      body: { challengeToken: login2.json.challengeToken,
        code: confirm.json.recoveryCodes[0] } });
    expect(reuse.status).toBe(401);

    const disabled = await req(db, "/api/v1/nexus/me/2fa/disable",
      { token: recovered.json.token, method: "POST",
        body: { currentPassword: "demo-nexus-password",
          code: confirm.json.recoveryCodes[1] } });
    expect(disabled.status).toBe(200);
    const plainLogin = await req(db, "/api/v1/nexus/auth/login", { method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    expect(plainLogin.json.token).toBeTruthy();
  });

  it("temporary team password cannot open Nexus until replaced", async () => {
    const db = makeD1();
    const token = await nexusToken(db);
    const created = await req(db, "/api/v1/nexus/users", { token, method: "POST",
      body: { name: "Finance One", email: "finance@example.com",
        password: "temporary-pass-123", role: "finance_admin" } });
    expect(created.status).toBe(201);
    expect(created.json.user.mustChangePassword).toBe(true);

    const login = await req(db, "/api/v1/nexus/auth/login", { method: "POST",
      body: { email: "finance@example.com", password: "temporary-pass-123" } });
    expect(login.json.nexus.mustChangePassword).toBe(true);
    const blocked = await req(db, "/api/v1/nexus/overview", { token: login.json.token });
    expect(blocked.status).toBe(403);
    expect(blocked.json.error).toBe("password_change_required");
    expect((await req(db, "/api/v1/nexus/me", { token: login.json.token })).status).toBe(200);

    const changed = await req(db, "/api/v1/auth/password/change",
      { token: login.json.token, method: "POST",
        body: { currentPassword: "temporary-pass-123",
          newPassword: "personal-pass-456" } });
    expect(changed.status).toBe(200);
    expect((await req(db, "/api/v1/nexus/overview",
      { token: login.json.token })).status).toBe(200);
    const users = await req(db, "/api/v1/nexus/users", { token });
    expect(users.json.users.find((u: any) => u.email === "finance@example.com"))
      .toMatchObject({ mustChangePassword: false, twoFactorEnabled: false });
  });

  it("migration 022 and UI explain the workflows", () => {
    const migration = read("database/migrations/022-admin-contract-money-audit-security.sql");
    for (const needle of ["acknowledged_at", "must_change_password",
      "totp_secret_encrypted", "nexus_recovery_codes", "idx_audit_created"])
      expect(migration).toContain(needle);
    const appUi = read("src/nexus/App.tsx");
    for (const needle of ["Contract signed — acknowledge",
      "Money — SaveGara cash desk", "Do these first", "Two-factor code",
      "Set your own password"])
      expect(appUi).toContain(needle);
    const extras = read("src/nexus/Extras.tsx");
    for (const needle of ["Business Partner contract", "Audit log — who did what",
      "My account — company standard", "Signed-in sessions"])
      expect(extras).toContain(needle);
  });
});
