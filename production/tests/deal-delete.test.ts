import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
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
  return { prepare, batch: async (stmts: any[]) => Promise.all(stmts.map((s) => s.run())), raw: db } as any;
}

async function req(db: any, path: string, opts: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await app.request(path, {
    method: opts.method ?? "GET",
    headers: {
      "content-type": "application/json",
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test" });
  return { status: res.status, json: await res.json() as any };
}

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

async function vendorLogin(db: any) {
  return req(db, "/api/v1/vendor/auth/login", {
    method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
  });
}
async function nexusLogin(db: any) {
  return req(db, "/api/v1/nexus/auth/login", {
    method: "POST", body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" },
  });
}

describe("deal delete", () => {
  it("vendor and Nexus UIs expose Delete offer", () => {
    expect(read("src/vendor/App.tsx")).toContain("Delete offer");
    expect(read("src/vendor/App.tsx")).toContain("/vendor/offers/${o.id}");
    expect(read("src/nexus/App.tsx")).toContain("Delete offer");
    expect(read("src/nexus/App.tsx")).toContain("/nexus/offers/${o.id}");
  });

  it("lets a vendor soft-delete an unclaimed legacy offer and hides it from lists", async () => {
    const db = makeD1();
    db.raw.prepare("DELETE FROM vendor_fee_agreements WHERE vendor_id='demo_vendor'").run();
    const vendor = await vendorLogin(db);
    const created = await req(db, "/api/v1/vendor/offers", {
      method: "POST", token: vendor.json.token,
      body: {
        title: "Legacy test facial", normalPricePaisa: 200000, dealPricePaisa: 150000,
        quantityTotal: 5, paymentMode: "pay_at_venue", publish: true,
        termsInclusions: "Facial included", redemptionMethod: "Show code at venue",
      },
    });
    expect(created.status).toBe(201);
    expect(created.json.offer.feeModel).toBe("legacy");
    const id = created.json.offer.id;

    const paused = await req(db, `/api/v1/vendor/offers/${id}`, {
      method: "PATCH", token: vendor.json.token, body: { status: "paused" },
    });
    expect(paused.status).toBe(200);
    expect(paused.json.offer.status).toBe("paused");

    const del = await req(db, `/api/v1/vendor/offers/${id}`, { method: "DELETE", token: vendor.json.token });
    expect(del.status).toBe(200);
    expect(del.json.deleted).toBe(true);

    const offers = await req(db, "/api/v1/vendor/offers", { token: vendor.json.token });
    expect(offers.json.offers.some((o: any) => o.id === id)).toBe(false);
    const publicDeal = await req(db, `/api/v1/deals/${id}`);
    expect(publicDeal.status).toBe(404);
    const row = db.raw.prepare("SELECT deleted_at, status, agreed_discount_bps, fee_override FROM deals WHERE id=?").get(id) as any;
    expect(row.deleted_at).toBeTruthy();
    expect(row.status).toBe("ended");
  });

  it("lets Nexus soft-delete an unclaimed booking-fee offer with the 027 split columns", async () => {
    const db = makeD1();
    const vendor = await vendorLogin(db);
    const nexus = await nexusLogin(db);
    const created = await req(db, "/api/v1/vendor/offers", {
      method: "POST", token: vendor.json.token,
      body: {
        title: "Split test massage", normalPricePaisa: 100000, dealPricePaisa: 90000,
        quantityTotal: 4, paymentMode: "token", publish: true,
        termsInclusions: "Massage included", redemptionMethod: "Show code after fee is paid",
      },
    });
    expect(created.status).toBe(201);
    expect(created.json.offer.feeModel).toBe("booking_fee");
    expect(created.json.offer.agreedDiscountBps).toBe(2500);
    expect(created.json.offer.feeOverride).toBe(false);
    const id = created.json.offer.id;

    const del = await req(db, `/api/v1/nexus/offers/${id}`, { method: "DELETE", token: nexus.json.token });
    expect(del.status).toBe(200);
    const listed = await req(db, "/api/v1/nexus/offers", { token: nexus.json.token });
    expect(listed.json.offers.some((o: any) => o.id === id)).toBe(false);
    const row = db.raw.prepare("SELECT deleted_at, fee_model, agreed_discount_bps, fee_override FROM deals WHERE id=?").get(id) as any;
    expect(row.deleted_at).toBeTruthy();
    expect(row.fee_model).toBe("booking_fee");
    expect(row.agreed_discount_bps).toBe(2500);
  });

  it("refuses delete when the offer has a claim and keeps the claim and deal", async () => {
    const db = makeD1();
    const vendor = await vendorLogin(db);
    const customer = await req(db, "/api/v1/auth/customer/login", {
      method: "POST", body: { identifier: "9812345678", password: "demo-customer-password" },
    });
    const claim = await req(db, "/api/v1/claims", {
      method: "POST", token: customer.json.token, body: { dealId: "demo_deal", slotId: "demo_slot_1", partySize: 1 },
    });
    expect(claim.status).toBe(201);
    const claimId = claim.json.claim.id;

    const del = await req(db, "/api/v1/vendor/offers/demo_deal", { method: "DELETE", token: vendor.json.token });
    expect(del.status).toBe(409);
    expect(del.json.message).toMatch(/claim/i);
    expect(del.json.message).toMatch(/Pause/i);

    const still = await req(db, "/api/v1/vendor/offers", { token: vendor.json.token });
    expect(still.json.offers.some((o: any) => o.id === "demo_deal")).toBe(true);
    const claimRow = db.raw.prepare("SELECT id, status, deal_id FROM claims WHERE id=?").get(claimId) as any;
    expect(claimRow.deal_id).toBe("demo_deal");
    const dealRow = db.raw.prepare("SELECT deleted_at FROM deals WHERE id='demo_deal'").get() as any;
    expect(dealRow.deleted_at).toBeNull();
  });

  it("refuses unauthenticated delete and another vendor's offer", async () => {
    const db = makeD1();
    const unauth = await req(db, "/api/v1/vendor/offers/demo_deal", { method: "DELETE" });
    expect(unauth.status).toBe(401);

    const other = await req(db, "/api/v1/vendor/auth/signup", {
      method: "POST",
      body: {
        businessName: "Other Spa", ownerName: "Owner", email: "other-spa@test.local",
        mobile: "9844444444", password: "password123", category: "spa", area: "Patan",
        contractAccepted: true, signerName: "Owner",
      },
    });
    expect(other.status).toBe(201);
    const stolen = await req(db, "/api/v1/vendor/offers/demo_deal", {
      method: "DELETE", token: other.json.token,
    });
    expect(stolen.status).toBe(404);
  });
});
