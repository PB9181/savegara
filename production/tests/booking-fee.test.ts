import { describe, it, expect, beforeAll } from "vitest";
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
  return { prepare, batch: async (stmts: any[]) => Promise.all(stmts.map((s) => s.run())) } as unknown as D1Database;
}

let DB: D1Database;
beforeAll(() => { DB = makeD1(); });

async function req(path: string, opts: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await app.request(path, {
    method: opts.method ?? "GET",
    headers: {
      "content-type": "application/json",
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB, APP_ENV: "test" });
  return { status: res.status, json: await res.json() as any };
}

describe("booking fee", () => {
  it("locks the fee, hides the code until payment is confirmed, and redeems once", async () => {
    const login = await req("/api/v1/auth/customer/login", {
      method: "POST", body: { identifier: "9812345678", password: "demo-customer-password" },
    });
    expect(login.status).toBe(200);
    const token = login.json.token;

    const deal = await req("/api/v1/deals/demo_fee_deal");
    expect(deal.json.deal.bookingFeePaisa).toBe(10000);
    expect(deal.json.deal.dealPricePaisa).toBe(75000);
    expect(deal.json.deal.customerDiscountPct).toBe(15);

    const claim = await req("/api/v1/claims", {
      method: "POST", token, body: { dealId: "demo_fee_deal", partySize: 1 },
    });
    expect(claim.status).toBe(201);
    expect(claim.json.claim.claimCode).toBeNull();
    expect(claim.json.claim.feeStatus).toBe("awaiting_payment");
    expect(claim.json.claim.bookingFeePaisa).toBe(10000);
    expect(claim.json.claim.balanceDuePaisa).toBe(75000);

    const vendor = await req("/api/v1/vendor/auth/login", {
      method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
    });
    const stored = await req("/api/v1/claims", { token });
    const held = stored.json.claims.find((c: any) => c.dealId === "demo_fee_deal");
    expect(held.claimCode).toBeNull();

    const unpaid = await req("/api/v1/vendor/orders/redeem", {
      method: "POST", token: vendor.json.token, body: { claimCode: "SG-000000" },
    });
    expect(unpaid.status).toBe(404);

    const pay = await req(`/api/v1/claims/${claim.json.claim.id}/booking-fee/pay`, {
      method: "POST", token, body: { provider: "esewa", transactionRef: "ESEWA-DEMO-1" },
    });
    expect(pay.status).toBe(200);
    expect(pay.json.feeStatus).toBe("pending_verification");

    const stillHidden = await req(`/api/v1/claims/${claim.json.claim.id}/booking-fee`, { token });
    expect(stillHidden.json.claim.claimCode).toBeNull();

    const nexus = await req("/api/v1/nexus/auth/login", {
      method: "POST", body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" },
    });
    expect(nexus.status).toBe(200);
    const queue = await req("/api/v1/nexus/booking-fees", { token: nexus.json.token });
    expect(queue.json.pending).toHaveLength(1);
    const verified = await req(`/api/v1/nexus/booking-fees/${queue.json.pending[0].id}/verify`, {
      method: "POST", token: nexus.json.token, body: { approve: true },
    });
    expect(verified.json.feeStatus).toBe("paid");
    expect(verified.json.claimCode).toMatch(/^SG-\d{6}$/);
    expect(verified.json.receiptNumber).toMatch(/^SG-R-/);

    const paid = await req(`/api/v1/claims/${claim.json.claim.id}/booking-fee`, { token });
    expect(paid.json.claim.claimCode).toBe(verified.json.claimCode);
    expect(paid.json.receipt.title).toBe("Booking fee receipt");
    expect(paid.json.receipt.vatPaisa).toBe(0);
    expect(paid.json.receipt.amountPaisa).toBe(10000);

    const redeem = await req("/api/v1/vendor/orders/redeem", {
      method: "POST", token: vendor.json.token, body: { claimCode: verified.json.claimCode },
    });
    expect(redeem.status).toBe(200);
    const again = await req("/api/v1/vendor/orders/redeem", {
      method: "POST", token: vendor.json.token, body: { claimCode: verified.json.claimCode },
    });
    expect(again.status).toBe(409);

    const legacy = await req("/api/v1/claims", {
      method: "POST", token, body: { dealId: "demo_deal", slotId: "demo_slot_1", partySize: 1 },
    });
    expect(legacy.status).toBe(201);
    expect(legacy.json.claim.claimCode).toMatch(/^SG-\d{6}$/);

    const offer = await req("/api/v1/vendor/offers", {
      method: "POST", token: vendor.json.token,
      body: {
        title: "Booking fee facial", normalPricePaisa: 250000, dealPricePaisa: 170000,
        quantityTotal: 4, paymentMode: "pay_at_venue", feeModel: "booking_fee", publish: true,
        termsInclusions: "Facial included", redemptionMethod: "Show code after fee is paid",
      },
    });
    expect(offer.status).toBe(201);
    expect(offer.json.offer.feeModel).toBe("booking_fee");
    expect(offer.json.offer.dealPricePaisa).toBe(187500);
    expect(offer.json.offer.bookingFeePaisa).toBe(25000);
    expect(offer.json.offer.customerDiscountPct).toBe(15);
  });

  it("requires verification before a booking-fee claim and lets admin set a vendor rate", async () => {
    const signup = await req("/api/v1/auth/customer/signup", {
      method: "POST",
      body: { name: "Fee Customer", mobile: "9800000099", email: "fee@example.com", password: "password123", consent: true },
    });
    expect(signup.status).toBe(201);
    const blocked = await req("/api/v1/claims", {
      method: "POST", token: signup.json.token, body: { dealId: "demo_fee_deal" },
    });
    expect(blocked.status).toBe(403);
    // No SMS provider in this environment: the email is what must be verified.
    expect(blocked.json.error).toBe("email_verification_required");

    const nexus = await req("/api/v1/nexus/auth/login", {
      method: "POST", body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" },
    });
    const setRate = await req("/api/v1/nexus/vendors/demo_vendor/commission", {
      method: "PATCH", token: nexus.json.token,
      body: { commissionPercent: 10, agreedDiscountPercent: 25, reason: "Demo booking fee" },
    });
    expect(setRate.status).toBe(200);
    expect(setRate.json.commissionRateBps).toBe(1000);
    expect(setRate.json.agreedDiscountBps).toBe(2500);
  });
});

describe("booking fee receipts and refunds", () => {
  let db: D1Database;
  beforeAll(() => { db = makeD1(); });

  async function call(path: string, opts: { method?: string; body?: unknown; token?: string } = {}) {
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

  async function loginCustomer() {
    const login = await call("/api/v1/auth/customer/login", {
      method: "POST", body: { identifier: "9812345678", password: "demo-customer-password" },
    });
    expect(login.status).toBe(200);
    return login.json.token as string;
  }

  async function payAndConfirm(token: string, dealId: string, txn: string) {
    const claim = await call("/api/v1/claims", {
      method: "POST", token, body: { dealId, partySize: 1 },
    });
    expect(claim.status).toBe(201);
    const pay = await call(`/api/v1/claims/${claim.json.claim.id}/booking-fee/pay`, {
      method: "POST", token, body: { provider: "esewa", transactionRef: txn },
    });
    expect(pay.status).toBe(200);
    const nexus = await call("/api/v1/nexus/auth/login", {
      method: "POST", body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" },
    });
    const queue = await call("/api/v1/nexus/booking-fees", { token: nexus.json.token });
    const pending = queue.json.pending.find((p: any) => p.claimId === claim.json.claim.id);
    expect(pending).toBeTruthy();
    const verified = await call(`/api/v1/nexus/booking-fees/${pending.id}/verify`, {
      method: "POST", token: nexus.json.token, body: { approve: true },
    });
    expect(verified.json.feeStatus).toBe("paid");
    return { claimId: claim.json.claim.id as string, receiptNumber: verified.json.receiptNumber as string,
      claimCode: verified.json.claimCode as string, nexusToken: nexus.json.token as string };
  }

  it("lets a customer list own receipts and hides another customer's receipt", async () => {
    const token = await loginCustomer();
    const empty = await call("/api/v1/receipts", { token });
    expect(empty.status).toBe(200);
    expect(empty.json.receipts).toEqual([]);

    const paid = await payAndConfirm(token, "demo_fee_deal", "ESEWA-RCPT-1");
    const list = await call("/api/v1/receipts", { token });
    expect(list.json.receipts).toHaveLength(1);
    expect(list.json.receipts[0].receiptNumber).toBe(paid.receiptNumber);
    expect(list.json.receipts[0].amountPaisa).toBe(10000);
    expect(list.json.receipts[0].dealTitle).toMatch(/Booking-fee massage/);
    expect(list.json.receipts[0].vendorName).toBeTruthy();
    expect(list.json.receipts[0].provider).toBe("esewa");
    expect(list.json.receipts[0].transactionRef).toBe("ESEWA-RCPT-1");
    expect(list.json.receipts[0].feeStatus).toBe("paid");

    const detail = await call(`/api/v1/receipts/${paid.receiptNumber}`, { token });
    expect(detail.status).toBe(200);
    expect(detail.json.receipt.title).toBe("Booking fee receipt");
    expect(detail.json.receipt.vatPaisa).toBe(0);

    const other = await call("/api/v1/auth/customer/signup", {
      method: "POST",
      body: { name: "Other Customer", mobile: "9800000088", email: "other-receipt@example.com", password: "password123", consent: true },
    });
    expect(other.status).toBe(201);
    const otherList = await call("/api/v1/receipts", { token: other.json.token });
    expect(otherList.json.receipts).toEqual([]);
    const stolen = await call(`/api/v1/receipts/${paid.receiptNumber}`, { token: other.json.token });
    expect(stolen.status).toBe(404);

    const vendor = await call("/api/v1/vendor/auth/login", {
      method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
    });
    const redeem = await call("/api/v1/vendor/orders/redeem", {
      method: "POST", token: vendor.json.token, body: { claimCode: paid.claimCode },
    });
    expect(redeem.status).toBe(200);
    const afterRedeem = await call("/api/v1/receipts", { token });
    expect(afterRedeem.json.receipts).toHaveLength(1);
    expect(afterRedeem.json.receipts[0].receiptNumber).toBe(paid.receiptNumber);
    expect(afterRedeem.json.receipts[0].claimStatus).toBe("redeemed");
  });

  it("queues a booking-fee refund on paid cancel and marks fee_status refunded", async () => {
    const token = await loginCustomer();
    const unpaid = await call("/api/v1/claims", {
      method: "POST", token, body: { dealId: "demo_fee_deal", partySize: 1 },
    });
    expect(unpaid.status).toBe(201);
    const unpaidCancel = await call(`/api/v1/claims/${unpaid.json.claim.id}/cancel`, {
      method: "POST", token, body: { reason: "Changed plans" },
    });
    expect(unpaidCancel.json.refund.status).toBe("none");

    const paid = await payAndConfirm(token, "demo_fee_deal", "ESEWA-RCPT-2");
    const cancel = await call(`/api/v1/claims/${paid.claimId}/cancel`, {
      method: "POST", token, body: { reason: "Cannot visit" },
    });
    expect(cancel.json.refund.status).toBe("refund_due");
    expect(cancel.json.refund.amountPaisa).toBe(10000);
    expect(cancel.json.refund.note).toMatch(/manual until merchant refunds are connected/);

    const receipts = await call("/api/v1/receipts", { token });
    const cancelled = receipts.json.receipts.find((r: any) => r.receiptNumber === paid.receiptNumber);
    expect(cancelled.feeStatus).toBe("refund_due");
    expect(cancelled.refundStatus).toBe("refund_due");
    expect(cancelled.claimStatus).toBe("cancelled");

    const queue = await call("/api/v1/nexus/refunds", { token: paid.nexusToken });
    const row = queue.json.refunds.find((r: any) => r.id === paid.claimId);
    expect(row).toBeTruthy();
    expect(row.kind).toBe("booking_fee");
    expect(row.amountPaisa).toBe(10000);
    expect(row.receiptNumber).toBe(paid.receiptNumber);
    expect(row.provider).toBe("esewa");
    expect(row.transactionRef).toBe("ESEWA-RCPT-2");
    expect(row.customerName).toBeTruthy();
    expect(row.dealTitle).toMatch(/Booking-fee massage/);

    const marked = await call(`/api/v1/nexus/refunds/${paid.claimId}/mark-refunded`, {
      method: "POST", token: paid.nexusToken,
      body: { method: "eSewa", reference: "ESEWA-REFUND-2", confirmSent: true },
    });
    expect(marked.status).toBe(200);
    expect(marked.json.payoutStatus).toBe("refunded");
    expect(marked.json.feeStatus).toBe("refunded");

    const after = await call(`/api/v1/receipts/${paid.receiptNumber}`, { token });
    expect(after.json.receipt.feeStatus).toBe("refunded");
    expect(after.json.receipt.refundStatus).toBe("refunded");
    expect(after.json.receipt.refundReference).toBe("ESEWA-REFUND-2");
  });

  it("queues refund_due when a vendor declines a paid booking-fee claim", async () => {
    const vendor = await call("/api/v1/vendor/auth/login", {
      method: "POST", body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" },
    });
    const offer = await call("/api/v1/vendor/offers", {
      method: "POST", token: vendor.json.token,
      body: {
        title: "Accept-required booking fee facial", normalPricePaisa: 250000, dealPricePaisa: 187500,
        quantityTotal: 4, paymentMode: "pay_at_venue", feeModel: "booking_fee", publish: true,
        acceptRequired: true, termsInclusions: "Facial included",
        redemptionMethod: "Show code after fee is paid",
      },
    });
    expect(offer.status).toBe(201);
    const token = await loginCustomer();
    const paid = await payAndConfirm(token, offer.json.offer.id, "ESEWA-RCPT-3");
    const decline = await call(`/api/v1/vendor/orders/${paid.claimId}/decline`, {
      method: "POST", token: vendor.json.token, body: { reason: "Fully booked today" },
    });
    expect(decline.status).toBe(200);
    expect(decline.json.claim.payoutStatus).toBe("refund_due");

    const receipt = await call(`/api/v1/receipts/${paid.receiptNumber}`, { token });
    expect(receipt.json.receipt.feeStatus).toBe("refund_due");
    expect(receipt.json.receipt.refundStatus).toBe("refund_due");
    expect(receipt.json.receipt.claimStatus).toBe("cancelled");

    const queue = await call("/api/v1/nexus/refunds", { token: paid.nexusToken });
    const row = queue.json.refunds.find((r: any) => r.id === paid.claimId);
    expect(row.kind).toBe("booking_fee");
    expect(row.amountPaisa).toBe(25000);
    expect(row.receiptNumber).toBe(paid.receiptNumber);
  });
});
