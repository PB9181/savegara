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

/** Payload shape the Vendor Portal Create offer form actually posts. */
function vendorFormOffer(overrides: Record<string, unknown> = {}) {
  return {
    title: "Last-minute: Test —Post trekking",
    categorySlug: "spa",
    categorySlugs: ["spa", "Beauty"],
    dealType: "last_minute",
    description: "Limited quantity at Thamel Spa and Sauna: test for NPR 3,700 instead of NPR 5,000.",
    normalPricePaisa: 500000,
    dealPricePaisa: 370000,
    quantityTotal: 20,
    paymentMode: "token",
    feeModel: "legacy",
    tokenAmountPaisa: 50000,
    termsInclusions: "First claimed, first served within published quantity/slot capacity.",
    redemptionMethod: "Claim first, then show your Wallet code at the venue to redeem.",
    expiresAt: "2027-06-01T07:03:00.000Z",
    videoUrl: "",
    publish: false,
    deliveryMode: "visit",
    deliveryAreas: "",
    memberPricePaisa: null,
    plusMemberOnly: false,
    plusEarlyAccessMinutes: 0,
    peakPricePaisa: null,
    offPeakPricePaisa: null,
    bookable: false,
    acceptRequired: false,
    photoUrls: [],
    ...overrides,
  };
}

describe("vendor offer create from the portal form", () => {
  it("accepts blank optional prices and expiry sent as null", async () => {
    const db = makeD1();
    db.raw.prepare("DELETE FROM vendor_fee_agreements WHERE vendor_id='demo_vendor'").run();
    const vendor = await req(db, "/api/v1/vendor/auth/login", {
      method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
    });
    const created = await req(db, "/api/v1/vendor/offers", {
      method: "POST", token: vendor.json.token,
      body: vendorFormOffer({ expiresAt: null, tokenAmountPaisa: null, paymentMode: "pay_at_venue" }),
    });
    expect(created.status).toBe(201);
    expect(created.json.offer.title).toBe("Last-minute: Test —Post trekking");
    expect(created.json.offer.memberPricePaisa ?? null).toBeNull();
    expect(created.json.offer.expiresAt ?? null).toBeNull();
  });

  it("saves the filled Create offer form, including a capitalised extra category", async () => {
    const db = makeD1();
    db.raw.prepare("DELETE FROM vendor_fee_agreements WHERE vendor_id='demo_vendor'").run();
    const vendor = await req(db, "/api/v1/vendor/auth/login", {
      method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
    });
    const created = await req(db, "/api/v1/vendor/offers", {
      method: "POST", token: vendor.json.token, body: vendorFormOffer(),
    });
    expect(created.status).toBe(201);
    expect(created.json.offer.dealPricePaisa).toBe(370000);
    expect(created.json.offer.tokenAmountPaisa).toBe(50000);
    const cats = await req(db, `/api/v1/vendor/offers`, { token: vendor.json.token });
    const saved = (cats.json.offers as any[]).find((o) => o.id === created.json.offer.id);
    expect(saved?.categories ?? created.json.offer.categories).toEqual(expect.arrayContaining(["spa", "beauty"]));
  });
});
