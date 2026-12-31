/**
 * Customer-paid booking fee for Nepal.
 * SaveGara holds only its commission, taken as a slice of the vendor's
 * agreed customer discount. The customer pays the venue price to the
 * vendor at the premises. Existing claims keep fee_status "none".
 *
 * Example: agreed discount 25%, commission 10%, customer discount 15%.
 * Normal NPR 1,000 → fee NPR 100, venue NPR 750, customer total NPR 850.
 */
import type { Hono } from "hono";
import { z } from "zod";
import { all, first, run, notify, activity, newId, nowIso, type Env } from "./lib";
import { requireKind } from "./auth";
import { pdfResponse } from "./pdf";

export const FLAT_COMMISSION_BPS = 1000;
export const FALLBACK_AGREED_DISCOUNT_BPS = 2500;
export const FLAT_COMMISSION_DISCOUNT_RULE =
  "Keep a vendor’s current agreed discount when it is above 10%. If the agreed discount is missing or not above 10%, set it to 25% so the customer still gets a discount. Commission cannot exceed the agreed discount.";
export const LEGACY_PAUSE_REASON =
  "Paused: legacy deal kept because it has claims, receipts, or payments. Booking history was not changed.";

const FEE_HOLD_MS = 30 * 60_000;
const PROVIDERS = ["esewa", "khalti", "fonepay", "bank"] as const;

/** Legacy booking-fee deals without an agreed discount still use deal price × rate. */
export function bookingFeePaisa(dealPricePaisa: number, partySize: number, rateBps: number): number {
  return Math.round((dealPricePaisa * partySize * rateBps) / 10_000);
}

export function bookingFeeFromNormalPaisa(normalPaisa: number, partySize: number, commissionBps: number): number {
  return Math.round((normalPaisa * partySize * commissionBps) / 10_000);
}

export function venuePriceFromNormalPaisa(normalPaisa: number, agreedDiscountBps: number): number {
  return Math.round((normalPaisa * (10_000 - agreedDiscountBps)) / 10_000);
}

export function customerDiscountBps(agreedDiscountBps: number, commissionBps: number): number {
  return agreedDiscountBps - commissionBps;
}

export function percentToBps(percent: number): number {
  return Math.round(percent * 100);
}

/** Keep agreed discount only when it is above the flat 10% commission. */
export function nextAgreedDiscountBps(current: number | null | undefined): number {
  if (typeof current === "number" && Number.isInteger(current) && current > FLAT_COMMISSION_BPS)
    return current;
  return FALLBACK_AGREED_DISCOUNT_BPS;
}

export function feeSplitError(agreedDiscountBps: number | null | undefined, commissionBps: number | null | undefined): string | null {
  if (agreedDiscountBps == null || commissionBps == null)
    return "Set both the agreed customer discount and the SaveGara commission.";
  if (!Number.isInteger(agreedDiscountBps) || agreedDiscountBps <= 0 || agreedDiscountBps >= 10_000)
    return "Agreed customer discount must be between 0.5 and 99.5 percent.";
  if (!Number.isInteger(commissionBps) || commissionBps < 0 || commissionBps > 5000)
    return "SaveGara commission must be between 0 and 50 percent.";
  if (commissionBps > agreedDiscountBps)
    return "SaveGara commission cannot be greater than the agreed customer discount.";
  return null;
}

export function dealUsesSplit(deal: { fee_model?: string | null; agreed_discount_bps?: number | null }): boolean {
  return deal.fee_model === "booking_fee" && deal.agreed_discount_bps != null;
}

export function lockedDealFeePaisa(deal: {
  fee_model?: string | null;
  agreed_discount_bps?: number | null;
  normal_price_paisa?: number | null;
  deal_price_paisa?: number | null;
  commission_rate_bps?: number | null;
  vendor_commission_rate_bps?: number | null;
}, partySize = 1): number {
  const rate = deal.commission_rate_bps ?? deal.vendor_commission_rate_bps ?? 0;
  if (dealUsesSplit(deal))
    return bookingFeeFromNormalPaisa(deal.normal_price_paisa ?? 0, partySize, rate);
  return bookingFeePaisa(deal.deal_price_paisa ?? 0, partySize, rate);
}

export function feeCodeVisible(claim: { fee_status?: string | null }): boolean {
  const status = claim.fee_status ?? "none";
  return status === "none" || status === "paid";
}

export async function latestFeeAgreement(db: D1Database, vendorId: string) {
  return first<any>(db,
    `SELECT * FROM vendor_fee_agreements WHERE vendor_id=? ORDER BY accepted_at DESC LIMIT 1`,
    vendorId).catch(() => null);
}

export async function vendorFeeReady(db: D1Database, vendorId: string) {
  const vendor = await first<any>(db, "SELECT commission_rate_bps, agreed_discount_bps FROM vendors WHERE id=?", vendorId);
  const rate = vendor?.commission_rate_bps;
  const agreed = vendor?.agreed_discount_bps;
  const agreement = await latestFeeAgreement(db, vendorId);
  const splitOk = feeSplitError(
    typeof agreed === "number" ? agreed : null,
    typeof rate === "number" ? rate : null,
  ) == null;
  return {
    commissionRateBps: typeof rate === "number" ? rate : null,
    agreedDiscountBps: typeof agreed === "number" ? agreed : null,
    accepted: splitOk && !!agreement
      && agreement.commission_rate_bps === rate
      && agreement.agreed_discount_bps === agreed,
    agreement,
  };
}

export async function applyVendorFeeSplit(db: D1Database, vendorId: string, normalPaisa: number) {
  const ready = await vendorFeeReady(db, vendorId);
  if (!ready.accepted || ready.commissionRateBps == null || ready.agreedDiscountBps == null)
    return null;
  const dealPricePaisa = venuePriceFromNormalPaisa(normalPaisa, ready.agreedDiscountBps);
  if (dealPricePaisa <= 0 || dealPricePaisa >= normalPaisa)
    throw new Error("Agreed discount must leave a venue price below the normal price.");
  return {
    dealPricePaisa,
    commissionRateBps: ready.commissionRateBps,
    agreedDiscountBps: ready.agreedDiscountBps,
    customerDiscountBps: customerDiscountBps(ready.agreedDiscountBps, ready.commissionRateBps),
    bookingFeePaisa: bookingFeeFromNormalPaisa(normalPaisa, 1, ready.commissionRateBps),
  };
}

export async function expireUnpaidFeeHolds(db: D1Database) {
  const now = nowIso();
  const stale = await all<any>(db,
    `SELECT id, deal_id, party_size, slot_id FROM claims
     WHERE fee_status IN ('awaiting_payment','rejected')
       AND fee_hold_expires_at IS NOT NULL AND fee_hold_expires_at < ?
       AND status IN ('pending_acceptance','issued')`, now).catch(() => []);
  for (const claim of stale) {
    const upd = await run(db,
      `UPDATE claims SET status='expired', fee_status='none', updated_at=?
       WHERE id=? AND fee_status IN ('awaiting_payment','rejected') AND status IN ('pending_acceptance','issued')`,
      now, claim.id);
    if (!upd?.meta?.changes) continue;
    await run(db, "UPDATE deals SET quantity_claimed=MAX(0, quantity_claimed-?), updated_at=? WHERE id=?",
      claim.party_size, now, claim.deal_id);
    if (claim.slot_id)
      await run(db, "UPDATE deal_slots SET booked=MAX(0, booked-?), updated_at=? WHERE id=?",
        claim.party_size, now, claim.slot_id);
  }
  return stale.length;
}

async function companyPay(db: D1Database) {
  const row = await first<any>(db, "SELECT value_json FROM site_settings WHERE key='company_profile'").catch(() => null);
  let profile: any = {};
  try { profile = row?.value_json ? JSON.parse(row.value_json) : {}; } catch { profile = {}; }
  return {
    vatRegistered: profile.vatRegistered === true,
    details: {
      esewa: profile.esewa || null,
      khalti: profile.khalti || null,
      fonepay: profile.fonepay || null,
      bankName: profile.bankName || null,
      accountName: profile.accountName || null,
      accountNumber: profile.accountNumber || null,
      instructions: profile.paymentInstructions || null,
    },
  };
}

export async function lockBookingFee(db: D1Database, claimId: string, deal: any, partySize: number) {
  const vendor = await first<any>(db, "SELECT commission_rate_bps, agreed_discount_bps FROM vendors WHERE id=?", deal.vendor_id);
  const rate = deal.commission_rate_bps ?? vendor?.commission_rate_bps;
  if (!Number.isInteger(rate) || rate < 0 || rate > 5000)
    throw new Error("This vendor has no booking-fee rate yet.");
  const agreed = deal.agreed_discount_bps ?? vendor?.agreed_discount_bps;
  if (deal.agreed_discount_bps != null || (deal.fee_model === "booking_fee" && agreed != null && deal.normal_price_paisa)) {
    const splitErr = feeSplitError(agreed, rate);
    if (splitErr) throw new Error(splitErr);
  }
  const fee = (deal.agreed_discount_bps != null)
    ? bookingFeeFromNormalPaisa(deal.normal_price_paisa, partySize, rate)
    : bookingFeePaisa(deal.deal_price_paisa, partySize, rate);
  const holdUntil = new Date(Date.now() + FEE_HOLD_MS).toISOString();
  await run(db,
    `UPDATE claims SET fee_status='awaiting_payment', booking_fee_paisa=?, fee_rate_bps=?,
       commission_paisa=?, vendor_payable_paisa=0, amount_paid_paisa=0,
       balance_due_paisa=?, fee_hold_expires_at=?, updated_at=?
     WHERE id=?`,
    fee, rate, fee, deal.deal_price_paisa * partySize, holdUntil, nowIso(), claimId);
  return { fee, rate, holdUntil };
}

export async function reserveDealQuantity(db: D1Database, dealId: string, partySize: number) {
  const upd = await run(db,
    `UPDATE deals SET quantity_claimed = quantity_claimed + ?, updated_at = ?
     WHERE id = ? AND (quantity_total IS NULL OR quantity_claimed + ? <= quantity_total)`,
    partySize, nowIso(), dealId, partySize);
  return !!upd?.meta?.changes;
}

async function nextReceiptNumber(db: D1Database) {
  const day = nowIso().slice(0, 10).replaceAll("-", "");
  const row = await first<any>(db,
    "SELECT COUNT(*) n FROM booking_receipts WHERE receipt_number LIKE ?", `SG-R-${day}-%`);
  return `SG-R-${day}-${String((row?.n ?? 0) + 1).padStart(4, "0")}`;
}

export async function confirmBookingFee(db: D1Database, paymentId: string, actorId: string) {
  const payment = await first<any>(db, "SELECT * FROM payments WHERE id=?", paymentId);
  if (!payment?.claim_id) return { error: "not_found" as const };
  const claim = await first<any>(db, "SELECT * FROM claims WHERE id=?", payment.claim_id);
  if (!claim) return { error: "not_found" as const };
  if (claim.fee_status === "paid") return { ok: true as const, claim, already: true };
  if (!["awaiting_payment", "pending_verification", "rejected"].includes(claim.fee_status))
    return { error: "conflict" as const, message: `Fee is ${claim.fee_status}` };
  if (payment.amount_paisa !== claim.booking_fee_paisa)
    return { error: "conflict" as const, message: "Payment amount does not match the locked booking fee" };
  const company = await companyPay(db);
  const vat = company.vatRegistered ? Math.round(claim.booking_fee_paisa * 13 / 113) : 0;
  const receiptNumber = claim.receipt_number || await nextReceiptNumber(db);
  const now = nowIso();
  const paid = await run(db,
    `UPDATE claims SET fee_status='paid', amount_paid_paisa=?, fee_paid_at=?, receipt_number=?,
       fee_hold_expires_at=NULL, updated_at=?
     WHERE id=? AND fee_status IN ('awaiting_payment','pending_verification','rejected')`,
    claim.booking_fee_paisa, now, receiptNumber, now, claim.id);
  if (!paid?.meta?.changes) return { error: "conflict" as const, message: "Fee was already confirmed" };
  await run(db,
    `UPDATE payments SET status='verified', verified_by=?, verified_at=?, updated_at=? WHERE id=?`,
    actorId, now, now, payment.id);
  await run(db,
    `INSERT INTO booking_receipts
      (id, receipt_number, claim_id, user_id, vendor_id, amount_paisa, vat_paisa, provider, transaction_ref, title, issued_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId("rcpt"), receiptNumber, claim.id, claim.user_id, claim.vendor_id,
    claim.booking_fee_paisa, vat, payment.provider, payment.transaction_ref,
    company.vatRegistered ? "Tax Invoice" : "Booking fee receipt", now);
  await notify(db, "customer", claim.user_id, "booking_fee_paid", "Booking fee confirmed",
    `Your code ${claim.claim_code} is ready. Receipt ${receiptNumber}. Pay the venue separately.`,
    "claim", claim.id);
  await notify(db, "vendor", claim.vendor_id, "claim_new", "Paid booking ready",
    `A customer paid the SaveGara booking fee. Code ${claim.claim_code}. Collect the deal price at the venue.`,
    "claim", claim.id);
  return { ok: true as const, claim: { ...claim, fee_status: "paid", receipt_number: receiptNumber }, receiptNumber };
}

function mapFeeClaim(claim: any) {
  const visible = feeCodeVisible(claim);
  return {
    id: claim.id,
    feeStatus: claim.fee_status ?? "none",
    bookingFeePaisa: claim.booking_fee_paisa ?? 0,
    feeRateBps: claim.fee_rate_bps ?? null,
    receiptNumber: claim.receipt_number ?? null,
    feeHoldExpiresAt: claim.fee_hold_expires_at ?? null,
    claimCode: visible ? claim.claim_code : null,
    balanceDuePaisa: claim.balance_due_paisa,
  };
}

export function receiptRefundStatus(row: { fee_status?: string | null; payout_status?: string | null }) {
  if (row.fee_status === "refunded" || row.payout_status === "refunded") return "refunded";
  if (row.fee_status === "refund_due" || row.payout_status === "refund_due") return "refund_due";
  return null;
}

export function isBookingFeeRefund(claim: { fee_status?: string | null; receipt_number?: string | null; booking_fee_paisa?: number | null }) {
  return claim.fee_status === "refund_due" || claim.fee_status === "refunded"
    || (!!claim.receipt_number && (claim.booking_fee_paisa ?? 0) > 0);
}

export function bookingFeeRefundPaisa(claim: { booking_fee_paisa?: number | null; amount_paid_paisa?: number | null }) {
  return claim.booking_fee_paisa || claim.amount_paid_paisa || 0;
}

function csvCell(v: unknown) {
  let text = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function csvResponse(filename: string, headers: string[], rows: unknown[][]) {
  const csv = [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  return new Response(csv, { headers: {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="${filename}"`,
    "cache-control": "private, no-store",
  } });
}

async function dealHistoryCounts(db: D1Database, dealId: string) {
  const claims = await first<{ n: number }>(db, "SELECT COUNT(*) n FROM claims WHERE deal_id=?", dealId);
  const receipts = await first<{ n: number }>(db,
    `SELECT COUNT(*) n FROM booking_receipts r JOIN claims cl ON cl.id=r.claim_id WHERE cl.deal_id=?`, dealId)
    .catch(() => ({ n: 0 }));
  const payments = await first<{ n: number }>(db,
    `SELECT COUNT(*) n FROM payments p JOIN claims cl ON cl.id=p.claim_id WHERE cl.deal_id=?`, dealId)
    .catch(() => ({ n: 0 }));
  return {
    claims: Number(claims?.n ?? 0),
    receipts: Number(receipts?.n ?? 0),
    payments: Number(payments?.n ?? 0),
  };
}

function dealHasHistory(counts: { claims: number; receipts: number; payments: number }) {
  return counts.claims > 0 || counts.receipts > 0 || counts.payments > 0;
}

const LEDGER_SELECT = `SELECT r.issued_at, r.receipt_number, r.amount_paisa, r.vat_paisa, r.provider, r.transaction_ref,
       v.business_name AS vendor_name, u.name AS customer_name, d.title AS deal_title,
       cl.fee_status, cl.payout_status, cl.id AS claim_id
     FROM booking_receipts r
     JOIN claims cl ON cl.id = r.claim_id
     JOIN deals d ON d.id = cl.deal_id
     JOIN vendors v ON v.id = r.vendor_id
     JOIN users u ON u.id = r.user_id`;

function mapLedgerRow(row: any) {
  const refundStatus = receiptRefundStatus(row);
  return {
    date: String(row.issued_at ?? "").slice(0, 10),
    issuedAt: row.issued_at,
    receiptNumber: row.receipt_number,
    vendorName: row.vendor_name,
    customerName: row.customer_name,
    dealTitle: row.deal_title,
    feePaisa: row.amount_paisa ?? 0,
    vatPaisa: row.vat_paisa ?? 0,
    provider: row.provider ?? null,
    transactionRef: row.transaction_ref ?? null,
    refundStatus,
    claimId: row.claim_id,
  };
}

async function loadBookingFeeLedger(db: D1Database) {
  const rows = await all<any>(db, `${LEDGER_SELECT} ORDER BY r.issued_at DESC, r.receipt_number DESC LIMIT 5000`);
  const entries = rows.map(mapLedgerRow);
  const dailyMap = new Map<string, { date: string; confirmedFeePaisa: number; refundsDuePaisa: number; refundsRecordedPaisa: number; confirmedCount: number; refundsDueCount: number; refundsRecordedCount: number }>();
  const totals = { confirmedFeePaisa: 0, refundsDuePaisa: 0, refundsRecordedPaisa: 0, confirmedCount: 0, refundsDueCount: 0, refundsRecordedCount: 0 };
  for (const entry of entries) {
    const day = entry.date || "unknown";
    const bucket = dailyMap.get(day) ?? {
      date: day, confirmedFeePaisa: 0, refundsDuePaisa: 0, refundsRecordedPaisa: 0,
      confirmedCount: 0, refundsDueCount: 0, refundsRecordedCount: 0,
    };
    bucket.confirmedFeePaisa += entry.feePaisa;
    bucket.confirmedCount += 1;
    totals.confirmedFeePaisa += entry.feePaisa;
    totals.confirmedCount += 1;
    if (entry.refundStatus === "refund_due") {
      bucket.refundsDuePaisa += entry.feePaisa;
      bucket.refundsDueCount += 1;
      totals.refundsDuePaisa += entry.feePaisa;
      totals.refundsDueCount += 1;
    } else if (entry.refundStatus === "refunded") {
      bucket.refundsRecordedPaisa += entry.feePaisa;
      bucket.refundsRecordedCount += 1;
      totals.refundsRecordedPaisa += entry.feePaisa;
      totals.refundsRecordedCount += 1;
    }
    dailyMap.set(day, bucket);
  }
  const daily = [...dailyMap.values()].sort((a, b) => b.date.localeCompare(a.date));
  return { entries, daily, totals };
}

function mapReceipt(row: any) {
  const refundStatus = receiptRefundStatus(row);
  return {
    receiptNumber: row.receipt_number,
    title: row.title,
    issuedAt: row.issued_at,
    dealTitle: row.deal_title,
    vendorName: row.vendor_name,
    amountPaisa: row.amount_paisa,
    vatPaisa: row.vat_paisa ?? 0,
    provider: row.provider ?? null,
    transactionRef: row.transaction_ref ?? null,
    claimId: row.claim_id,
    claimStatus: row.claim_status,
    feeStatus: row.fee_status ?? "none",
    refundStatus,
    refundMethod: row.refund_method ?? null,
    refundReference: row.refund_reference ?? null,
    venueDuePaisa: row.balance_due_paisa ?? null,
    note: "This receipt is for the SaveGara booking fee only. The deal price is paid to the vendor at the venue.",
  };
}

const RECEIPT_SELECT = `SELECT r.*, cl.status AS claim_status, cl.fee_status, cl.payout_status,
       cl.booking_fee_paisa, cl.balance_due_paisa, d.title AS deal_title,
       v.business_name AS vendor_name,
       (SELECT method FROM payout_ledger WHERE claim_id=r.claim_id AND entry_kind='refunded'
         ORDER BY created_at DESC LIMIT 1) AS refund_method,
       (SELECT reference FROM payout_ledger WHERE claim_id=r.claim_id AND entry_kind='refunded'
         ORDER BY created_at DESC LIMIT 1) AS refund_reference
     FROM booking_receipts r
     JOIN claims cl ON cl.id = r.claim_id
     JOIN deals d ON d.id = cl.deal_id
     JOIN vendors v ON v.id = r.vendor_id`;

export function registerBookingFeeRoutes(app: Hono<{ Bindings: Env; Variables: { session?: any } }>) {
  app.get("/api/v1/claims/:id/booking-fee", requireKind("customer"), async (c) => {
    await expireUnpaidFeeHolds(c.env.DB);
    const claim = await first<any>(c.env.DB,
      "SELECT * FROM claims WHERE id=? AND user_id=?", c.req.param("id"), c.get("session")!.userId);
    if (!claim) return c.json({ error: "not_found", message: "Booking not found" }, 404);
    const company = await companyPay(c.env.DB);
    const receipt = claim.receipt_number
      ? await first<any>(c.env.DB, "SELECT * FROM booking_receipts WHERE claim_id=?", claim.id)
      : null;
    return c.json({
      claim: mapFeeClaim(claim),
      payment: {
        methods: PROVIDERS,
        details: company.details,
        note: "Pay only the SaveGara booking fee. Pay the deal price to the venue. The claim code appears after the fee is confirmed.",
        automaticCheckout: false,
      },
      receipt: receipt ? {
        receiptNumber: receipt.receipt_number, title: receipt.title,
        amountPaisa: receipt.amount_paisa, vatPaisa: receipt.vat_paisa,
        provider: receipt.provider, transactionRef: receipt.transaction_ref, issuedAt: receipt.issued_at,
      } : null,
    });
  });

  app.post("/api/v1/claims/:id/booking-fee/pay", requireKind("customer"), async (c) => {
    await expireUnpaidFeeHolds(c.env.DB);
    const parsed = z.object({
      provider: z.enum(PROVIDERS),
      transactionRef: z.string().trim().min(4).max(80),
    }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "validation", message: "Choose a payment method and enter the transaction ID" }, 422);
    const userId = c.get("session")!.userId!;
    const user = await first<any>(c.env.DB, "SELECT mobile_verified_at FROM users WHERE id=?", userId);
    if (!user?.mobile_verified_at)
      return c.json({ error: "verification_required", message: "Verify your mobile with OTP before paying the booking fee" }, 403);
    const claim = await first<any>(c.env.DB, "SELECT * FROM claims WHERE id=? AND user_id=?", c.req.param("id"), userId);
    if (!claim) return c.json({ error: "not_found", message: "Booking not found" }, 404);
    if (claim.fee_status === "paid") return c.json({ error: "conflict", message: "Booking fee already paid" }, 409);
    if (!["awaiting_payment", "rejected"].includes(claim.fee_status) || !["pending_acceptance", "issued"].includes(claim.status))
      return c.json({ error: "conflict", message: "This booking is not waiting for a fee payment" }, 409);
    const dup = await first<any>(c.env.DB,
      "SELECT id FROM payments WHERE transaction_ref=? AND status IN ('pending_verification','verified')",
      parsed.data.transactionRef);
    if (dup) return c.json({ error: "conflict", message: "This transaction ID was already submitted" }, 409);
    const now = nowIso();
    const paymentId = newId("paym");
    await run(c.env.DB,
      `INSERT INTO payments (id, user_id, claim_id, provider, amount_paisa, transaction_ref, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending_verification', ?, ?)`,
      paymentId, userId, claim.id, parsed.data.provider, claim.booking_fee_paisa, parsed.data.transactionRef, now, now);
    await run(c.env.DB,
      "UPDATE claims SET fee_status='pending_verification', updated_at=? WHERE id=?", now, claim.id);
    await notify(c.env.DB, "nexus", "nexus", "booking_fee_pending", "Booking fee to verify",
      `${parsed.data.provider} · ${parsed.data.transactionRef} · NPR ${Math.round(claim.booking_fee_paisa / 100)}`,
      "claim", claim.id);
    await activity(c.env.DB, "customer", userId, "booking_fee_submitted", "claim", claim.id,
      `Submitted ${parsed.data.provider} ${parsed.data.transactionRef}`);
    return c.json({
      ok: true,
      feeStatus: "pending_verification",
      message: "Payment submitted. Your claim code and receipt appear after SaveGara confirms it. Merchant checkout is not connected yet, so confirmation is by transaction ID.",
    });
  });

  app.get("/api/v1/nexus/booking-fees", requireKind("nexus"), async (c) => {
    await expireUnpaidFeeHolds(c.env.DB);
    const pending = await all<any>(c.env.DB,
      `SELECT p.id, p.provider, p.amount_paisa, p.transaction_ref, p.created_at,
              cl.id AS claim_id, cl.claim_code, cl.booking_fee_paisa, cl.fee_rate_bps, cl.fee_status,
              u.name AS customer_name, u.mobile, d.title AS deal_title, v.business_name AS vendor_name
       FROM payments p
       JOIN claims cl ON cl.id = p.claim_id
       JOIN users u ON u.id = cl.user_id
       JOIN deals d ON d.id = cl.deal_id
       JOIN vendors v ON v.id = cl.vendor_id
       WHERE p.status='pending_verification' AND cl.fee_status='pending_verification'
       ORDER BY p.created_at ASC LIMIT 100`);
    const paid = await first<any>(c.env.DB,
      `SELECT COUNT(*) n, COALESCE(SUM(booking_fee_paisa),0) fee
       FROM claims WHERE fee_status='paid'`);
    const redeemed = await first<any>(c.env.DB,
      `SELECT COUNT(*) n FROM claims WHERE fee_status='paid' AND status='redeemed'`);
    return c.json({
      pending: pending.map((r) => ({
        id: r.id, claimId: r.claim_id, claimCode: r.claim_code, customerName: r.customer_name,
        mobile: r.mobile, dealTitle: r.deal_title, vendorName: r.vendor_name,
        provider: r.provider, transactionRef: r.transaction_ref,
        amountPaisa: r.amount_paisa, feeRateBps: r.fee_rate_bps, createdAt: r.created_at,
      })),
      summary: { paidCount: paid?.n ?? 0, feeIncomePaisa: paid?.fee ?? 0, redeemedCount: redeemed?.n ?? 0 },
      note: "SaveGara books only the booking fee. The venue price is paid to the vendor and is not a SaveGara payout.",
    });
  });

  app.post("/api/v1/nexus/booking-fees/:id/verify", requireKind("nexus"), async (c) => {
    const parsed = z.object({ approve: z.boolean() }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "validation", message: "approve true or false" }, 422);
    const payment = await first<any>(c.env.DB, "SELECT * FROM payments WHERE id=?", c.req.param("id"));
    if (!payment?.claim_id) return c.json({ error: "not_found", message: "Payment not found" }, 404);
    const actor = c.get("session")!.nexusUserId ?? "nexus";
    if (!parsed.data.approve) {
      const now = nowIso();
      await run(c.env.DB, "UPDATE payments SET status='rejected', verified_by=?, verified_at=?, updated_at=? WHERE id=? AND status='pending_verification'",
        actor, now, now, payment.id);
      await run(c.env.DB, "UPDATE claims SET fee_status='rejected', updated_at=? WHERE id=? AND fee_status='pending_verification'",
        now, payment.claim_id);
      const claim = await first<any>(c.env.DB, "SELECT user_id FROM claims WHERE id=?", payment.claim_id);
      if (claim) await notify(c.env.DB, "customer", claim.user_id, "booking_fee_rejected", "Booking fee not confirmed",
        "Check the transaction ID and submit the payment again. No fee was kept and no claim code was issued.",
        "claim", payment.claim_id);
      return c.json({ ok: true, feeStatus: "rejected" });
    }
    const result = await confirmBookingFee(c.env.DB, payment.id, actor);
    if ("error" in result && result.error)
      return c.json({ error: result.error, message: "message" in result ? result.message : "Could not confirm fee" }, result.error === "not_found" ? 404 : 409);
    await activity(c.env.DB, "nexus", actor, "booking_fee_verified", "claim", payment.claim_id,
      `Confirmed booking fee payment ${payment.transaction_ref}`);
    return c.json({ ok: true, feeStatus: "paid", receiptNumber: result.receiptNumber, claimCode: result.claim.claim_code });
  });

  app.patch("/api/v1/nexus/vendors/:id/commission", requireKind("nexus"), async (c) => {
    const parsed = z.object({
      commissionPercent: z.number().min(0).max(50),
      agreedDiscountPercent: z.number().min(0.5).max(99.5).optional(),
      reason: z.string().trim().min(3).max(300),
    }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "validation", message: "Enter a commission from 0 to 50 percent, an agreed discount, and a reason" }, 422);
    const vendorId = c.req.param("id")!;
    const vendor = await first<any>(c.env.DB,
      "SELECT id, business_name, commission_rate_bps, agreed_discount_bps FROM vendors WHERE id=? AND deleted_at IS NULL", vendorId);
    if (!vendor) return c.json({ error: "not_found" }, 404);
    const commissionBps = percentToBps(parsed.data.commissionPercent);
    const agreedBps = parsed.data.agreedDiscountPercent != null
      ? percentToBps(parsed.data.agreedDiscountPercent)
      : vendor.agreed_discount_bps;
    const splitErr = feeSplitError(agreedBps, commissionBps);
    if (splitErr) return c.json({ error: "validation", message: splitErr }, 422);
    await run(c.env.DB, "UPDATE vendors SET commission_rate_bps=?, agreed_discount_bps=?, updated_at=? WHERE id=?",
      commissionBps, agreedBps, nowIso(), vendorId);
    const customerPct = (agreedBps - commissionBps) / 100;
    await notify(c.env.DB, "vendor", vendorId, "commission_changed", "Booking fee split updated",
      `SaveGara set your agreed customer discount to ${agreedBps / 100}% and commission to ${commissionBps / 100}%. Customers keep ${customerPct}%. Accept the current pair in Sales before new booking-fee deals go live. Existing claims keep their locked fee.`,
      "vendor", vendorId);
    await activity(c.env.DB, "nexus", c.get("session")!.nexusUserId ?? "nexus", "commission_changed", "vendor", vendorId,
      `discount ${agreedBps / 100}% · commission ${commissionBps / 100}% — ${parsed.data.reason}`);
    return c.json({
      ok: true, commissionRateBps: commissionBps, agreedDiscountBps: agreedBps,
      customerDiscountBps: agreedBps - commissionBps, needsVendorAcceptance: true,
    });
  });

  app.patch("/api/v1/nexus/offers/:id/fee-split", requireKind("nexus"), async (c) => {
    const parsed = z.object({
      commissionPercent: z.number().min(0).max(50),
      agreedDiscountPercent: z.number().min(0.5).max(99.5),
      reason: z.string().trim().min(3).max(300),
    }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "validation", message: "Enter commission, agreed discount, and a reason" }, 422);
    const deal = await first<any>(c.env.DB, "SELECT * FROM deals WHERE id=? AND deleted_at IS NULL", c.req.param("id"));
    if (!deal) return c.json({ error: "not_found", message: "Offer not found" }, 404);
    const commissionBps = percentToBps(parsed.data.commissionPercent);
    const agreedBps = percentToBps(parsed.data.agreedDiscountPercent);
    const splitErr = feeSplitError(agreedBps, commissionBps);
    if (splitErr) return c.json({ error: "validation", message: splitErr }, 422);
    const ready = await vendorFeeReady(c.env.DB, deal.vendor_id);
    if (!ready.accepted)
      return c.json({ error: "fee_agreement_required", message: "The vendor must accept the current booking-fee pair before a deal override can go live" }, 409);
    const venue = venuePriceFromNormalPaisa(deal.normal_price_paisa, agreedBps);
    if (venue <= 0 || venue >= deal.normal_price_paisa)
      return c.json({ error: "validation", message: "Agreed discount must leave a venue price below the normal price." }, 422);
    await run(c.env.DB,
      `UPDATE deals SET fee_model='booking_fee', payment_mode='pay_at_venue', fee_override=1,
         commission_rate_bps=?, agreed_discount_bps=?, deal_price_paisa=?, updated_at=? WHERE id=?`,
      commissionBps, agreedBps, venue, nowIso(), deal.id);
    await activity(c.env.DB, "nexus", c.get("session")!.nexusUserId ?? "nexus", "deal_fee_override", "deal", deal.id,
      `discount ${agreedBps / 100}% · commission ${commissionBps / 100}% — ${parsed.data.reason}`);
    return c.json({
      ok: true, dealId: deal.id, feeOverride: true, feeModel: "booking_fee",
      commissionRateBps: commissionBps, agreedDiscountBps: agreedBps,
      customerDiscountBps: agreedBps - commissionBps,
      dealPricePaisa: venue,
      bookingFeePaisa: bookingFeeFromNormalPaisa(deal.normal_price_paisa, 1, commissionBps),
    });
  });

  app.post("/api/v1/vendor/fee-agreement/accept", requireKind("vendor"), async (c) => {
    const parsed = z.object({ signerName: z.string().trim().min(2).max(80) }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "validation", message: "Enter the signer name" }, 422);
    const vendorId = c.get("session")!.vendorId!;
    const vendor = await first<any>(c.env.DB, "SELECT commission_rate_bps, agreed_discount_bps FROM vendors WHERE id=?", vendorId);
    const splitErr = feeSplitError(vendor?.agreed_discount_bps, vendor?.commission_rate_bps);
    if (splitErr)
      return c.json({ error: "conflict", message: "SaveGara has not set a booking-fee split for this business yet" }, 409);
    const current = await latestFeeAgreement(c.env.DB, vendorId);
    if (current && current.commission_rate_bps === vendor.commission_rate_bps
      && current.agreed_discount_bps === vendor.agreed_discount_bps)
      return c.json({
        ok: true, alreadyAccepted: true,
        commissionRateBps: vendor.commission_rate_bps, agreedDiscountBps: vendor.agreed_discount_bps,
      });
    await run(c.env.DB,
      `INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      newId("feeagr"), vendorId, vendor.commission_rate_bps, vendor.agreed_discount_bps, parsed.data.signerName, nowIso());
    await activity(c.env.DB, "vendor", vendorId, "fee_agreement_accepted", "vendor", vendorId,
      `Accepted discount ${vendor.agreed_discount_bps / 100}% and commission ${vendor.commission_rate_bps / 100}% by ${parsed.data.signerName}`);
    return c.json({ ok: true, commissionRateBps: vendor.commission_rate_bps, agreedDiscountBps: vendor.agreed_discount_bps });
  });

  app.get("/api/v1/vendor/booking-fees", requireKind("vendor"), async (c) => {
    const vendorId = c.get("session")!.vendorId!;
    const ready = await vendorFeeReady(c.env.DB, vendorId);
    const rows = await all<any>(c.env.DB,
      `SELECT cl.id, cl.claim_code, cl.status, cl.fee_status, cl.booking_fee_paisa, cl.fee_rate_bps,
              cl.balance_due_paisa, cl.receipt_number, cl.redeemed_at, cl.created_at, d.title AS deal_title
       FROM claims cl JOIN deals d ON d.id = cl.deal_id
       WHERE cl.vendor_id=? AND cl.fee_status IN ('paid','refund_due','refunded')
       ORDER BY cl.created_at DESC LIMIT 100`, vendorId);
    return c.json({
      commissionRateBps: ready.commissionRateBps,
      agreedDiscountBps: ready.agreedDiscountBps,
      customerDiscountBps: ready.agreedDiscountBps != null && ready.commissionRateBps != null
        ? ready.agreedDiscountBps - ready.commissionRateBps : null,
      agreementAccepted: ready.accepted,
      sales: rows.map((r) => ({
        id: r.id, claimCode: r.claim_code, status: r.status, dealTitle: r.deal_title,
        bookingFeePaisa: r.booking_fee_paisa, feeRateBps: r.fee_rate_bps,
        venueDuePaisa: r.balance_due_paisa, receiptNumber: r.receipt_number,
        redeemedAt: r.redeemed_at, createdAt: r.created_at,
      })),
      note: "The booking fee was paid to SaveGara. Collect the venue amount from the customer and give your own bill.",
    });
  });

  app.get("/api/v1/receipts", requireKind("customer"), async (c) => {
    const rows = await all<any>(c.env.DB,
      `${RECEIPT_SELECT} WHERE r.user_id=? ORDER BY r.issued_at DESC, r.receipt_number DESC`,
      c.get("session")!.userId);
    return c.json({
      receipts: rows.map(mapReceipt),
      note: "These receipts stay in Profile after the visit, cancel, or refund. SaveGara books only the booking fee.",
    });
  });

  app.get("/api/v1/receipts/:receiptNumber", requireKind("customer"), async (c) => {
    const row = await first<any>(c.env.DB,
      `${RECEIPT_SELECT} WHERE r.receipt_number=? AND r.user_id=?`,
      c.req.param("receiptNumber"), c.get("session")!.userId);
    if (!row) return c.json({ error: "not_found", message: "Receipt not found" }, 404);
    return c.json({ receipt: mapReceipt(row) });
  });

  app.get("/api/v1/receipts/:receiptNumber/pdf", requireKind("customer"), async (c) => {
    const row = await first<any>(c.env.DB,
      `${RECEIPT_SELECT} WHERE r.receipt_number=? AND r.user_id=?`,
      c.req.param("receiptNumber"), c.get("session")!.userId);
    if (!row) return c.json({ error: "not_found", message: "Receipt not found" }, 404);
    const receipt = mapReceipt(row);
    const npr = (paisa: number) => `NPR ${Math.round((paisa ?? 0) / 100).toLocaleString("en-IN")}`;
    return pdfResponse(`${receipt.receiptNumber}.pdf`, {
      title: receipt.title,
      subtitle: `SaveGara · ${receipt.receiptNumber}`,
      headers: ["Field", "Value"],
      widths: [1.2, 3],
      rows: [
        ["Issued", receipt.issuedAt],
        ["Deal", receipt.dealTitle],
        ["Vendor", receipt.vendorName],
        ["Booking fee", npr(receipt.amountPaisa)],
        ["VAT", receipt.vatPaisa ? npr(receipt.vatPaisa) : "Not charged"],
        ["Paid via", receipt.provider ?? "—"],
        ["Transaction ID", receipt.transactionRef ?? "—"],
        ["Pay at venue", receipt.venueDuePaisa != null ? `${npr(receipt.venueDuePaisa)} to the vendor` : "—"],
        ["Refund", receipt.refundStatus === "refund_due" ? "Refund due"
          : receipt.refundStatus === "refunded" ? "Refunded" : "None"],
      ],
      footerNote: receipt.note,
    });
  });

  app.post("/api/v1/nexus/vendors/commission-flat", requireKind("nexus"), async (c) => {
    const parsed = z.object({
      reason: z.string().trim().min(3).max(300),
    }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success)
      return c.json({ error: "validation", message: "Enter a reason of at least 3 characters" }, 422);
    const actor = c.get("session")!.nexusUserId ?? "nexus";
    const vendors = await all<any>(c.env.DB,
      "SELECT id, business_name, commission_rate_bps, agreed_discount_bps, deleted_at FROM vendors");
    let updated = 0, unchanged = 0, skipped = 0;
    const now = nowIso();
    for (const vendor of vendors) {
      if (vendor.deleted_at) { skipped += 1; continue; }
      const agreedBps = nextAgreedDiscountBps(vendor.agreed_discount_bps);
      const splitErr = feeSplitError(agreedBps, FLAT_COMMISSION_BPS);
      if (splitErr) { skipped += 1; continue; }
      const sameCommission = vendor.commission_rate_bps === FLAT_COMMISSION_BPS;
      const sameDiscount = vendor.agreed_discount_bps === agreedBps;
      if (sameCommission && sameDiscount) { unchanged += 1; continue; }
      await run(c.env.DB, "UPDATE vendors SET commission_rate_bps=?, agreed_discount_bps=?, updated_at=? WHERE id=? AND deleted_at IS NULL",
        FLAT_COMMISSION_BPS, agreedBps, now, vendor.id);
      const customerPct = (agreedBps - FLAT_COMMISSION_BPS) / 100;
      await notify(c.env.DB, "vendor", vendor.id, "commission_changed", "Booking fee split updated",
        `SaveGara set your agreed customer discount to ${agreedBps / 100}% and commission to ${FLAT_COMMISSION_BPS / 100}%. Customers keep ${customerPct}%. Accept the current pair in Sales before new booking-fee deals go live. Existing claims keep their locked fee.`,
        "vendor", vendor.id);
      await activity(c.env.DB, "nexus", actor, "commission_changed", "vendor", vendor.id,
        `flat 10% · discount ${agreedBps / 100}% — ${parsed.data.reason}`);
      updated += 1;
    }
    return c.json({
      ok: true,
      updated, unchanged, skipped,
      commissionRateBps: FLAT_COMMISSION_BPS,
      fallbackAgreedDiscountBps: FALLBACK_AGREED_DISCOUNT_BPS,
      discountRule: FLAT_COMMISSION_DISCOUNT_RULE,
      needsVendorAcceptance: updated > 0,
    });
  });

  app.post("/api/v1/nexus/offers/retire-legacy", requireKind("nexus"), async (c) => {
    const parsed = z.object({
      reason: z.string().trim().min(3).max(300).optional(),
    }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success)
      return c.json({ error: "validation", message: "Reason must be 3 to 300 characters when provided" }, 422);
    const actor = c.get("session")!.nexusUserId ?? "nexus";
    const reason = parsed.data.reason ?? "Retire legacy deals";
    const deals = await all<any>(c.env.DB,
      "SELECT id, title, vendor_id, fee_model, status FROM deals WHERE deleted_at IS NULL");
    const deleted: { id: string; title: string }[] = [];
    const paused: { id: string; title: string }[] = [];
    let keptBookingFee = 0;
    const now = nowIso();
    for (const deal of deals) {
      if (deal.fee_model === "booking_fee") { keptBookingFee += 1; continue; }
      const history = await dealHistoryCounts(c.env.DB, deal.id);
      if (dealHasHistory(history)) {
        await run(c.env.DB,
          "UPDATE deals SET status='paused', paused_reason=?, updated_at=? WHERE id=? AND deleted_at IS NULL",
          LEGACY_PAUSE_REASON, now, deal.id);
        await activity(c.env.DB, "nexus", actor, "deal_updated", "deal", deal.id,
          `Paused legacy ${deal.title} — ${reason}`);
        await notify(c.env.DB, "vendor", deal.vendor_id, "offer_paused", "Legacy deal paused",
          `${deal.title} was paused because it has claims, receipts, or payments. Booking history was not changed.`,
          "deal", deal.id);
        paused.push({ id: deal.id, title: deal.title });
        continue;
      }
      await run(c.env.DB,
        `UPDATE deals SET deleted_at=?, status='ended', paused_reason=?, updated_at=?
         WHERE id=? AND deleted_at IS NULL`,
        now, "Deleted — hidden from customers and offer lists", now, deal.id);
      await activity(c.env.DB, "nexus", actor, "deal_updated", "deal", deal.id, `Deleted ${deal.title} — ${reason}`);
      await notify(c.env.DB, "vendor", deal.vendor_id, "offer_deleted", "Offer deleted",
        `${deal.title} was removed from SaveGara. Booking history was not changed.`, "deal", deal.id);
      deleted.push({ id: deal.id, title: deal.title });
    }
    return c.json({
      ok: true,
      deleted, paused, keptBookingFee,
      deletedCount: deleted.length, pausedCount: paused.length,
    });
  });

  app.get("/api/v1/nexus/money/booking-fee-ledger", requireKind("nexus"), async (c) => {
    const ledger = await loadBookingFeeLedger(c.env.DB);
    return c.json({
      ...ledger,
      note: "SaveGara books only confirmed booking-fee receipts. Venue prices are paid to the vendor. Refunds stay manual until merchant refunds are connected.",
    });
  });

  app.get("/api/v1/nexus/export/booking-fee-ledger.csv", requireKind("nexus"), async (c) => {
    const ledger = await loadBookingFeeLedger(c.env.DB);
    return csvResponse("savegara-booking-fee-ledger.csv",
      ["date", "receipt_number", "vendor", "customer", "deal", "fee_npr", "vat_npr", "provider", "transaction_id", "refund_status"],
      ledger.entries.map((r) => [
        r.date, r.receiptNumber, r.vendorName, r.customerName, r.dealTitle,
        (r.feePaisa ?? 0) / 100, (r.vatPaisa ?? 0) / 100, r.provider, r.transactionRef,
        r.refundStatus ?? "",
      ]));
  });
}
