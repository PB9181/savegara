import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app, { triageSupport, rewardsEconomics } from "../src/server/app";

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
      async run() { const r = db.prepare(sql).run(...(params as any[]));
        return { meta: { changes: Number(r.changes) } }; },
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
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* pdf */ }
  return { status: res.status, json, text };
}
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
async function login(db: any, path: string, body: any) {
  const r = await req(db, path, { method: "POST", body });
  expect(r.status).toBe(200);
  return r.json.token as string;
}
const nexusToken = (db: any) => login(db, "/api/v1/nexus/auth/login",
  { email: "demo-nexus@savegara.local", password: "demo-nexus-password" });
const customerToken = (db: any) => login(db, "/api/v1/auth/customer/login",
  { identifier: "9812345678", password: "demo-customer-password" });

describe("Admin operations batch", () => {
  it("company profile is central: invoice, Plus, footer; bank/owner stay private", async () => {
    const db = makeD1(); const token = await nexusToken(db);
    const put = await req(db, "/api/v1/nexus/company-profile", { method: "PUT", token, body: {
      tradingName: "SaveGara", legalName: "SaveGara Test Pvt Ltd", registration: "REG-9",
      panVat: "123456789", vatRegistered: true, address: "Thamel", municipality: "Kathmandu",
      ward: "26", tole: "Thamel", landmark: "Near Garden of Dreams", plusCode: "7MV7P886+5W",
      supportEmail: "support@savegara.com", supportPhone: "9800000001",
      vendorEmail: "vendors@savegara.com", vendorPhone: "9800000002",
      financeEmail: "billing@savegara.com", grievanceEmail: "grievance@savegara.com",
      supportHours: "Sun-Fri 9-6 NPT", ownerName: "Silver", ownerEmail: "owner@example.com",
      ownerPhone: "9800000003", showOwnerPublicly: false, issuedBy: "Silver",
      bankName: "Test Bank", accountName: "SaveGara Test Pvt Ltd", accountNumber: "001122",
      esewa: "9800000001", khalti: "9800000002", fonepay: "9800000003",
      paymentInstructions: "Use invoice number as reference", supportAutoAssign: true,
    }});
    expect(put.status).toBe(200);
    expect(put.json.publicProfile.owner).toBeNull();
    expect(JSON.stringify(put.json.publicProfile)).not.toContain("001122");

    const site = await req(db, "/api/v1/site-status");
    expect(site.json.company).toMatchObject({ legalName: "SaveGara Test Pvt Ltd",
      supportEmail: "support@savegara.com", vendorEmail: "vendors@savegara.com", owner: null });
    expect(site.json.company.address).toContain("Ward 26");
    expect(JSON.stringify(site.json.company)).not.toContain("accountNumber");

    const plus = await req(db, "/api/v1/plus/plans");
    expect(plus.json.payment.details).toMatchObject({ bankName: "Test Bank",
      accountNumber: "001122", esewa: "9800000001" });

    const invoiceProfile = await req(db, "/api/v1/nexus/invoice-profile", { token });
    expect(invoiceProfile.json.profile).toMatchObject({ legalName: "SaveGara Test Pvt Ltd",
      email: "billing@savegara.com", bankName: "Test Bank", esewa: "9800000001" });

    const vendors = await req(db, "/api/v1/nexus/vendors", { token });
    const created = await req(db, "/api/v1/nexus/invoices", { method: "POST", token, body: {
      vendorId: vendors.json.vendors[0].id, issue: true,
      lines: [{ description: "Featured deal", unitPricePaisa: 100000, vatRateBps: 1300 }] } });
    expect(created.status).toBe(201);
    const pdf = await req(db, `/api/v1/nexus/invoices/${created.json.invoice.id}/pdf`, { token });
    expect(pdf.text).toContain("SaveGara Test Pvt Ltd");
    expect(pdf.text).toContain("001122");
    expect(pdf.text).toContain("9800000001");

    const badEmail = await req(db, "/api/v1/nexus/company-profile", { method: "PUT", token,
      body: { supportEmail: "not-an-email" } });
    expect(badEmail.status).toBe(422);
  });

  it("support triage, auto-assign, reply/internal separation, resolve guard", async () => {
    expect(triageSupport("Refund urgently", "eSewa money taken twice"))
      .toMatchObject({ category: "payment_refund", priority: "urgent", slaHours: 4 });
    expect(triageSupport("How do I claim?")).toMatchObject({ category: "booking", priority: "low" });

    const db = makeD1(); const nToken = await nexusToken(db);
    const cToken = await customerToken(db);
    const created = await req(db, "/api/v1/support/tickets", { method: "POST", token: cToken,
      body: { subject: "Vendor refused entry today", body: "My code was refused at reception" } });
    expect(created.status).toBe(201);
    expect(created.json.ticket).toMatchObject({ category: "guarantee", priority: "urgent",
      assignedName: "[DEMO] Nexus Admin" });
    const id = created.json.ticket.id;

    const queue = await req(db, "/api/v1/nexus/support?view=mine&q=refused", { token: nToken });
    expect(queue.json.total).toBe(1);
    expect(queue.json.tickets[0].messages[0].visibility).toBe("internal");
    expect(queue.json.counts.openTickets).toBe(1);

    const noResolution = await req(db, `/api/v1/nexus/support/${id}`,
      { method: "PATCH", token: nToken, body: { status: "resolved" } });
    expect(noResolution.status).toBe(422);

    const replied = await req(db, `/api/v1/nexus/support/${id}`, { method: "PATCH", token: nToken,
      body: { reply: "We called the vendor; please try again.",
        internalNote: "Vendor admitted staff error." } });
    expect(replied.status).toBe(200);
    const mine = await req(db, "/api/v1/support/tickets", { token: cToken });
    expect(mine.json.tickets[0].messages).toHaveLength(1);
    expect(mine.json.tickets[0].messages[0].body).toContain("called the vendor");
    expect(JSON.stringify(mine.json)).not.toContain("staff error");

    const resolved = await req(db, `/api/v1/nexus/support/${id}`, { method: "PATCH", token: nToken,
      body: { status: "resolved", resolution: "Vendor honoured the code after Nexus call." } });
    expect(resolved.status).toBe(200);
    const closedView = await req(db, "/api/v1/nexus/support?view=closed", { token: nToken });
    expect(closedView.json.tickets[0].resolution).toContain("honoured");
  });

  it("guarantee duplicate guard, community points once, review/deal-report moderation", async () => {
    const db = makeD1(); const nToken = await nexusToken(db);
    const cToken = await customerToken(db);
    const now = new Date().toISOString();
    db.raw.prepare(`INSERT INTO claims (id,deal_id,vendor_id,user_id,claim_code,payment_mode,
      amount_paid_paisa,commission_paisa,vendor_payable_paisa,payout_status,created_at,updated_at)
      VALUES ('claim_g','demo_deal','demo_vendor','demo_customer','SG-999999','token',
      50000,5000,45000,'held',?,?)`).run(now, now);
    const guarantee = await req(db, "/api/v1/claims/claim_g/guarantee",
      { method: "POST", token: cToken, body: { reason: "Vendor refused my valid paid claim" } });
    expect(guarantee.status).toBe(201);
    expect(guarantee.json.assignedName).toBe("[DEMO] Nexus Admin");
    const duplicate = await req(db, "/api/v1/claims/claim_g/guarantee",
      { method: "POST", token: cToken, body: { reason: "Vendor refused my valid paid claim" } });
    expect(duplicate.status).toBe(409);
    const resolved = await req(db, `/api/v1/nexus/guarantee/${guarantee.json.id}/resolve`,
      { method: "POST", token: nToken, body: { resolution: "refund",
        note: "Claim/payment verified; vendor gave no valid reason." } });
    expect(resolved.json.next).toContain("Money");
    expect(db.raw.prepare("SELECT payout_status FROM claims WHERE id='claim_g'").get())
      .toMatchObject({ payout_status: "refund_due" });

    const community = await req(db, "/api/v1/community", { method: "POST", token: cToken,
      body: { title: "Spotted lunch deal", vendorName: "Cafe Test", area: "Thamel" } });
    expect(community.status).toBe(201);
    const approve = await req(db, `/api/v1/nexus/community/${community.json.id}/moderate`,
      { method: "POST", token: nToken, body: { approve: true, reason: "Price checked" } });
    expect(approve.status).toBe(200);
    const approveAgain = await req(db, `/api/v1/nexus/community/${community.json.id}/moderate`,
      { method: "POST", token: nToken, body: { approve: true } });
    expect(approveAgain.status).toBe(409);
    expect(db.raw.prepare("SELECT points_balance FROM users WHERE id='demo_customer'").get())
      .toMatchObject({ points_balance: 25 });

    db.raw.prepare(`INSERT INTO reviews (id,claim_id,deal_id,vendor_id,user_id,rating,body,status,created_at)
      VALUES ('rev_1','claim_g','demo_deal','demo_vendor','demo_customer',1,'Abusive text','published',?)`)
      .run(now);
    const reportReview = await req(db, "/api/v1/reviews/rev_1/report",
      { method: "POST", token: cToken, body: { reason: "Abuse" } });
    expect(reportReview.status).toBe(200);
    const hide = await req(db, "/api/v1/nexus/reviews/rev_1/moderate",
      { method: "POST", token: nToken, body: { action: "hide", reason: "Abusive language" } });
    expect(hide.json.status).toBe("hidden");

    const reportDeal = await req(db, "/api/v1/deals/demo_deal/report",
      { method: "POST", token: cToken, body: { reason: "Normal price looks inflated" } });
    expect(reportDeal.status).toBe(201);
    const support = await req(db, "/api/v1/nexus/support", { token: nToken });
    expect(support.json.dealReports).toHaveLength(1);
    const dealReportId = support.json.dealReports[0].id;
    const paused = await req(db, `/api/v1/nexus/deal-reports/${dealReportId}/resolve`,
      { method: "POST", token: nToken, body: { action: "resolved",
        resolution: "Vendor could not prove normal price", pauseDeal: true } });
    expect(paused.status).toBe(200);
    expect(db.raw.prepare("SELECT status FROM deals WHERE id='demo_deal'").get())
      .toMatchObject({ status: "paused" });
  });

  it("customers are filtered/paginated server-side with segments and exceptions", async () => {
    const db = makeD1(); const token = await nexusToken(db);
    const now = new Date().toISOString();
    for (let i = 1; i <= 30; i++) {
      db.raw.prepare(`INSERT INTO users (id,name,mobile,email,mobile_verified_at,points_balance,
        no_show_count,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`)
        .run(`cust_${i}`, `Scale Customer ${i}`, `98100000${String(i).padStart(2, "0")}`,
          `scale${i}@example.com`, i % 2 ? now : null, i * 20, i === 3 ? 2 : 0, now, now);
    }
    db.raw.prepare(`INSERT INTO plus_subscriptions (id,user_id,plan,price_paisa,status,expires_at,created_at,updated_at)
      VALUES ('plus_1','cust_1','monthly',29900,'active','2099-01-01T00:00:00Z',?,?)`).run(now, now);
    for (let i = 1; i <= 3; i++)
      db.raw.prepare(`INSERT INTO claims (id,deal_id,vendor_id,user_id,claim_code,payment_mode,status,created_at,updated_at)
        VALUES (?, 'demo_deal','demo_vendor','cust_2',?,'pay_at_venue','redeemed',?,?)`)
        .run(`claim_scale_${i}`, `SG-80000${i}`, now, now);

    const page = await req(db, "/api/v1/nexus/customers?page=1&pageSize=25&sort=oldest", { token });
    expect(page.json.customers).toHaveLength(25);
    expect(page.json.total).toBe(31);
    expect(page.json.pages).toBe(2);
    expect(page.json.summary).toMatchObject({ total: 31, plusActive: 1, repeatNoShow: 1 });
    expect(page.json.summary.segments).toMatchObject({ plus: 1, loyal: 1 });

    const loyal = await req(db, "/api/v1/nexus/customers?segment=loyal", { token });
    expect(loyal.json.customers.map((u: any) => u.id)).toEqual(["cust_2"]);
    const search = await req(db, "/api/v1/nexus/customers?q=Scale%20Customer%2029", { token });
    expect(search.json.total).toBe(1);
    const unverified = await req(db, "/api/v1/nexus/customers?verified=no&pageSize=100", { token });
    expect(unverified.json.customers.every((u: any) => !u.mobileVerified)).toBe(true);
  });

  it("insights respect filters and compare previous period", async () => {
    const db = makeD1(); const token = await nexusToken(db);
    const insertClaim = (id: string, code: string, created: string, status: string,
      mode: string, paid: number, commission: number) =>
      db.raw.prepare(`INSERT INTO claims (id,deal_id,vendor_id,user_id,claim_code,payment_mode,
        status,amount_paid_paisa,commission_paisa,vendor_payable_paisa,created_at,updated_at)
        VALUES (?, 'demo_deal','demo_vendor','demo_customer',?,?,?,?,?,?,?,?)`)
        .run(id, code, mode, status, paid, commission, paid - commission, created, created);
    const day = (offset: number) => new Date(Date.now() - offset * 86400000).toISOString();
    insertClaim("ins_1", "SG-700001", day(1), "redeemed", "token", 50000, 5000);
    insertClaim("ins_2", "SG-700002", day(2), "issued", "pay_at_venue", 0, 0);
    insertClaim("ins_3", "SG-700003", day(40), "redeemed", "token", 50000, 5000);

    const all = await req(db, "/api/v1/nexus/analytics?days=30", { token });
    expect(all.json.summary).toMatchObject({ claims: 2, redeemed: 1, commissionPaisa: 5000 });
    expect(all.json.previous.claims).toBe(1);
    expect(all.json.changePct.claims).toBe(100);
    const tokenOnly = await req(db,
      "/api/v1/nexus/analytics?days=30&paymentMode=token&category=spa&vendorId=demo_vendor", { token });
    expect(tokenOnly.json.summary).toMatchObject({ claims: 1, redeemed: 1, redemptionRate: 100 });
    const food = await req(db, "/api/v1/nexus/analytics?days=30&category=food", { token });
    expect(food.json.summary.claims).toBe(0);
    expect(all.json.options.vendors[0].label).toContain("SG-V-0001");
  });

  it("scratch/wheel controls validate odds, budget, Plus entries and draw fulfilment", async () => {
    const db = makeD1(); const nToken = await nexusToken(db);
    const cToken = await customerToken(db);
    expect(rewardsEconomics({
      scratchEnabled: true, wheelEnabled: true, pointsSmall: 5, pointsMedium: 10,
      pointsLarge: 25, weightSmall: 45, weightMedium: 25, weightLarge: 10,
      weightDrawEntry: 15, weightNone: 5, dailyPointsBudget: 0, freeWheelEntries: 1,
      plusWheelEntries: 2, scratchDrawEntries: 1, maxEntriesPerUser: 20,
      prizeBudgetPaisa: 0, sponsorName: "", terms: "",
    } as any)).toMatchObject({ expectedPointsPerPlay: 7.25, expectedPointsPer100Plays: 725 });

    const badOdds = await req(db, "/api/v1/nexus/rewards/config", { method: "PUT", token: nToken,
      body: { weightSmall: 44 } });
    expect(badOdds.status).toBe(422);

    const config = await req(db, "/api/v1/nexus/rewards/config", { method: "PUT", token: nToken,
      body: { pointsSmall: 100, pointsMedium: 100, pointsLarge: 100,
        weightSmall: 100, weightMedium: 0, weightLarge: 0, weightDrawEntry: 0, weightNone: 0,
        dailyPointsBudget: 50, freeWheelEntries: 1, plusWheelEntries: 2,
        maxEntriesPerUser: 2, sponsorName: "Demo Sponsor", prizeBudgetPaisa: 100000,
        terms: "Free entry. Winner notified in-app." } });
    expect(config.status).toBe(200);
    const scratch = await req(db, "/api/v1/rewards/scratch", { method: "POST", token: cToken, body: {} });
    expect(scratch.json).toMatchObject({ prizeKind: "none", pointsAwarded: 0 }); // daily budget guard

    const draw = await req(db, "/api/v1/nexus/draws", { method: "POST", token: nToken, body: {
      title: "Launch Draw", prizeDescription: "Free massage", sponsorName: "Demo Sponsor",
      prizeValuePaisa: 350000, terms: "Claim within 7 days", maxEntriesPerUser: 2,
      endsAt: new Date(Date.now() + 86400000).toISOString() } });
    expect(draw.status).toBe(201);
    expect(draw.json.draw).toMatchObject({ sponsorName: "Demo Sponsor",
      prizeValuePaisa: 350000, maxEntriesPerUser: 2, fulfilmentStatus: "not_started" });

    const now = new Date().toISOString();
    db.raw.prepare(`INSERT INTO plus_subscriptions (id,user_id,plan,price_paisa,status,expires_at,created_at,updated_at)
      VALUES ('plus_draw','demo_customer','monthly',29900,'active','2099-01-01T00:00:00Z',?,?)`)
      .run(now, now);
    const enter = await req(db, "/api/v1/rewards/draw/enter",
      { method: "POST", token: cToken, body: {} });
    expect(enter.json.entriesAdded).toBe(2); // 1 free + Plus bonus, capped at 2

    const winner = await req(db, `/api/v1/nexus/draws/${draw.json.draw.id}/draw-winner`,
      { method: "POST", token: nToken, body: {} });
    expect(winner.status).toBe(200);
    const fulfilled = await req(db, `/api/v1/nexus/draws/${draw.json.draw.id}`,
      { method: "PATCH", token: nToken,
        body: { fulfilmentStatus: "fulfilled", fulfilmentNote: "Prize handed over" } });
    expect(fulfilled.json.draw.fulfilmentStatus).toBe("fulfilled");
    expect(fulfilled.json.draw.fulfilledAt).toBeTruthy();

    await req(db, "/api/v1/nexus/rewards/config", { method: "PUT", token: nToken,
      body: { ...config.json.config, scratchEnabled: false, wheelEnabled: false } });
    const me = await req(db, "/api/v1/rewards/me", { token: cToken });
    expect(me.json.scratch.enabled).toBe(false);
    expect(me.json.wheel.enabled).toBe(false);
  });

  it("UI and migration expose the operations workflow without duplicate invoice form", () => {
    const operations = read("src/nexus/Operations.tsx");
    const nexus = read("src/nexus/App.tsx");
    const invoices = read("src/nexus/Invoices.tsx");
    const migration = read("database/migrations/018-admin-operations.sql");
    expect(operations).toContain("Company profile — enter once, used everywhere");
    expect(operations).toContain("bank/eSewa/Khalti/FonePay");
    expect(operations).toContain("assigned queue, SLA, solve properly");
    expect(operations).toContain("exceptions, not journals");
    expect(operations).toContain("filtered, compared, aggregated");
    expect(nexus).toContain("Scratch, Weekly/Monthly Drops &amp; prizes");
    expect(nexus).toContain("Company profile");
    expect(invoices).toContain("Edit in Settings → Company profile");
    expect(invoices).not.toContain("Save invoice profile");
    expect(migration).toContain("support_ticket_messages");
    expect(migration).toContain("idx_claims_insights");
  });
});
