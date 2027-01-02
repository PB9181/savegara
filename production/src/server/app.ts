import { Hono } from "hono";
import { z } from "zod";
import {
  all, first, run, notify, activity, sweepActivity, newId, nowIso, slugify,
  hashPassword, verifyPassword, sha256Hex, timingSafeEqual, randomDigits, randomToken, claimCode,
  mobileSchema, otherNepalMobileForm, emailSchema, passwordSchema, DEFAULT_CATEGORIES, smsProviderConnected,
  type Env,
} from "./lib";
import { optionalSession, requireKind, createSession, logout, type AppContext } from "./auth";
import { emailResetConfigured, sendPasswordResetEmail, sendEmail, sendEmailVerificationEmail } from "./email";
import { pdfResponse, buildInvoicePdf, invoicePdfResponse, signedContractPdfResponse } from "./pdf";
import {
  accountEncryptionConfigured, decryptAccountSecret, encryptAccountSecret,
  newRecoveryCodes, newTotpSecret, recoveryCodeHash, verifyTotp,
} from "./security";
import { generateCopy } from "../shared/copywriter";
import { encodePlusCode, formatNepalAddress, googleDirectionsUrl, isOutsideNepalPin } from "../shared/address";
import { isGoogleShortMapLink, parseLocationInput } from "../shared/location-input";
import { CONTRACT_VERSION, CONTRACT_KIND, CONTRACT_TITLE, CONTRACT_SECTIONS, CONTRACT_SUMMARY_NP, CONTRACT_CANONICAL_TEXT, CONTRACT_ONE_PAGE, CONTRACT_FULL_CLAUSES, CONTRACT_DOWNLOADS } from "../shared/vendor-contract";
import { parseChatDealQuery, type ChatDealQuery } from "../shared/chat-query";
import { SITE_TEXT_DEFS, SITE_TEXT_DEFAULTS, SITE_TEXT_KEYS, cleanSiteTextOverrides, fillTemplate, mergeSiteTexts } from "../shared/site-text";
import { BUILTIN_ROLES, NEXUS_PERMISSIONS, cleanPermissions, permissionsForRole } from "../shared/nexus-permissions";
import { SUPPORT_SECTIONS, supportSectionFor } from "../shared/support-sections";
import {
  applyVendorFeeSplit, bookingFeeRefundPaisa,
  customerDiscountBps, dealUsesSplit, depositVerificationRefusal, expireUnpaidFeeHolds, feeCodeVisible,
  isBookingFeeRefund, lockBookingFee, lockedDealFeePaisa, registerBookingFeeRoutes,
  reserveDealQuantity, vendorFeeReady, venuePriceFromNormalPaisa,
} from "./booking-fee";
import { normaliseClaimCode } from "../shared/voucher-scan";

type Vars = { session?: import("./lib").SessionUser };
const app = new Hono<{ Bindings: Env; Variables: Vars }>();

app.use("*", async (c, next) => {
  // Defence in depth for every API response. Static assets are served by
  // Cloudflare; these headers protect JSON/PDF/CSV responses and downloads.
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(self), microphone=(self), geolocation=(self), payment=()");
  c.header("Cross-Origin-Resource-Policy", "same-origin");
  if (c.req.path.startsWith("/api/")) c.header("Cache-Control", "no-store");
  // CSRF: browsers always send Origin on mutations. SameSite=Lax is the
  // first wall; rejecting a mismatched Origin is the second. Non-browser
  // API clients (no Origin, API-key/Bearer auth) are unaffected.
  const method = c.req.method.toUpperCase();
  const origin = c.req.header("origin");
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && origin) {
    let originHost = "";
    try { originHost = new URL(origin).host; } catch { /* invalid below */ }
    const host = c.req.header("host") ?? new URL(c.req.url).host;
    if (!originHost || originHost !== host)
      return c.json({ error: "cross_site_blocked", message: "Cross-site request blocked" }, 403);
  }
  await next();
});
app.use("*", optionalSession);
// Company standard: a temporary Nexus password (created by a Super Admin)
// can only be used to set a personal password. Everything else stays locked
// until that first change is done.
app.use("*", async (c, next) => {
  const session = c.get("session");
  const allowed = new Set(["/api/v1/nexus/me", "/api/v1/auth/password/change",
    "/api/v1/auth/logout"]);
  if (session?.kind === "nexus" && session.mustChangePassword &&
      c.req.path.startsWith("/api/v1/") && !allowed.has(c.req.path))
    return c.json({ error: "password_change_required",
      message: "Set your own Nexus password first (Settings -> My account). Temporary passwords cannot open Nexus." }, 403);
  await next();
});
/** Custom-role enforcement: built-in roles use their preset permissions,
 * custom roles use exactly what Super Admin ticked. Super Admin bypasses.
 * Route -> permission map; unmapped Nexus routes need a signed-in admin. */
function nexusPermissionFor(method: string, path: string): string | null {
  const m = method.toUpperCase();
  if (/\/nexus\/(me|auth|setup)/.test(path)) return null;
  if (path.includes("/nexus/roles") || path.includes("/nexus/users")) return "settings.team";
  if (path.includes("/nexus/site-texts")) return m === "GET" ? "settings.site_text" : "settings.site_text";
  if (path.includes("/nexus/invoice-profile")) return "money.invoices";
  if (path.includes("/nexus/company-profile") ||
      path.includes("/nexus/settings")) return "settings.company";
  if (path.includes("/nexus/categories")) return m === "GET" ? "settings.categories" : "settings.categories";
  if (path.includes("/nexus/audit") || path.includes("/export/audit")) return "audit.view";
  if (path.includes("/nexus/api-monitoring") || path.includes("/nexus/api-keys") || path.includes("/nexus/dev")) return "dev.view";
  if (path.includes("/nexus/analytics")) return "insights.view";
  if (path.includes("/nexus/guarantee") || path.includes("/nexus/community") ||
      path.includes("/nexus/reviews") || path.includes("/nexus/deal-reports") ||
      path.includes("resolve-delete"))
    return m === "GET" ? "support.view" : "support.resolve";
  if (path.includes("/nexus/support"))
    return m === "GET" ? "support.view" : "support.reply";
  if (path.includes("/nexus/invoices") || path.includes("/export/invoices")) return "money.invoices";
  if (path.includes("/nexus/payouts")) return "money.payouts";
  if (path.includes("/nexus/refunds")) return m === "GET" ? "money.view" : "money.refunds";
  if (path.includes("/nexus/export/")) return "money.exports";
  if (path.includes("/nexus/money")) return "money.view";
  if (path.includes("/nexus/plus")) return "plus.verify";
  if (path.includes("/nexus/rewards") || path.includes("/nexus/draws")) return "rewards.manage";
  if (path.includes("/nexus/customers")) return m === "GET" ? "customers.view" : "customers.manage";
  if (path.includes("/nexus/documents") || path.includes("/nexus/price-proof")) return "vendors.review";
  if (/\/nexus\/vendors\/[^/]+\/(approve|status)$/.test(path)) return "vendors.approve";
  if (path.includes("/payout-details")) return "money.payouts";
  if (path.includes("/nexus/vendors") || path.includes("/nexus/crm") ||
      path.includes("/nexus/takeover") || path.includes("/nexus/offers"))
    return m === "GET" ? "vendors.view" : "vendors.manage";
  if (path.includes("/nexus/activity")) return m === "GET" ? "dashboard.view" : "support.resolve";
  if (path.includes("/nexus/deals/") || path.includes("/nexus/documents")) return "vendors.review";
  if (path.includes("/nexus/plus")) return "plus.verify";
  if (path.includes("/nexus/invoice-profile")) return "money.invoices";
  if (path.includes("/nexus/overview")) return "dashboard.view";
  if (path.includes("/nexus/me")) return null;
  // Default-deny unmapped Nexus mutations: a new route must declare its
  // permission instead of silently opening to every signed-in admin.
  return m === "GET" ? "dashboard.view" : "__deny__";
}
async function nexusPermissionsFor(c: any): Promise<{ role: string; roleId: string | null; roleName: string; permissions: string[] }> {
  const session = c.get("session");
  const role = session?.nexusRole ?? "support_admin";
  let roleId: string | null = null, roleName = BUILTIN_ROLES[role]?.name ?? role, custom: unknown = null;
  try {
    const row = await first<any>(c.env.DB,
      `SELECT u.role_id, r.name AS role_name, r.permissions_json, r.is_active
         FROM nexus_users u LEFT JOIN nexus_roles r ON r.id=u.role_id WHERE u.id=?`,
      session?.nexusUserId);
    if (row?.role_id) {
      roleId = row.role_id; roleName = row.role_name ?? roleName;
      if (row.is_active === 0) custom = [];
      else try { custom = JSON.parse(row.permissions_json ?? "[]"); } catch { custom = []; }
    }
  } catch { /* migration 023 not run yet: built-in preset still applies */ }
  return { role, roleId, roleName, permissions: permissionsForRole(role, custom) };
}
async function hasNexusPermission(c: any, permission: string): Promise<boolean> {
  if (c.get("session")?.nexusRole === "nexus_super_admin") return true;
  return (await nexusPermissionsFor(c)).permissions.includes(permission);
}
app.use("/api/v1/nexus/*", async (c, next) => {
  const session = c.get("session");
  if (!session || session.kind !== "nexus") { await next(); return; }
  if (session.nexusRole === "nexus_super_admin") { await next(); return; }
  const needed = nexusPermissionFor(c.req.method, c.req.path);
  if (!needed) { await next(); return; }
  const { permissions, roleName } = await nexusPermissionsFor(c);
  if (!permissions.includes(needed))
    return c.json({ error: "forbidden", permission: needed,
      message: `Your role (${roleName}) does not include ${needed}. Ask Super Admin to edit the role in Settings -> Team & roles.` }, 403);
  await next();
});
app.use("/api/v1/vendor/*", async (c, next) => {
  const session = c.get("session");
  if (!session || session.kind !== "vendor") { await next(); return; }
  const role = session.vendorRole ?? "viewer";
  const path = c.req.path, method = c.req.method.toUpperCase();
  const ownAccount = path.includes("/vendor/me") || path.includes("/notifications");
  if (session.vendorStatus && ["suspended", "rejected"].includes(session.vendorStatus) && !ownAccount && method !== "GET")
    return c.json({ error: "forbidden", message: "Vendor account is not active — Nexus must reactivate it before changes." }, 403);
  const managerOnly = /\/(money|sales|analytics|staff|api-keys|webhooks|webhook-deliveries|documents|invoices|export\/)|\/contract\/signed-copy/.test(path);
  if (managerOnly && !["owner", "manager"].includes(role))
    return c.json({ error: "forbidden", message: "Vendor owner/manager only" }, 403);
  if (method === "GET" || ownAccount) { await next(); return; }
  if (role === "viewer")
    return c.json({ error: "forbidden", message: "Viewer role is read-only" }, 403);
  if (role === "staff") {
    const staffAllowed = path.includes("/vendor/orders") || path.includes("/vendor/plus/verify-card");
    if (!staffAllowed)
      return c.json({ error: "forbidden", message: "Staff role: bookings and redemption only. Ask owner/manager for offers/business changes." }, 403);
  }
  if (role === "manager" && path.includes("/vendor/contract/accept"))
    return c.json({ error: "forbidden", message: "Only the vendor owner can sign the partnership contract" }, 403);
  await next();
});
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "internal", message: "Something went wrong" }, 500);
});
app.notFound((c) => c.json({ error: "not_found", message: "Route not found" }, 404));

async function body<T>(c: AppContext, schema: z.ZodType<T>): Promise<T | Response> {
  let raw: unknown;
  try { raw = await c.req.json(); } catch { raw = {}; }
  const parsed = schema.safeParse(raw);
  if (!parsed.success)
    return c.json({ error: "validation", message: "Invalid input", issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, 422);
  return parsed.data;
}
const isResponse = (v: unknown): v is Response => v instanceof Response;

/** Fire-and-forget that still completes on Workers (waitUntil); in tests
 *  (no executionCtx) it is awaited by callers that need determinism. */
function background(c: any, work: Promise<unknown>) {
  try { c.executionCtx.waitUntil(work.catch(() => {})); }
  catch { /* no ctx (tests): caller may await the same promise */ }
  return work.catch(() => {});
}

// Points redeem catalogue: 100 points = NPR 10 off, platform-funded (the
// vendor is still paid as if the customer paid in full), capped at 20% of
// the deal total, minimum 100 points. Refunded if the vendor declines.
export const POINTS_RULES = { pointsPer10Npr: 100, paisaPer100Points: 1000, maxSharePct: 20, minPoints: 100 };
function pointsDiscount(totalPaisa: number, requested: number, balance: number) {
  const capByTotal = Math.floor(totalPaisa * POINTS_RULES.maxSharePct / 100 / POINTS_RULES.paisaPer100Points) * POINTS_RULES.paisaPer100Points;
  const wanted = Math.floor(Math.max(0, requested) / POINTS_RULES.pointsPer10Npr) * POINTS_RULES.paisaPer100Points;
  const discount = Math.min(wanted, capByTotal, Math.floor(balance / POINTS_RULES.pointsPer10Npr) * POINTS_RULES.paisaPer100Points);
  return { discountPaisa: discount, pointsUsed: discount / POINTS_RULES.paisaPer100Points * POINTS_RULES.pointsPer10Npr };
}

export const POINTS_REASON_LABELS: Record<string, string> = {
  scratch_win: "Scratch & Win", referral: "Invite friends reward",
  claim_redeem: "Redeemed on a deal", claim_decline_refund: "Points returned — vendor declined",
  claim_cancelled_refund: "Points returned — claim cancelled",
  guarantee: "Purchase Guarantee credit", community_scout: "Community spotted-deal reward",
  admin_adjustment: "SaveGara adjustment",
};
/** Single write path for every points change: balance + auditable ledger row
 *  with the running balance, so customer and Nexus history always agree. */
async function recordPoints(db: D1Database, userId: string, delta: number, reason: string,
  entityKind: string | null, entityId: string | null,
  opts: { note?: string | null; actorKind?: string | null; actorId?: string | null } = {}) {
  const now = nowIso();
  await run(db, "UPDATE users SET points_balance = points_balance + ?, updated_at = ? WHERE id = ?",
    delta, now, userId);
  const user = await first<any>(db, "SELECT points_balance FROM users WHERE id = ?", userId);
  const balanceAfter = user?.points_balance ?? delta;
  await run(db,
    `INSERT INTO points_ledger
       (id, user_id, delta, reason, entity_kind, entity_id, balance_after, note,
        actor_kind, actor_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId("pts"), userId, delta, reason, entityKind, entityId, balanceAfter,
    opts.note ?? null, opts.actorKind ?? "system", opts.actorId ?? null, now);
  return balanceAfter;
}
function mapPointsEntry(r: any, computedBalance?: number) {
  return { id: r.id, delta: r.delta, reason: r.reason,
    label: POINTS_REASON_LABELS[r.reason] ?? String(r.reason).replaceAll("_", " "),
    entityKind: r.entity_kind, entityId: r.entity_id,
    balanceAfter: r.balance_after ?? computedBalance ?? null,
    note: r.note ?? null, actorKind: r.actor_kind ?? null,
    createdAt: r.created_at };
}
async function pointsSummary(db: D1Database, userId: string, balance: number) {
  const row = await first<any>(db, `SELECT
    COALESCE(SUM(CASE WHEN delta > 0 AND reason NOT LIKE '%refund%' THEN delta ELSE 0 END),0) earned,
    COALESCE(SUM(CASE WHEN delta < 0 THEN -delta ELSE 0 END),0) redeemed,
    COALESCE(SUM(CASE WHEN delta > 0 AND reason LIKE '%refund%' THEN delta ELSE 0 END),0) returned,
    COUNT(*) entries FROM points_ledger WHERE user_id = ?`, userId).catch(() => null);
  return { balance, earned: row?.earned ?? 0, redeemed: row?.redeemed ?? 0,
    returned: row?.returned ?? 0, entries: row?.entries ?? 0,
    redeemableNowPaisa: Math.floor(balance / POINTS_RULES.pointsPer10Npr) *
      POINTS_RULES.paisaPer100Points,
    valuePaisa: Math.floor(balance / POINTS_RULES.pointsPer10Npr) *
      POINTS_RULES.paisaPer100Points,
    rules: { ...POINTS_RULES,
      earn: ["Daily Scratch & Win", "Invite a friend — both get 100 points after their first redemption",
        "Community spotted deal approved (+25)", "Purchase Guarantee credit when Nexus awards it"],
      redeem: "At Grab deal, tick Use points. 100 points = NPR 10 off, in blocks of 100, " +
        "maximum 20% of the deal. SaveGara funds the discount; the vendor is paid in full. " +
        "Points return automatically if the vendor declines or you cancel an eligible claim." } };
}

// ---- webhook delivery with retry/backoff (migration 007) ----
const WEBHOOK_EVENTS = ["claim_new", "claim_accepted", "claim_declined", "claim_redeemed", "payout_released"] as const;
function webhookUrlSafe(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return false;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
    if (host.includes(":")) return false; // raw IPv6 literal
    return true;
  } catch { return false; }
}
async function hmacHex(key: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function attemptWebhookDelivery(db: D1Database, deliveryId: string): Promise<string> {
  const d = await first<any>(db,
    `SELECT wd.*, w.url, w.secret_hash, w.status AS hook_status
     FROM webhook_deliveries wd JOIN webhooks w ON w.id = wd.webhook_id WHERE wd.id = ?`, deliveryId)
    .catch(() => null);
  if (!d || d.status === "delivered" || d.status === "dead") return d?.status ?? "missing";
  const now = nowIso();
  const attempts = (d.attempts ?? 0) + 1;
  let statusCode: number | null = null, error: string | null = null, ok = false;
  if (d.hook_status !== "active") error = "webhook_disabled";
  else if (!webhookUrlSafe(d.url)) error = "unsafe_url";
  else {
    try {
      // Signed with SHA-256(signing secret): only the hash is stored, and
      // the vendor can derive the same key from the secret shown once.
      const signature = await hmacHex(d.secret_hash, d.payload_json);
      const res = await fetch(d.url, {
        method: "POST", redirect: "manual",
        headers: { "content-type": "application/json",
          "x-savegara-event": d.event, "x-savegara-delivery": d.id,
          "x-savegara-signature": `sha256=${signature}` },
        body: d.payload_json, signal: AbortSignal.timeout(5000),
      });
      statusCode = res.status;
      ok = res.status >= 200 && res.status < 300;
      if (!ok) error = `http_${res.status}`;
    } catch { error = "network_or_timeout"; }
  }
  if (ok) {
    await run(db, `UPDATE webhook_deliveries SET status='delivered', attempts=?, last_status_code=?,
      last_error=NULL, next_retry_at=NULL, delivered_at=?, updated_at=? WHERE id=?`,
      attempts, statusCode, now, now, d.id).catch(() => {});
    await run(db, "UPDATE webhooks SET status='active' WHERE id=? AND status='failing'", d.webhook_id).catch(() => {});
    return "delivered";
  }
  const dead = attempts >= 6;
  const backoffMin = [1, 5, 15, 60, 240][Math.min(attempts - 1, 4)];
  await run(db, `UPDATE webhook_deliveries SET status=?, attempts=?, last_status_code=?, last_error=?,
    next_retry_at=?, updated_at=? WHERE id=?`,
    dead ? "dead" : "failed", attempts, statusCode, error,
    dead ? null : new Date(Date.now() + backoffMin * 60_000).toISOString(), now, d.id).catch(() => {});
  if (dead) await run(db, "UPDATE webhooks SET status='failing' WHERE id=?", d.webhook_id).catch(() => {});
  return dead ? "dead" : "failed";
}
async function emitWebhook(c: any, vendorId: string, event: string, payload: Record<string, unknown>) {
  const hooks = await all<any>(c.env.DB,
    "SELECT id, events_json FROM webhooks WHERE vendor_id=? AND status='active'", vendorId).catch(() => []);
  const jobs: Promise<unknown>[] = [];
  for (const hook of hooks) {
    const events = parseJson(hook.events_json) ?? [];
    if (!events.includes(event)) continue;
    const id = newId("whd"), now = nowIso();
    const body = JSON.stringify({ event, deliveryId: id, createdAt: now, data: payload });
    const inserted = await run(c.env.DB,
      `INSERT INTO webhook_deliveries (id, webhook_id, vendor_id, event, payload_json, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`, id, hook.id, vendorId, event, body, now, now)
      .then(() => true).catch(() => false); // migration 007 not run yet: never break the claim
    if (inserted) jobs.push(background(c, attemptWebhookDelivery(c.env.DB, id)));
  }
  return jobs;
}
/** Cron entry (src/server/index.ts): retry due webhook deliveries. */
export async function processWebhookRetries(env: Env): Promise<number> {
  const due = await all<any>(env.DB,
    `SELECT id FROM webhook_deliveries
     WHERE status IN ('pending','failed') AND (next_retry_at IS NULL OR next_retry_at <= ?)
     ORDER BY created_at ASC LIMIT 50`, nowIso()).catch(() => []);
  for (const row of due) await attemptWebhookDelivery(env.DB, row.id);
  return due.length;
}

// ---- claim email notifications via Resend (honest when unconfigured) ----
async function emailClaimParties(c: any, claimId: string, kind: string,
  vendorSubject: string, vendorText: string, customerSubject: string, customerText: string) {
  if (!emailResetConfigured(c.env)) return { emailConfigured: false, sent: 0 };
  const row = await first<any>(c.env.DB,
    `SELECT u.email AS customer_email, u.name AS customer_name, v.email AS vendor_email
     FROM claims cl JOIN users u ON u.id = cl.user_id JOIN vendors v ON v.id = cl.vendor_id
     WHERE cl.id = ?`, claimId).catch(() => null);
  if (!row) return { emailConfigured: true, sent: 0 };
  const jobs: Promise<unknown>[] = [];
  if (row.vendor_email) jobs.push(background(c, sendEmail(c.env, {
    to: row.vendor_email, subject: vendorSubject, text: vendorText,
    idempotencyKey: `claim/${claimId}/${kind}/vendor`, tag: `claim_${kind}` })));
  if (row.customer_email) jobs.push(background(c, sendEmail(c.env, {
    to: row.customer_email, subject: customerSubject, text: customerText,
    idempotencyKey: `claim/${claimId}/${kind}/customer`, tag: `claim_${kind}` })));
  return { emailConfigured: true, sent: jobs.length, jobs };
}


// ---- booking journey: one dynamic stage everyone sees -----------------
// Stored claim status stays the money/legal truth; stage adds check-in.
// pending_acceptance -> issued(confirmed) -> checked_in -> redeemed,
// with cancelled/no_show/expired/disputed as endings. Every transition
// writes booking_events (migration 011) so vendor/customer/Nexus share
// one timeline; recording is best-effort so a missing migration can
// never break a claim/redeem (run 011 before deploying regardless).
export function bookingStage(r: any): string {
  if (r.status === "pending_acceptance") return "awaiting_acceptance";
  if (r.status === "issued") return r.checked_in_at ? "checked_in" : "confirmed";
  return r.status; // redeemed | cancelled | no_show | expired | disputed
}
export const BOOKING_STAGE_LABELS: Record<string, string> = {
  awaiting_acceptance: "Waiting for vendor to accept",
  confirmed: "Confirmed — show code at venue",
  checked_in: "Checked in at venue",
  redeemed: "Redeemed ✓",
  cancelled: "Cancelled",
  no_show: "No-show",
  expired: "Expired",
  disputed: "Under review",
};
async function bookingEvent(db: any, claimId: string, actorKind: string,
  actorId: string | null | undefined, event: string, fromStage: string | null,
  toStage: string, note?: string) {
  await run(db, `INSERT INTO booking_events
    (id, claim_id, actor_kind, actor_id, event, from_stage, to_stage, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId("bev"), claimId, actorKind, actorId ?? null, event, fromStage, toStage,
    note ?? null, nowIso()).catch(() => {});
}


// ------------------------------------------------ central company profile
// ONE source of truth (Nexus -> Settings -> Company profile) for legal /
// contact / payment identity. Invoices, Plus payment details, footer,
// support and vendor communication all read from here. Legacy
// invoice_profile + payment_details settings are merged as fallbacks so
// details Silver already entered are never lost.
const companyProfileSchema = z.object({
  tradingName: z.string().trim().max(120).default("SaveGara"),
  legalName: z.string().trim().max(160).default(""),
  registration: z.string().trim().max(80).default(""),
  panVat: z.string().trim().max(30).default(""),
  vatRegistered: z.boolean().default(false),
  address: z.string().trim().max(300).default(""),
  municipality: z.string().trim().max(120).default(""),
  ward: z.string().trim().max(30).default(""),
  tole: z.string().trim().max(120).default(""),
  landmark: z.string().trim().max(200).default(""),
  plusCode: z.string().trim().max(30).default(""),
  website: z.string().trim().max(200).default("https://savegara.com"),
  supportEmail: z.string().trim().max(160).default(""),
  supportPhone: z.string().trim().max(60).default(""),
  whatsapp: z.string().trim().max(60).default(""),
  vendorEmail: z.string().trim().max(160).default(""),
  vendorPhone: z.string().trim().max(60).default(""),
  financeEmail: z.string().trim().max(160).default(""),
  grievanceName: z.string().trim().max(120).default(""),
  grievanceEmail: z.string().trim().max(160).default(""),
  grievancePhone: z.string().trim().max(60).default(""),
  supportHours: z.string().trim().max(160).default(""),
  ownerName: z.string().trim().max(120).default(""),
  ownerTitle: z.string().trim().max(120).default("Super Admin / Owner"),
  ownerEmail: z.string().trim().max(160).default(""),
  ownerPhone: z.string().trim().max(60).default(""),
  showOwnerPublicly: z.boolean().default(false),
  issuedBy: z.string().trim().max(120).default("SaveGara Nexus Admin"),
  bankName: z.string().trim().max(120).default(""),
  accountName: z.string().trim().max(160).default(""),
  accountNumber: z.string().trim().max(80).default(""),
  esewa: z.string().trim().max(80).default(""),
  khalti: z.string().trim().max(80).default(""),
  fonepay: z.string().trim().max(80).default(""),
  paymentInstructions: z.string().trim().max(1000).default(""),
  supportAutoAssign: z.boolean().default(true),
});
export type CompanyProfile = z.infer<typeof companyProfileSchema>;
const DEFAULT_COMPANY_PROFILE = companyProfileSchema.parse({});
async function companyProfile(db: D1Database): Promise<CompanyProfile> {
  const [central, legacyInvoice, legacyPayment] = await Promise.all([
    siteSetting(db, "company_profile").catch(() => null),
    siteSetting(db, "invoice_profile").catch(() => null),
    siteSetting(db, "payment_details").catch(() => null),
  ]);
  const legacy: any = {};
  if (legacyInvoice && typeof legacyInvoice === "object") {
    Object.assign(legacy, legacyInvoice);
    if (!legacy.supportEmail && legacyInvoice.email) legacy.supportEmail = legacyInvoice.email;
    if (!legacy.financeEmail && legacyInvoice.email) legacy.financeEmail = legacyInvoice.email;
    if (!legacy.supportPhone && legacyInvoice.phone) legacy.supportPhone = legacyInvoice.phone;
  }
  if (legacyPayment && typeof legacyPayment === "object") {
    for (const k of ["bankName", "accountName", "accountNumber", "esewa", "khalti", "fonepay"])
      if (!legacy[k] && legacyPayment[k]) legacy[k] = legacyPayment[k];
    if (!legacy.paymentInstructions && legacyPayment.instructions)
      legacy.paymentInstructions = legacyPayment.instructions;
  }
  const merged: any = { ...legacy };
  if (central && typeof central === "object")
    for (const [k, v] of Object.entries(central))
      if (typeof v === "boolean" || (typeof v === "string" && v.trim())) merged[k] = v;
  const parsed = companyProfileSchema.safeParse(merged);
  return parsed.success ? parsed.data : { ...DEFAULT_COMPANY_PROFILE };
}
function publicCompanyProfile(p: CompanyProfile) {
  const address = [p.address, p.tole, p.ward ? `Ward ${p.ward}` : "", p.municipality,
    p.landmark, p.plusCode].filter(Boolean).join(", ");
  return {
    tradingName: p.tradingName, legalName: p.legalName, registration: p.registration,
    panVat: p.panVat, vatRegistered: p.vatRegistered, address,
    website: p.website, supportEmail: p.supportEmail, supportPhone: p.supportPhone,
    whatsapp: p.whatsapp, vendorEmail: p.vendorEmail || p.supportEmail,
    vendorPhone: p.vendorPhone || p.supportPhone, financeEmail: p.financeEmail || p.supportEmail,
    grievanceName: p.grievanceName, grievanceEmail: p.grievanceEmail || p.supportEmail,
    grievancePhone: p.grievancePhone || p.supportPhone, supportHours: p.supportHours,
    owner: p.showOwnerPublicly && p.ownerName
      ? { name: p.ownerName, title: p.ownerTitle, email: p.ownerEmail, phone: p.ownerPhone }
      : null,
    configured: !!(p.legalName && p.address && (p.supportEmail || p.supportPhone)),
  };
}
function companyPaymentDetails(p: CompanyProfile) {
  const details = { bankName: p.bankName, accountName: p.accountName,
    accountNumber: p.accountNumber, esewa: p.esewa, khalti: p.khalti, fonepay: p.fonepay,
    instructions: p.paymentInstructions };
  return Object.values(details).some((v) => String(v ?? "").trim()) ? details : null;
}
async function saveSiteSetting(db: D1Database, key: string, value: unknown, by: string | null) {
  await run(db, `INSERT INTO site_settings (key,value_json,updated_by,updated_at) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,
      updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
    key, JSON.stringify(value), by, nowIso());
}


// ------------------------------------------------ support operations
export const SUPPORT_CATEGORIES = ["general", "customer", "vendor", "deal", "booking", "payment_refund", "account", "account_password", "guarantee", "technical", "webpage_app", "other"] as const;
export const SUPPORT_PRIORITIES = ["urgent", "high", "normal", "low"] as const;
export function triageSupport(subject: string, bodyText = "", source = "") {
  const text = `${subject} ${bodyText}`.toLowerCase();
  let category: string = "general";
  if (/password|login|sign in|account|otp|locked|verify|verification/.test(text)) category = "account_password";
  else if (/refund|payment|paid|esewa|khalti|fonepay|bank|invoice|payout|money|plus/.test(text)) category = "payment_refund";
  else if (/guarantee|dishonour|not honoured|refused entry|vendor refused|code was refused|scam|fraud/.test(text)) category = "guarantee";
  else if (/booking|claim|code|slot|redeem|vendor refused|refused|cancel/.test(text)) category = "booking";
  else if (/deal|offer price|wrong price|expired deal|misleading/.test(text)) category = "deal";
  else if (/vendor|listing|contract|commission|partner/.test(text)) category = "vendor";
  else if (/bug|error|not working|crash|website|webpage|app|voice|chatbot/.test(text)) category = "webpage_app";
  let priority: string = "normal";
  if (/urgent|today|now|fraud|scam|safety|charged twice|money taken|refused entry/.test(text)) priority = "urgent";
  else if (category === "guarantee" || category === "payment_refund" || source === "chatbot") priority = "high";
  else if (/question|how|when|information/.test(text)) priority = "low";
  const slaHours = priority === "urgent" ? 4 : priority === "high" ? 24 : priority === "normal" ? 72 : 120;
  return { category, priority, slaHours,
    dueAt: new Date(Date.now() + slaHours * 3600_000).toISOString() };
}
export interface ChatEscalationAssessment {
  ok: boolean; score: number; flags: string[]; genuineSignals: string[];
  code: "genuine" | "needs_detail" | "likely_spam";
  guidance: string;
}
/** Ticket gate for Ask SaveGara. A person is for genuine unresolved issues,
 *  not greetings/tests/link spam. Detailed money/booking/account problems
 *  pass; vague messages are sent back with questions and create NO ticket. */
export function assessChatEscalation(message: string, transcript = ""): ChatEscalationAssessment {
  const raw = String(message ?? "").trim();
  const text = raw.toLowerCase().replace(/\s+/g, " ");
  const words = text.split(/[^a-z0-9]+/).filter(Boolean);
  const flags: string[] = [], genuineSignals: string[] = [];
  let score = 0;
  const generic = /^(hi+|hello+|hey+|namaste|help( me)?|support|talk to (a )?(person|human)|human|person|test(ing)?|asdf+|qwerty+|ok|yes|no|please|problem|issue|complaint)[.!? ]*$/.test(text);
  if (generic) { flags.push("generic_message"); score += 45; }
  if (raw.length < 20) { flags.push("too_short"); score += 30; }
  if (words.length < 4) { flags.push("too_few_words"); score += 25; }
  if (/(https?:\/\/|www\.|\.com\b|\.net\b|\.xyz\b)/i.test(raw)) {
    flags.push("contains_link"); score += 35;
  }
  if (/(.)\1{7,}/.test(text) || /(\b\w+\b)(?:\s+\1){3,}/.test(text)) {
    flags.push("repeated_text"); score += 30;
  }
  const letters = text.replace(/[^a-z]/g, "");
  if (letters.length >= 12 && !/[aeiou]/.test(letters)) {
    flags.push("gibberish"); score += 35;
  }
  if (/\b(crypto|forex|casino|loan offer|seo service|buy followers|work from home earn)\b/.test(text)) {
    flags.push("promotional_spam"); score += 50;
  }
  const signal = (re: RegExp, name: string, points: number) => {
    if (re.test(text)) { genuineSignals.push(name); score -= points; }
  };
  signal(/\b(sg|claim|code|voucher|booking|order)\b.{0,24}\b[a-z0-9]{5,}\b|\b[a-z]{2,4}-\d{4,}\b/, "claim_or_booking_reference", 35);
  signal(/refund|charged|payment|paid|esewa|khalti|fonepay|bank|token|money/, "money_issue", 25);
  signal(/refused|dishonou?r|not honou?red|redeem|vendor|venue|slot|expired|cancel/, "booking_issue", 22);
  signal(/login|password|otp|locked|account|verify|verification/, "account_issue", 20);
  signal(/error|not working|failed|crash|blank|stuck/, "technical_issue", 18);
  signal(/today|tomorrow|yesterday|\d{1,2}[:.]\d{2}|\d{1,2} (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/, "specific_timing", 10);
  if (raw.length >= 60 && words.length >= 10) score -= 15;
  if (/user:/i.test(transcript) && /bot:/i.test(transcript)) score -= 5;
  score = Math.max(0, Math.min(100, score));
  const ok = !generic && raw.length >= 20 && words.length >= 4 && score < 55 &&
    (genuineSignals.length > 0 || (raw.length >= 60 && words.length >= 10));
  return { ok, score, flags, genuineSignals,
    code: ok ? "genuine" : score >= 70 ? "likely_spam" : "needs_detail",
    guidance: ok ? "Genuine unresolved issue — a ticket can be created."
      : "No ticket created yet. Tell us what happened, the deal/vendor, your claim code if you have one, and what you already tried. Example: “Vendor refused my code ABC123 today and asked me to pay full price.”" };
}
function normalizedTicketText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 240);
}
async function leastLoadedNexusAssignee(db: D1Database, roles = ["support_admin", "platform_admin", "nexus_super_admin"]) {
  const marks = roles.map(() => "?").join(",");
  const row = await first<any>(db,
    `SELECT n.id, n.name, n.email, n.role,
       (SELECT COUNT(*) FROM support_tickets t WHERE t.deleted_at IS NULL AND t.assigned_to=n.id AND t.status IN ('open','in_progress')) +
       (SELECT COUNT(*) FROM guarantee_cases g WHERE g.assigned_to=n.id AND g.status='open') AS open_load
     FROM nexus_users n WHERE n.status='active' AND n.role IN (${marks})
     ORDER BY open_load ASC, CASE n.role WHEN 'support_admin' THEN 0 WHEN 'platform_admin' THEN 1 ELSE 2 END,
       n.created_at ASC LIMIT 1`, ...roles).catch(() => null);
  return row ?? null;
}
async function autoAssignee(db: D1Database) {
  const profile = await companyProfile(db).catch(() => null);
  if (profile && profile.supportAutoAssign === false) return null;
  return leastLoadedNexusAssignee(db);
}
async function createSupportTicket(db: D1Database, input: {
  userId?: string | null; vendorId?: string | null; claimId?: string | null;
  source: string; subject: string; body?: string | null; transcript?: string | null;
  category?: string; priority?: string;
  contactName?: string | null; contactPhone?: string | null; contactEmail?: string | null;
  spamScore?: number; spamFlags?: string[];
}) {
  const triage = triageSupport(input.subject, input.body ?? "", input.source);
  const category = input.category ?? triage.category;
  const priority = input.priority ?? triage.priority;
  const slaHours = priority === "urgent" ? 4 : priority === "high" ? 24 : priority === "normal" ? 72 : 120;
  const dueAt = new Date(Date.now() + slaHours * 3600_000).toISOString();
  const assignee = await autoAssignee(db);
  const id = newId("tkt"), now = nowIso();
  await run(db, `INSERT INTO support_tickets
    (id,user_id,vendor_id,claim_id,source,subject,body,transcript,status,category,priority,
     assigned_to,due_at,contact_name,contact_phone,contact_email,spam_score,spam_flags_json,
     created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,'open',?,?,?,?,?,?,?,?,?,?,?)`,
    id, input.userId ?? null, input.vendorId ?? null, input.claimId ?? null, input.source,
    input.subject, input.body ?? null, input.transcript ?? null, category, priority,
    assignee?.id ?? null, dueAt, input.contactName ?? null, input.contactPhone ?? null,
    input.contactEmail ?? null, input.spamScore ?? 0,
    input.spamFlags?.length ? JSON.stringify(input.spamFlags) : null, now, now);
  await run(db, `INSERT INTO support_ticket_messages
    (id,ticket_id,author_kind,author_id,visibility,body,created_at)
    VALUES (?,?, 'system', NULL, 'internal', ?, ?)`, newId("stm"), id,
    `Auto-triaged ${category} / ${priority}; SLA ${slaHours}h${assignee ? `; assigned to ${assignee.name}` : "; unassigned — assign in Nexus Support"}.`,
    now).catch(() => {});
  return { id, category, priority, dueAt, assignedTo: assignee?.id ?? null,
    assignedName: assignee?.name ?? null };
}
async function sweepSupportAssignments(db: D1Database) {
  // Backfill old/unassigned open work once Nexus opens Support. Critical
  // guarantee cases get finance/platform-capable owners where possible.
  const tickets = await all<any>(db,
    `SELECT id,subject,body,source FROM support_tickets
     WHERE deleted_at IS NULL AND status IN ('open','in_progress') AND (assigned_to IS NULL OR due_at IS NULL)
     ORDER BY created_at ASC LIMIT 100`).catch(() => []);
  for (const t of tickets) {
    const triage = triageSupport(t.subject, t.body ?? "", t.source);
    const assignee = await autoAssignee(db);
    await run(db, `UPDATE support_tickets SET category=COALESCE(NULLIF(category,'general'),?),
      priority=?, assigned_to=COALESCE(assigned_to,?), due_at=COALESCE(due_at,?), updated_at=?
      WHERE id=?`, triage.category, triage.priority, assignee?.id ?? null, triage.dueAt, nowIso(), t.id)
      .catch(() => {});
  }
  const guarantees = await all<any>(db,
    `SELECT id FROM guarantee_cases WHERE status='open' AND (assigned_to IS NULL OR due_at IS NULL)
     ORDER BY created_at ASC LIMIT 100`).catch(() => []);
  for (const g of guarantees) {
    const assignee = await leastLoadedNexusAssignee(db,
      ["finance_admin", "platform_admin", "nexus_super_admin", "support_admin"]);
    await run(db, `UPDATE guarantee_cases SET assigned_to=COALESCE(assigned_to,?),
      due_at=COALESCE(due_at,?), updated_at=? WHERE id=?`, assignee?.id ?? null,
      new Date(Date.now() + 24 * 3600_000).toISOString(), nowIso(), g.id).catch(() => {});
  }
}

// ---------------------------------------------------------------- health/site
app.get("/api/v1/health", (c) => c.json({ ok: true, service: "savegara-api", env: c.env.APP_ENV ?? "local" }));

/** Public site status: Coming Soon gate + honest notification channels.
 *  Push is NOT connected (no VAPID/FCM provider yet) — said plainly. */
export const NEARBY_HELP_DEFAULT = SITE_TEXT_DEFAULTS["nearby.help"];
/** Admin-editable copy (Nexus → Settings → Site text). Overrides live in
 *  site_settings.site_texts; defaults in shared/site-text.ts. The old
 *  single nearby_help_text key still works as a fallback. */
async function siteTextOverrides(db: D1Database): Promise<Record<string, string>> {
  const stored = await siteSetting(db, "site_texts").catch(() => null);
  const overrides = cleanSiteTextOverrides(stored);
  if (!overrides["nearby.help"]) {
    const legacy = await siteSetting(db, "nearby_help_text").catch(() => null);
    if (typeof legacy === "string" && legacy.trim() &&
        legacy.trim() !== NEARBY_HELP_DEFAULT)
      overrides["nearby.help"] = legacy.trim().slice(0, 1000);
  }
  return overrides;
}
async function siteTexts(db: D1Database): Promise<Record<string, string>> {
  return mergeSiteTexts(await siteTextOverrides(db));
}
async function nearbyHelpText(db: D1Database): Promise<string> {
  return (await siteTexts(db))["nearby.help"] ?? NEARBY_HELP_DEFAULT;
}
app.get("/api/v1/site-status", async (c) => c.json({
  company: publicCompanyProfile(await companyProfile(c.env.DB)),
  comingSoon: (await siteSetting(c.env.DB, "coming_soon")) === true,
  texts: await siteTexts(c.env.DB),
  nearbyHelpText: await nearbyHelpText(c.env.DB),
  notifications: {
    inApp: true,
    email: emailResetConfigured(c.env),
    push: { available: false,
      reason: "Push notifications are not connected yet (no push provider). In-app alerts" +
        (emailResetConfigured(c.env) ? " and claim emails" : "") + " are how SaveGara reaches you for now." },
  },
  points: POINTS_RULES,
  signupProtection: {
    emailAndMobileRequired: true,
    emailVerification: emailResetConfigured(c.env),
    // Honest: no SMS provider yet, so mobile is collected + unique at
    // signup but cannot be OTP-verified until a provider is connected.
    smsVerificationAvailable: smsProviderConnected(c.env),
    turnstileSiteKey: c.env.TURNSTILE_SITE_KEY?.trim() || null,
  },
}));

// Vendor agreement (growth-first, no binding period). Full text in
// docs/VENDOR_AGREEMENT.md; canonical sections hashed on acceptance.
app.get("/api/v1/vendor-contract", async (c) => c.json({
  version: CONTRACT_VERSION, title: CONTRACT_TITLE,
  sections: CONTRACT_SECTIONS, summaryNp: CONTRACT_SUMMARY_NP,
  onePage: CONTRACT_ONE_PAGE, fullClauses: CONTRACT_FULL_CLAUSES,
  downloads: CONTRACT_DOWNLOADS,
  contentHash: await sha256Hex(CONTRACT_CANONICAL_TEXT),
  draft: true, note: "Draft for Nepal lawyer review. No listing fee, no binding period, no exclusivity.",
}));
async function ensureCurrentContract(db: any) {
  const id = `contract_${CONTRACT_KIND}_${CONTRACT_VERSION}`;
  await run(db, `INSERT OR IGNORE INTO contracts (id, kind, version, title, body, created_at)
    VALUES (?, ?, ?, ?, ?, ?)`, id, CONTRACT_KIND, CONTRACT_VERSION, CONTRACT_TITLE, CONTRACT_CANONICAL_TEXT, nowIso());
  return id;
}
async function recordContractAcceptance(c: any, vendorId: string, signerName: string, sessionRef: string) {
  const contractId = await ensureCurrentContract(c.env.DB);
  const inserted: any = await run(c.env.DB, `INSERT OR IGNORE INTO contract_acceptances
      (id, vendor_id, contract_id, signer_name, content_hash, device_info, session_ref, accepted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    newId("acc"), vendorId, contractId, signerName,
    await sha256Hex(CONTRACT_CANONICAL_TEXT), c.req.header("user-agent") ?? null, sessionRef, nowIso());
  const acceptance = await contractAcceptance(c.env.DB, vendorId);
  const created = (inserted?.meta?.changes ?? 0) === 1;
  if (created) {
    const vendor = await first<any>(c.env.DB,
      "SELECT business_name, vendor_number FROM vendors WHERE id = ?", vendorId);
    const label = `${vendorNumberLabel(vendor?.vendor_number) ?? "New vendor"} ${vendor?.business_name ?? ""}`.trim();
    await notify(c.env.DB, "nexus", "nexus", "contract_signed",
      `Contract signed: ${label}`,
      `${signerName} signed vendor agreement v${CONTRACT_VERSION}. Next: Nexus Today -> ` +
      "Contract signed queue, check the signed copy, then Acknowledge & park partner in Vendors.",
      "vendor", vendorId);
  }
  return { acceptance, created };
}
async function contractAcceptance(db: any, vendorId: string) {
  const r = await first<any>(db,
    `SELECT ca.id, ca.signer_name, ca.content_hash, ca.accepted_at,
            ca.acknowledged_at, ca.acknowledged_by, ca.acknowledgement_note,
            nu.name AS acknowledged_by_name, ct.version
     FROM contract_acceptances ca JOIN contracts ct ON ct.id = ca.contract_id
     LEFT JOIN nexus_users nu ON nu.id = ca.acknowledged_by
     WHERE ca.vendor_id = ? AND ct.kind = ? AND ct.version = ?`, vendorId, CONTRACT_KIND, CONTRACT_VERSION);
  return r ? { id: r.id, signerName: r.signer_name, contentHash: r.content_hash,
    acceptedAt: r.accepted_at, version: r.version,
    acknowledgedAt: r.acknowledged_at ?? null,
    acknowledgedBy: r.acknowledged_by ?? null,
    acknowledgedByName: r.acknowledged_by_name ?? null,
    acknowledgementNote: r.acknowledgement_note ?? null,
    acknowledgementStatus: r.acknowledged_at ? "acknowledged" : "needs_acknowledgement" } : null;
}

/** What Nexus must do next for one partner. One answer, in order, so a
 *  signed contract never sits as a vague notification with no owner. */
function partnerNextAction(vendor: any, acceptance: any, setup?: any) {
  if (vendor.status === "pending_approval")
    return { code: "approve_vendor", owner: "nexus",
      label: acceptance ? "Approve or reject vendor" : "Approve vendor, then chase signature",
      detail: acceptance
        ? "Contract is signed. Check business details/documents, approve or reject, then acknowledge and park the signed copy."
        : "Vendor has not signed the current agreement yet. Approval alone does not allow publishing." };
  if (vendor.status === "suspended" || vendor.status === "rejected")
    return { code: "vendor_not_active", owner: "nexus",
      label: `Vendor is ${vendor.status}`,
      detail: "Signed copy stays parked in Vendors -> Manage. Reactivate only with a recorded reason." };
  if (!acceptance)
    return { code: "await_signature", owner: "vendor",
      label: "Waiting for vendor signature",
      detail: "Vendor signs in Vendor Portal -> Business. They can prepare drafts but cannot publish until signed." };
  if (!acceptance.acknowledgedAt)
    return { code: "acknowledge_contract", owner: "nexus",
      label: "Acknowledge & park signed contract",
      detail: "Open the signed copy, check signer/version, then acknowledge. The partner record stays in Vendors -> Manage." };
  const missing: string[] = [];
  if (setup) {
    if (!setup.pinnedBranches) missing.push("map pin");
    if (!setup.liveDeals) missing.push("first live offer");
    if (!setup.payoutConfigured) missing.push("payout details");
  }
  if (missing.length)
    return { code: "finish_setup", owner: "vendor",
      label: `Setup: ${missing.join(", ")}`,
      detail: "Contract is acknowledged. Help the vendor finish setup; no Nexus approval is waiting." };
  return { code: "partner_active", owner: "none",
    label: "Business Partner active",
    detail: "Contract acknowledged and parked. Nexus only handles exceptions from here." };
}
async function vendorSetup(db: any, vendorId: string) {
  const row = await first<any>(db,
    `SELECT
       (SELECT COUNT(*) FROM vendor_branches b WHERE b.vendor_id = v.id
          AND b.lat IS NOT NULL AND b.lng IS NOT NULL) pinned_branches,
       (SELECT COUNT(*) FROM deals d WHERE d.vendor_id = v.id
          AND d.status = 'live' AND d.deleted_at IS NULL) live_deals,
       (SELECT COUNT(*) FROM vendor_documents doc WHERE doc.vendor_id = v.id
          AND doc.status = 'verified') verified_documents,
       (SELECT COUNT(*) FROM vendor_documents doc WHERE doc.vendor_id = v.id
          AND doc.status = 'submitted') submitted_documents,
       v.payout_details_encrypted
     FROM vendors v WHERE v.id = ?`, vendorId);
  return { pinnedBranches: row?.pinned_branches ?? 0, liveDeals: row?.live_deals ?? 0,
    verifiedDocuments: row?.verified_documents ?? 0,
    submittedDocuments: row?.submitted_documents ?? 0,
    payoutConfigured: !!row?.payout_details_encrypted };
}
async function signedContractData(db: any, vendorId: string) {
  const vendor = await first<any>(db,
    "SELECT * FROM vendors WHERE id = ? AND deleted_at IS NULL", vendorId);
  if (!vendor) return null;
  const acceptance = await contractAcceptance(db, vendorId);
  if (!acceptance) return { vendor, acceptance: null, data: null };
  return { vendor, acceptance, data: {
    vendorNumber: vendorNumberLabel(vendor.vendor_number),
    businessName: vendor.business_name, ownerName: vendor.owner_name,
    email: vendor.email, mobile: vendor.mobile, category: vendor.category,
    vendorStatus: vendor.status, signerName: acceptance.signerName,
    acceptedAt: acceptance.acceptedAt, version: acceptance.version,
    contentHash: acceptance.contentHash,
    acknowledgedAt: acceptance.acknowledgedAt,
    acknowledgedByName: acceptance.acknowledgedByName,
    acknowledgementNote: acceptance.acknowledgementNote,
    clauses: CONTRACT_FULL_CLAUSES, summaryNp: CONTRACT_SUMMARY_NP,
  } };
}

/** Publish gate: drafts are always allowed (vendor can prepare), but an
 *  offer may go LIVE only when Nexus has approved the vendor AND the
 *  current vendor agreement is signed. Both, not either. */
async function publishGate(db: any, vendorId: string) {
  const vendor = await first<any>(db,
    "SELECT status, email_verified_at FROM vendors WHERE id = ?", vendorId)
    .catch(() => first<any>(db, "SELECT status FROM vendors WHERE id = ?", vendorId));
  const acceptance = await contractAcceptance(db, vendorId);
  const approved = vendor?.status === "active";
  const contractSigned = !!acceptance;
  // Pre-migration-025 rows have no column: undefined = not yet enforced.
  const emailVerified = vendor?.email_verified_at === undefined
    ? true : !!vendor.email_verified_at;
  const reasons: string[] = [];
  if (!approved) reasons.push(vendor?.status === "pending_approval"
    ? "waiting for Nexus approval" : `vendor status is ${vendor?.status ?? "unknown"}, not approved`);
  if (!contractSigned) reasons.push(`vendor agreement v${CONTRACT_VERSION} not signed yet (Business tab)`);
  if (!emailVerified) reasons.push("email not verified yet (open the verification link we emailed, or resend it in the Vendor Portal)");
  return { approved, contractSigned, emailVerified,
    canPublish: approved && contractSigned && emailVerified, reasons,
    draftReason: reasons.length ? `Draft only — ${reasons.join(" + ")}. Customers cannot see this yet.` : null };
}
/** A "Pending Nexus approval" notification is history once the vendor is
 *  approved/rejected/suspended — dismiss it so the Notifications list can
 *  never contradict the current Pending approval counter. */
async function resolvePendingApprovalNotifications(db: any, vendorId?: string) {
  const now = nowIso();
  await run(db, `UPDATE notifications SET dismissed_at = COALESCE(dismissed_at, ?),
      read_at = COALESCE(read_at, ?), archived_at = COALESCE(archived_at, ?),
      archive_reason = COALESCE(archive_reason, 'resolved')
    WHERE recipient_kind = 'nexus' AND kind = 'vendor_joined' AND dismissed_at IS NULL
      ${vendorId ? "AND entity_id = ?" : ""}
      AND NOT EXISTS (SELECT 1 FROM vendors v WHERE v.id = notifications.entity_id
        AND v.status = 'pending_approval' AND v.deleted_at IS NULL)`,
    ...(vendorId ? [now, now, now, vendorId] : [now, now, now])).catch(() => {});
}

const mapCategory = (r: any) => ({ id: r.id, name: r.name, slug: r.slug,
  sortOrder: r.sort_order, isHero: !!r.is_hero, parentId: r.parent_id ?? null,
  icon: r.icon ?? undefined, imageUrl: r.image_url ?? undefined,
  description: r.description ?? undefined, isActive: r.is_active == null ? true : !!r.is_active,
  dealCount: r.deal_count ?? undefined });
app.get("/api/v1/categories", async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT cat.*, (SELECT COUNT(DISTINCT d.id) FROM deals d
       LEFT JOIN deal_categories dc ON dc.deal_id=d.id
       LEFT JOIN categories dc_cat ON dc_cat.id=dc.category_id
       WHERE d.status='live' AND d.deleted_at IS NULL
         AND (dc.category_id=cat.id OR d.category_id=cat.id OR dc_cat.parent_id=cat.id)) AS deal_count
     FROM categories cat WHERE COALESCE(cat.is_active,1)=1
     ORDER BY cat.sort_order, cat.name`).catch(() =>
    all<any>(c.env.DB, "SELECT * FROM categories ORDER BY sort_order, name"));
  // Union DB rows with defaults so taxonomy is identical everywhere even
  // before migration 009 seeds every category.
  const bySlug = new Map<string, any>(rows.map((r: any) => [r.slug, mapCategory(r)]));
  for (const [id, name, slug, sortOrder, isHero] of DEFAULT_CATEGORIES)
    if (!bySlug.has(slug)) bySlug.set(slug, { id, name, slug, sortOrder, isHero: !!isHero, parentId: null, isActive: true, dealCount: 0 });
  const flat = [...bySlug.values()].sort((a: any, b: any) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const byId = new Map(flat.map((x: any) => [x.id, { ...x, children: [] as any[] }]));
  const tree: any[] = [];
  for (const node of byId.values()) {
    const parent = node.parentId ? byId.get(node.parentId) : null;
    if (parent && parent.id !== node.id) parent.children.push(node); else tree.push(node);
  }
  return c.json({ categories: flat, tree, source: rows.length ? "db" : "defaults" });
});

// ---------------------------------------------------------------- deals
const DEAL_SELECT = `
  SELECT d.*, v.business_name AS vendor_name, v.status AS vendor_status, v.commission_rate_bps AS vendor_commission_rate_bps, v.agreed_discount_bps AS vendor_agreed_discount_bps, v.opening_hours_json, v.holidays_json,
         cat.slug AS category_slug, cat.name AS category_name,
         b.area AS branch_area, b.city AS branch_city, b.lat AS branch_lat, b.lng AS branch_lng, b.address AS branch_address, b.municipality AS branch_municipality, b.ward AS branch_ward, b.tole AS branch_tole, b.landmark AS branch_landmark, b.directions_note AS branch_directions, b.plus_code AS branch_plus_code,
         (SELECT GROUP_CONCAT(cat2.slug) FROM deal_categories dc JOIN categories cat2 ON cat2.id=dc.category_id WHERE dc.deal_id=d.id) AS category_slugs,
         (SELECT COUNT(*) FROM saved_deals sd WHERE sd.deal_id=d.id) AS saved_count,
         COALESCE((SELECT AVG(rating) FROM reviews r WHERE r.deal_id = d.id AND r.status='published'), 0) AS rating,
         (SELECT COUNT(*) FROM reviews r WHERE r.deal_id = d.id AND r.status='published') AS review_count
  FROM deals d
  JOIN vendors v ON v.id = d.vendor_id
  LEFT JOIN categories cat ON cat.id = d.category_id
  LEFT JOIN vendor_branches b ON b.id = (
    SELECT bb.id FROM vendor_branches bb WHERE bb.vendor_id = d.vendor_id
    ORDER BY
      CASE WHEN d.branch_ids_json IS NOT NULL AND instr(d.branch_ids_json, bb.id) > 0 THEN 0
           WHEN d.branch_ids_json IS NULL THEN 1 ELSE 2 END,
      (bb.lat IS NOT NULL AND bb.lng IS NOT NULL) DESC,
      bb.is_primary DESC, bb.created_at ASC LIMIT 1)`;

/** photo_keys_json entries: an https image URL, or "r2:<key>" for a direct
 *  upload in the MEDIA bucket (served by this Worker at /media/<key>). */
const MAX_PHOTOS = 8;
function photoUrlsFrom(r: any): string[] {
  try {
    const keys = JSON.parse(r.photo_keys_json ?? "[]");
    if (!Array.isArray(keys)) return [];
    return keys.filter((k: any) => typeof k === "string").map((k: string) =>
      k.startsWith("https://") ? k : k.startsWith("r2:") ? `/media/${k.slice(3)}` : "")
      .filter(Boolean).slice(0, MAX_PHOTOS);
  } catch { return []; }
}
function photoUrlFrom(r: any): string | undefined { return photoUrlsFrom(r)[0]; }
function storedPhotos(urls: string[]): string | null {
  const stored = [...new Set(urls.map((u) => u.trim()).filter(Boolean))]
    .slice(0, MAX_PHOTOS)
    .map((u) => u.startsWith("/media/") ? `r2:${u.slice(7)}` : u);
  return stored.length ? JSON.stringify(stored) : null;
}
function storedPhoto(photoUrl: string | undefined): string | null {
  return photoUrl ? storedPhotos([photoUrl]) : null;
}
function storedKeys(json: any): string[] {
  try { const k = JSON.parse(json ?? "[]");
    return Array.isArray(k) ? k.filter((x: any) => typeof x === "string") : []; }
  catch { return []; }
}
/** Delete R2 objects for removed gallery photos — but never one another
 *  deal still references (a duplicated offer shares the source photo keys,
 *  so replacing the copy's picture must not break the original). */
async function deleteUnreferencedPhotos(c: any, removedKeys: string[], exceptDealId: string) {
  if (!c.env.MEDIA) return;
  for (const stored of removedKeys) {
    if (!stored.startsWith("r2:")) continue;
    const ref = await first<any>(c.env.DB,
      "SELECT id FROM deals WHERE id<>? AND deleted_at IS NULL AND photo_keys_json LIKE ? LIMIT 1",
      exceptDealId, `%${JSON.stringify(stored).slice(1, -1)}%`).catch(() => null);
    if (!ref) await c.env.MEDIA.delete(stored.slice(3)).catch(() => {});
  }
}

function parseJson(v: any) { try { return v ? JSON.parse(v) : undefined; } catch { return undefined; } }
function mapDeal(r: any) {
  const total = r.quantity_total ?? 0;
  const photoUrl = photoUrlFrom(r);
  return {
    id: r.id, title: r.title, description: r.description ?? undefined,
    vendorId: r.vendor_id, vendorName: r.vendor_name,
    category: r.category_slug ?? "all", categoryName: r.category_name ?? undefined,
    categories: r.category_slugs ? String(r.category_slugs).split(",")
      : (r.category_slug ? [r.category_slug] : []),
    dealType: r.deal_type ?? "discount", isFlash: r.deal_type === "flash_sale",
    discountPct: dealUsesSplit(r) && r.normal_price_paisa > 0
      ? Math.round(customerDiscountBps(r.agreed_discount_bps, r.commission_rate_bps ?? r.vendor_commission_rate_bps ?? 0) / 100)
      : (r.normal_price_paisa > 0
        ? Math.round((1 - r.deal_price_paisa / r.normal_price_paisa) * 100) : 0),
    savingsPaisa: dealUsesSplit(r)
      ? Math.max(0, (r.normal_price_paisa ?? 0)
        - lockedDealFeePaisa(r, 1) - (r.deal_price_paisa ?? 0))
      : Math.max(0, (r.normal_price_paisa ?? 0) - (r.deal_price_paisa ?? 0)),
    popularity: (r.quantity_claimed ?? 0) + (r.saved_count ?? 0),
    latitude: r.branch_lat ?? undefined, longitude: r.branch_lng ?? undefined,
    branchAddress: r.branch_address ?? undefined,
    address: (() => { const a = { area: r.branch_area ?? undefined, city: r.branch_city ?? undefined,
      municipality: r.branch_municipality ?? undefined, ward: r.branch_ward ?? undefined,
      tole: r.branch_tole ?? undefined, landmark: r.branch_landmark ?? undefined,
      directionsNote: r.branch_directions ?? undefined, address: r.branch_address ?? undefined,
      latitude: r.branch_lat ?? undefined, longitude: r.branch_lng ?? undefined,
      plusCode: r.branch_plus_code || (r.branch_lat != null && r.branch_lng != null ? encodePlusCode(r.branch_lat, r.branch_lng) : undefined) };
      return { ...a, formatted: formatNepalAddress(a), directionsUrl: googleDirectionsUrl(a) }; })(),
    area: r.branch_area ?? "", city: r.branch_city ?? "Kathmandu Valley",
    normalPricePaisa: r.normal_price_paisa, dealPricePaisa: r.deal_price_paisa,
    memberPricePaisa: r.member_price_paisa ?? undefined,
    quantityTotal: total, quantityLeft: Math.max(0, total - (r.quantity_claimed ?? 0)),
    rating: r.rating ? Number(r.rating) : undefined, reviewCount: r.review_count ?? 0,
    expiresAt: r.expires_at ?? undefined, paymentMode: r.payment_mode,
    tokenAmountPaisa: r.token_amount_paisa ?? undefined,
    commissionRateBps: r.commission_rate_bps ?? r.vendor_commission_rate_bps ?? 1000,
    agreedDiscountBps: r.agreed_discount_bps ?? r.vendor_agreed_discount_bps ?? null,
    customerDiscountBps: dealUsesSplit(r)
      ? customerDiscountBps(r.agreed_discount_bps, r.commission_rate_bps ?? r.vendor_commission_rate_bps ?? 0)
      : null,
    customerDiscountPct: dealUsesSplit(r)
      ? Math.round(customerDiscountBps(r.agreed_discount_bps, r.commission_rate_bps ?? r.vendor_commission_rate_bps ?? 0) / 100)
      : null,
    feeOverride: !!r.fee_override,
    feeModel: r.fee_model ?? "legacy",
    bookingFeePaisa: (r.fee_model === "booking_fee") ? lockedDealFeePaisa(r, 1) : 0,
    terms: r.terms_inclusions ?? undefined, redemptionMethod: r.redemption_method ?? undefined,
    cancellationPolicy: r.cancellation_policy ?? undefined,
    photoUrl, imageUrl: photoUrl, photoUrls: photoUrlsFrom(r),
    videoUrl: typeof r.video_key === "string" && r.video_key.startsWith("https://") ? r.video_key : undefined,
    priceProof: {
      status: r.price_proof_verified_at ? "verified" : r.price_proof_attested_at ? "attested" : "none",
      attestedAt: r.price_proof_attested_at ?? undefined,
      verifiedAt: r.price_proof_verified_at ?? undefined,
      source: r.price_proof_source ?? undefined,
    },
    openingHours: parseJson(r.opening_hours_json), holidays: parseJson(r.holidays_json),
    plusOnly: !!r.plus_member_only, earlyAccess: (r.plus_early_access_minutes ?? 0) > 0,
    earlyAccessMinutes: r.plus_early_access_minutes ?? 0,
    earlyAccessUntil: (r.plus_early_access_minutes ?? 0) > 0
      ? new Date(Date.parse(r.created_at) + r.plus_early_access_minutes * 60_000).toISOString() : undefined,
    peakPricePaisa: r.peak_price_paisa ?? undefined, offPeakPricePaisa: r.off_peak_price_paisa ?? undefined,
    deliveryAvailable: r.delivery_mode !== "visit", deliveryMode: r.delivery_mode,
    delivery: parseJson(r.delivery_json), bookable: !!r.bookable, acceptRequired: !!r.accept_required,
    status: r.status, createdAt: r.created_at,
  };
}

app.get("/api/v1/deals", async (c) => {
  const q = c.req.query();
  const where = ["d.status = 'live'", "v.status = 'active'", "d.deleted_at IS NULL",
    "(d.expires_at IS NULL OR d.expires_at > ?)"];
  const params: unknown[] = [nowIso()];
  if (q.search) { where.push("(d.title LIKE ? OR d.description LIKE ? OR v.business_name LIKE ? OR cat.name LIKE ? OR b.area LIKE ? OR b.city LIKE ? OR b.tole LIKE ? OR b.municipality LIKE ?)"); const s = `%${q.search}%`; params.push(s, s, s, s, s, s, s, s); }
  const catSlugs = (q.category ?? "").split(",").map((x) => x.trim()).filter((x) => x && x !== "all");
  if (catSlugs.length) {
    // Multi-category + subcategory roll-up: parent includes its children;
    // comma list = collection (e.g. dental,health).
    const ph = catSlugs.map(() => "?").join(",");
    where.push(`(cat.slug IN (${ph}) OR EXISTS (SELECT 1 FROM deal_categories dc
      JOIN categories cc ON cc.id=dc.category_id
      LEFT JOIN categories pc ON pc.id=cc.parent_id
      WHERE dc.deal_id=d.id AND (cc.slug IN (${ph}) OR pc.slug IN (${ph}))))`);
    params.push(...catSlugs, ...catSlugs, ...catSlugs);
  }
  if (q.flash === "1") where.push("d.deal_type='flash_sale'");
  if (q.deal_type) { where.push("d.deal_type=?"); params.push(q.deal_type); }
  if (q.max_price_paisa && Number.isFinite(+q.max_price_paisa)) { where.push("d.deal_price_paisa <= ?"); params.push(+q.max_price_paisa); }
  if (q.min_discount && Number.isFinite(+q.min_discount))
    { where.push("d.normal_price_paisa > 0 AND (1.0 - CAST(d.deal_price_paisa AS REAL)/d.normal_price_paisa)*100 >= ?"); params.push(+q.min_discount); }
  if (q.delivery === "1") where.push("d.delivery_mode IN ('delivery','both')");
  if (q.plus === "1") where.push("(d.plus_member_only = 1 OR d.member_price_paisa IS NOT NULL)");
  if (q.area) { const s = `%${q.area}%`; where.push("(b.area LIKE ? OR b.city LIKE ? OR b.tole LIKE ? OR b.municipality LIKE ? OR b.address LIKE ?)"); params.push(s, s, s, s, s); }
  if (q.min_price_paisa && Number.isFinite(+q.min_price_paisa)) { where.push("d.deal_price_paisa >= ?"); params.push(+q.min_price_paisa); }
  if (q.payment_mode && ["pay_at_venue","token","full_prepay"].includes(q.payment_mode)) { where.push("d.payment_mode = ?"); params.push(q.payment_mode); }
  if (q.bookable === "1") where.push("d.bookable = 1");
  if (q.ending_within_hours && Number.isFinite(+q.ending_within_hours)) {
    where.push("d.expires_at IS NOT NULL AND d.expires_at <= ?");
    params.push(new Date(Date.now() + Math.min(24*30, Math.max(1,+q.ending_within_hours))*3600_000).toISOString());
  }
  if (q.min_rating && Number.isFinite(+q.min_rating)) { where.push("COALESCE((SELECT AVG(rating) FROM reviews r WHERE r.deal_id=d.id AND r.status='published'),0) >= ?"); params.push(+q.min_rating); }
  const order = {
    discount: "CAST(d.deal_price_paisa AS REAL)/NULLIF(d.normal_price_paisa,0) ASC",
    ending: "(d.expires_at IS NULL) ASC, d.expires_at ASC",
    newest: "d.created_at DESC",
    price_low: "d.deal_price_paisa ASC",
    price_high: "d.deal_price_paisa DESC",
    rating: "(review_count > 0) DESC, rating DESC, review_count DESC, d.created_at DESC",
    trending: "d.quantity_claimed DESC, d.created_at DESC",
    savings: "(d.normal_price_paisa - d.deal_price_paisa) DESC",
    popularity: "(d.quantity_claimed + saved_count) DESC, d.created_at DESC",
  }[q.sort ?? "trending"] ?? "d.quantity_claimed DESC, d.created_at DESC";
  const limit = Math.min(100, Math.max(1, parseInt(q.limit ?? "50") || 50));
  const offset = Math.min(10000, Math.max(0, parseInt(q.offset ?? "0") || 0));
  const rows = await all<any>(c.env.DB, `${DEAL_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ? OFFSET ?`, ...params, limit, offset);
  const matching = await first<any>(c.env.DB,
    `SELECT COUNT(*) n FROM (${DEAL_SELECT} WHERE ${where.join(" AND ")})`, ...params);
  const total = await first<any>(c.env.DB,
    `SELECT COUNT(*) n FROM deals d JOIN vendors v ON v.id=d.vendor_id
     WHERE d.status='live' AND v.status='active' AND d.deleted_at IS NULL
       AND (d.expires_at IS NULL OR d.expires_at > ?)`, nowIso());
  const totalMatching = matching?.n ?? rows.length;
  return c.json({ deals: rows.map(mapDeal), totalLive: total?.n ?? rows.length,
    totalMatching, limit, offset, pageSize: limit,
    page: Math.floor(offset / limit) + 1,
    totalPages: Math.max(1, Math.ceil(totalMatching / limit)) });
});


// ---- nearby deals (GPS): coordinates are used for this query only and
// never stored or logged. No geocoding provider: preset areas + text search.
export const LOCATION_PRESETS = [
  { id: "thamel", label: "Thamel, Kathmandu", lat: 27.7154, lng: 85.3123 },
  { id: "new-road", label: "New Road, Kathmandu", lat: 27.7041, lng: 85.3120 },
  { id: "baneshwor", label: "Baneshwor, Kathmandu", lat: 27.6892, lng: 85.3350 },
  { id: "boudha", label: "Boudha, Kathmandu", lat: 27.7215, lng: 85.3620 },
  { id: "patan", label: "Patan, Lalitpur", lat: 27.6588, lng: 85.3247 },
  { id: "bhaktapur", label: "Bhaktapur", lat: 27.6710, lng: 85.4298 },
  { id: "kirtipur", label: "Kirtipur", lat: 27.6792, lng: 85.2773 },
  { id: "balaju", label: "Balaju, Kathmandu", lat: 27.73205, lng: 85.304 },
  { id: "pokhara", label: "Pokhara", lat: 28.2096, lng: 83.9856 },
] as const;
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371, rad = (d: number) => d * Math.PI / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
app.get("/api/v1/locations/presets", (c) => c.json({
  presets: LOCATION_PRESETS.map((x) => ({ ...x, plusCode: encodePlusCode(x.lat, x.lng) })),
  note: "Free-pin addressing: GPS pin + ward/tole/landmark + Plus Code. No postcode, no paid Maps API needed.",
  privacy: "Your GPS coordinates are sent only to calculate distances for this search; SaveGara does not store them.",
  googleMaps: { directionsLinks: "free", apiConfigured: !!(c.env as Env).GOOGLE_MAPS_API_KEY,
    note: "Paid Google Maps Platform API is optional later (free monthly caps, then per-1,000 pricing; set quotas/budget alerts first)." },
}));
app.get("/api/v1/deals/nearby", async (c) => {
  const q = c.req.query();
  const preset = LOCATION_PRESETS.find((x) => x.id === q.preset);
  const lat = preset?.lat ?? parseFloat(q.lat ?? ""), lng = preset?.lng ?? parseFloat(q.lng ?? "");
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    return c.json({ error: "validation", message: "Provide lat & lng, or a preset location" }, 422);
  const radiusKm = q.radius_miles ? parseFloat(q.radius_miles) * 1.609344
    : parseFloat(q.radius_km ?? "10");
  if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 500)
    return c.json({ error: "validation", message: "Radius must be between 0 and 500 km" }, 422);
  const rows = await all<any>(c.env.DB,
    `${DEAL_SELECT} WHERE d.status='live' AND v.status='active' AND d.deleted_at IS NULL
       AND (d.expires_at IS NULL OR d.expires_at > ?)
     LIMIT 500`, nowIso());
  // A deal is located by its NEAREST pinned branch that the deal is valid
  // at (branch_ids_json NULL = all branches) — not only the primary
  // branch. A pin saved on any branch must make the deal findable, and a
  // multi-branch deal must show for each branch's neighbourhood.
  const branchRows = await all<any>(c.env.DB,
    "SELECT * FROM vendor_branches WHERE lat IS NOT NULL AND lng IS NOT NULL").catch(() => []);
  const pinnedByVendor = new Map<string, any[]>();
  for (const b of branchRows) {
    const list = pinnedByVendor.get(b.vendor_id) ?? [];
    list.push(b); pinnedByVendor.set(b.vendor_id, list);
  }
  const nearestBranch = (r: any) => {
    let valid: string[] | null = null;
    try { const parsed = JSON.parse(r.branch_ids_json ?? "null");
      if (Array.isArray(parsed) && parsed.length) valid = parsed.map(String); } catch { /* all branches */ }
    const candidates = (pinnedByVendor.get(r.vendor_id) ?? [])
      .filter((b) => !valid || valid.includes(b.id))
      .map((b) => ({ b, distanceKm: haversineKm(lat, lng, b.lat, b.lng) }))
      .sort((x, y) => x.distanceKm - y.distanceKm);
    return candidates[0] ?? null;
  };
  const located = rows.map((r) => ({ r, nearest: nearestBranch(r) }));
  const allNearby = located
    .filter((x) => x.nearest && x.nearest.distanceKm <= radiusKm)
    .map(({ r, nearest }) => {
      const b = nearest!.b;
      const row = { ...r, branch_area: b.area, branch_city: b.city, branch_lat: b.lat,
        branch_lng: b.lng, branch_address: b.address, branch_municipality: b.municipality,
        branch_ward: b.ward, branch_tole: b.tole, branch_landmark: b.landmark,
        branch_directions: b.directions_note, branch_plus_code: b.plus_code };
      const distanceKm = nearest!.distanceKm;
      return { ...mapDeal(row), branchId: b.id, branchName: b.name,
        distanceKm: Math.round(distanceKm * 100) / 100,
        distanceMiles: Math.round(distanceKm / 1.609344 * 100) / 100 };
    })
    .sort((a, b) => a.distanceKm - b.distanceKm);
  // Deal lists display max 12 at a time with numbered pagination.
  const pageSize = Math.min(12, Math.max(1, parseInt(q.limit ?? "12") || 12));
  const totalPages = Math.max(1, Math.ceil(allNearby.length / pageSize));
  const page = Math.min(totalPages, Math.max(1, parseInt(q.page ?? "1") || 1));
  const deals = allNearby.slice((page - 1) * pageSize, page * pageSize);
  // STRICT radius: only pinned deals inside the radius are "nearby".
  // Unpinned deals are NOT mixed in (a Thamel deal must never appear for
  // Pokhara/Kirtipur 1 mile). They are returned only on explicit
  // include_unlocated=1, for a separate, clearly-labelled section.
  const unlocatedRows = located.filter((x) => !x.nearest).map((x) => x.r);
  const areaWord = (preset?.label ?? "").split(",")[0].toLowerCase();
  const unlocatedDeals = unlocatedRows.map((r) => ({ ...mapDeal(r),
      areaMatch: !!areaWord && [r.branch_area, r.branch_tole, r.branch_municipality, r.branch_city]
        .some((x: any) => x && String(x).toLowerCase().includes(areaWord)) }))
    .sort((a: any, b: any) => Number(b.areaMatch) - Number(a.areaMatch));
  const includeUnlocated = q.include_unlocated === "1";
  const unlocatedTotalPages = Math.max(1, Math.ceil(unlocatedDeals.length / pageSize));
  const unlocatedPage = Math.min(unlocatedTotalPages,
    Math.max(1, parseInt(q.unlocated_page ?? "1") || 1));
  return c.json({ deals, totalNearby: allNearby.length, page, pageSize, totalPages,
    radiusKm, centre: { lat, lng, label: preset?.label },
    // Map pins cover every deal in the radius. The list below stays paged.
    pins: allNearby.map((d) => ({ dealId: d.id, title: d.title, vendorName: d.vendorName,
      lat: d.latitude, lng: d.longitude, distanceKm: d.distanceKm, distanceMiles: d.distanceMiles })),
    strictRadius: true,
    unlocatedDeals: includeUnlocated
      ? unlocatedDeals.slice((unlocatedPage - 1) * pageSize, unlocatedPage * pageSize) : [],
    unlocatedLiveDeals: unlocatedDeals.length, unlocatedPage, unlocatedTotalPages,
    privacy: "Coordinates used for this search only; not stored." });
});
// Personalised recommendations: saved/claimed categories first, then
// discount + popularity. Guests get biggest-discount picks, labelled.
app.get("/api/v1/recommendations", async (c) => {
  const session = c.get("session");
  let preferred: string[] = [];
  if (session?.kind === "customer" && session.userId) {
    const rows = await all<any>(c.env.DB,
      `SELECT cat.slug, COUNT(*) n FROM (
         SELECT deal_id FROM saved_deals WHERE user_id=?
         UNION ALL SELECT deal_id FROM claims WHERE user_id=?) x
       JOIN deals d ON d.id=x.deal_id
       LEFT JOIN deal_categories dc ON dc.deal_id=d.id
       LEFT JOIN categories cat ON cat.id=COALESCE(dc.category_id, d.category_id)
       WHERE cat.slug IS NOT NULL GROUP BY cat.slug ORDER BY n DESC LIMIT 5`,
      session.userId, session.userId).catch(() => []);
    preferred = rows.map((r) => r.slug);
  }
  const rows = await all<any>(c.env.DB,
    `${DEAL_SELECT} WHERE d.status='live' AND v.status='active' AND d.deleted_at IS NULL
       AND (d.expires_at IS NULL OR d.expires_at > ?) LIMIT 200`, nowIso());
  const scored = rows.map((r) => {
    const deal = mapDeal(r);
    const match = deal.categories.find((x: string) => preferred.includes(x));
    return { ...deal, reason: match ? `Because you saved/claimed ${match} deals`
        : deal.discountPct >= 40 ? "Biggest discount right now" : "Popular near you",
      _score: (match ? 1000 : 0) + deal.discountPct * 4 + deal.popularity };
  }).sort((a, b) => b._score - a._score).slice(0, 12)
    .map(({ _score, ...d }) => d);
  return c.json({ deals: scored, personalised: preferred.length > 0, preferredCategories: preferred });
});

app.get("/api/v1/deals/:id", async (c) => {
  const row = await first<any>(c.env.DB, `${DEAL_SELECT} WHERE d.id = ? AND d.deleted_at IS NULL`, c.req.param("id"));
  if (!row || row.status !== "live" || row.vendor_status !== "active")
    return c.json({ error: "not_found", message: "Deal not found or not live" }, 404);
  const slots = await all<any>(c.env.DB,
    "SELECT * FROM deal_slots WHERE deal_id = ? ORDER BY slot_date, starts_at", row.id);
  const branches = await all<any>(c.env.DB,
    "SELECT id, name, area, city, address, municipality, ward, tole, landmark, directions_note, plus_code, lat, lng FROM vendor_branches WHERE vendor_id = ? ORDER BY is_primary DESC", row.vendor_id);
  return c.json({
    deal: {
      ...mapDeal(row),
      bookableSlots: slots.map((s) => ({
        id: s.id, date: s.slot_date, startsAt: s.starts_at, endsAt: s.ends_at,
        label: `${s.slot_date} ${s.starts_at}`, capacity: s.capacity,
        capacityLeft: Math.max(0, s.capacity - s.booked), isPeak: !!s.is_peak, branchId: s.branch_id,
      })),
      branches: branches.map((b: any) => { const a = { area: b.area ?? undefined, city: b.city,
        municipality: b.municipality ?? undefined, ward: b.ward ?? undefined, tole: b.tole ?? undefined,
        landmark: b.landmark ?? undefined, directionsNote: b.directions_note ?? undefined,
        address: b.address ?? undefined, latitude: b.lat ?? undefined, longitude: b.lng ?? undefined,
        plusCode: b.plus_code || (b.lat != null && b.lng != null ? encodePlusCode(b.lat, b.lng) : undefined) };
        return { id: b.id, name: b.name, ...a, formatted: formatNepalAddress(a), directionsUrl: googleDirectionsUrl(a) }; }),
    },
  });
});


// ------------------------------------------------- signup spam protection
// From day one: BOTH email + mobile are required to open an account.
// Email is verified by a one-time link (Resend). Mobile is collected and
// unique now; OTP verification of the mobile waits for an SMS provider
// (honest gap — never faked). Layers: disposable-email block, canonical
// email duplicate check (+tag / Gmail dots), honeypot, optional
// Cloudflare Turnstile, per-IP + per-identifier signup rate limits, and
// unverified-account limits (below) so a spam account can do very little.
export const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "mailinator.com","tempmail.com","temp-mail.org","temp-mail.io","guerrillamail.com",
  "guerrillamail.net","sharklasers.com","10minutemail.com","10minutemail.net",
  "yopmail.com","yopmail.net","throwawaymail.com","fakeinbox.com","getnada.com",
  "nada.email","maildrop.cc","trashmail.com","trashmail.net","mohmal.com",
  "emailondeck.com","tempinbox.com","mytemp.email","burnermail.io","dispostable.com",
  "mailnesia.com","spamgourmet.com","mintemail.com","mailcatch.com","inboxkitten.com",
  "tempr.email","discard.email","anonaddy.me","33mail.com","spam4.me","binkmail.com",
  "safetymail.info","filzmail.com","wegwerfmail.de","einrot.com","kurzepost.de",
]);
export function canonicalEmail(email: string): string {
  const [localRaw, domainRaw] = email.trim().toLowerCase().split("@");
  if (!localRaw || !domainRaw) return email.trim().toLowerCase();
  let local = localRaw.split("+")[0];
  let domain = domainRaw;
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replaceAll(".", "");
  return `${local}@${domain}`;
}
export function isDisposableEmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) return true;
  // subdomains of disposable providers (x.mailinator.com etc.)
  return [...DISPOSABLE_EMAIL_DOMAINS].some((d) => domain.endsWith(`.${d}`));
}
const spamFields = {
  // Honeypot: real forms keep this hidden + empty; bots fill every field.
  website: z.string().max(200).optional(),
  turnstileToken: z.string().max(4096).optional(),
};
async function signupGuard(c: AppContext, kind: "customer" | "vendor",
  email: string, mobile: string,
  input: { website?: string; turnstileToken?: string }): Promise<Response | null> {
  if (input.website?.trim())
    return c.json({ error: "spam_blocked", message: "Signup blocked. If you are a real person, leave the hidden field empty and try again." }, 422);
  if (isDisposableEmail(email))
    return c.json({ error: "disposable_email",
      message: "Please use a real email address — temporary/disposable inboxes cannot open a SaveGara account." }, 422);
  // Optional Turnstile: enforced only when the secret is configured.
  if (c.env.TURNSTILE_SECRET_KEY?.trim()) {
    if (!input.turnstileToken)
      return c.json({ error: "captcha_required", message: "Please complete the human check and try again." }, 422);
    try {
      const ip = c.req.header("cf-connecting-ip") ?? undefined;
      const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ secret: c.env.TURNSTILE_SECRET_KEY.trim(),
          response: input.turnstileToken, ...(ip ? { remoteip: ip } : {}) }),
        signal: AbortSignal.timeout(10_000),
      });
      const data = await res.json().catch(() => ({})) as any;
      if (!data?.success)
        return c.json({ error: "captcha_failed", message: "Human check failed. Please try again." }, 422);
    } catch {
      return c.json({ error: "captcha_failed", message: "Human check could not be verified. Please try again." }, 422);
    }
  }
  // Rate limits via auth_attempts (migration 024): max 10 signups/hour/IP,
  // max 5/hour for the same email+mobile. Graceful pre-migration.
  const ip = c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const idHash = await sha256Hex(`savegara-signup:${kind}:${canonicalEmail(email)}:${mobile}`);
  const ipHash = await sha256Hex(`savegara-signup-ip:${ip}`);
  const since = new Date(Date.now() - 3600_000).toISOString();
  const byIp = await first<any>(c.env.DB,
    `SELECT COUNT(*) n FROM auth_attempts WHERE kind=? AND ip_hash=? AND created_at>?`,
    `signup_${kind}`, ipHash, since).catch(() => null);
  const byId = await first<any>(c.env.DB,
    `SELECT COUNT(*) n FROM auth_attempts WHERE kind=? AND identifier_hash=? AND created_at>?`,
    `signup_${kind}`, idHash, since).catch(() => null);
  if ((byIp?.n ?? 0) >= 10 || (byId?.n ?? 0) >= 5)
    return c.json({ error: "rate_limited",
      message: "Too many signup attempts. Wait an hour, or sign in if you already have an account." }, 429);
  await run(c.env.DB,
    "INSERT INTO auth_attempts (id,kind,identifier_hash,ip_hash,success,created_at) VALUES (?,?,?,?,0,?)",
    newId("auth"), `signup_${kind}`, idHash, ipHash, nowIso()).catch(() => {});
  return null;
}

export const EMAIL_VERIFICATION_HOURS = 24;
/** Issue a fresh verification link (invalidates older ones) and email it.
 *  Returns whether the email was actually accepted by Resend. The plain
 *  token is returned ONLY outside production (tests), like OTP test mode. */
async function issueEmailVerification(c: AppContext, kind: "customer" | "vendor",
  accountId: string, name: string, email: string) {
  const token = randomToken(32), id = newId("evf"), now = nowIso();
  const expiresAt = new Date(Date.now() + EMAIL_VERIFICATION_HOURS * 3600_000).toISOString();
  await run(c.env.DB,
    `UPDATE email_verification_tokens SET invalidated_at=?
      WHERE account_kind=? AND account_id=? AND used_at IS NULL AND invalidated_at IS NULL`,
    now, kind, accountId).catch(() => {});
  await run(c.env.DB,
    `INSERT INTO email_verification_tokens
       (id, account_kind, account_id, email, token_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id, kind, accountId, email, await sha256Hex(token), expiresAt, now);
  const base = (c.env.APP_BASE_URL ?? "https://app.savegara.com").replace(/\/+$/, "");
  const sent = await sendEmailVerificationEmail(c.env, {
    to: email, name, kind, verifyUrl: `${base}/verify-email?token=${token}`,
    expiresInHours: EMAIL_VERIFICATION_HOURS, idempotencyKey: id });
  return { sent: sent.ok, expiresInHours: EMAIL_VERIFICATION_HOURS,
    ...(c.env.APP_ENV !== "production" ? { testToken: token } : {}) };
}
function emailVerificationState(sent: boolean) {
  return { required: true, verified: false, sent,
    expiresInHours: EMAIL_VERIFICATION_HOURS,
    message: sent
      ? `We emailed a verification link — open it within ${EMAIL_VERIFICATION_HOURS} hours to verify your email. Check spam/promotions if you cannot see it.`
      : "Your account is created, but the verification email could not be sent right now. Sign in and tap Resend verification email.",
    phone: { required: true, verified: false, smsVerificationAvailable: false,
      message: "Mobile number is saved. SMS verification is not connected yet — token/prepay deals open once it is." } };
}
/** Unverified customer limits: browse/save freely, but money/rewards/
 *  support/community need a verified email. Pay-at-venue: 1 active claim. */
async function customerEmailVerified(db: any, userId: string): Promise<boolean> {
  const u = await first<any>(db, "SELECT email_verified_at FROM users WHERE id=?", userId)
    .catch(() => null);
  return !!u?.email_verified_at;
}
const emailVerifyRequired = (c: AppContext, what: string) => c.json({
  error: "email_verification_required",
  message: `Verify your email first to ${what}. Open the link we emailed you, or resend it from your profile.` }, 403);

// ---------------------------------------------------------------- customer auth
const SIGNUP_INTERESTS = ["dental", "health", "food", "spa", "stays", "education",
  "schools", "recreation", "groceries", "salon", "fitness", "transport", "lifestyle",
  "fashion", "beauty", "electronics", "entertainment", "travel"] as const;
const customerSignup = z.object({
  name: z.string().trim().min(2).max(80),
  mobile: mobileSchema,
  // Both email + mobile are required from day one (spam filter).
  email: emailSchema,
  ...spamFields,
  address: z.object({
    label: z.string().trim().min(1).max(40).default("Home"),
    area: z.string().trim().max(80).optional(),
    municipality: z.string().trim().max(80).optional(),
    ward: z.string().trim().max(20).optional(),
    tole: z.string().trim().max(80).optional(),
    landmark: z.string().trim().max(160).optional(),
    directionsNote: z.string().trim().max(300).optional(),
    city: z.string().trim().max(80).default("Kathmandu Valley"),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  }).optional(),
  interestCategorySlugs: z.array(z.enum(SIGNUP_INTERESTS)).max(18).default([]),
  password: passwordSchema,
  consent: z.literal(true, { message: "Terms/privacy consent required" }),
  referralCode: z.string().trim().max(20).optional(),
});

app.post("/api/v1/auth/customer/signup", async (c) => {
  const input = await body(c, customerSignup);
  if (isResponse(input)) return input;
  const guard = await signupGuard(c, "customer", input.email, input.mobile, input);
  if (guard) return guard;
  const canonical = canonicalEmail(input.email);
  // 98… and +97798… are the same phone: refuse a second account for it.
  const otherMobile = otherNepalMobileForm(input.mobile) ?? input.mobile;
  const existing = await first(c.env.DB,
    `SELECT id FROM users WHERE mobile = ? OR mobile = ? OR email = ?
       OR email_canonical = ?`,
    input.mobile, otherMobile, input.email, canonical).catch(() => first(c.env.DB,
    "SELECT id FROM users WHERE mobile = ? OR mobile = ? OR email = ?", input.mobile, otherMobile, input.email));
  if (existing) return c.json({ error: "conflict", message: "Mobile or email already registered" }, 409);
  const id = newId("usr"), now = nowIso();
  await run(c.env.DB,
    `INSERT INTO users (id, name, mobile, email, email_canonical, password_hash, referral_code, consent_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, input.name, input.mobile, input.email, canonical, await hashPassword(input.password),
    `SG${randomDigits(6)}`, now, now, now).catch(async (e: any) => {
      if (!String(e?.message ?? e).includes("email_canonical")) throw e;
      await run(c.env.DB,
        `INSERT INTO users (id, name, mobile, email, password_hash, referral_code, consent_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, input.name, input.mobile, input.email, await hashPassword(input.password),
        `SG${randomDigits(6)}`, now, now, now);
    });
  const signupAddress = input.address;
  if (signupAddress && (signupAddress.area || signupAddress.municipality || signupAddress.ward ||
      signupAddress.tole || signupAddress.landmark || signupAddress.directionsNote ||
      signupAddress.lat != null)) {
    await run(c.env.DB, `INSERT INTO customer_addresses
      (id, user_id, label, recipient, mobile, municipality, ward, tole, area, city,
       landmark, directions_note, address, lat, lng, plus_code, is_default, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 1, ?, ?)`,
      newId("adr"), id, signupAddress.label, input.name, input.mobile,
      signupAddress.municipality ?? null, signupAddress.ward ?? null,
      signupAddress.tole ?? null, signupAddress.area ?? null, signupAddress.city,
      signupAddress.landmark ?? null, signupAddress.directionsNote ?? null,
      signupAddress.lat ?? null, signupAddress.lng ?? null,
      signupAddress.lat != null && signupAddress.lng != null
        ? encodePlusCode(signupAddress.lat, signupAddress.lng) : null, now, now);
  }
  for (const slug of [...new Set(input.interestCategorySlugs)]) {
    await run(c.env.DB, `INSERT INTO deal_alerts
      (id, user_id, keyword, category_slug, max_price_paisa, quiet_hours, created_at)
      VALUES (?, ?, NULL, ?, NULL, NULL, ?)`, newId("alr"), id, slug, now);
  }
  if (input.referralCode) {
    const referrer = await first<any>(c.env.DB,
      "SELECT id FROM users WHERE referral_code=? AND status='active'", input.referralCode.toUpperCase());
    if (referrer && referrer.id !== id) {
      await run(c.env.DB, "UPDATE users SET referred_by=? WHERE id=?", referrer.id, id);
      await run(c.env.DB, `INSERT OR IGNORE INTO referrals
        (id, referrer_user_id, referred_user_id, code, status, points_each, created_at)
        VALUES (?, ?, ?, ?, 'pending', 100, ?)`,
        newId("ref"), referrer.id, id, input.referralCode.toUpperCase(), now).catch(() => {});
      await notify(c.env.DB, "customer", referrer.id, "referral_joined", "Your friend joined 🎉",
        `${input.name} joined with your invite. You both get 100 points after their first redemption.`,
        "referral", id);
    }
  }
  const token = await createSession(c, { userId: id });
  await activity(c.env.DB, "customer", id, "customer_joined", "user", id, `${input.name} joined`);
  const verification = await issueEmailVerification(c, "customer", id, input.name, input.email)
    .catch(() => ({ sent: false, expiresInHours: EMAIL_VERIFICATION_HOURS }));
  return c.json({ user: { id, name: input.name, mobile: input.mobile, email: input.email,
      mobileVerified: false, emailVerified: false }, token,
    emailVerification: { ...emailVerificationState(verification.sent),
      ...(verification as any).testToken ? { testToken: (verification as any).testToken } : {} } }, 201);
});

// Login throttling (migration 024): 10 failures / 15 min per account+IP.
// Graceful if migration not yet run (deploy order still: migration first).
async function loginThrottle(c: AppContext, kind: string, identifier: string) {
  const ip = c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const idHash = await sha256Hex(`savegara-login:${kind}:${identifier.toLowerCase()}`);
  const ipHash = await sha256Hex(`savegara-login-ip:${ip}`);
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const row = await first<any>(c.env.DB,
    `SELECT COUNT(*) n FROM auth_attempts WHERE kind=? AND identifier_hash=? AND ip_hash=?
       AND success=0 AND created_at>?`, kind, idHash, ipHash, since).catch(() => null);
  return {
    blocked: (row?.n ?? 0) >= 10,
    async record(success: boolean) {
      await run(c.env.DB,
        "INSERT INTO auth_attempts (id,kind,identifier_hash,ip_hash,success,created_at) VALUES (?,?,?,?,?,?)",
        newId("auth"), kind, idHash, ipHash, success ? 1 : 0, nowIso()).catch(() => {});
      if (success) await run(c.env.DB,
        "DELETE FROM auth_attempts WHERE kind=? AND identifier_hash=? AND success=0",
        kind, idHash).catch(() => {});
    },
  };
}
const tooManyLogins = (c: AppContext) => c.json({ error: "rate_limited",
  message: "Too many failed sign-in attempts. Wait 15 minutes or reset your password." }, 429);

const loginSchema = z.object({
  identifier: z.string().trim().min(3), // mobile or email
  password: z.string().min(1),
});

app.post("/api/v1/auth/customer/login", async (c) => {
  const input = await body(c, loginSchema);
  if (isResponse(input)) return input;
  const throttle = await loginThrottle(c, "customer", input.identifier);
  if (throttle.blocked) return tooManyLogins(c);
  const ident = input.identifier.replace(/[\s-]/g, "");
  const user = await first<any>(c.env.DB,
    "SELECT * FROM users WHERE (mobile = ? OR email = ?) AND status = 'active' AND deleted_at IS NULL",
    ident, input.identifier.toLowerCase());
  if (!user || !(await verifyPassword(input.password, user.password_hash))) {
    await throttle.record(false);
    return c.json({ error: "unauthorized", message: "Wrong mobile/email or password" }, 401);
  }
  await throttle.record(true);
  const token = await createSession(c, { userId: user.id });
  return c.json({ user: publicUser(user), token });
});

function publicUser(u: any) {
  return {
    id: u.id, name: u.name, mobile: u.mobile, email: u.email,
    mobileVerified: !!u.mobile_verified_at, emailVerified: !!u.email_verified_at,
    pointsBalance: u.points_balance ?? 0, referralCode: u.referral_code,
  };
}

app.post("/api/v1/auth/logout", logout);

app.get("/api/v1/me", async (c) => {
  // Guest probe: no credential presented = signed out (200, user null),
  // not a 401 console error on every landing load. A presented but
  // invalid/revoked credential still 401s; wrong account kind 403s.
  const session = c.get("session");
  if (!session) {
    const presented = Boolean(c.req.header("authorization")) ||
      /(?:^|;\s*)sg_session=/.test(c.req.header("cookie") ?? "");
    if (presented) return c.json({ error: "unauthorized", message: "Sign in required" }, 401);
    return c.json({ user: null, plus: null });
  }
  if (session.kind !== "customer")
    return c.json({ error: "forbidden", message: "Requires customer account" }, 403);
  const user = await first<any>(c.env.DB, "SELECT * FROM users WHERE id = ?", session.userId);
  if (!user) return c.json({ error: "not_found" }, 404);
  const plus = await first<any>(c.env.DB,
    "SELECT plan, status, expires_at FROM plus_subscriptions WHERE user_id = ? AND status='active' ORDER BY expires_at DESC", user.id);
  return c.json({ user: publicUser(user), plus: plus ?? null });
});

// OTP — test mode until SMS/email provider connected. Code returned only
// outside production, clearly labelled; production refuses honestly.
const otpSend = z.object({ destination: z.string().trim().min(3), channel: z.enum(["sms", "email"]).default("sms") });
app.post("/api/v1/auth/otp/send", requireKind("customer"), async (c) => {
  const input = await body(c, otpSend);
  if (isResponse(input)) return input;
  const destination = input.channel === "sms" ? input.destination.replace(/[\s-]/g, "") : input.destination.toLowerCase();
  if (input.channel === "sms" && !mobileSchema.safeParse(destination).success)
    return c.json({ error: "validation", message: "Invalid mobile number" }, 422);
  // A code only verifies the account's own mobile/email, never an arbitrary one.
  const account = await first<any>(c.env.DB, "SELECT mobile, email FROM users WHERE id = ?", c.get("session")!.userId);
  const own = input.channel === "sms" ? account?.mobile : account?.email;
  if (!own || destination !== own)
    return c.json({ error: "validation", message: "Code can only be sent to your account mobile/email" }, 422);
  // SMS is sent only when a gateway is configured. Otherwise production
  // refuses honestly and never returns the code.
  const smsReady = smsProviderConnected(c.env);
  if (c.env.APP_ENV === "production" && input.channel === "sms" && !smsReady)
    return c.json({ ok: false, error: "provider_not_connected", message: "SMS provider not connected yet, so mobile verification is not available. Verify your email instead: a verified email is enough to book and pay the deposit." }, 501);
  if (c.env.APP_ENV === "production" && input.channel === "email" && !emailResetConfigured(c.env))
    return c.json({ ok: false, error: "provider_not_connected", message: "Email sending is not configured yet." }, 501);
  const recent = await first<any>(c.env.DB,
    "SELECT created_at FROM otp_codes WHERE destination = ? AND consumed_at IS NULL ORDER BY created_at DESC", destination);
  if (recent && Date.now() - Date.parse(recent.created_at) < 60_000)
    return c.json({ error: "rate_limited", message: "Wait 60 seconds before resending" }, 429);
  const code = randomDigits(6);
  await run(c.env.DB,
    `INSERT INTO otp_codes (id, user_id, destination, channel, code_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    newId("otp"), c.get("session")!.userId, destination, input.channel,
    await sha256Hex(code), new Date(Date.now() + 5 * 60_000).toISOString(), nowIso());
  if (c.env.APP_ENV === "production" && input.channel === "sms") {
    const sent = await fetch(c.env.SMS_API_URL!, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${c.env.SMS_API_KEY}` },
      body: JSON.stringify({ to: destination, message: `Your SaveGara code is ${code}. It expires in 5 minutes.` }),
    }).catch(() => null);
    if (!sent?.ok)
      return c.json({ ok: false, error: "sms_failed", message: "Verification SMS could not be sent. Try again in a minute." }, 502);
    return c.json({ ok: true, message: "Verification code sent by SMS — it expires in 5 minutes.", expiresInSeconds: 300 });
  }
  if (c.env.APP_ENV === "production") {
    const sent = await sendEmail(c.env, { to: destination,
      subject: "Your SaveGara verification code",
      text: `Your SaveGara email verification code is ${code}. It expires in 5 minutes.\n\nIf you did not ask for this, ignore this email.\n\n— SaveGara (savegara.com)`,
      idempotencyKey: `otp-email/${c.get("session")!.userId}/${destination}/${code}`,
      tag: "otp_email" });
    if (!sent.ok)
      return c.json({ ok: false, error: "email_failed", message: "Verification email could not be sent. Try the verification link resend instead." }, 502);
    return c.json({ ok: true, message: "Verification code emailed — it expires in 5 minutes.", expiresInSeconds: 300 });
  }
  return c.json({ ok: true, testMode: true, message: "Test mode — no SMS/email sent", testCode: code, expiresInSeconds: 300 });
});

const otpVerify = z.object({ destination: z.string().trim().min(3), code: z.string().regex(/^\d{6}$/) });
app.post("/api/v1/auth/otp/verify", requireKind("customer"), async (c) => {
  const input = await body(c, otpVerify);
  if (isResponse(input)) return input;
  const destination = input.destination.replace(/[\s-]/g, "");
  const row = await first<any>(c.env.DB,
    `SELECT * FROM otp_codes WHERE destination = ? AND user_id = ? AND consumed_at IS NULL
     ORDER BY created_at DESC`, destination, c.get("session")!.userId);
  if (!row || row.expires_at < nowIso())
    return c.json({ error: "expired", message: "Code expired, request a new one" }, 400);
  if (row.attempts >= 5) return c.json({ error: "locked", message: "Too many attempts" }, 429);
  if ((await sha256Hex(input.code)) !== row.code_hash) {
    await run(c.env.DB, "UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?", row.id);
    return c.json({ error: "invalid_code", message: "Wrong code", attemptsLeft: 4 - row.attempts }, 400);
  }
  await run(c.env.DB, "UPDATE otp_codes SET consumed_at = ? WHERE id = ?", nowIso(), row.id);
  const column = row.channel === "sms" ? "mobile_verified_at" : "email_verified_at";
  await run(c.env.DB, `UPDATE users SET ${column} = ?, updated_at = ? WHERE id = ?`,
    nowIso(), nowIso(), c.get("session")!.userId);
  return c.json({ ok: true, verified: row.channel });
});


// Email verification link: opening the page does NOT consume the token
// (mail-scanner prefetch safe); the page POSTs here on button tap.
app.post("/api/v1/auth/email-verification/verify", async (c) => {
  const input = await body(c, z.object({ token: z.string().trim().min(20).max(200) }));
  if (isResponse(input)) return input;
  const row = await first<any>(c.env.DB,
    "SELECT * FROM email_verification_tokens WHERE token_hash = ?",
    await sha256Hex(input.token)).catch(() => null);
  if (!row || row.used_at || row.invalidated_at)
    return c.json({ error: "invalid_token",
      message: "This verification link is invalid or already used. Sign in and resend a fresh link." }, 400);
  if (row.expires_at < nowIso())
    return c.json({ error: "expired_token",
      message: `This verification link expired (links last ${EMAIL_VERIFICATION_HOURS} hours). Sign in and resend a fresh link.` }, 400);
  const now = nowIso();
  await run(c.env.DB, "UPDATE email_verification_tokens SET used_at=? WHERE id=?", now, row.id);
  if (row.account_kind === "customer")
    await run(c.env.DB, "UPDATE users SET email_verified_at=?, updated_at=? WHERE id=?",
      now, now, row.account_id);
  else
    await run(c.env.DB, "UPDATE vendors SET email_verified_at=?, updated_at=? WHERE id=?",
      now, now, row.account_id).catch(() => {});
  await activity(c.env.DB, row.account_kind, row.account_id, "email_verified",
    row.account_kind, row.account_id, "Email verified").catch(() => {});
  return c.json({ ok: true, kind: row.account_kind, emailVerified: true,
    signInPath: row.account_kind === "vendor" ? "/vendor" : "/",
    message: row.account_kind === "vendor"
      ? "Email verified ✓ You can publish offers once Nexus approves you and your contract is signed."
      : "Email verified ✓ Your SaveGara account is fully open." });
});

// Resend: signed-in (customer/vendor) always; signed-out by email+kind
// with a generic response (no account enumeration) + strict cooldowns.
app.post("/api/v1/auth/email-verification/resend", async (c) => {
  const input = await body(c, z.object({
    kind: z.enum(["customer", "vendor"]).optional(),
    email: emailSchema.optional(), ...spamFields }));
  if (isResponse(input)) return input;
  if (input.website?.trim())
    return c.json({ ok: true, message: "If that account needs verification, a fresh link is on its way." }, 202);
  const session = c.get("session");
  let kind: "customer" | "vendor" | null = null, accountId = "", name = "", email = "";
  if (session?.kind === "customer") {
    const u = await first<any>(c.env.DB, "SELECT id,name,email,email_verified_at FROM users WHERE id=?", session.userId);
    if (!u?.email) return c.json({ error: "no_email", message: "No email on this account." }, 422);
    if (u.email_verified_at) return c.json({ ok: true, alreadyVerified: true, message: "Your email is already verified ✓" });
    kind = "customer"; accountId = u.id; name = u.name; email = u.email;
  } else if (session?.kind === "vendor") {
    const v = await first<any>(c.env.DB,
      "SELECT id,owner_name,business_name,email,email_verified_at FROM vendors WHERE id=?", session.vendorId)
      .catch(() => null);
    if (!v?.email) return c.json({ error: "no_email", message: "No email on this vendor account." }, 422);
    if (v.email_verified_at) return c.json({ ok: true, alreadyVerified: true, message: "Your email is already verified ✓" });
    kind = "vendor"; accountId = v.id; name = v.owner_name ?? v.business_name; email = v.email;
  } else if (input.kind && input.email) {
    const row = input.kind === "customer"
      ? await first<any>(c.env.DB, "SELECT id,name,email,email_verified_at FROM users WHERE email=? OR email_canonical=?",
          input.email, canonicalEmail(input.email)).catch(() => null)
      : await first<any>(c.env.DB, "SELECT id,owner_name AS name,email,email_verified_at FROM vendors WHERE email=? OR email_canonical=?",
          input.email, canonicalEmail(input.email)).catch(() => null);
    if (row && !row.email_verified_at) {
      kind = input.kind; accountId = row.id; name = row.name; email = row.email;
    }
  } else {
    return c.json({ error: "validation", message: "Sign in, or give your account type and email." }, 422);
  }
  const generic = { ok: true, message: "If that account needs verification, a fresh link is on its way. Check spam/promotions too." };
  if (!kind) return c.json(generic, 202);
  // Cooldown 60s + max 5 links/day/account (signup link counts).
  const recent = await all<any>(c.env.DB,
    `SELECT created_at FROM email_verification_tokens
      WHERE account_kind=? AND account_id=? ORDER BY created_at DESC LIMIT 10`,
    kind, accountId).catch(() => []);
  const last = recent[0]?.created_at;
  if (last && Date.now() - Date.parse(last) < 60_000)
    return session ? c.json({ error: "rate_limited", message: "Wait 60 seconds before resending." }, 429)
      : c.json(generic, 202);
  const today = recent.filter((r) => Date.now() - Date.parse(r.created_at) < 24 * 3600_000).length;
  if (today >= 5)
    return session ? c.json({ error: "rate_limited", message: "Maximum 5 verification links per day. Try again tomorrow." }, 429)
      : c.json(generic, 202);
  const verification = await issueEmailVerification(c, kind, accountId, name, email)
    .catch(() => ({ sent: false, expiresInHours: EMAIL_VERIFICATION_HOURS }));
  if (!session) return c.json(generic, 202);
  if (!verification.sent)
    return c.json({ ok: false, error: "email_failed",
      message: "Verification email could not be sent right now. Try again in a few minutes." }, 502);
  return c.json({ ok: true, sent: true,
    message: `Verification link emailed — open it within ${EMAIL_VERIFICATION_HOURS} hours.`,
    ...((verification as any).testToken ? { testToken: (verification as any).testToken } : {}) });
});

// ------------------------------------------------- customer saved addresses
// Nepal free-pin: GPS pin + municipality/ward/tole/landmark + Plus Code.
const addressInput = z.object({
  label: z.string().trim().min(1).max(40).default("Home"),
  recipient: z.string().trim().max(80).optional(), mobile: z.string().trim().max(30).optional(),
  municipality: z.string().trim().max(80).optional(), ward: z.string().trim().max(20).optional(),
  tole: z.string().trim().max(80).optional(), area: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).default("Kathmandu Valley"),
  landmark: z.string().trim().max(160).optional(), directionsNote: z.string().trim().max(300).optional(),
  address: z.string().trim().max(300).optional(),
  lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional(),
  isDefault: z.boolean().optional(),
});
const mapAddress = (r: any) => { const a = { label: r.label, recipient: r.recipient ?? undefined,
  mobile: r.mobile ?? undefined, municipality: r.municipality ?? undefined, ward: r.ward ?? undefined,
  tole: r.tole ?? undefined, area: r.area ?? undefined, city: r.city, landmark: r.landmark ?? undefined,
  directionsNote: r.directions_note ?? undefined, address: r.address ?? undefined,
  latitude: r.lat ?? undefined, longitude: r.lng ?? undefined,
  plusCode: r.plus_code || (r.lat != null && r.lng != null ? encodePlusCode(r.lat, r.lng) : undefined) };
  return { id: r.id, ...a, isDefault: !!r.is_default, formatted: formatNepalAddress(a),
    directionsUrl: googleDirectionsUrl(a) }; };
app.get("/api/v1/addresses", requireKind("customer"), async (c) => {
  const rows = await all<any>(c.env.DB,
    "SELECT * FROM customer_addresses WHERE user_id=? ORDER BY is_default DESC, created_at", c.get("session")!.userId);
  return c.json({ addresses: rows.map(mapAddress) });
});
app.post("/api/v1/addresses", requireKind("customer"), async (c) => {
  const input = await body(c, addressInput); if (isResponse(input)) return input;
  if (!input.area && !input.tole && !input.landmark && input.lat == null)
    return c.json({ error: "validation", message: "Add an area/tole, a landmark, or drop a GPS pin" }, 422);
  const userId = c.get("session")!.userId!, id = newId("adr"), now = nowIso();
  if (input.isDefault) await run(c.env.DB, "UPDATE customer_addresses SET is_default=0 WHERE user_id=?", userId);
  await run(c.env.DB, `INSERT INTO customer_addresses (id, user_id, label, recipient, mobile, municipality,
      ward, tole, area, city, landmark, directions_note, address, lat, lng, plus_code, is_default, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, userId, input.label, input.recipient ?? null, input.mobile ?? null, input.municipality ?? null,
    input.ward ?? null, input.tole ?? null, input.area ?? null, input.city, input.landmark ?? null,
    input.directionsNote ?? null, input.address ?? null, input.lat ?? null, input.lng ?? null,
    input.lat != null && input.lng != null ? encodePlusCode(input.lat, input.lng) : null,
    input.isDefault ? 1 : 0, now, now);
  const row = await first<any>(c.env.DB, "SELECT * FROM customer_addresses WHERE id=?", id);
  return c.json({ ok: true, address: mapAddress(row) }, 201);
});
app.patch("/api/v1/addresses/:id", requireKind("customer"), async (c) => {
  const input = await body(c, addressInput.partial()); if (isResponse(input)) return input;
  const userId = c.get("session")!.userId!;
  const r = await first<any>(c.env.DB, "SELECT * FROM customer_addresses WHERE id=? AND user_id=?", c.req.param("id"), userId);
  if (!r) return c.json({ error: "not_found" }, 404);
  const lat = input.lat ?? r.lat, lng = input.lng ?? r.lng;
  if (input.isDefault) await run(c.env.DB, "UPDATE customer_addresses SET is_default=0 WHERE user_id=?", userId);
  await run(c.env.DB, `UPDATE customer_addresses SET label=?, recipient=?, mobile=?, municipality=?, ward=?,
      tole=?, area=?, city=?, landmark=?, directions_note=?, address=?, lat=?, lng=?, plus_code=?,
      is_default=?, updated_at=? WHERE id=?`,
    input.label ?? r.label, input.recipient ?? r.recipient, input.mobile ?? r.mobile,
    input.municipality ?? r.municipality, input.ward ?? r.ward, input.tole ?? r.tole,
    input.area ?? r.area, input.city ?? r.city, input.landmark ?? r.landmark,
    input.directionsNote ?? r.directions_note, input.address ?? r.address, lat, lng,
    lat != null && lng != null ? encodePlusCode(lat, lng) : r.plus_code,
    input.isDefault === undefined ? r.is_default : input.isDefault ? 1 : 0, nowIso(), r.id);
  const row = await first<any>(c.env.DB, "SELECT * FROM customer_addresses WHERE id=?", r.id);
  return c.json({ ok: true, address: mapAddress(row) });
});
app.delete("/api/v1/addresses/:id", requireKind("customer"), async (c) => {
  const r = await first<any>(c.env.DB, "SELECT id FROM customer_addresses WHERE id=? AND user_id=?",
    c.req.param("id"), c.get("session")!.userId);
  if (!r) return c.json({ error: "not_found" }, 404);
  await run(c.env.DB, "DELETE FROM customer_addresses WHERE id=?", r.id);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- claims
const claimCreate = z.object({
  dealId: z.string().min(1),
  slotId: z.string().optional(),
  branchId: z.string().optional(),
  partySize: z.number().int().min(1).max(20).default(1),
  fulfillment: z.enum(["visit", "delivery"]).default("visit"),
  deliveryPartner: z.enum(["pathao", "indrive", "business_rider", "cheapest"]).optional(),
  deliveryDistanceKm: z.number().positive().max(100).optional(),
  deliveryAddress: z.string().trim().min(5).max(300).optional(),
  deliveryAddressId: z.string().max(128).optional(),
  deliveryLandmark: z.string().trim().max(160).optional(),
  deliveryWard: z.string().trim().max(20).optional(),
  deliveryTole: z.string().trim().max(80).optional(),
  deliveryLat: z.number().min(-90).max(90).optional(),
  deliveryLng: z.number().min(-180).max(180).optional(),
  deliverySpeed: z.enum(["standard", "express"]).default("standard"),
  redeemPoints: z.number().int().min(0).max(100000).optional(),
});

app.post("/api/v1/claims", requireKind("customer"), async (c) => {
  const input = await body(c, claimCreate);
  if (isResponse(input)) return input;
  const userId = c.get("session")!.userId!;
  const partySize: number = input.partySize ?? 1;
  if ((await siteSetting(c.env.DB, "coming_soon")) === true)
    return c.json({ error: "coming_soon", message: "SaveGara is coming soon — claims open at launch. Vendors can still list deals." }, 503);
  const user = await first<any>(c.env.DB, "SELECT * FROM users WHERE id = ? AND status='active'", userId);
  const deal = await first<any>(c.env.DB,
    `${DEAL_SELECT} WHERE d.id = ? AND d.deleted_at IS NULL`, input.dealId);
  if (!user) return c.json({ error: "unauthorized" }, 401);
  if (!deal || deal.status !== "live" || deal.vendor_status !== "active")
    return c.json({ error: "not_found", message: "Deal not live" }, 404);
  if (deal.expires_at && deal.expires_at < nowIso())
    return c.json({ error: "expired", message: "Deal expired" }, 400);
  // Verified mobile is required only where money passes through SaveGara
  // (token / full prepay). Pay-at-venue needs just a registered account at
  // any price: no money is taken, the vendor sees the claim in real time and
  // can decline, and one active claim per deal caps misuse. (Gating a
  // NPR 3,500 pay-at-venue deal on OTP dead-ended customers while no SMS
  // provider is connected in production.)
  // Plus member-only deals / member price (active subscription checked live).
  const member = deal.plus_member_only || deal.member_price_paisa ? await activePlus(c.env.DB, userId) : null;
  if (deal.plus_member_only && !member)
    return c.json({ error: "plus_required", message: "This is a SaveGara Plus member-only deal — join Plus in Rewards to claim it. Normal deals need no subscription." }, 403);
  // Plus early access: members claim first during the window after publish.
  const earlyMins = deal.plus_early_access_minutes ?? 0;
  if (earlyMins > 0 && !member) {
    const opensAt = Date.parse(deal.created_at) + earlyMins * 60_000;
    const memberCheck = await activePlus(c.env.DB, userId);
    if (!memberCheck && Date.now() < opensAt)
      return c.json({ error: "plus_early_access", message: `Plus members claim first — opens for everyone at ${new Date(opensAt).toISOString()}. Join Plus in Rewards to claim now.`,
        opensAt: new Date(opensAt).toISOString() }, 403);
  }
  const bookingFeeDeal = deal.fee_model === "booking_fee";
  if (bookingFeeDeal) {
    await expireUnpaidFeeHolds(c.env.DB);
    const ready = await vendorFeeReady(c.env.DB, deal.vendor_id);
    if (!ready.accepted)
      return c.json({ error: "fee_agreement_required", message: "This vendor has not accepted the current booking-fee rate yet" }, 409);
  }
  const unverified = bookingFeeDeal ? depositVerificationRefusal(c.env, user)
    : deal.payment_mode !== "pay_at_venue" && !user.mobile_verified_at
      ? { error: "verification_required", message: "Verify your mobile first for token/prepay deals" } : null;
  if (unverified) return c.json(unverified, 403);
  if (!user.email_verified_at) {
    // Spam-account limit: one active pay-at-venue claim until email verified.
    if ((input.redeemPoints ?? 0) > 0) return emailVerifyRequired(c, "redeem points");
    const activeCount = await first<any>(c.env.DB,
      `SELECT COUNT(*) n FROM claims WHERE user_id=? AND status IN ('pending_acceptance','issued')`,
      userId);
    if ((activeCount?.n ?? 0) >= 1)
      return emailVerifyRequired(c, "hold more than one active claim");
  }
  if (deal.quantity_total != null && deal.quantity_claimed + partySize > deal.quantity_total)
    return c.json({ error: "sold_out", message: "Not enough quantity left" }, 409);
  let slot: any = null;
  if (input.slotId) {
    slot = await first<any>(c.env.DB, "SELECT * FROM deal_slots WHERE id = ? AND deal_id = ?", input.slotId, deal.id);
    if (!slot) return c.json({ error: "validation", message: "Slot not found for this deal" }, 422);
    if (slot.booked + partySize > slot.capacity)
      return c.json({ error: "slot_full", message: "That time slot is full" }, 409);
  } else if (deal.bookable) {
    return c.json({ error: "validation", message: "Pick a time slot" }, 422);
  }
  const active = await first(c.env.DB,
    "SELECT id FROM claims WHERE deal_id = ? AND user_id = ? AND status IN ('pending_acceptance','issued')",
    deal.id, userId);
  if (active) return c.json({ error: "conflict", message: "You already have an active claim for this deal" }, 409);

  let delivery: any = null; let savedAddr: any = null;
  if ((input.fulfillment ?? "visit") === "delivery") {
    if (deal.delivery_mode === "visit") return c.json({ error: "validation", message: "This deal is visit-only, delivery is not offered" }, 422);
    if (input.deliveryAddressId) {
      savedAddr = await first<any>(c.env.DB, "SELECT * FROM customer_addresses WHERE id=? AND user_id=?",
        input.deliveryAddressId, userId).catch(() => null);
      if (!savedAddr) return c.json({ error: "validation", message: "Saved address not found" }, 422);
      if (!input.deliveryAddress) (input as any).deliveryAddress =
        formatNepalAddress({ area: savedAddr.area, city: savedAddr.city, municipality: savedAddr.municipality,
          ward: savedAddr.ward, tole: savedAddr.tole, landmark: savedAddr.landmark,
          address: savedAddr.address, latitude: savedAddr.lat, longitude: savedAddr.lng, plusCode: savedAddr.plus_code });
      if (!input.deliveryDistanceKm && savedAddr.lat != null && deal.branch_lat != null)
        (input as any).deliveryDistanceKm = Math.max(0.1, Math.round(haversineKm(deal.branch_lat, deal.branch_lng, savedAddr.lat, savedAddr.lng) * 10) / 10);
    }
    if (!input.deliveryAddress || !input.deliveryDistanceKm)
      return c.json({ error: "validation", message: "Delivery address and distance (km) are required" }, 422);
    const settings = await deliverySettings(c.env.DB, deal);
    delivery = quoteDelivery(settings, input.deliveryDistanceKm, input.deliveryPartner ?? "cheapest", input.deliverySpeed ?? "standard", deal.deal_price_paisa * partySize);
  } else if (deal.delivery_mode === "delivery") {
    return c.json({ error: "validation", message: "This deal is delivery-only — choose delivery" }, 422);
  }
  const unitPaisa = member && deal.member_price_paisa ? deal.member_price_paisa : deal.deal_price_paisa;
  const totalPaisa = unitPaisa * partySize;
  const commissionBps = deal.commission_rate_bps ?? 1000; // 10% default
  const prepaidPaisa = deal.payment_mode === "full_prepay" ? totalPaisa
    : deal.payment_mode === "token" ? Math.min(deal.token_amount_paisa ?? 50_000, totalPaisa) : 0;
  const commission = deal.payment_mode === "pay_at_venue" ? 0 : Math.round((totalPaisa * commissionBps) / 10_000);
  const vendorPayable = Math.max(0, prepaidPaisa - commission);
  // Points redeem: platform-funded discount. Vendor payable/commission stay
  // on the full total; the customer simply owes less (prepaid due first).
  // Deposit bookings: the venue is paid the full deal price, so points have
  // nothing to come off. Refuse before anything is deducted.
  if (bookingFeeDeal && (input.redeemPoints ?? 0) > 0)
    return c.json({ error: "points_not_redeemable",
      message: "Points cannot be used on deposit bookings. Untick Use points and book again. Your points are untouched." }, 422);
  const points = pointsDiscount(totalPaisa, input.redeemPoints ?? 0, user.points_balance ?? 0);
  if ((input.redeemPoints ?? 0) > 0 && points.pointsUsed === 0)
    return c.json({ error: "points_not_redeemable",
      message: `Points redeem in blocks of ${POINTS_RULES.minPoints} (100 pts = NPR 10, max ${POINTS_RULES.maxSharePct}% of the deal). Your balance: ${user.points_balance ?? 0}.` }, 422);
  const prepaidDuePaisa = Math.max(0, prepaidPaisa - points.discountPaisa);
  const balanceDuePaisa = Math.max(0, totalPaisa - points.discountPaisa - prepaidDuePaisa) + (delivery?.feePaisa ?? 0);
  const status = deal.accept_required ? "pending_acceptance" : "issued";
  if (bookingFeeDeal && !(await reserveDealQuantity(c.env.DB, deal.id, partySize)))
    return c.json({ error: "sold_out", message: "Not enough quantity left" }, 409);
  const id = newId("clm"), code = claimCode(), now = nowIso();
  await run(c.env.DB,
    `INSERT INTO claims (id, deal_id, vendor_id, user_id, branch_id, slot_id, party_size, status,
       claim_code, payment_mode, amount_paid_paisa, commission_paisa, vendor_payable_paisa,
       balance_due_paisa, payout_status, accepted_at, expires_at, created_at, updated_at,
       points_redeemed, points_discount_paisa)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'none', ?, ?, ?, ?, ?, ?)`,
    id, deal.id, deal.vendor_id, userId, input.branchId ?? slot?.branch_id ?? null,
    input.slotId ?? null, partySize, status, code, deal.payment_mode,
    commission, vendorPayable, balanceDuePaisa,
    status === "issued" ? now : null, deal.expires_at ?? null, now, now,
    points.pointsUsed, points.discountPaisa);
  if (points.pointsUsed > 0)
    await recordPoints(c.env.DB, userId, -points.pointsUsed, "claim_redeem", "claim", id,
      { note: `${points.pointsUsed} points = NPR ${points.discountPaisa / 100} off`,
        actorKind: "customer", actorId: userId });
  if (delivery) await run(c.env.DB,
    `INSERT INTO claim_deliveries (id, claim_id, partner, address, distance_km, speed, fee_paisa, estimate_json, status, created_at, updated_at,
       address_id, landmark, ward, tole, plus_code, lat, lng)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId("dlv"), id, delivery.partner, input.deliveryAddress, input.deliveryDistanceKm,
    input.deliverySpeed ?? "standard", delivery.feePaisa, JSON.stringify(delivery), now, now,
    savedAddr?.id ?? null, input.deliveryLandmark ?? savedAddr?.landmark ?? null,
    input.deliveryWard ?? savedAddr?.ward ?? null, input.deliveryTole ?? savedAddr?.tole ?? null,
    (input.deliveryLat != null && input.deliveryLng != null ? encodePlusCode(input.deliveryLat, input.deliveryLng) : savedAddr?.plus_code) ?? null,
    input.deliveryLat ?? savedAddr?.lat ?? null, input.deliveryLng ?? savedAddr?.lng ?? null);
  if (!bookingFeeDeal)
    await run(c.env.DB, "UPDATE deals SET quantity_claimed = quantity_claimed + ?, updated_at = ? WHERE id = ?",
      partySize, now, deal.id);
  let lockedFee: { fee: number; rate: number; holdUntil: string } | null = null;
  if (bookingFeeDeal) {
    try { lockedFee = await lockBookingFee(c.env.DB, id, deal, partySize); }
    catch (e) {
      await run(c.env.DB, "UPDATE claims SET status='cancelled', updated_at=? WHERE id=?", nowIso(), id);
      await run(c.env.DB, "UPDATE deals SET quantity_claimed=MAX(0, quantity_claimed-?), updated_at=? WHERE id=?",
        partySize, nowIso(), deal.id);
      return c.json({ error: "fee_unavailable", message: e instanceof Error ? e.message : "Booking fee could not be locked" }, 409);
    }
  }
  if (slot) await run(c.env.DB, "UPDATE deal_slots SET booked = booked + ?, updated_at = ? WHERE id = ?",
    partySize, now, slot.id);
  if (bookingFeeDeal) {
    await notify(c.env.DB, "customer", userId, "booking_fee_due", "Pay the deposit to secure your booking",
      `${deal.title} · deposit NPR ${Math.round((lockedFee?.fee ?? 0) / 100)} · pay the venue NPR ${Math.round(balanceDuePaisa / 100)} when you visit.`, "claim", id);
  } else {
  await notify(c.env.DB, "vendor", deal.vendor_id, "claim_new",
    `New claim: ${deal.title}`, `${user.name} claimed for ${partySize}. Code ${code}.`, "claim", id);
  await notify(c.env.DB, "customer", userId, status === "issued" ? "claim_accepted" : "claim_requested",
    status === "issued" ? "Offer accepted — you're entitled" : "Booking requested",
    `${deal.title} · code ${code} · balance due NPR ${Math.round(balanceDuePaisa / 100)}${points.pointsUsed ? ` · ${points.pointsUsed} pts redeemed (-NPR ${points.discountPaisa / 100})` : ""}`, "claim", id);
  }
  await activity(c.env.DB, "customer", userId, "claim", "claim", id, `${user.name} claimed ${deal.title}`);
  await bookingEvent(c.env.DB, id, "customer", userId,
    status === "issued" ? "confirmed" : "requested", null,
    status === "issued" ? "confirmed" : "awaiting_acceptance",
    status === "issued" ? "Auto-confirmed — customer entitled" : "Waiting for vendor accept/decline");
  const email = bookingFeeDeal
    ? { emailConfigured: false }
    : await emailClaimParties(c, id, "new",
    `New SaveGara claim: ${deal.title}`,
    `Namaste,\n\n${user.name} claimed "${deal.title}" for ${partySize} on SaveGara.\nClaim code: ${code}\nStatus: ${status === "issued" ? "accepted - customer is entitled" : "waiting for your accept/decline in Vendor Portal > Today"}\nBalance due from customer: NPR ${Math.round(balanceDuePaisa / 100)}\n\nOpen your Vendor Portal: ${(c.env.APP_BASE_URL ?? "https://app.savegara.com")}/vendor\n\n- SaveGara`,
    status === "issued" ? `Offer accepted: ${deal.title}` : `Booking requested: ${deal.title}`,
    `Namaste ${user.name},\n\n${status === "issued" ? "Your offer is accepted - you are entitled to it." : "Your booking request was sent to the vendor."}\nDeal: ${deal.title} at ${deal.vendor_name}\nYour code: ${code}\nBalance due: NPR ${Math.round(balanceDuePaisa / 100)}${points.pointsUsed ? ` (${points.pointsUsed} points redeemed)` : ""}\n\nShow the code from your Wallet: ${(c.env.APP_BASE_URL ?? "https://app.savegara.com")}/\n\n- SaveGara`);
  if (!bookingFeeDeal)
    await emitWebhook(c, deal.vendor_id, "claim_new", {
      claimId: id, claimCode: code, dealId: deal.id, dealTitle: deal.title,
      customerName: user.name, partySize, status, paymentMode: deal.payment_mode,
      totalPaisa, balanceDuePaisa, pointsRedeemed: points.pointsUsed });
  return c.json({
    claim: {
      id, claimCode: bookingFeeDeal ? null : code, status, stage: bookingStage({ status }),
      stageLabel: bookingFeeDeal ? "Pay the booking fee to get your code" : BOOKING_STAGE_LABELS[bookingStage({ status })],
      dealId: deal.id, dealTitle: deal.title,
      partySize: partySize, paymentMode: deal.payment_mode,
      totalPaisa, prepaidDuePaisa, commissionPaisa: bookingFeeDeal ? (lockedFee?.fee ?? 0) : commission,
      pointsRedeemed: points.pointsUsed, pointsDiscountPaisa: points.discountPaisa,
      emailNotification: email.emailConfigured ? "sent" : "email_not_configured",
      vendorPayablePaisa: bookingFeeDeal ? 0 : vendorPayable,
      balanceDuePaisa: bookingFeeDeal ? totalPaisa : balanceDuePaisa,
      feeStatus: bookingFeeDeal ? "awaiting_payment" : "none",
      bookingFeePaisa: lockedFee?.fee ?? 0,
      feeRateBps: lockedFee?.rate ?? null,
      feeHoldExpiresAt: lockedFee?.holdUntil ?? null,
      delivery: delivery ? { partner: delivery.partner, feePaisa: delivery.feePaisa, status: "requested", note: delivery.note } : undefined,
      quantityLeft: deal.quantity_total == null ? null : deal.quantity_total - deal.quantity_claimed - partySize,
    },
  }, 201);
});

app.get("/api/v1/claims", requireKind("customer"), async (c) => {
  await expireUnpaidFeeHolds(c.env.DB);
  const rows = await all<any>(c.env.DB,
    `SELECT cl.*, d.title AS deal_title, v.business_name AS vendor_name,
            dl.partner AS delivery_partner, dl.fee_paisa AS delivery_fee_paisa,
            dl.status AS delivery_status, dl.address AS delivery_address,
            ds.slot_date, ds.starts_at AS slot_starts_at, ds.ends_at AS slot_ends_at
     FROM claims cl JOIN deals d ON d.id = cl.deal_id JOIN vendors v ON v.id = cl.vendor_id
     LEFT JOIN claim_deliveries dl ON dl.claim_id = cl.id
     LEFT JOIN deal_slots ds ON ds.id = cl.slot_id
     WHERE cl.user_id = ? ORDER BY cl.created_at DESC`, c.get("session")!.userId);
  return c.json({ claims: rows.map(mapClaim) });
});

function mapClaim(r: any) {
  const feeStatus = r.fee_status ?? "none";
  return {
    id: r.id, claimCode: feeCodeVisible(r) ? r.claim_code : null, status: r.status,
    feeStatus, bookingFeePaisa: r.booking_fee_paisa ?? 0, feeRateBps: r.fee_rate_bps ?? null,
    receiptNumber: r.receipt_number ?? null, feeHoldExpiresAt: r.fee_hold_expires_at ?? null,
    stage: bookingStage(r),
    stageLabel: !feeCodeVisible(r) && ["pending_acceptance", "issued"].includes(r.status)
      ? "Pay the booking fee to get your code"
      : (BOOKING_STAGE_LABELS[bookingStage(r)] ?? r.status),
    checkedInAt: r.checked_in_at ?? null, noShowAt: r.no_show_at ?? null,
    dealId: r.deal_id,
    dealTitle: r.deal_title, vendorName: r.vendor_name, partySize: r.party_size,
    paymentMode: r.payment_mode, amountPaidPaisa: r.amount_paid_paisa,
    commissionPaisa: r.commission_paisa, vendorPayablePaisa: r.vendor_payable_paisa,
    balanceDuePaisa: r.balance_due_paisa, payoutStatus: r.payout_status,
    pointsRedeemed: r.points_redeemed ?? 0, pointsDiscountPaisa: r.points_discount_paisa ?? 0,
    slotId: r.slot_id, branchId: r.branch_id, expiresAt: r.expires_at,
    slot: r.slot_date ? { date: r.slot_date, startsAt: r.slot_starts_at, endsAt: r.slot_ends_at } : undefined,
    acceptedAt: r.accepted_at, declinedAt: r.declined_at,
    delivery: r.delivery_partner ? { partner: r.delivery_partner, feePaisa: r.delivery_fee_paisa, status: r.delivery_status, address: r.delivery_address } : undefined,
    redeemedAt: r.redeemed_at, createdAt: r.created_at,
    bookingDate: r.booking_date ?? r.slot_date ?? (r.created_at ?? '').slice(0, 10),
    pastUnused: r.past_unused === 1 || r.past_unused === true,
  };
}

// Vendor registry number: SG-V-0001, assigned once at signup in joining
// order, unique forever (never reused, even if the vendor leaves).
export const vendorNumberLabel = (n: number | null | undefined) =>
  n ? `SG-V-${String(n).padStart(4, "0")}` : null;

// ---------------------------------------------------------------- vendor auth
const vendorSignup = z.object({
  businessName: z.string().trim().min(2).max(120),
  ownerName: z.string().trim().min(2).max(80),
  email: emailSchema,
  mobile: mobileSchema,
  password: passwordSchema,
  category: z.string().trim().max(60).optional(),
  area: z.string().trim().max(60).optional(),
  city: z.string().trim().max(60).default("Kathmandu Valley"),
  contractAccepted: z.literal(true, { message: "Vendor contract acceptance required" }),
  signerName: z.string().trim().min(2).max(80),
  ...spamFields,
});

app.post("/api/v1/vendor/auth/signup", async (c) => {
  const input = await body(c, vendorSignup);
  if (isResponse(input)) return input;
  const guard = await signupGuard(c, "vendor", input.email, input.mobile, input);
  if (guard) return guard;
  const canonical = canonicalEmail(input.email);
  const existing = await first(c.env.DB,
    "SELECT id FROM vendors WHERE email = ? OR email_canonical = ?",
    input.email, canonical).catch(() =>
    first(c.env.DB, "SELECT id FROM vendors WHERE email = ?", input.email));
  if (existing) return c.json({ error: "conflict", message: "Vendor email already registered" }, 409);
  const vendorId = newId("ven"), staffId = newId("stf"), now = nowIso();
  // Next registry number; unique index guards a simultaneous signup, retry once.
  let vendorNumber = 0;
  for (let attempt = 0; attempt < 3 && !vendorNumber; attempt++) {
    const next = await first<any>(c.env.DB,
      "SELECT COALESCE(MAX(vendor_number), 0) + 1 AS n FROM vendors");
    try {
      await run(c.env.DB,
        `INSERT INTO vendors (id, vendor_number, business_name, slug, owner_name, email, email_canonical, mobile, category, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?, ?)`,
        vendorId, next.n, input.businessName, `${slugify(input.businessName)}-${vendorId.slice(-6)}`,
        input.ownerName, input.email, canonical, input.mobile, input.category ?? null, now, now);
      vendorNumber = next.n;
    } catch (e: any) {
      if (!String(e?.message ?? e).includes("vendor_number") || attempt === 2) throw e;
    }
  }
  await run(c.env.DB,
    `INSERT INTO vendor_staff (id, vendor_id, name, email, password_hash, role, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'owner', ?, ?)`,
    staffId, vendorId, input.ownerName, input.email, await hashPassword(input.password), now, now);
  await run(c.env.DB,
    `INSERT INTO vendor_branches (id, vendor_id, name, area, city, is_primary, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
    newId("brn"), vendorId, input.businessName, input.area ?? null, input.city, now, now);
  const signed = await recordContractAcceptance(c, vendorId, input.signerName, staffId);
  await notify(c.env.DB, "nexus", "nexus", "vendor_joined", `New vendor ${vendorNumberLabel(vendorNumber)}: ${input.businessName}`,
    "Pending Nexus approval - approve in Nexus Today. Contract signed at signup; after approval, acknowledge and park it in Vendors.", "vendor", vendorId);
  await activity(c.env.DB, "vendor", vendorId, "vendor_joined", "vendor", vendorId,
    `${vendorNumberLabel(vendorNumber)} ${input.businessName} registered, pending approval`);
  if (signed.created)
    await activity(c.env.DB, "vendor", vendorId, "contract_accepted", "vendor", vendorId,
      `Accepted vendor agreement ${CONTRACT_VERSION} by ${input.signerName} at signup`);
  const token = await createSession(c, { vendorStaffId: staffId });
  const verification = await issueEmailVerification(c, "vendor", vendorId, input.ownerName, input.email)
    .catch(() => ({ sent: false, expiresInHours: EMAIL_VERIFICATION_HOURS }));
  return c.json({ vendor: { id: vendorId, vendorNumber: vendorNumberLabel(vendorNumber),
      businessName: input.businessName, status: "pending_approval",
      emailVerified: false, mobileVerified: false }, token,
    emailVerification: { ...emailVerificationState(verification.sent),
      ...(verification as any).testToken ? { testToken: (verification as any).testToken } : {} } }, 201);
});

app.post("/api/v1/vendor/auth/login", async (c) => {
  const input = await body(c, z.object({ email: emailSchema, password: z.string().min(1) }));
  if (isResponse(input)) return input;
  const throttle = await loginThrottle(c, "vendor", input.email);
  if (throttle.blocked) return tooManyLogins(c);
  const staff = await first<any>(c.env.DB,
    `SELECT vs.*, v.business_name, v.status AS vendor_status FROM vendor_staff vs
     JOIN vendors v ON v.id = vs.vendor_id
     WHERE vs.email = ? AND vs.status = 'active' AND v.deleted_at IS NULL`, input.email);
  if (!staff || !(await verifyPassword(input.password, staff.password_hash))) {
    await throttle.record(false);
    return c.json({ error: "unauthorized", message: "Wrong email or password" }, 401);
  }
  await throttle.record(true);
  const token = await createSession(c, { vendorStaffId: staff.id });
  return c.json({
    vendor: { id: staff.vendor_id, businessName: staff.business_name, status: staff.vendor_status },
    role: staff.role, token,
  });
});

app.get("/api/v1/vendor/me", requireKind("vendor"), async (c) => {
  const s = c.get("session")!;
  const vendor = await first<any>(c.env.DB, "SELECT * FROM vendors WHERE id = ?", s.vendorId);
  if (!vendor) return c.json({ error: "not_found" }, 404);
  const acceptance = await contractAcceptance(c.env.DB, s.vendorId!);
  const gate = await publishGate(c.env.DB, s.vendorId!);
  return c.json({
    vendor: {
      id: vendor.id, vendorNumber: vendorNumberLabel(vendor.vendor_number),
      businessName: vendor.business_name, status: vendor.status,
      email: vendor.email, mobile: vendor.mobile, category: vendor.category,
      emailVerified: vendor.email_verified_at === undefined ? true : !!vendor.email_verified_at,
      mobileVerified: !!vendor.mobile_verified_at,
      contractSigned: !!acceptance, contractVersion: CONTRACT_VERSION, publishGate: gate,
      commissionRateBps: vendor.commission_rate_bps ?? null,
      agreedDiscountBps: vendor.agreed_discount_bps ?? null,
      feeAgreementAccepted: (await vendorFeeReady(c.env.DB, s.vendorId!)).accepted,
      bookingFeeDealCount: Number((await first<{ n: number }>(c.env.DB,
        "SELECT COUNT(*) n FROM deals WHERE vendor_id=? AND fee_model='booking_fee' AND deleted_at IS NULL",
        s.vendorId))?.n ?? 0),
      contractAcceptance: acceptance, description: vendor.description ?? undefined,
      panOrRegistration: vendor.pan_or_registration ?? undefined,
      openingHours: parseJson(vendor.opening_hours_json), holidays: parseJson(vendor.holidays_json),
      payout: { method: vendor.payout_method ?? undefined,
        accountName: vendor.payout_account_name ?? undefined,
        masked: vendor.payout_masked ?? undefined,
        configured: !!vendor.payout_details_encrypted },
    },
    role: s.vendorRole,
  });
});

// Existing vendors re-accept when the agreement version changes.
app.post("/api/v1/vendor/contract/accept", requireKind("vendor"), async (c) => {
  const s = c.get("session")!;
  const input = await body(c, z.object({ signerName: z.string().trim().min(2).max(80), contractAccepted: z.literal(true) }));
  if (isResponse(input)) return input;
  const { acceptance, created } = await recordContractAcceptance(
    c, s.vendorId!, input.signerName, s.vendorStaffId ?? s.sessionId);
  if (created)
    await activity(c.env.DB, "vendor", s.vendorId!, "contract_accepted", "vendor", s.vendorId!,
      `Accepted vendor agreement ${CONTRACT_VERSION} by ${acceptance?.signerName ?? input.signerName}`);
  return c.json({ ok: true, contractSigned: true, contractVersion: CONTRACT_VERSION,
    contractAcceptance: acceptance,
    next: acceptance?.acknowledgedAt
      ? "SaveGara has acknowledged and parked your signed copy."
      : "SaveGara Admin will check, acknowledge and park your signed copy in Vendors. No action needed from you." });
});

// The signed copy itself (partner record + clauses), for the vendor and Nexus.
app.get("/api/v1/vendor/contract/signed-copy.pdf", requireKind("vendor"), async (c) => {
  const found = await signedContractData(c.env.DB, c.get("session")!.vendorId!);
  if (!found?.data)
    return c.json({ error: "not_signed", message: "Sign the vendor agreement first; then your signed copy is here." }, 404);
  return signedContractPdfResponse(
    `savegara-signed-contract-${vendorNumberLabel(found.vendor.vendor_number) ?? found.vendor.id}.pdf`,
    found.data);
});
app.get("/api/v1/nexus/vendors/:id/contract/signed-copy.pdf", requireKind("nexus"), async (c) => {
  const found = await signedContractData(c.env.DB, c.req.param("id")!);
  if (!found) return c.json({ error: "not_found", message: "Vendor not found" }, 404);
  if (!found.data)
    return c.json({ error: "not_signed", message: "This vendor has not signed the current agreement yet." }, 404);
  return signedContractPdfResponse(
    `savegara-signed-contract-${vendorNumberLabel(found.vendor.vendor_number) ?? found.vendor.id}.pdf`,
    found.data);
});

// Admin acknowledgement: check signed copy -> park partner in Vendors.
// Idempotent; CRM stage advances, vendor notified, activity/notification
// cleared so Today stops asking once the job is done.
app.post("/api/v1/nexus/vendors/:id/contract/acknowledge", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    note: z.string().trim().max(500).optional(),
  }));
  if (isResponse(input)) return input;
  const vendorId = c.req.param("id")!;
  const vendor = await first<any>(c.env.DB,
    "SELECT * FROM vendors WHERE id = ? AND deleted_at IS NULL", vendorId);
  if (!vendor) return c.json({ error: "not_found", message: "Vendor not found" }, 404);
  const acceptance = await contractAcceptance(c.env.DB, vendorId);
  if (!acceptance)
    return c.json({ error: "not_signed",
      message: "Nothing to acknowledge yet - vendor must sign in Vendor Portal -> Business first." }, 409);
  const s = c.get("session")!;
  const setup = await vendorSetup(c.env.DB, vendorId);
  if (acceptance.acknowledgedAt)
    return c.json({ ok: true, alreadyAcknowledged: true, contractAcceptance: acceptance,
      nextAction: partnerNextAction(vendor, acceptance, setup) });
  const now = nowIso();
  const note = input.note || "Signed copy checked and parked in Vendors.";
  await run(c.env.DB,
    `UPDATE contract_acceptances SET acknowledged_at = ?, acknowledged_by = ?,
       acknowledgement_note = ? WHERE id = ? AND acknowledged_at IS NULL`,
    now, s.nexusUserId, note, acceptance.id);
  const parkedStage = vendor.status === "active" ? "active" : "onboarded";
  await run(c.env.DB,
    `INSERT INTO vendor_crm (vendor_id, stage, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(vendor_id) DO UPDATE SET
       stage = CASE WHEN vendor_crm.stage IN ('lead','contacted','onboarded')
                    THEN excluded.stage ELSE vendor_crm.stage END,
       updated_at = excluded.updated_at`, vendorId, parkedStage, now).catch(() => {});
  await run(c.env.DB,
    "INSERT INTO crm_notes (id, vendor_id, author, body, created_at) VALUES (?, ?, ?, ?, ?)",
    newId("note"), vendorId, s.nexusUserId,
    `Contract v${acceptance.version} signed by ${acceptance.signerName}; signed copy checked, acknowledged and parked. ${note}`,
    now).catch(() => {});
  await run(c.env.DB,
    `INSERT INTO audit_log (id, actor_kind, actor_id, action, entity_kind, entity_id, vendor_id, reason, details_json, vendor_visible, created_at)
     VALUES (?, 'nexus', ?, 'contract_acknowledged', 'vendor', ?, ?, ?, ?, 1, ?)`,
    newId("aud"), s.nexusUserId, vendorId, vendorId, note,
    JSON.stringify({ version: acceptance.version, signerName: acceptance.signerName,
      contentHash: acceptance.contentHash }), now);
  await notify(c.env.DB, "vendor", vendorId, "contract_acknowledged",
    "Partnership confirmed - signed contract parked",
    `SaveGara checked and parked your signed agreement v${acceptance.version}. ` +
    (vendor.status === "active"
      ? "You can publish offers when your setup is ready."
      : "Nexus approval is still the next step before publishing."),
    "vendor", vendorId);
  await run(c.env.DB,
    `UPDATE notifications SET dismissed_at = COALESCE(dismissed_at, ?),
       read_at = COALESCE(read_at, ?), archived_at = COALESCE(archived_at, ?),
       archive_reason = COALESCE(archive_reason, 'resolved')
     WHERE recipient_kind = 'nexus' AND kind = 'contract_signed' AND entity_id = ?`,
    now, now, now, vendorId).catch(() => {});
  await run(c.env.DB,
    `UPDATE activity_events SET archived_at = COALESCE(archived_at, ?), archived_by = ?
     WHERE vendor_id = ? AND event_kind = 'contract_accepted' AND archived_at IS NULL`,
    now, s.nexusUserId, vendorId).catch(() => {});
  await activity(c.env.DB, "nexus", s.nexusUserId!, "contract_acknowledged", "vendor", vendorId,
    `Acknowledged and parked signed contract for ${vendor.business_name}`);
  const updated = await contractAcceptance(c.env.DB, vendorId);
  return c.json({ ok: true, contractAcceptance: updated,
    nextAction: partnerNextAction(vendor, updated, setup),
    message: "Acknowledged and parked in Vendors -> Manage. Signed copy stays downloadable there." });
});

// Chase an unsigned vendor without creating a support ticket.
app.post("/api/v1/nexus/vendors/:id/contract/remind", requireKind("nexus"), async (c) => {
  const vendorId = c.req.param("id")!;
  const vendor = await first<any>(c.env.DB,
    "SELECT * FROM vendors WHERE id = ? AND deleted_at IS NULL", vendorId);
  if (!vendor) return c.json({ error: "not_found", message: "Vendor not found" }, 404);
  if (await contractAcceptance(c.env.DB, vendorId))
    return c.json({ error: "already_signed", message: "Already signed - acknowledge and park it instead." }, 409);
  const s = c.get("session")!;
  await notify(c.env.DB, "vendor", vendorId, "contract_reminder",
    "Please sign your SaveGara vendor agreement",
    "Vendor Portal -> Business -> tick the sections and sign. No fee, no binding period. " +
    "Draft offers are allowed now; publishing needs approval + signature.",
    "vendor", vendorId);
  let emailed = false;
  if (vendor.email) {
    const result = await sendEmail(c.env, {
      to: vendor.email, subject: "Please sign your SaveGara vendor agreement",
      text: `Namaste ${vendor.business_name},\n\nPlease sign the SaveGara vendor agreement ` +
        `in Vendor Portal -> Business. No fee, no binding period, no exclusivity.\n\n` +
        `${c.env.APP_BASE_URL ?? "https://app.savegara.com"}/vendor\n\n- SaveGara`,
      idempotencyKey: `contract-remind-${vendorId}-${new Date().toISOString().slice(0, 10)}`,
      tag: "contract_reminder",
    }).catch(() => ({ ok: false }));
    emailed = !!result.ok;
  }
  await run(c.env.DB,
    `INSERT INTO audit_log (id, actor_kind, actor_id, action, entity_kind, entity_id, vendor_id, reason, vendor_visible, created_at)
     VALUES (?, 'nexus', ?, 'contract_reminder_sent', 'vendor', ?, ?, ?, 1, ?)`,
    newId("aud"), s.nexusUserId, vendorId, vendorId,
    emailed ? "In-app + email reminder" : "In-app reminder (email not sent)", nowIso());
  return c.json({ ok: true, emailed,
    message: emailed ? "Reminder sent in-app and by email."
      : "Reminder sent in-app. Email was not sent (provider/address unavailable)." });
});

// Vendor offers (minimal v1: create + list, go-live checklist enforced)
const offerCreate = z.object({
  title: z.string().trim().min(3).max(160),
  categorySlug: z.string().trim().max(60).optional(),
  categorySlugs: z.array(z.string().trim().max(60)).max(6).optional(),
  dealType: z.enum(["last_minute","coupon","discount","flash_sale","bundle"]).optional(),
  description: z.string().trim().max(2000).optional(),
  normalPricePaisa: z.number().int().positive(),
  dealPricePaisa: z.number().int().positive().optional(),
  quantityTotal: z.number().int().positive().max(100000),
  paymentMode: z.enum(["pay_at_venue", "token", "full_prepay"]).default("pay_at_venue"),
  feeModel: z.enum(["legacy", "booking_fee"]).optional(),
  tokenAmountPaisa: z.number().int().positive().nullable().optional(),
  termsInclusions: z.string().trim().min(3).max(2000),
  redemptionMethod: z.string().trim().min(3).max(1000),
  expiresAt: z.string().datetime().nullable().optional(),
  photoUrl: z.string().trim().max(2048).refine(
    (u) => u === "" || u.startsWith("https://") || /^\/media\/offers\/[A-Za-z0-9_\-./]+$/.test(u),
    "Photo URL must start with https://").optional(),
  publish: z.boolean().default(false),
  deliveryMode: z.enum(["visit", "delivery", "both"]).default("visit"),
  deliveryAreas: z.string().trim().max(300).optional(),
  deliveryPrepMinutes: z.number().int().min(0).max(1440).optional(),
  freeDeliveryThresholdPaisa: z.number().int().min(0).optional(),
  memberPricePaisa: z.number().int().positive().nullable().optional(),
  plusMemberOnly: z.boolean().optional(),
  plusEarlyAccessMinutes: z.number().int().min(0).max(10080).optional(),
  peakPricePaisa: z.number().int().positive().nullable().optional(),
  offPeakPricePaisa: z.number().int().positive().nullable().optional(),
  bookable: z.boolean().optional(),
  acceptRequired: z.boolean().optional(),
  photoUrls: z.array(z.string().trim().max(2048).refine(
    (u) => u.startsWith("https://") || /^\/media\/offers\/[A-Za-z0-9_\-./]+$/.test(u),
    "Photo URLs must start with https://")).max(8).optional(),
  videoUrl: z.string().trim().max(2048).refine(
    (u) => u === "" || /^https:\/\/(www\.)?(youtube\.com|youtu\.be|vimeo\.com)\//.test(u) || /^https:\/\/[^\s]+\.(mp4|webm)(\?[^\s]*)?$/i.test(u),
    "Video must be an https YouTube/Vimeo link or direct .mp4/.webm URL").optional(),
});


async function syncDealCategories(db: any, dealId: string, slugs: string[]) {
  const clean = [...new Set(slugs.map((x) => x.trim().toLowerCase()).filter(Boolean))].slice(0, 6);
  if (!clean.length) return null;
  const rows = await all<any>(db,
    `SELECT id, slug FROM categories WHERE slug IN (${clean.map(() => "?").join(",")})
       AND COALESCE(is_active,1)=1`, ...clean).catch(() => []);
  const ordered = clean.map((slug) => rows.find((r) => r.slug === slug)).filter(Boolean);
  if (!ordered.length) return null;
  await run(db, "DELETE FROM deal_categories WHERE deal_id=?", dealId).catch(() => {});
  for (const [i, cat] of ordered.entries())
    await run(db, `INSERT OR IGNORE INTO deal_categories (deal_id, category_id, is_primary, created_at)
      VALUES (?, ?, ?, ?)`, dealId, cat.id, i === 0 ? 1 : 0, nowIso()).catch(() => {});
  return ordered[0].id as string;
}
app.post("/api/v1/vendor/offers", requireKind("vendor"), async (c) => {
  const input = await body(c, offerCreate);
  if (isResponse(input)) return input;
  const s = c.get("session")!;
  const feeReady = await vendorFeeReady(c.env.DB, s.vendorId!);
  const autoSplit = feeReady.accepted;
  if (input.feeModel === "booking_fee" && !autoSplit)
    return c.json({ error: "fee_agreement_required", message: "Accept the current booking-fee rate in Sales before publishing a booking-fee deal" }, 409);
  let dealPricePaisa = input.dealPricePaisa ?? 0;
  let split: Awaited<ReturnType<typeof applyVendorFeeSplit>> = null;
  if (autoSplit) {
    try { split = await applyVendorFeeSplit(c.env.DB, s.vendorId!, input.normalPricePaisa); }
    catch (e) { return c.json({ error: "validation", message: e instanceof Error ? e.message : "Could not apply the booking-fee split" }, 422); }
    if (!split) return c.json({ error: "fee_agreement_required", message: "Accept the current booking-fee rate in Sales before publishing a booking-fee deal" }, 409);
    dealPricePaisa = split.dealPricePaisa;
  } else if (!input.dealPricePaisa) {
    return c.json({ error: "validation", message: "Deal price is required" }, 422);
  }
  if (dealPricePaisa >= input.normalPricePaisa)
    return c.json({ error: "validation", message: "Deal price must be below normal price" }, 422);
  const gate = await publishGate(c.env.DB, s.vendorId!);
  const category = input.categorySlug
    ? await first<any>(c.env.DB, "SELECT id FROM categories WHERE slug = ?", input.categorySlug) : null;
  const status = input.publish && gate.canPublish ? "live" : "paused";
  const pausedReason = status === "paused"
    ? (gate.draftReason ?? "Draft — publish to go live") : null;
  const id = newId("deal"), now = nowIso();
  await run(c.env.DB,
    `INSERT INTO deals (id, vendor_id, category_id, title, description, status, paused_reason,
       normal_price_paisa, deal_price_paisa, quantity_total, payment_mode, token_amount_paisa,
       terms_inclusions, redemption_method, expires_at, photo_keys_json, delivery_mode, delivery_json,
       member_price_paisa, plus_member_only, plus_early_access_minutes, peak_price_paisa, off_peak_price_paisa,
       bookable, accept_required, video_key, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, s.vendorId, category?.id ?? null, input.title, input.description ?? null, status, pausedReason,
    input.normalPricePaisa, dealPricePaisa, input.quantityTotal, split ? "pay_at_venue" : input.paymentMode,
    input.tokenAmountPaisa ?? null, input.termsInclusions, input.redemptionMethod,
    input.expiresAt ?? null, input.photoUrls ? storedPhotos(input.photoUrls) : storedPhoto(input.photoUrl), input.deliveryMode ?? "visit",
    JSON.stringify({ areas: input.deliveryAreas ?? null, prepMinutes: input.deliveryPrepMinutes ?? null, freeThresholdPaisa: input.freeDeliveryThresholdPaisa ?? null }),
    input.memberPricePaisa ?? null, input.plusMemberOnly ? 1 : 0, input.plusEarlyAccessMinutes ?? 0,
    input.peakPricePaisa ?? null, input.offPeakPricePaisa ?? null,
    input.bookable ? 1 : 0, input.acceptRequired ? 1 : 0, input.videoUrl || null, now, now);
  const primaryCat = await syncDealCategories(c.env.DB, id,
    input.categorySlugs?.length ? input.categorySlugs : input.categorySlug ? [input.categorySlug] : []);
  if (primaryCat) await run(c.env.DB, "UPDATE deals SET category_id=? WHERE id=?", primaryCat, id);
  if (input.dealType) await run(c.env.DB, "UPDATE deals SET deal_type=? WHERE id=?", input.dealType, id);
  if (split)
    await run(c.env.DB,
      "UPDATE deals SET fee_model='booking_fee', commission_rate_bps=?, agreed_discount_bps=?, fee_override=0, payment_mode='pay_at_venue', deal_price_paisa=? WHERE id=?",
      split.commissionRateBps, split.agreedDiscountBps, split.dealPricePaisa, id);
  await activity(c.env.DB, "vendor", s.vendorId!, status === "live" ? "deal_published" : "deal_created",
    "deal", id, input.title);
  const created = await first<any>(c.env.DB, `${DEAL_SELECT} WHERE d.id=?`, id);
  return c.json({ offer: created ? { ...mapDeal(created), pausedReason }
    : { id, title: input.title, status, pausedReason },
    publishGate: gate, publishBlocked: input.publish && !gate.canPublish ? gate.reasons : [] }, 201);
});

app.get("/api/v1/vendor/offers", requireKind("vendor"), async (c) => {
  const rows = await all<any>(c.env.DB, `${DEAL_SELECT} WHERE d.vendor_id = ? AND d.deleted_at IS NULL ORDER BY d.created_at DESC`,
    c.get("session")!.vendorId);
  return c.json({ offers: rows.map((r) => ({ ...mapDeal(r), pausedReason: r.paused_reason })) });
});


// Duplicate offer: paused copy, claimed/price-proof reset, categories copied,
// future slots copied unbooked. Vendor copies own; Nexus may copy to another vendor.
const duplicateSchema = z.object({ targetVendorId: z.string().trim().min(1).max(80).optional(),
  title: z.string().trim().min(3).max(160).optional(), copySlots: z.boolean().default(true) });
async function duplicateOffer(c: any, source: any, targetVendorId: string, title?: string, copySlots = true) {
  const target = await first<any>(c.env.DB, "SELECT id,status,business_name FROM vendors WHERE id=? AND deleted_at IS NULL", targetVendorId);
  if (!target) return null;
  const id = newId("deal"), now = nowIso();
  const expires = source.expires_at && Date.parse(source.expires_at) > Date.now() ? source.expires_at : null;
  let split: Awaited<ReturnType<typeof applyVendorFeeSplit>> = null;
  try { split = await applyVendorFeeSplit(c.env.DB, targetVendorId, source.normal_price_paisa); }
  catch { split = null; }
  const dealPrice = split?.dealPricePaisa ?? source.deal_price_paisa;
  const paymentMode = split ? "pay_at_venue" : source.payment_mode;
  const commissionBps = split?.commissionRateBps ?? source.commission_rate_bps;
  await run(c.env.DB, `INSERT INTO deals (id,vendor_id,category_id,title,description,deal_type,status,paused_reason,
    normal_price_paisa,deal_price_paisa,member_price_paisa,peak_price_paisa,off_peak_price_paisa,quantity_total,quantity_claimed,
    payment_mode,token_amount_paisa,commission_rate_bps,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,video_key,
    branch_ids_json,delivery_mode,delivery_json,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id,targetVendorId,source.category_id,title ?? `${source.title} (copy)`.slice(0,160),source.description,source.deal_type ?? "discount",
    "paused","Duplicated draft — review details, price proof and dates, then publish",
    source.normal_price_paisa,dealPrice,source.member_price_paisa,source.peak_price_paisa,source.off_peak_price_paisa,
    source.quantity_total,0,paymentMode,source.token_amount_paisa,commissionBps,source.terms_inclusions,
    source.redemption_method,source.cancellation_policy,source.photo_keys_json,source.video_key,
    targetVendorId===source.vendor_id ? source.branch_ids_json : null,source.delivery_mode,source.delivery_json,
    source.bookable,source.accept_required,source.plus_early_access_minutes,source.plus_member_only,null,expires,now,now);
  if (split)
    await run(c.env.DB,
      "UPDATE deals SET fee_model='booking_fee', agreed_discount_bps=?, fee_override=0, commission_rate_bps=?, deal_price_paisa=?, payment_mode='pay_at_venue' WHERE id=?",
      split.agreedDiscountBps, split.commissionRateBps, split.dealPricePaisa, id);
  const cats = await all<any>(c.env.DB,"SELECT category_id,is_primary FROM deal_categories WHERE deal_id=?",source.id).catch(()=>[]);
  for (const cat of cats) await run(c.env.DB,
    "INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES (?,?,?,?)",
    id,cat.category_id,cat.is_primary,now).catch(()=>{});
  let slotsCopied=0;
  if (copySlots) {
    const slots=await all<any>(c.env.DB,
      "SELECT * FROM deal_slots WHERE deal_id=? AND slot_date>=date('now') ORDER BY slot_date,starts_at",source.id).catch(()=>[]);
    for (const sl of slots) { await run(c.env.DB,`INSERT OR IGNORE INTO deal_slots
      (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`,newId("slot"),id,
      targetVendorId===source.vendor_id ? sl.branch_id : null,sl.slot_date,sl.starts_at,sl.ends_at,sl.capacity,0,sl.is_peak,now,now); slotsCopied++; }
  }
  const row=await first<any>(c.env.DB,`${DEAL_SELECT} WHERE d.id=?`,id);
  return { offer:{...mapDeal(row),pausedReason:row.paused_reason}, sourceOfferId:source.id,
    targetVendorId, targetVendorName:target.business_name, slotsCopied,
    note:"Paused copy created. Edit details and re-attest price proof before publishing." };
}
app.post("/api/v1/vendor/offers/:id/duplicate", requireKind("vendor"), async (c) => {
  const input=await body(c,duplicateSchema); if(isResponse(input)) return input;
  const source=await first<any>(c.env.DB,"SELECT * FROM deals WHERE id=? AND vendor_id=? AND deleted_at IS NULL",
    c.req.param("id"),c.get("session")!.vendorId);
  if(!source) return c.json({error:"not_found",message:"Offer not found"},404);
  const result=await duplicateOffer(c,source,c.get("session")!.vendorId!,input.title,input.copySlots);
  await activity(c.env.DB,"vendor",c.get("session")!.vendorId!,"deal_duplicated","deal",result!.offer.id,`Duplicated ${source.title}`);
  return c.json(result,201);
});
app.get("/api/v1/nexus/offers", requireKind("nexus"), async (c) => {
  const rows=await all<any>(c.env.DB,`${DEAL_SELECT} WHERE d.deleted_at IS NULL ORDER BY d.created_at DESC LIMIT 200`);
  const vendors=await all<any>(c.env.DB,"SELECT id,vendor_number,business_name,status FROM vendors WHERE deleted_at IS NULL ORDER BY vendor_number IS NULL, vendor_number ASC");
  return c.json({offers:rows.map(r=>({...mapDeal(r),pausedReason:r.paused_reason})),
    vendors:vendors.map(v=>({id:v.id,vendorNumber:vendorNumberLabel(v.vendor_number),businessName:v.business_name,status:v.status}))});
});
app.post("/api/v1/nexus/offers/:id/duplicate", requireKind("nexus"), async (c) => {
  const input=await body(c,duplicateSchema); if(isResponse(input)) return input;
  const source=await first<any>(c.env.DB,"SELECT * FROM deals WHERE id=? AND deleted_at IS NULL",c.req.param("id"));
  if(!source) return c.json({error:"not_found",message:"Offer not found"},404);
  const result=await duplicateOffer(c,source,input.targetVendorId ?? source.vendor_id,input.title,input.copySlots);
  if(!result) return c.json({error:"not_found",message:"Target vendor not found"},404);
  await run(c.env.DB,`INSERT INTO audit_log (id,actor_kind,actor_id,action,entity_kind,entity_id,vendor_id,reason,details_json,vendor_visible,created_at)
    VALUES (?,'nexus',?,'offer_duplicated','deal',?,?,?, ?,0,?)`,newId("aud"),c.get("session")!.nexusUserId,
    result.offer.id,result.targetVendorId,`Duplicated from ${source.id}`,JSON.stringify({sourceOfferId:source.id,sourceVendorId:source.vendor_id}),nowIso());
  await notify(c.env.DB,"vendor",result.targetVendorId,"offer_duplicated","Offer copied to your portal",
    `${result.offer.title} is a paused draft — review and publish when ready.`,"deal",result.offer.id);
  return c.json(result,201);
});

/** Soft-delete an offer. Claims, receipts, payments and reviews stay on the
 *  deal row so booking history is never wiped. Offers that already have a
 *  claim must be paused instead of deleted. */
async function softDeleteOffer(c: any, deal: any, actorKind: "vendor" | "nexus", actorId: string) {
  const claims = await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) n FROM claims WHERE deal_id=?", deal.id);
  const receipts = await first<{ n: number }>(c.env.DB,
    `SELECT COUNT(*) n FROM booking_receipts r JOIN claims cl ON cl.id=r.claim_id WHERE cl.deal_id=?`, deal.id)
    .catch(() => ({ n: 0 }));
  const payments = await first<{ n: number }>(c.env.DB,
    `SELECT COUNT(*) n FROM payments p JOIN claims cl ON cl.id=p.claim_id WHERE cl.deal_id=?`, deal.id)
    .catch(() => ({ n: 0 }));
  const claimCount = Number(claims?.n ?? 0);
  if (claimCount > 0 || Number(receipts?.n ?? 0) > 0 || Number(payments?.n ?? 0) > 0) {
    return c.json({
      error: "conflict",
      message: `This offer has ${claimCount || "existing"} claim${claimCount === 1 ? "" : "s"}. Pause it instead so booking history, receipts, and paid fees stay intact.`,
      claimCount,
    }, 409);
  }
  const now = nowIso();
  await run(c.env.DB,
    `UPDATE deals SET deleted_at=?, status='ended', paused_reason=?, updated_at=?
     WHERE id=? AND deleted_at IS NULL`,
    now, "Deleted — hidden from customers and offer lists", now, deal.id);
  await activity(c.env.DB, actorKind, actorId, "deal_updated", "deal", deal.id, `Deleted ${deal.title}`);
  return c.json({ ok: true, deleted: true, id: deal.id, title: deal.title });
}

app.delete("/api/v1/vendor/offers/:id", requireKind("vendor"), async (c) => {
  const s = c.get("session")!;
  const deal = await first<any>(c.env.DB,
    "SELECT * FROM deals WHERE id=? AND vendor_id=? AND deleted_at IS NULL",
    c.req.param("id"), s.vendorId);
  if (!deal) return c.json({ error: "not_found", message: "Offer not found" }, 404);
  return softDeleteOffer(c, deal, "vendor", s.vendorId!);
});

app.delete("/api/v1/nexus/offers/:id", requireKind("nexus"), async (c) => {
  const deal = await first<any>(c.env.DB,
    "SELECT * FROM deals WHERE id=? AND deleted_at IS NULL", c.req.param("id"));
  if (!deal) return c.json({ error: "not_found", message: "Offer not found" }, 404);
  const result = await softDeleteOffer(c, deal, "nexus", c.get("session")!.nexusUserId!);
  if (result.status === 200) {
    await audit(c.env.DB, c.get("session")!.nexusUserId!, "offer_deleted", "deal", deal.id,
      deal.vendor_id, `Deleted ${deal.title}`, { previousStatus: deal.status }, true);
    await notify(c.env.DB, "vendor", deal.vendor_id, "offer_deleted", "Offer deleted",
      `${deal.title} was removed from SaveGara. Booking history was not changed.`, "deal", deal.id);
  }
  return result;
});

app.get("/api/v1/vendor/orders", requireKind("vendor"), async (c) => {
  // Bookings (not just today): server-side date + offering/package + stage
  // + search filters with paging, so hundreds/day stay fast. Booking date =
  // slot date when booked into a slot, else the claim date (Nepal time,
  // UTC+5:45). "Past unused" = still active but its date/expiry has passed.
  const vendorId = c.get("session")!.vendorId;
  const q = c.req.query();
  const stage = q.stage ?? "action";
  const whenFilter = q.when ?? "all";
  const dealId = (q.dealId ?? "").trim().slice(0, 80);
  const onDate = /^\d{4}-\d{2}-\d{2}$/.test(q.date ?? "") ? q.date! : "";
  const search = (q.search ?? "").trim().slice(0, 80);
  const limit = Math.min(100, Math.max(1, parseInt(q.limit ?? "50", 10) || 50));
  const offset = Math.max(0, parseInt(q.offset ?? "0", 10) || 0);
  const stageWhere: Record<string, string> = {
    action: "cl.status IN ('pending_acceptance','issued')",
    awaiting_acceptance: "cl.status='pending_acceptance'",
    confirmed: "cl.status='issued' AND cl.checked_in_at IS NULL",
    checked_in: "cl.status='issued' AND cl.checked_in_at IS NOT NULL",
    redeemed: "cl.status='redeemed'",
    cancelled: "cl.status IN ('cancelled','no_show','expired','disputed')",
    all: "1=1",
  };
  const TODAY = "date('now','+5 hours','+45 minutes')";
  const BD = "COALESCE(ds.slot_date, date(cl.created_at,'+5 hours','+45 minutes'))";
  const PAST_UNUSED = `(cl.status IN ('pending_acceptance','issued') AND (${BD} < ${TODAY}
    OR (cl.expires_at IS NOT NULL AND cl.expires_at < datetime('now'))))`;
  const whenWhere: Record<string, string> = {
    all: "1=1",
    today: `${BD} = ${TODAY}`,
    tomorrow: `${BD} = date(${TODAY},'+1 day')`,
    yesterday: `${BD} = date(${TODAY},'-1 day')`,
    upcoming: `${BD} >= ${TODAY}`,
    past: `${BD} < ${TODAY}`,
    past_unused: PAST_UNUSED,
    date: onDate ? `${BD} = ?` : "1=1",
  };
  const from = `FROM claims cl JOIN deals d ON d.id = cl.deal_id
     JOIN users u ON u.id = cl.user_id
     LEFT JOIN claim_deliveries dl ON dl.claim_id = cl.id
     LEFT JOIN deal_slots ds ON ds.id = cl.slot_id`;
  // Shared filters (offering + search); stage/date counts each apply the
  // other dimension so tab/chip numbers always match what tapping shows.
  const shared: string[] = ["cl.vendor_id = ?", "(cl.fee_status IS NULL OR cl.fee_status IN ('none','paid'))"];
  const sharedParams: unknown[] = [vendorId];
  if (dealId) { shared.push("cl.deal_id = ?"); sharedParams.push(dealId); }
  if (search) {
    shared.push("(cl.claim_code LIKE ? OR u.name LIKE ? OR d.title LIKE ?)");
    const like = `%${search.replaceAll("%", "")}%`;
    sharedParams.push(like, like, like);
  }
  const whenSql = whenWhere[whenFilter] ?? whenWhere.all;
  const whenParams = whenFilter === "date" && onDate ? [onDate] : [];
  const stageSql = stageWhere[stage] ?? stageWhere.action;
  const where = [...shared, stageSql, whenSql];
  const params = [...sharedParams, ...whenParams];
  const pastFirst = ["past", "yesterday", "past_unused"].includes(whenFilter);
  const totalRow = await first<any>(c.env.DB,
    `SELECT COUNT(*) n ${from} WHERE ${where.join(" AND ")}`, ...params);
  const rows = await all<any>(c.env.DB,
    `SELECT cl.*, d.title AS deal_title, u.name AS customer_name,
            dl.partner AS delivery_partner, dl.fee_paisa AS delivery_fee_paisa,
            dl.status AS delivery_status, dl.address AS delivery_address,
            ds.slot_date, ds.starts_at AS slot_starts_at, ds.ends_at AS slot_ends_at,
            ${BD} AS booking_date,
            CASE WHEN ${PAST_UNUSED} THEN 1 ELSE 0 END AS past_unused
     ${from} WHERE ${where.join(" AND ")}
     ORDER BY ${pastFirst ? `${BD} DESC, cl.created_at DESC` :
       `CASE WHEN cl.status='pending_acceptance' THEN 0
             WHEN cl.status='issued' AND cl.checked_in_at IS NOT NULL THEN 1
             WHEN cl.status='issued' THEN 2 ELSE 3 END,
        COALESCE(ds.slot_date || ' ' || ds.starts_at, cl.created_at) ASC,
        cl.created_at DESC`}
     LIMIT ? OFFSET ?`, ...params, limit, offset);
  const stageCounts = await all<any>(c.env.DB,
    `SELECT CASE WHEN cl.status='pending_acceptance' THEN 'awaiting_acceptance'
                 WHEN cl.status='issued' AND cl.checked_in_at IS NOT NULL THEN 'checked_in'
                 WHEN cl.status='issued' THEN 'confirmed'
                 WHEN cl.status='redeemed' THEN 'redeemed' ELSE 'cancelled' END stage,
            COUNT(*) n ${from} WHERE ${[...shared, whenSql].join(" AND ")} GROUP BY stage`,
    ...sharedParams, ...whenParams).catch(() => []);
  const byStage: Record<string, number> = { awaiting_acceptance: 0, confirmed: 0, checked_in: 0, redeemed: 0, cancelled: 0 };
  for (const r of stageCounts) byStage[r.stage] = r.n;
  byStage.action = byStage.awaiting_acceptance + byStage.confirmed + byStage.checked_in;
  byStage.all = byStage.action + byStage.redeemed + byStage.cancelled;
  const wc = await first<any>(c.env.DB,
    `SELECT COUNT(*) AS all_n,
       SUM(CASE WHEN ${whenWhere.today} THEN 1 ELSE 0 END) AS today,
       SUM(CASE WHEN ${whenWhere.tomorrow} THEN 1 ELSE 0 END) AS tomorrow,
       SUM(CASE WHEN ${whenWhere.yesterday} THEN 1 ELSE 0 END) AS yesterday,
       SUM(CASE WHEN ${whenWhere.upcoming} THEN 1 ELSE 0 END) AS upcoming,
       SUM(CASE WHEN ${whenWhere.past} THEN 1 ELSE 0 END) AS past,
       SUM(CASE WHEN ${PAST_UNUSED} THEN 1 ELSE 0 END) AS past_unused
     ${from} WHERE ${[...shared, stageSql].join(" AND ")}`, ...sharedParams)
    .catch(() => null);
  const whenCounts = { all: wc?.all_n ?? 0, today: wc?.today ?? 0, tomorrow: wc?.tomorrow ?? 0,
    yesterday: wc?.yesterday ?? 0, upcoming: wc?.upcoming ?? 0, past: wc?.past ?? 0,
    past_unused: wc?.past_unused ?? 0 };
  // Offering/package picker: every vendor offering with its booking count.
  const offers = await all<any>(c.env.DB,
    `SELECT d.id, d.title, d.status, COUNT(cl.id) AS bookings
     FROM deals d LEFT JOIN claims cl ON cl.deal_id = d.id AND cl.vendor_id = ?
     WHERE d.vendor_id = ? AND d.deleted_at IS NULL
     GROUP BY d.id ORDER BY bookings DESC, d.title LIMIT 200`, vendorId, vendorId)
    .catch(() => []);
  return c.json({ orders: rows.map((r) => ({ ...mapClaim(r), customerName: r.customer_name })),
    total: totalRow?.n ?? rows.length, limit, offset, stage, when: whenFilter,
    date: onDate || null, dealId: dealId || null,
    counts: byStage, whenCounts,
    offers: offers.map((o) => ({ id: o.id, title: o.title, status: o.status, bookings: o.bookings })),
    stageLabels: BOOKING_STAGE_LABELS });
});

const redeemSchema = z.object({ claimCode: z.string().trim().min(4).max(200) });
app.post("/api/v1/vendor/orders/redeem", requireKind("vendor"), async (c) => {
  const input = await body(c, redeemSchema);
  if (isResponse(input)) return input;
  const s = c.get("session")!;
  const claim = await first<any>(c.env.DB,
    `SELECT cl.*, d.title AS deal_title FROM claims cl JOIN deals d ON d.id = cl.deal_id
     WHERE cl.claim_code = ?`, normaliseClaimCode(input.claimCode));
  if (!claim) return c.json({ error: "not_found", message: "Claim code not found" }, 404);
  if (claim.vendor_id !== s.vendorId)
    return c.json({ error: "forbidden", message: "This code belongs to another vendor" }, 403);
  if (claim.status === "redeemed") return c.json({ error: "conflict", message: "Already redeemed" }, 409);
  if (claim.status !== "issued")
    return c.json({ error: "conflict", message: `Claim is ${claim.status}, cannot redeem` }, 409);
  if (!feeCodeVisible(claim))
    return c.json({ error: "payment_required", message: "Booking fee is not confirmed, so this code cannot be redeemed" }, 409);
  const now = nowIso();
  const payout = claim.payout_status === "held" ? "released" : claim.payout_status;
  // Atomic: a double scan / two staff at once can only redeem once.
  const upd = await run(c.env.DB,
    "UPDATE claims SET status='redeemed', redeemed_at=?, redeemed_by_staff_id=?, payout_status=?, updated_at=? WHERE id=? AND status='issued'",
    now, s.vendorStaffId, payout, now, claim.id);
  if (!upd?.meta?.changes)
    return c.json({ error: "conflict", message: "Already redeemed (another scan won)" }, 409);
  await bookingEvent(c.env.DB, claim.id, "vendor", s.vendorStaffId ?? s.vendorId,
    "redeemed", bookingStage(claim), "redeemed",
    payout === "released" ? "Code scanned/entered — payout released" : "Code scanned/entered");
  if (payout === "released")
    await run(c.env.DB,
      `INSERT INTO payout_ledger (id, vendor_id, claim_id, entry_kind, amount_paisa, note, created_by, created_at)
       VALUES (?, ?, ?, 'released', ?, 'Released on redemption', ?, ?)`,
      newId("pay"), s.vendorId, claim.id, claim.vendor_payable_paisa, s.vendorStaffId, now);
  // Referral reward: both sides +100 points on first redemption (once).
  const referral = await first<any>(c.env.DB,
    "SELECT * FROM referrals WHERE referred_user_id=? AND status='pending'", claim.user_id).catch(() => null);
  if (referral) {
    await run(c.env.DB, "UPDATE referrals SET status='rewarded', rewarded_at=? WHERE id=?", now, referral.id);
    for (const uid of [referral.referrer_user_id, referral.referred_user_id]) {
      await recordPoints(c.env.DB, uid, referral.points_each, "referral", "referral", referral.id,
        { note: "Friend redeemed their first deal" });
      await notify(c.env.DB, "customer", uid, "referral_reward", "Referral reward 🎉",
        `+${referral.points_each} points — your referral redeemed their first deal.`, "referral", referral.id);
    }
  }
  await notify(c.env.DB, "customer", claim.user_id, "claim_redeemed", "Deal redeemed",
    `${claim.deal_title} · code ${claim.claim_code}`, "claim", claim.id);
  await activity(c.env.DB, "vendor", s.vendorId!, "redeem", "claim", claim.id, `Redeemed ${claim.deal_title}`);
  await emailClaimParties(c, claim.id, "redeemed",
    `Claim redeemed: ${claim.deal_title}`,
    `Claim ${claim.claim_code} for "${claim.deal_title}" was redeemed.${payout === "released" ? " Your payout is released and queued in Nexus Money." : ""}\n\n- SaveGara`,
    `Deal redeemed: ${claim.deal_title}`,
    `Your SaveGara deal "${claim.deal_title}" (code ${claim.claim_code}) was redeemed. Dhanyabad! You can review it from your Wallet.\n\n- SaveGara`);
  await emitWebhook(c, claim.vendor_id, "claim_redeemed",
    { claimId: claim.id, claimCode: claim.claim_code, dealTitle: claim.deal_title, payoutStatus: payout });
  if (payout === "released")
    await emitWebhook(c, claim.vendor_id, "payout_released",
      { claimId: claim.id, claimCode: claim.claim_code, amountPaisa: claim.vendor_payable_paisa });
  return c.json({ ok: true, claim: { id: claim.id, claimCode: claim.claim_code,
    status: "redeemed", stage: "redeemed", stageLabel: BOOKING_STAGE_LABELS.redeemed,
    dealTitle: claim.deal_title, payoutStatus: payout,
    balanceDuePaisa: claim.balance_due_paisa, redeemedAt: now } });
});


// ------------------------------------------------- slots, booking decisions, messages
const slotCreate = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startsAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endsAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  capacity: z.number().int().min(1).max(10000),
  branchId: z.string().optional(),
  isPeak: z.boolean().optional(),
});
function mapSlot(r: any) {
  return { id: r.id, dealId: r.deal_id, branchId: r.branch_id, date: r.slot_date,
    startsAt: r.starts_at, endsAt: r.ends_at, capacity: r.capacity, booked: r.booked,
    capacityLeft: Math.max(0, r.capacity - r.booked), isPeak: !!r.is_peak };
}
async function vendorDeal(c: any, id: string) {
  return first<any>(c.env.DB, "SELECT * FROM deals WHERE id=? AND vendor_id=? AND deleted_at IS NULL",
    id, c.get("session")!.vendorId);
}
app.get("/api/v1/vendor/offers/:id/slots", requireKind("vendor"), async (c) => {
  const deal = await vendorDeal(c, c.req.param("id")!);
  if (!deal) return c.json({ error: "not_found", message: "Offer not found" }, 404);
  const rows = await all<any>(c.env.DB, "SELECT * FROM deal_slots WHERE deal_id=? ORDER BY slot_date, starts_at", deal.id);
  return c.json({ slots: rows.map(mapSlot), bookable: !!deal.bookable, acceptRequired: !!deal.accept_required });
});
app.post("/api/v1/vendor/offers/:id/slots", requireKind("vendor"), async (c) => {
  const input = await body(c, slotCreate);
  if (isResponse(input)) return input;
  const deal = await vendorDeal(c, c.req.param("id")!);
  if (!deal) return c.json({ error: "not_found", message: "Offer not found" }, 404);
  if (input.endsAt && input.endsAt <= input.startsAt)
    return c.json({ error: "validation", message: "Slot end must be after start" }, 422);
  if (input.branchId) {
    const branch = await first(c.env.DB, "SELECT id FROM vendor_branches WHERE id=? AND vendor_id=?",
      input.branchId, c.get("session")!.vendorId);
    if (!branch) return c.json({ error: "validation", message: "Branch not found for this vendor" }, 422);
  }
  const duplicate = await first(c.env.DB,
    "SELECT id FROM deal_slots WHERE deal_id=? AND slot_date=? AND starts_at=? AND COALESCE(branch_id,'')=COALESCE(?,'')",
    deal.id, input.date, input.startsAt, input.branchId ?? null);
  if (duplicate) return c.json({ error: "conflict", message: "That date/time slot already exists for this offer" }, 409);
  const id = newId("slot"), now = nowIso();
  try {
    await run(c.env.DB,
      `INSERT INTO deal_slots (id, deal_id, branch_id, slot_date, starts_at, ends_at, capacity, booked, is_peak, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      id, deal.id, input.branchId ?? null, input.date, input.startsAt, input.endsAt ?? null,
      input.capacity, input.isPeak ? 1 : 0, now, now);
  } catch {
    return c.json({ error: "conflict", message: "That date/time slot already exists for this offer" }, 409);
  }
  await run(c.env.DB, "UPDATE deals SET bookable=1, updated_at=? WHERE id=?", now, deal.id);
  const row = await first<any>(c.env.DB, "SELECT * FROM deal_slots WHERE id=?", id);
  return c.json({ slot: mapSlot(row) }, 201);
});
app.patch("/api/v1/vendor/offers/:id/slots/:slotId", requireKind("vendor"), async (c) => {
  const input = await body(c, z.object({ capacity: z.number().int().min(1).max(10000) }));
  if (isResponse(input)) return input;
  const deal = await vendorDeal(c, c.req.param("id")!);
  if (!deal) return c.json({ error: "not_found", message: "Offer not found" }, 404);
  const slot = await first<any>(c.env.DB, "SELECT * FROM deal_slots WHERE id=? AND deal_id=?", c.req.param("slotId"), deal.id);
  if (!slot) return c.json({ error: "not_found", message: "Slot not found" }, 404);
  if (input.capacity < slot.booked)
    return c.json({ error: "validation", message: `Capacity cannot be below ${slot.booked} already booked` }, 422);
  await run(c.env.DB, "UPDATE deal_slots SET capacity=?, updated_at=? WHERE id=?", input.capacity, nowIso(), slot.id);
  return c.json({ slot: mapSlot({ ...slot, capacity: input.capacity }) });
});
app.delete("/api/v1/vendor/offers/:id/slots/:slotId", requireKind("vendor"), async (c) => {
  const deal = await vendorDeal(c, c.req.param("id")!);
  if (!deal) return c.json({ error: "not_found", message: "Offer not found" }, 404);
  const slot = await first<any>(c.env.DB, "SELECT * FROM deal_slots WHERE id=? AND deal_id=?", c.req.param("slotId"), deal.id);
  if (!slot) return c.json({ error: "not_found", message: "Slot not found" }, 404);
  if (slot.booked > 0) return c.json({ error: "conflict", message: "Slot has bookings — reduce capacity or message customers instead of deleting" }, 409);
  await run(c.env.DB, "DELETE FROM deal_slots WHERE id=?", slot.id);
  const left = await first<any>(c.env.DB, "SELECT COUNT(*) n FROM deal_slots WHERE deal_id=?", deal.id);
  if (!left?.n) await run(c.env.DB, "UPDATE deals SET bookable=0, updated_at=? WHERE id=?", nowIso(), deal.id);
  return c.json({ ok: true });
});

async function vendorClaim(c: any, id: string) {
  return first<any>(c.env.DB,
    `SELECT cl.*, d.title AS deal_title FROM claims cl JOIN deals d ON d.id=cl.deal_id
     WHERE cl.id=? AND cl.vendor_id=?`, id, c.get("session")!.vendorId);
}
app.post("/api/v1/vendor/orders/:id/accept", requireKind("vendor"), async (c) => {
  const claim = await vendorClaim(c, c.req.param("id")!);
  if (!claim) return c.json({ error: "not_found", message: "Booking not found" }, 404);
  if (claim.status !== "pending_acceptance")
    return c.json({ error: "conflict", message: `Booking is ${claim.status}, cannot accept` }, 409);
  const now = nowIso();
  const upd = await run(c.env.DB, "UPDATE claims SET status='issued', accepted_at=?, updated_at=? WHERE id=? AND status='pending_acceptance'", now, now, claim.id);
  if (!upd?.meta?.changes) return c.json({ error: "conflict", message: "Booking changed — refresh" }, 409);
  await bookingEvent(c.env.DB, claim.id, "vendor", c.get("session")!.vendorStaffId ?? claim.vendor_id,
    "accepted", "awaiting_acceptance", "confirmed", "Vendor accepted — customer entitled");
  await notify(c.env.DB, "customer", claim.user_id, "claim_accepted", "Booking accepted — you're entitled ✓",
    `${claim.deal_title} · code ${claim.claim_code}`, "claim", claim.id);
  await activity(c.env.DB, "vendor", claim.vendor_id, "claim_accepted", "claim", claim.id, `Accepted ${claim.deal_title}`);
  await emailClaimParties(c, claim.id, "accepted",
    `Booking accepted: ${claim.deal_title}`,
    `You accepted claim ${claim.claim_code} for "${claim.deal_title}". The customer is entitled - redeem their code at the counter.\n\n- SaveGara`,
    `Booking accepted - you're entitled: ${claim.deal_title}`,
    `Good news! The vendor accepted your booking for "${claim.deal_title}".\nYour code: ${claim.claim_code}\nShow it from your Wallet: ${(c.env.APP_BASE_URL ?? "https://app.savegara.com")}/\n\n- SaveGara`);
  await emitWebhook(c, claim.vendor_id, "claim_accepted",
    { claimId: claim.id, claimCode: claim.claim_code, dealTitle: claim.deal_title });
  return c.json({ ok: true, claim: { id: claim.id, status: "issued", acceptedAt: now } });
});
app.post("/api/v1/vendor/orders/:id/decline", requireKind("vendor"), async (c) => {
  const input = await body(c, z.object({ reason: z.string().trim().min(3).max(500) }));
  if (isResponse(input)) return input;
  const claim = await vendorClaim(c, c.req.param("id")!);
  if (!claim) return c.json({ error: "not_found", message: "Booking not found" }, 404);
  if (claim.status !== "pending_acceptance")
    return c.json({ error: "conflict", message: `Booking is ${claim.status}, cannot decline` }, 409);
  const now = nowIso();
  const bookingFeePaid = claim.fee_status === "paid";
  const payout = (claim.amount_paid_paisa > 0 || bookingFeePaid) ? "refund_due" : "none";
  const upd = await run(c.env.DB,
    "UPDATE claims SET status='cancelled', declined_at=?, cancelled_at=?, payout_status=?, updated_at=? WHERE id=? AND status='pending_acceptance'",
    now, now, payout, now, claim.id);
  if (!upd?.meta?.changes) return c.json({ error: "conflict", message: "Booking changed — refresh" }, 409);
  if (bookingFeePaid)
    await run(c.env.DB, "UPDATE claims SET fee_status='refund_due', updated_at=? WHERE id=? AND fee_status='paid'", now, claim.id);
  await bookingEvent(c.env.DB, claim.id, "vendor", c.get("session")!.vendorStaffId ?? claim.vendor_id,
    "declined", "awaiting_acceptance", "cancelled", input.reason);
  await run(c.env.DB, "UPDATE deals SET quantity_claimed=MAX(0,quantity_claimed-?), updated_at=? WHERE id=?",
    claim.party_size, now, claim.deal_id);
  if (claim.slot_id) await run(c.env.DB,
    "UPDATE deal_slots SET booked=MAX(0,booked-?), updated_at=? WHERE id=?", claim.party_size, now, claim.slot_id);
  await run(c.env.DB,
    `INSERT INTO claim_messages (id, claim_id, sender_kind, sender_id, body, created_at) VALUES (?, ?, 'vendor', ?, ?, ?)`,
    newId("msg"), claim.id, c.get("session")!.vendorStaffId ?? claim.vendor_id,
    `Booking declined: ${input.reason}`, now);
  await notify(c.env.DB, "customer", claim.user_id, "claim_declined", "Booking declined",
    `${claim.deal_title}: ${input.reason}${payout === "refund_due" ? " · refund due through SaveGara" : ""}`, "claim", claim.id);
  if (payout === "refund_due") {
    const refundPaisa = bookingFeePaid ? bookingFeeRefundPaisa(claim) : claim.amount_paid_paisa;
    await notify(c.env.DB, "nexus", "nexus", "refund_due", "Refund due — send & mark refunded",
      `${claim.deal_title} · code ${claim.claim_code} · NPR ${Math.round(refundPaisa / 100)} to customer.${bookingFeePaid ? " Booking fee only; venue price is not a SaveGara refund." : ""}`,
      "claim", claim.id);
  }
  // Redeemed points come back when the vendor declines.
  const pointsBack = claim.points_redeemed ?? 0;
  if (pointsBack > 0)
    await recordPoints(c.env.DB, claim.user_id, pointsBack, "claim_decline_refund", "claim", claim.id,
      { actorKind: "vendor", actorId: claim.vendor_id });
  await activity(c.env.DB, "vendor", claim.vendor_id, "claim_declined", "claim", claim.id, `Declined ${claim.deal_title}: ${input.reason}`);
  await emailClaimParties(c, claim.id, "declined",
    `Booking declined: ${claim.deal_title}`,
    `You declined claim ${claim.claim_code} for "${claim.deal_title}": ${input.reason}\nQuantity/slot capacity was restored.${pointsBack ? ` ${pointsBack} customer points were refunded.` : ""}\n\n- SaveGara`,
    `Booking declined: ${claim.deal_title}`,
    `Sorry - the vendor could not accept your booking for "${claim.deal_title}".\nReason: ${input.reason}${pointsBack ? `\nYour ${pointsBack} redeemed points were refunded.` : ""}${payout === "refund_due" ? "\nMoney paid through SaveGara will be refunded under the Purchase Guarantee." : ""}\n\nMore deals: ${(c.env.APP_BASE_URL ?? "https://app.savegara.com")}/\n\n- SaveGara`);
  await emitWebhook(c, claim.vendor_id, "claim_declined",
    { claimId: claim.id, claimCode: claim.claim_code, dealTitle: claim.deal_title, reason: input.reason, pointsRefunded: pointsBack });
  return c.json({ ok: true, claim: { id: claim.id, status: "cancelled", payoutStatus: payout, declinedAt: now, pointsRefunded: pointsBack } });
});


// Check-in (optional middle step): customer arrived, service not yet done.
// One scan can still go straight to redeem — check-in never blocks it.
async function checkInClaim(c: any, claim: any) {
  const s = c.get("session")!;
  if (claim.status === "redeemed")
    return c.json({ error: "conflict", message: "Already redeemed" }, 409);
  if (claim.status !== "issued")
    return c.json({ error: "conflict", message: `Booking is ${bookingStage(claim)}, cannot check in` }, 409);
  if (!feeCodeVisible(claim))
    return c.json({ error: "payment_required", message: "Booking fee is not confirmed, so this code cannot be checked in" }, 409);
  if (claim.checked_in_at)
    return c.json({ ok: true, alreadyCheckedIn: true, claim: { id: claim.id,
      claimCode: claim.claim_code, stage: "checked_in", checkedInAt: claim.checked_in_at } });
  const now = nowIso();
  const upd = await run(c.env.DB,
    "UPDATE claims SET checked_in_at=?, checked_in_by_staff_id=?, updated_at=? WHERE id=? AND status='issued' AND checked_in_at IS NULL",
    now, s.vendorStaffId, now, claim.id);
  if (!upd?.meta?.changes)
    return c.json({ ok: true, alreadyCheckedIn: true, claim: { id: claim.id, claimCode: claim.claim_code, stage: "checked_in", checkedInAt: claim.checked_in_at ?? now } });
  await bookingEvent(c.env.DB, claim.id, "vendor", s.vendorStaffId ?? s.vendorId,
    "checked_in", "confirmed", "checked_in", "Customer arrived at venue");
  await notify(c.env.DB, "customer", claim.user_id, "claim_checked_in", "Checked in ✓",
    `${claim.deal_title} · code ${claim.claim_code} — enjoy! The vendor redeems your code when done.`,
    "claim", claim.id);
  return c.json({ ok: true, claim: { id: claim.id, claimCode: claim.claim_code,
    stage: "checked_in", stageLabel: BOOKING_STAGE_LABELS.checked_in, checkedInAt: now } });
}
app.post("/api/v1/vendor/orders/check-in", requireKind("vendor"), async (c) => {
  const input = await body(c, redeemSchema);
  if (isResponse(input)) return input;
  const claim = await first<any>(c.env.DB,
    `SELECT cl.*, d.title AS deal_title FROM claims cl JOIN deals d ON d.id = cl.deal_id
     WHERE cl.claim_code = ?`, normaliseClaimCode(input.claimCode));
  if (!claim) return c.json({ error: "not_found", message: "Claim code not found" }, 404);
  if (claim.vendor_id !== c.get("session")!.vendorId)
    return c.json({ error: "forbidden", message: "This code belongs to another vendor" }, 403);
  return checkInClaim(c, claim);
});
app.post("/api/v1/vendor/orders/:id/check-in", requireKind("vendor"), async (c) => {
  const claim = await vendorClaim(c, c.req.param("id")!);
  if (!claim) return c.json({ error: "not_found", message: "Booking not found" }, 404);
  return checkInClaim(c, claim);
});
// Bulk accept for busy days: up to 100 awaiting bookings in one tap.
app.post("/api/v1/vendor/orders/bulk-accept", requireKind("vendor"), async (c) => {
  const input = await body(c, z.object({ ids: z.array(z.string().min(1)).min(1).max(100) }));
  if (isResponse(input)) return input;
  const s = c.get("session")!, now = nowIso();
  let accepted = 0;
  for (const id of [...new Set(input.ids)]) {
    const claim = await vendorClaim(c, id);
    if (!claim || claim.status !== "pending_acceptance") continue;
    const upd = await run(c.env.DB,
      "UPDATE claims SET status='issued', accepted_at=?, updated_at=? WHERE id=? AND status='pending_acceptance'",
      now, now, claim.id);
    if (!upd?.meta?.changes) continue;
    accepted++;
    await bookingEvent(c.env.DB, claim.id, "vendor", s.vendorStaffId ?? s.vendorId,
      "accepted", "awaiting_acceptance", "confirmed", "Bulk accepted");
    await notify(c.env.DB, "customer", claim.user_id, "claim_accepted",
      "Booking accepted — you're entitled ✓", `${claim.deal_title} · code ${claim.claim_code}`,
      "claim", claim.id);
    await emitWebhook(c, claim.vendor_id, "claim_accepted",
      { claimId: claim.id, claimCode: claim.claim_code, dealTitle: claim.deal_title });
  }
  return c.json({ ok: true, accepted, requested: input.ids.length });
});
// No-show: vendor marks after the slot/visit window. Money is NOT moved
// automatically — held token/prepay stays held for Nexus to decide under
// the guarantee/no-show rules (split not yet finalised by Silver).
app.post("/api/v1/vendor/orders/:id/no-show", requireKind("vendor"), async (c) => {
  const input = await body(c, z.object({ note: z.string().trim().max(300).optional() }));
  if (isResponse(input)) return input;
  const claim = await vendorClaim(c, c.req.param("id")!);
  if (!claim) return c.json({ error: "not_found", message: "Booking not found" }, 404);
  if (claim.status !== "issued" || claim.checked_in_at)
    return c.json({ error: "conflict",
      message: claim.checked_in_at ? "Customer checked in — redeem instead of no-show"
        : `Booking is ${bookingStage(claim)}, cannot mark no-show` }, 409);
  const now = nowIso(), s = c.get("session")!;
  const upd = await run(c.env.DB,
    "UPDATE claims SET status='no_show', no_show_at=?, updated_at=? WHERE id=? AND status='issued' AND checked_in_at IS NULL",
    now, now, claim.id);
  if (!upd?.meta?.changes) return c.json({ error: "conflict", message: "Booking changed — refresh" }, 409);
  await bookingEvent(c.env.DB, claim.id, "vendor", s.vendorStaffId ?? s.vendorId,
    "no_show", "confirmed", "no_show", input.note ?? "Customer did not arrive");
  await notify(c.env.DB, "customer", claim.user_id, "claim_no_show", "Marked as no-show",
    `${claim.deal_title} · code ${claim.claim_code}. If this is wrong, message the vendor or open a Purchase Guarantee case from Wallet.`,
    "claim", claim.id);
  if (claim.payout_status === "held")
    await notify(c.env.DB, "nexus", "nexus", "no_show_held_money", "No-show with held money — decide",
      `${claim.deal_title} · code ${claim.claim_code} · held NPR ${Math.round((claim.vendor_payable_paisa ?? 0) / 100)} payable. No automatic forfeit/refund.`,
      "claim", claim.id);
  await activity(c.env.DB, "vendor", claim.vendor_id, "claim_no_show", "claim", claim.id,
    `No-show ${claim.deal_title}`);
  return c.json({ ok: true, claim: { id: claim.id, stage: "no_show",
    payoutStatus: claim.payout_status,
    moneyNote: claim.payout_status === "held"
      ? "Held money stays held — Nexus decides refund/forfeit, nothing auto-moved."
      : "No money was held through SaveGara." } });
});
// One shared timeline: customer, their vendor, or Nexus. Nobody else.
app.get("/api/v1/claims/:id/timeline", async (c) => {
  const s = c.get("session");
  if (!s) return c.json({ error: "unauthorized" }, 401);
  const claim = await first<any>(c.env.DB,
    `SELECT cl.*, d.title AS deal_title, v.business_name AS vendor_name, u.name AS customer_name
     FROM claims cl JOIN deals d ON d.id=cl.deal_id JOIN vendors v ON v.id=cl.vendor_id
     JOIN users u ON u.id=cl.user_id WHERE cl.id=?`, c.req.param("id"));
  if (!claim) return c.json({ error: "not_found", message: "Claim not found" }, 404);
  const allowed = (s.kind === "nexus" && (await hasNexusPermission(c, "support.view") || await hasNexusPermission(c, "vendors.view")))
    || (s.kind === "customer" && claim.user_id === s.userId)
    || (s.kind === "vendor" && claim.vendor_id === s.vendorId);
  if (!allowed) return c.json({ error: "not_found", message: "Claim not found" }, 404);
  const events = await all<any>(c.env.DB,
    "SELECT * FROM booking_events WHERE claim_id=? ORDER BY created_at ASC, id ASC LIMIT 100",
    claim.id).catch(() => []);
  return c.json({ claim: { ...mapClaim(claim), customerName: claim.customer_name },
    timeline: events.map((e) => ({ id: e.id, event: e.event, actorKind: e.actor_kind,
      fromStage: e.from_stage, toStage: e.to_stage,
      toStageLabel: BOOKING_STAGE_LABELS[e.to_stage] ?? e.to_stage,
      note: e.note, createdAt: e.created_at })) });
});

// Private claim messaging: customer <-> vendor only, phone numbers never exposed.
async function claimForSession(c: any, id: string) {
  const s = c.get("session");
  if (!s) return null;
  const claim = await first<any>(c.env.DB,
    `SELECT cl.*, d.title AS deal_title, v.business_name AS vendor_name, u.name AS customer_name
     FROM claims cl JOIN deals d ON d.id=cl.deal_id JOIN vendors v ON v.id=cl.vendor_id
     JOIN users u ON u.id=cl.user_id WHERE cl.id=?`, id);
  if (!claim) return null;
  if (s.kind === "customer" && claim.user_id !== s.userId) return null;
  if (s.kind === "vendor" && claim.vendor_id !== s.vendorId) return null;
  if (s.kind !== "customer" && s.kind !== "vendor") return null;
  return claim;
}
app.get("/api/v1/claims/:id/messages", async (c) => {
  const claim = await claimForSession(c, c.req.param("id")!);
  if (!claim) return c.json({ error: "not_found", message: "Claim not found" }, 404);
  const rows = await all<any>(c.env.DB,
    "SELECT * FROM claim_messages WHERE claim_id=? ORDER BY created_at ASC LIMIT 200", claim.id);
  return c.json({ messages: rows.map((r) => ({ id: r.id, senderKind: r.sender_kind,
    senderName: r.sender_kind === "vendor" ? claim.vendor_name : claim.customer_name,
    body: r.body, createdAt: r.created_at })) });
});
app.post("/api/v1/claims/:id/messages", async (c) => {
  const input = await body(c, z.object({ body: z.string().trim().min(1).max(1000) }));
  if (isResponse(input)) return input;
  const claim = await claimForSession(c, c.req.param("id")!);
  if (!claim) return c.json({ error: "not_found", message: "Claim not found" }, 404);
  const s = c.get("session")!, now = nowIso(), id = newId("msg");
  await run(c.env.DB,
    `INSERT INTO claim_messages (id, claim_id, sender_kind, sender_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    id, claim.id, s.kind, s.kind === "customer" ? s.userId : (s.vendorStaffId ?? s.vendorId), input.body, now);
  if (s.kind === "customer")
    await notify(c.env.DB, "vendor", claim.vendor_id, "claim_message", `Message: ${claim.deal_title}`,
      input.body.slice(0, 160), "claim", claim.id);
  else
    await notify(c.env.DB, "customer", claim.user_id, "claim_message", `Message from ${claim.vendor_name}`,
      input.body.slice(0, 160), "claim", claim.id);
  return c.json({ message: { id, senderKind: s.kind, body: input.body, createdAt: now } }, 201);
});

// Vendor offer edit / business / money / sales (portal v1)
const offerPatch = offerCreate.partial().extend({
  status: z.enum(["paused", "live", "ended"]).optional(),
  tokenAmountPaisa: z.number().int().positive().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  memberPricePaisa: z.number().int().positive().nullable().optional(),
  peakPricePaisa: z.number().int().positive().nullable().optional(),
  offPeakPricePaisa: z.number().int().positive().nullable().optional(),
});
app.patch("/api/v1/vendor/offers/:id", requireKind("vendor"), async (c) => {
  const input = await body(c, offerPatch);
  if (isResponse(input)) return input;
  const s = c.get("session")!;
  const deal = await first<any>(c.env.DB, "SELECT * FROM deals WHERE id=? AND vendor_id=? AND deleted_at IS NULL", c.req.param("id"), s.vendorId);
  if (!deal) return c.json({ error: "not_found", message: "Offer not found" }, 404);
  const normal = input.normalPricePaisa ?? deal.normal_price_paisa;
  let dealPrice = input.dealPricePaisa ?? deal.deal_price_paisa;
  if (deal.fee_model === "booking_fee" && deal.agreed_discount_bps != null) {
    dealPrice = venuePriceFromNormalPaisa(normal, deal.agreed_discount_bps);
  }
  if (dealPrice >= normal) return c.json({ error: "validation", message: "Deal price must be below normal price" }, 422);
  const gate = await publishGate(c.env.DB, s.vendorId!);
  let status = input.status ?? (input.publish ? "live" : deal.status);
  let pausedReason: string | null = deal.paused_reason;
  if (status === "live" && !gate.canPublish) { status = "paused"; pausedReason = gate.draftReason; }
  else if (status === "live") pausedReason = null;
  else if (status === "paused") pausedReason = !gate.canPublish ? gate.draftReason
    : input.publish ? pausedReason : "Paused by vendor — edit and publish to go live";
  const category = input.categorySlug ? await first<any>(c.env.DB, "SELECT id FROM categories WHERE slug=?", input.categorySlug) : null;
  const oldPhotoKeys = storedKeys(deal.photo_keys_json);
  const newPhotoJson = input.photoUrls !== undefined ? storedPhotos(input.photoUrls)
    : input.photoUrl === undefined ? deal.photo_keys_json : storedPhoto(input.photoUrl);
  await run(c.env.DB, `UPDATE deals SET title=?, description=?, category_id=COALESCE(?,category_id), status=?, paused_reason=?,
    normal_price_paisa=?, deal_price_paisa=?, quantity_total=?, payment_mode=?, token_amount_paisa=?,
    terms_inclusions=?, redemption_method=?, expires_at=?, photo_keys_json=?, delivery_mode=?, delivery_json=?,
    member_price_paisa=?, plus_member_only=?, plus_early_access_minutes=?, peak_price_paisa=?, off_peak_price_paisa=?,
    bookable=?, accept_required=?, video_key=?, updated_at=? WHERE id=?`,
    input.title ?? deal.title, input.description ?? deal.description, category?.id ?? null, status, pausedReason,
    normal, dealPrice, input.quantityTotal ?? deal.quantity_total,
    deal.fee_model === "booking_fee" ? "pay_at_venue" : (input.paymentMode ?? deal.payment_mode),
    input.tokenAmountPaisa === undefined ? deal.token_amount_paisa : input.tokenAmountPaisa, input.termsInclusions ?? deal.terms_inclusions,
    input.redemptionMethod ?? deal.redemption_method, input.expiresAt === undefined ? deal.expires_at : input.expiresAt,
    newPhotoJson,
    input.deliveryMode ?? deal.delivery_mode,
    JSON.stringify({ areas: input.deliveryAreas ?? parseJson(deal.delivery_json)?.areas ?? null,
      prepMinutes: input.deliveryPrepMinutes ?? parseJson(deal.delivery_json)?.prepMinutes ?? null,
      freeThresholdPaisa: input.freeDeliveryThresholdPaisa ?? parseJson(deal.delivery_json)?.freeThresholdPaisa ?? null }),
    input.memberPricePaisa === undefined ? deal.member_price_paisa : input.memberPricePaisa,
    input.plusMemberOnly === undefined ? deal.plus_member_only : input.plusMemberOnly ? 1 : 0,
    input.plusEarlyAccessMinutes ?? deal.plus_early_access_minutes,
    input.peakPricePaisa === undefined ? deal.peak_price_paisa : input.peakPricePaisa, input.offPeakPricePaisa === undefined ? deal.off_peak_price_paisa : input.offPeakPricePaisa,
    input.bookable === undefined ? deal.bookable : input.bookable ? 1 : 0,
    input.acceptRequired === undefined ? deal.accept_required : input.acceptRequired ? 1 : 0,
    input.videoUrl === undefined ? deal.video_key : (input.videoUrl || null),
    nowIso(), deal.id);
  if (input.categorySlugs?.length || input.categorySlug) {
    const primaryCat = await syncDealCategories(c.env.DB, deal.id,
      input.categorySlugs?.length ? input.categorySlugs : [input.categorySlug!]);
    if (primaryCat) await run(c.env.DB, "UPDATE deals SET category_id=? WHERE id=?", primaryCat, deal.id);
  }
  if (input.dealType) await run(c.env.DB, "UPDATE deals SET deal_type=? WHERE id=?", input.dealType, deal.id);
  // A changed normal/deal price invalidates the old price-proof attestation.
  if (normal !== deal.normal_price_paisa || dealPrice !== deal.deal_price_paisa)
    await run(c.env.DB, `UPDATE deals SET price_proof_attested_at=NULL, price_proof_verified_at=NULL,
      price_proof_source=NULL, price_proof_evidence_url=NULL, price_proof_note=NULL, price_proof_by=NULL
      WHERE id=?`, deal.id);
  await activity(c.env.DB, "vendor", s.vendorId!, "deal_updated", "deal", deal.id, input.title ?? deal.title);
  const removedKeys = oldPhotoKeys.filter((k) => !storedKeys(newPhotoJson).includes(k));
  if (removedKeys.length) await deleteUnreferencedPhotos(c, removedKeys, deal.id);
  const row = await first<any>(c.env.DB, `${DEAL_SELECT} WHERE d.id=?`, deal.id);
  return c.json({ offer: row ? { ...mapDeal(row), pausedReason: row.paused_reason }
    : { id: deal.id, status, pausedReason },
    publishGate: gate,
    publishBlocked: (input.publish || input.status === "live") && !gate.canPublish ? gate.reasons : [] });
});

// ------------------------------------------------------------ offer photos (R2)
const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
/** Sniff the real image type from magic bytes — never trust the declared
 *  content-type or filename. Returns null for anything that is not
 *  JPEG / PNG / WebP. */
function sniffImage(bytes: Uint8Array): { contentType: string; ext: string } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return { contentType: "image/jpeg", ext: "jpg" };
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a)
    return { contentType: "image/png", ext: "png" };
  if (bytes.length >= 12 &&
      String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP")
    return { contentType: "image/webp", ext: "webp" };
  return null;
}

app.post("/api/v1/vendor/offers/:id/photo", requireKind("vendor"), async (c) => {
  const s = c.get("session")!;
  const deal = await first<any>(c.env.DB,
    "SELECT * FROM deals WHERE id=? AND deleted_at IS NULL", c.req.param("id"));
  if (!deal) return c.json({ error: "not_found", message: "Offer not found" }, 404);
  if (deal.vendor_id !== s.vendorId)
    return c.json({ error: "forbidden", message: "This offer belongs to another vendor" }, 403);
  if (!c.env.MEDIA)
    return c.json({ error: "media_not_connected", message: "Photo storage (R2) is not connected yet — paste an https photo URL instead." }, 503);
  let file: unknown; let position = "";
  try {
    const form = await c.req.formData();
    file = form.get("photo") ?? form.get("file");
    position = String(form.get("position") ?? "");
  } catch { file = null; }
  if (!(file instanceof File) || file.size === 0)
    return c.json({ error: "validation", message: "Choose a photo file (JPEG, PNG or WebP, max 5 MB)" }, 422);
  if (file.size > MAX_PHOTO_BYTES)
    return c.json({ error: "too_large", message: "Photo is over 5 MB — choose a smaller photo" }, 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffImage(bytes);
  if (!sniffed)
    return c.json({ error: "validation", message: "That file is not a JPEG, PNG or WebP photo" }, 422);
  let existingCount = 0;
  try { const prev = JSON.parse(deal.photo_keys_json ?? "[]"); if (Array.isArray(prev)) existingCount = prev.length; } catch { /* ignore */ }
  if (existingCount >= MAX_PHOTOS)
    return c.json({ error: "validation", message: `Gallery is full (max ${MAX_PHOTOS} photos) — remove one first` }, 422);
  const key = `offers/${s.vendorId}/${deal.id}/${crypto.randomUUID()}.${sniffed.ext}`;
  await c.env.MEDIA.put(key, bytes, {
    httpMetadata: { contentType: sniffed.contentType, cacheControl: "public, max-age=31536000, immutable" },
    customMetadata: { vendorId: s.vendorId!, dealId: deal.id },
  });
  // Append to the gallery (max 8), or prepend with position=front so the
  // new picture becomes the cover customers see first.
  let existing: string[] = [];
  try { const prev = JSON.parse(deal.photo_keys_json ?? "[]"); if (Array.isArray(prev)) existing = prev.filter((k: any) => typeof k === "string"); } catch { /* ignore */ }
  if (existing.length >= MAX_PHOTOS)
    return c.json({ error: "validation", message: `Gallery is full (max ${MAX_PHOTOS} photos) — remove one first` }, 422);
  const allKeys = position === "front" ? [`r2:${key}`, ...existing] : [...existing, `r2:${key}`];
  await run(c.env.DB, "UPDATE deals SET photo_keys_json=?, updated_at=? WHERE id=?",
    JSON.stringify(allKeys), nowIso(), deal.id);
  await activity(c.env.DB, "vendor", s.vendorId!, "deal_photo_uploaded", "deal", deal.id, deal.title);
  return c.json({ ok: true, photoUrl: `/media/${key}`, imageUrl: `/media/${key}`,
    photoUrls: photoUrlsFrom({ photo_keys_json: JSON.stringify(allKeys) }) }, 201);
});

/** Public photo serving from R2. Keys are unguessable UUID paths under
 *  offers/; anything else (traversal, other prefixes) is refused. */
app.get("/media/*", async (c) => {
  const key = decodeURIComponent(c.req.path.slice("/media/".length));
  if (!/^offers\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9-]+\.(jpg|png|webp)$/.test(key))
    return c.json({ error: "not_found", message: "Photo not found" }, 404);
  if (!c.env.MEDIA)
    return c.json({ error: "media_not_connected", message: "Photo storage is not connected yet" }, 503);
  const object = await c.env.MEDIA.get(key);
  if (!object) return c.json({ error: "not_found", message: "Photo not found" }, 404);
  const etag = object.httpEtag;
  if (etag && c.req.header("if-none-match") === etag)
    return new Response(null, { status: 304, headers: { etag } });
  const ext = key.split(".").pop();
  const headers = new Headers({
    "content-type": object.httpMetadata?.contentType ??
      (ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg"),
    "cache-control": "public, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
  });
  if (etag) headers.set("etag", etag);
  if (object.size != null) headers.set("content-length", String(object.size));
  return new Response(object.body, { headers });
});

app.patch("/api/v1/vendor/business", requireKind("vendor"), async (c) => {
  const input = await body(c, z.object({
    businessName: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(2000).optional(),
    category: z.string().trim().max(60).optional(),
    mobile: mobileSchema.optional(),
  }));
  if (isResponse(input)) return input;
  const s = c.get("session")!;
  const v = await first<any>(c.env.DB, "SELECT * FROM vendors WHERE id=?", s.vendorId);
  await run(c.env.DB, "UPDATE vendors SET business_name=?, description=?, category=?, mobile=?, updated_at=? WHERE id=?",
    input.businessName ?? v.business_name, input.description ?? v.description,
    input.category ?? v.category, input.mobile ?? v.mobile, nowIso(), s.vendorId);
  return c.json({ ok: true });
});

app.get("/api/v1/vendor/money", requireKind("vendor"), async (c) => {
  // Money = vendor earnings through SaveGara only. Sales (all revenue,
  // incl. cash at venue) lives in Sales; this page answers: what is
  // held, what is ready to pay out, what was paid, what was refunded.
  const s = c.get("session")!;
  const rows = await all<any>(c.env.DB,
    `SELECT payout_status, COUNT(*) n, COALESCE(SUM(vendor_payable_paisa),0) total,
            COALESCE(SUM(amount_paid_paisa),0) paid_in,
            COALESCE(SUM(CASE WHEN fee_status IS NULL OR fee_status IN ('none','paid','refund_due','refunded') THEN commission_paisa ELSE 0 END),0) commission
     FROM claims WHERE vendor_id=? GROUP BY payout_status`, s.vendorId);
  const by = (status: string) => rows.find((r) => r.payout_status === status)
    ?? { n: 0, total: 0, paid_in: 0, commission: 0 };
  const sales = await first<any>(c.env.DB,
    `SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN fee_status IN ('paid','refund_due') THEN balance_due_paisa ELSE amount_paid_paisa + balance_due_paisa END),0) gross,
            COALESCE(SUM(balance_due_paisa),0) at_venue
     FROM claims WHERE vendor_id=? AND status='redeemed'`, s.vendorId);
  const vendor = await first<any>(c.env.DB,
    "SELECT payout_method, payout_masked, payout_details_encrypted FROM vendors WHERE id=?",
    s.vendorId).catch(() => null);
  const ledger = await all<any>(c.env.DB,
    `SELECT pl.*, cl.claim_code, d.title AS deal_title FROM payout_ledger pl
     LEFT JOIN claims cl ON cl.id=pl.claim_id LEFT JOIN deals d ON d.id=cl.deal_id
     WHERE pl.vendor_id=? ORDER BY pl.created_at DESC LIMIT 50`, s.vendorId);
  const held = by("held"), released = by("released"), paidOut = by("paid_out");
  const refundDue = by("refund_due"), refunded = by("refunded");
  return c.json({
    purpose: "Money tracks only cash that passes through SaveGara (token/prepay): held safely until the customer redeems, then released for payout to you. Cash customers pay at your venue never enters here — see Sales for total revenue.",
    summary: {
      heldPaisa: held.total, heldCount: held.n,
      readyToPayOutPaisa: released.total, readyCount: released.n,
      paidOutPaisa: paidOut.total, paidOutCount: paidOut.n,
      refundDuePaisa: refundDue.paid_in, refundDueCount: refundDue.n,
      refundedPaisa: refunded.paid_in, refundedCount: refunded.n,
      commissionPaisa: rows.reduce((sum, r) => sum + (r.commission ?? 0), 0),
      redeemedSalesPaisa: sales?.gross ?? 0, redeemedCount: sales?.n ?? 0,
      collectedAtVenuePaisa: sales?.at_venue ?? 0,
    },
    payoutDestination: { configured: !!vendor?.payout_details_encrypted,
      method: vendor?.payout_method ?? null, masked: vendor?.payout_masked ?? null,
      action: vendor?.payout_details_encrypted
        ? "Payout destination saved — Nexus sends released money there and marks it paid with a reference."
        : "Add your bank/wallet in Business → Hours, payout & documents so Nexus can pay you." },
    flow: [
      { step: "1 · Customer pays token/prepay", what: "SaveGara holds it (held). Pay-at-venue = no hold, no commission." },
      { step: "2 · You scan/redeem the code", what: "Held money is released automatically — no invoice, no chasing." },
      { step: "3 · Nexus pays you", what: "Bank/wallet send recorded with method + reference; you are notified." },
      { step: "Refund instead?", what: "Decline/cancel before redeeming queues a customer refund; held money never reaches payout." },
    ],
    byPayoutStatus: rows.map((r) => ({ status: r.payout_status, count: r.n, totalPaisa: r.total })),
    ledger: ledger.map((l) => ({ id: l.id, kind: l.entry_kind, amountPaisa: l.amount_paisa,
      method: l.method, reference: l.reference, note: l.note,
      claimCode: l.claim_code, dealTitle: l.deal_title, createdAt: l.created_at })),
    note: "Pay-at-venue deals carry no commission and never enter Money. Automatic payout is not connected yet — Nexus sends released money manually and records the reference here. Nothing is deducted beyond the commission shown before you published.",
  });
});

app.get("/api/v1/vendor/sales", requireKind("vendor"), async (c) => {
  const s = c.get("session")!;
  const redeemed = await all<any>(c.env.DB,
    `SELECT cl.redeemed_at, cl.amount_paid_paisa, cl.balance_due_paisa, cl.fee_status, d.title
     FROM claims cl JOIN deals d ON d.id=cl.deal_id
     WHERE cl.vendor_id=? AND cl.status='redeemed' ORDER BY cl.redeemed_at`, s.vendorId);
  const salePaisa = (r: any) => r.fee_status === "paid" || r.fee_status === "refund_due"
    ? (r.balance_due_paisa ?? 0)
    : (r.amount_paid_paisa ?? 0) + (r.balance_due_paisa ?? 0);
  const totalPaisa = redeemed.reduce((sum, r) => sum + salePaisa(r), 0);
  return c.json({
    redeemedCount: redeemed.length, totalSalesPaisa: totalPaisa,
    averageOrderPaisa: redeemed.length ? Math.round(totalPaisa / redeemed.length) : 0,
    byOffer: Object.values(redeemed.reduce((acc: any, r) => {
      acc[r.title] ??= { title: r.title, count: 0, totalPaisa: 0 };
      acc[r.title].count++; acc[r.title].totalPaisa += salePaisa(r);
      return acc;
    }, {})),
    note: redeemed.length ? "Real redeemed orders only." : "No redeemed orders yet — analytics fill from real redemptions, nothing is estimated.",
  });
});

// Nexus CRM + money (portal v1)
app.get("/api/v1/nexus/vendors", requireKind("nexus"), async (c) => {
  // Vendor registry: every vendor, permanent number, searchable/filterable.
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const status = c.req.query("status") ?? "all";
  const category = c.req.query("category") ?? "all";
  const contract = c.req.query("contract") ?? "all";
  const sort = c.req.query("sort") ?? "number";
  const rows = await all<any>(c.env.DB,
    `SELECT v.*, (SELECT COUNT(*) FROM deals d WHERE d.vendor_id=v.id AND d.deleted_at IS NULL) deals,
            (SELECT COUNT(*) FROM claims cl WHERE cl.vendor_id=v.id) claims,
            (SELECT COUNT(*) FROM claims cl WHERE cl.vendor_id=v.id AND cl.status='redeemed') redeemed,
            (SELECT COUNT(*) FROM contract_acceptances ca JOIN contracts ct ON ct.id=ca.contract_id WHERE ca.vendor_id=v.id AND ct.kind='vendor_agreement' AND ct.version=?) contracts,
            (SELECT ca.signer_name FROM contract_acceptances ca JOIN contracts ct ON ct.id=ca.contract_id WHERE ca.vendor_id=v.id AND ct.kind='vendor_agreement' AND ct.version=? LIMIT 1) contract_signer,
            (SELECT ca.accepted_at FROM contract_acceptances ca JOIN contracts ct ON ct.id=ca.contract_id WHERE ca.vendor_id=v.id AND ct.kind='vendor_agreement' AND ct.version=? LIMIT 1) contract_accepted_at,
            (SELECT ca.content_hash FROM contract_acceptances ca JOIN contracts ct ON ct.id=ca.contract_id WHERE ca.vendor_id=v.id AND ct.kind='vendor_agreement' AND ct.version=? LIMIT 1) contract_hash,
            (SELECT ca.acknowledged_at FROM contract_acceptances ca JOIN contracts ct ON ct.id=ca.contract_id WHERE ca.vendor_id=v.id AND ct.kind='vendor_agreement' AND ct.version=? LIMIT 1) contract_acknowledged_at,
            (SELECT nu.name FROM contract_acceptances ca JOIN contracts ct ON ct.id=ca.contract_id LEFT JOIN nexus_users nu ON nu.id=ca.acknowledged_by WHERE ca.vendor_id=v.id AND ct.kind='vendor_agreement' AND ct.version=? LIMIT 1) contract_acknowledged_by_name,
            (SELECT COUNT(*) FROM vendor_branches b WHERE b.vendor_id=v.id AND b.lat IS NOT NULL AND b.lng IS NOT NULL) pinned_branches,
            (SELECT COUNT(*) FROM deals d WHERE d.vendor_id=v.id AND d.status='live' AND d.deleted_at IS NULL) live_deals
     FROM vendors v WHERE v.deleted_at IS NULL
     ORDER BY v.vendor_number IS NULL, v.vendor_number ASC, v.created_at ASC`,
    CONTRACT_VERSION, CONTRACT_VERSION, CONTRACT_VERSION, CONTRACT_VERSION,
    CONTRACT_VERSION, CONTRACT_VERSION);
  const allVendors = rows.map((v) => {
    const acceptance = v.contracts > 0 ? {
      signerName: v.contract_signer, acceptedAt: v.contract_accepted_at,
      acknowledgedAt: v.contract_acknowledged_at ?? null,
    } : null;
    const setup = { pinnedBranches: v.pinned_branches ?? 0, liveDeals: v.live_deals ?? 0,
      payoutConfigured: !!v.payout_details_encrypted };
    return {
    id: v.id, vendorNumber: vendorNumberLabel(v.vendor_number), vendorNumberValue: v.vendor_number ?? null,
    businessName: v.business_name, ownerName: v.owner_name, email: v.email, mobile: v.mobile,
    category: v.category, status: v.status, deals: v.deals, claims: v.claims, redeemed: v.redeemed,
    contractSigned: v.contracts > 0, contractVersion: CONTRACT_VERSION,
    contractSigner: v.contract_signer ?? undefined, contractAcceptedAt: v.contract_accepted_at ?? undefined,
    contractHash: v.contract_hash ?? undefined,
    contractAcknowledgedAt: v.contract_acknowledged_at ?? null,
    contractAcknowledgedByName: v.contract_acknowledged_by_name ?? null,
    contractStatus: !acceptance ? "unsigned"
      : acceptance.acknowledgedAt ? "acknowledged" : "needs_acknowledgement",
    nextAction: partnerNextAction(v, acceptance, setup),
    setup, createdAt: v.created_at,
    };
  });
  const vendors = allVendors.filter((v) =>
    (status === "all" || v.status === status) &&
    (category === "all" || (v.category ?? "") === category) &&
    (contract === "all" || v.contractStatus === contract ||
      (contract === "signed" && v.contractSigned)) &&
    (!q || [v.vendorNumber, v.businessName, v.ownerName, v.email, v.mobile, v.category]
      .some((f) => String(f ?? "").toLowerCase().includes(q))));
  if (sort === "newest") vendors.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (sort === "name") vendors.sort((a, b) => a.businessName.localeCompare(b.businessName));
  if (sort === "deals") vendors.sort((a, b) => b.deals - a.deals);
  return c.json({ vendors, total: allVendors.length,
    categories: [...new Set(allVendors.map((v) => v.category).filter(Boolean))].sort(),
    counts: { all: allVendors.length,
      pending: allVendors.filter((v) => v.status === "pending_approval").length,
      active: allVendors.filter((v) => v.status === "active").length,
      unsigned: allVendors.filter((v) => !v.contractSigned).length,
      contractNeedsAck: allVendors.filter((v) => v.contractStatus === "needs_acknowledgement").length,
      contractAcknowledged: allVendors.filter((v) => v.contractStatus === "acknowledged").length } });
});

app.get("/api/v1/nexus/money", requireKind("nexus"), async (c) => {
  // Money = every rupee SaveGara is responsible for, in one place:
  // token/prepay held for vendors, refunds owed to customers, Plus payments
  // to verify, and invoices SaveGara charges vendors. Pay-at-venue cash is
  // the vendor's own till money and never enters these queues.
  const q = (c.req.query("q") ?? "").trim();
  const ledgerKind = c.req.query("ledgerKind") ?? "all";
  const page = Math.max(1, parseInt(c.req.query("page") ?? "1") || 1);
  const pageSize = Math.min(100, Math.max(10, parseInt(c.req.query("pageSize") ?? "25") || 25));
  const rows = await all<any>(c.env.DB,
    `SELECT payout_status, COUNT(*) n, COALESCE(SUM(vendor_payable_paisa),0) payable,
            COALESCE(SUM(amount_paid_paisa),0) paid_by_customer,
            COALESCE(SUM(commission_paisa),0) commission FROM claims GROUP BY payout_status`);
  const byStatus = Object.fromEntries(rows.map((r) => [r.payout_status, r]));
  const stat = (status: string) => ({
    count: byStatus[status]?.n ?? 0,
    vendorPayablePaisa: byStatus[status]?.payable ?? 0,
    customerPaidPaisa: byStatus[status]?.paid_by_customer ?? 0,
    commissionPaisa: byStatus[status]?.commission ?? 0,
  });
  const queueWhere = q
    ? "AND (v.business_name LIKE ? OR d.title LIKE ? OR cl.claim_code LIKE ?)" : "";
  const queueParams = q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [];
  const queueTotal = (await first<any>(c.env.DB,
    `SELECT COUNT(*) n FROM claims cl JOIN vendors v ON v.id=cl.vendor_id
     JOIN deals d ON d.id=cl.deal_id WHERE cl.payout_status='released' ${queueWhere}`,
    ...queueParams))?.n ?? 0;
  const queue = await all<any>(c.env.DB,
    `SELECT cl.id, cl.vendor_id, cl.claim_code, cl.vendor_payable_paisa, cl.commission_paisa, cl.redeemed_at,
            v.business_name, v.vendor_number, v.email AS vendor_email, d.title AS deal_title
     FROM claims cl JOIN vendors v ON v.id=cl.vendor_id JOIN deals d ON d.id=cl.deal_id
     WHERE cl.payout_status='released' ${queueWhere}
     ORDER BY cl.redeemed_at ASC LIMIT 100`, ...queueParams);
  const ledgerWhere: string[] = [], ledgerParams: unknown[] = [];
  if (ledgerKind !== "all") { ledgerWhere.push("pl.entry_kind = ?"); ledgerParams.push(ledgerKind); }
  if (q) { ledgerWhere.push("(v.business_name LIKE ? OR pl.reference LIKE ? OR pl.note LIKE ?)");
    ledgerParams.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const ledgerSqlWhere = ledgerWhere.length ? `WHERE ${ledgerWhere.join(" AND ")}` : "";
  const ledgerTotal = (await first<any>(c.env.DB,
    `SELECT COUNT(*) n FROM payout_ledger pl JOIN vendors v ON v.id=pl.vendor_id ${ledgerSqlWhere}`,
    ...ledgerParams))?.n ?? 0;
  const ledger = await all<any>(c.env.DB,
    `SELECT pl.*, v.business_name, v.vendor_number FROM payout_ledger pl
     JOIN vendors v ON v.id=pl.vendor_id ${ledgerSqlWhere}
     ORDER BY pl.created_at DESC LIMIT ? OFFSET ?`,
    ...ledgerParams, pageSize, (page - 1) * pageSize);
  const plus = await first<any>(c.env.DB,
    `SELECT
       SUM(CASE WHEN status='pending_payment' THEN 1 ELSE 0 END) pending_count,
       COALESCE(SUM(CASE WHEN status='pending_payment' THEN price_paisa ELSE 0 END),0) pending_paisa,
       COUNT(DISTINCT CASE WHEN status='active' AND (expires_at IS NULL OR expires_at > ?)
         THEN user_id END) active_members
     FROM plus_subscriptions`, nowIso()).catch(() => null);
  const invoices = await first<any>(c.env.DB,
    `SELECT
       SUM(CASE WHEN status='draft' THEN 1 ELSE 0 END) draft_count,
       SUM(CASE WHEN status IN ('issued','partially_paid') THEN 1 ELSE 0 END) open_count,
       COALESCE(SUM(CASE WHEN status IN ('issued','partially_paid')
         THEN total_paisa - paid_paisa - credited_paisa ELSE 0 END),0) outstanding_paisa,
       SUM(CASE WHEN status IN ('issued','partially_paid') AND due_date < date('now')
         THEN 1 ELSE 0 END) overdue_count,
       COALESCE(SUM(paid_paisa),0) received_paisa
     FROM vendor_invoices`).catch(() => null);
  const payAtVenue = await first<any>(c.env.DB,
    `SELECT COUNT(*) claims, SUM(status='redeemed') redeemed
     FROM claims WHERE payment_mode='pay_at_venue'`).catch(() => null);
  const summary = {
    held: stat("held"), released: stat("released"), paidOut: stat("paid_out"),
    refundDue: stat("refund_due"), refunded: stat("refunded"), forfeited: stat("forfeited"),
    commissionEarnedPaisa: stat("released").commissionPaisa + stat("paid_out").commissionPaisa,
    plusPendingCount: plus?.pending_count ?? 0, plusPendingPaisa: plus?.pending_paisa ?? 0,
    plusActiveMembers: plus?.active_members ?? 0,
    invoiceDraftCount: invoices?.draft_count ?? 0,
    invoiceOpenCount: invoices?.open_count ?? 0,
    invoiceOutstandingPaisa: invoices?.outstanding_paisa ?? 0,
    invoiceOverdueCount: invoices?.overdue_count ?? 0,
    invoiceReceivedPaisa: invoices?.received_paisa ?? 0,
    payAtVenueClaims: payAtVenue?.claims ?? 0,
    payAtVenueRedeemed: payAtVenue?.redeemed ?? 0,
  };
  const actions = [
    { code: "pay_vendors", label: "Pay vendors", count: summary.released.count,
      amountPaisa: summary.released.vendorPayablePaisa, tab: "queues",
      detail: "Redeemed token/prepay claims. Send bank/wallet money first, then Mark paid with reference." },
    { code: "refund_customers", label: "Refund customers", count: summary.refundDue.count,
      amountPaisa: summary.refundDue.customerPaidPaisa, tab: "queues",
      detail: "Cancelled/declined prepaid claims. Refund by the original route, then mark refunded." },
    { code: "verify_plus", label: "Verify Plus payments", count: summary.plusPendingCount,
      amountPaisa: summary.plusPendingPaisa, tab: "customers",
      detail: "Check the transaction ID against bank/wallet, then activate or reject in Customers." },
    { code: "chase_invoices", label: "Invoices outstanding", count: summary.invoiceOpenCount,
      amountPaisa: summary.invoiceOutstandingPaisa, tab: "invoices",
      detail: summary.invoiceOverdueCount
        ? `${summary.invoiceOverdueCount} overdue. Record payments received; correct issued invoices by credit note.`
        : "Issued vendor invoices waiting for payment. Record each payment received." },
  ];
  const days = [7, 30, 90, 365].includes(parseInt(c.req.query("days") ?? "")) ? parseInt(c.req.query("days")!) : 30;
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const [dailyLedger, dailyClaims, vatRow, invoiceAging, plusRow] = await Promise.all([
    all<any>(c.env.DB, `SELECT substr(created_at,1,10) day, entry_kind,
        COALESCE(SUM(amount_paisa),0) amount, COUNT(*) n FROM payout_ledger
        WHERE created_at>=? GROUP BY day, entry_kind ORDER BY day`, since).catch(() => []),
    all<any>(c.env.DB, `SELECT substr(created_at,1,10) day, COUNT(*) claims,
        COALESCE(SUM(amount_paid_paisa),0) gross_paid,
        COALESCE(SUM(commission_paisa),0) commission,
        COALESCE(SUM(vendor_payable_paisa),0) vendor_payable
        FROM claims WHERE created_at>=? GROUP BY day ORDER BY day`, since).catch(() => []),
    first<any>(c.env.DB, `SELECT
        COALESCE(SUM(CASE WHEN status<>'void' THEN taxable_paisa ELSE 0 END),0) taxable,
        COALESCE(SUM(CASE WHEN status<>'void' THEN vat_paisa ELSE 0 END),0) output_vat,
        COALESCE(SUM(CASE WHEN status<>'void' THEN total_paisa ELSE 0 END),0) invoiced,
        COALESCE(SUM(paid_paisa),0) received, COALESCE(SUM(credited_paisa),0) credited
        FROM vendor_invoices`).catch(() => null),
    all<any>(c.env.DB, `SELECT CASE
          WHEN due_date >= date('now') THEN 'current'
          WHEN due_date >= date('now','-30 days') THEN '1-30 days overdue'
          WHEN due_date >= date('now','-60 days') THEN '31-60 days overdue'
          ELSE '60+ days overdue' END bucket, COUNT(*) n,
          COALESCE(SUM(total_paisa-paid_paisa-credited_paisa),0) amount
        FROM vendor_invoices WHERE status IN ('issued','partially_paid')
        GROUP BY bucket`).catch(() => []),
    first<any>(c.env.DB, `SELECT COALESCE(SUM(CASE WHEN status='active' THEN price_paisa ELSE 0 END),0) active_value
        FROM plus_subscriptions`).catch(() => null),
  ]);
  const profile = await companyProfile(c.env.DB).catch(() => null);
  const creditVat = vatRow && vatRow.invoiced > 0
    ? Math.round((vatRow.credited ?? 0) * (vatRow.output_vat ?? 0) / vatRow.invoiced) : 0;
  const accounting = {
    days, since,
    vat: {
      country: "Nepal", standardRatePct: 13,
      registered: !!profile?.vatRegistered,
      panVat: profile?.panVat ?? "",
      explanation: profile?.vatRegistered
        ? "Nepal VAT is 13% on most services. SaveGara is marked VAT-registered, so vendor invoices charge 13% VAT separately and say TAX INVOICE."
        : "Nepal VAT is 13% on most services, but SaveGara is currently marked PAN-only (not VAT-registered), so invoices charge no VAT and must not say TAX INVOICE. Switch on VAT-registered in Settings -> Company profile only after IRD VAT registration. Service businesses generally register after NPR 3 million taxable turnover in 12 months; confirm with a Nepal accountant/IRD.",
      taxablePaisa: vatRow?.taxable ?? 0, outputVatPaisa: vatRow?.output_vat ?? 0,
      creditedVatPaisa: creditVat,
      netVatPaisa: (vatRow?.output_vat ?? 0) - creditVat,
      invoicedPaisa: vatRow?.invoiced ?? 0, receivedPaisa: vatRow?.received ?? 0,
    },
    accounts: [
      { code: "1000", account: "Cash held for vendors (liability)", debitPaisa: 0, creditPaisa: summary.held.vendorPayablePaisa, note: "Token/prepay waiting for redemption" },
      { code: "1010", account: "Vendor payables — released", debitPaisa: 0, creditPaisa: summary.released.vendorPayablePaisa, note: "Redeemed, ready to pay" },
      { code: "1020", account: "Customer refunds payable", debitPaisa: 0, creditPaisa: summary.refundDue.customerPaidPaisa, note: "Refund due queue" },
      { code: "1100", account: "Vendor invoices receivable", debitPaisa: summary.invoiceOutstandingPaisa, creditPaisa: 0, note: "Issued, not yet received" },
      { code: "1200", account: "Plus payments to verify", debitPaisa: summary.plusPendingPaisa, creditPaisa: 0, note: "Transaction IDs waiting" },
      { code: "4000", account: "Commission income (token/prepay only)", debitPaisa: 0, creditPaisa: summary.commissionEarnedPaisa, note: "Pay-at-venue = NPR 0 commission" },
      { code: "2100", account: "VAT payable (output, net of credits)", debitPaisa: 0, creditPaisa: Math.max(0, (vatRow?.output_vat ?? 0) - creditVat), note: profile?.vatRegistered ? "Nepal VAT 13%" : "PAN-only: no VAT charged" },
      { code: "4100", account: "Plus membership value (active)", debitPaisa: 0, creditPaisa: plusRow?.active_value ?? 0, note: "Active subscriptions at list price" },
    ],
    dailyLedger: dailyLedger.map((r: any) => ({ day: r.day, kind: r.entry_kind, amountPaisa: r.amount, count: r.n })),
    dailyClaims: dailyClaims.map((r: any) => ({ day: r.day, claims: r.claims, grossPaidPaisa: r.gross_paid, commissionPaisa: r.commission, vendorPayablePaisa: r.vendor_payable })),
    invoiceAging: invoiceAging.map((r: any) => ({ bucket: r.bucket, count: r.n, amountPaisa: r.amount })),
  };
  return c.json({
    summary, actions, accounting,
    guide: {
      purpose: "Money is SaveGara's cash desk. It only tracks money SaveGara must hold, pay, refund, verify or collect.",
      flows: [
        "Token/prepay: customer pays SaveGara -> HELD -> customer redeems -> RELEASED -> Admin sends money -> PAID OUT.",
        "Pay at venue: customer pays the shop directly. No commission, no payout queue, nothing for Admin to send.",
        "Refund: prepaid claim cancelled/declined -> REFUND DUE -> Admin sends money back -> REFUNDED.",
        "Plus: customer pays SaveGara and submits transaction ID -> Admin verifies in Customers.",
        "Invoices: SaveGara charges a vendor (only when Admin creates one) -> issue/email PDF -> record payment received.",
      ],
      dailyRule: "Open Money, clear Pay vendors + Refund customers first, then Plus/invoice exceptions. Never mark paid/refunded before money actually moved.",
    },
    byPayoutStatus: rows.map((r) => ({ status: r.payout_status, count: r.n,
      vendorPayablePaisa: r.payable, commissionPaisa: r.commission })),
    payoutQueue: queue.map((r) => ({ claimId: r.id, vendorId: r.vendor_id,
      vendorNumber: vendorNumberLabel(r.vendor_number), claimCode: r.claim_code,
      vendorName: r.business_name, vendorEmail: r.vendor_email, dealTitle: r.deal_title,
      vendorPayablePaisa: r.vendor_payable_paisa, commissionPaisa: r.commission_paisa,
      redeemedAt: r.redeemed_at })),
    queueTotal,
    ledger: ledger.map((l) => ({ id: l.id, vendorName: l.business_name,
      vendorNumber: vendorNumberLabel(l.vendor_number), kind: l.entry_kind,
      amountPaisa: l.amount_paisa, method: l.method, reference: l.reference,
      note: l.note, createdAt: l.created_at })),
    ledgerTotal, page, pageSize, pages: Math.max(1, Math.ceil(ledgerTotal / pageSize)),
    note: "Mark paid only after you actually sent bank/wallet money. This records method/reference and notifies vendor; it does not move money itself. Automatic checkout/refunds still need merchant approval.",
  });
});

app.post("/api/v1/nexus/payouts/:claimId/mark-paid", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    method: z.enum(["bank", "esewa", "khalti", "fonepay", "cash"]),
    reference: z.string().trim().min(3).max(120),
    note: z.string().trim().max(500).optional(),
    confirmSent: z.literal(true, { message: "Confirm money was actually sent" }),
  }));
  if (isResponse(input)) return input;
  const claim = await first<any>(c.env.DB,
    `SELECT cl.*, d.title AS deal_title FROM claims cl JOIN deals d ON d.id=cl.deal_id WHERE cl.id=?`,
    c.req.param("claimId"));
  if (!claim) return c.json({ error: "not_found", message: "Claim not found" }, 404);
  if (claim.payout_status !== "released")
    return c.json({ error: "conflict", message: `Payout is ${claim.payout_status}, only released payouts can be marked paid` }, 409);
  const now = nowIso(), s = c.get("session")!;
  const upd = await run(c.env.DB, "UPDATE claims SET payout_status='paid_out', updated_at=? WHERE id=? AND payout_status='released'", now, claim.id);
  if (!upd?.meta?.changes) return c.json({ error: "conflict", message: "Payout already changed — refresh Money" }, 409);
  await run(c.env.DB,
    `INSERT INTO payout_ledger (id, vendor_id, claim_id, entry_kind, amount_paisa, method, reference, note, created_by, created_at)
     VALUES (?, ?, ?, 'paid_out', ?, ?, ?, ?, ?, ?)`,
    newId("pay"), claim.vendor_id, claim.id, claim.vendor_payable_paisa, input.method,
    input.reference, input.note ?? `Paid out for ${claim.deal_title}`, s.nexusUserId ?? "nexus", now);
  await bookingEvent(c.env.DB, claim.id, "nexus", s.nexusUserId ?? "nexus",
    "payout_paid", "redeemed", "redeemed", `Paid via ${input.method} ref ${input.reference}`);
  await notify(c.env.DB, "vendor", claim.vendor_id, "payout_paid", "Payout paid ✓",
    `${claim.deal_title} · NPR ${Math.round(claim.vendor_payable_paisa/100)} via ${input.method} · ref ${input.reference}`, "claim", claim.id);
  await run(c.env.DB,
    `INSERT INTO audit_log (id, actor_kind, actor_id, action, entity_kind, entity_id, vendor_id, reason, details_json, vendor_visible, created_at)
     VALUES (?, 'nexus', ?, 'payout_marked_paid', 'claim', ?, ?, ?, ?, 1, ?)`,
    newId("aud"), s.nexusUserId ?? "nexus", claim.id, claim.vendor_id,
    `${input.method} ${input.reference}`,
    JSON.stringify({ amountPaisa: claim.vendor_payable_paisa, method: input.method,
      reference: input.reference }), now);
  await activity(c.env.DB, "nexus", s.nexusUserId ?? "nexus", "payout_marked_paid", "claim", claim.id,
    `Marked payout paid via ${input.method} ref ${input.reference}`);
  return c.json({ ok: true, claimId: claim.id, payoutStatus: "paid_out", method: input.method, reference: input.reference });
});

// ---------------------------------------------------------------- notifications
// Archive rule (Silver, 28 Dec 2026): seen notifications archive after
// 24 hours, unseen informational after 72 hours, unseen important after
// 7 days. Archiving is recoverable (Archived view + Restore), never a
// silent delete. Dismiss = archive now. Sales/refund records themselves
// stay in Bookings/Money/audit — the notification is only the alert.
const INFORMATIONAL_NOTIFICATION_KINDS = [
  "password_security", "vendor_approved", "offer_duplicated",
] as const;
const isInformationalNotification = (kind: string) =>
  (INFORMATIONAL_NOTIFICATION_KINDS as readonly string[]).includes(kind);
const notificationRecipientId = (s: any) =>
  s.kind === "customer" ? s.userId! : s.kind === "vendor" ? s.vendorId! : "nexus";
const NOTIF_ARCHIVE = { seenHours: 24, infoHours: 72, importantHours: 24 * 7 };
async function sweepNotificationArchive(db: D1Database, kind: string, recipientId: string) {
  const now = Date.now(), iso = (ms: number) => new Date(ms).toISOString();
  const seenCut = iso(now - NOTIF_ARCHIVE.seenHours * 3600_000);
  const infoCut = iso(now - NOTIF_ARCHIVE.infoHours * 3600_000);
  const importantCut = iso(now - NOTIF_ARCHIVE.importantHours * 3600_000);
  const infoMarks = INFORMATIONAL_NOTIFICATION_KINDS.map(() => "?").join(",");
  await run(db, `UPDATE notifications SET archived_at=?, archive_reason='seen_24h',
      dismissed_at=COALESCE(dismissed_at,?)
    WHERE recipient_kind=? AND recipient_id=? AND archived_at IS NULL
      AND read_at IS NOT NULL AND read_at<?`,
    iso(now), iso(now), kind, recipientId, seenCut).catch(() => {});
  await run(db, `UPDATE notifications SET archived_at=?, archive_reason='info_72h',
      dismissed_at=COALESCE(dismissed_at,?)
    WHERE recipient_kind=? AND recipient_id=? AND archived_at IS NULL AND read_at IS NULL
      AND kind IN (${infoMarks}) AND created_at<?`,
    iso(now), iso(now), kind, recipientId, ...INFORMATIONAL_NOTIFICATION_KINDS, infoCut).catch(() => {});
  await run(db, `UPDATE notifications SET archived_at=?, archive_reason='important_7d',
      dismissed_at=COALESCE(dismissed_at,?)
    WHERE recipient_kind=? AND recipient_id=? AND archived_at IS NULL AND read_at IS NULL
      AND kind NOT IN (${infoMarks}) AND created_at<?`,
    iso(now), iso(now), kind, recipientId, ...INFORMATIONAL_NOTIFICATION_KINDS, importantCut).catch(() => {});
}
function notificationArchiveAt(r: any): string {
  const base = r.read_at ? new Date(r.read_at).getTime() + NOTIF_ARCHIVE.seenHours * 3600_000
    : new Date(r.created_at).getTime() +
      (isInformationalNotification(r.kind) ? NOTIF_ARCHIVE.infoHours : NOTIF_ARCHIVE.importantHours) * 3600_000;
  return new Date(base).toISOString();
}

app.get("/api/v1/notifications", async (c) => {
  const s = c.get("session");
  if (!s) return c.json({ error: "unauthorized" }, 401);
  const recipientId = notificationRecipientId(s);
  if (s.kind === "nexus") await resolvePendingApprovalNotifications(c.env.DB);
  await sweepNotificationArchive(c.env.DB, s.kind, recipientId);
  const view = c.req.query("view") === "archived" ? "archived" : "inbox";
  const rows = await all<any>(c.env.DB,
    `SELECT * FROM notifications
      WHERE recipient_kind = ? AND recipient_id = ?
        AND ${view === "archived" ? "archived_at IS NOT NULL" : "archived_at IS NULL AND dismissed_at IS NULL"}
      ORDER BY created_at DESC LIMIT 100`, s.kind, recipientId);
  const archivedCount = (await first<any>(c.env.DB,
    `SELECT COUNT(*) n FROM notifications WHERE recipient_kind=? AND recipient_id=?
      AND archived_at IS NOT NULL`, s.kind, recipientId).catch(() => null))?.n ?? 0;
  const notifications = rows.map((r) => {
    const informational = isInformationalNotification(r.kind);
    return {
      id: r.id, kind: r.kind, title: r.title, body: r.body,
      entityKind: r.entity_kind, entityId: r.entity_id,
      read: !!r.read_at, createdAt: r.created_at,
      category: informational ? "info" : "important",
      dismissible: true, archived: !!r.archived_at,
      archivedAt: r.archived_at ?? null, archiveReason: r.archive_reason ?? null,
      autoArchiveAt: r.archived_at ? null : notificationArchiveAt(r),
      autoRemoveAt: r.archived_at ? null : notificationArchiveAt(r),
    };
  });
  return c.json({
    notifications, view, archivedCount,
    archiveRule: "Seen -> archived after 24 hours. Unseen info -> 72 hours. Unseen important -> 7 days. Restore from Archived anytime.",
    unread: notifications.filter((n) => !n.read).length,
    importantUnread: notifications.filter((n) => !n.read && n.category === "important").length,
    infoUnread: notifications.filter((n) => !n.read && n.category === "info").length,
  });
});

app.post("/api/v1/notifications/read-all", async (c) => {
  const s = c.get("session");
  if (!s) return c.json({ error: "unauthorized" }, 401);
  const recipientId = notificationRecipientId(s);
  const r: any = await run(c.env.DB,
    `UPDATE notifications SET read_at=COALESCE(read_at,?)
      WHERE recipient_kind=? AND recipient_id=? AND archived_at IS NULL AND dismissed_at IS NULL`,
    nowIso(), s.kind, recipientId);
  return c.json({ ok: true, seen: r?.meta?.changes ?? 0,
    message: "Seen. These archive automatically after 24 hours." });
});
app.post("/api/v1/notifications/archive-seen", async (c) => {
  const s = c.get("session");
  if (!s) return c.json({ error: "unauthorized" }, 401);
  const recipientId = notificationRecipientId(s), now = nowIso();
  const r: any = await run(c.env.DB,
    `UPDATE notifications SET archived_at=?, archive_reason='manual_seen',
        dismissed_at=COALESCE(dismissed_at,?)
      WHERE recipient_kind=? AND recipient_id=? AND archived_at IS NULL AND read_at IS NOT NULL`,
    now, now, s.kind, recipientId);
  return c.json({ ok: true, archived: r?.meta?.changes ?? 0 });
});
app.post("/api/v1/notifications/:id/read", async (c) => {
  const s = c.get("session");
  if (!s) return c.json({ error: "unauthorized" }, 401);
  const recipientId = notificationRecipientId(s);
  await run(c.env.DB,
    "UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND recipient_kind = ? AND recipient_id = ?",
    nowIso(), c.req.param("id"), s.kind, recipientId);
  return c.json({ ok: true, message: "Seen — archives after 24 hours." });
});
app.post("/api/v1/notifications/:id/dismiss", async (c) => {
  const s = c.get("session");
  if (!s) return c.json({ error: "unauthorized" }, 401);
  const recipientId = notificationRecipientId(s);
  const row = await first<any>(c.env.DB,
    `SELECT * FROM notifications
      WHERE id = ? AND recipient_kind = ? AND recipient_id = ? AND archived_at IS NULL`,
    c.req.param("id"), s.kind, recipientId);
  if (!row) return c.json({ error: "not_found", message: "Notification not found." }, 404);
  const now = nowIso();
  await run(c.env.DB,
    `UPDATE notifications SET archived_at=?, archive_reason='manual',
        dismissed_at=?, read_at=COALESCE(read_at,?) WHERE id=?`,
    now, now, now, row.id);
  return c.json({ ok: true, id: row.id, archivedAt: now, dismissedAt: now,
    message: "Archived. Restore it from Archived notifications if needed." });
});
app.post("/api/v1/notifications/:id/restore", async (c) => {
  const s = c.get("session");
  if (!s) return c.json({ error: "unauthorized" }, 401);
  const recipientId = notificationRecipientId(s);
  const r: any = await run(c.env.DB,
    `UPDATE notifications SET archived_at=NULL, archive_reason=NULL, dismissed_at=NULL,
        read_at=?
      WHERE id=? AND recipient_kind=? AND recipient_id=? AND archived_at IS NOT NULL`,
    nowIso(), c.req.param("id"), s.kind, recipientId);
  if (!(r?.meta?.changes)) return c.json({ error: "not_found", message: "Archived notification not found." }, 404);
  return c.json({ ok: true, message: "Restored to inbox." });
});

// ---------------------------------------------------------------- Nexus
/** One-time owner bootstrap. Enabled only while nexus_users is empty AND a
 *  strong SETUP_TOKEN secret is configured in Cloudflare. The moment the
 *  first owner exists this permanently disables itself (409), even if the
 *  secret is left in place — delete the secret after setup anyway. */
async function nexusSetupState(c: AppContext) {
  const row = await first<any>(c.env.DB, "SELECT COUNT(*) n FROM nexus_users");
  const setupRequired = (row?.n ?? 0) === 0;
  const setupConfigured = typeof c.env.SETUP_TOKEN === "string" && c.env.SETUP_TOKEN.length >= 32;
  return { setupRequired, setupConfigured };
}

app.get("/api/v1/nexus/setup/status", async (c) => c.json(await nexusSetupState(c)));

app.post("/api/v1/nexus/setup", async (c) => {
  const { setupRequired, setupConfigured } = await nexusSetupState(c);
  if (!setupRequired)
    return c.json({ error: "setup_disabled", message: "Nexus owner already exists — setup is permanently disabled" }, 409);
  if (!setupConfigured)
    return c.json({ error: "setup_not_configured", message: "SETUP_TOKEN secret (32+ characters) is not configured in Cloudflare" }, 503);
  const input = await body(c, z.object({
    setupToken: z.string().min(1).max(512),
    name: z.string().trim().min(2).max(120),
    email: emailSchema,
    password: z.string().min(12).max(128),
  }));
  if (isResponse(input)) return input;
  // Compare hashes so length/content do not leak through timing.
  const [given, expected] = await Promise.all([sha256Hex(input.setupToken), sha256Hex(c.env.SETUP_TOKEN!)]);
  if (!timingSafeEqual(given, expected))
    return c.json({ error: "unauthorized", message: "Wrong setup token" }, 401);
  const id = newId("nxs");
  const now = nowIso();
  // Atomic guard: insert only if still no owner (closes the race between
  // two simultaneous setup attempts).
  const inserted: any = await run(c.env.DB,
    `INSERT INTO nexus_users (id, name, email, password_hash, role, status, created_at, updated_at)
     SELECT ?, ?, ?, ?, 'nexus_super_admin', 'active', ?, ?
     WHERE NOT EXISTS (SELECT 1 FROM nexus_users)`,
    id, input.name, input.email, await hashPassword(input.password), now, now);
  if ((inserted?.meta?.changes ?? 0) !== 1)
    return c.json({ error: "setup_disabled", message: "Nexus owner already exists — setup is permanently disabled" }, 409);
  await run(c.env.DB,
    `INSERT INTO audit_log (id, actor_kind, actor_id, action, entity_kind, entity_id, vendor_id, vendor_visible, created_at)
     VALUES (?, 'nexus', ?, 'nexus_owner_bootstrap', 'nexus_user', ?, NULL, 0, ?)`,
    newId("aud"), id, id, now);
  await activity(c.env.DB, "nexus", id, "nexus_owner_created", "nexus_user", id, "Nexus Super Admin owner created (one-time setup)");
  const token = await createSession(c, { nexusUserId: id });
  return c.json({ nexus: { id, name: input.name, email: input.email, role: "nexus_super_admin" }, token,
    next: "Delete the SETUP_TOKEN secret in Cloudflare now — setup is disabled, but remove it anyway." }, 201);
});

app.post("/api/v1/nexus/auth/login", async (c) => {
  const input = await body(c, z.object({ email: emailSchema, password: z.string().min(1) }));
  if (isResponse(input)) return input;
  const throttle = await loginThrottle(c, "nexus", input.email);
  if (throttle.blocked) return tooManyLogins(c);
  const user = await first<any>(c.env.DB,
    "SELECT * FROM nexus_users WHERE email = ? AND status = 'active'", input.email);
  if (!user || !(await verifyPassword(input.password, user.password_hash))) {
    await throttle.record(false);
    return c.json({ error: "unauthorized", message: "Wrong email or password" }, 401);
  }
  await throttle.record(true);
  if (user.totp_enabled_at) {
    // Password alone never creates a session once 2FA is on.
    const challengeToken = randomToken(32);
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    await run(c.env.DB,
      `INSERT INTO nexus_login_challenges
         (id, nexus_user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`,
      newId("nch"), user.id, await sha256Hex(challengeToken), expiresAt, nowIso());
    return c.json({ requires2fa: true, challengeToken, expiresAt,
      message: "Enter the 6-digit code from your authenticator app, or one recovery code." });
  }
  const token = await createSession(c, { nexusUserId: user.id });
  return c.json({ nexus: { id: user.id, name: user.name, role: user.role,
    mustChangePassword: !!user.must_change_password }, token });
});

/** Verify TOTP (with replay protection) or a one-time recovery code. */
async function verifyNexusSecondFactor(c: AppContext, user: any, code: string,
  consumeRecovery = true): Promise<"totp" | "recovery" | null> {
  const secret = await decryptAccountSecret(c.env, user.totp_secret_encrypted);
  if (secret) {
    const step = await verifyTotp(secret, code);
    if (step !== null && step > (user.totp_last_used_step ?? -1)) {
      await run(c.env.DB, "UPDATE nexus_users SET totp_last_used_step=? WHERE id=?",
        step, user.id);
      return "totp";
    }
  }
  const hash = await recoveryCodeHash(code);
  const row = await first<any>(c.env.DB,
    `SELECT id FROM nexus_recovery_codes
     WHERE nexus_user_id=? AND code_hash=? AND used_at IS NULL`, user.id, hash);
  if (!row) return null;
  if (consumeRecovery)
    await run(c.env.DB, "UPDATE nexus_recovery_codes SET used_at=? WHERE id=?",
      nowIso(), row.id);
  return "recovery";
}
app.post("/api/v1/nexus/auth/login/2fa", async (c) => {
  const input = await body(c, z.object({
    challengeToken: z.string().min(20).max(200),
    code: z.string().trim().min(6).max(40),
  }));
  if (isResponse(input)) return input;
  const challenge = await first<any>(c.env.DB,
    "SELECT * FROM nexus_login_challenges WHERE token_hash=?",
    await sha256Hex(input.challengeToken));
  const invalid = () => c.json({ error: "invalid_2fa",
    message: "Code is wrong, expired or already used. Sign in again if this keeps failing." }, 401);
  if (!challenge || challenge.consumed_at || challenge.expires_at <= nowIso() ||
      challenge.attempts >= 5) return invalid();
  const user = await first<any>(c.env.DB,
    "SELECT * FROM nexus_users WHERE id=? AND status='active'", challenge.nexus_user_id);
  if (!user?.totp_enabled_at) return invalid();
  const method = await verifyNexusSecondFactor(c, user, input.code);
  if (!method) {
    await run(c.env.DB,
      "UPDATE nexus_login_challenges SET attempts=attempts+1 WHERE id=?", challenge.id);
    return invalid();
  }
  const consumed: any = await run(c.env.DB,
    `UPDATE nexus_login_challenges SET consumed_at=?
     WHERE id=? AND consumed_at IS NULL AND expires_at>?`,
    nowIso(), challenge.id, nowIso());
  if ((consumed?.meta?.changes ?? 0) !== 1) return invalid();
  await audit(c.env.DB, user.id, "nexus_login_2fa", "nexus_user", user.id, null,
    method === "recovery" ? "Recovery code used" : "Authenticator code verified");
  const token = await createSession(c, { nexusUserId: user.id });
  return c.json({ nexus: { id: user.id, name: user.name, role: user.role,
    mustChangePassword: !!user.must_change_password }, token,
    ...(method === "recovery"
      ? { warning: "Recovery code used. Generate fresh recovery codes in Settings -> My account." }
      : {}) });
});

app.get("/api/v1/nexus/overview", requireKind("nexus"), async (c) => {
  await resolvePendingApprovalNotifications(c.env.DB);
  const count = async (sql: string, ...p: unknown[]) =>
    (await first<any>(c.env.DB, sql, ...p))?.n ?? 0;
  const [vendors, pendingVendors, liveDeals, customers, claims, redeemed, openTickets] = await Promise.all([
    count("SELECT COUNT(*) n FROM vendors WHERE deleted_at IS NULL"),
    count("SELECT COUNT(*) n FROM vendors WHERE status='pending_approval' AND deleted_at IS NULL"),
    count("SELECT COUNT(*) n FROM deals WHERE status='live' AND deleted_at IS NULL"),
    count("SELECT COUNT(*) n FROM users WHERE deleted_at IS NULL"),
    count("SELECT COUNT(*) n FROM claims"),
    count("SELECT COUNT(*) n FROM claims WHERE status='redeemed'"),
    count("SELECT COUNT(*) n FROM support_tickets WHERE deleted_at IS NULL AND status='open'"),
  ]);
  const pending = await all<any>(c.env.DB,
    `SELECT id, business_name, email, mobile, category, created_at FROM vendors
     WHERE status='pending_approval' AND deleted_at IS NULL ORDER BY created_at`);
  const contractQueue = await all<any>(c.env.DB,
    `SELECT v.id, v.vendor_number, v.business_name, v.status, v.email, v.mobile,
            ca.signer_name, ca.accepted_at
     FROM contract_acceptances ca
     JOIN contracts ct ON ct.id = ca.contract_id
     JOIN vendors v ON v.id = ca.vendor_id
     WHERE ct.kind = ? AND ct.version = ? AND ca.acknowledged_at IS NULL
       AND v.deleted_at IS NULL
     ORDER BY ca.accepted_at ASC LIMIT 25`, CONTRACT_KIND, CONTRACT_VERSION);
  const contractNeedsAck = await count(
    `SELECT COUNT(*) n FROM contract_acceptances ca
     JOIN contracts ct ON ct.id = ca.contract_id
     JOIN vendors v ON v.id = ca.vendor_id
     WHERE ct.kind = ? AND ct.version = ? AND ca.acknowledged_at IS NULL
       AND v.deleted_at IS NULL`, CONTRACT_KIND, CONTRACT_VERSION);
  await sweepActivity(c.env.DB);
  // Overview shows only what needs Nexus: critical + important, unarchived.
  const feed = await all<any>(c.env.DB,
    `SELECT a.*, v.business_name AS vendor_name FROM activity_events a
     LEFT JOIN vendors v ON v.id = a.vendor_id
     WHERE a.archived_at IS NULL AND a.priority IN ('critical','important')
     ORDER BY CASE a.priority WHEN 'critical' THEN 0 ELSE 1 END, a.created_at DESC LIMIT 10`);
  const actCounts = await first<any>(c.env.DB,
    `SELECT
       SUM(CASE WHEN archived_at IS NULL AND priority='critical' THEN 1 ELSE 0 END) critical,
       SUM(CASE WHEN archived_at IS NULL AND priority='important' THEN 1 ELSE 0 END) important,
       SUM(CASE WHEN archived_at IS NULL AND priority IN ('routine','noise') THEN 1 ELSE 0 END) routine,
       SUM(CASE WHEN archived_at IS NOT NULL THEN 1 ELSE 0 END) archived
     FROM activity_events`);
  return c.json({
    kpis: { vendors, pendingVendors, liveDeals, customers, claims, redeemed, openTickets,
      contractNeedsAck },
    exceptions: {
      pendingVendorApprovals: pending.map((v) => ({
        id: v.id, businessName: v.business_name, email: v.email, mobile: v.mobile,
        emailVerified: v.email_verified_at === undefined ? true : !!v.email_verified_at,
        mobileVerified: !!v.mobile_verified_at,
        category: v.category, createdAt: v.created_at,
      })),
      openSupportTickets: openTickets,
      contractSignings: contractQueue.map((v) => ({
        id: v.id, vendorNumber: vendorNumberLabel(v.vendor_number),
        businessName: v.business_name, status: v.status, email: v.email, mobile: v.mobile,
        signerName: v.signer_name, acceptedAt: v.accepted_at,
        nextAction: partnerNextAction(v, { acknowledgedAt: null }),
      })),
    },
    activity: feed.map(activityRow),
    activityCounts: {
      critical: actCounts?.critical ?? 0, important: actCounts?.important ?? 0,
      routine: actCounts?.routine ?? 0, archived: actCounts?.archived ?? 0,
      needsAction: (actCounts?.critical ?? 0) + (actCounts?.important ?? 0),
    },
  });
});


// ------------------------------------------------ Live activity triage
// Hundreds of companies => Nexus gets an exceptions inbox, not a firehose.
// Default view = needs action (critical+important, unarchived). Routine
// auto-archives in 7d, noise 2d, important 30d; critical never auto-outs.
function activityRow(a: any) {
  return {
    id: a.id, actorKind: a.actor_kind, actorId: a.actor_id, eventKind: a.event_kind,
    entityKind: a.entity_kind, entityId: a.entity_id, summary: a.summary,
    createdAt: a.created_at, priority: a.priority, category: a.category,
    vendorId: a.vendor_id, vendorName: a.vendor_name ?? null,
    expiresAt: a.expires_at, archivedAt: a.archived_at, archivedBy: a.archived_by,
  };
}
function activityFilter(q: Record<string, string | undefined>) {
  const where: string[] = []; const params: unknown[] = [];
  const view = q.view ?? "needs_action";
  if (view === "archived") where.push("a.archived_at IS NOT NULL");
  else if (view === "all") where.push("a.archived_at IS NULL");
  else where.push("a.archived_at IS NULL AND a.priority IN ('critical','important')");
  if (q.priority && ["critical", "important", "routine", "noise"].includes(q.priority)) {
    where.push("a.priority = ?"); params.push(q.priority);
  }
  if (q.category) { where.push("a.category = ?"); params.push(q.category); }
  if (q.eventKind) { where.push("a.event_kind = ?"); params.push(q.eventKind); }
  if (q.actorKind) { where.push("a.actor_kind = ?"); params.push(q.actorKind); }
  if (q.vendorId) { where.push("a.vendor_id = ?"); params.push(q.vendorId); }
  if (q.from) { where.push("a.created_at >= ?"); params.push(q.from); }
  if (q.to) { where.push("a.created_at <= ?"); params.push(q.to); }
  if (q.q) {
    where.push("(a.summary LIKE ? OR a.event_kind LIKE ? OR v.business_name LIKE ?)");
    const like = `%${q.q}%`; params.push(like, like, like);
  }
  return { where: where.join(" AND "), params };
}

app.get("/api/v1/nexus/activity", requireKind("nexus"), async (c) => {
  const swept = await sweepActivity(c.env.DB);
  const q = c.req.query();
  const { where, params } = activityFilter(q);
  const pageSize = Math.min(Math.max(parseInt(q.pageSize ?? "25") || 25, 1), 100);
  const page = Math.max(parseInt(q.page ?? "1") || 1, 1);
  const total = (await first<any>(c.env.DB,
    `SELECT COUNT(*) n FROM activity_events a LEFT JOIN vendors v ON v.id = a.vendor_id WHERE ${where}`,
    ...params))?.n ?? 0;
  const rows = await all<any>(c.env.DB,
    `SELECT a.*, v.business_name AS vendor_name FROM activity_events a
     LEFT JOIN vendors v ON v.id = a.vendor_id WHERE ${where}
     ORDER BY CASE a.priority WHEN 'critical' THEN 0 WHEN 'important' THEN 1
       WHEN 'routine' THEN 2 ELSE 3 END, a.created_at DESC
     LIMIT ? OFFSET ?`, ...params, pageSize, (page - 1) * pageSize);
  const counts = await first<any>(c.env.DB,
    `SELECT
       SUM(CASE WHEN archived_at IS NULL AND priority='critical' THEN 1 ELSE 0 END) critical,
       SUM(CASE WHEN archived_at IS NULL AND priority='important' THEN 1 ELSE 0 END) important,
       SUM(CASE WHEN archived_at IS NULL AND priority IN ('routine','noise') THEN 1 ELSE 0 END) routine,
       SUM(CASE WHEN archived_at IS NOT NULL THEN 1 ELSE 0 END) archived
     FROM activity_events`);
  const byCategory = await all<any>(c.env.DB,
    `SELECT category, COUNT(*) n, SUM(CASE WHEN priority='critical' THEN 1 ELSE 0 END) critical
     FROM activity_events WHERE archived_at IS NULL GROUP BY category ORDER BY n DESC`);
  // Company picker: busiest companies first, capped — search narrows further.
  const vendors = await all<any>(c.env.DB,
    `SELECT a.vendor_id id, v.business_name name, COUNT(*) n,
       SUM(CASE WHEN a.priority='critical' THEN 1 ELSE 0 END) critical
     FROM activity_events a JOIN vendors v ON v.id = a.vendor_id
     WHERE a.archived_at IS NULL GROUP BY a.vendor_id ORDER BY critical DESC, n DESC LIMIT 200`);
  let groups: any[] = [];
  if (q.group === "category" || q.group === "vendor" || q.group === "day") {
    const key = q.group === "category" ? "a.category"
      : q.group === "vendor" ? "COALESCE(v.business_name, 'No company')"
      : "substr(a.created_at, 1, 10)";
    groups = await all<any>(c.env.DB,
      `SELECT ${key} label, ${q.group === "vendor" ? "a.vendor_id" : key} group_key,
         COUNT(*) n, MAX(a.created_at) latest,
         SUM(CASE WHEN a.priority='critical' THEN 1 ELSE 0 END) critical
       FROM activity_events a LEFT JOIN vendors v ON v.id = a.vendor_id
       WHERE ${where} GROUP BY group_key ORDER BY critical DESC, n DESC LIMIT 100`, ...params);
    groups = groups.map((g) => ({ key: g.group_key, label: g.label, count: g.n,
      latestAt: g.latest, critical: g.critical ?? 0 }));
  }
  return c.json({
    activity: rows.map(activityRow), total, page, pageSize,
    pages: Math.max(Math.ceil(total / pageSize), 1),
    counts: { critical: counts?.critical ?? 0, important: counts?.important ?? 0,
      routine: counts?.routine ?? 0, archived: counts?.archived ?? 0,
      needsAction: (counts?.critical ?? 0) + (counts?.important ?? 0) },
    byCategory: byCategory.map((r) => ({ category: r.category, count: r.n, critical: r.critical ?? 0 })),
    vendors: vendors.map((v) => ({ id: v.id, name: v.name, count: v.n, critical: v.critical ?? 0 })),
    groups, swept,
    retention: { critical: "never auto-archives", importantDays: 30, routineDays: 7,
      noiseDays: 2, archivedDeleteDays: 180 },
  });
});

const activityArchiveSchema = z.object({
  ids: z.array(z.string().min(1).max(128)).max(500).optional(),
  // Bulk-archive everything matching these filters (e.g. all routine).
  filters: z.object({
    view: z.string().optional(), priority: z.string().optional(),
    category: z.string().optional(), eventKind: z.string().optional(),
    actorKind: z.string().optional(), vendorId: z.string().optional(),
    q: z.string().max(120).optional(), from: z.string().optional(), to: z.string().optional(),
  }).optional(),
  includeCritical: z.boolean().optional(),
});
app.post("/api/v1/nexus/activity/archive", requireKind("nexus"), async (c) => {
  const input = await body(c, activityArchiveSchema);
  if (isResponse(input)) return input;
  const s = c.get("session")!;
  const now = nowIso();
  let changes = 0;
  if (input.ids?.length) {
    // Explicit selection may include critical — human chose each row.
    const marks = input.ids.map(() => "?").join(",");
    const r = await run(c.env.DB,
      `UPDATE activity_events SET archived_at = ?, archived_by = ?
       WHERE archived_at IS NULL AND id IN (${marks})`, now, s.nexusUserId, ...input.ids);
    changes = r.meta?.changes ?? 0;
  } else if (input.filters) {
    const { where, params } = activityFilter({ ...input.filters, view: "all" });
    const guard = input.includeCritical ? "" : " AND a.priority != 'critical'";
    const r = await run(c.env.DB,
      `UPDATE activity_events SET archived_at = ?, archived_by = ?
       WHERE id IN (SELECT a.id FROM activity_events a
         LEFT JOIN vendors v ON v.id = a.vendor_id WHERE ${where}${guard} LIMIT 5000)`,
      now, s.nexusUserId, ...params);
    changes = r.meta?.changes ?? 0;
  } else return c.json({ error: "validation", message: "ids or filters required" }, 422);
  await run(c.env.DB,
    `INSERT INTO audit_log (id, actor_kind, actor_id, action, entity_kind, entity_id, vendor_visible, created_at)
     VALUES (?, 'nexus', ?, 'activity_archive', 'activity_events', ?, 0, ?)`,
    newId("aud"), s.nexusUserId, String(changes), now);
  return c.json({ ok: true, archived: changes });
});
app.post("/api/v1/nexus/activity/:id/unarchive", requireKind("nexus"), async (c) => {
  const r = await run(c.env.DB,
    "UPDATE activity_events SET archived_at = NULL, archived_by = NULL WHERE id = ? AND archived_at IS NOT NULL",
    c.req.param("id"));
  if (!(r.meta?.changes)) return c.json({ error: "not_found" }, 404);
  return c.json({ ok: true });
});
app.post("/api/v1/nexus/activity/sweep", requireKind("nexus"), async (c) =>
  c.json({ ok: true, ...(await sweepActivity(c.env.DB)) }));

app.post("/api/v1/nexus/vendors/:id/approve", requireKind("nexus"), async (c) => {
  const s = c.get("session")!;
  const vendor = await first<any>(c.env.DB, "SELECT * FROM vendors WHERE id = ? AND deleted_at IS NULL", c.req.param("id"));
  if (!vendor) return c.json({ error: "not_found" }, 404);
  if (vendor.status !== "pending_approval")
    return c.json({ error: "conflict", message: `Vendor is ${vendor.status}; use status change with a reason instead of approve` }, 409);
  const upd = await run(c.env.DB,
    "UPDATE vendors SET status='active', approved_by=?, approved_at=?, updated_at=? WHERE id=? AND status='pending_approval'",
    s.nexusUserId, nowIso(), nowIso(), vendor.id);
  if (!upd?.meta?.changes) return c.json({ error: "conflict", message: "Vendor changed — refresh" }, 409);
  await run(c.env.DB,
    `INSERT INTO audit_log (id, actor_kind, actor_id, action, entity_kind, entity_id, vendor_id, vendor_visible, created_at)
     VALUES (?, 'nexus', ?, 'vendor_approve', 'vendor', ?, ?, 1, ?)`,
    newId("aud"), s.nexusUserId, vendor.id, vendor.id, nowIso());
  await notify(c.env.DB, "vendor", vendor.id, "vendor_approved", "You're approved on SaveGara",
    "Publish your first offer from the Vendor Portal", "vendor", vendor.id);
  await resolvePendingApprovalNotifications(c.env.DB, vendor.id);
  await activity(c.env.DB, "nexus", s.nexusUserId!, "vendor_approved", "vendor", vendor.id, vendor.business_name);
  const gate = await publishGate(c.env.DB, vendor.id);
  return c.json({ ok: true, vendor: { id: vendor.id, status: "active" }, publishGate: gate,
    note: gate.canPublish ? "Approved and contract signed — vendor can publish."
      : "Approved, but vendor still cannot publish until the agreement is signed." });
});


// ---------------------------------------------------------------- password change / reset
// Self-service first, Nexus as fallback — vendors/customers/Nexus users
// reset their own password without asking anyone:
// - Signed in: change password with current password (all three kinds).
// - Forgot (self-service email): POST /auth/password-reset/request emails
//   a one-time reset LINK via Resend (RESEND_API_KEY secret + EMAIL_FROM
//   var; docs/EMAIL_PASSWORD_RESET.md) to the email on the account.
//   256-bit token, SHA-256 hash only in D1, 30-minute expiry, single use,
//   60s cooldown + max 5 links/hour/account. The response is ALWAYS the
//   same generic 202 — known, unknown, no-email-on-account and
//   rate-limited look identical (no account enumeration). The link opens
//   /reset-password, which POSTs /auth/password-reset/redeem-link.
//   Gmail SMTP is deliberately NOT used.
// - Fallback (no email on account, Resend not configured, or send fails):
//   a Nexus support ticket is recorded and a Super Admin verifies identity
//   out of band, issues a one-time SGPR token (shown once in Nexus, same
//   hashed storage/expiry), given through a trusted channel; redeemed via
//   POST /auth/password-reset/redeem. Nothing pretends an email was sent
//   when the provider is not configured.
// - Forgot sole Nexus owner with no email access: break-glass with a
//   temporarily re-added SETUP_TOKEN Cloudflare secret (only someone with
//   Cloudflare access can set it), then delete the secret again.
// Reset/change revokes other sessions; reset revokes all sessions and does
// not auto sign in. Tokens/passwords/links are never logged or stored plain.
// Requires database/migrations/005-password-reset.sql on live D1 for tokens
// (email links reuse that table — no new migration).
type PasswordKind = "customer" | "vendor" | "nexus";
interface PasswordAccount {
  kind: PasswordKind; id: string; vendorId?: string; name: string;
  email?: string | null; mobile?: string | null; role?: string;
  businessName?: string; passwordHash: string | null;
}
const RESET_TOKEN_MINUTES = 30;
const RESET_MAX_ATTEMPTS = 5;

function noStore(c: AppContext) { c.header("Cache-Control", "no-store"); }
function passwordMinLength(kind: PasswordKind) { return kind === "nexus" ? 12 : 8; }

async function passwordAccountById(db: D1Database, kind: PasswordKind, id: string): Promise<PasswordAccount | null> {
  if (kind === "customer") {
    const u = await first<any>(db, "SELECT * FROM users WHERE id=? AND status='active' AND deleted_at IS NULL", id);
    return u ? { kind, id: u.id, name: u.name, email: u.email, mobile: u.mobile, passwordHash: u.password_hash } : null;
  }
  if (kind === "vendor") {
    const st = await first<any>(db,
      `SELECT vs.*, v.business_name FROM vendor_staff vs JOIN vendors v ON v.id=vs.vendor_id
       WHERE vs.id=? AND vs.status='active' AND v.deleted_at IS NULL`, id);
    return st ? { kind, id: st.id, vendorId: st.vendor_id, name: st.name, email: st.email,
      role: st.role, businessName: st.business_name, passwordHash: st.password_hash } : null;
  }
  const n = await first<any>(db, "SELECT * FROM nexus_users WHERE id=? AND status='active'", id);
  return n ? { kind, id: n.id, name: n.name, email: n.email, role: n.role, passwordHash: n.password_hash } : null;
}

async function passwordAccountByIdentifier(db: D1Database, kind: PasswordKind, identifier: string): Promise<PasswordAccount | null> {
  const ident = identifier.trim();
  if (kind === "customer") {
    const u = await first<any>(db,
      "SELECT * FROM users WHERE (mobile=? OR email=?) AND status='active' AND deleted_at IS NULL",
      ident.replace(/[\s-]/g, ""), ident.toLowerCase());
    return u ? passwordAccountById(db, kind, u.id) : null;
  }
  if (kind === "vendor") {
    const st = await first<any>(db,
      `SELECT vs.id FROM vendor_staff vs JOIN vendors v ON v.id=vs.vendor_id
       WHERE vs.email=? AND vs.status='active' AND v.deleted_at IS NULL ORDER BY vs.created_at`, ident.toLowerCase());
    return st ? passwordAccountById(db, kind, st.id) : null;
  }
  const n = await first<any>(db, "SELECT id FROM nexus_users WHERE email=? AND status='active'", ident.toLowerCase());
  return n ? passwordAccountById(db, kind, n.id) : null;
}

function identifierMatches(account: PasswordAccount, identifier: string): boolean {
  const ident = identifier.trim();
  if (account.kind === "customer")
    return ident.replace(/[\s-]/g, "") === (account.mobile ?? "") || ident.toLowerCase() === (account.email ?? "");
  return ident.toLowerCase() === (account.email ?? "");
}

/** 20 Crockford-base32 chars = 100 bits, grouped for reading over the phone. */
function newResetToken(): string {
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  const raw = [...bytes].map((b) => alphabet[b % 32]).join("");
  return `SGPR-${raw.slice(0, 5)}-${raw.slice(5, 10)}-${raw.slice(10, 15)}-${raw.slice(15)}`;
}
function normaliseResetToken(token: string): string {
  const raw = token.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^SGPR/, "");
  return `SGPR-${raw}`;
}

/** Email-link tokens: 256-bit random hex. Domain-separated hash so an
 *  email token can never collide with a Nexus SGPR token hash. */
async function emailResetTokenHash(token: string): Promise<string> {
  return sha256Hex(`email-reset:${token.trim().toLowerCase()}`);
}
function signInPath(kind: PasswordKind): string {
  return kind === "vendor" ? "/vendor" : kind === "nexus" ? "/nexus" : "/";
}
/** Public origin for reset links. APP_BASE_URL wins (set it to
 *  https://app.savegara.com until cutover); the request origin is only a
 *  fallback so local/preview links still work. */
function appBaseUrl(c: AppContext): string {
  const configured = (c.env.APP_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (/^https:\/\/[^\s/]+/.test(configured) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(configured))
    return configured;
  return new URL(c.req.url).origin;
}

async function resetTableReady(db: D1Database): Promise<boolean> {
  try {
    const row = await first<any>(db,
      "SELECT name FROM sqlite_master WHERE type='table' AND name='password_reset_tokens'");
    return !!row;
  } catch { return false; }
}
function migrationRequired(c: AppContext) {
  return c.json({ error: "migration_required",
    message: "Password reset tokens need migration 005-password-reset.sql run once in D1 Studio (Run all in sequence)." }, 503);
}

async function revokeAccountSessions(db: D1Database, account: PasswordAccount, exceptSessionId?: string): Promise<number> {
  const column = account.kind === "customer" ? "user_id" : account.kind === "vendor" ? "vendor_staff_id" : "nexus_user_id";
  const res: any = await run(db,
    `UPDATE sessions SET revoked_at=? WHERE ${column}=? AND revoked_at IS NULL AND (? IS NULL OR id<>?)`,
    nowIso(), account.id, exceptSessionId ?? null, exceptSessionId ?? null);
  return res?.meta?.changes ?? 0;
}
async function invalidateResetTokens(db: D1Database, account: PasswordAccount, exceptId?: string) {
  try {
    await run(db,
      `UPDATE password_reset_tokens SET invalidated_at=?
       WHERE account_kind=? AND account_id=? AND used_at IS NULL AND invalidated_at IS NULL
         AND (? IS NULL OR id<>?)`,
      nowIso(), account.kind, account.id, exceptId ?? null, exceptId ?? null);
  } catch { /* migration 005 not run yet: password change must still work */ }
}
async function setAccountPassword(db: D1Database, account: PasswordAccount, newPassword: string) {
  const table = account.kind === "customer" ? "users" : account.kind === "vendor" ? "vendor_staff" : "nexus_users";
  const now = nowIso();
  if (account.kind === "nexus")
    await run(db, `UPDATE nexus_users SET password_hash=?, must_change_password=0,
      password_changed_at=?, updated_at=? WHERE id=?`,
      await hashPassword(newPassword), now, now, account.id);
  else
    await run(db, `UPDATE ${table} SET password_hash=?, updated_at=? WHERE id=?`,
      await hashPassword(newPassword), now, account.id);
}
async function passwordAudit(db: D1Database, actorKind: string, actorId: string, action: string,
  account: PasswordAccount, reason: string | null, details?: unknown) {
  await run(db,
    `INSERT INTO audit_log (id, actor_kind, actor_id, action, entity_kind, entity_id, vendor_id, reason, details_json, vendor_visible, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId("aud"), actorKind, actorId, action,
    account.kind === "customer" ? "user" : account.kind === "vendor" ? "vendor_staff" : "nexus_user",
    account.id, account.vendorId ?? null, reason,
    details ? JSON.stringify(details) : null,
    account.kind === "vendor" ? 1 : 0, nowIso());
}
async function notifyPassword(db: D1Database, account: PasswordAccount, title: string, body: string) {
  if (account.kind === "customer") await notify(db, "customer", account.id, "password_security", title, body, "user", account.id);
  else if (account.kind === "vendor") await notify(db, "vendor", account.vendorId!, "password_security", title, body, "vendor", account.vendorId);
  else await notify(db, "nexus", "nexus", "password_security", title, body, "nexus_user", account.id);
}

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});
app.post("/api/v1/auth/password/change", async (c) => {
  noStore(c);
  const s = c.get("session");
  if (!s) return c.json({ error: "unauthorized", message: "Sign in required" }, 401);
  const input = await body(c, changePasswordSchema);
  if (isResponse(input)) return input;
  const accountId = s.kind === "customer" ? s.userId! : s.kind === "vendor" ? s.vendorStaffId! : s.nexusUserId!;
  const account = await passwordAccountById(c.env.DB, s.kind, accountId);
  if (!account) return c.json({ error: "not_found", message: "Account not found" }, 404);
  if (s.kind === "vendor") {
    // A Nexus takeover session acts as the vendor owner: it must never be
    // able to change the vendor's password, even if it knew the current one.
    const takeover = await first<any>(c.env.DB,
      "SELECT id FROM takeover_sessions WHERE session_id=? AND ended_at IS NULL", s.sessionId).catch(() => null);
    if (takeover) return c.json({ error: "forbidden", message: "Password cannot be changed during Nexus takeover" }, 403);
  }
  if (input.newPassword.length < passwordMinLength(s.kind))
    return c.json({ error: "validation", message: `New password must be ${passwordMinLength(s.kind)}+ characters` }, 422);
  if (!(await verifyPassword(input.currentPassword, account.passwordHash)))
    return c.json({ error: "unauthorized", message: "Current password is wrong" }, 401);
  if (await verifyPassword(input.newPassword, account.passwordHash))
    return c.json({ error: "validation", message: "New password must be different from the current password" }, 422);
  await setAccountPassword(c.env.DB, account, input.newPassword);
  const revoked = await revokeAccountSessions(c.env.DB, account, s.sessionId);
  await invalidateResetTokens(c.env.DB, account);
  await passwordAudit(c.env.DB, s.kind, account.id, "password_changed", account, null, { otherSessionsRevoked: revoked });
  await notifyPassword(c.env.DB, account, "Your SaveGara password was changed",
    "If this was not you, contact SaveGara support immediately. Other signed-in sessions were signed out.");
  await activity(c.env.DB, s.kind, account.id, "password_changed",
    account.kind === "vendor" ? "vendor" : "user", account.vendorId ?? account.id, "Password changed");
  return c.json({ ok: true, otherSessionsRevoked: revoked,
    message: "Password changed ✓ Other signed-in sessions were signed out." });
});

const resetRequestSchema = z.object({
  kind: z.enum(["customer", "vendor", "nexus"]),
  identifier: z.string().trim().min(3).max(160),
  contactNote: z.string().trim().max(500).optional(),
});

/** Public, account-independent: lets the forgot-password forms say
 *  honestly whether a reset link can be emailed yet. Reveals nothing
 *  about any account. */
app.get("/api/v1/auth/password-reset/status", (c) => {
  noStore(c);
  return c.json({ ok: true, emailResetAvailable: emailResetConfigured(c.env),
    expiresInMinutes: RESET_TOKEN_MINUTES });
});

/** Fallback when no reset link can be emailed (provider not configured,
 *  no email on the account, or the send failed): record a deduped Nexus
 *  support ticket so a Super Admin can verify identity and issue a
 *  one-time SGPR token. Internal only — the public response stays generic. */
async function recordResetFallbackTicket(
  c: AppContext, account: PasswordAccount, identifier: string,
  contactNote: string | undefined, why: string,
) {
  const subject = `Password reset request (${account.kind})`;
  const recent = await first<any>(c.env.DB,
    `SELECT id FROM support_tickets WHERE subject=? AND status IN ('open','in_progress')
       AND body LIKE ? AND created_at > ? ORDER BY created_at DESC`,
    subject, `%Account: ${account.kind}/${account.id}%`,
    new Date(Date.now() - 24 * 3600_000).toISOString());
  if (recent) return;
  const created = await createSupportTicket(c.env.DB, {
    userId: account.kind === "customer" ? account.id : null,
    vendorId: account.kind === "vendor" ? account.vendorId : null,
    source: "in_app", subject, category: "account", priority: "high",
    body: `Account: ${account.kind}/${account.id}\nIdentifier entered: ${identifier}\n` +
      `How Nexus can reach / verify them: ${contactNote || "not provided"}\n` +
      `No reset link was emailed (${why}). Nexus: verify identity out of band ` +
      "(never ask for their current password), then issue a one-time reset token from Support/Customers/Account " +
      "and give it through a trusted channel. It expires in 30 minutes." });
  const ticketId = created.id;
  await notify(c.env.DB, "nexus", "nexus", "password_reset_request",
    `Password reset requested (${account.kind})`,
    `No reset link was emailed (${why}). Verify identity out of band, then issue a one-time token.`,
    "support_ticket", ticketId);
}

/** Create a hashed email-link token and send it via Resend.
 *  Returns "sent" | "rate_limited" | "failed". Rate-limited requests do
 *  NOT invalidate a link already in the person's inbox. On send failure
 *  the fresh token is invalidated so no live link exists that nobody
 *  received, and the caller records the Nexus fallback ticket. */
async function emailResetLink(
  c: AppContext, account: PasswordAccount,
): Promise<"sent" | "rate_limited" | "failed"> {
  const latest = await first<any>(c.env.DB,
    `SELECT created_at FROM password_reset_tokens WHERE account_kind=? AND account_id=?
     ORDER BY created_at DESC`, account.kind, account.id);
  if (latest && Date.now() - Date.parse(latest.created_at) < 60_000) return "rate_limited";
  const lastHour = await first<any>(c.env.DB,
    `SELECT COUNT(*) AS n FROM password_reset_tokens
     WHERE account_kind=? AND account_id=? AND created_at > ?`,
    account.kind, account.id, new Date(Date.now() - 3600_000).toISOString());
  if ((lastHour?.n ?? 0) >= 5) return "rate_limited";
  await invalidateResetTokens(c.env.DB, account);
  const plain = randomToken(32); // 256-bit, hex
  const tokenId = newId("prt");
  const expiresAt = new Date(Date.now() + RESET_TOKEN_MINUTES * 60_000).toISOString();
  await run(c.env.DB,
    `INSERT INTO password_reset_tokens
       (id, account_kind, account_id, vendor_id, token_hash, created_by_nexus_id, reason, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, NULL, 'self_service_email', ?, ?)`,
    tokenId, account.kind, account.id, account.vendorId ?? null,
    await emailResetTokenHash(plain), expiresAt, nowIso());
  const resetUrl = `${appBaseUrl(c)}/reset-password?token=${plain}`;
  const deliver = async (): Promise<"sent" | "failed"> => {
    const result = await sendPasswordResetEmail(c.env, {
      to: account.email!, name: account.name, kind: account.kind,
      resetUrl, expiresInMinutes: RESET_TOKEN_MINUTES, idempotencyKey: tokenId,
    });
    if (!result.ok) {
      await run(c.env.DB, "UPDATE password_reset_tokens SET invalidated_at=? WHERE id=?",
        nowIso(), tokenId);
      await passwordAudit(c.env.DB, account.kind, account.id, "password_reset_email_failed",
        account, null, { method: "email_link", providerStatus: result.status ?? 0 });
      return "failed";
    }
    await passwordAudit(c.env.DB, account.kind, account.id, "password_reset_email_sent",
      account, null, { method: "email_link", expiresAt, providerId: result.providerId ?? null });
    await notifyPassword(c.env.DB, account, "A password reset link was emailed to you",
      `It expires in ${RESET_TOKEN_MINUTES} minutes and works once. ` +
      "If you did not ask for this, ignore the email — your password is unchanged.");
    await activity(c.env.DB, account.kind, account.id, "password_reset_email_sent",
      account.kind === "vendor" ? "vendor" : "user", account.vendorId ?? account.id,
      `Password reset link emailed (${account.kind})`);
    return "sent";
  };
  // Send after the response where the runtime allows it, so response
  // timing does not reveal whether the account exists. Tests/local have
  // no executionCtx: await inline there.
  try {
    c.executionCtx.waitUntil(deliver().then(async (outcome) => {
      if (outcome === "failed")
        await recordResetFallbackTicket(c, account, account.email!, undefined,
          "email provider rejected the send");
    }));
    return "sent";
  } catch {
    return deliver();
  }
}

app.post("/api/v1/auth/password-reset/request", async (c) => {
  noStore(c);
  const input = await body(c, resetRequestSchema);
  if (isResponse(input)) return input;
  const configured = emailResetConfigured(c.env);
  const account = await passwordAccountByIdentifier(c.env.DB, input.kind, input.identifier);
  if (account) {
    if (configured && account.email && (await resetTableReady(c.env.DB))) {
      const outcome = await emailResetLink(c, account);
      if (outcome === "failed")
        await recordResetFallbackTicket(c, account, input.identifier, input.contactNote,
          "email provider rejected the send");
      // "rate_limited": a link/token was issued moments ago — stay silent,
      // the generic response below covers it.
    } else {
      await recordResetFallbackTicket(c, account, input.identifier, input.contactNote,
        !configured ? "email provider not configured yet"
          : !account.email ? "no email address on the account"
          : "reset-token migration 005 not run yet");
    }
  }
  // Same answer whether or not the account exists, has an email, or was
  // rate-limited: no account enumeration.
  return c.json({ ok: true, emailResetAvailable: configured,
    message: configured
      ? "If that account exists and has an email address, a password reset link has been sent to that email. " +
        `It expires in ${RESET_TOKEN_MINUTES} minutes and works once — check spam/junk too. ` +
        "No email after a few minutes? Your account may have no email on file: contact SaveGara/Nexus for help. " +
        "Never share your current password with anyone."
      : "If that account exists, your request was recorded for Nexus. No reset email/SMS was sent — " +
        "that provider is not connected yet. Nexus must verify your identity and give you a one-time reset token " +
        "(valid 30 minutes). Never share your current password with anyone." }, 202);
});

const resetRedeemSchema = z.object({
  kind: z.enum(["customer", "vendor", "nexus"]),
  identifier: z.string().trim().min(3).max(160),
  token: z.string().trim().min(10).max(80),
  newPassword: z.string().min(8).max(128),
});
app.post("/api/v1/auth/password-reset/redeem", async (c) => {
  noStore(c);
  const input = await body(c, resetRedeemSchema);
  if (isResponse(input)) return input;
  if (input.newPassword.length < passwordMinLength(input.kind))
    return c.json({ error: "validation", message: `New password must be ${passwordMinLength(input.kind)}+ characters` }, 422);
  if (!(await resetTableReady(c.env.DB))) return migrationRequired(c);
  const invalid = () => c.json({ error: "invalid_or_expired_token",
    message: "Reset token is invalid, expired or already used. Ask Nexus for a new one." }, 400);
  const tokenHash = await sha256Hex(normaliseResetToken(input.token));
  const row = await first<any>(c.env.DB, "SELECT * FROM password_reset_tokens WHERE token_hash=?", tokenHash);
  if (!row) {
    // Wrong token for a real account burns one attempt on its live token.
    const account = await passwordAccountByIdentifier(c.env.DB, input.kind, input.identifier);
    if (account) {
      const live = await first<any>(c.env.DB,
        `SELECT id, attempts FROM password_reset_tokens WHERE account_kind=? AND account_id=?
           AND used_at IS NULL AND invalidated_at IS NULL AND expires_at>? ORDER BY created_at DESC`,
        account.kind, account.id, nowIso());
      if (live) {
        const attempts = (live.attempts ?? 0) + 1;
        await run(c.env.DB,
          "UPDATE password_reset_tokens SET attempts=?, invalidated_at=? WHERE id=?",
          attempts, attempts >= RESET_MAX_ATTEMPTS ? nowIso() : null, live.id);
      }
    }
    return invalid();
  }
  const account = row.account_kind === input.kind
    ? await passwordAccountById(c.env.DB, input.kind, row.account_id) : null;
  if (!account || !identifierMatches(account, input.identifier) ||
      row.used_at || row.invalidated_at || row.expires_at <= nowIso() ||
      (row.attempts ?? 0) >= RESET_MAX_ATTEMPTS) {
    if (account && !row.used_at && !row.invalidated_at) {
      const attempts = (row.attempts ?? 0) + 1;
      await run(c.env.DB, "UPDATE password_reset_tokens SET attempts=?, invalidated_at=? WHERE id=?",
        attempts, attempts >= RESET_MAX_ATTEMPTS ? nowIso() : null, row.id);
    }
    return invalid();
  }
  return finishPasswordReset(c, account, row, tokenHash, input.newPassword, "nexus_one_time_token");
});

/** Shared single-use consume for Nexus SGPR tokens and email links.
 *  Same-as-old is refused WITHOUT burning the token. */
async function finishPasswordReset(
  c: AppContext, account: PasswordAccount, row: any, tokenHash: string,
  newPassword: string, method: "nexus_one_time_token" | "email_link",
) {
  if (await verifyPassword(newPassword, account.passwordHash))
    return c.json({ error: "validation", message: "New password must be different from the old password" }, 422);
  // Atomic single-use consume: only one concurrent redeem can win.
  const consumed: any = await run(c.env.DB,
    `UPDATE password_reset_tokens SET used_at=? WHERE id=? AND token_hash=?
       AND used_at IS NULL AND invalidated_at IS NULL AND expires_at>? AND attempts<?`,
    nowIso(), row.id, tokenHash, nowIso(), RESET_MAX_ATTEMPTS);
  if ((consumed?.meta?.changes ?? 0) !== 1)
    return c.json({ error: "invalid_or_expired_token",
      message: "Reset link/token is invalid, expired or already used. Request a new one." }, 400);
  await setAccountPassword(c.env.DB, account, newPassword);
  const revoked = await revokeAccountSessions(c.env.DB, account);
  await invalidateResetTokens(c.env.DB, account, row.id);
  await passwordAudit(c.env.DB, account.kind, account.id, "password_reset_redeemed", account, null,
    { method, sessionsRevoked: revoked });
  await notifyPassword(c.env.DB, account, "Your SaveGara password was reset",
    "Sign in with your new password. If this was not you, contact SaveGara support immediately.");
  await activity(c.env.DB, account.kind, account.id, "password_reset",
    account.kind === "vendor" ? "vendor" : "user", account.vendorId ?? account.id,
    method === "email_link" ? "Password reset with emailed link" : "Password reset with one-time token");
  return c.json({ ok: true, kind: account.kind, signInPath: signInPath(account.kind),
    sessionsRevoked: revoked,
    message: "Password reset ✓ Sign in with your new password. All previous sessions were signed out." });
}

/** Redeem an emailed reset link (/reset-password?token=…). The token
 *  itself identifies the account — no identifier needed, so nothing here
 *  can be used to probe which accounts exist. */
const resetLinkRedeemSchema = z.object({
  token: z.string().trim().regex(/^[0-9a-fA-F]{64}$/, "Reset link is invalid"),
  newPassword: z.string().min(8).max(128),
});
app.post("/api/v1/auth/password-reset/redeem-link", async (c) => {
  noStore(c);
  const input = await body(c, resetLinkRedeemSchema);
  if (isResponse(input)) return input;
  if (!(await resetTableReady(c.env.DB))) return migrationRequired(c);
  const invalid = () => c.json({ error: "invalid_or_expired_token",
    message: "Reset link is invalid, expired or already used. Request a new link from the sign-in page." }, 400);
  const tokenHash = await emailResetTokenHash(input.token);
  const row = await first<any>(c.env.DB, "SELECT * FROM password_reset_tokens WHERE token_hash=?", tokenHash);
  if (!row || row.used_at || row.invalidated_at || row.expires_at <= nowIso() ||
      (row.attempts ?? 0) >= RESET_MAX_ATTEMPTS) return invalid();
  const account = await passwordAccountById(c.env.DB, row.account_kind, row.account_id);
  if (!account) return invalid();
  if (input.newPassword.length < passwordMinLength(account.kind))
    return c.json({ error: "validation",
      message: `New password must be ${passwordMinLength(account.kind)}+ characters` }, 422);
  return finishPasswordReset(c, account, row, tokenHash, input.newPassword, "email_link");
});

async function issueResetToken(c: AppContext, account: PasswordAccount, reason: string) {
  noStore(c);
  if (!(await resetTableReady(c.env.DB))) return migrationRequired(c);
  const latest = await first<any>(c.env.DB,
    `SELECT created_at FROM password_reset_tokens WHERE account_kind=? AND account_id=?
     ORDER BY created_at DESC`, account.kind, account.id);
  if (latest && Date.now() - Date.parse(latest.created_at) < 60_000)
    return c.json({ error: "rate_limited", message: "A reset token was just issued for this account. Wait 60 seconds before issuing another." }, 429);
  await invalidateResetTokens(c.env.DB, account);
  const plain = newResetToken();
  const expiresAt = new Date(Date.now() + RESET_TOKEN_MINUTES * 60_000).toISOString();
  await run(c.env.DB,
    `INSERT INTO password_reset_tokens
       (id, account_kind, account_id, vendor_id, token_hash, created_by_nexus_id, reason, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId("prt"), account.kind, account.id, account.vendorId ?? null,
    await sha256Hex(normaliseResetToken(plain)), c.get("session")!.nexusUserId, reason, expiresAt, nowIso());
  await passwordAudit(c.env.DB, "nexus", c.get("session")!.nexusUserId!, "password_reset_token_issued", account, reason,
    { expiresAt, method: "nexus_one_time_token" });
  await notifyPassword(c.env.DB, account, "A password reset token was issued for your account",
    `Nexus issued a one-time reset token (valid ${RESET_TOKEN_MINUTES} minutes) after an identity check. ` +
    "If you did not ask for this, contact SaveGara support and do not use any token anyone gives you.");
  await activity(c.env.DB, "nexus", c.get("session")!.nexusUserId!, "password_reset_token_issued",
    account.kind === "vendor" ? "vendor" : "user", account.vendorId ?? account.id,
    `Reset token issued (${account.kind})`);
  return c.json({ ok: true, resetToken: plain, expiresAt, expiresInMinutes: RESET_TOKEN_MINUTES,
    account: { kind: account.kind, id: account.id, name: account.name, email: account.email ?? null,
      mobile: account.mobile ?? null, vendorId: account.vendorId ?? null,
      businessName: account.businessName ?? null, role: account.role ?? null },
    warning: "Shown once only — it cannot be shown again. Give it only to the identity-verified account holder " +
      "through a trusted channel. It expires in 30 minutes and works once." }, 201);
}
const issueTokenSchema = z.object({
  reason: z.string().trim().min(5).max(500),
  identityVerified: z.literal(true, { message: "Confirm you verified their identity out of band" }),
  staffId: z.string().trim().min(1).max(128).optional(),
});
function superAdminOnly(c: AppContext) {
  return c.get("session")!.nexusRole === "nexus_super_admin"
    ? null
    : c.json({ error: "forbidden", message: "Nexus Super Admin only" }, 403);
}
app.post("/api/v1/nexus/vendors/:id/password-reset-token", requireKind("nexus"), async (c) => {
  const denied = superAdminOnly(c); if (denied) return denied;
  const input = await body(c, issueTokenSchema);
  if (isResponse(input)) return input;
  const vendorId = c.req.param("id")!;
  let staffId = input.staffId;
  if (!staffId) {
    const owner = await first<any>(c.env.DB,
      "SELECT id FROM vendor_staff WHERE vendor_id=? AND role='owner' AND status='active' ORDER BY created_at", vendorId);
    staffId = owner?.id;
  }
  const account = staffId ? await passwordAccountById(c.env.DB, "vendor", staffId) : null;
  if (!account || account.vendorId !== vendorId)
    return c.json({ error: "not_found", message: "Vendor staff account not found" }, 404);
  return issueResetToken(c, account, input.reason);
});
app.post("/api/v1/nexus/customers/:id/password-reset-token", requireKind("nexus"), async (c) => {
  const denied = superAdminOnly(c); if (denied) return denied;
  const input = await body(c, issueTokenSchema);
  if (isResponse(input)) return input;
  const account = await passwordAccountById(c.env.DB, "customer", c.req.param("id")!);
  if (!account) return c.json({ error: "not_found", message: "Customer not found" }, 404);
  return issueResetToken(c, account, input.reason);
});
app.post("/api/v1/nexus/users/:id/password-reset-token", requireKind("nexus"), async (c) => {
  const denied = superAdminOnly(c); if (denied) return denied;
  const input = await body(c, issueTokenSchema);
  if (isResponse(input)) return input;
  if (c.req.param("id") === c.get("session")!.nexusUserId)
    return c.json({ error: "forbidden",
      message: "You cannot issue a reset token for yourself. Change your password while signed in, ask another Super Admin, or use break-glass if locked out." }, 403);
  const account = await passwordAccountById(c.env.DB, "nexus", c.req.param("id")!);
  if (!account) return c.json({ error: "not_found", message: "Nexus user not found" }, 404);
  return issueResetToken(c, account, input.reason);
});
app.get("/api/v1/nexus/me", requireKind("nexus"), async (c) => {
  const user = await first<any>(c.env.DB,
    "SELECT * FROM nexus_users WHERE id=?", c.get("session")!.nexusUserId);
  if (!user) return c.json({ error: "not_found" }, 404);
  const perm = await nexusPermissionsFor(c);
  return c.json({ nexus: { id: user.id, name: user.name, email: user.email,
    role: user.role, roleId: perm.roleId, roleName: perm.roleName,
    permissions: perm.permissions,
    mustChangePassword: !!user.must_change_password,
    passwordChangedAt: user.password_changed_at ?? null,
    twoFactorEnabled: !!user.totp_enabled_at } });
});
app.get("/api/v1/nexus/users", requireKind("nexus"), async (c) => {
  const denied = superAdminOnly(c); if (denied) return denied;
  const rows = await all<any>(c.env.DB,
    `SELECT u.id, u.name, u.email, u.role, u.role_id, r.name AS role_name,
            r.permissions_json, u.status, u.created_at,
            u.must_change_password, u.password_changed_at, u.totp_enabled_at,
            (SELECT MAX(s.last_seen_at) FROM sessions s
              WHERE s.nexus_user_id=u.id AND s.revoked_at IS NULL) last_seen_at,
            (SELECT COUNT(*) FROM sessions s
              WHERE s.nexus_user_id=u.id AND s.revoked_at IS NULL
                AND s.expires_at > ?) active_sessions
     FROM nexus_users u LEFT JOIN nexus_roles r ON r.id=u.role_id
     ORDER BY u.created_at`, nowIso()).catch(async () => {
       const fallback = await all<any>(c.env.DB,
         `SELECT u.id, u.name, u.email, u.role, u.status, u.created_at,
            u.must_change_password, u.password_changed_at, u.totp_enabled_at,
            NULL AS role_id, NULL AS role_name, NULL AS permissions_json,
            NULL AS role_is_active,
            (SELECT MAX(s.last_seen_at) FROM sessions s
              WHERE s.nexus_user_id=u.id AND s.revoked_at IS NULL) last_seen_at,
            (SELECT COUNT(*) FROM sessions s
              WHERE s.nexus_user_id=u.id AND s.revoked_at IS NULL
                AND s.expires_at > ?) active_sessions
          FROM nexus_users u ORDER BY u.created_at`, nowIso());
       return fallback;
     });
  return c.json({ users: rows.map((u) => ({ id: u.id, name: u.name, email: u.email,
    role: u.role, roleId: u.role_id ?? null,
    roleName: u.role_name ?? BUILTIN_ROLES[u.role]?.name ?? u.role,
    permissions: permissionsForRole(u.role, u.role_id
      ? (u.role_is_active === 0 ? []
        : (() => { try { return JSON.parse(u.permissions_json ?? "[]"); } catch { return []; } })())
      : null),
    status: u.status, createdAt: u.created_at,
    mustChangePassword: !!u.must_change_password,
    passwordChangedAt: u.password_changed_at ?? null,
    twoFactorEnabled: !!u.totp_enabled_at,
    lastSeenAt: u.last_seen_at ?? null, activeSessions: u.active_sessions ?? 0 })) });
});

// ------------------------------------------------ My account: company standard
// Password: personal, 12+, current password required, other sessions revoked,
// no routine expiry (change when temporary/shared/suspected, not by calendar).
// 2FA: authenticator TOTP + one-time recovery codes. Sessions: see + revoke.
async function nexusSecurityPayload(c: AppContext) {
  const s = c.get("session")!;
  const user = await first<any>(c.env.DB,
    "SELECT * FROM nexus_users WHERE id=?", s.nexusUserId);
  const sessions = await all<any>(c.env.DB,
    `SELECT id, device_info, created_at, last_seen_at, expires_at
     FROM sessions WHERE nexus_user_id=? AND revoked_at IS NULL AND expires_at>?
     ORDER BY last_seen_at DESC, created_at DESC`, s.nexusUserId, nowIso());
  const recovery = await first<any>(c.env.DB,
    `SELECT COUNT(*) n FROM nexus_recovery_codes
     WHERE nexus_user_id=? AND used_at IS NULL`, s.nexusUserId).catch(() => null);
  return {
    account: { id: user.id, name: user.name, email: user.email, role: user.role,
      status: user.status, mustChangePassword: !!user.must_change_password,
      passwordChangedAt: user.password_changed_at ?? null },
    twoFactor: { enabled: !!user.totp_enabled_at, enabledAt: user.totp_enabled_at ?? null,
      pendingSetup: !!user.totp_pending_secret_encrypted,
      recoveryCodesLeft: recovery?.n ?? 0,
      setupAvailable: accountEncryptionConfigured(c.env),
      setupNote: accountEncryptionConfigured(c.env)
        ? "Authenticator app (Google/Microsoft/Authy/1Password). Secret is encrypted in D1."
        : "2FA setup needs the PAYOUT_ENCRYPTION_KEY (or ACCOUNT_ENCRYPTION_KEY) secret, 32+ characters, in Cloudflare." },
    sessions: sessions.map((row) => ({ id: row.id, current: row.id === s.sessionId,
      device: row.device_info ?? "Unknown device", createdAt: row.created_at,
      lastSeenAt: row.last_seen_at ?? row.created_at, expiresAt: row.expires_at })),
    policy: [
      "Change password here yourself with your current password. Nobody at SaveGara can see it.",
      "No routine password expiry: change it if it was temporary, shared, reused or you suspect anything.",
      "Turn on 2FA for every Nexus admin. Keep recovery codes offline, not in chat or email.",
      "Revoke any session/device you do not recognise. Password change and 2FA changes sign out other sessions.",
      "Locked out: forgot-password email first; another Super Admin can reset password/2FA after identity check; sole-owner break-glass is last resort.",
    ],
  };
}
app.get("/api/v1/nexus/me/security", requireKind("nexus"), async (c) =>
  c.json(await nexusSecurityPayload(c)));
app.post("/api/v1/nexus/me/sessions/:id/revoke", requireKind("nexus"), async (c) => {
  const s = c.get("session")!;
  const r: any = await run(c.env.DB,
    `UPDATE sessions SET revoked_at=? WHERE id=? AND nexus_user_id=? AND revoked_at IS NULL`,
    nowIso(), c.req.param("id"), s.nexusUserId);
  if (!(r?.meta?.changes)) return c.json({ error: "not_found", message: "Session not found" }, 404);
  await audit(c.env.DB, s.nexusUserId!, "nexus_session_revoked", "nexus_user",
    s.nexusUserId!, null, c.req.param("id") === s.sessionId ? "Current session" : "Other session");
  return c.json({ ok: true, current: c.req.param("id") === s.sessionId,
    message: "Session signed out." });
});
app.post("/api/v1/nexus/me/sessions/revoke-others", requireKind("nexus"), async (c) => {
  const s = c.get("session")!;
  const r: any = await run(c.env.DB,
    `UPDATE sessions SET revoked_at=? WHERE nexus_user_id=? AND id<>? AND revoked_at IS NULL`,
    nowIso(), s.nexusUserId, s.sessionId);
  await audit(c.env.DB, s.nexusUserId!, "nexus_sessions_revoked_others", "nexus_user",
    s.nexusUserId!, null, `${r?.meta?.changes ?? 0} session(s)`);
  return c.json({ ok: true, revoked: r?.meta?.changes ?? 0,
    message: "All other sessions signed out. This device stays signed in." });
});
async function requireNexusPassword(c: AppContext, password: string) {
  const user = await first<any>(c.env.DB,
    "SELECT * FROM nexus_users WHERE id=? AND status='active'", c.get("session")!.nexusUserId);
  if (!user || !(await verifyPassword(password, user.password_hash))) return null;
  return user;
}
app.post("/api/v1/nexus/me/2fa/setup", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({ currentPassword: z.string().min(1).max(128) }));
  if (isResponse(input)) return input;
  const user = await requireNexusPassword(c, input.currentPassword);
  if (!user) return c.json({ error: "unauthorized", message: "Current password is wrong" }, 401);
  if (user.totp_enabled_at)
    return c.json({ error: "already_enabled", message: "2FA is already on. Disable it first to set up a new authenticator." }, 409);
  if (!accountEncryptionConfigured(c.env))
    return c.json({ error: "encryption_not_configured",
      message: "Add PAYOUT_ENCRYPTION_KEY or ACCOUNT_ENCRYPTION_KEY (32+ characters) as a Cloudflare secret first. Nothing was stored." }, 503);
  const secret = newTotpSecret();
  const encrypted = await encryptAccountSecret(c.env, secret);
  if (!encrypted) return c.json({ error: "encryption_failed", message: "Could not encrypt 2FA secret" }, 503);
  await run(c.env.DB,
    "UPDATE nexus_users SET totp_pending_secret_encrypted=?, updated_at=? WHERE id=?",
    encrypted, nowIso(), user.id);
  const label = encodeURIComponent(`SaveGara Nexus:${user.email}`);
  return c.json({ ok: true, secret,
    otpauthUrl: `otpauth://totp/${label}?secret=${secret}&issuer=SaveGara%20Nexus&digits=6&period=30`,
    message: "Scan the QR in your authenticator app, then confirm with the 6-digit code. The secret is shown once here." });
});
async function issueRecoveryCodes(db: any, userId: string) {
  const codes = newRecoveryCodes(10);
  await run(db, "DELETE FROM nexus_recovery_codes WHERE nexus_user_id=?", userId);
  for (const code of codes)
    await run(db,
      `INSERT INTO nexus_recovery_codes (id, nexus_user_id, code_hash, created_at)
       VALUES (?, ?, ?, ?)`, newId("nrc"), userId, await recoveryCodeHash(code), nowIso());
  return codes;
}
app.post("/api/v1/nexus/me/2fa/confirm", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({ code: z.string().trim().min(6).max(20) }));
  if (isResponse(input)) return input;
  const s = c.get("session")!;
  const user = await first<any>(c.env.DB,
    "SELECT * FROM nexus_users WHERE id=?", s.nexusUserId);
  const secret = await decryptAccountSecret(c.env, user?.totp_pending_secret_encrypted);
  if (!user || !secret)
    return c.json({ error: "setup_required", message: "Start 2FA setup first, then confirm the code." }, 409);
  const step = await verifyTotp(secret, input.code);
  if (step === null)
    return c.json({ error: "invalid_2fa", message: "That code does not match. Check phone time and try the next code." }, 401);
  const now = nowIso();
  await run(c.env.DB,
    `UPDATE nexus_users SET totp_secret_encrypted=totp_pending_secret_encrypted,
       totp_pending_secret_encrypted=NULL, totp_enabled_at=?, totp_last_used_step=?,
       updated_at=? WHERE id=?`, now, step, now, user.id);
  const recoveryCodes = await issueRecoveryCodes(c.env.DB, user.id);
  const revoked: any = await run(c.env.DB,
    `UPDATE sessions SET revoked_at=? WHERE nexus_user_id=? AND id<>? AND revoked_at IS NULL`,
    now, user.id, s.sessionId);
  await audit(c.env.DB, user.id, "nexus_totp_enabled", "nexus_user", user.id, null,
    `Other sessions revoked: ${revoked?.meta?.changes ?? 0}`);
  await notify(c.env.DB, "nexus", "nexus", "password_security", "Nexus 2FA turned on",
    `${user.name} enabled authenticator 2FA. Other sessions were signed out.`,
    "nexus_user", user.id);
  return c.json({ ok: true, recoveryCodes, otherSessionsRevoked: revoked?.meta?.changes ?? 0,
    message: "2FA is on. Save these recovery codes offline now - they are shown once." });
});
app.post("/api/v1/nexus/me/2fa/disable", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    currentPassword: z.string().min(1).max(128), code: z.string().trim().min(6).max(40) }));
  if (isResponse(input)) return input;
  const user = await requireNexusPassword(c, input.currentPassword);
  if (!user) return c.json({ error: "unauthorized", message: "Current password is wrong" }, 401);
  if (!user.totp_enabled_at)
    return c.json({ error: "not_enabled", message: "2FA is not on." }, 409);
  if (!(await verifyNexusSecondFactor(c, user, input.code)))
    return c.json({ error: "invalid_2fa", message: "Authenticator/recovery code is wrong." }, 401);
  const s = c.get("session")!, now = nowIso();
  await run(c.env.DB,
    `UPDATE nexus_users SET totp_secret_encrypted=NULL, totp_pending_secret_encrypted=NULL,
       totp_enabled_at=NULL, totp_last_used_step=NULL, updated_at=? WHERE id=?`, now, user.id);
  await run(c.env.DB, "DELETE FROM nexus_recovery_codes WHERE nexus_user_id=?", user.id);
  await run(c.env.DB,
    `UPDATE sessions SET revoked_at=? WHERE nexus_user_id=? AND id<>? AND revoked_at IS NULL`,
    now, user.id, s.sessionId);
  await audit(c.env.DB, user.id, "nexus_totp_disabled", "nexus_user", user.id, null,
    "Disabled with password + second factor");
  await notify(c.env.DB, "nexus", "nexus", "password_security", "Nexus 2FA turned off",
    `${user.name} disabled authenticator 2FA. If this was not expected, investigate now.`,
    "nexus_user", user.id);
  return c.json({ ok: true, message: "2FA is off. Other sessions were signed out." });
});
app.post("/api/v1/nexus/me/2fa/recovery-codes", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    currentPassword: z.string().min(1).max(128), code: z.string().trim().min(6).max(40) }));
  if (isResponse(input)) return input;
  const user = await requireNexusPassword(c, input.currentPassword);
  if (!user) return c.json({ error: "unauthorized", message: "Current password is wrong" }, 401);
  if (!user.totp_enabled_at)
    return c.json({ error: "not_enabled", message: "Turn on 2FA first." }, 409);
  if (!(await verifyNexusSecondFactor(c, user, input.code)))
    return c.json({ error: "invalid_2fa", message: "Authenticator/recovery code is wrong." }, 401);
  const recoveryCodes = await issueRecoveryCodes(c.env.DB, user.id);
  await audit(c.env.DB, user.id, "nexus_recovery_codes_regenerated", "nexus_user",
    user.id, null, "Old recovery codes invalidated");
  return c.json({ ok: true, recoveryCodes,
    message: "New recovery codes issued. Old codes no longer work. Save these offline now." });
});
// Another Super Admin resets a team member's 2FA after identity check.
app.post("/api/v1/nexus/users/:id/2fa/reset", requireKind("nexus"), async (c) => {
  const denied = superAdminOnly(c); if (denied) return denied;
  const input = await body(c, issueTokenSchema);
  if (isResponse(input)) return input;
  if (c.req.param("id") === c.get("session")!.nexusUserId)
    return c.json({ error: "forbidden",
      message: "You cannot reset your own 2FA here. Use My account, or ask another Super Admin." }, 403);
  const target = await first<any>(c.env.DB,
    "SELECT * FROM nexus_users WHERE id=?", c.req.param("id"));
  if (!target) return c.json({ error: "not_found", message: "Nexus user not found" }, 404);
  const now = nowIso();
  await run(c.env.DB,
    `UPDATE nexus_users SET totp_secret_encrypted=NULL, totp_pending_secret_encrypted=NULL,
       totp_enabled_at=NULL, totp_last_used_step=NULL, updated_at=? WHERE id=?`, now, target.id);
  await run(c.env.DB, "DELETE FROM nexus_recovery_codes WHERE nexus_user_id=?", target.id);
  const revoked: any = await run(c.env.DB,
    "UPDATE sessions SET revoked_at=? WHERE nexus_user_id=? AND revoked_at IS NULL",
    now, target.id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "nexus_totp_reset_by_admin",
    "nexus_user", target.id, null, input.reason);
  await notify(c.env.DB, "nexus", "nexus", "password_security", "Nexus 2FA reset by Super Admin",
    `${target.name}'s 2FA was reset after an identity check. They must sign in and turn 2FA on again.`,
    "nexus_user", target.id);
  return c.json({ ok: true, sessionsRevoked: revoked?.meta?.changes ?? 0,
    message: "2FA reset and sessions signed out. They sign in with password, then set up 2FA again." });
});

/** Sole-owner break-glass: only while a strong SETUP_TOKEN secret is
 *  (re-)added in Cloudflare — i.e. only by someone with Cloudflare access.
 *  Delete the secret again immediately after use. */
app.post("/api/v1/nexus/auth/password-reset/break-glass", async (c) => {
  noStore(c);
  const input = await body(c, z.object({
    email: emailSchema,
    setupToken: z.string().min(1).max(512),
    newPassword: z.string().min(12).max(128),
  }));
  if (isResponse(input)) return input;
  if (typeof c.env.SETUP_TOKEN !== "string" || c.env.SETUP_TOKEN.length < 32)
    return c.json({ error: "setup_not_configured",
      message: "Break-glass is off: SETUP_TOKEN secret (32+ characters) is not configured in Cloudflare. " +
        "Re-add it temporarily in Cloudflare Settings → Variables and Secrets, redeploy, reset, then delete it again." }, 503);
  const [given, expected] = await Promise.all([sha256Hex(input.setupToken), sha256Hex(c.env.SETUP_TOKEN)]);
  const account = await passwordAccountByIdentifier(c.env.DB, "nexus", input.email);
  if (!timingSafeEqual(given, expected) || !account || account.role !== "nexus_super_admin")
    return c.json({ error: "unauthorized", message: "Wrong email or setup token" }, 401);
  if (await verifyPassword(input.newPassword, account.passwordHash))
    return c.json({ error: "validation", message: "New password must be different from the old password" }, 422);
  await setAccountPassword(c.env.DB, account, input.newPassword);
  const revoked = await revokeAccountSessions(c.env.DB, account);
  await invalidateResetTokens(c.env.DB, account);
  await passwordAudit(c.env.DB, "system", "break_glass", "nexus_password_reset_break_glass", account,
    "SETUP_TOKEN break-glass", { sessionsRevoked: revoked });
  await notifyPassword(c.env.DB, account, "Nexus owner password reset (break-glass)",
    "All Nexus sessions were signed out. Delete the SETUP_TOKEN secret in Cloudflare now.");
  await activity(c.env.DB, "system", null, "nexus_password_reset_break_glass", "nexus_user", account.id,
    "Nexus owner password reset via break-glass");
  return c.json({ ok: true, sessionsRevoked: revoked,
    message: "Nexus password reset ✓ Sign in with your new password, then delete the SETUP_TOKEN secret in Cloudflare and redeploy." });
});

// ---------------------------------------------------------------- Plus / rewards / chat
// Manual-payment skeleton: customer pays eSewa/Khalti/FonePay/bank outside
// the app, submits the transaction ID, Nexus verifies by hand. Automatic
// checkout needs merchant approval + API keys and is NOT connected yet.
// Scratch/draw tables come from database/migrations/001-rewards.sql — run it
// once in D1 (Studio → Run all in sequence) before using Rewards.
const PLUS_DEFAULTS = { monthlyPaisa: 29_900, yearlyPaisa: 249_900 }; // NPR 299 / 2,499, owner-editable via site_settings

async function siteSetting(db: D1Database, key: string): Promise<any | null> {
  const row = await first<any>(db, "SELECT value_json FROM site_settings WHERE key = ?", key).catch(() => null);
  try { return row ? JSON.parse(row.value_json) : null; } catch { return null; }
}
async function plusPrices(db: D1Database) {
  const s = await siteSetting(db, "plus_prices");
  return {
    monthlyPaisa: Number.isInteger(s?.monthlyPaisa) ? s.monthlyPaisa : PLUS_DEFAULTS.monthlyPaisa,
    yearlyPaisa: Number.isInteger(s?.yearlyPaisa) ? s.yearlyPaisa : PLUS_DEFAULTS.yearlyPaisa,
  };
}
async function activePlus(db: D1Database, userId: string) {
  return first<any>(db,
    `SELECT * FROM plus_subscriptions WHERE user_id = ? AND status = 'active'
     AND (expires_at IS NULL OR expires_at > ?) ORDER BY expires_at DESC`, userId, nowIso());
}
async function plusCardCode(sub: any): Promise<string> {
  // Rotating show-&-save code: changes every 5 minutes, derived from the
  // subscription id (unguessable UUID) — vendor-side verify endpoint is next.
  const window = Math.floor(Date.now() / 300_000);
  const hash = await sha256Hex(`plus:${sub.id}:${window}`);
  return `SGP-${hash.slice(0, 8).toUpperCase()}`;
}
function mapPlus(sub: any) {
  return sub ? {
    id: sub.id, plan: sub.plan, pricePaisa: sub.price_paisa, status: sub.status,
    startsAt: sub.starts_at, expiresAt: sub.expires_at, createdAt: sub.created_at,
  } : null;
}

app.get("/api/v1/plus/plans", async (c) => {
  const prices = await plusPrices(c.env.DB);
  const payment = companyPaymentDetails(await companyProfile(c.env.DB));
  return c.json({
    plans: [
      { plan: "monthly", pricePaisa: prices.monthlyPaisa, days: 30, label: "Monthly" },
      { plan: "yearly", pricePaisa: prices.yearlyPaisa, days: 365, label: "Yearly (best value)" },
    ],
    perks: ["Early access to new/flash deals", "Member-only deals & member prices",
      "Show-&-save member card", "Extra lucky-draw entries", "No subscription needed for normal deals"],
    payment: {
      mode: "manual",
      methods: ["esewa", "khalti", "fonepay", "bank"],
      detailsPublished: !!payment,
      details: payment ?? null,
      note: payment
        ? "Pay with eSewa/Khalti/FonePay/bank, then submit your transaction ID — Nexus verifies and activates Plus. No auto-charge."
        : "Payment IDs are not published yet. Do not pay anyone claiming to be SaveGara — Plus activates only after Nexus verifies a transaction ID submitted here.",
    },
  });
});

app.get("/api/v1/plus/me", requireKind("customer"), async (c) => {
  const userId = c.get("session")!.userId!;
  const active = await activePlus(c.env.DB, userId);
  const latest = active ?? await first<any>(c.env.DB,
    "SELECT * FROM plus_subscriptions WHERE user_id = ? ORDER BY created_at DESC", userId);
  return c.json({
    plus: mapPlus(latest), isMember: !!active,
    cardCode: active ? await plusCardCode(active) : null,
    cardNote: active ? "Show-&-save code rotates every 5 minutes." : undefined,
  });
});

const plusSubscribe = z.object({
  plan: z.enum(["monthly", "yearly"]),
  provider: z.enum(["esewa", "khalti", "fonepay", "bank"]),
  transactionRef: z.string().trim().min(4).max(80),
});
app.post("/api/v1/plus/subscribe", requireKind("customer"), async (c) => {
  const input = await body(c, plusSubscribe);
  if (isResponse(input)) return input;
  const userId = c.get("session")!.userId!;
  if (!(await customerEmailVerified(c.env.DB, userId)))
    return emailVerifyRequired(c, "join SaveGara Plus");
  if (await activePlus(c.env.DB, userId))
    return c.json({ error: "conflict", message: "You already have active SaveGara Plus" }, 409);
  const pending = await first<any>(c.env.DB,
    "SELECT id FROM plus_subscriptions WHERE user_id = ? AND status = 'pending_payment'", userId);
  if (pending)
    return c.json({ error: "conflict", message: "A Plus payment is already waiting for Nexus verification" }, 409);
  const dupe = await first<any>(c.env.DB,
    "SELECT id FROM payments WHERE provider = ? AND transaction_ref = ? AND status != 'rejected'",
    input.provider, input.transactionRef);
  if (dupe)
    return c.json({ error: "conflict", message: "That transaction ID was already submitted" }, 409);
  const prices = await plusPrices(c.env.DB);
  const pricePaisa = input.plan === "monthly" ? prices.monthlyPaisa : prices.yearlyPaisa;
  const subId = newId("plus"), now = nowIso();
  await run(c.env.DB,
    `INSERT INTO plus_subscriptions (id, user_id, plan, price_paisa, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'pending_payment', ?, ?)`, subId, userId, input.plan, pricePaisa, now, now);
  await run(c.env.DB,
    `INSERT INTO payments (id, user_id, subscription_id, provider, amount_paisa, transaction_ref, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending_verification', ?, ?)`,
    newId("paym"), userId, subId, input.provider, pricePaisa, input.transactionRef, now, now);
  const user = await first<any>(c.env.DB, "SELECT name FROM users WHERE id = ?", userId);
  await notify(c.env.DB, "nexus", "nexus", "plus_payment_pending",
    `Plus payment to verify: ${user?.name ?? "customer"}`,
    `${input.plan} · NPR ${Math.round(pricePaisa / 100)} via ${input.provider} · txn ${input.transactionRef}`,
    "plus_subscription", subId);
  await activity(c.env.DB, "customer", userId, "plus_subscribe_pending", "plus_subscription", subId,
    `${input.plan} Plus payment submitted via ${input.provider}`);
  return c.json({
    ok: true, status: "pending_payment",
    message: "Payment submitted. Nexus verifies the transaction ID by hand, then Plus activates — you will get an in-app notification. No auto-charge.",
    subscription: { id: subId, plan: input.plan, pricePaisa, status: "pending_payment" },
  }, 201);
});

// Nexus: verify/reject Plus manual payments (audited)
app.get("/api/v1/nexus/plus/pending", requireKind("nexus"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT s.*, u.name AS user_name, u.mobile, u.email,
            p.provider, p.transaction_ref, p.id AS payment_id
     FROM plus_subscriptions s JOIN users u ON u.id = s.user_id
     LEFT JOIN payments p ON p.subscription_id = s.id AND p.status = 'pending_verification'
     WHERE s.status = 'pending_payment' ORDER BY s.created_at`);
  const active = await first<any>(c.env.DB,
    "SELECT COUNT(*) n FROM plus_subscriptions WHERE status='active' AND (expires_at IS NULL OR expires_at > ?)", nowIso());
  return c.json({
    pending: rows.map((r) => ({
      id: r.id, plan: r.plan, pricePaisa: r.price_paisa, status: r.status, createdAt: r.created_at,
      customerName: r.user_name, mobile: r.mobile, email: r.email,
      provider: r.provider, transactionRef: r.transaction_ref,
    })),
    activeMembers: active?.n ?? 0,
    note: "Verify the transaction ID in your eSewa/Khalti/FonePay/bank statement before approving. Automatic checkout is not connected yet.",
  });
});

app.post("/api/v1/nexus/plus/:id/verify", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({ approve: z.boolean() }));
  if (isResponse(input)) return input;
  const s = c.get("session")!;
  const sub = await first<any>(c.env.DB, "SELECT * FROM plus_subscriptions WHERE id = ?", c.req.param("id"));
  if (!sub) return c.json({ error: "not_found", message: "Subscription not found" }, 404);
  if (sub.status !== "pending_payment")
    return c.json({ error: "conflict", message: `Subscription is ${sub.status}, not pending` }, 409);
  const now = nowIso();
  if (input.approve) {
    const days = sub.plan === "yearly" ? 365 : sub.plan === "trial" ? 7 : 30;
    const expires = new Date(Date.now() + days * 86_400_000).toISOString();
    await run(c.env.DB,
      "UPDATE plus_subscriptions SET status='active', starts_at=?, expires_at=?, updated_at=? WHERE id=?",
      now, expires, now, sub.id);
    await run(c.env.DB,
      "UPDATE payments SET status='verified', verified_by=?, verified_at=?, updated_at=? WHERE subscription_id=? AND status='pending_verification'",
      s.nexusUserId, now, now, sub.id);
    await notify(c.env.DB, "customer", sub.user_id, "plus_activated", "SaveGara Plus is active 🎉",
      `Member until ${expires.slice(0, 10)}. Early/member deals and your show-&-save card are in Rewards.`,
      "plus_subscription", sub.id);
    await activity(c.env.DB, "nexus", s.nexusUserId!, "plus_verified", "plus_subscription", sub.id,
      `Plus ${sub.plan} activated until ${expires.slice(0, 10)}`);
  } else {
    await run(c.env.DB,
      "UPDATE plus_subscriptions SET status='cancelled', updated_at=? WHERE id=?", now, sub.id);
    await run(c.env.DB,
      "UPDATE payments SET status='rejected', verified_by=?, verified_at=?, updated_at=? WHERE subscription_id=? AND status='pending_verification'",
      s.nexusUserId, now, now, sub.id);
    await notify(c.env.DB, "customer", sub.user_id, "plus_payment_rejected",
      "Plus payment could not be verified",
      "We could not match that transaction ID. Check it and submit again, or talk to a person in Ask SaveGara.",
      "plus_subscription", sub.id);
    await activity(c.env.DB, "nexus", s.nexusUserId!, "plus_rejected", "plus_subscription", sub.id, "Plus payment rejected");
  }
  await run(c.env.DB,
    `INSERT INTO audit_log (id, actor_kind, actor_id, action, entity_kind, entity_id, vendor_id, vendor_visible, created_at)
     VALUES (?, 'nexus', ?, ?, 'plus_subscription', ?, NULL, 0, ?)`,
    newId("aud"), s.nexusUserId, input.approve ? "plus_verify" : "plus_reject", sub.id, now);
  const updated = await first<any>(c.env.DB, "SELECT * FROM plus_subscriptions WHERE id = ?", sub.id);
  return c.json({ ok: true, subscription: mapPlus(updated) });
});


// ------------------------------------------------ rewards controls
// Silver decides budget/odds in Nexus -> Customers -> Scratch & wheel.
// Defaults preserve the original honest odds. No purchase is ever needed;
// real prizes only when sponsor/budget is entered and fulfilment is tracked.
const rewardsConfigSchema = z.object({
  scratchEnabled: z.boolean().default(true),
  wheelEnabled: z.boolean().default(true),
  pointsSmall: z.number().int().min(0).max(10000).default(5),
  pointsMedium: z.number().int().min(0).max(10000).default(10),
  pointsLarge: z.number().int().min(0).max(10000).default(25),
  weightSmall: z.number().int().min(0).max(100).default(45),
  weightMedium: z.number().int().min(0).max(100).default(25),
  weightLarge: z.number().int().min(0).max(100).default(10),
  weightDrawEntry: z.number().int().min(0).max(100).default(15),
  weightNone: z.number().int().min(0).max(100).default(5),
  dailyPointsBudget: z.number().int().min(0).max(10000000).default(0), // 0 = no cap
  freeWheelEntries: z.number().int().min(0).max(100).default(1),
  plusWheelEntries: z.number().int().min(0).max(100).default(2),
  scratchDrawEntries: z.number().int().min(0).max(100).default(1),
  maxEntriesPerUser: z.number().int().min(1).max(10000).default(100),
  prizeBudgetPaisa: z.number().int().min(0).max(10000000000).default(0),
  weeklyDropEnabled: z.boolean().default(true),
  weeklyDropTitle: z.string().trim().max(120).default("Weekly Drop"),
  weeklyDropPrize: z.string().trim().max(300).default(""),
  monthlyDropEnabled: z.boolean().default(true),
  monthlyDropTitle: z.string().trim().max(120).default("Monthly Drop"),
  monthlyDropPrize: z.string().trim().max(300).default(""),
  sponsorName: z.string().trim().max(160).default(""),
  terms: z.string().trim().max(2000).default(
    "Free entry, no purchase necessary. One scratch per customer per Nepal day. Points/draw entries only unless a real sponsored prize is shown. Winner is drawn randomly from real entries and notified in-app."),
}).refine((v) => v.weightSmall + v.weightMedium + v.weightLarge + v.weightDrawEntry + v.weightNone === 100,
  { message: "Scratch odds must add up to 100%" });
export type RewardsConfig = z.infer<typeof rewardsConfigSchema>;
const DEFAULT_REWARDS_CONFIG = rewardsConfigSchema.parse({});
async function rewardsConfig(db: D1Database): Promise<RewardsConfig> {
  const raw = await siteSetting(db, "rewards_config").catch(() => null);
  const parsed = rewardsConfigSchema.safeParse({ ...DEFAULT_REWARDS_CONFIG, ...(raw ?? {}) });
  return parsed.success ? parsed.data : { ...DEFAULT_REWARDS_CONFIG };
}
export function rewardsEconomics(cfg: RewardsConfig) {
  const expectedPointsPerPlay = (cfg.weightSmall * cfg.pointsSmall +
    cfg.weightMedium * cfg.pointsMedium + cfg.weightLarge * cfg.pointsLarge) / 100;
  return { expectedPointsPerPlay,
    expectedPointsPer100Plays: Math.round(expectedPointsPerPlay * 100),
    expectedValuePaisaPer100Plays: Math.round(expectedPointsPerPlay * 100 *
      POINTS_RULES.paisaPer100Points / 100),
    odds: [
      { prize: `${cfg.pointsSmall} points`, pct: cfg.weightSmall },
      { prize: `${cfg.pointsMedium} points`, pct: cfg.weightMedium },
      { prize: `${cfg.pointsLarge} points`, pct: cfg.weightLarge },
      { prize: "Lucky-draw entry", pct: cfg.weightDrawEntry },
      { prize: "No prize", pct: cfg.weightNone },
    ] };
}

// ---------------------------------------------------------- scratch & draw
/** Nepal calendar date (Asia/Kathmandu, UTC+5:45) — one scratch per day. */
function kathmanduDate(d = new Date()): string {
  return new Date(d.getTime() + (5 * 60 + 45) * 60_000).toISOString().slice(0, 10);
}
async function currentDraw(db: D1Database, cadence?: string) {
  return first<any>(db,
    `SELECT * FROM lucky_draws WHERE status = 'open' AND (ends_at IS NULL OR ends_at > ?)
       AND (? IS NULL OR COALESCE(cadence, 'special') = ?)
     ORDER BY CASE COALESCE(cadence, 'special') WHEN 'weekly' THEN 0 WHEN 'monthly' THEN 1 ELSE 2 END,
       created_at DESC`, nowIso(), cadence ?? null, cadence ?? null).catch(() => null);
}
function mapDraw(d: any, myEntries?: number) {
  return d ? {
    id: d.id, title: d.title, prizeDescription: d.prize_description, status: d.status,
    cadence: d.cadence ?? "special",
    startsAt: d.starts_at, endsAt: d.ends_at, winnerUserId: d.winner_user_id ?? undefined,
    drawnAt: d.drawn_at ?? undefined, sponsorName: d.sponsor_name ?? null,
    prizeValuePaisa: d.prize_value_paisa ?? null, terms: d.terms ?? null,
    maxEntriesPerUser: d.max_entries_per_user ?? null,
    fulfilmentStatus: d.fulfilment_status ?? "not_started",
    fulfilmentNote: d.fulfilment_note ?? null, fulfilledAt: d.fulfilled_at ?? null,
    ...(myEntries != null ? { myEntries } : {}),
  } : null;
}
async function awardPoints(db: D1Database, userId: string, points: number, reason: string, entityId: string) {
  return recordPoints(db, userId, points, reason, "rewards", entityId);
}

app.get("/api/v1/rewards/me", requireKind("customer"), async (c) => {
  const userId = c.get("session")!.userId!;
  const user = await first<any>(c.env.DB, "SELECT points_balance FROM users WHERE id = ?", userId);
  const today = await first<any>(c.env.DB,
    "SELECT * FROM scratch_plays WHERE user_id = ? AND play_date = ?", userId, kathmanduDate()).catch(() => null);
  const draw = await currentDraw(c.env.DB);
  const entries = draw
    ? (await first<any>(c.env.DB, "SELECT COUNT(*) n FROM draw_entries WHERE draw_id=? AND user_id=?", draw.id, userId).catch(() => null))?.n ?? 0
    : 0;
  const active = await activePlus(c.env.DB, userId);
  const cfg = await rewardsConfig(c.env.DB);
  const dropFor = async (cadence: "weekly" | "monthly") => {
    const enabled = cadence === "weekly" ? cfg.weeklyDropEnabled : cfg.monthlyDropEnabled;
    const row = enabled ? await currentDraw(c.env.DB, cadence) : null;
    const mine = row ? (await first<any>(c.env.DB,
      "SELECT COUNT(*) n FROM draw_entries WHERE draw_id=? AND user_id=?", row.id, userId).catch(() => null))?.n ?? 0 : 0;
    return { cadence, enabled,
      title: row?.title ?? (cadence === "weekly" ? cfg.weeklyDropTitle : cfg.monthlyDropTitle),
      prizeDescription: row?.prize_description ??
        (cadence === "weekly" ? cfg.weeklyDropPrize : cfg.monthlyDropPrize),
      draw: row ? mapDraw(row, mine) : null };
  };
  const drops = { weekly: await dropFor("weekly"), monthly: await dropFor("monthly") };
  const balance = user?.points_balance ?? 0;
  const ledgerRows = await all<any>(c.env.DB,
    `SELECT * FROM points_ledger WHERE user_id = ?
     ORDER BY created_at DESC, rowid DESC LIMIT 50`, userId).catch(() => []);
  let running = balance;
  const pointsLedger = ledgerRows.map((r) => {
    const entry = mapPointsEntry(r, running);
    running -= r.delta;
    return entry;
  });
  return c.json({
    pointsBalance: balance,
    pointsSummary: await pointsSummary(c.env.DB, userId, balance),
    pointsLedger,
    scratch: { enabled: cfg.scratchEnabled, playedToday: !!today, today: today ? {
      prizeKind: today.prize_kind, pointsAwarded: today.points_awarded,
      drawEntriesAwarded: today.draw_entries_awarded } : null,
      odds: rewardsEconomics(cfg).odds, terms: cfg.terms,
      note: cfg.scratchEnabled
        ? "One free scratch per day (Nepal time). Prizes are points / lucky-draw entries — vendor-funded prizes appear only with real sponsors."
        : "Scratch is paused by SaveGara right now." },
    wheel: { enabled: cfg.wheelEnabled, freeEntries: cfg.freeWheelEntries,
      plusEntries: cfg.plusWheelEntries, terms: cfg.terms },
    draw: mapDraw(draw, entries), drops,
    plus: { isMember: !!active, expiresAt: active?.expires_at ?? null },
    pointsCatalogue: { ...POINTS_RULES,
      redeemableNowPaisa: Math.floor((user?.points_balance ?? 0) / POINTS_RULES.pointsPer10Npr) * POINTS_RULES.paisaPer100Points,
      how: "100 points = NPR 10 off any deal claim (max 20% of the deal, platform-funded so the vendor is paid in full). Tick 'Use points' when grabbing a deal. Points return automatically if the vendor declines." },
  });
});

app.post("/api/v1/rewards/scratch", requireKind("customer"), async (c) => {
  const userId = c.get("session")!.userId!;
  if (!(await customerEmailVerified(c.env.DB, userId)))
    return emailVerifyRequired(c, "play Scratch & Win");
  const today = kathmanduDate();
  const existing = await first<any>(c.env.DB,
    "SELECT * FROM scratch_plays WHERE user_id = ? AND play_date = ?", userId, today).catch(() => null);
  if (existing)
    return c.json({ error: "already_played", message: "You already scratched today — come back tomorrow (Nepal time).",
      today: { prizeKind: existing.prize_kind, pointsAwarded: existing.points_awarded,
        drawEntriesAwarded: existing.draw_entries_awarded } }, 409);
  const cfg = await rewardsConfig(c.env.DB);
  if (!cfg.scratchEnabled)
    return c.json({ error: "disabled", message: "Scratch is paused by SaveGara right now." }, 409);
  const roll = crypto.getRandomValues(new Uint32Array(1))[0] % 100;
  let prizeKind = "points", points = cfg.pointsSmall, drawEntries = 0, cursor = cfg.weightSmall;
  if (roll >= cursor && roll < (cursor += cfg.weightMedium)) points = cfg.pointsMedium;
  else if (roll >= cursor && roll < (cursor += cfg.weightLarge)) points = cfg.pointsLarge;
  else if (roll >= cursor && roll < (cursor += cfg.weightDrawEntry)) {
    prizeKind = "draw_entry"; points = 0; drawEntries = cfg.scratchDrawEntries;
  } else if (roll >= cursor) { prizeKind = "none"; points = 0; }
  const draw = prizeKind === "draw_entry" ? await currentDraw(c.env.DB) : null;
  if (prizeKind === "draw_entry" && (!draw || drawEntries <= 0)) {
    prizeKind = "points"; points = cfg.pointsMedium; drawEntries = 0;
  }
  if (prizeKind === "points" && cfg.dailyPointsBudget > 0 && points > 0) {
    const spent = await first<any>(c.env.DB,
      "SELECT COALESCE(SUM(points_awarded),0) n FROM scratch_plays WHERE play_date=?", today)
      .catch(() => null);
    if ((spent?.n ?? 0) + points > cfg.dailyPointsBudget) {
      // Budget guard is explicit in Nexus; customer still gets the honest
      // no-prize result rather than an unfunded points promise.
      prizeKind = "none"; points = 0;
    }
  }
  if (prizeKind === "points" && points <= 0) prizeKind = "none";
  const playId = newId("scr"), now = nowIso();
  try {
    await run(c.env.DB,
      `INSERT INTO scratch_plays (id, user_id, play_date, prize_kind, points_awarded, draw_entries_awarded, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`, playId, userId, today, prizeKind, points, drawEntries, now);
  } catch {
    return c.json({ error: "already_played", message: "You already scratched today — come back tomorrow (Nepal time)." }, 409);
  }
  if (points > 0) await awardPoints(c.env.DB, userId, points, "scratch_win", playId);
  if (drawEntries > 0 && draw) {
    const cap = draw.max_entries_per_user ?? cfg.maxEntriesPerUser;
    const mine = await first<any>(c.env.DB,
      "SELECT COUNT(*) n FROM draw_entries WHERE draw_id=? AND user_id=?", draw.id, userId);
    const allowed = Math.max(0, Math.min(drawEntries, cap - (mine?.n ?? 0)));
    for (let i = 0; i < allowed; i++)
      await run(c.env.DB,
        "INSERT INTO draw_entries (id, draw_id, user_id, source, created_at) VALUES (?, ?, ?, 'scratch', ?)",
        newId("ent"), draw.id, userId, now);
    drawEntries = allowed;
    if (!allowed) prizeKind = "none";
    await run(c.env.DB, "UPDATE scratch_plays SET prize_kind=?, draw_entries_awarded=? WHERE id=?",
      prizeKind, drawEntries, playId);
  }
  await activity(c.env.DB, "customer", userId, "scratch_played", "scratch_play", playId,
    prizeKind === "points" ? `Won ${points} points` : prizeKind === "draw_entry" ? "Won a lucky-draw entry" : "No prize today");
  const user = await first<any>(c.env.DB, "SELECT points_balance FROM users WHERE id = ?", userId);
  return c.json({
    ok: true, prizeKind, pointsAwarded: points, drawEntriesAwarded: drawEntries,
    pointsBalance: user?.points_balance ?? 0,
    message: prizeKind === "points" ? `🎉 You won ${points} points!`
      : prizeKind === "draw_entry" ? "🎉 You won a lucky-draw entry!"
      : "Better luck tomorrow — one free scratch every day.",
  }, 201);
});

app.post("/api/v1/rewards/draw/enter", requireKind("customer"), async (c) => {
  const userId = c.get("session")!.userId!;
  if (!(await customerEmailVerified(c.env.DB, userId)))
    return emailVerifyRequired(c, "enter prize draws");
  const input = await body(c, z.object({ drawId: z.string().trim().max(120).optional() }));
  if (isResponse(input)) return input;
  const cfg = await rewardsConfig(c.env.DB);
  if (!cfg.wheelEnabled)
    return c.json({ error: "disabled", message: "Lucky wheel is paused by SaveGara right now." }, 409);
  const draw = input.drawId
    ? await first<any>(c.env.DB, `SELECT * FROM lucky_draws WHERE id=? AND status='open'
        AND (ends_at IS NULL OR ends_at > ?)`, input.drawId, nowIso()).catch(() => null)
    : await currentDraw(c.env.DB);
  if (draw && ((draw.cadence === "weekly" && !cfg.weeklyDropEnabled) ||
      (draw.cadence === "monthly" && !cfg.monthlyDropEnabled)))
    return c.json({ error: "disabled", message: "This drop is paused right now." }, 409);
  if (!draw)
    return c.json({ error: "no_open_draw", message: "No lucky draw is open right now. Scratch daily for points and entries when a draw opens." }, 404);
  const free = await first<any>(c.env.DB,
    "SELECT id FROM draw_entries WHERE draw_id=? AND user_id=? AND source='free'", draw.id, userId);
  const plusEntry = await first<any>(c.env.DB,
    "SELECT id FROM draw_entries WHERE draw_id=? AND user_id=? AND source='plus'", draw.id, userId);
  const plus = await activePlus(c.env.DB, userId);
  if (free && (!plus || plusEntry || cfg.plusWheelEntries <= 0))
    return c.json({ error: "already_entered", message: "Your free wheel entry is already in. Scratch daily for extra entries." }, 409);
  const mineBefore = await first<any>(c.env.DB,
    "SELECT COUNT(*) n FROM draw_entries WHERE draw_id=? AND user_id=?", draw.id, userId);
  const cap = draw.max_entries_per_user ?? cfg.maxEntriesPerUser;
  const wanted = (free ? 0 : cfg.freeWheelEntries) +
    (plus && !plusEntry ? cfg.plusWheelEntries : 0);
  const allowed = Math.max(0, Math.min(wanted, cap - (mineBefore?.n ?? 0)));
  if (!allowed)
    return c.json({ error: "entry_limit", message: `Entry limit reached (${cap} per customer for this draw).` }, 409);
  for (let i = 0; i < allowed; i++)
    await run(c.env.DB,
      "INSERT INTO draw_entries (id, draw_id, user_id, source, created_at) VALUES (?, ?, ?, ?, ?)",
      newId("ent"), draw.id, userId,
      i < (free ? 0 : cfg.freeWheelEntries) ? "free" : "plus", nowIso());
  const mine = await first<any>(c.env.DB,
    "SELECT COUNT(*) n FROM draw_entries WHERE draw_id=? AND user_id=?", draw.id, userId);
  await activity(c.env.DB, "customer", userId, "draw_entered", "lucky_draw", draw.id, draw.title);
  return c.json({ ok: true, entriesAdded: allowed, draw: mapDraw(draw, mine?.n ?? allowed),
    message: `You're in 🎟️ ${allowed} entr${allowed === 1 ? "y" : "ies"} added${plus && cfg.plusWheelEntries ? " (includes Plus bonus)" : ""}. Winner is drawn by Nexus and notified in-app.` }, 201);
});

// Nexus: create draw + draw winner (audited, one winner only)
app.get("/api/v1/nexus/rewards", requireKind("nexus"), async (c) => {
  const cfg = await rewardsConfig(c.env.DB);
  const draws = await all<any>(c.env.DB,
    `SELECT d.*, (SELECT COUNT(*) FROM draw_entries e WHERE e.draw_id=d.id) entries,
            (SELECT name FROM users u WHERE u.id=d.winner_user_id) winner_name
     FROM lucky_draws d ORDER BY d.created_at DESC LIMIT 20`).catch(() => []);
  const scratchToday = await first<any>(c.env.DB,
    "SELECT COUNT(*) n FROM scratch_plays WHERE play_date = ?", kathmanduDate()).catch(() => null);
  const todayStats = await first<any>(c.env.DB,
    `SELECT COUNT(*) plays, COALESCE(SUM(points_awarded),0) points,
       COALESCE(SUM(draw_entries_awarded),0) entries,
       SUM(prize_kind='none') none_count FROM scratch_plays WHERE play_date=?`,
    kathmanduDate()).catch(() => null);
  return c.json({
    config: cfg, economics: rewardsEconomics(cfg),
    draws: draws.map((d) => ({ ...mapDraw(d), entries: d.entries, winnerName: d.winner_name ?? undefined })),
    scratchPlaysToday: scratchToday?.n ?? 0,
    scratchToday: { plays: todayStats?.plays ?? 0, pointsAwarded: todayStats?.points ?? 0,
      drawEntriesAwarded: todayStats?.entries ?? 0, noPrize: todayStats?.none_count ?? 0,
      budgetLeft: cfg.dailyPointsBudget ? Math.max(0, cfg.dailyPointsBudget - (todayStats?.points ?? 0)) : null },
    decisionGuide: [
      "Budget first: expected points cost is shown before you save; set a daily points cap.",
      "Real prizes only with sponsor + prize value + terms + fulfilment owner.",
      "Odds must total 100%. No purchase necessary; entry cap stops farming.",
      "Draw after end time, then mark prize fulfilled with a note.",
    ],
    note: "Draw a winner only after the draw ends. Winner selection is random over real entries and audited; winner is notified in-app, then track fulfilment here.",
  });
});


app.put("/api/v1/nexus/rewards/config", requireKind("nexus"), async (c) => {
  const rawInput = await body(c, rewardsConfigSchema); if (isResponse(rawInput)) return rawInput;
  const input = rewardsConfigSchema.parse(rawInput);
  await saveSiteSetting(c.env.DB, "rewards_config", input, c.get("session")!.nexusUserId!);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "rewards_config_updated",
    "site_settings", "rewards_config", null, JSON.stringify(rewardsEconomics(input)));
  return c.json({ ok: true, config: input, economics: rewardsEconomics(input),
    message: "Scratch & wheel controls saved — customer odds/entries use them immediately." });
});
app.post("/api/v1/nexus/draws", requireKind("nexus"), async (c) => {
  const cfg = await rewardsConfig(c.env.DB);
  const input = await body(c, z.object({
    title: z.string().trim().min(3).max(160),
    prizeDescription: z.string().trim().min(3).max(500),
    endsAt: z.string().datetime().optional(),
    startsAt: z.string().datetime().optional(),
    sponsorName: z.string().trim().max(160).optional(),
    prizeValuePaisa: z.number().int().min(0).max(10000000000).optional(),
    terms: z.string().trim().max(2000).optional(),
    maxEntriesPerUser: z.number().int().min(1).max(10000).optional(),
    cadence: z.enum(["weekly", "monthly", "special"]).default("special"),
  }));
  if (isResponse(input)) return input;
  const id = newId("draw"), now = nowIso();
  await run(c.env.DB,
    `INSERT INTO lucky_draws (id, title, prize_description, status, starts_at, ends_at,
       sponsor_name, prize_value_paisa, terms, max_entries_per_user, cadence, created_at)
     VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, input.title, input.prizeDescription, input.startsAt ?? now, input.endsAt ?? null,
    input.sponsorName ?? cfg.sponsorName ?? null,
    input.prizeValuePaisa ?? cfg.prizeBudgetPaisa ?? null,
    input.terms ?? cfg.terms, input.maxEntriesPerUser ?? cfg.maxEntriesPerUser, input.cadence, now);
  await activity(c.env.DB, "nexus", c.get("session")!.nexusUserId!, "draw_created", "lucky_draw", id, input.title);
  const created = await first<any>(c.env.DB, "SELECT * FROM lucky_draws WHERE id=?", id);
  return c.json({ ok: true, draw: mapDraw(created) }, 201);
});


app.patch("/api/v1/nexus/draws/:id", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    status: z.enum(["open", "closed"]).optional(),
    fulfilmentStatus: z.enum(["not_started", "contacted", "fulfilled", "unclaimed", "cancelled"]).optional(),
    fulfilmentNote: z.string().trim().max(1000).optional(),
  }));
  if (isResponse(input)) return input;
  const draw = await first<any>(c.env.DB, "SELECT * FROM lucky_draws WHERE id=?", c.req.param("id")).catch(() => null);
  if (!draw) return c.json({ error: "not_found" }, 404);
  if (draw.status === "drawn" && input.status)
    return c.json({ error: "conflict", message: "Drawn draws cannot reopen/close" }, 409);
  await run(c.env.DB, `UPDATE lucky_draws SET status=?, fulfilment_status=?,
      fulfilment_note=?, fulfilled_at=? WHERE id=?`,
    input.status ?? draw.status, input.fulfilmentStatus ?? draw.fulfilment_status ?? "not_started",
    input.fulfilmentNote ?? draw.fulfilment_note,
    input.fulfilmentStatus === "fulfilled" ? nowIso() : draw.fulfilled_at, draw.id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "draw_updated", "lucky_draw", draw.id,
    null, input.fulfilmentNote ?? input.status ?? input.fulfilmentStatus ?? null);
  const updated = await first<any>(c.env.DB, "SELECT * FROM lucky_draws WHERE id=?", draw.id);
  return c.json({ ok: true, draw: mapDraw(updated) });
});
app.post("/api/v1/nexus/draws/:id/draw-winner", requireKind("nexus"), async (c) => {
  const s = c.get("session")!;
  const draw = await first<any>(c.env.DB, "SELECT * FROM lucky_draws WHERE id = ?", c.req.param("id")).catch(() => null);
  if (!draw) return c.json({ error: "not_found", message: "Draw not found" }, 404);
  if (draw.status === "drawn" || draw.winner_entry_id)
    return c.json({ error: "conflict", message: "Winner already drawn for this draw" }, 409);
  const entries = await all<any>(c.env.DB,
    "SELECT e.id, e.user_id, u.name FROM draw_entries e JOIN users u ON u.id = e.user_id WHERE e.draw_id = ?", draw.id);
  if (!entries.length)
    return c.json({ error: "no_entries", message: "No entries yet — nobody to draw" }, 409);
  const pick = entries[crypto.getRandomValues(new Uint32Array(1))[0] % entries.length];
  const now = nowIso();
  await run(c.env.DB,
    "UPDATE lucky_draws SET status='drawn', fulfilment_status='contacted', winner_entry_id=?, winner_user_id=?, drawn_at=?, drawn_by=? WHERE id=? AND winner_entry_id IS NULL",
    pick.id, pick.user_id, now, s.nexusUserId, draw.id);
  await notify(c.env.DB, "customer", pick.user_id, "draw_won", "🎉 You won the lucky draw!",
    `${draw.title} — ${draw.prize_description}. SaveGara will contact you to arrange your prize.`,
    "lucky_draw", draw.id);
  await run(c.env.DB,
    `INSERT INTO audit_log (id, actor_kind, actor_id, action, entity_kind, entity_id, vendor_id, vendor_visible, created_at)
     VALUES (?, 'nexus', ?, 'draw_winner', 'lucky_draw', ?, NULL, 0, ?)`,
    newId("aud"), s.nexusUserId, draw.id, now);
  await activity(c.env.DB, "nexus", s.nexusUserId!, "draw_winner", "lucky_draw", draw.id,
    `Winner drawn from ${entries.length} entries`);
  return c.json({ ok: true, entries: entries.length,
    winner: { userId: pick.user_id, name: pick.name, entryId: pick.id },
    message: "Winner drawn and notified in-app. Arrange the real prize with the winner." });
});

// ---------------------------------------------------------- Ask SaveGara chat
// Rule-based live guide (no AI model in production yet): answers only from
// live deals / the signed-in customer's wallet, Plus and rewards. It never
// invents deals, prices or prizes. English + Roman Nepali keywords.
const CHAT_QUICK = ["Cheapest deals", "Deals under NPR 3,500", "30% off deals",
  "Spa deals in Thamel", "How do I claim?", "My wallet / code", "Talk to a person"];
function chatDealCard(r: any) {
  const d = mapDeal(r);
  return { id: d.id, title: d.title, vendorName: d.vendorName, area: d.area, city: d.city,
    normalPricePaisa: d.normalPricePaisa, dealPricePaisa: d.dealPricePaisa,
    discountPct: d.discountPct, category: d.category, categoryName: d.categoryName,
    quantityLeft: d.quantityLeft, paymentMode: d.paymentMode, photoUrl: d.photoUrl,
    bookable: d.bookable, expiresAt: d.expiresAt,
    feeModel: d.feeModel, bookingFeePaisa: d.bookingFeePaisa };
}
async function liveDeals(db: D1Database, where = "", params: unknown[] = [], order = "d.quantity_claimed DESC, d.created_at DESC", limit = 3) {
  return all<any>(db,
    `${DEAL_SELECT} WHERE d.status='live' AND v.status='active' AND d.deleted_at IS NULL
     AND (d.expires_at IS NULL OR d.expires_at > ?) ${where} ORDER BY ${order} LIMIT ?`,
    nowIso(), ...params, limit);
}


/** Exact chatbot deal search: EVERY parsed filter is a hard SQL filter.
 *  No match means an honest "no match", never unrelated deals (Silver,
 *  28 Dec 2026: price questions used to return everything). */
async function chatExactSearch(db: D1Database, q: ChatDealQuery) {
  const where: string[] = []; const params: unknown[] = [];
  if (q.priceMaxPaisa != null) {
    where.push(`d.deal_price_paisa ${q.priceMaxStrict ? "<" : "<="} ?`);
    params.push(q.priceMaxPaisa);
  }
  if (q.priceMinPaisa != null) {
    where.push(`d.deal_price_paisa ${q.priceMinStrict ? ">" : ">="} ?`);
    params.push(q.priceMinPaisa);
  }
  const discountExpr =
    "(CASE WHEN d.normal_price_paisa > 0 THEN (1.0 - CAST(d.deal_price_paisa AS REAL)/d.normal_price_paisa)*100 ELSE 0 END)";
  if (q.discountMinPct != null) {
    where.push(`${discountExpr} ${q.discountMinStrict ? ">" : ">="} ?`);
    params.push(q.discountMinPct);
  }
  if (q.discountMaxPct != null) {
    where.push(`${discountExpr} <= ?`); params.push(q.discountMaxPct);
  }
  if (q.ratingMin != null) {
    where.push(`COALESCE((SELECT AVG(rating) FROM reviews r WHERE r.deal_id=d.id AND r.status='published'),0) >= ?`);
    params.push(q.ratingMin);
  }
  if (q.categorySlugs.length) {
    const ph = q.categorySlugs.map(() => "?").join(",");
    where.push(`(EXISTS (SELECT 1 FROM categories cc WHERE cc.id=d.category_id AND cc.slug IN (${ph}))
      OR EXISTS (SELECT 1 FROM deal_categories dc JOIN categories cc ON cc.id=dc.category_id
        LEFT JOIN categories pc ON pc.id=cc.parent_id
        WHERE dc.deal_id=d.id AND (cc.slug IN (${ph}) OR pc.slug IN (${ph}))))`);
    params.push(...q.categorySlugs, ...q.categorySlugs, ...q.categorySlugs);
  }
  for (const area of q.areas) {
    const like = `%${area}%`;
    where.push(`EXISTS (SELECT 1 FROM vendor_branches bb WHERE bb.vendor_id=d.vendor_id
      AND (d.branch_ids_json IS NULL OR instr(d.branch_ids_json, bb.id) > 0)
      AND (bb.area LIKE ? OR bb.city LIKE ? OR bb.tole LIKE ? OR
           bb.municipality LIKE ? OR bb.address LIKE ?))`);
    params.push(like, like, like, like, like);
  }
  if (q.keywords.length) {
    where.push(`(${q.keywords.map(() =>
      "(d.title LIKE ? OR d.description LIKE ? OR v.business_name LIKE ? OR EXISTS " +
      "(SELECT 1 FROM deal_categories dc JOIN categories cc ON cc.id=dc.category_id " +
      "WHERE dc.deal_id=d.id AND (cc.slug LIKE ? OR cc.name LIKE ?)))").join(" AND ")})`);
    for (const k of q.keywords) params.push(...Array(5).fill(`%${k}%`));
  }
  if (q.bookableOnly) where.push("d.bookable = 1");
  const slotExists = (extra: string, extraParams: unknown[]) => {
    where.push(`EXISTS (SELECT 1 FROM deal_slots ds WHERE ds.deal_id=d.id
      AND ds.booked < ds.capacity ${extra})`);
    params.push(...extraParams);
  };
  if (q.bookableOnly && (q.slotDate || q.slotFromTime || q.slotToTime)) {
    let extra = ""; const ep: unknown[] = [];
    if (q.slotDate) { extra += " AND ds.slot_date = ?"; ep.push(q.slotDate); }
    else extra += " AND ds.slot_date >= date('now', '+5 hours', '+45 minutes')";
    if (q.slotFromTime) { extra += " AND ds.starts_at >= ?"; ep.push(q.slotFromTime); }
    if (q.slotToTime) { extra += " AND ds.starts_at < ?"; ep.push(q.slotToTime); }
    slotExists(extra, ep);
  } else if (q.slotDate) {
    // "deals today/tomorrow": a slot that day, or the deal ends that day.
    where.push(`(EXISTS (SELECT 1 FROM deal_slots ds WHERE ds.deal_id=d.id
        AND ds.slot_date = ? AND ds.booked < ds.capacity)
      OR date(d.expires_at) = ?)`);
    params.push(q.slotDate, q.slotDate);
  }
  if (q.minQuantityLeft)
    { where.push("COALESCE(d.quantity_total,0) - d.quantity_claimed >= ?");
      params.push(q.minQuantityLeft); }
  if (q.paymentMode) { where.push("d.payment_mode = ?"); params.push(q.paymentMode); }
  if (q.deliveryOnly) where.push("d.delivery_mode IN ('delivery','both')");
  if (q.plusOnly) where.push("(d.plus_member_only = 1 OR d.member_price_paisa IS NOT NULL)");
  if (q.flashOnly) where.push("d.deal_type = 'flash_sale'");
  if (q.endingWithinHours) {
    where.push("d.expires_at IS NOT NULL AND d.expires_at <= ?");
    params.push(new Date(Date.now() + q.endingWithinHours * 3600_000).toISOString());
  }
  const order = {
    price_low: "d.deal_price_paisa ASC, d.created_at DESC",
    price_high: "d.deal_price_paisa DESC, d.created_at DESC",
    discount: `${discountExpr} DESC, d.deal_price_paisa ASC`,
    ending: "(d.expires_at IS NULL) ASC, d.expires_at ASC",
    rating: "(review_count > 0) DESC, rating DESC, review_count DESC",
    trending: "d.quantity_claimed DESC, d.created_at DESC",
  }[q.sort];
  const whereSql = where.length ? `AND ${where.join(" AND ")}` : "";
  const rows = await liveDeals(db, whereSql, params, order, 5);
  const totalRow = await first<any>(db,
    `SELECT COUNT(DISTINCT d.id) n FROM deals d JOIN vendors v ON v.id=d.vendor_id
     WHERE d.status='live' AND v.status='active' AND d.deleted_at IS NULL
       AND (d.expires_at IS NULL OR d.expires_at > ?) ${whereSql}`,
    nowIso(), ...params).catch(() => null);
  return { rows, total: totalRow?.n ?? rows.length };
}

app.post("/api/v1/chat", async (c) => {
  const input = await body(c, z.object({ message: z.string().trim().min(1).max(500) }));
  if (isResponse(input)) return input;
  // Nepali voice arrives in Devanagari; map the everyday words to the same
  // Roman keywords English/Roman-Nepali questions use, so one rule set
  // answers both languages (mixed "spa deal छ?" included).
  const DEVANAGARI_WORDS: Record<string, string> = {
    "सस्तो": "sasto", "डिल": "deal", "डिल्स": "deals", "अफर": "offer",
    "स्पा": "spa", "मसाज": "massage", "खाना": "food", "रेस्टुरेन्ट": "restaurant",
    "दाँत": "dental", "दात": "dental", "कसरी": "kasari", "कति": "kati",
    "छ": "chha", "चाहियो": "chahiyo", "मान्छे": "manche", "सहयोग": "help",
    "समस्या": "problem", "कोड": "code", "दाबी": "claim", "प्लस": "plus",
    "पोइन्ट": "points", "प्वाइन्ट": "points", "स्क्र्याच": "scratch",
    "फिर्ता": "refund", "पैसा": "payment", "भुक्तानी": "payment",
    "लगइन": "login", "खाता": "account", "विक्रेता": "vendor", "बेच्ने": "sell",
    "आज": "aaja", "अहिले": "ahile", "मेरो": "mero", "वालेट": "wallet",
    "चिपेस्ट": "cheapest", "सबैभन्दा": "sabai bhanda", "नजिक": "near",
    "ठमेल": "thamel", "काठमाडौं": "kathmandu", "पोखरा": "pokhara",
    "अस्वीकार": "refused", "बन्द": "closed", "चलेन": "not working",
    "आएन": "aayena", "दुईपटक": "twice", "काटियो": "charged",
    "भन्दा": "bhanda", "कम": "kam", "बढी": "badi", "माथि": "mathi",
    "तल": "tala", "सम्म": "samma", "देखि": "dekhi", "छुट": "chhut",
    "प्रतिशत": "pratishat", "रुपैयाँ": "rupaiya", "रुपैया": "rupaiya",
    "हजार": "hajar", "लाख": "lakh", "भोलि": "bholi", "बिहान": "bihana",
    "बेलुका": "beluka", "बजे": "baje", "पछि": "pachhi", "होटल": "hotel",
    "सैलुन": "salon", "जिम": "gym", "फिल्म": "movie", "लुगा": "clothes",
    "जुत्ता": "shoes", "मोबाइल": "mobile", "कोठा": "room", "यात्रा": "travel",
    "शिक्षा": "education", "विद्यालय": "school", "किराना": "grocery",
    "बुकिङ": "booking", "स्लट": "slot", "जना": "jana", "ठमेलमा": "thamel",
    "पोखरामा": "pokhara", "पाटन": "patan", "भक्तपुर": "bhaktapur",
    "बौद्ध": "boudha", "कलंकी": "kalanki", "बलाजु": "balaju",
  };
  let msg = input.message.toLowerCase();
  for (const [dev, roman] of Object.entries(DEVANAGARI_WORDS))
    msg = msg.split(dev).join(` ${roman} `);
  const has = (...words: string[]) => words.some((w) => msg.includes(w));
  const session = c.get("session");
  const userId = session?.kind === "customer" ? session.userId : undefined;
  const reply = (text: string, deals: any[] = [], extra: Record<string, unknown> = {}) =>
    c.json({ reply: text, deals, quickPrompts: CHAT_QUICK, source: "live-guide",
      resolved: true, needsHuman: false, ...extra });
  const npr = (p: number) => `NPR ${Math.round(p / 100).toLocaleString("en-IN")}`;

  if ((has("talk to a person", "human") ||
        (has("manche") && !/\d/.test(msg) && !has("deal", "offer"))) &&
      !has("refund", "refused", "dishonour", "charged", "payment", "code", "login", "otp"))
    return reply("I can usually solve it here first. Tell me exactly what happened — deal/vendor, claim code if you have one, and what went wrong.",
      [], { resolved: false, needsHuman: false, intent: "needs_detail",
        suggestedAction: "describe_issue" });
  if (has("refused", "dishonour", "charged twice", "money deducted", "payment failed",
      "code not working", "code not accepted", "vendor closed", "shop closed",
      "booking missing", "cannot login", "can't login", "account locked",
      "not working", "error aayo"))
    return reply("I can't fix that from here — a person needs to look at your account/claim. Email or call us below, or open a ticket if you are signed in; add your claim code if you have one.",
      [], { resolved: false, needsHuman: true, intent: "genuine_problem",
        suggestedAction: "contact_human" });
  if (has("wallet", "my code", "mero code", "claim code", "entitled", "booked")) {
    if (!userId) return reply("Sign in first (Profile tab), then your codes live in Wallet. Grab a deal and the code appears there instantly — show it at the venue.");
    const claims = await all<any>(c.env.DB,
      `SELECT cl.*, d.title AS deal_title, v.business_name AS vendor_name FROM claims cl
       JOIN deals d ON d.id=cl.deal_id JOIN vendors v ON v.id=cl.vendor_id
       WHERE cl.user_id=? AND cl.status IN ('issued','pending_acceptance') ORDER BY cl.created_at DESC LIMIT 5`, userId);
    if (!claims.length) return reply("Your Wallet has no active claims yet. Grab any deal — pay-at-venue deals need only your free account — and your code appears in Wallet.");
    const lines = claims.map((cl) => `• ${cl.deal_title} (${cl.vendor_name}) — code ${cl.claim_code}, ${cl.status === "issued" ? "accepted, you're entitled" : "waiting vendor acceptance"}, balance due ${npr(cl.balance_due_paisa)}`);
    return reply(`Your active claims:\n${lines.join("\n")}\nShow the code at the venue; the vendor redeems it in their portal.`);
  }

  // Exact deal search: any hard filter (price less/more/between, discount %,
  // category, area, slots, payment, rating…) is applied in SQL and only
  // exact matches come back. This runs before generic info answers so
  // "pay-at-venue spa under 3500 in Thamel" searches instead of lecturing.
  {
    const areaRows = await all<any>(c.env.DB,
      `SELECT DISTINCT area, city, tole, municipality FROM vendor_branches
       WHERE area IS NOT NULL OR tole IS NOT NULL LIMIT 200`).catch(() => []);
    const knownAreas = areaRows.flatMap((r: any) =>
      [r.area, r.city, r.tole, r.municipality]).filter(Boolean);
    const query = parseChatDealQuery(msg, { knownAreas });
    const hardFilter = query.priceMinPaisa != null || query.priceMaxPaisa != null ||
      query.discountMinPct != null || query.discountMaxPct != null ||
      query.ratingMin != null || query.categorySlugs.length > 0 ||
      query.areas.length > 0 || query.bookableOnly || query.slotDate ||
      query.minQuantityLeft || query.paymentMode || query.deliveryOnly ||
      query.plusOnly || query.flashOnly || query.endingWithinHours;
    const wantsList = has("show", "list", "find", "search", "cheapest", "sasto",
      "ending soon", "last minute", "biggest discount", "top rated") &&
      has("deal", "offer", "sasto", "cheapest", "discount", "rated");
    if (query.contradiction)
      return reply(query.contradiction, [],
        { intent: "contradictory_filters", exact: true, filters: query.labels });
    if (hardFilter || wantsList) {
      const texts = await siteTexts(c.env.DB);
      const { rows, total } = await chatExactSearch(c.env.DB, query);
      const filterText = query.labels.length ? query.labels.join(" · ")
        : query.keywords.length ? `“${query.keywords.join(" ")}”` : "all live deals";
      if (!rows.length)
        return reply(fillTemplate(texts["chat.noMatch"], { filters: filterText }), [],
          { intent: "deal_search", exact: true, filters: query.labels,
            totalMatches: 0,
            quickPrompts: ["Cheapest deals", "Deals under NPR 5,000",
              "30% off deals", "Talk to a person"] });
      const lines = rows.map((r: any) => {
        const d = mapDeal(r);
        const shown = d.feeModel === "booking_fee" ? d.dealPricePaisa + (d.bookingFeePaisa ?? 0) : d.dealPricePaisa;
        return `• ${d.title} (${d.vendorName}${d.area ? `, ${d.area}` : ""}) — ` +
          `${npr(shown)}${d.discountPct ? ` (${d.discountPct}% off, was ${npr(d.normalPricePaisa)})` : ""}` +
          `, ${d.quantityLeft} left`;
      });
      const head = fillTemplate(texts["chat.matchCount"],
        { count: total, filters: filterText });
      return reply(`${head}\n${lines.join("\n")}` +
        (total > rows.length ? `\nShowing first ${rows.length} — add a filter to narrow it.` : "") +
        "\nTap a deal to view & grab.",
        rows.map(chatDealCard),
        { intent: "deal_search", exact: true, filters: query.labels,
          totalMatches: total });
    }
  }
  if (has("plus", "membership", "subscribe", "kati parcha member")) {
    const prices = await plusPrices(c.env.DB);
    let status = "";
    if (userId) {
      const active = await activePlus(c.env.DB, userId);
      status = active ? ` You are a member until ${String(active.expires_at).slice(0, 10)} 🎉` : " You are not a member yet.";
    }
    return reply(`SaveGara Plus is ${npr(prices.monthlyPaisa)}/month or ${npr(prices.yearlyPaisa)}/year — early access, member-only deals, member prices and a show-&-save card.${status} Normal deals never need a subscription. Join in Rewards: pay by eSewa/Khalti/FonePay/bank, submit the transaction ID, Nexus verifies and activates (no auto-charge).`);
  }
  if (has("scratch", "lucky", "draw", "prize", "points", "reward")) {
    let mine = "";
    if (userId) {
      const u = await first<any>(c.env.DB, "SELECT points_balance FROM users WHERE id=?", userId);
      const today = await first<any>(c.env.DB,
        "SELECT id FROM scratch_plays WHERE user_id=? AND play_date=?", userId, kathmanduDate()).catch(() => null);
      mine = ` You have ${u?.points_balance ?? 0} points${today ? " and already scratched today" : " and today's scratch is waiting"}.`;
    }
    const draw = await currentDraw(c.env.DB);
    return reply(`Scratch & Win is free once a day in Rewards — win points or a lucky-draw entry.${mine} ${draw ? `Open draw: “${draw.title}” (${draw.prize_description}). Enter free in Rewards.` : "No lucky draw is open right now; scratch still earns points."} Prizes are only real when sponsors are live — no fake prizes.`);
  }
  if (has("how do i claim", "kasari", "how to", "grab", "book garne", "claim garne"))
    return reply("Kasari claim garne: 1) Tap a deal, pick a time slot if shown. 2) Grab deal — create a free account (Nepal 98… or +46…). 3) Your code appears in Wallet instantly; quantity left goes down and the vendor is notified in real time. 4) Show the code at the venue and pay the balance there (pay-at-venue), or your token/prepay is held by SaveGara and released to the vendor only when they redeem your code.");
  if (has("vendor", "sell", "business", "list my", "join as"))
    return reply("Vendors: open Vendor Portal (/vendor), register, tick the contract sections, and Nexus approves you. Then publish offers with photo, prices, quantity, terms and redemption method. Pay-at-venue deals carry no commission; token/prepay money passes through SaveGara first and is released on redemption — nobody chases commission afterwards.");
  if (has("refund", "guarantee", "dishonour", "cancel", "no-show", "no show"))
    return reply("Purchase Guarantee: if a vendor dishonours your deal, SaveGara refunds your token or rebooks you free. Cancel rules are on each deal. If that has happened to you, email or call us below, or open a ticket if you are signed in — add your claim code and what the vendor said.",
      [], { resolved: false, needsHuman: true, intent: "guarantee",
        suggestedAction: "contact_human" });
  if (has("otp", "verify", "verification", "sms", "code aayena"))
    return reply("Mobile OTP: pay-at-venue deals can be claimed with just your free account. Token/prepay deals need a verified mobile — the SMS provider is not connected yet, so those claims open once it is. We never ask for your password or OTP in chat.");
  if (has("pay", "esewa", "khalti", "fonepay", "payment", "token"))
    return reply("Payment: pay-at-venue = pay the venue, no commission. Token/full-prepay = money passes through SaveGara first (eSewa/Khalti/FonePay/bank transaction ID, verified by Nexus), vendor is paid after redeeming your code. Automatic checkout starts after merchant approval — until then verification is manual and honest.");
  if (has("delivery", "pathao", "indrive", "rider"))
    return reply("Delivery deals show a partner (Pathao/inDrive/business rider) and fee estimate on the deal when the vendor offers it. Most spa/dental/stay deals are visit-only — check “How to redeem” on the deal.");
  // Keyword-only search: exact title/vendor/category match, no padding
  // with unrelated deals when nothing matches.
  {
    const query = parseChatDealQuery(msg);
    if (query.keywords.length) {
      const texts = await siteTexts(c.env.DB);
      const { rows, total } = await chatExactSearch(c.env.DB, query);
      if (rows.length)
        return reply(`${fillTemplate(texts["chat.matchCount"],
            { count: total, filters: `“${query.keywords.join(" ")}”` })}\n` +
          rows.map((r: any) => `• ${r.title} — ${npr(r.deal_price_paisa)}`).join("\n") +
          "\nTap a deal to view & grab.",
          rows.map(chatDealCard),
          { intent: "deal_search", exact: true, filters: query.labels, totalMatches: total });
      return reply(fillTemplate(texts["chat.noMatch"],
          { filters: `“${input.message}”` }), [],
        { intent: "deal_search", exact: true, filters: [], totalMatches: 0,
          quickPrompts: ["Cheapest deals", "Deals under NPR 5,000",
            "Spa deals in Thamel", "Talk to a person"] });
    }
  }
  const rows = await liveDeals(c.env.DB);
  return reply(rows.length
    ? `Namaste! I answer from live SaveGara data. Ahile live: ${rows.map((r) => `${r.title} ${npr(r.deal_price_paisa)}`).join(" · ")}. Ask me “cheapest”, “kasari claim garne”, “Plus kati?” or tap a deal.`
    : "Namaste! No deals are live yet — real vendors are onboarding. Ask me about Plus, Scratch & Win, or how claiming works.", rows.map(chatDealCard));
});

app.post("/api/v1/chat/escalate", async (c) => {
  const input = await body(c, z.object({
    message: z.string().trim().min(3).max(2000),
    transcript: z.string().max(8000).optional(),
    attemptedResolution: z.boolean().optional(),
    stillNeedsHuman: z.boolean().optional(),
    category: z.enum(SUPPORT_CATEGORIES).optional(),
    claimCode: z.string().trim().max(80).optional(),
    contactName: z.string().trim().max(120).optional(),
    contactPhone: z.string().trim().max(32).optional(),
    contactEmail: z.string().trim().email().max(160).optional(),
    contactConsent: z.boolean().optional(),
  }));
  if (isResponse(input)) return input;
  const session = c.get("session");
  const detail = [input.message,
    input.claimCode ? `Claim code: ${input.claimCode}` : ""].filter(Boolean).join("\n");
  const assessment = assessChatEscalation(detail, input.transcript ?? "");
  if (input.attemptedResolution === false || input.stillNeedsHuman === false)
    return c.json({ ok: false, error: "resolve_first", ticketCreated: false,
      assessment, message: "Ask SaveGara first and confirm it did not solve the issue. No ticket was created." }, 422);
  if (!assessment.ok)
    return c.json({ ok: false, error: assessment.code, ticketCreated: false,
      assessment, message: assessment.guidance }, 422);

  // Tickets are for registered customers only. Everyone else gets the
  // email/call route from the company profile — no guest tickets.
  if (session?.kind !== "customer" || !session.userId) {
    const company = publicCompanyProfile(await companyProfile(c.env.DB));
    return c.json({ ok: false, error: "registered_customers_only",
      ticketCreated: false,
      supportEmail: company.supportEmail || null,
      supportPhone: company.supportPhone || company.whatsapp || null,
      message: "Tickets are for registered customers. Sign in to open one, or email/call us and we will help." }, 401);
  }
  if (!(await customerEmailVerified(c.env.DB, session.userId)))
    return c.json({ ok: false, error: "email_verification_required", ticketCreated: false,
      message: "Verify your email first to open a support ticket. Open the link we emailed you, or resend it from your profile." }, 403);
  const account = await first<any>(c.env.DB,
    "SELECT name,mobile,email FROM users WHERE id=?", session.userId).catch(() => null);
  const contactName = account?.name ?? null;
  const contactPhone = account?.mobile ?? null;
  const contactEmail = account?.email ?? null;

  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const ownerWhere = { sql: "user_id=?", value: session.userId };
  const recent = await all<any>(c.env.DB,
    `SELECT id,subject,body,status,created_at FROM support_tickets
     WHERE deleted_at IS NULL AND source='chatbot' AND ${ownerWhere.sql}
       AND created_at>=? ORDER BY created_at DESC LIMIT 10`,
    ownerWhere.value, since).catch(() => []);
  const normalized = normalizedTicketText(detail);
  const duplicate = recent.find((t) =>
    ["open", "in_progress"].includes(t.status) &&
    normalizedTicketText(`${t.subject} ${t.body ?? ""}`).includes(normalized.slice(0, 120)));
  if (duplicate)
    return c.json({ ok: true, ticketCreated: false, duplicate: true,
      ticketId: duplicate.id, assessment,
      message: "This is already with Nexus — no duplicate ticket created. We will reply in-app or contact you on the number/email provided." });
  const openRecent = recent.filter((t) => ["open", "in_progress"].includes(t.status));
  if (openRecent.length >= 3)
    return c.json({ ok: false, error: "ticket_rate_limit", ticketCreated: false,
      assessment, openTicketIds: openRecent.map((t) => t.id),
      message: "You already have 3 open Ask SaveGara tickets from the last 24 hours, so no new ticket was created. Nexus will work those first; add the new detail when they reply or phone you." }, 429);

  let claimId: string | null = null;
  if (input.claimCode) {
    const claim = await first<any>(c.env.DB,
      "SELECT id FROM claims WHERE claim_code=? AND user_id=?",
      input.claimCode, session.userId).catch(() => null);
    claimId = claim?.id ?? null;
  }
  const created = await createSupportTicket(c.env.DB, {
    userId: session.userId,
    vendorId: null,
    claimId, source: "chatbot", subject: input.message.slice(0, 120), body: detail,
    transcript: input.transcript ?? null, category: input.category,
    contactName, contactPhone, contactEmail,
    spamScore: assessment.score, spamFlags: assessment.flags });
  const id = created.id;
  await notify(c.env.DB, "nexus", "nexus", "support_ticket", "New genuine support ticket (Ask SaveGara)",
    input.message.slice(0, 200), "support_ticket", id);
  await activity(c.env.DB, "customer", session.userId, "support_escalated", "support_ticket", id, "Chatbot escalation after self-service attempt");
  return c.json({ ok: true, ticketCreated: true, duplicate: false, ticketId: id,
    assessment, assignedName: created.assignedName, dueAt: created.dueAt,
    message: `Ticket created for Nexus${created.assignedName ? ` and assigned to ${created.assignedName}` : ""}. We reply in-app${contactPhone ? ` or phone ${contactPhone}` : contactEmail ? ` or email ${contactEmail}` : ""}.` }, 201);
});



// Explicit customer/vendor support: Ask SaveGara escalation, account help,
// booking/payment/vendor problems. Auto-triage + least-loaded assignment.
app.post("/api/v1/support/tickets", async (c) => {
  const session = c.get("session");
  if (!session || !["customer", "vendor"].includes(session.kind))
    return c.json({ error: "unauthorized", message: "Sign in to contact support" }, 401);
  if (session.kind === "customer" &&
      !(await customerEmailVerified(c.env.DB, session.userId!)))
    return emailVerifyRequired(c, "open a support ticket");
  if (session.kind === "vendor") {
    const v = await first<any>(c.env.DB,
      "SELECT email_verified_at FROM vendors WHERE id=?", session.vendorId).catch(() => null);
    if (v && v.email_verified_at === null)
      return emailVerifyRequired(c, "open a support ticket");
  }
  const input = await body(c, z.object({
    subject: z.string().trim().min(3).max(160),
    body: z.string().trim().min(3).max(4000),
    category: z.enum(SUPPORT_CATEGORIES).optional(),
    claimId: z.string().trim().max(80).optional(),
  }));
  if (isResponse(input)) return input;
  let claim: any = null;
  if (input.claimId) {
    claim = await first<any>(c.env.DB, "SELECT id,vendor_id FROM claims WHERE id=? AND (user_id=? OR vendor_id=?)",
      input.claimId, session.userId ?? "", session.vendorId ?? "");
    if (!claim) return c.json({ error: "not_found", message: "Claim not found for your account" }, 404);
  }
  const assessment = assessChatEscalation(`${input.subject}. ${input.body}`);
  if (!assessment.ok)
    return c.json({ ok: false, error: assessment.code, ticketCreated: false,
      assessment, message: assessment.guidance }, 422);
  const ownerSql = session.kind === "customer" ? "user_id=?" : "vendor_id=?";
  const ownerId = session.kind === "customer" ? session.userId : session.vendorId;
  const recent = await all<any>(c.env.DB,
    `SELECT id,subject,body,status FROM support_tickets
     WHERE deleted_at IS NULL AND ${ownerSql} AND created_at>=?
     ORDER BY created_at DESC LIMIT 10`, ownerId,
    new Date(Date.now() - 24 * 3600_000).toISOString()).catch(() => []);
  const normalized = normalizedTicketText(`${input.subject} ${input.body}`);
  const duplicate = recent.find((t) => ["open", "in_progress"].includes(t.status) &&
    normalizedTicketText(`${t.subject} ${t.body ?? ""}`).includes(normalized.slice(0, 120)));
  if (duplicate)
    return c.json({ ok: true, ticketCreated: false, duplicate: true,
      ticket: { id: duplicate.id },
      message: "This is already with Nexus — no duplicate ticket created." });
  if (recent.filter((t) => ["open", "in_progress"].includes(t.status)).length >= 5)
    return c.json({ ok: false, error: "ticket_rate_limit", ticketCreated: false,
      message: "You already have 5 open support tickets from the last 24 hours. Nexus will work those first." }, 429);
  const contact = session.kind === "customer"
    ? await first<any>(c.env.DB, "SELECT name,mobile,email FROM users WHERE id=?", session.userId).catch(() => null)
    : await first<any>(c.env.DB,
        "SELECT owner_name AS name,mobile,email FROM vendors WHERE id=?", session.vendorId).catch(() => null);
  const created = await createSupportTicket(c.env.DB, {
    userId: session.kind === "customer" ? session.userId : null,
    vendorId: session.kind === "vendor" ? session.vendorId : null,
    claimId: claim?.id ?? null, source: "in_app", subject: input.subject,
    body: input.body, category: input.category,
    contactName: contact?.name ?? null, contactPhone: contact?.mobile ?? null,
    contactEmail: contact?.email ?? null,
    spamScore: assessment.score, spamFlags: assessment.flags });
  const company = publicCompanyProfile(await companyProfile(c.env.DB));
  await notify(c.env.DB, "nexus", "nexus", "support_ticket", "New support ticket",
    `${created.category} / ${created.priority}: ${input.subject}`, "support_ticket", created.id);
  await activity(c.env.DB, session.kind, session.userId ?? session.vendorId ?? null,
    "support_ticket_created", "support_ticket", created.id, input.subject);
  return c.json({ ok: true, ticket: created,
    message: `Support ticket created. ${created.assignedName ? `${created.assignedName} is assigned.` : "Nexus will assign it."} Target response by ${created.dueAt.slice(0, 16).replace("T", " ")} UTC.${company.supportEmail ? ` You can also email ${company.supportEmail}.` : ""}` }, 201);
});
app.get("/api/v1/support/tickets", async (c) => {
  const session = c.get("session");
  if (!session || !["customer", "vendor"].includes(session.kind))
    return c.json({ error: "unauthorized", message: "Sign in first" }, 401);
  const rows = await all<any>(c.env.DB,
    `SELECT t.*, n.name AS assigned_name FROM support_tickets t
     LEFT JOIN nexus_users n ON n.id=t.assigned_to
     WHERE t.deleted_at IS NULL AND (t.user_id=? OR t.vendor_id=?)
     ORDER BY t.updated_at DESC LIMIT 50`,
    session.userId ?? "", session.vendorId ?? "");
  const messages = rows.length ? await all<any>(c.env.DB,
    `SELECT m.ticket_id,m.body,m.created_at,n.name author_name
     FROM support_ticket_messages m LEFT JOIN nexus_users n ON n.id=m.author_id
     WHERE m.visibility='public' AND m.ticket_id IN (${rows.map(() => "?").join(",")})
     ORDER BY m.created_at ASC`, ...rows.map((t) => t.id)).catch(() => []) : [];
  return c.json({ tickets: rows.map((t) => ({ id: t.id, subject: t.subject, body: t.body,
    status: t.status, category: t.category, priority: t.priority,
    assignedName: t.assigned_name, dueAt: t.due_at, resolution: t.resolution,
    messages: messages.filter((m: any) => m.ticket_id === t.id)
      .map((m: any) => ({ body: m.body, authorName: m.author_name, createdAt: m.created_at })),
    createdAt: t.created_at, updatedAt: t.updated_at })) });
});

// ---------------------------------------------------------------- delivery (Batch A)
// Estimates only: Pathao/inDrive merchant APIs are not connected. The vendor
// books the rider; the rider confirms the final fare. Rates are vendor-set.
const DELIVERY_DEFAULTS = { partners: ["pathao", "indrive", "business_rider"], areas: null as string | null,
  prepMinutes: 30, freeThresholdPaisa: null as number | null, baseFeePaisa: 8000, includedKm: 2,
  perKmPaisa: 2500, peakSurchargePaisa: 3000, expressSurchargePaisa: 5000 };
async function deliverySettings(db: D1Database, deal?: any) {
  let row: any = null;
  try { row = deal ? await first<any>(db, "SELECT * FROM vendor_delivery_settings WHERE vendor_id=?", deal.vendor_id) : null; } catch { /* migration not run yet */ }
  const dealCfg = parseJson(deal?.delivery_json) ?? {};
  return { ...DELIVERY_DEFAULTS,
    partners: parseJson(row?.partners_json) ?? DELIVERY_DEFAULTS.partners,
    areas: dealCfg.areas ?? row?.areas ?? null,
    prepMinutes: dealCfg.prepMinutes ?? row?.prep_minutes ?? 30,
    freeThresholdPaisa: dealCfg.freeThresholdPaisa ?? row?.free_threshold_paisa ?? null,
    baseFeePaisa: row?.base_fee_paisa ?? 8000, includedKm: row?.included_km ?? 2,
    perKmPaisa: row?.per_km_paisa ?? 2500, peakSurchargePaisa: row?.peak_surcharge_paisa ?? 3000,
    expressSurchargePaisa: row?.express_surcharge_paisa ?? 5000 };
}
function isPeakKathmandu(at = new Date()) {
  const ktm = new Date(at.getTime() + (5 * 60 + 45) * 60_000);
  const h = ktm.getUTCHours(); return h >= 17 && h < 20;
}
function quoteDelivery(settings: any, distanceKm: number, partner: string, speed: string, orderPaisa: number) {
  const partners: string[] = settings.partners?.length ? settings.partners : DELIVERY_DEFAULTS.partners;
  const factors: Record<string, number> = { pathao: 1, indrive: 0.9, business_rider: 0.8 };
  const peak = isPeakKathmandu();
  const options = partners.map((p) => {
    let fee = Math.round((settings.baseFeePaisa + Math.max(0, distanceKm - settings.includedKm) * settings.perKmPaisa) * (factors[p] ?? 1));
    if (peak) fee += settings.peakSurchargePaisa;
    if (speed === "express") fee += settings.expressSurchargePaisa;
    if (settings.freeThresholdPaisa != null && orderPaisa >= settings.freeThresholdPaisa) fee = 0;
    return { partner: p, feePaisa: fee, etaMinutes: (settings.prepMinutes ?? 30) + Math.round(distanceKm * 6) + (speed === "express" ? 0 : 15) };
  }).sort((a, b) => a.feePaisa - b.feePaisa);
  const chosen = partner === "cheapest" ? options[0] : options.find((o) => o.partner === partner) ?? options[0];
  return { ...chosen, options, peak, distanceKm, speed, freeDelivery: chosen.feePaisa === 0,
    note: "Estimate only — vendor books Pathao/inDrive/own rider and rider confirms final fare. No delivery API is connected yet." };
}
app.post("/api/v1/delivery/quote", async (c) => {
  const input = await body(c, z.object({ dealId: z.string().min(1), distanceKm: z.number().positive().max(100),
    partner: z.enum(["pathao", "indrive", "business_rider", "cheapest"]).default("cheapest"),
    speed: z.enum(["standard", "express"]).default("standard"), quantity: z.number().int().min(1).max(20).default(1) }));
  if (isResponse(input)) return input;
  const deal = await first<any>(c.env.DB, `${DEAL_SELECT} WHERE d.id=? AND d.deleted_at IS NULL`, input.dealId);
  if (!deal || deal.status !== "live") return c.json({ error: "not_found", message: "Deal not live" }, 404);
  if (deal.delivery_mode === "visit") return c.json({ error: "validation", message: "Visit-only deal" }, 422);
  const settings = await deliverySettings(c.env.DB, deal);
  return c.json({ quote: quoteDelivery(settings, input.distanceKm, input.partner ?? 'cheapest', input.speed ?? 'standard', deal.deal_price_paisa * (input.quantity ?? 1)),
    areas: settings.areas, prepMinutes: settings.prepMinutes });
});
const deliverySettingsSchema = z.object({
  partners: z.array(z.enum(["pathao", "indrive", "business_rider"])).min(1).max(3),
  areas: z.string().trim().max(300).optional(), prepMinutes: z.number().int().min(0).max(1440).default(30),
  freeThresholdPaisa: z.number().int().min(0).nullable().optional(),
  baseFeePaisa: z.number().int().min(0).max(100000).default(8000),
  includedKm: z.number().min(0).max(20).default(2), perKmPaisa: z.number().int().min(0).max(50000).default(2500),
  peakSurchargePaisa: z.number().int().min(0).max(50000).default(3000),
  expressSurchargePaisa: z.number().int().min(0).max(50000).default(5000),
});
app.get("/api/v1/vendor/delivery-settings", requireKind("vendor"), async (c) => {
  const s = c.get("session")!;
  const fakeDeal = { vendor_id: s.vendorId, delivery_json: null };
  return c.json({ settings: await deliverySettings(c.env.DB, fakeDeal) });
});
app.patch("/api/v1/vendor/delivery-settings", requireKind("vendor"), async (c) => {
  const input = await body(c, deliverySettingsSchema);
  if (isResponse(input)) return input;
  const s = c.get("session")!;
  await run(c.env.DB, `INSERT INTO vendor_delivery_settings
    (vendor_id, partners_json, areas, prep_minutes, free_threshold_paisa, base_fee_paisa, included_km, per_km_paisa, peak_surcharge_paisa, express_surcharge_paisa, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(vendor_id) DO UPDATE SET partners_json=excluded.partners_json, areas=excluded.areas,
      prep_minutes=excluded.prep_minutes, free_threshold_paisa=excluded.free_threshold_paisa,
      base_fee_paisa=excluded.base_fee_paisa, included_km=excluded.included_km, per_km_paisa=excluded.per_km_paisa,
      peak_surcharge_paisa=excluded.peak_surcharge_paisa, express_surcharge_paisa=excluded.express_surcharge_paisa,
      updated_at=excluded.updated_at`,
    s.vendorId, JSON.stringify(input.partners), input.areas ?? null, input.prepMinutes,
    input.freeThresholdPaisa ?? null, input.baseFeePaisa, input.includedKm, input.perKmPaisa,
    input.peakSurchargePaisa, input.expressSurchargePaisa, nowIso());
  return c.json({ ok: true, settings: input });
});
app.patch("/api/v1/vendor/orders/:id/delivery", requireKind("vendor"), async (c) => {
  const input = await body(c, z.object({ status: z.enum(["accepted", "dispatched", "delivered", "cancelled"]) }));
  if (isResponse(input)) return input;
  const s = c.get("session")!;
  const row = await first<any>(c.env.DB,
    `SELECT dl.*, cl.user_id, d.title FROM claim_deliveries dl JOIN claims cl ON cl.id=dl.claim_id
     JOIN deals d ON d.id=cl.deal_id WHERE cl.id=? AND cl.vendor_id=?`, c.req.param("id"), s.vendorId);
  if (!row) return c.json({ error: "not_found", message: "Delivery order not found" }, 404);
  await run(c.env.DB, "UPDATE claim_deliveries SET status=?, updated_at=? WHERE id=?", input.status, nowIso(), row.id);
  await notify(c.env.DB, "customer", row.user_id, "delivery_update", `Delivery ${input.status}`,
    `${row.title} · ${row.partner.replaceAll("_", " ")}`, "claim", row.claim_id);
  return c.json({ ok: true, status: input.status });
});


// ---------------------------------------------------------------- Batch B: reviews/alerts/community
app.get("/api/v1/deals/:id/reviews", async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT r.*, u.name AS customer_name FROM reviews r JOIN users u ON u.id=r.user_id
     WHERE r.deal_id=? AND r.status='published' ORDER BY r.created_at DESC LIMIT 50`, c.req.param("id"));
  const avg = rows.length ? rows.reduce((s, r) => s + r.rating, 0) / rows.length : 0;
  return c.json({ reviews: rows.map((r) => ({ id: r.id, rating: r.rating, body: r.body, vendorReply: r.vendor_reply,
    customerName: r.customer_name, verified: !!r.claim_id, createdAt: r.created_at })),
    averageRating: Math.round(avg * 10) / 10, count: rows.length,
    howRatingsWork: "Only a customer who claimed and redeemed this deal can rate it (1-5 stars, once per claim). No redemption, no review — vendors cannot rate themselves." });
});
app.post("/api/v1/claims/:id/review", requireKind("customer"), async (c) => {
  const input = await body(c, z.object({ rating: z.number().int().min(1).max(5), body: z.string().trim().max(1000).optional() }));
  if (isResponse(input)) return input;
  const userId = c.get("session")!.userId!;
  const claim = await first<any>(c.env.DB, "SELECT * FROM claims WHERE id=? AND user_id=?", c.req.param("id"), userId);
  if (!claim) return c.json({ error: "not_found", message: "Claim not found" }, 404);
  if (claim.status !== "redeemed") return c.json({ error: "validation", message: "Review after redeeming the deal" }, 422);
  const existing = await first(c.env.DB, "SELECT id FROM reviews WHERE claim_id=?", claim.id);
  if (existing) return c.json({ error: "conflict", message: "Already reviewed this claim" }, 409);
  const id = newId("rev");
  await run(c.env.DB, `INSERT INTO reviews (id, claim_id, deal_id, vendor_id, user_id, rating, body, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'published', ?)`, id, claim.id, claim.deal_id, claim.vendor_id, userId, input.rating, input.body ?? null, nowIso());
  await notify(c.env.DB, "vendor", claim.vendor_id, "review_new", `New ${input.rating}★ review`, input.body ?? "", "review", id);
  return c.json({ ok: true, reviewId: id, verified: true }, 201);
});
app.get("/api/v1/vendor/reviews", requireKind("vendor"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT r.*, u.name AS customer_name, d.title AS deal_title FROM reviews r
     JOIN users u ON u.id=r.user_id JOIN deals d ON d.id=r.deal_id
     WHERE r.vendor_id=? ORDER BY r.created_at DESC LIMIT 100`, c.get("session")!.vendorId);
  return c.json({ reviews: rows.map((r) => ({ id: r.id, rating: r.rating, body: r.body, vendorReply: r.vendor_reply,
    status: r.status, customerName: r.customer_name, dealTitle: r.deal_title, createdAt: r.created_at })) });
});
app.patch("/api/v1/vendor/reviews/:id/reply", requireKind("vendor"), async (c) => {
  const input = await body(c, z.object({ reply: z.string().trim().min(1).max(1000) }));
  if (isResponse(input)) return input;
  const r = await first<any>(c.env.DB, "SELECT * FROM reviews WHERE id=? AND vendor_id=?", c.req.param("id"), c.get("session")!.vendorId);
  if (!r) return c.json({ error: "not_found" }, 404);
  await run(c.env.DB, "UPDATE reviews SET vendor_reply=? WHERE id=?", input.reply, r.id);
  await notify(c.env.DB, "customer", r.user_id, "review_reply", "Vendor replied to your review", input.reply, "review", r.id);
  return c.json({ ok: true });
});
app.post("/api/v1/reviews/:id/report", requireKind("customer"), async (c) => {
  const input = await body(c, z.object({ reason: z.string().trim().max(300).optional() }));
  if (isResponse(input)) return input;
  const assignee = await autoAssignee(c.env.DB);
  await run(c.env.DB, `UPDATE reviews SET status='reported', reported_at=?, report_reason=?,
    assigned_to=COALESCE(assigned_to,?) WHERE id=? AND status='published'`,
    nowIso(), input.reason ?? null, assignee?.id ?? null, c.req.param("id"));
  await notify(c.env.DB, "nexus", "nexus", "review_reported", "Review reported for moderation", c.req.param("id"), "review", c.req.param("id"));
  return c.json({ ok: true });
});

// Saved deals + price watch + alerts
app.get("/api/v1/saved", requireKind("customer"), async (c) => {
  const q = c.req.query();
  const paged = q.limit !== undefined || q.page !== undefined;
  const pageSize = Math.min(12, Math.max(1, parseInt(q.limit ?? "12") || 12));
  const page = Math.max(1, parseInt(q.page ?? "1") || 1);
  const rows = await all<any>(c.env.DB,
    `SELECT sd.target_price_paisa, sd.created_at AS saved_at, d.* , v.business_name AS vendor_name,
            cat.slug AS category_slug, cat.name AS category_name, b.area AS branch_area, b.city AS branch_city,
            0 AS rating, 0 AS review_count
     FROM saved_deals sd JOIN deals d ON d.id=sd.deal_id JOIN vendors v ON v.id=d.vendor_id
     LEFT JOIN categories cat ON cat.id=d.category_id
     LEFT JOIN vendor_branches b ON b.id = (SELECT bb.id FROM vendor_branches bb WHERE bb.vendor_id=d.vendor_id
       ORDER BY (bb.lat IS NOT NULL AND bb.lng IS NOT NULL) DESC, bb.is_primary DESC, bb.created_at ASC LIMIT 1)
     WHERE sd.user_id=? AND d.deleted_at IS NULL ORDER BY sd.created_at DESC`, c.get("session")!.userId);
  const saved = rows.map((r) => ({ ...mapDeal(r), targetPricePaisa: r.target_price_paisa,
    priceWatchHit: r.target_price_paisa != null && r.deal_price_paisa <= r.target_price_paisa }));
  if (!paged) return c.json({ saved, total: saved.length });
  const totalPages = Math.max(1, Math.ceil(saved.length / pageSize));
  const safePage = Math.min(totalPages, page);
  return c.json({ saved: saved.slice((safePage - 1) * pageSize, safePage * pageSize),
    total: saved.length, page: safePage, pageSize, totalPages });
});
app.post("/api/v1/saved/:dealId", requireKind("customer"), async (c) => {
  const input = await body(c, z.object({ targetPricePaisa: z.number().int().positive().optional() }));
  if (isResponse(input)) return input;
  const deal = await first(c.env.DB, "SELECT id FROM deals WHERE id=? AND deleted_at IS NULL", c.req.param("dealId"));
  if (!deal) return c.json({ error: "not_found" }, 404);
  await run(c.env.DB, `INSERT INTO saved_deals (user_id, deal_id, target_price_paisa, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, deal_id) DO UPDATE SET target_price_paisa=excluded.target_price_paisa`,
    c.get("session")!.userId, c.req.param("dealId"), input.targetPricePaisa ?? null, nowIso());
  return c.json({ ok: true, saved: true });
});
app.delete("/api/v1/saved/:dealId", requireKind("customer"), async (c) => {
  await run(c.env.DB, "DELETE FROM saved_deals WHERE user_id=? AND deal_id=?", c.get("session")!.userId, c.req.param("dealId"));
  return c.json({ ok: true, saved: false });
});
app.get("/api/v1/alerts", requireKind("customer"), async (c) => {
  const userId = c.get("session")!.userId!;
  const alerts = await all<any>(c.env.DB, "SELECT * FROM deal_alerts WHERE user_id=? ORDER BY created_at DESC", userId);
  const deals = await all<any>(c.env.DB, `${DEAL_SELECT} WHERE d.status='live' AND v.status='active' ORDER BY d.created_at DESC LIMIT 100`);
  const matches = deals.filter((d) => alerts.some((a) =>
    (!a.keyword || `${d.title} ${d.description ?? ""} ${d.vendor_name}`.toLowerCase().includes(a.keyword.toLowerCase())) &&
    (!a.category_slug || d.category_slug === a.category_slug) &&
    (!a.max_price_paisa || d.deal_price_paisa <= a.max_price_paisa))).map(mapDeal);
  return c.json({ alerts: alerts.map((a) => ({ id: a.id, keyword: a.keyword, categorySlug: a.category_slug,
    maxPricePaisa: a.max_price_paisa, quietHours: a.quiet_hours, createdAt: a.created_at })),
    matches: matches.slice(0, 12), totalMatches: matches.length });
});
app.post("/api/v1/alerts", requireKind("customer"), async (c) => {
  const input = await body(c, z.object({ keyword: z.string().trim().max(80).optional(),
    categorySlug: z.string().trim().max(60).optional(), maxPricePaisa: z.number().int().positive().optional(),
    quietHours: z.string().trim().max(40).optional() }));
  if (isResponse(input)) return input;
  if (!input.keyword && !input.categorySlug) return c.json({ error: "validation", message: "Add a keyword or category" }, 422);
  const id = newId("alr");
  await run(c.env.DB, `INSERT INTO deal_alerts (id, user_id, keyword, category_slug, max_price_paisa, quiet_hours, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`, id, c.get("session")!.userId, input.keyword ?? null,
    input.categorySlug ?? null, input.maxPricePaisa ?? null, input.quietHours ?? null, nowIso());
  return c.json({ ok: true, alertId: id }, 201);
});
app.delete("/api/v1/alerts/:id", requireKind("customer"), async (c) => {
  await run(c.env.DB, "DELETE FROM deal_alerts WHERE id=? AND user_id=?", c.req.param("id"), c.get("session")!.userId);
  return c.json({ ok: true });
});

// Community spotted deals
app.get("/api/v1/community", async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT cd.*, u.name AS scout_name, (SELECT COUNT(*) FROM community_votes cv WHERE cv.community_deal_id=cd.id) votes
     FROM community_deals cd JOIN users u ON u.id=cd.user_id
     WHERE cd.status='approved' ORDER BY votes DESC, cd.created_at DESC LIMIT 50`);
  return c.json({ community: rows.map(mapCommunity) });
});
function mapCommunity(r: any) {
  return { id: r.id, title: r.title, vendorName: r.vendor_name, area: r.area, categorySlug: r.category_slug,
    normalPricePaisa: r.normal_price_paisa, dealPricePaisa: r.deal_price_paisa, details: r.details,
    status: r.status, votes: r.votes ?? 0, scoutName: r.scout_name, createdAt: r.created_at,
    assignedTo: r.assigned_to ?? null, assignedName: r.assigned_name ?? null,
    reviewReason: r.review_reason ?? null, reviewedAt: r.reviewed_at ?? null };
}
app.post("/api/v1/community", requireKind("customer"), async (c) => {
  if (!(await customerEmailVerified(c.env.DB, c.get("session")!.userId!)))
    return emailVerifyRequired(c, "submit spotted deals");
  const input = await body(c, z.object({ title: z.string().trim().min(3).max(160),
    vendorName: z.string().trim().min(2).max(120), area: z.string().trim().max(80).optional(),
    categorySlug: z.string().trim().max(60).optional(), normalPricePaisa: z.number().int().positive().optional(),
    dealPricePaisa: z.number().int().positive().optional(), details: z.string().trim().max(1000).optional() }));
  if (isResponse(input)) return input;
  const id = newId("com"), now = nowIso();
  const assignee = await autoAssignee(c.env.DB);
  await run(c.env.DB, `INSERT INTO community_deals (id, user_id, title, vendor_name, area, category_slug,
    normal_price_paisa, deal_price_paisa, details, status, assigned_to, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`, id, c.get("session")!.userId,
    input.title, input.vendorName, input.area ?? null, input.categorySlug ?? null,
    input.normalPricePaisa ?? null, input.dealPricePaisa ?? null, input.details ?? null,
    assignee?.id ?? null, now, now);
  await notify(c.env.DB, "nexus", "nexus", "community_pending", "Community deal to moderate", input.title, "community_deal", id);
  return c.json({ ok: true, id, status: "pending", message: "Thanks scout — Nexus checks it before it shows publicly." }, 201);
});
app.post("/api/v1/community/:id/vote", requireKind("customer"), async (c) => {
  const row = await first(c.env.DB, "SELECT id FROM community_deals WHERE id=? AND status='approved'", c.req.param("id"));
  if (!row) return c.json({ error: "not_found" }, 404);
  await run(c.env.DB, "INSERT OR IGNORE INTO community_votes (community_deal_id, user_id, created_at) VALUES (?, ?, ?)",
    c.req.param("id"), c.get("session")!.userId, nowIso());
  const votes = await first<any>(c.env.DB, "SELECT COUNT(*) n FROM community_votes WHERE community_deal_id=?", c.req.param("id"));
  return c.json({ ok: true, votes: votes?.n ?? 0 });
});
app.post("/api/v1/deals/:id/report", requireKind("customer"), async (c) => {
  const input = await body(c, z.object({ reason: z.string().trim().min(3).max(300) }));
  if (isResponse(input)) return input;
  const id = newId("rpt");
  const assignee = await autoAssignee(c.env.DB);
  await run(c.env.DB, `INSERT INTO deal_reports (id, deal_id, user_id, reason, status, assigned_to, created_at)
    VALUES (?, ?, ?, ?, 'open', ?, ?)`, id, c.req.param("id"), c.get("session")!.userId,
    input.reason, assignee?.id ?? null, nowIso());
  const count = await first<any>(c.env.DB, "SELECT COUNT(*) n FROM deal_reports WHERE deal_id=? AND status='open'", c.req.param("id"));
  if ((count?.n ?? 0) >= 3)
    await run(c.env.DB, "UPDATE deals SET status='paused', paused_reason='Paused: 3 customer reports — Nexus checking', updated_at=? WHERE id=? AND status='live'", nowIso(), c.req.param("id"));
  await notify(c.env.DB, "nexus", "nexus", "deal_reported", "Deal reported", input.reason, "deal", c.req.param("id"));
  return c.json({ ok: true, reports: count?.n ?? 1 }, 201);
});

// ---------------------------------------------------------------- Batch C: Nexus CRM/takeover/analytics/support
async function audit(db: D1Database, actorId: string, action: string, entityKind: string, entityId: string,
  vendorId: string | null, reason: string | null, details?: unknown, vendorVisible = false) {
  await run(db, `INSERT INTO audit_log (id, actor_kind, actor_id, action, entity_kind, entity_id, vendor_id, reason, details_json, vendor_visible, created_at)
    VALUES (?, 'nexus', ?, ?, ?, ?, ?, ?, ?, ?, ?)`, newId("aud"), actorId, action, entityKind, entityId,
    vendorId, reason, details ? JSON.stringify(details) : null, vendorVisible ? 1 : 0, nowIso());
}
function requireSuperAdmin(c: AppContext) {
  return c.get("session")!.nexusRole === "nexus_super_admin";
}
app.get("/api/v1/nexus/crm/vendors/:id", requireKind("nexus"), async (c) => {
  const id = c.req.param("id")!;
  const vendor = await first<any>(c.env.DB, "SELECT * FROM vendors WHERE id=? AND deleted_at IS NULL", id);
  if (!vendor) return c.json({ error: "not_found" }, 404);
  const crm = await first<any>(c.env.DB, "SELECT * FROM vendor_crm WHERE vendor_id=?", id).catch(() => null);
  const notes = await all<any>(c.env.DB, "SELECT * FROM crm_notes WHERE vendor_id=? ORDER BY created_at DESC LIMIT 50", id).catch(() => []);
  const deals = await all<any>(c.env.DB, "SELECT id,title,status,quantity_claimed,quantity_total FROM deals WHERE vendor_id=? AND deleted_at IS NULL", id);
  const claims = await first<any>(c.env.DB,
    `SELECT COUNT(*) total, SUM(status='redeemed') redeemed, COALESCE(SUM(commission_paisa),0) commission,
            COALESCE(SUM(vendor_payable_paisa),0) payable FROM claims WHERE vendor_id=?`, id);
  const auditRows = await all<any>(c.env.DB, "SELECT * FROM audit_log WHERE vendor_id=? ORDER BY created_at DESC LIMIT 50", id);
  const staff = await all<any>(c.env.DB,
    "SELECT id, name, email, role, status FROM vendor_staff WHERE vendor_id=? ORDER BY role='owner' DESC, created_at", id);
  const contract = await contractAcceptance(c.env.DB, id);
  const setup = await vendorSetup(c.env.DB, id);
  return c.json({ vendor: { id: vendor.id, vendorNumber: vendorNumberLabel(vendor.vendor_number),
      businessName: vendor.business_name, ownerName: vendor.owner_name,
      email: vendor.email, mobile: vendor.mobile, category: vendor.category, status: vendor.status, createdAt: vendor.created_at },
    contract, setup, nextAction: partnerNextAction(vendor, contract, setup),
    commissionRateBps: vendor.commission_rate_bps ?? null,
    agreedDiscountBps: vendor.agreed_discount_bps ?? null,
    feeAgreement: await latestFeeAgreementSafe(c.env.DB, id),
    crm: crm ? { stage: crm.stage, assignee: crm.assignee, followUpAt: crm.follow_up_at } : { stage: "lead" },
    notes: notes.map((n: any) => ({ id: n.id, author: n.author, body: n.body, createdAt: n.created_at })),
    deals, claims, staff, audit: auditRows.map(mapAudit) });
});
function auditCategory(action: string) {
  if (/password|break_glass|totp|2fa|session|nexus_user|takeover/.test(action)) return "security";
  if (/payout|refund|invoice|plus|payment|commission/.test(action)) return "money";
  if (/contract|vendor|document|price_proof|deal|offer/.test(action)) return "vendors";
  if (/support|guarantee|community|review|report/.test(action)) return "support";
  if (/activity|site_text|company|category|settings|coming_soon/.test(action)) return "settings";
  return "system";
}
function auditSeverity(action: string) {
  if (/break_glass|takeover|vendor_status|password_reset|totp_disabled|session_revoked/.test(action))
    return "critical";
  if (/payout|refund|invoice|contract|password|totp|nexus_user|document|price_proof/.test(action))
    return "important";
  return "routine";
}
function mapAudit(a: any) {
  let details: unknown = null;
  try { details = a.details_json ? JSON.parse(a.details_json) : null; } catch { details = a.details_json; }
  return { id: a.id, actorKind: a.actor_kind, actorId: a.actor_id,
    actorName: a.actor_name ?? null, action: a.action,
    actionLabel: a.action.replaceAll("_", " "),
    category: auditCategory(a.action), severity: auditSeverity(a.action),
    entityKind: a.entity_kind, entityId: a.entity_id, vendorId: a.vendor_id,
    vendorName: a.vendor_name ?? null, vendorNumber: vendorNumberLabel(a.vendor_number),
    reason: a.reason, details, vendorVisible: !!a.vendor_visible, createdAt: a.created_at };
}
app.patch("/api/v1/nexus/crm/vendors/:id", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({ stage: z.enum(["lead", "contacted", "onboarded", "active", "at_risk", "churned"]).optional(),
    assignee: z.string().trim().max(80).optional(), followUpAt: z.string().datetime().optional(),
    note: z.string().trim().min(1).max(2000).optional() }));
  if (isResponse(input)) return input;
  const id = c.req.param("id")!;
  await run(c.env.DB, `INSERT INTO vendor_crm (vendor_id, stage, assignee, follow_up_at, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(vendor_id) DO UPDATE SET stage=COALESCE(excluded.stage, vendor_crm.stage),
      assignee=COALESCE(excluded.assignee, vendor_crm.assignee),
      follow_up_at=COALESCE(excluded.follow_up_at, vendor_crm.follow_up_at), updated_at=excluded.updated_at`,
    id, input.stage ?? "lead", input.assignee ?? null, input.followUpAt ?? null, nowIso());
  if (input.note) await run(c.env.DB, `INSERT INTO crm_notes (id, vendor_id, author, body, created_at) VALUES (?, ?, ?, ?, ?)`,
    newId("note"), id, c.get("session")!.nexusUserId, input.note, nowIso());
  return c.json({ ok: true });
});
app.post("/api/v1/nexus/vendors/:id/status", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({ status: z.enum(["active", "suspended", "rejected", "pending_approval"]),
    reason: z.string().trim().min(3).max(500) }));
  if (isResponse(input)) return input;
  const id = c.req.param("id")!;
  const vendor = await first<any>(c.env.DB, "SELECT * FROM vendors WHERE id=?", id);
  if (!vendor) return c.json({ error: "not_found" }, 404);
  await run(c.env.DB, "UPDATE vendors SET status=?, approval_note=?, updated_at=? WHERE id=?", input.status, input.reason, nowIso(), id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "vendor_status", "vendor", id, id, input.reason, { from: vendor.status, to: input.status }, true);
  if (input.status !== "pending_approval") await resolvePendingApprovalNotifications(c.env.DB, id);
  await notify(c.env.DB, "vendor", id, "vendor_status", `Vendor status: ${input.status}`, input.reason, "vendor", id);
  return c.json({ ok: true, status: input.status });
});
app.get("/api/v1/nexus/customers", requireKind("nexus"), async (c) => {
  // Scale rule: aggregate + filter in SQL, return one page (default 25).
  // Nexus never receives 10,000 journals; exceptions are counted separately.
  const q = c.req.query();
  const page = Math.max(1, parseInt(q.page ?? "1") || 1);
  const pageSize = Math.min(100, Math.max(10, parseInt(q.pageSize ?? "25") || 25));
  const where = ["u.deleted_at IS NULL"], params: any[] = [];
  if (q.q?.trim()) { where.push("(u.name LIKE ? OR u.mobile LIKE ? OR u.email LIKE ? OR u.referral_code LIKE ?)");
    const like = `%${q.q.trim()}%`; params.push(like, like, like, like); }
  if (["active", "blocked"].includes(q.status ?? "")) { where.push("u.status=?"); params.push(q.status); }
  if (q.verified === "yes") where.push("u.mobile_verified_at IS NOT NULL");
  if (q.verified === "no") where.push("u.mobile_verified_at IS NULL");
  if (q.plus === "active") where.push(`EXISTS (SELECT 1 FROM plus_subscriptions p WHERE p.user_id=u.id
    AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>?))`), params.push(nowIso());
  if (q.plus === "pending") where.push(`EXISTS (SELECT 1 FROM plus_subscriptions p WHERE p.user_id=u.id AND p.status='pending_payment')`);
  if (q.plus === "none") where.push(`NOT EXISTS (SELECT 1 FROM plus_subscriptions p WHERE p.user_id=u.id AND p.status IN ('active','pending_payment'))`);
  if (q.from) { where.push("u.created_at>=?"); params.push(q.from); }
  if (q.to) { where.push("u.created_at<=?"); params.push(q.to); }
  if (q.minPoints) { where.push("u.points_balance>=?"); params.push(Math.max(0, parseInt(q.minPoints) || 0)); }
  if (q.noShows === "yes") where.push("u.no_show_count>0");
  const segmentSql = `CASE
    WHEN EXISTS (SELECT 1 FROM plus_subscriptions p WHERE p.user_id=u.id AND p.status='active'
      AND (p.expires_at IS NULL OR p.expires_at>'${nowIso()}')) THEN 'plus'
    WHEN (SELECT COUNT(*) FROM claims cl WHERE cl.user_id=u.id AND cl.status='redeemed')>=3 THEN 'loyal'
    WHEN EXISTS (SELECT 1 FROM claims cl WHERE cl.user_id=u.id AND cl.status='redeemed') THEN 'redeemed'
    WHEN EXISTS (SELECT 1 FROM claims cl WHERE cl.user_id=u.id) THEN 'claimed'
    ELSE 'new' END`;
  if (["plus", "loyal", "redeemed", "claimed", "new"].includes(q.segment ?? ""))
    { where.push(`${segmentSql}=?`); params.push(q.segment); }
  if (q.activity === "active30") where.push(`EXISTS (SELECT 1 FROM claims cl WHERE cl.user_id=u.id AND cl.created_at>=?)`),
    params.push(new Date(Date.now() - 30 * 86400000).toISOString());
  if (q.activity === "dormant90") where.push(`NOT EXISTS (SELECT 1 FROM claims cl WHERE cl.user_id=u.id AND cl.created_at>=?)`),
    params.push(new Date(Date.now() - 90 * 86400000).toISOString());
  const order = q.sort === "points" ? "u.points_balance DESC, u.created_at DESC"
    : q.sort === "claims" ? "claims DESC, u.created_at DESC"
    : q.sort === "oldest" ? "u.created_at ASC" : "u.created_at DESC";
  const totalRow = await first<any>(c.env.DB,
    `SELECT COUNT(*) n FROM users u WHERE ${where.join(" AND ")}`, ...params);
  const rows = await all<any>(c.env.DB,
    `SELECT u.id,u.name,u.mobile,u.email,u.mobile_verified_at,u.points_balance,u.status,
            u.no_show_count,u.created_at, ${segmentSql} AS segment,
            (SELECT COUNT(*) FROM claims cl WHERE cl.user_id=u.id) claims,
            (SELECT COUNT(*) FROM claims cl WHERE cl.user_id=u.id AND cl.status='redeemed') redeemed,
            (SELECT MAX(cl.created_at) FROM claims cl WHERE cl.user_id=u.id) last_claim_at,
            (SELECT COALESCE(SUM(delta),0) FROM points_ledger pl WHERE pl.user_id=u.id
              AND pl.delta>0 AND pl.reason NOT LIKE '%refund%') points_earned,
            (SELECT COALESCE(SUM(-delta),0) FROM points_ledger pl WHERE pl.user_id=u.id
              AND pl.delta<0) points_redeemed,
            (SELECT status FROM plus_subscriptions p WHERE p.user_id=u.id ORDER BY p.created_at DESC LIMIT 1) plus_status,
            (SELECT expires_at FROM plus_subscriptions p WHERE p.user_id=u.id AND p.status='active'
              ORDER BY p.expires_at DESC LIMIT 1) plus_expires_at
     FROM users u WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...params, pageSize, (page - 1) * pageSize);
  const summary = await first<any>(c.env.DB, `SELECT
    (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL) total,
    (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND mobile_verified_at IS NOT NULL) verified,
    (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND status='blocked') blocked,
    (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND no_show_count>=2) repeat_no_show,
    (SELECT COUNT(DISTINCT user_id) FROM plus_subscriptions WHERE status='active'
      AND (expires_at IS NULL OR expires_at>?)) plus_active,
    (SELECT COUNT(*) FROM plus_subscriptions WHERE status='pending_payment') plus_pending,
    (SELECT COUNT(DISTINCT user_id) FROM claims WHERE created_at>=?) active30,
    (SELECT COALESCE(SUM(points_balance),0) FROM users WHERE deleted_at IS NULL) points_outstanding,
    (SELECT COALESCE(SUM(delta),0) FROM points_ledger WHERE delta>0
      AND reason NOT LIKE '%refund%') points_issued,
    (SELECT COALESCE(SUM(-delta),0) FROM points_ledger WHERE delta<0) points_redeemed_total,
    (SELECT COUNT(*) FROM users u WHERE u.deleted_at IS NULL AND u.points_balance>=500
      AND NOT EXISTS (SELECT 1 FROM claims cl WHERE cl.user_id=u.id AND cl.created_at>=?)) dormant_points`,
    nowIso(), new Date(Date.now() - 30 * 86400000).toISOString(),
    new Date(Date.now() - 90 * 86400000).toISOString());
  const segments = await all<any>(c.env.DB,
    `SELECT ${segmentSql} segment, COUNT(*) n FROM users u WHERE u.deleted_at IS NULL GROUP BY segment`);
  const total = totalRow?.n ?? 0;
  return c.json({
    customers: rows.map((u) => ({ id: u.id, name: u.name, mobile: u.mobile, email: u.email,
      mobileVerified: !!u.mobile_verified_at, pointsBalance: u.points_balance, status: u.status,
      noShowCount: u.no_show_count, claims: u.claims, redeemed: u.redeemed,
      pointsEarned: u.points_earned ?? 0, pointsRedeemed: u.points_redeemed ?? 0,
      lastClaimAt: u.last_claim_at, plusStatus: u.plus_status, plusExpiresAt: u.plus_expires_at,
      createdAt: u.created_at, segment: u.segment })),
    total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)),
    summary: { total: summary.total, verified: summary.verified, blocked: summary.blocked,
      repeatNoShow: summary.repeat_no_show, plusActive: summary.plus_active,
      plusPending: summary.plus_pending, active30: summary.active30,
      dormantPoints: summary.dormant_points,
      pointsOutstanding: summary.points_outstanding ?? 0,
      pointsIssued: summary.points_issued ?? 0,
      pointsRedeemed: summary.points_redeemed_total ?? 0,
      pointsLiabilityPaisa: Math.floor((summary.points_outstanding ?? 0) /
        POINTS_RULES.pointsPer10Npr) * POINTS_RULES.paisaPer100Points,
      segments: Object.fromEntries(segments.map((r: any) => [r.segment, r.n])) },
    automation: [
      "Segments are calculated from claims/Plus — nobody maintains them by hand.",
      "Work exceptions only: Plus pending, repeat no-shows, blocked, dormant points.",
      "Search/filter server-side; one page at a time even at 10,000+ customers.",
    ] });
});

/** Per-customer points audit: balance, lifetime earned/redeemed/returned and
 *  a filtered, paginated ledger. Nexus never loads every customer's journal. */
app.get("/api/v1/nexus/customers/:id/points", requireKind("nexus"), async (c) => {
  const user = await first<any>(c.env.DB,
    `SELECT id,name,mobile,email,points_balance,status,created_at
     FROM users WHERE id=? AND deleted_at IS NULL`, c.req.param("id"));
  if (!user) return c.json({ error: "not_found", message: "Customer not found" }, 404);
  const q = c.req.query();
  const page = Math.max(1, parseInt(q.page ?? "1") || 1);
  const pageSize = Math.min(100, Math.max(10, parseInt(q.pageSize ?? "25") || 25));
  const where = ["user_id=?"], params: any[] = [user.id];
  if (q.type === "earned") where.push("delta>0 AND reason NOT LIKE '%refund%'");
  if (q.type === "redeemed") where.push("delta<0");
  if (q.type === "returned") where.push("delta>0 AND reason LIKE '%refund%'");
  if (q.reason) { where.push("reason=?"); params.push(q.reason); }
  if (q.from) { where.push("created_at>=?"); params.push(q.from); }
  if (q.to) { where.push("created_at<=?"); params.push(q.to); }
  if (q.q?.trim()) { where.push("(reason LIKE ? OR note LIKE ? OR entity_id LIKE ?)");
    const like = `%${q.q.trim()}%`; params.push(like, like, like); }
  const whereSql = where.join(" AND ");
  const total = (await first<any>(c.env.DB,
    `SELECT COUNT(*) n FROM points_ledger WHERE ${whereSql}`, ...params))?.n ?? 0;
  const rows = await all<any>(c.env.DB,
    `SELECT * FROM points_ledger WHERE ${whereSql}
     ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`,
    ...params, pageSize, (page - 1) * pageSize);
  // For older rows without balance_after, derive the running balance only on
  // the unfiltered first page; filtered pages show stored values or null.
  let running: number | null = page === 1 && !q.type && !q.reason && !q.q
    ? user.points_balance : null;
  const ledger = rows.map((r) => {
    const entry = mapPointsEntry(r, running ?? undefined);
    if (running != null) running -= r.delta;
    return entry;
  });
  const byReason = await all<any>(c.env.DB,
    `SELECT reason, COUNT(*) entries, COALESCE(SUM(delta),0) net,
            COALESCE(SUM(CASE WHEN delta>0 THEN delta ELSE 0 END),0) credited,
            COALESCE(SUM(CASE WHEN delta<0 THEN -delta ELSE 0 END),0) debited
     FROM points_ledger WHERE user_id=? GROUP BY reason ORDER BY entries DESC`, user.id)
    .catch(() => []);
  return c.json({
    customer: { id: user.id, name: user.name, mobile: user.mobile, email: user.email,
      status: user.status, createdAt: user.created_at },
    summary: await pointsSummary(c.env.DB, user.id, user.points_balance ?? 0),
    byReason: byReason.map((r) => ({ reason: r.reason,
      label: POINTS_REASON_LABELS[r.reason] ?? r.reason, entries: r.entries,
      net: r.net, credited: r.credited, debited: r.debited })),
    ledger, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)),
  });
});
app.post("/api/v1/nexus/customers/:id/status", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({ status: z.enum(["active", "blocked"]), reason: z.string().trim().min(3).max(300) }));
  if (isResponse(input)) return input;
  await run(c.env.DB, "UPDATE users SET status=?, updated_at=? WHERE id=?", input.status, nowIso(), c.req.param("id"));
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "customer_status", "user", c.req.param("id")!, null, input.reason);
  return c.json({ ok: true, status: input.status });
});
// Secure takeover: super-admin only, typed confirmation + reason, vendor
// notified, immutable audit, vendor-visible. Returns a vendor session token
// for the owner staff account; ending revokes that session.
app.post("/api/v1/nexus/vendors/:id/takeover", requireKind("nexus"), async (c) => {
  if (!requireSuperAdmin(c)) return c.json({ error: "forbidden", message: "Nexus Super Admin only" }, 403);
  const input = await body(c, z.object({ reason: z.string().trim().min(5).max(500), confirm: z.literal("TAKEOVER") }));
  if (isResponse(input)) return input;
  const vendorId = c.req.param("id")!;
  const owner = await first<any>(c.env.DB,
    "SELECT vs.*, v.business_name FROM vendor_staff vs JOIN vendors v ON v.id=vs.vendor_id WHERE vs.vendor_id=? AND vs.role='owner' AND vs.status='active'", vendorId);
  if (!owner) return c.json({ error: "not_found", message: "Vendor owner account not found" }, 404);
  const token = await createSession(c, { vendorStaffId: owner.id }, { setCookie: false, ttlMinutes: 60 });
  const sessionRow = await first<any>(c.env.DB, "SELECT id FROM sessions WHERE token_hash=?", await sha256Hex(token));
  const takeoverId = newId("tko");
  await run(c.env.DB, `INSERT INTO takeover_sessions (id, nexus_user_id, vendor_id, session_id, reason, started_at)
    VALUES (?, ?, ?, ?, ?, ?)`, takeoverId, c.get("session")!.nexusUserId, vendorId, sessionRow?.id ?? null, input.reason, nowIso());
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "takeover_start", "vendor", vendorId, vendorId, input.reason, { takeoverId }, true);
  await notify(c.env.DB, "vendor", vendorId, "nexus_takeover", "Nexus Admin entered your portal",
    `Reason: ${input.reason}. Every action is audit-logged and visible to you.`, "vendor", vendorId);
  return c.json({ ok: true, takeoverId, vendorToken: token, vendorName: owner.business_name,
    banner: `⚠️ NEXUS TAKEOVER — acting as ${owner.business_name}. Reason: ${input.reason}. Vendor notified; audit on.`,
    note: "Use vendorToken as Bearer for /vendor routes. End takeover to revoke it." });
});
app.post("/api/v1/nexus/takeover/:id/end", requireKind("nexus"), async (c) => {
  const row = await first<any>(c.env.DB, "SELECT * FROM takeover_sessions WHERE id=? AND ended_at IS NULL", c.req.param("id"));
  if (!row) return c.json({ error: "not_found", message: "Active takeover not found" }, 404);
  if (!requireSuperAdmin(c) && row.nexus_user_id !== c.get("session")!.nexusUserId)
    return c.json({ error: "forbidden", message: "Only the admin who started takeover (or Super Admin) can end it" }, 403);
  if (row.session_id) await run(c.env.DB, "UPDATE sessions SET revoked_at=? WHERE id=?", nowIso(), row.session_id);
  await run(c.env.DB, "UPDATE takeover_sessions SET ended_at=? WHERE id=?", nowIso(), row.id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "takeover_end", "vendor", row.vendor_id, row.vendor_id, row.reason, { takeoverId: row.id }, true);
  await notify(c.env.DB, "vendor", row.vendor_id, "nexus_takeover_end", "Nexus Admin left your portal", "", "vendor", row.vendor_id);
  return c.json({ ok: true, ended: true });
});
app.get("/api/v1/vendor/audit", requireKind("vendor"), async (c) => {
  const rows = await all<any>(c.env.DB,
    "SELECT * FROM audit_log WHERE vendor_id=? AND vendor_visible=1 ORDER BY created_at DESC LIMIT 100",
    c.get("session")!.vendorId);
  return c.json({ audit: rows.map(mapAudit) });
});
// Audit log: immutable evidence of who did what. It is never auto-deleted;
// scale comes from server filters + pagination + facets, not hiding rows.
function auditFilter(q: Record<string, string | undefined>) {
  const where: string[] = [], params: unknown[] = [];
  if (q.q?.trim()) {
    where.push(`(a.action LIKE ? OR a.reason LIKE ? OR a.entity_id LIKE ?
      OR nu.name LIKE ? OR nu.email LIKE ? OR v.business_name LIKE ?)`);
    const like = `%${q.q.trim()}%`;
    params.push(like, like, like, like, like, like);
  }
  if (q.action) { where.push("a.action = ?"); params.push(q.action); }
  if (q.actorKind) { where.push("a.actor_kind = ?"); params.push(q.actorKind); }
  if (q.actorId) { where.push("a.actor_id = ?"); params.push(q.actorId); }
  if (q.entityKind) { where.push("a.entity_kind = ?"); params.push(q.entityKind); }
  if (q.vendorId) { where.push("a.vendor_id = ?"); params.push(q.vendorId); }
  if (q.vendorVisible === "1" || q.vendorVisible === "0") {
    where.push("a.vendor_visible = ?"); params.push(Number(q.vendorVisible));
  }
  if (q.from) { where.push("a.created_at >= ?"); params.push(q.from); }
  if (q.to) { where.push("a.created_at <= ?"); params.push(q.to); }
  // Category/severity are derived from action in code; filter in SQL with
  // the same patterns so counts and pages stay exact at scale.
  const categoryPatterns: Record<string, string> = {
    security: "(a.action LIKE '%password%' OR a.action LIKE '%break_glass%' OR a.action LIKE '%totp%' OR a.action LIKE '%session%' OR a.action LIKE '%nexus_user%' OR a.action LIKE '%takeover%')",
    money: "(a.action LIKE '%payout%' OR a.action LIKE '%refund%' OR a.action LIKE '%invoice%' OR a.action LIKE '%plus%' OR a.action LIKE '%payment%' OR a.action LIKE '%commission%')",
    vendors: "(a.action LIKE '%contract%' OR a.action LIKE '%vendor%' OR a.action LIKE '%document%' OR a.action LIKE '%price_proof%' OR a.action LIKE '%deal%' OR a.action LIKE '%offer%')",
    support: "(a.action LIKE '%support%' OR a.action LIKE '%guarantee%' OR a.action LIKE '%community%' OR a.action LIKE '%review%' OR a.action LIKE '%report%')",
    settings: "(a.action LIKE '%activity%' OR a.action LIKE '%site_text%' OR a.action LIKE '%company%' OR a.action LIKE '%category%' OR a.action LIKE '%settings%')",
  };
  if (q.category && categoryPatterns[q.category]) where.push(categoryPatterns[q.category]);
  if (q.severity === "critical")
    where.push("(a.action LIKE '%break_glass%' OR a.action LIKE '%takeover%' OR a.action = 'vendor_status' OR a.action LIKE '%password_reset%' OR a.action LIKE '%totp_disabled%' OR a.action LIKE '%session_revoked%')");
  else if (q.severity === "important")
    where.push("(a.action LIKE '%payout%' OR a.action LIKE '%refund%' OR a.action LIKE '%invoice%' OR a.action LIKE '%contract%' OR a.action LIKE '%password%' OR a.action LIKE '%totp%' OR a.action LIKE '%nexus_user%' OR a.action LIKE '%document%' OR a.action LIKE '%price_proof%')");
  return { where: where.length ? `WHERE ${where.join(" AND ")}` : "", params };
}
const AUDIT_FROM = `FROM audit_log a
  LEFT JOIN nexus_users nu ON nu.id = a.actor_id AND a.actor_kind = 'nexus'
  LEFT JOIN vendors v ON v.id = a.vendor_id`;
app.get("/api/v1/nexus/audit", requireKind("nexus"), async (c) => {
  const q = c.req.query();
  const { where, params } = auditFilter(q);
  const page = Math.max(1, parseInt(q.page ?? "1") || 1);
  const pageSize = Math.min(100, Math.max(10, parseInt(q.pageSize ?? "25") || 25));
  const total = (await first<any>(c.env.DB,
    `SELECT COUNT(*) n ${AUDIT_FROM} ${where}`, ...params))?.n ?? 0;
  const rows = await all<any>(c.env.DB,
    `SELECT a.*, nu.name AS actor_name, v.business_name AS vendor_name,
            v.vendor_number ${AUDIT_FROM} ${where}
     ORDER BY a.created_at DESC LIMIT ? OFFSET ?`,
    ...params, pageSize, (page - 1) * pageSize);
  const [byAction, byActor, byDay, summary] = await Promise.all([
    all<any>(c.env.DB,
      `SELECT a.action, COUNT(*) n ${AUDIT_FROM} ${where}
       GROUP BY a.action ORDER BY n DESC LIMIT 30`, ...params),
    all<any>(c.env.DB,
      `SELECT a.actor_kind, a.actor_id, nu.name actor_name, COUNT(*) n ${AUDIT_FROM} ${where}
       GROUP BY a.actor_kind, a.actor_id ORDER BY n DESC LIMIT 30`, ...params),
    all<any>(c.env.DB,
      `SELECT substr(a.created_at, 1, 10) day, COUNT(*) n ${AUDIT_FROM} ${where}
       GROUP BY day ORDER BY day DESC LIMIT 31`, ...params),
    first<any>(c.env.DB,
      `SELECT COUNT(*) total,
         SUM(CASE WHEN a.created_at >= datetime('now','-1 day') THEN 1 ELSE 0 END) last_24h,
         SUM(CASE WHEN a.vendor_visible = 1 THEN 1 ELSE 0 END) vendor_visible,
         MIN(a.created_at) oldest, MAX(a.created_at) newest
       FROM audit_log a`),
  ]);
  return c.json({
    audit: rows.map(mapAudit), total, page, pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
    summary: { total: summary?.total ?? 0, last24h: summary?.last_24h ?? 0,
      vendorVisible: summary?.vendor_visible ?? 0,
      oldest: summary?.oldest ?? null, newest: summary?.newest ?? null },
    facets: {
      actions: byAction.map((r) => ({ action: r.action,
        label: r.action.replaceAll("_", " "), count: r.n,
        category: auditCategory(r.action), severity: auditSeverity(r.action) })),
      actors: byActor.map((r) => ({ actorKind: r.actor_kind, actorId: r.actor_id,
        actorName: r.actor_name ?? null, count: r.n })),
      days: byDay.map((r) => ({ day: r.day, count: r.n })),
    },
    retention: "Audit rows are evidence and are never auto-deleted. Use filters/export; archive old exports outside SaveGara if your accountant/lawyer asks.",
  });
});
app.get("/api/v1/nexus/export/audit.csv", requireKind("nexus"), async (c) => {
  const { where, params } = auditFilter(c.req.query());
  const rows = await all<any>(c.env.DB,
    `SELECT a.*, nu.name AS actor_name, v.business_name AS vendor_name,
            v.vendor_number ${AUDIT_FROM} ${where}
     ORDER BY a.created_at DESC LIMIT 10000`, ...params);
  return csvResponse("savegara-audit-log.csv",
    ["created_at", "severity", "category", "action", "actor_kind", "actor_name",
     "actor_id", "entity_kind", "entity_id", "vendor_number", "vendor_name",
     "vendor_visible", "reason", "details_json"],
    rows.map((r) => [r.created_at, auditSeverity(r.action), auditCategory(r.action),
      r.action, r.actor_kind, r.actor_name, r.actor_id, r.entity_kind, r.entity_id,
      vendorNumberLabel(r.vendor_number), r.vendor_name, r.vendor_visible,
      r.reason, r.details_json]));
});
app.get("/api/v1/nexus/analytics", requireKind("nexus"), async (c) => {
  // Filtered Insights: every number respects the same date/category/vendor/
  // payment/status slice, compared with the previous equal-length period.
  const q = c.req.query();
  const days = [7, 30, 90, 365].includes(parseInt(q.days ?? "")) ? parseInt(q.days!) : 30;
  const to = q.to ? new Date(q.to) : new Date();
  const from = q.from ? new Date(q.from) : new Date(to.getTime() - days * 86400000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to)
    return c.json({ error: "validation", message: "Invalid date range" }, 422);
  const span = Math.max(86400000, to.getTime() - from.getTime());
  const prevFrom = new Date(from.getTime() - span), prevTo = from;
  const filters: string[] = [], params: any[] = [];
  if (q.category) { filters.push(`(cat.slug=? OR EXISTS (
      SELECT 1 FROM categories parent WHERE parent.id=cat.parent_id AND parent.slug=?))`);
    params.push(q.category, q.category); }
  if (q.vendorId) { filters.push("cl.vendor_id=?"); params.push(q.vendorId); }
  if (q.paymentMode) { filters.push("cl.payment_mode=?"); params.push(q.paymentMode); }
  if (q.claimStatus) { filters.push("cl.status=?"); params.push(q.claimStatus); }
  if (q.city) { filters.push("(b.city=? OR b.municipality=?)"); params.push(q.city, q.city); }
  const filterSql = filters.length ? ` AND ${filters.join(" AND ")}` : "";
  const joins = `FROM claims cl JOIN deals d ON d.id=cl.deal_id
    LEFT JOIN categories cat ON cat.id=d.category_id
    LEFT JOIN vendor_branches b ON b.vendor_id=cl.vendor_id AND b.is_primary=1`;
  const period = async (a: Date, b: Date) => first<any>(c.env.DB,
    `SELECT COUNT(*) claims, SUM(cl.status='redeemed') redeemed,
       SUM(cl.status='cancelled') cancelled, SUM(cl.status='no_show') no_shows,
       COUNT(DISTINCT cl.user_id) customers, COUNT(DISTINCT cl.vendor_id) vendors,
       COALESCE(SUM(cl.amount_paid_paisa),0) gross_paid,
       COALESCE(SUM(cl.commission_paisa),0) commission,
       COALESCE(SUM(cl.vendor_payable_paisa),0) vendor_payable,
       COALESCE(SUM(CASE WHEN cl.payout_status='refund_due' THEN cl.amount_paid_paisa ELSE 0 END),0) refunds_due,
       COALESCE(SUM(cl.points_discount_paisa),0) points_discount
     ${joins} WHERE cl.created_at>=? AND cl.created_at<?${filterSql}`,
    a.toISOString(), b.toISOString(), ...params);
  const [current, previous] = await Promise.all([period(from, to), period(prevFrom, prevTo)]);
  const daily = await all<any>(c.env.DB,
    `SELECT substr(cl.created_at,1,10) day, COUNT(*) claims,
       SUM(cl.status='redeemed') redeemed, COALESCE(SUM(cl.commission_paisa),0) commission,
       COALESCE(SUM(cl.amount_paid_paisa),0) gross_paid
     ${joins} WHERE cl.created_at>=? AND cl.created_at<?${filterSql}
     GROUP BY day ORDER BY day ASC LIMIT 366`, from.toISOString(), to.toISOString(), ...params);
  const byCategory = await all<any>(c.env.DB,
    `SELECT COALESCE(cat.name,'Uncategorised') category, COALESCE(cat.slug,'uncategorised') slug,
       COUNT(cl.id) claims, SUM(cl.status='redeemed') redeemed,
       COALESCE(SUM(cl.commission_paisa),0) commission
     ${joins} WHERE cl.created_at>=? AND cl.created_at<?${filterSql}
     GROUP BY category, slug ORDER BY claims DESC LIMIT 30`, from.toISOString(), to.toISOString(), ...params);
  const topVendors = await all<any>(c.env.DB,
    `SELECT v.id, v.vendor_number, v.business_name, COUNT(cl.id) claims,
       SUM(cl.status='redeemed') redeemed, COALESCE(SUM(cl.commission_paisa),0) commission
     FROM vendors v JOIN claims cl ON cl.vendor_id=v.id JOIN deals d ON d.id=cl.deal_id
     LEFT JOIN categories cat ON cat.id=d.category_id
     LEFT JOIN vendor_branches b ON b.vendor_id=cl.vendor_id AND b.is_primary=1
     WHERE cl.created_at>=? AND cl.created_at<?${filterSql}
     GROUP BY v.id ORDER BY redeemed DESC, claims DESC LIMIT 15`,
    from.toISOString(), to.toISOString(), ...params);
  const popularDeals = await all<any>(c.env.DB,
    `SELECT d.id, d.title, v.business_name, COUNT(cl.id) claimed,
       SUM(cl.status='redeemed') redeemed,
       (SELECT COUNT(*) FROM saved_deals sd WHERE sd.deal_id=d.id) saved
     FROM deals d JOIN vendors v ON v.id=d.vendor_id JOIN claims cl ON cl.deal_id=d.id
     LEFT JOIN categories cat ON cat.id=d.category_id
     LEFT JOIN vendor_branches b ON b.vendor_id=cl.vendor_id AND b.is_primary=1
     WHERE d.deleted_at IS NULL AND cl.created_at>=? AND cl.created_at<?${filterSql}
     GROUP BY d.id ORDER BY claimed DESC, redeemed DESC LIMIT 15`,
    from.toISOString(), to.toISOString(), ...params);
  const [categories, vendors, cities] = await Promise.all([
    all<any>(c.env.DB, "SELECT slug,name FROM categories WHERE is_active=1 ORDER BY sort_order,name"),
    all<any>(c.env.DB, `SELECT id,vendor_number,business_name FROM vendors
      WHERE deleted_at IS NULL ORDER BY vendor_number,business_name LIMIT 500`),
    all<any>(c.env.DB, `SELECT DISTINCT COALESCE(NULLIF(city,''),municipality) city
      FROM vendor_branches WHERE COALESCE(NULLIF(city,''),municipality) IS NOT NULL ORDER BY city LIMIT 100`),
  ]);
  const funnel = await first<any>(c.env.DB,
    `SELECT (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL) customers,
       (SELECT COUNT(*) FROM vendors WHERE status='active') active_vendors,
       (SELECT COUNT(*) FROM deals WHERE status='live') live_deals,
       (SELECT COUNT(*) FROM plus_subscriptions WHERE status='active'
         AND (expires_at IS NULL OR expires_at>?)) plus_active,
       (SELECT COUNT(*) FROM support_tickets WHERE status IN ('open','in_progress')) open_tickets,
       (SELECT COUNT(*) FROM guarantee_cases WHERE status='open') open_guarantees`, nowIso());
  const delta = (a: any, b: any) => b ? Math.round(((a ?? 0) - b) / b * 1000) / 10 : null;
  const mapPeriod = (r: any) => ({ claims: r.claims ?? 0, redeemed: r.redeemed ?? 0,
    cancelled: r.cancelled ?? 0, noShows: r.no_shows ?? 0, customers: r.customers ?? 0,
    vendors: r.vendors ?? 0, grossPaidPaisa: r.gross_paid ?? 0,
    commissionPaisa: r.commission ?? 0, vendorPayablePaisa: r.vendor_payable ?? 0,
    refundsDuePaisa: r.refunds_due ?? 0, pointsDiscountPaisa: r.points_discount ?? 0,
    redemptionRate: r.claims ? Math.round((r.redeemed ?? 0) / r.claims * 1000) / 10 : 0 });
  const cur = mapPeriod(current), prev = mapPeriod(previous);
  return c.json({
    filters: { days, from: from.toISOString(), to: to.toISOString(),
      category: q.category ?? "", vendorId: q.vendorId ?? "",
      paymentMode: q.paymentMode ?? "", claimStatus: q.claimStatus ?? "", city: q.city ?? "" },
    options: { categories, vendors: vendors.map((v: any) => ({ id: v.id,
      label: `${vendorNumberLabel(v.vendor_number) ?? ""} ${v.business_name}`.trim() })),
      cities: cities.map((r: any) => r.city).filter(Boolean) },
    summary: cur, previous: prev,
    changePct: { claims: delta(cur.claims, prev.claims), redeemed: delta(cur.redeemed, prev.redeemed),
      commission: delta(cur.commissionPaisa, prev.commissionPaisa),
      grossPaid: delta(cur.grossPaidPaisa, prev.grossPaidPaisa) },
    revenue: { grossPaidPaisa: cur.grossPaidPaisa, commissionPaisa: cur.commissionPaisa,
      vendorPayablePaisa: cur.vendorPayablePaisa, refundsDuePaisa: cur.refundsDuePaisa },
    daily: daily.map((d: any) => ({ day: d.day, claims: d.claims, redeemed: d.redeemed ?? 0,
      commission: d.commission, grossPaidPaisa: d.gross_paid })),
    byCategory, funnel, northStar: "redemptions/week",
    popularDeals: popularDeals.map((d: any) => ({ id: d.id, title: d.title,
      vendorName: d.business_name, claimed: d.claimed, saved: d.saved, redeemed: d.redeemed ?? 0 })),
    topVendors: topVendors.map((v: any) => ({ id: v.id,
      vendorNumber: vendorNumberLabel(v.vendor_number), businessName: v.business_name,
      claims: v.claims, redeemed: v.redeemed ?? 0, commissionPaisa: v.commission })),
    note: "Every figure respects the filters above and is compared with the previous equal period. Aggregated in SQL — no raw journal is loaded.",
  });
});

app.get("/api/v1/nexus/api-monitoring", requireKind("nexus"), async (c) => {
  const keys = await all<any>(c.env.DB,
    `SELECT k.id,k.vendor_id,k.name,k.key_prefix,k.scopes_json,k.rate_limit_per_minute,k.last_used_at,k.revoked_at,k.created_at,
            v.business_name FROM api_keys k JOIN vendors v ON v.id=k.vendor_id ORDER BY k.created_at DESC`);
  const logs = await all<any>(c.env.DB, "SELECT * FROM api_request_logs ORDER BY created_at DESC LIMIT 100");
  const hooks = await all<any>(c.env.DB,
    `SELECT w.id,w.vendor_id,w.url,w.events_json,w.status,w.created_at,v.business_name
     FROM webhooks w JOIN vendors v ON v.id=w.vendor_id ORDER BY w.created_at DESC`);
  return c.json({ keys: keys.map((k) => ({ id: k.id, vendorId: k.vendor_id, vendorName: k.business_name, name: k.name,
      keyPrefix: k.key_prefix, scopes: parseJson(k.scopes_json), rateLimitPerMinute: k.rate_limit_per_minute,
      lastUsedAt: k.last_used_at, revokedAt: k.revoked_at, createdAt: k.created_at })),
    logs: logs.map((l) => ({ id: l.id, method: l.method, path: l.path, statusCode: l.status_code, latencyMs: l.latency_ms, error: l.error, createdAt: l.created_at })),
    webhooks: hooks.map((w) => ({ id: w.id, vendorName: w.business_name, url: w.url, events: parseJson(w.events_json), status: w.status })),
    note: "Secrets are hashed, never shown. External POS/payment/delivery APIs: not connected until providers approve." });
});
app.post("/api/v1/nexus/api-keys/:id/revoke", requireKind("nexus"), async (c) => {
  await run(c.env.DB, "UPDATE api_keys SET revoked_at=? WHERE id=? AND revoked_at IS NULL", nowIso(), c.req.param("id"));
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "api_key_revoked", "api_key", c.req.param("id")!, null, null);
  return c.json({ ok: true });
});
// Support + guarantee + community moderation + reported reviews.
// Business cases: tickets = help/account/booking/payment problems;
// guarantee = vendor dishonoured a paid/valid claim (refund/rebook/points);
// community = customer-spotted deal needing truth check before public;
// reports = fake/abusive review or misleading deal needing moderation.
app.get("/api/v1/nexus/support", requireKind("nexus"), async (c) => {
  await sweepSupportAssignments(c.env.DB);
  const q = c.req.query(), me = c.get("session")!.nexusUserId!;
  const page = Math.max(1, parseInt(q.page ?? "1") || 1);
  const pageSize = Math.min(100, Math.max(10, parseInt(q.pageSize ?? "25") || 25));
  const view = q.view ?? "action"; // action|mine|unassigned|overdue|all|closed
  const where: string[] = ["t.deleted_at IS NULL"], params: any[] = [];
  if (view === "action") where.push("t.status IN ('open','in_progress')");
  if (view === "closed") where.push("t.status IN ('resolved','closed')");
  if (view === "mine") { where.push("t.assigned_to=? AND t.status IN ('open','in_progress')"); params.push(me); }
  if (view === "unassigned") where.push("t.assigned_to IS NULL AND t.status IN ('open','in_progress')");
  if (view === "overdue") { where.push("t.status IN ('open','in_progress') AND t.due_at IS NOT NULL AND t.due_at<?"); params.push(nowIso()); }
  if (q.status) { where.push("t.status=?"); params.push(q.status); }
  if (q.category) { where.push("t.category=?"); params.push(q.category); }
  const section = q.section ?? "all";
  const sectionWhere: Record<string, string> = {
    customers: "(t.category='customer' OR (t.user_id IS NOT NULL AND t.category IN ('general','other')))",
    vendors: "(t.category='vendor' OR (t.vendor_id IS NOT NULL AND t.user_id IS NULL AND t.category IN ('general','other')))",
    deals: "t.category IN ('booking','deal')",
    payments: "t.category='payment_refund'",
    account_password: "t.category IN ('account','account_password')",
    webpage_app: "t.category IN ('technical','webpage_app')",
    guarantee: "t.category='guarantee'",
    community_reports: "t.category IN ('community','report')",
  };
  if (section !== "all" && sectionWhere[section]) where.push(sectionWhere[section]);
  if (q.priority) { where.push("t.priority=?"); params.push(q.priority); }
  if (q.source) { where.push("t.source=?"); params.push(q.source); }
  if (q.assignee === "unassigned") where.push("t.assigned_to IS NULL");
  else if (q.assignee) { where.push("t.assigned_to=?"); params.push(q.assignee); }
  if (q.q?.trim()) { where.push("(t.subject LIKE ? OR t.body LIKE ? OR u.name LIKE ? OR v.business_name LIKE ?)");
    const like = `%${q.q.trim()}%`; params.push(like, like, like, like); }
  if (q.from) { where.push("t.created_at>=?"); params.push(q.from); }
  if (q.to) { where.push("t.created_at<=?"); params.push(q.to); }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const totalRow = await first<any>(c.env.DB,
    `SELECT COUNT(*) n FROM support_tickets t LEFT JOIN users u ON u.id=t.user_id
     LEFT JOIN vendors v ON v.id=t.vendor_id ${whereSql}`, ...params);
  const tickets = await all<any>(c.env.DB,
    `SELECT t.*, u.name AS customer_name, u.email AS customer_email, u.mobile AS customer_mobile,
            v.business_name AS vendor_name, v.email AS vendor_email,
            v.mobile AS vendor_mobile, v.owner_name AS vendor_owner_name,
            n.name AS assigned_name, cl.claim_code
     FROM support_tickets t LEFT JOIN users u ON u.id=t.user_id
     LEFT JOIN vendors v ON v.id=t.vendor_id
     LEFT JOIN nexus_users n ON n.id=t.assigned_to
     LEFT JOIN claims cl ON cl.id=t.claim_id
     ${whereSql}
     ORDER BY CASE t.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
       CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
       COALESCE(t.due_at,'9999') ASC, t.created_at DESC LIMIT ? OFFSET ?`,
    ...params, pageSize, (page - 1) * pageSize);
  const messages = tickets.length ? await all<any>(c.env.DB,
    `SELECT m.*, n.name AS author_name FROM support_ticket_messages m
     LEFT JOIN nexus_users n ON n.id=m.author_id
     WHERE m.ticket_id IN (${tickets.map(() => "?").join(",")}) ORDER BY m.created_at ASC`,
    ...tickets.map((t) => t.id)).catch(() => []) : [];
  const byTicket = new Map<string, any[]>();
  for (const m of messages) byTicket.set(m.ticket_id, [...(byTicket.get(m.ticket_id) ?? []), {
    id: m.id, authorKind: m.author_kind, authorName: m.author_name, visibility: m.visibility,
    body: m.body, createdAt: m.created_at }]);
  const guaranteeWhere = q.guaranteeStatus ? "WHERE g.status=?" : "WHERE g.status='open'";
  const guarantees = await all<any>(c.env.DB,
    `SELECT g.*, cl.claim_code, cl.status AS claim_status, cl.amount_paid_paisa,
            cl.balance_due_paisa, cl.payment_mode, d.title AS deal_title,
            u.name AS customer_name, u.email AS customer_email,
            v.business_name AS vendor_name, n.name AS assigned_name
     FROM guarantee_cases g JOIN claims cl ON cl.id=g.claim_id
     JOIN deals d ON d.id=cl.deal_id JOIN users u ON u.id=g.user_id
     JOIN vendors v ON v.id=cl.vendor_id LEFT JOIN nexus_users n ON n.id=g.assigned_to
     ${guaranteeWhere}
     ORDER BY CASE g.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,
       COALESCE(g.due_at,'9999'), g.created_at DESC LIMIT 50`,
    ...(q.guaranteeStatus ? [q.guaranteeStatus] : []));
  const community = await all<any>(c.env.DB,
    `SELECT cd.*, u.name AS scout_name, n.name AS assigned_name,
       (SELECT COUNT(*) FROM community_votes cv WHERE cv.community_deal_id=cd.id) votes
     FROM community_deals cd JOIN users u ON u.id=cd.user_id
     LEFT JOIN nexus_users n ON n.id=cd.assigned_to
     WHERE cd.status=? ORDER BY cd.created_at ASC LIMIT 50`, q.communityStatus ?? "pending").catch(() => []);
  const reportedReviews = await all<any>(c.env.DB,
    `SELECT r.*, u.name AS customer_name, d.title AS deal_title, v.business_name AS vendor_name,
            n.name AS assigned_name
     FROM reviews r JOIN users u ON u.id=r.user_id JOIN deals d ON d.id=r.deal_id
     JOIN vendors v ON v.id=r.vendor_id LEFT JOIN nexus_users n ON n.id=r.assigned_to
     WHERE r.status='reported' ORDER BY COALESCE(r.reported_at,r.created_at) ASC LIMIT 50`);
  const reports = await all<any>(c.env.DB,
    `SELECT r.*, d.title AS deal_title, d.status AS deal_status, v.business_name AS vendor_name,
            u.name AS customer_name, n.name AS assigned_name
     FROM deal_reports r LEFT JOIN deals d ON d.id=r.deal_id
     LEFT JOIN vendors v ON v.id=d.vendor_id JOIN users u ON u.id=r.user_id
     LEFT JOIN nexus_users n ON n.id=r.assigned_to
     WHERE r.status=? ORDER BY r.created_at ASC LIMIT 50`, q.reportStatus ?? "open").catch(() => []);
  const team = await all<any>(c.env.DB,
    `SELECT n.id,n.name,n.email,n.role,n.status,
       (SELECT COUNT(*) FROM support_tickets t WHERE t.deleted_at IS NULL AND t.assigned_to=n.id AND t.status IN ('open','in_progress')) open_tickets,
       (SELECT COUNT(*) FROM guarantee_cases g WHERE g.assigned_to=n.id AND g.status='open') open_guarantees
     FROM nexus_users n WHERE n.status='active' ORDER BY n.role,n.name`);
  const counts = await first<any>(c.env.DB, `SELECT
    (SELECT COUNT(*) FROM support_tickets WHERE deleted_at IS NULL AND status IN ('open','in_progress')) open_tickets,
    (SELECT COUNT(*) FROM support_tickets WHERE deleted_at IS NULL AND status IN ('open','in_progress') AND assigned_to=?) mine,
    (SELECT COUNT(*) FROM support_tickets WHERE deleted_at IS NULL AND status IN ('open','in_progress') AND assigned_to IS NULL) unassigned,
    (SELECT COUNT(*) FROM support_tickets WHERE deleted_at IS NULL AND status IN ('open','in_progress') AND due_at<?) overdue,
    (SELECT COUNT(*) FROM guarantee_cases WHERE status='open') guarantees,
    (SELECT COUNT(*) FROM community_deals WHERE status='pending') community,
    (SELECT COUNT(*) FROM reviews WHERE status='reported') reported_reviews,
    (SELECT COUNT(*) FROM deal_reports WHERE status='open') deal_reports`, me, nowIso());
  const total = totalRow?.n ?? 0;
  const sectionRows = await all<any>(c.env.DB,
    `SELECT category, user_id, vendor_id, COUNT(*) n FROM support_tickets
      WHERE deleted_at IS NULL AND status IN ('open','in_progress')
      GROUP BY category, user_id IS NOT NULL, vendor_id IS NOT NULL`).catch(() => []);
  const sectionCounts: Record<string, number> = { all: counts.open_tickets };
  for (const r of sectionRows) {
    const sec = supportSectionFor({ category: r.category,
      userId: r.user_id ? "x" : null, vendorId: r.vendor_id ? "x" : null });
    sectionCounts[sec] = (sectionCounts[sec] ?? 0) + r.n;
  }
  sectionCounts.guarantee = (sectionCounts.guarantee ?? 0) + counts.guarantees;
  sectionCounts.community_reports = counts.community + counts.reported_reviews + counts.deal_reports;
  return c.json({
    sections: SUPPORT_SECTIONS.map((x) => ({ ...x, open: sectionCounts[x.id] ?? 0 })),
    section,
    tickets: tickets.map((t) => ({ id: t.id, subject: t.subject, body: t.body,
      section: supportSectionFor({ category: t.category, userId: t.user_id, vendorId: t.vendor_id }),
      transcript: t.transcript, status: t.status, source: t.source, category: t.category,
      priority: t.priority, assignedTo: t.assigned_to, assignedName: t.assigned_name,
      dueAt: t.due_at, overdue: !!t.due_at && t.due_at < nowIso() &&
        ["open", "in_progress"].includes(t.status),
      firstResponseAt: t.first_response_at, resolvedAt: t.resolved_at,
      resolution: t.resolution, customerName: t.customer_name, customerEmail: t.customer_email,
      customerMobile: t.customer_mobile, vendorName: t.vendor_name, vendorEmail: t.vendor_email,
      vendorMobile: t.vendor_mobile, vendorOwnerName: t.vendor_owner_name,
      contactName: t.contact_name, contactPhone: t.contact_phone,
      contactEmail: t.contact_email, spamScore: t.spam_score ?? 0,
      spamFlags: (() => { try { return JSON.parse(t.spam_flags_json ?? "[]"); } catch { return []; } })(),
      userId: t.user_id, vendorId: t.vendor_id, claimId: t.claim_id, claimCode: t.claim_code,
      messages: byTicket.get(t.id) ?? [], createdAt: t.created_at, updatedAt: t.updated_at })),
    total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)),
    counts: { openTickets: counts.open_tickets, mine: counts.mine, unassigned: counts.unassigned,
      overdue: counts.overdue, guarantees: counts.guarantees, community: counts.community,
      reportedReviews: counts.reported_reviews, dealReports: counts.deal_reports },
    team: team.map((n: any) => ({ id: n.id, name: n.name, email: n.email, role: n.role,
      openTickets: n.open_tickets, openGuarantees: n.open_guarantees })),
    guarantees: guarantees.map((g) => ({ id: g.id, claimId: g.claim_id, claimCode: g.claim_code,
      claimStatus: g.claim_status, amountPaidPaisa: g.amount_paid_paisa,
      balanceDuePaisa: g.balance_due_paisa, paymentMode: g.payment_mode,
      dealTitle: g.deal_title, vendorName: g.vendor_name, customerName: g.customer_name,
      customerEmail: g.customer_email, reason: g.reason, status: g.status,
      priority: g.priority, assignedTo: g.assigned_to, assignedName: g.assigned_name,
      dueAt: g.due_at, resolutionNote: g.resolution_note, vendorResponse: g.vendor_response,
      createdAt: g.created_at })),
    communityPending: community.map(mapCommunity),
    reportedReviews: reportedReviews.map((r) => ({ id: r.id, rating: r.rating, body: r.body,
      customerName: r.customer_name, dealTitle: r.deal_title, vendorName: r.vendor_name,
      reportReason: r.report_reason, reportedAt: r.reported_at,
      assignedTo: r.assigned_to, assignedName: r.assigned_name, createdAt: r.created_at })),
    dealReports: reports.map((r: any) => ({ id: r.id, dealId: r.deal_id, dealTitle: r.deal_title,
      dealStatus: r.deal_status, vendorName: r.vendor_name, customerName: r.customer_name,
      reason: r.reason, status: r.status, assignedTo: r.assigned_to,
      assignedName: r.assigned_name, createdAt: r.created_at })),
    workflow: {
      tickets: "Ask SaveGara solves first; only genuine detailed issues become tickets (duplicates/rate limits blocked). Reply in-app, phone/WhatsApp the contact, note internally, resolve — or one-click Resolve + delete for spam/duplicates/solved noise.",
      guarantee: "Vendor dishonoured a valid claim: check claim/payment/vendor response, then refund (Money queue), rebook, points, or reject with evidence note.",
      community: "Customer-spotted deal: verify vendor/price/area before approving; approval awards scout 25 points once. Reject with reason.",
      reports: "Reported review/deal: hide/restore review or resolve/dismiss deal report; 3 open deal reports auto-pause the deal.",
    } });
});
app.patch("/api/v1/nexus/support/:id", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    status: z.enum(["open", "in_progress", "resolved", "closed"]).optional(),
    category: z.enum(SUPPORT_CATEGORIES).optional(),
    priority: z.enum(SUPPORT_PRIORITIES).optional(),
    assignedTo: z.string().trim().max(80).nullable().optional(),
    dueAt: z.string().datetime().nullable().optional(),
    reply: z.string().trim().min(1).max(4000).optional(),
    internalNote: z.string().trim().min(1).max(4000).optional(),
    resolution: z.string().trim().min(3).max(1000).optional(),
  }));
  if (isResponse(input)) return input;
  if (["resolved", "closed"].includes(input.status ?? "") &&
      !(await hasNexusPermission(c, "support.resolve")))
    return c.json({ error: "forbidden", permission: "support.resolve",
      message: "Your role can reply/assign but cannot resolve or close tickets." }, 403);
  const t = await first<any>(c.env.DB,
    "SELECT * FROM support_tickets WHERE id=? AND deleted_at IS NULL", c.req.param("id"));
  if (!t) return c.json({ error: "not_found" }, 404);
  if (input.assignedTo) {
    const assignee = await first(c.env.DB,
      "SELECT id FROM nexus_users WHERE id=? AND status='active'", input.assignedTo);
    if (!assignee) return c.json({ error: "validation", message: "Assignee is not an active Nexus admin" }, 422);
  }
  const now = nowIso(), actor = c.get("session")!.nexusUserId!;
  const status = input.status ?? (input.reply && t.status === "open" ? "in_progress" : t.status);
  if (["resolved", "closed"].includes(status) && !input.resolution && !t.resolution && !input.reply)
    return c.json({ error: "validation",
      message: "Add a resolution (what was done) before resolving/closing" }, 422);
  await run(c.env.DB, `UPDATE support_tickets SET status=?, category=?, priority=?,
      assigned_to=?, due_at=?, resolution=?, first_response_at=COALESCE(first_response_at,?),
      resolved_at=?, closed_at=?, updated_at=? WHERE id=?`,
    status, input.category ?? t.category, input.priority ?? t.priority,
    input.assignedTo === undefined ? t.assigned_to : input.assignedTo,
    input.dueAt === undefined ? t.due_at : input.dueAt,
    input.resolution ?? t.resolution, input.reply ? now : null,
    status === "resolved" ? (t.resolved_at ?? now) : t.resolved_at,
    status === "closed" ? (t.closed_at ?? now) : t.closed_at, now, t.id);
  const addMessage = async (visibility: string, text?: string) => {
    if (!text) return;
    await run(c.env.DB, `INSERT INTO support_ticket_messages
      (id,ticket_id,author_kind,author_id,visibility,body,created_at)
      VALUES (?,?, 'nexus', ?, ?, ?, ?)`, newId("stm"), t.id, actor, visibility, text, now);
  };
  await addMessage("public", input.reply);
  await addMessage("internal", input.internalNote);
  if (input.resolution && input.resolution !== t.resolution)
    await addMessage("internal", `Resolution: ${input.resolution}`);
  const publicText = input.reply ?? (["resolved", "closed"].includes(status) && input.resolution
    ? `Resolved: ${input.resolution}` : null);
  if (publicText) {
    if (t.user_id) await notify(c.env.DB, "customer", t.user_id, "support_reply",
      "SaveGara support replied", publicText, "support_ticket", t.id);
    if (t.vendor_id) await notify(c.env.DB, "vendor", t.vendor_id, "support_reply",
      "SaveGara support replied", publicText, "support_ticket", t.id);
    if (emailResetConfigured(c.env)) {
      const company = await companyProfile(c.env.DB);
      const recipient = t.user_id
        ? (await first<any>(c.env.DB, "SELECT email FROM users WHERE id=?", t.user_id))?.email
        : t.vendor_id ? (await first<any>(c.env.DB, "SELECT email FROM vendors WHERE id=?", t.vendor_id))?.email : null;
      if (recipient) background(c, sendEmail(c.env, { to: recipient,
        subject: `SaveGara support: ${t.subject}`,
        text: `${publicText}

Ticket ${t.id} · Status ${status}` +
          `${company.supportEmail ? `
Reply: ${company.supportEmail}` : ""}` +
          `${company.supportPhone ? `
Phone/WhatsApp: ${company.supportPhone}` : ""}`,
        idempotencyKey: `support/${t.id}/${now}`, tag: "support_reply" }));
    }
  }
  await audit(c.env.DB, actor, "support_ticket_updated", "support_ticket", t.id, t.vendor_id,
    input.resolution ?? input.reply ?? status,
    { status, assignedTo: input.assignedTo, priority: input.priority, category: input.category });
  return c.json({ ok: true, status });
});
/** One-click queue cleanup: resolve + soft-delete. The ticket leaves every
 *  queue/count immediately; an audit row remains so deletion is accountable. */
async function resolveDeleteTicket(c: any, id: string, reason: string) {
  const t = await first<any>(c.env.DB,
    "SELECT * FROM support_tickets WHERE id=? AND deleted_at IS NULL", id);
  if (!t) return null;
  const now = nowIso(), actor = c.get("session")!.nexusUserId!;
  const resolution = t.resolution || reason;
  await run(c.env.DB, `UPDATE support_tickets SET status='resolved', resolution=?,
      resolved_at=COALESCE(resolved_at,?), closed_at=COALESCE(closed_at,?),
      deleted_at=?, deleted_by=?, delete_reason=?, updated_at=? WHERE id=?`,
    resolution, now, now, now, actor, reason, now, id);
  await run(c.env.DB, `INSERT INTO support_ticket_messages
    (id,ticket_id,author_kind,author_id,visibility,body,created_at)
    VALUES (?,?, 'nexus', ?, 'internal', ?, ?)`, newId("stm"), id, actor,
    `Resolved + deleted from queue: ${reason}`, now).catch(() => {});
  if (t.user_id) await notify(c.env.DB, "customer", t.user_id, "support_reply",
    "SaveGara support resolved", resolution, "support_ticket", id);
  if (t.vendor_id) await notify(c.env.DB, "vendor", t.vendor_id, "support_reply",
    "SaveGara support resolved", resolution, "support_ticket", id);
  await audit(c.env.DB, actor, "support_resolved_deleted", "support_ticket", id,
    t.vendor_id, reason, { previousStatus: t.status, source: t.source,
      spamScore: t.spam_score ?? 0 });
  return { id, status: "resolved", deleted: true };
}
app.post("/api/v1/nexus/support/:id/resolve-delete", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    reason: z.string().trim().min(3).max(500).optional() }));
  if (isResponse(input)) return input;
  const done = await resolveDeleteTicket(c, c.req.param("id")!,
    input.reason ?? "Resolved by Nexus and removed from the support queue.");
  if (!done) return c.json({ error: "not_found", message: "Ticket not found or already deleted" }, 404);
  return c.json({ ok: true, ...done,
    message: "Resolved + deleted from queue ✓" });
});
app.post("/api/v1/nexus/support/resolve-delete-bulk", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    ids: z.array(z.string().trim().min(1).max(80)).min(1).max(100),
    reason: z.string().trim().min(3).max(500).optional() }));
  if (isResponse(input)) return input;
  let deleted = 0;
  for (const id of [...new Set(input.ids)])
    if (await resolveDeleteTicket(c, id,
      input.reason ?? "Resolved by Nexus and removed from the support queue.")) deleted++;
  return c.json({ ok: true, deleted,
    message: `${deleted} ticket${deleted === 1 ? "" : "s"} resolved + deleted ✓` });
});
app.post("/api/v1/nexus/guarantee/:id/resolve", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({ resolution: z.enum(["refund", "rebook", "points_credit", "rejected"]),
    points: z.number().int().min(0).max(10000).optional(),
    note: z.string().trim().min(3).max(1000).optional(),
    assignedTo: z.string().trim().max(80).nullable().optional(),
    priority: z.enum(SUPPORT_PRIORITIES).optional(),
    vendorResponse: z.string().trim().max(1000).optional() }));
  if (isResponse(input)) return input;
  const g = await first<any>(c.env.DB, "SELECT * FROM guarantee_cases WHERE id=?", c.req.param("id"));
  if (!g) return c.json({ error: "not_found" }, 404);
  if (g.status !== "open") return c.json({ error: "conflict", message: `Already ${g.status}` }, 409);
  const claim = await first<any>(c.env.DB, "SELECT * FROM claims WHERE id=?", g.claim_id);
  if (input.resolution === "points_credit" && !(input.points && input.points > 0))
    return c.json({ error: "validation", message: "Enter points greater than 0 for a points credit" }, 422);
  if (input.resolution === "rebook" && !input.note)
    return c.json({ error: "validation", message: "Add rebook instructions for the customer/vendor" }, 422);
  if (input.resolution === "refund") {
    if (!claim || !(claim.amount_paid_paisa > 0))
      return c.json({ error: "conflict", message: "No money was paid through SaveGara on this claim — use points credit/rebook/reject, not refund" }, 409);
    if (!["held", "released"].includes(claim.payout_status))
      return c.json({ error: "conflict", message: `Payout is ${claim.payout_status}; refund cannot be created here (paid-out needs vendor recovery first)` }, 409);
  }
  const now = nowIso();
  const upd = await run(c.env.DB, `UPDATE guarantee_cases SET status=?, resolved_by=?, resolution_note=?,
      assigned_to=?, priority=?, vendor_response=?, updated_at=? WHERE id=? AND status='open'`,
    input.resolution, c.get("session")!.nexusUserId, input.note ?? null,
    input.assignedTo === undefined ? g.assigned_to : input.assignedTo,
    input.priority ?? g.priority, input.vendorResponse ?? g.vendor_response, now, g.id);
  if (!upd?.meta?.changes) return c.json({ error: "conflict", message: "Case already resolved — refresh" }, 409);
  if (input.resolution === "points_credit" && (input.points ?? 0) > 0) {
    await recordPoints(c.env.DB, g.user_id, input.points ?? 0, "guarantee", "guarantee_case", g.id,
      { note: input.note ?? null, actorKind: "nexus",
        actorId: c.get("session")!.nexusUserId });
  }
  if (input.resolution === "refund")
    await run(c.env.DB, "UPDATE claims SET payout_status='refund_due', status='disputed', updated_at=? WHERE id=? AND amount_paid_paisa>0 AND payout_status IN ('held','released')", now, g.claim_id);
  if (input.resolution === "rebook" && claim)
    await notify(c.env.DB, "vendor", claim.vendor_id, "guarantee_rebook", "Purchase Guarantee: rebook customer",
      input.note ?? "Nexus resolved this case as a rebook.", "guarantee_case", g.id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "guarantee_resolved", "guarantee_case", g.id, null, input.note ?? input.resolution);
  await notify(c.env.DB, "customer", g.user_id, "guarantee_resolved", `Purchase Guarantee: ${input.resolution.replaceAll("_", " ")}`,
    input.note ?? "Nexus resolved your case.", "guarantee_case", g.id);
  return c.json({ ok: true, resolution: input.resolution,
    next: input.resolution === "refund" ? "Refund is now in Money → Payouts & refunds." : undefined });
});
app.patch("/api/v1/nexus/guarantee/:id", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    assignedTo: z.string().trim().max(80).nullable().optional(),
    priority: z.enum(SUPPORT_PRIORITIES).optional(),
    dueAt: z.string().datetime().nullable().optional(),
    vendorResponse: z.string().trim().max(1000).optional() }));
  if (isResponse(input)) return input;
  const g = await first<any>(c.env.DB, "SELECT * FROM guarantee_cases WHERE id=?", c.req.param("id"));
  if (!g) return c.json({ error: "not_found" }, 404);
  await run(c.env.DB, `UPDATE guarantee_cases SET assigned_to=?, priority=?, due_at=?,
      vendor_response=?, updated_at=? WHERE id=?`,
    input.assignedTo === undefined ? g.assigned_to : input.assignedTo,
    input.priority ?? g.priority, input.dueAt === undefined ? g.due_at : input.dueAt,
    input.vendorResponse ?? g.vendor_response, nowIso(), g.id);
  return c.json({ ok: true });
});
app.post("/api/v1/claims/:id/guarantee", requireKind("customer"), async (c) => {
  const input = await body(c, z.object({ reason: z.string().trim().min(5).max(1000) }));
  if (isResponse(input)) return input;
  const claim = await first<any>(c.env.DB, "SELECT * FROM claims WHERE id=? AND user_id=?", c.req.param("id"), c.get("session")!.userId);
  if (!claim) return c.json({ error: "not_found" }, 404);
  const open = await first(c.env.DB,
    "SELECT id FROM guarantee_cases WHERE claim_id=? AND status='open'", claim.id);
  if (open) return c.json({ error: "conflict", message: "A guarantee case is already open for this claim" }, 409);
  const assignee = await leastLoadedNexusAssignee(c.env.DB,
    ["finance_admin", "platform_admin", "nexus_super_admin", "support_admin"]);
  const id = newId("gua"), now = nowIso();
  await run(c.env.DB, `INSERT INTO guarantee_cases
    (id, claim_id, user_id, reason, status, priority, assigned_to, due_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'open', 'high', ?, ?, ?, ?)`, id, claim.id, claim.user_id, input.reason,
    assignee?.id ?? null, new Date(Date.now() + 24 * 3600_000).toISOString(), now, now);
  await notify(c.env.DB, "nexus", "nexus", "guarantee_case", "Purchase Guarantee case opened", input.reason, "guarantee_case", id);
  await notify(c.env.DB, "vendor", claim.vendor_id, "guarantee_case",
    "Purchase Guarantee case opened", "Nexus is checking this claim. Reply in claim messages with evidence.",
    "guarantee_case", id);
  return c.json({ ok: true, id, assignedName: assignee?.name ?? null,
    message: "Guarantee case opened — Nexus checks the claim/payment and vendor response, then refunds, rebooks or credits points if the vendor dishonoured the deal." }, 201);
});
app.post("/api/v1/nexus/community/:id/moderate", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({ approve: z.boolean(),
    reason: z.string().trim().max(500).optional(),
    assignedTo: z.string().trim().max(80).nullable().optional() }));
  if (isResponse(input)) return input;
  const row = await first<any>(c.env.DB, "SELECT * FROM community_deals WHERE id=?", c.req.param("id"));
  if (!row) return c.json({ error: "not_found" }, 404);
  if (row.status !== "pending")
    return c.json({ error: "conflict", message: `Already ${row.status} — scout points are awarded once only` }, 409);
  const now = nowIso(), actor = c.get("session")!.nexusUserId!;
  const upd = await run(c.env.DB, `UPDATE community_deals SET status=?, assigned_to=?, reviewed_by=?,
      review_reason=?, reviewed_at=?, updated_at=? WHERE id=? AND status='pending'`,
    input.approve ? "approved" : "rejected",
    input.assignedTo === undefined ? row.assigned_to : input.assignedTo,
    actor, input.reason ?? null, now, now, row.id);
  if (!upd?.meta?.changes) return c.json({ error: "conflict", message: "Already moderated — refresh" }, 409);
  if (input.approve) {
    await recordPoints(c.env.DB, row.user_id, 25, "community_scout", "community_deal", row.id,
      { actorKind: "nexus", actorId: actor });
  }
  await audit(c.env.DB, actor, input.approve ? "community_approved" : "community_rejected",
    "community_deal", row.id, null, input.reason ?? row.title);
  await notify(c.env.DB, "customer", row.user_id, "community_moderated",
    input.approve ? "Your spotted deal is live +25 points 🎉" : "Spotted deal not approved",
    input.reason ?? row.title, "community_deal", row.id);
  return c.json({ ok: true, status: input.approve ? "approved" : "rejected" });
});
app.post("/api/v1/nexus/reviews/:id/moderate", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({ action: z.enum(["publish", "hide"]),
    reason: z.string().trim().max(500).optional(),
    assignedTo: z.string().trim().max(80).nullable().optional() }));
  if (isResponse(input)) return input;
  const row = await first<any>(c.env.DB, "SELECT * FROM reviews WHERE id=?", c.req.param("id"));
  if (!row) return c.json({ error: "not_found" }, 404);
  const now = nowIso(), actor = c.get("session")!.nexusUserId!;
  await run(c.env.DB, `UPDATE reviews SET status=?, assigned_to=?, moderated_by=?,
      moderation_reason=?, moderated_at=? WHERE id=?`,
    input.action === "publish" ? "published" : "hidden",
    input.assignedTo === undefined ? row.assigned_to : input.assignedTo,
    actor, input.reason ?? null, now, row.id);
  await audit(c.env.DB, actor, `review_${input.action}`, "review", row.id, row.vendor_id, input.reason ?? null);
  return c.json({ ok: true, status: input.action === "publish" ? "published" : "hidden" });
});
app.post("/api/v1/nexus/deal-reports/:id/resolve", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    action: z.enum(["resolved", "dismissed"]),
    resolution: z.string().trim().min(3).max(500),
    pauseDeal: z.boolean().optional(), restoreDeal: z.boolean().optional(),
    assignedTo: z.string().trim().max(80).nullable().optional() }));
  if (isResponse(input)) return input;
  const row = await first<any>(c.env.DB, "SELECT * FROM deal_reports WHERE id=?", c.req.param("id"));
  if (!row) return c.json({ error: "not_found" }, 404);
  if (row.status !== "open") return c.json({ error: "conflict", message: `Already ${row.status}` }, 409);
  const now = nowIso(), actor = c.get("session")!.nexusUserId!;
  await run(c.env.DB, `UPDATE deal_reports SET status=?, assigned_to=?, resolved_by=?,
      resolution=?, resolved_at=? WHERE id=?`, input.action,
    input.assignedTo === undefined ? row.assigned_to : input.assignedTo,
    actor, input.resolution, now, row.id);
  if (row.deal_id && input.pauseDeal)
    await run(c.env.DB, "UPDATE deals SET status='paused', paused_reason=?, updated_at=? WHERE id=?",
      `Paused by Nexus: ${input.resolution}`, now, row.deal_id);
  if (row.deal_id && input.restoreDeal)
    await run(c.env.DB, `UPDATE deals SET status='live', paused_reason=NULL, updated_at=?
      WHERE id=? AND status='paused' AND paused_reason LIKE 'Paused:%report%'`,
      now, row.deal_id);
  await audit(c.env.DB, actor, `deal_report_${input.action}`, "deal_report", row.id, null, input.resolution);
  await notify(c.env.DB, "customer", row.user_id, "deal_report_resolved",
    "Deal report checked", input.resolution, "deal_report", row.id);
  return c.json({ ok: true, status: input.action });
});


// ---------------------------------------------------------------- Batch D: vendor analytics/business/staff/API + Plus promo
app.get("/api/v1/vendor/analytics", requireKind("vendor"), async (c) => {
  const vendorId = c.get("session")!.vendorId!;
  const rows = await all<any>(c.env.DB,
    `SELECT cl.*, d.title, d.peak_price_paisa, d.off_peak_price_paisa FROM claims cl JOIN deals d ON d.id=cl.deal_id
     WHERE cl.vendor_id=? ORDER BY cl.created_at`, vendorId);
  const redeemed = rows.filter((r) => r.status === "redeemed");
  const amount = (r: any) => (r.fee_status === "paid" || r.fee_status === "refund_due")
    ? (r.balance_due_paisa ?? 0)
    : (r.amount_paid_paisa ?? 0) + (r.balance_due_paisa ?? 0);
  const ktmHour = (iso: string) => new Date(Date.parse(iso) + (5 * 60 + 45) * 60_000).getUTCHours();
  const ktmDay = (iso: string) => new Date(Date.parse(iso) + (5 * 60 + 45) * 60_000).getUTCDay();
  const hourly = Array.from({ length: 24 }, (_, h) => ({ hour: h, redeemed: 0, salesPaisa: 0 }));
  const weekday = Array.from({ length: 7 }, (_, d) => ({ day: d, redeemed: 0, salesPaisa: 0 }));
  let peak = { redeemed: 0, salesPaisa: 0 }, offPeak = { redeemed: 0, salesPaisa: 0 };
  for (const r of redeemed) {
    const at = r.redeemed_at ?? r.created_at, h = ktmHour(at), d = ktmDay(at);
    hourly[h].redeemed++; hourly[h].salesPaisa += amount(r);
    weekday[d].redeemed++; weekday[d].salesPaisa += amount(r);
    const bucket = h >= 17 && h < 21 ? peak : offPeak;
    bucket.redeemed++; bucket.salesPaisa += amount(r);
  }
  const period = (days: number) => {
    const since = Date.now() - days * 86_400_000;
    const inP = redeemed.filter((r) => Date.parse(r.redeemed_at ?? r.created_at) >= since);
    return { redeemed: inP.length, salesPaisa: inP.reduce((s, r) => s + amount(r), 0) };
  };
  const customers = new Map<string, number>();
  for (const r of redeemed) customers.set(r.user_id, (customers.get(r.user_id) ?? 0) + 1);
  const repeatCustomers = [...customers.values()].filter((n) => n > 1).length;
  const byOffer = Object.values(redeemed.reduce((acc: any, r) => {
    acc[r.title] ??= { title: r.title, redeemed: 0, salesPaisa: 0, claims: 0 };
    acc[r.title].redeemed++; acc[r.title].salesPaisa += amount(r); return acc;
  }, {}));
  for (const r of rows) { const o: any = byOffer.find((x: any) => x.title === r.title); if (o) o.claims++; }
  const last7 = period(7), prev7rows = redeemed.filter((r) => {
    const t = Date.parse(r.redeemed_at ?? r.created_at);
    return t >= Date.now() - 14 * 86_400_000 && t < Date.now() - 7 * 86_400_000;
  });
  const recommendations: string[] = [];
  if (!redeemed.length) recommendations.push("No redemptions yet — publish a sharp off-peak offer and share your vendor QR/poster.");
  if (offPeak.redeemed < peak.redeemed) recommendations.push("Off-peak is quieter than peak — add an off-peak price to fill empty slots.");
  if (rows.length && redeemed.length / rows.length < 0.5) recommendations.push("Many claims are not redeemed — check slot times, reminders and counter code process.");
  if (repeatCustomers) recommendations.push(`${repeatCustomers} repeat customer(s) — a Plus member price can lock them in.`);
  const ktmDate=(iso:string)=>new Date(Date.parse(iso)+(5*60+45)*60_000).toISOString().slice(0,10);
  const series=(count:number,stepDays:number,label:(d:Date)=>string)=>{
    const out:any[]=[]; const today=new Date(Date.now()+(5*60+45)*60_000);
    for(let i=count-1;i>=0;i--){const end=new Date(today);end.setUTCDate(end.getUTCDate()-i*stepDays);
      const start=new Date(end);start.setUTCDate(start.getUTCDate()-(stepDays-1));
      const a=start.toISOString().slice(0,10),b=end.toISOString().slice(0,10);
      const rowsIn=redeemed.filter(r=>{const d=ktmDate(r.redeemed_at??r.created_at);return d>=a&&d<=b;});
      out.push({label:label(end),from:a,to:b,redeemed:rowsIn.length,salesPaisa:rowsIn.reduce((x,r)=>x+amount(r),0)});}
    return out;};
  const daily=series(14,1,d=>d.toISOString().slice(5,10));
  const weekly=series(8,7,d=>d.toISOString().slice(5,10));
  const monthly=series(6,30,d=>d.toISOString().slice(0,7));
  const totalSales=redeemed.reduce((x,r)=>x+amount(r),0);
  const bestSellers=[...byOffer].sort((a:any,b:any)=>b.salesPaisa-a.salesPaisa)
    .map((o:any)=>({...o,sharePct:totalSales?Math.round(o.salesPaisa/totalSales*100):0}));
  const trend=(rows:any[])=>{const cur=rows.at(-1)?.salesPaisa??0,prev=rows.at(-2)?.salesPaisa??0;
    return {currentPaisa:cur,previousPaisa:prev,changePct:prev?Math.round((cur-prev)/prev*100):null};};
  return c.json({
    daily,weekly,monthly,bestSellers,
    trends:{daily:trend(daily),weekly:trend(weekly),monthly:trend(monthly)},
    periods: { today: period(1), week: last7, month: period(30), quarter: period(90), year: period(365),
      total: { redeemed: redeemed.length, salesPaisa: redeemed.reduce((s, r) => s + amount(r), 0) } },
    growthWeekPct: prev7rows.length ? Math.round(((last7.redeemed - prev7rows.length) / prev7rows.length) * 100) : null,
    averageOrderPaisa: redeemed.length ? Math.round(redeemed.reduce((s, r) => s + amount(r), 0) / redeemed.length) : 0,
    claims: rows.length, redeemed: redeemed.length,
    conversionPct: rows.length ? Math.round((redeemed.length / rows.length) * 100) : 0,
    hourly, weekday, peak, offPeak, byOffer, repeatCustomers,
    forecastNext7DaysRedeemed: Math.round(last7.redeemed * 1.0),
    recommendations,
    note: "Real claims/redemptions only (Kathmandu time). Forecast = last 7 days repeated, labelled as such.",
  });
});
// Resolve a pasted Google Maps short link (maps.app.goo.gl) to coordinates.
// No Maps API key: follow redirects only, exact Google host allowlist,
// https only, no response body read — not a general URL fetcher.
const GOOGLE_MAP_HOSTS = new Set(["maps.app.goo.gl", "goo.gl", "www.google.com", "google.com", "maps.google.com"]);
function googleMapUrlAllowed(u: URL): boolean {
  if (u.protocol !== "https:" || !GOOGLE_MAP_HOSTS.has(u.hostname.toLowerCase())) return false;
  if (u.hostname.endsWith("google.com") && !u.pathname.startsWith("/maps")) return false;
  if (u.hostname === "goo.gl" && !u.pathname.startsWith("/maps")) return false;
  return true;
}
app.post("/api/v1/vendor/location/resolve-link", requireKind("vendor"), async (c) => {
  const input = await body(c, z.object({ url: z.string().trim().min(8).max(2048),
    referenceLat: z.number().min(-90).max(90).optional(),
    referenceLng: z.number().min(-180).max(180).optional() }));
  if (isResponse(input)) return input;
  const reference = input.referenceLat != null && input.referenceLng != null
    ? { lat: input.referenceLat, lng: input.referenceLng } : undefined;
  const direct = parseLocationInput(input.url, reference);
  if (direct) return c.json({ ok: true, pin: direct });
  if (!isGoogleShortMapLink(input.url))
    return c.json({ error: "validation",
      message: "No exact pin in that link. Paste a Google Maps link, Plus Code, or coordinates." }, 422);
  let current: URL;
  try { current = new URL(input.url); } catch {
    return c.json({ error: "validation", message: "That link is not valid." }, 422);
  }
  for (let hop = 0; hop < 6; hop++) {
    if (!googleMapUrlAllowed(current))
      return c.json({ error: "validation", message: "Only Google Maps links can be resolved." }, 422);
    let res: Response;
    try {
      res = await fetch(current.toString(), { redirect: "manual",
        signal: AbortSignal.timeout(5000),
        headers: { accept: "text/html", "user-agent": "SaveGara/1.0 (+https://savegara.com)" } });
    } catch {
      return c.json({ error: "unavailable",
        message: "Could not open that short link. Open it in Google Maps, then copy the full link, Plus Code, or coordinates." }, 502);
    }
    const location = res.headers.get("location");
    await res.body?.cancel().catch(() => {});
    const candidate = location ? new URL(location, current).toString() : (res.url || current.toString());
    const parsed = parseLocationInput(candidate, reference);
    if (parsed) return c.json({ ok: true, pin: parsed });
    if (!location || res.status < 300 || res.status >= 400) break;
    current = new URL(location, current);
  }
  return c.json({ error: "validation",
    message: "That short link did not reveal an exact pin. Open it in Google Maps, then copy the full link, Plus Code, or coordinates." }, 422);
});
/** Reject shop pins outside Nepal: GPS pins where the vendor IS, not
 *  where the shop is (e.g. owner abroad) — such a pin (Plus Code like
 *  9FFW822P+JR = Stockholm) silently hides every deal from Nearby. */
function branchPinError(lat: number | null | undefined, lng: number | null | undefined): string | null {
  if ((lat == null) !== (lng == null)) return "Set both latitude and longitude, or neither.";
  if (lat != null && lng != null && isOutsideNepalPin(lat, lng))
    return `That pin (${encodePlusCode(lat, lng)}) is outside Nepal, so Nearby in Nepal would never show your deals. GPS pins where you are now — if you are not at the shop, search your shop area on the map and click the shop instead.`;
  return null;
}
app.get("/api/v1/vendor/branches", requireKind("vendor"), async (c) => {
  const rows = await all<any>(c.env.DB, "SELECT * FROM vendor_branches WHERE vendor_id=? ORDER BY is_primary DESC, created_at", c.get("session")!.vendorId);
  return c.json({ branches: rows.map((b) => { const a = { area: b.area ?? undefined, city: b.city,
    municipality: b.municipality ?? undefined, ward: b.ward ?? undefined, tole: b.tole ?? undefined,
    landmark: b.landmark ?? undefined, directionsNote: b.directions_note ?? undefined,
    address: b.address ?? undefined, latitude: b.lat ?? undefined, longitude: b.lng ?? undefined,
    plusCode: b.plus_code || (b.lat != null && b.lng != null ? encodePlusCode(b.lat, b.lng) : undefined) };
    return { id: b.id, name: b.name, phone: b.phone, lat: b.lat ?? undefined, lng: b.lng ?? undefined,
      pinOutsideNepal: b.lat != null && b.lng != null && isOutsideNepalPin(b.lat, b.lng),
      ...a, formatted: formatNepalAddress(a), directionsUrl: googleDirectionsUrl(a), isPrimary: !!b.is_primary }; }) });
});
app.post("/api/v1/vendor/branches", requireKind("vendor"), async (c) => {
  const input = await body(c, z.object({ name: z.string().trim().min(2).max(120), area: z.string().trim().max(80).optional(),
    city: z.string().trim().max(80).default("Kathmandu Valley"), address: z.string().trim().max(300).optional(),
    municipality: z.string().trim().max(80).optional(), ward: z.string().trim().max(20).optional(),
    tole: z.string().trim().max(80).optional(), landmark: z.string().trim().max(160).optional(),
    directionsNote: z.string().trim().max(300).optional(),
    phone: z.string().trim().max(30).optional(),
    lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional() }));
  if (isResponse(input)) return input;
  const pinError = branchPinError(input.lat, input.lng);
  if (pinError) return c.json({ error: "validation", message: pinError }, 422);
  const id = newId("brn"), now = nowIso();
  await run(c.env.DB, `INSERT INTO vendor_branches (id, vendor_id, name, area, city, address, municipality, ward, tole, landmark, directions_note, plus_code, phone, lat, lng, is_primary, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`, id, c.get("session")!.vendorId, input.name, input.area ?? null,
    input.city, input.address ?? null, input.municipality ?? null, input.ward ?? null, input.tole ?? null,
    input.landmark ?? null, input.directionsNote ?? null,
    input.lat != null && input.lng != null ? encodePlusCode(input.lat, input.lng) : null,
    input.phone ?? null, input.lat ?? null, input.lng ?? null, now, now);
  return c.json({ ok: true, branchId: id }, 201);
});
app.patch("/api/v1/vendor/branches/:id", requireKind("vendor"), async (c) => {
  const input = await body(c, z.object({ name: z.string().trim().min(2).max(120).optional(),
    area: z.string().trim().max(80).optional(), city: z.string().trim().max(80).optional(),
    address: z.string().trim().max(300).optional(), phone: z.string().trim().max(30).optional(),
    municipality: z.string().trim().max(80).optional(), ward: z.string().trim().max(20).optional(),
    tole: z.string().trim().max(80).optional(), landmark: z.string().trim().max(160).optional(),
    directionsNote: z.string().trim().max(300).optional(),
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional() }));
  if (isResponse(input)) return input;
  const b = await first<any>(c.env.DB, "SELECT * FROM vendor_branches WHERE id=? AND vendor_id=?",
    c.req.param("id"), c.get("session")!.vendorId);
  if (!b) return c.json({ error: "not_found" }, 404);
  const newLat = input.lat === undefined ? b.lat : input.lat;
  const newLng = input.lng === undefined ? b.lng : input.lng;
  if (input.lat !== undefined || input.lng !== undefined) {
    const pinError = branchPinError(newLat, newLng);
    if (pinError) return c.json({ error: "validation", message: pinError }, 422);
  }
  await run(c.env.DB, `UPDATE vendor_branches SET name=?, area=?, city=?, address=?, municipality=?, ward=?, tole=?, landmark=?, directions_note=?, plus_code=?, phone=?, lat=?, lng=?, updated_at=? WHERE id=?`,
    input.name ?? b.name, input.area ?? b.area, input.city ?? b.city, input.address ?? b.address,
    input.municipality ?? b.municipality, input.ward ?? b.ward, input.tole ?? b.tole,
    input.landmark ?? b.landmark, input.directionsNote ?? b.directions_note,
    newLat != null && newLng != null ? encodePlusCode(newLat, newLng) : (input.lat === null || input.lng === null ? null : b.plus_code),
    input.phone ?? b.phone, newLat, newLng, nowIso(), b.id);
  return c.json({ ok: true });
});
app.delete("/api/v1/vendor/branches/:id", requireKind("vendor"), async (c) => {
  const b = await first<any>(c.env.DB, "SELECT * FROM vendor_branches WHERE id=? AND vendor_id=?", c.req.param("id"), c.get("session")!.vendorId);
  if (!b) return c.json({ error: "not_found" }, 404);
  if (b.is_primary) return c.json({ error: "validation", message: "Primary branch cannot be deleted" }, 422);
  await run(c.env.DB, "DELETE FROM vendor_branches WHERE id=?", b.id);
  return c.json({ ok: true });
});
function requireVendorRole(c: AppContext, roles: string[]) {
  return roles.includes(c.get("session")!.vendorRole ?? "");
}
app.get("/api/v1/vendor/staff", requireKind("vendor"), async (c) => {
  const rows = await all<any>(c.env.DB, "SELECT id,name,email,role,status,created_at FROM vendor_staff WHERE vendor_id=? ORDER BY created_at", c.get("session")!.vendorId);
  return c.json({ staff: rows.map((s) => ({ id: s.id, name: s.name, email: s.email, role: s.role, status: s.status, createdAt: s.created_at })) });
});
app.post("/api/v1/vendor/staff", requireKind("vendor"), async (c) => {
  if (!requireVendorRole(c, ["owner", "manager"])) return c.json({ error: "forbidden", message: "Owner/manager only" }, 403);
  const input = await body(c, z.object({ name: z.string().trim().min(2).max(80), email: emailSchema,
    password: passwordSchema, role: z.enum(["manager", "staff", "viewer"]).default("staff") }));
  if (isResponse(input)) return input;
  const existing = await first(c.env.DB, "SELECT id FROM vendor_staff WHERE vendor_id=? AND email=?", c.get("session")!.vendorId, input.email);
  if (existing) return c.json({ error: "conflict", message: "Staff email already exists for this vendor" }, 409);
  const id = newId("stf"), now = nowIso();
  await run(c.env.DB, `INSERT INTO vendor_staff (id, vendor_id, name, email, password_hash, role, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, id, c.get("session")!.vendorId, input.name, input.email,
    await hashPassword(input.password), input.role ?? "support_admin", now, now);
  return c.json({ ok: true, staffId: id }, 201);
});
app.patch("/api/v1/vendor/staff/:id", requireKind("vendor"), async (c) => {
  if (!requireVendorRole(c, ["owner"])) return c.json({ error: "forbidden", message: "Owner only" }, 403);
  const input = await body(c, z.object({ role: z.enum(["manager", "staff", "viewer"]).optional(),
    status: z.enum(["active", "disabled"]).optional() }));
  if (isResponse(input)) return input;
  const s = await first<any>(c.env.DB, "SELECT * FROM vendor_staff WHERE id=? AND vendor_id=?", c.req.param("id"), c.get("session")!.vendorId);
  if (!s || s.role === "owner") return c.json({ error: "not_found", message: "Staff not found or owner cannot be changed" }, 404);
  await run(c.env.DB, "UPDATE vendor_staff SET role=?, status=?, updated_at=? WHERE id=?",
    input.role ?? s.role, input.status ?? s.status, nowIso(), s.id);
  return c.json({ ok: true });
});
app.get("/api/v1/vendor/api-keys", requireKind("vendor"), async (c) => {
  const rows = await all<any>(c.env.DB, "SELECT id,name,key_prefix,scopes_json,rate_limit_per_minute,last_used_at,revoked_at,created_at FROM api_keys WHERE vendor_id=? ORDER BY created_at DESC", c.get("session")!.vendorId);
  const hooks = await all<any>(c.env.DB, "SELECT id,url,events_json,status,created_at FROM webhooks WHERE vendor_id=?", c.get("session")!.vendorId);
  return c.json({ keys: rows.map((k) => ({ id: k.id, name: k.name, keyPrefix: k.key_prefix, scopes: parseJson(k.scopes_json),
      rateLimitPerMinute: k.rate_limit_per_minute, lastUsedAt: k.last_used_at, revokedAt: k.revoked_at, createdAt: k.created_at })),
    webhooks: hooks.map((w) => ({ id: w.id, url: w.url, events: parseJson(w.events_json), status: w.status })) });
});
app.post("/api/v1/vendor/api-keys", requireKind("vendor"), async (c) => {
  if (!requireVendorRole(c, ["owner", "manager"])) return c.json({ error: "forbidden", message: "Owner/manager only" }, 403);
  const input = await body(c, z.object({ name: z.string().trim().min(2).max(80),
    scopes: z.array(z.enum(["offers:read", "offers:write", "orders:read", "orders:redeem"])).default(["offers:read", "orders:read"]) }));
  if (isResponse(input)) return input;
  const { randomToken } = await import("./lib");
  const secret = `sg_live_${randomToken(24)}`;
  const id = newId("key");
  await run(c.env.DB, `INSERT INTO api_keys (id, vendor_id, name, key_prefix, key_hash, scopes_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`, id, c.get("session")!.vendorId, input.name, secret.slice(0, 14),
    await sha256Hex(secret), JSON.stringify(input.scopes ?? []), nowIso());
  return c.json({ ok: true, id, apiKey: secret, note: "Shown once — store it securely. Only its hash is kept." }, 201);
});
app.post("/api/v1/vendor/api-keys/:id/revoke", requireKind("vendor"), async (c) => {
  await run(c.env.DB, "UPDATE api_keys SET revoked_at=? WHERE id=? AND vendor_id=?", nowIso(), c.req.param("id"), c.get("session")!.vendorId);
  return c.json({ ok: true });
});
app.post("/api/v1/vendor/webhooks", requireKind("vendor"), async (c) => {
  if (!requireVendorRole(c, ["owner", "manager"])) return c.json({ error: "forbidden" }, 403);
  const input = await body(c, z.object({ url: z.string().trim().url().refine((u) => u.startsWith("https://"), "https webhook URL"),
    events: z.array(z.enum(WEBHOOK_EVENTS)).min(1) }));
  if (isResponse(input)) return input;
  if (!webhookUrlSafe(input.url))
    return c.json({ error: "validation", message: "Webhook URL must be a public https address" }, 422);
  const { randomToken } = await import("./lib");
  const secret = randomToken(24), id = newId("whk");
  await run(c.env.DB, `INSERT INTO webhooks (id, vendor_id, url, events_json, secret_hash, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'active', ?)`, id, c.get("session")!.vendorId, input.url,
    JSON.stringify(input.events), await sha256Hex(secret), nowIso());
  return c.json({ ok: true, id, signingSecret: secret, note: "Shown once. Deliveries are POSTed with header x-savegara-signature: sha256=HMAC_SHA256(SHA256(secret), body). Failed deliveries retry with backoff (1m, 5m, 15m, 1h, 4h), then stop; retry manually from Business > API keys & webhooks." }, 201);
});
// API-key authenticated read (vendor integration surface, rate-limited + logged)
app.get("/api/v1/integration/offers", async (c) => {
  const started = Date.now();
  const key = c.req.header("x-api-key") ?? "";
  const row = key ? await first<any>(c.env.DB, "SELECT * FROM api_keys WHERE key_hash=? AND revoked_at IS NULL", await sha256Hex(key)) : null;
  const log = async (status: number, error?: string) => {
    try { await run(c.env.DB, `INSERT INTO api_request_logs (id, api_key_id, method, path, status_code, latency_ms, error, created_at)
      VALUES (?, ?, 'GET', '/api/v1/integration/offers', ?, ?, ?, ?)`,
      newId("log"), row?.id ?? null, status, Date.now() - started, error ?? null, nowIso()); } catch { /* log best effort */ }
  };
  if (!row) { await log(401, "bad_key"); return c.json({ error: "unauthorized", message: "Valid x-api-key required" }, 401); }
  const scopes = parseJson(row.scopes_json) ?? [];
  if (!scopes.includes("offers:read")) { await log(403, "scope"); return c.json({ error: "forbidden", message: "offers:read scope required" }, 403); }
  const recent = await first<any>(c.env.DB,
    "SELECT COUNT(*) n FROM api_request_logs WHERE api_key_id=? AND created_at > ?", row.id, new Date(Date.now() - 60_000).toISOString());
  if ((recent?.n ?? 0) >= (row.rate_limit_per_minute ?? 60)) { await log(429, "rate"); return c.json({ error: "rate_limited" }, 429); }
  await run(c.env.DB, "UPDATE api_keys SET last_used_at=? WHERE id=?", nowIso(), row.id);
  const deals = await all<any>(c.env.DB, `${DEAL_SELECT} WHERE d.vendor_id=? AND d.deleted_at IS NULL`, row.vendor_id);
  await log(200);
  return c.json({ offers: deals.map(mapDeal) });
});
// Plus promo codes + Nexus settings (prices / payment details / founding test)
app.post("/api/v1/nexus/plus/promos", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({ code: z.string().trim().min(3).max(40).transform((v) => v.toUpperCase()),
    trialDays: z.number().int().min(1).max(90).optional(), percentOff: z.number().int().min(1).max(90).optional(),
    maxRedemptions: z.number().int().positive().optional(), expiresAt: z.string().datetime().optional() }));
  if (isResponse(input)) return input;
  if (!input.trialDays && !input.percentOff) return c.json({ error: "validation", message: "Set trial days or percent off" }, 422);
  const id = newId("promo");
  try {
    await run(c.env.DB, `INSERT INTO plus_promo_codes (id, code, trial_days, percent_off, max_redemptions, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`, id, input.code, input.trialDays ?? null, input.percentOff ?? null,
      input.maxRedemptions ?? null, input.expiresAt ?? null, nowIso());
  } catch { return c.json({ error: "conflict", message: "Promo code already exists" }, 409); }
  return c.json({ ok: true, id, code: input.code }, 201);
});
app.post("/api/v1/plus/promo/redeem", requireKind("customer"), async (c) => {
  const input = await body(c, z.object({ code: z.string().trim().min(3).max(40).transform((v) => v.toUpperCase()) }));
  if (isResponse(input)) return input;
  const userId = c.get("session")!.userId!;
  if (await activePlus(c.env.DB, userId)) return c.json({ error: "conflict", message: "Plus already active" }, 409);
  const promo = await first<any>(c.env.DB, "SELECT * FROM plus_promo_codes WHERE code=?", input.code);
  if (!promo) return c.json({ error: "not_found", message: "Promo code not found" }, 404);
  if (promo.expires_at && promo.expires_at < nowIso()) return c.json({ error: "expired", message: "Promo expired" }, 400);
  if (promo.max_redemptions != null && promo.redeemed_count >= promo.max_redemptions)
    return c.json({ error: "conflict", message: "Promo fully redeemed" }, 409);
  const used = await first(c.env.DB, "SELECT id FROM plus_subscriptions WHERE user_id=? AND promo_code_id=?", userId, promo.id);
  if (used) return c.json({ error: "conflict", message: "You already used this promo" }, 409);
  const now = nowIso();
  await run(c.env.DB, "UPDATE plus_promo_codes SET redeemed_count=redeemed_count+1 WHERE id=?", promo.id);
  if (promo.trial_days) {
    const expires = new Date(Date.now() + promo.trial_days * 86_400_000).toISOString();
    const subId = newId("plus");
    await run(c.env.DB, `INSERT INTO plus_subscriptions (id, user_id, plan, price_paisa, status, promo_code_id, starts_at, expires_at, created_at, updated_at)
      VALUES (?, ?, 'trial', 0, 'active', ?, ?, ?, ?, ?)`, subId, userId, promo.id, now, expires, now, now);
    await notify(c.env.DB, "customer", userId, "plus_trial", `Plus trial active ${promo.trial_days} days 🎉`, `Until ${expires.slice(0, 10)}`, "plus_subscription", subId);
    return c.json({ ok: true, kind: "trial", trialDays: promo.trial_days, expiresAt: expires,
      message: `SaveGara Plus trial active for ${promo.trial_days} days 🎉` }, 201);
  }
  const prices = await plusPrices(c.env.DB);
  const discounted = Math.round(prices.monthlyPaisa * (100 - promo.percent_off) / 100);
  return c.json({ ok: true, kind: "percent_off", percentOff: promo.percent_off,
    monthlyPricePaisa: discounted, message: `${promo.percent_off}% off — pay ${Math.round(discounted / 100)} NPR for monthly Plus and submit the transaction ID.` });
});

app.get("/api/v1/nexus/company-profile", requireKind("nexus"), async (c) => c.json({
  profile: await companyProfile(c.env.DB),
  publicProfile: publicCompanyProfile(await companyProfile(c.env.DB)),
  guidance: "One central profile: invoices, Plus payment details, customer footer, support and vendor communication read from here. Owner contact stays private unless Show owner publicly is on. Confirm legal/PAN/VAT details before live invoices.",
}));
app.put("/api/v1/nexus/company-profile", requireKind("nexus"), async (c) => {
  const rawInput = await body(c, companyProfileSchema); if (isResponse(rawInput)) return rawInput;
  const input = companyProfileSchema.parse(rawInput);
  for (const k of ["supportEmail", "vendorEmail", "financeEmail", "grievanceEmail", "ownerEmail"] as const)
    if (input[k] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input[k]))
      return c.json({ error: "validation", message: `${k} is not a valid email` }, 422);
  const by = c.get("session")!.nexusUserId!;
  await saveSiteSetting(c.env.DB, "company_profile", input, by);
  // Keep legacy keys in sync for any older reader; central profile wins.
  await saveSiteSetting(c.env.DB, "invoice_profile", {
    legalName: input.legalName, address: publicCompanyProfile(input).address,
    panVat: input.panVat, registration: input.registration,
    email: input.financeEmail || input.supportEmail, phone: input.supportPhone,
    issuedBy: input.issuedBy, vatRegistered: input.vatRegistered,
    paymentInstructions: input.paymentInstructions, bankName: input.bankName,
    accountName: input.accountName, accountNumber: input.accountNumber,
    esewa: input.esewa, khalti: input.khalti, fonepay: input.fonepay }, by);
  await saveSiteSetting(c.env.DB, "payment_details", companyPaymentDetails(input) ?? {}, by);
  await audit(c.env.DB, by, "company_profile_updated", "site_settings", "company_profile", null,
    "Central company/contact/payment profile updated");
  return c.json({ ok: true, profile: input, publicProfile: publicCompanyProfile(input),
    message: "Company profile saved — invoices, Plus payments, footer and support now use it." });
});

// ---- Site text CMS: every app line editable in Nexus, no Git needed ----
// Defaults live in shared/site-text.ts; only overrides are stored.
app.get("/api/v1/nexus/site-texts", requireKind("nexus"), async (c) => {
  const overrides = await siteTextOverrides(c.env.DB);
  return c.json({
    definitions: SITE_TEXT_DEFS,
    defaults: SITE_TEXT_DEFAULTS,
    overrides,
    texts: mergeSiteTexts(overrides),
    groups: [...new Set(SITE_TEXT_DEFS.map((d) => d.group))],
    guidance: "Edit any line and Save — customers/vendors see it on next load. " +
      "Empty or Reset returns that line to its built-in default. " +
      "{count} style placeholders are filled by the app; keep them.",
  });
});
app.put("/api/v1/nexus/site-texts", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    texts: z.record(z.string(), z.string().max(1000)),
  }));
  if (isResponse(input)) return input;
  const unknown = Object.keys(input.texts).filter((k) => !SITE_TEXT_KEYS.has(k));
  if (unknown.length)
    return c.json({ error: "validation",
      message: `Unknown site-text key(s): ${unknown.join(", ")}` }, 422);
  const overrides = cleanSiteTextOverrides(input.texts);
  const by = c.get("session")!.nexusUserId!;
  await saveSiteSetting(c.env.DB, "site_texts", overrides, by);
  // Keep the legacy nearby key in sync for any older reader.
  await saveSiteSetting(c.env.DB, "nearby_help_text",
    overrides["nearby.help"] ?? "", by);
  await audit(c.env.DB, by, "site_texts_updated", "site_settings", "site_texts",
    null, JSON.stringify(Object.keys(overrides)));
  return c.json({ ok: true, overrides, texts: mergeSiteTexts(overrides),
    message: "Site text saved — the app shows your wording on next load." });
});
app.post("/api/v1/nexus/site-texts/reset", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({ key: z.string().max(80).optional() }));
  if (isResponse(input)) return input;
  if (input.key && !SITE_TEXT_KEYS.has(input.key))
    return c.json({ error: "validation", message: `Unknown site-text key: ${input.key}` }, 422);
  const overrides = await siteTextOverrides(c.env.DB);
  if (input.key) delete overrides[input.key];
  const next = input.key ? overrides : {};
  const by = c.get("session")!.nexusUserId!;
  await saveSiteSetting(c.env.DB, "site_texts", next, by);
  await saveSiteSetting(c.env.DB, "nearby_help_text", next["nearby.help"] ?? "", by);
  await audit(c.env.DB, by, "site_texts_reset", "site_settings", "site_texts",
    null, input.key ?? "all");
  return c.json({ ok: true, overrides: next, texts: mergeSiteTexts(next),
    message: input.key ? "That line is back to its default."
      : "All site text is back to the built-in defaults." });
});
app.get("/api/v1/nexus/settings", requireKind("nexus"), async (c) => {
  return c.json({ plusPrices: await plusPrices(c.env.DB), paymentDetails: await siteSetting(c.env.DB, "payment_details"),
    comingSoon: await siteSetting(c.env.DB, "coming_soon"),
    nearbyHelpText: await nearbyHelpText(c.env.DB), nearbyHelpDefault: NEARBY_HELP_DEFAULT });
});
app.patch("/api/v1/nexus/settings", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    plusMonthlyPaisa: z.number().int().positive().optional(), plusYearlyPaisa: z.number().int().positive().optional(),
    foundingPriceTest: z.boolean().optional(),
    paymentDetails: z.record(z.string(), z.string().max(200)).optional(),
    comingSoon: z.boolean().optional(),
    nearbyHelpText: z.string().max(300).optional(),
  }));
  if (isResponse(input)) return input;
  const now = nowIso(), by = c.get("session")!.nexusUserId;
  const set = async (key: string, value: unknown) => run(c.env.DB,
    `INSERT INTO site_settings (key, value_json, updated_by, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
    key, JSON.stringify(value), by, now);
  if (input.foundingPriceTest != null)
    await set("plus_prices", input.foundingPriceTest ? { monthlyPaisa: 19900, yearlyPaisa: 149900 } : PLUS_DEFAULTS);
  else if (input.plusMonthlyPaisa || input.plusYearlyPaisa) {
    const cur = await plusPrices(c.env.DB);
    await set("plus_prices", { monthlyPaisa: input.plusMonthlyPaisa ?? cur.monthlyPaisa, yearlyPaisa: input.plusYearlyPaisa ?? cur.yearlyPaisa });
  }
  if (input.paymentDetails) {
    const allowed = ["esewa", "khalti", "fonepay", "bankName", "accountName",
      "accountNumber", "paymentInstructions"];
    const clean = Object.fromEntries(Object.entries(input.paymentDetails)
      .filter(([k]) => allowed.includes(k)));
    await set("payment_details", clean);
    const central = { ...(await companyProfile(c.env.DB)), ...clean };
    await set("company_profile", central);
  }
  if (input.comingSoon != null) await set("coming_soon", input.comingSoon);
  if (input.nearbyHelpText != null) {
    await set("nearby_help_text", input.nearbyHelpText.trim());
    const overrides = await siteTextOverrides(c.env.DB);
    if (input.nearbyHelpText.trim() &&
        input.nearbyHelpText.trim() !== NEARBY_HELP_DEFAULT)
      overrides["nearby.help"] = input.nearbyHelpText.trim();
    else delete overrides["nearby.help"];
    await set("site_texts", overrides);
  }
  await audit(c.env.DB, by!, "settings_updated", "site_settings", "settings", null, JSON.stringify(Object.keys(input)));
  return c.json({ ok: true, plusPrices: await plusPrices(c.env.DB), nearbyHelpText: await nearbyHelpText(c.env.DB) });
});
app.post("/api/v1/vendor/plus/verify-card", requireKind("vendor"), async (c) => {
  const input = await body(c, z.object({ cardCode: z.string().trim().min(6).max(20).transform((v) => v.toUpperCase()) }));
  if (isResponse(input)) return input;
  const subs = await all<any>(c.env.DB,
    "SELECT * FROM plus_subscriptions WHERE status='active' AND (expires_at IS NULL OR expires_at > ?)", nowIso());
  for (const sub of subs) {
    if (await plusCardCode(sub) === input.cardCode) {
      const user = await first<any>(c.env.DB, "SELECT name FROM users WHERE id=?", sub.user_id);
      await activity(c.env.DB, "vendor", c.get("session")!.vendorId!, "plus_card_verified", "plus_subscription", sub.id, user?.name ?? "");
      return c.json({ ok: true, member: true, customerName: user?.name, plan: sub.plan, expiresAt: sub.expires_at });
    }
  }
  return c.json({ ok: false, member: false, message: "Card code not valid now — codes rotate every 5 minutes, ask customer to refresh Rewards." }, 404);
});


// ============================================================ parity batch 2
// Copywriter (template, honest) · price proof · vendor documents/hours/
// payout · CSV export · SEO sitemap/robots. Multi-photo/video are in the
// offer create/patch/photo routes above. Migration: 006-parity-batch2.sql.

// ---- SEO: robots + dynamic sitemap (live deals + categories) ----
const siteOrigin = (c: any) => (c.env.APP_BASE_URL ?? "https://app.savegara.com").replace(/\/$/, "");
app.get("/robots.txt", (c) => c.text(
  `User-agent: *\nAllow: /\nDisallow: /vendor\nDisallow: /nexus\nDisallow: /api/\nSitemap: ${siteOrigin(c)}/sitemap.xml\n`,
  200, { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" }));
app.get("/sitemap.xml", async (c) => {
  const origin = siteOrigin(c);
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const deals = await all<any>(c.env.DB,
    `SELECT d.id, d.updated_at FROM deals d JOIN vendors v ON v.id=d.vendor_id
     WHERE d.status='live' AND v.status='active' AND d.deleted_at IS NULL
       AND (d.expires_at IS NULL OR d.expires_at > ?) ORDER BY d.updated_at DESC LIMIT 500`, nowIso())
    .catch(() => []);
  const cats = DEFAULT_CATEGORIES.map(([, , slug]) => slug);
  const urls = [
    { loc: `${origin}/`, pri: "1.0" },
    ...cats.map((slug) => ({ loc: `${origin}/?category=${slug}`, pri: "0.7" })),
    ...deals.map((d: any) => ({ loc: `${origin}/?deal=${d.id}`, pri: "0.9", lastmod: String(d.updated_at ?? "").slice(0, 10) })),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map((u: any) => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}<priority>${u.pri}</priority></url>`).join("\n") +
    `\n</urlset>\n`;
  return c.text(xml, 200, { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=900" });
});

// ---- Copywriter: template/rule-based, labelled honestly ----
app.post("/api/v1/vendor/copywriter", requireKind("vendor"), async (c) => {
  const input = await body(c, z.object({
    title: z.string().trim().min(3).max(160),
    category: z.string().trim().max(60).optional(),
    area: z.string().trim().max(60).optional(),
    normalPricePaisa: z.number().int().positive().optional(),
    dealPricePaisa: z.number().int().positive().optional(),
    inclusions: z.string().trim().max(1000).optional(),
    tone: z.enum(["friendly", "premium", "urgent"]).optional(),
    language: z.enum(["en", "roman_np"]).optional(),
  }));
  if (isResponse(input)) return input;
  const vendor = await first<any>(c.env.DB, "SELECT business_name FROM vendors WHERE id=?", c.get("session")!.vendorId);
  const branch = await first<any>(c.env.DB,
    "SELECT area FROM vendor_branches WHERE vendor_id=? AND is_primary=1", c.get("session")!.vendorId);
  const result = generateCopy({ ...input, businessName: vendor?.business_name ?? "Your business",
    area: input.area ?? branch?.area ?? undefined });
  return c.json({ ...result, engine: "template", aiModel: false });
});

// ---- Price proof: vendor attests normal price is genuine; Nexus verifies ----
app.post("/api/v1/vendor/offers/:id/price-proof", requireKind("vendor"), async (c) => {
  const input = await body(c, z.object({
    attested: z.literal(true, { message: "Tick the attestation: normal price is a genuine price you actually charge" }),
    signerName: z.string().trim().min(2).max(80),
    source: z.enum(["menu", "price_list", "till_pos", "website", "invoice", "other"]),
    evidenceUrl: z.string().trim().url().max(2048).refine((u) => u.startsWith("https://"), "Evidence URL must be https").optional(),
    note: z.string().trim().max(1000).optional(),
  }));
  if (isResponse(input)) return input;
  const deal = await vendorDeal(c, c.req.param("id")!);
  if (!deal) return c.json({ error: "not_found", message: "Offer not found" }, 404);
  const now = nowIso();
  await run(c.env.DB, `UPDATE deals SET price_proof_attested_at=?, price_proof_verified_at=NULL,
    price_proof_source=?, price_proof_evidence_url=?, price_proof_note=?, price_proof_by=?, updated_at=? WHERE id=?`,
    now, input.source, input.evidenceUrl ?? null, input.note ?? null, input.signerName, now, deal.id);
  await notify(c.env.DB, "nexus", "nexus", "price_proof", `Price proof: ${deal.title}`,
    `${input.signerName} attested normal price via ${input.source}`, "deal", deal.id);
  await activity(c.env.DB, "vendor", c.get("session")!.vendorId!, "price_proof_attested", "deal", deal.id,
    `${deal.title} normal price attested by ${input.signerName} (${input.source})`);
  return c.json({ ok: true, priceProof: { status: "attested", attestedAt: now, source: input.source, signerName: input.signerName } });
});
app.get("/api/v1/nexus/price-proof", requireKind("nexus"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT d.id, d.title, d.normal_price_paisa, d.deal_price_paisa, d.status,
            d.price_proof_attested_at, d.price_proof_verified_at, d.price_proof_source,
            d.price_proof_evidence_url, d.price_proof_note, d.price_proof_by, v.business_name
     FROM deals d JOIN vendors v ON v.id=d.vendor_id
     WHERE d.deleted_at IS NULL AND d.price_proof_attested_at IS NOT NULL
     ORDER BY d.price_proof_verified_at IS NOT NULL, d.price_proof_attested_at DESC LIMIT 100`);
  return c.json({ items: rows.map((r) => ({ dealId: r.id, title: r.title, vendorName: r.business_name,
    normalPricePaisa: r.normal_price_paisa, dealPricePaisa: r.deal_price_paisa, dealStatus: r.status,
    status: r.price_proof_verified_at ? "verified" : "attested", attestedAt: r.price_proof_attested_at,
    verifiedAt: r.price_proof_verified_at, source: r.price_proof_source,
    evidenceUrl: r.price_proof_evidence_url, note: r.price_proof_note, signerName: r.price_proof_by })) });
});
app.post("/api/v1/nexus/deals/:id/price-proof/verify", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    decision: z.enum(["verified", "rejected"]),
    note: z.string().trim().max(1000).optional(),
  }));
  if (isResponse(input)) return input;
  const deal = await first<any>(c.env.DB, "SELECT * FROM deals WHERE id=? AND deleted_at IS NULL", c.req.param("id"));
  if (!deal) return c.json({ error: "not_found", message: "Deal not found" }, 404);
  if (!deal.price_proof_attested_at)
    return c.json({ error: "conflict", message: "Vendor has not attested price proof yet" }, 409);
  const now = nowIso();
  if (input.decision === "verified")
    await run(c.env.DB, "UPDATE deals SET price_proof_verified_at=?, updated_at=? WHERE id=?", now, now, deal.id);
  else
    await run(c.env.DB, `UPDATE deals SET price_proof_attested_at=NULL, price_proof_verified_at=NULL,
      price_proof_note=?, updated_at=? WHERE id=?`, input.note ?? "Rejected by Nexus — re-attest with evidence", now, deal.id);
  await notify(c.env.DB, "vendor", deal.vendor_id, "price_proof_reviewed",
    input.decision === "verified" ? "Price proof verified ✓" : "Price proof needs redo",
    `${deal.title}${input.note ? `: ${input.note}` : ""}`, "deal", deal.id);
  await activity(c.env.DB, "nexus", c.get("session")!.nexusUserId ?? "nexus", "price_proof_reviewed", "deal", deal.id,
    `${input.decision}: ${deal.title}`);
  return c.json({ ok: true, decision: input.decision });
});

// ---- Vendor hours / holidays / PAN / payout (extends business profile) ----
const dayHours = z.object({
  closed: z.boolean().optional(),
  open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
}).refine((d) => d.closed || (d.open && d.close && d.close > d.open), "Open/close times needed (close after open), or mark closed");
const openingHoursSchema = z.object({
  mon: dayHours.optional(), tue: dayHours.optional(), wed: dayHours.optional(),
  thu: dayHours.optional(), fri: dayHours.optional(), sat: dayHours.optional(), sun: dayHours.optional(),
});

async function payoutKey(env: Env): Promise<CryptoKey | null> {
  if (!env.PAYOUT_ENCRYPTION_KEY || env.PAYOUT_ENCRYPTION_KEY.length < 32) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.PAYOUT_ENCRYPTION_KEY));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (v: string) => Uint8Array.from(atob(v), (ch) => ch.charCodeAt(0));
async function encryptPayout(env: Env, plaintext: string): Promise<string | null> {
  const key = await payoutKey(env);
  if (!key) return null;
  const iv = new Uint8Array(12); crypto.getRandomValues(iv);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext));
  return `aesgcm:${b64(iv)}:${b64(new Uint8Array(cipher))}`;
}
async function decryptPayout(env: Env, stored: string): Promise<string | null> {
  const key = await payoutKey(env);
  if (!key || !stored.startsWith("aesgcm:")) return null;
  const [, ivB64, cipherB64] = stored.split(":");
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(ivB64) }, key, unb64(cipherB64));
    return new TextDecoder().decode(plain);
  } catch { return null; }
}
const maskAccount = (v: string) => {
  const digits = v.replace(/\D/g, "");
  return digits.length >= 4 ? `****${digits.slice(-4)}` : "****";
};

app.patch("/api/v1/vendor/profile-details", requireKind("vendor"), async (c) => {
  const s = c.get("session")!;
  const input = await body(c, z.object({
    panOrRegistration: z.string().trim().max(60).optional(),
    openingHours: openingHoursSchema.optional(),
    holidays: z.array(z.string().trim().max(120)).max(60).optional(),
    payoutMethod: z.enum(["bank", "esewa", "khalti", "fonepay"]).optional(),
    payoutAccountName: z.string().trim().max(120).optional(),
    payoutDetails: z.string().trim().min(4).max(300).optional(),
  }));
  if (isResponse(input)) return input;
  const v = await first<any>(c.env.DB, "SELECT * FROM vendors WHERE id=?", s.vendorId);
  if (!v) return c.json({ error: "not_found" }, 404);
  let encrypted = v.payout_details_encrypted, masked = v.payout_masked;
  if (input.payoutDetails !== undefined) {
    if (s.vendorRole !== "owner" && s.vendorRole !== "manager")
      return c.json({ error: "forbidden", message: "Only vendor owner/manager can change payout details" }, 403);
    encrypted = await encryptPayout(c.env, input.payoutDetails);
    if (!encrypted)
      return c.json({ error: "payout_encryption_not_configured",
        message: "Payout details are not stored until SaveGara adds the PAYOUT_ENCRYPTION_KEY secret in Cloudflare (32+ characters). Nothing was saved — never send payout details by chat." }, 503);
    masked = maskAccount(input.payoutDetails);
  }
  await run(c.env.DB, `UPDATE vendors SET pan_or_registration=?, opening_hours_json=?, holidays_json=?,
    payout_method=?, payout_account_name=?, payout_details_encrypted=?, payout_masked=?, updated_at=? WHERE id=?`,
    input.panOrRegistration ?? v.pan_or_registration,
    input.openingHours ? JSON.stringify(input.openingHours) : v.opening_hours_json,
    input.holidays ? JSON.stringify(input.holidays) : v.holidays_json,
    input.payoutMethod ?? v.payout_method,
    input.payoutAccountName ?? v.payout_account_name,
    encrypted, masked, nowIso(), s.vendorId);
  await activity(c.env.DB, "vendor", s.vendorId!, "profile_details_updated", "vendor", s.vendorId!,
    Object.keys(input).join(", "));
  return c.json({ ok: true, payout: { method: input.payoutMethod ?? v.payout_method,
    accountName: input.payoutAccountName ?? v.payout_account_name, masked, configured: !!encrypted } });
});

// Nexus reads full payout details only here, audited — never in list views.
app.get("/api/v1/nexus/vendors/:id/payout-details", requireKind("nexus"), async (c) => {
  const v = await first<any>(c.env.DB, "SELECT * FROM vendors WHERE id=? AND deleted_at IS NULL", c.req.param("id"));
  if (!v) return c.json({ error: "not_found", message: "Vendor not found" }, 404);
  if (!v.payout_details_encrypted)
    return c.json({ configured: false, method: v.payout_method, masked: v.payout_masked,
      message: "Vendor has not saved payout details yet" });
  const details = await decryptPayout(c.env, v.payout_details_encrypted);
  if (!details)
    return c.json({ error: "payout_decrypt_failed",
      message: "Cannot decrypt — PAYOUT_ENCRYPTION_KEY secret missing or changed in Cloudflare" }, 503);
  await activity(c.env.DB, "nexus", c.get("session")!.nexusUserId ?? "nexus", "payout_details_viewed",
    "vendor", v.id, `Viewed payout details for ${v.business_name}`);
  return c.json({ configured: true, method: v.payout_method, accountName: v.payout_account_name,
    masked: v.payout_masked, details });
});

// ---- Vendor documents (private R2, Nexus review) ----
const DOC_KINDS = ["registration", "pan", "citizenship", "licence", "bank", "other"] as const;
function sniffDocument(bytes: Uint8Array): { contentType: string; ext: string } | null {
  if (bytes.length >= 4 && String.fromCharCode(...bytes.slice(0, 4)) === "%PDF")
    return { contentType: "application/pdf", ext: "pdf" };
  return sniffImage(bytes);
}
const mapDocument = (r: any) => ({ id: r.id, vendorId: r.vendor_id, vendorName: r.vendor_name,
  kind: r.kind, originalName: r.original_name, contentType: r.content_type, sizeBytes: r.size_bytes,
  status: r.status, reviewNote: r.review_note, reviewedAt: r.reviewed_at, createdAt: r.created_at });

app.get("/api/v1/vendor/documents", requireKind("vendor"), async (c) => {
  const rows = await all<any>(c.env.DB,
    "SELECT * FROM vendor_documents WHERE vendor_id=? ORDER BY created_at DESC", c.get("session")!.vendorId);
  return c.json({ documents: rows.map(mapDocument),
    note: "Private: only you and Nexus can open these. Nexus marks each verified/rejected." });
});
app.post("/api/v1/vendor/documents", requireKind("vendor"), async (c) => {
  const s = c.get("session")!;
  if (!c.env.MEDIA)
    return c.json({ error: "media_not_connected", message: "Document storage (R2) is not connected yet" }, 503);
  let form: FormData;
  try { form = await c.req.formData(); } catch {
    return c.json({ error: "validation", message: "Upload a PDF/JPEG/PNG/WebP document (max 10 MB)" }, 422);
  }
  const kind = String(form.get("kind") ?? "other");
  if (!(DOC_KINDS as readonly string[]).includes(kind))
    return c.json({ error: "validation", message: `Kind must be one of ${DOC_KINDS.join(", ")}` }, 422);
  const file = form.get("document") ?? form.get("file");
  if (!(file instanceof File) || file.size === 0)
    return c.json({ error: "validation", message: "Choose a document file (PDF/JPEG/PNG/WebP, max 10 MB)" }, 422);
  if (file.size > 10 * 1024 * 1024)
    return c.json({ error: "too_large", message: "Document is over 10 MB" }, 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffDocument(bytes);
  if (!sniffed)
    return c.json({ error: "validation", message: "That file is not a PDF, JPEG, PNG or WebP document" }, 422);
  const id = newId("doc"), now = nowIso();
  const key = `documents/${s.vendorId}/${id}.${sniffed.ext}`;
  await c.env.MEDIA.put(key, bytes, {
    httpMetadata: { contentType: sniffed.contentType, cacheControl: "private, no-store" },
    customMetadata: { vendorId: s.vendorId!, documentId: id },
  });
  await run(c.env.DB, `INSERT INTO vendor_documents
    (id, vendor_id, kind, file_key, status, original_name, content_type, size_bytes, created_at)
    VALUES (?, ?, ?, ?, 'submitted', ?, ?, ?, ?)`,
    id, s.vendorId, kind, key, file.name.slice(0, 200), sniffed.contentType, file.size, now);
  await notify(c.env.DB, "nexus", "nexus", "vendor_document", "Vendor document submitted",
    `${kind} document awaiting Nexus review`, "vendor", s.vendorId!);
  await activity(c.env.DB, "vendor", s.vendorId!, "document_uploaded", "vendor_document", id, kind);
  const row = await first<any>(c.env.DB, "SELECT * FROM vendor_documents WHERE id=?", id);
  return c.json({ document: mapDocument(row) }, 201);
});
async function documentForSession(c: any, id: string) {
  const s = c.get("session");
  if (!s) return null;
  const doc = await first<any>(c.env.DB,
    `SELECT d.*, v.business_name AS vendor_name FROM vendor_documents d
     JOIN vendors v ON v.id=d.vendor_id WHERE d.id=?`, id);
  if (!doc) return null;
  if (s.kind === "vendor" && doc.vendor_id !== s.vendorId) return null;
  if (s.kind === "vendor" && !["owner", "manager"].includes(s.vendorRole ?? "")) return null;
  if (s.kind === "nexus" && !(await hasNexusPermission(c, "vendors.review"))) return null;
  if (s.kind !== "vendor" && s.kind !== "nexus") return null;
  return doc;
}
app.get("/api/v1/documents/:id/download", async (c) => {
  const doc = await documentForSession(c, c.req.param("id")!);
  if (!doc) return c.json({ error: "not_found", message: "Document not found" }, 404);
  if (!c.env.MEDIA) return c.json({ error: "media_not_connected", message: "Document storage is not connected" }, 503);
  if (c.get("session")?.kind === "nexus")
    await audit(c.env.DB, c.get("session")!.nexusUserId!, "vendor_document_downloaded",
      "vendor_document", doc.id, doc.vendor_id, doc.kind, null, true);
  const object = await c.env.MEDIA.get(doc.file_key);
  if (!object) return c.json({ error: "not_found", message: "Document file missing" }, 404);
  return new Response(object.body, { headers: {
    "content-type": doc.content_type ?? "application/octet-stream",
    "content-disposition": `attachment; filename="${String(doc.original_name ?? doc.id).replace(/["\r\n]/g, "")}"`,
    "cache-control": "private, no-store", "x-content-type-options": "nosniff",
  } });
});
app.delete("/api/v1/vendor/documents/:id", requireKind("vendor"), async (c) => {
  const doc = await documentForSession(c, c.req.param("id")!);
  if (!doc) return c.json({ error: "not_found", message: "Document not found" }, 404);
  if (doc.status === "verified")
    return c.json({ error: "conflict", message: "Verified documents stay on record — ask Nexus if it must be replaced" }, 409);
  await run(c.env.DB, "DELETE FROM vendor_documents WHERE id=?", doc.id);
  if (c.env.MEDIA) await c.env.MEDIA.delete(doc.file_key).catch(() => {});
  return c.json({ ok: true });
});
app.get("/api/v1/nexus/documents", requireKind("nexus"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT d.*, v.business_name AS vendor_name FROM vendor_documents d
     JOIN vendors v ON v.id=d.vendor_id ORDER BY d.status='verified', d.created_at DESC LIMIT 200`);
  return c.json({ documents: rows.map(mapDocument) });
});
app.post("/api/v1/nexus/documents/:id/review", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    decision: z.enum(["verified", "rejected"]),
    note: z.string().trim().max(1000).optional(),
  }));
  if (isResponse(input)) return input;
  const doc = await first<any>(c.env.DB, "SELECT * FROM vendor_documents WHERE id=?", c.req.param("id"));
  if (!doc) return c.json({ error: "not_found", message: "Document not found" }, 404);
  const now = nowIso();
  await run(c.env.DB, `UPDATE vendor_documents SET status=?, reviewed_by=?, reviewed_at=?, review_note=? WHERE id=?`,
    input.decision, c.get("session")!.nexusUserId ?? "nexus", now, input.note ?? null, doc.id);
  await notify(c.env.DB, "vendor", doc.vendor_id, "document_reviewed",
    input.decision === "verified" ? "Document verified ✓" : "Document needs redo",
    `${doc.kind}${input.note ? `: ${input.note}` : ""}`, "vendor_document", doc.id);
  await activity(c.env.DB, "nexus", c.get("session")!.nexusUserId ?? "nexus", "document_reviewed",
    "vendor_document", doc.id, `${input.decision}: ${doc.kind}`);
  return c.json({ ok: true, decision: input.decision });
});

// ---- Remove one gallery photo ----
app.delete("/api/v1/vendor/offers/:id/photo", requireKind("vendor"), async (c) => {
  const input = await body(c, z.object({ photoUrl: z.string().trim().min(1).max(2048) }));
  if (isResponse(input)) return input;
  const deal = await vendorDeal(c, c.req.param("id")!);
  if (!deal) return c.json({ error: "not_found", message: "Offer not found" }, 404);
  const stored = input.photoUrl.startsWith("/media/") ? `r2:${input.photoUrl.slice(7)}` : input.photoUrl;
  let keys: string[] = [];
  try { const prev = JSON.parse(deal.photo_keys_json ?? "[]"); if (Array.isArray(prev)) keys = prev; } catch { /* ignore */ }
  if (!keys.includes(stored)) return c.json({ error: "not_found", message: "Photo not in this offer gallery" }, 404);
  const left = keys.filter((k) => k !== stored);
  await run(c.env.DB, "UPDATE deals SET photo_keys_json=?, updated_at=? WHERE id=?",
    left.length ? JSON.stringify(left) : null, nowIso(), deal.id);
  await deleteUnreferencedPhotos(c, [stored], deal.id);
  return c.json({ ok: true, photoUrls: photoUrlsFrom({ photo_keys_json: JSON.stringify(left) }) });
});

// ---- CSV export (vendor own data; Nexus platform data) ----
function csvResponse(filename: string, headers: string[], rows: unknown[][]) {
  const cell = (v: unknown) => {
    let text = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // spreadsheet formula guard
    return `"${text.replaceAll('"', '""')}"`;
  };
  const csv = [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
  return new Response(csv, { headers: {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="${filename}"`,
    "cache-control": "private, no-store",
  } });
}
app.get("/api/v1/vendor/export/orders.csv", requireKind("vendor"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT cl.id, cl.created_at, d.title, u.name AS customer, cl.claim_code, cl.status,
            cl.payment_mode, cl.amount_paid_paisa, cl.balance_due_paisa,
            cl.vendor_payable_paisa, cl.commission_paisa, cl.payout_status, cl.redeemed_at
     FROM claims cl JOIN deals d ON d.id=cl.deal_id JOIN users u ON u.id=cl.user_id
     WHERE cl.vendor_id=? ORDER BY cl.created_at DESC LIMIT 5000`, c.get("session")!.vendorId);
  return csvResponse("savegara-vendor-orders.csv",
    ["claim_id","created_at","deal","customer","claim_code","status","payment_mode","paid_npr","balance_due_npr","vendor_payable_npr","commission_npr","payout_status","redeemed_at"],
    rows.map((r) => [r.id, r.created_at, r.title, r.customer, r.claim_code, r.status, r.payment_mode,
      r.amount_paid_paisa / 100, r.balance_due_paisa / 100, r.vendor_payable_paisa / 100,
      r.commission_paisa / 100, r.payout_status, r.redeemed_at]));
});
app.get("/api/v1/vendor/export/offers.csv", requireKind("vendor"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT d.id, d.title, d.status, cat.slug AS category, d.normal_price_paisa, d.deal_price_paisa,
            d.quantity_total, d.quantity_claimed, d.payment_mode, d.expires_at,
            d.price_proof_attested_at, d.price_proof_verified_at, d.created_at
     FROM deals d LEFT JOIN categories cat ON cat.id=d.category_id
     WHERE d.vendor_id=? AND d.deleted_at IS NULL ORDER BY d.created_at DESC LIMIT 5000`,
    c.get("session")!.vendorId);
  return csvResponse("savegara-vendor-offers.csv",
    ["deal_id","title","status","category","normal_npr","deal_npr","quantity_total","quantity_claimed","payment_mode","expires_at","price_proof_attested_at","price_proof_verified_at","created_at"],
    rows.map((r) => [r.id, r.title, r.status, r.category, r.normal_price_paisa / 100, r.deal_price_paisa / 100,
      r.quantity_total, r.quantity_claimed, r.payment_mode, r.expires_at,
      r.price_proof_attested_at, r.price_proof_verified_at, r.created_at]));
});
app.get("/api/v1/vendor/export/money.csv", requireKind("vendor"), async (c) => {
  const rows = await all<any>(c.env.DB,
    "SELECT * FROM payout_ledger WHERE vendor_id=? ORDER BY created_at DESC LIMIT 5000",
    c.get("session")!.vendorId);
  return csvResponse("savegara-vendor-money.csv",
    ["entry_id","created_at","claim_id","kind","amount_npr","method","reference","note"],
    rows.map((r) => [r.id, r.created_at, r.claim_id, r.entry_kind, r.amount_paisa / 100, r.method, r.reference, r.note]));
});
app.get("/api/v1/nexus/export/vendors.csv", requireKind("nexus"), async (c) => {
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const status = c.req.query("status") ?? "all";
  const category = c.req.query("category") ?? "all";
  const rows = (await all<any>(c.env.DB,
    `SELECT v.id, v.vendor_number, v.business_name, v.owner_name, v.email, v.mobile, v.category, v.status,
            v.pan_or_registration, v.payout_method, v.payout_masked, v.created_at,
            (SELECT COUNT(*) FROM deals d WHERE d.vendor_id=v.id AND d.deleted_at IS NULL) deals,
            (SELECT COUNT(*) FROM claims cl WHERE cl.vendor_id=v.id) claims
     FROM vendors v WHERE v.deleted_at IS NULL
     ORDER BY v.vendor_number IS NULL, v.vendor_number ASC LIMIT 5000`))
    .filter((r) => (status === "all" || r.status === status) &&
      (category === "all" || (r.category ?? "") === category) &&
      (!q || [vendorNumberLabel(r.vendor_number), r.business_name, r.owner_name, r.email, r.mobile, r.category]
        .some((f) => String(f ?? "").toLowerCase().includes(q))));
  return csvResponse("savegara-vendor-registry.csv",
    ["vendor_number","vendor_id","business","owner","email","mobile","category","status","pan_or_registration","payout_method","payout_masked","joined_at","deals","claims"],
    rows.map((r) => [vendorNumberLabel(r.vendor_number), r.id, r.business_name, r.owner_name, r.email, r.mobile, r.category, r.status,
      r.pan_or_registration, r.payout_method, r.payout_masked, r.created_at, r.deals, r.claims]));
});
app.get("/api/v1/nexus/export/claims.csv", requireKind("nexus"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT cl.id, cl.created_at, v.business_name, d.title, u.name AS customer, cl.claim_code,
            cl.status, cl.payment_mode, cl.amount_paid_paisa, cl.commission_paisa,
            cl.vendor_payable_paisa, cl.balance_due_paisa, cl.payout_status, cl.redeemed_at
     FROM claims cl JOIN vendors v ON v.id=cl.vendor_id JOIN deals d ON d.id=cl.deal_id
     JOIN users u ON u.id=cl.user_id ORDER BY cl.created_at DESC LIMIT 5000`);
  return csvResponse("savegara-nexus-claims.csv",
    ["claim_id","created_at","vendor","deal","customer","claim_code","status","payment_mode","paid_npr","commission_npr","vendor_payable_npr","balance_due_npr","payout_status","redeemed_at"],
    rows.map((r) => [r.id, r.created_at, r.business_name, r.title, r.customer, r.claim_code, r.status,
      r.payment_mode, r.amount_paid_paisa / 100, r.commission_paisa / 100,
      r.vendor_payable_paisa / 100, r.balance_due_paisa / 100, r.payout_status, r.redeemed_at]));
});
app.get("/api/v1/nexus/export/payouts.csv", requireKind("nexus"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT pl.*, v.business_name FROM payout_ledger pl JOIN vendors v ON v.id=pl.vendor_id
     ORDER BY pl.created_at DESC LIMIT 5000`);
  return csvResponse("savegara-nexus-payouts.csv",
    ["entry_id","created_at","vendor","claim_id","kind","amount_npr","method","reference","note"],
    rows.map((r) => [r.id, r.created_at, r.business_name, r.claim_id, r.entry_kind,
      r.amount_paisa / 100, r.method, r.reference, r.note]));
});


// ============================================================ final parity polish
// PDF reports · webhook deliveries/retry · owner Dev/QA · push honesty.
// Coming Soon gate + points redeem + claim emails live in the routes above.
// Migration: 007-final-polish.sql.

// ---- PDF reports (same auth/data as CSV, printable) ----
const nprText = (paisa: number) => `NPR ${Math.round((paisa ?? 0) / 100).toLocaleString("en-IN")}`;
const dateText = (iso: any) => iso ? String(iso).slice(0, 10) : "-";
app.get("/api/v1/vendor/export/orders.pdf", requireKind("vendor"), async (c) => {
  const vendor = await first<any>(c.env.DB, "SELECT business_name FROM vendors WHERE id=?", c.get("session")!.vendorId);
  const rows = await all<any>(c.env.DB,
    `SELECT cl.created_at, d.title, u.name AS customer, cl.claim_code, cl.status,
            cl.balance_due_paisa, cl.vendor_payable_paisa, cl.payout_status
     FROM claims cl JOIN deals d ON d.id=cl.deal_id JOIN users u ON u.id=cl.user_id
     WHERE cl.vendor_id=? ORDER BY cl.created_at DESC LIMIT 1000`, c.get("session")!.vendorId);
  return pdfResponse("savegara-vendor-orders.pdf", {
    title: "SaveGara vendor orders", subtitle: vendor?.business_name ?? "Vendor",
    headers: ["Date", "Deal", "Customer", "Code", "Status", "Balance due", "Your payable", "Payout"],
    widths: [1, 2.2, 1.4, 1, 1.1, 1.1, 1.1, 1],
    rows: rows.map((r) => [dateText(r.created_at), r.title, r.customer, r.claim_code, r.status,
      nprText(r.balance_due_paisa), nprText(r.vendor_payable_paisa), r.payout_status]),
    footerNote: "Pay-at-venue deals carry no SaveGara commission. Token/prepay payable is released on redemption. Full data: Orders CSV.",
  });
});
app.get("/api/v1/vendor/export/money.pdf", requireKind("vendor"), async (c) => {
  const vendor = await first<any>(c.env.DB, "SELECT business_name FROM vendors WHERE id=?", c.get("session")!.vendorId);
  const rows = await all<any>(c.env.DB,
    "SELECT * FROM payout_ledger WHERE vendor_id=? ORDER BY created_at DESC LIMIT 1000",
    c.get("session")!.vendorId);
  return pdfResponse("savegara-vendor-money.pdf", {
    title: "SaveGara vendor money", subtitle: vendor?.business_name ?? "Vendor",
    headers: ["Date", "Entry", "Amount", "Method", "Reference / note"],
    widths: [1, 1.2, 1.1, 1.2, 3],
    rows: rows.map((r) => [dateText(r.created_at), r.entry_kind, nprText(r.amount_paisa),
      r.method ?? "-", r.reference ?? r.note ?? "-"]),
    footerNote: "Released = redeem verified, payable queued. Paid out = Nexus sent it (method/reference shown).",
  });
});
app.get("/api/v1/nexus/export/claims.pdf", requireKind("nexus"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT cl.created_at, v.business_name, d.title, u.name AS customer, cl.claim_code,
            cl.status, cl.amount_paid_paisa, cl.commission_paisa, cl.vendor_payable_paisa, cl.payout_status
     FROM claims cl JOIN vendors v ON v.id=cl.vendor_id JOIN deals d ON d.id=cl.deal_id
     JOIN users u ON u.id=cl.user_id ORDER BY cl.created_at DESC LIMIT 1000`);
  return pdfResponse("savegara-nexus-claims.pdf", {
    title: "SaveGara claims (Nexus)", subtitle: "All vendors",
    headers: ["Date", "Vendor", "Deal", "Customer", "Code", "Status", "Paid", "Commission", "Payable", "Payout"],
    widths: [0.9, 1.4, 1.8, 1.2, 0.9, 1, 0.9, 1, 0.9, 0.9],
    rows: rows.map((r) => [dateText(r.created_at), r.business_name, r.title, r.customer, r.claim_code,
      r.status, nprText(r.amount_paid_paisa), nprText(r.commission_paisa),
      nprText(r.vendor_payable_paisa), r.payout_status]),
    footerNote: "Manual payment verification only until merchant gateway approval. Full data: Claims CSV.",
  });
});
app.get("/api/v1/nexus/export/payouts.pdf", requireKind("nexus"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT pl.*, v.business_name FROM payout_ledger pl JOIN vendors v ON v.id=pl.vendor_id
     ORDER BY pl.created_at DESC LIMIT 1000`);
  return pdfResponse("savegara-nexus-payouts.pdf", {
    title: "SaveGara payouts (Nexus)", subtitle: "Payout ledger",
    headers: ["Date", "Vendor", "Entry", "Amount", "Method", "Reference / note"],
    widths: [1, 1.8, 1.1, 1.1, 1.2, 2.6],
    rows: rows.map((r) => [dateText(r.created_at), r.business_name, r.entry_kind,
      nprText(r.amount_paisa), r.method ?? "-", r.reference ?? r.note ?? "-"]),
  });
});

// ---- webhook deliveries: list + manual retry ----
const mapDelivery = (r: any) => ({ id: r.id, webhookId: r.webhook_id, event: r.event,
  status: r.status, attempts: r.attempts, lastStatusCode: r.last_status_code,
  lastError: r.last_error, nextRetryAt: r.next_retry_at, deliveredAt: r.delivered_at,
  createdAt: r.created_at });
app.get("/api/v1/vendor/webhook-deliveries", requireKind("vendor"), async (c) => {
  const rows = await all<any>(c.env.DB,
    "SELECT * FROM webhook_deliveries WHERE vendor_id=? ORDER BY created_at DESC LIMIT 50",
    c.get("session")!.vendorId).catch(() => null);
  if (!rows) return c.json({ deliveries: [], note: "Run migration 007-final-polish.sql in D1 Studio to enable delivery tracking." });
  return c.json({ deliveries: rows.map(mapDelivery) });
});
app.post("/api/v1/vendor/webhook-deliveries/:id/retry", requireKind("vendor"), async (c) => {
  const row = await first<any>(c.env.DB,
    "SELECT id, status FROM webhook_deliveries WHERE id=? AND vendor_id=?",
    c.req.param("id"), c.get("session")!.vendorId).catch(() => null);
  if (!row) return c.json({ error: "not_found", message: "Delivery not found" }, 404);
  if (row.status === "delivered") return c.json({ error: "conflict", message: "Already delivered" }, 409);
  await run(c.env.DB,
    "UPDATE webhook_deliveries SET status='pending', attempts=0, next_retry_at=NULL, updated_at=? WHERE id=?",
    nowIso(), row.id);
  const status = await attemptWebhookDelivery(c.env.DB, row.id);
  const after = await first<any>(c.env.DB, "SELECT * FROM webhook_deliveries WHERE id=?", row.id);
  return c.json({ ok: status === "delivered", delivery: mapDelivery(after) });
});

// ---- push: honest placeholder, no fake subscriptions ----
app.get("/api/v1/notifications/channels", async (c) => c.json({
  inApp: { available: true },
  email: { available: emailResetConfigured(c.env),
    note: emailResetConfigured(c.env) ? "Claim emails via Resend (verified domain)."
      : "Email not configured (RESEND_API_KEY / EMAIL_FROM missing)." },
  sms: { available: false, note: "No SMS provider connected yet; OTP/token claims stay gated honestly." },
  push: { available: false,
    note: "Push notifications are not connected yet (needs a push provider + VAPID keys + device permission). Nothing is subscribed or sent; in-app + email alerts are the live channels." },
}));
app.post("/api/v1/notifications/push/subscribe", requireKind("customer"), async (c) =>
  c.json({ error: "push_not_connected",
    message: "Push is not connected yet, so no subscription was stored. In-app and email alerts are active." }, 501));

// ---- owner Dev/QA (Nexus-only, safe: read-only checks + checklist) ----
const QA_ITEMS = [
  "Customer: claim pay-at-venue deal, Wallet code + QR shows",
  "Vendor: accept/decline booking, message customer, redeem code",
  "Vendor: slot capacity enforced, quantity decreases per claim",
  "Points: redeem 100+ pts on a claim, decline refunds points",
  "Email: claim emails arrive (vendor + customer inbox/spam)",
  "Password reset by email end to end",
  "Scratch card rubbing + lucky wheel feel on phone",
  "PWA: install prompt, offline shell, update banner",
  "Coming Soon ON shows gate to visitors, OFF restores claims",
  "Contract: one-page + full sign in Vendor Business, Nexus sees signer",
  "PDF + CSV exports download (vendor and Nexus)",
  "Webhook test delivery + retry after failure",
];
app.get("/api/v1/nexus/dev", requireKind("nexus"), async (c) => {
  const count = async (sql: string) =>
    (await first<any>(c.env.DB, sql).catch(() => null))?.n ?? null;
  const tables = await count("SELECT COUNT(*) n FROM sqlite_master WHERE type='table'");
  const checks = [
    { id: "db", label: "D1 database reachable", ok: tables != null, detail: tables != null ? `${tables} tables` : "query failed" },
    { id: "email", label: "Resend email configured", ok: emailResetConfigured(c.env),
      detail: emailResetConfigured(c.env) ? "RESEND_API_KEY + EMAIL_FROM set" : "secret/var missing in Cloudflare" },
    { id: "payout_key", label: "Payout encryption key set", ok: (c.env.PAYOUT_ENCRYPTION_KEY ?? "").length >= 32,
      detail: (c.env.PAYOUT_ENCRYPTION_KEY ?? "").length >= 32 ? "vendors can save payout details" : "PAYOUT_ENCRYPTION_KEY missing/short" },
    { id: "media", label: "R2 media bucket bound", ok: !!c.env.MEDIA, detail: c.env.MEDIA ? "MEDIA binding present" : "no MEDIA binding" },
    { id: "migration007", label: "Migration 007 (points/webhooks)", ok: (await count("SELECT COUNT(*) n FROM webhook_deliveries")) != null,
      detail: "webhook_deliveries table" },
    { id: "sms", label: "SMS OTP provider", ok: false, detail: "not connected (honest gap)" },
    { id: "push", label: "Push provider", ok: false, detail: "not connected (honest gap)" },
    { id: "payments", label: "Automatic payment checkout", ok: false, detail: "manual transaction-ID verification until merchant approval" },
  ];
  const launch = {
    activeVendors: await count("SELECT COUNT(*) n FROM vendors WHERE status='active' AND deleted_at IS NULL"),
    liveDeals: await count("SELECT COUNT(*) n FROM deals WHERE status='live' AND deleted_at IS NULL"),
    claims: await count("SELECT COUNT(*) n FROM claims"),
    redeemed: await count("SELECT COUNT(*) n FROM claims WHERE status='redeemed'"),
    customers: await count("SELECT COUNT(*) n FROM users WHERE status='active'"),
    gates: "Closed soft launch gate: 15 real vendors, 30+ real deals, payment IDs + 1 real token verified, business registration, WhatsApp support.",
  };
  const qaState = (await siteSetting(c.env.DB, "qa_checklist")) ?? {};
  return c.json({
    checks, launch,
    comingSoon: (await siteSetting(c.env.DB, "coming_soon")) === true,
    qa: QA_ITEMS.map((label, i) => ({ id: `qa_${i}`, label, done: !!qaState[`qa_${i}`] })),
    playbooks: [
      "Vendor onboarding: one-page contract -> portal signup -> Nexus approve -> first deal + price proof -> slot/QR poster.",
      "Claim dispute: check Wallet code + messages -> vendor accept/decline record -> Purchase Guarantee refund/rebook/points in Nexus Support.",
      "Payout day: Nexus Money released queue -> send via bank/wallet -> mark-paid with method+reference -> vendor notified.",
      "Lockout: self-service email reset first; Nexus one-time token only after identity check; break-glass last.",
    ],
    note: "Dev/QA is owner-only and separate from business Nexus work. No demo data is seeded into production from here.",
  });
});
app.patch("/api/v1/nexus/dev", requireKind("nexus"), async (c) => {
  const input = await body(c, z.object({
    comingSoon: z.boolean().optional(),
    qa: z.record(z.string().regex(/^qa_\d+$/), z.boolean()).optional(),
  }));
  if (isResponse(input)) return input;
  const by = c.get("session")!.nexusUserId, now = nowIso();
  const set = async (key: string, value: unknown) => run(c.env.DB,
    `INSERT INTO site_settings (key, value_json, updated_by, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
    key, JSON.stringify(value), by, now);
  if (input.comingSoon != null) await set("coming_soon", input.comingSoon);
  if (input.qa) {
    const cur = (await siteSetting(c.env.DB, "qa_checklist")) ?? {};
    await set("qa_checklist", { ...cur, ...input.qa });
  }
  await audit(c.env.DB, by!, "dev_qa_updated", "site_settings", "dev", null,
    JSON.stringify(Object.keys(input)));
  return c.json({ ok: true, comingSoon: (await siteSetting(c.env.DB, "coming_soon")) === true });
});


// ---- upgrade: order cancel/refund, referral stats, Nexus categories/roles
app.post("/api/v1/claims/:id/cancel", requireKind("customer"), async (c) => {
  const input = await body(c, z.object({ reason: z.string().trim().max(300).optional() }));
  if (isResponse(input)) return input;
  const claim = await first<any>(c.env.DB,
    `SELECT cl.*, d.title AS deal_title FROM claims cl JOIN deals d ON d.id=cl.deal_id
     WHERE cl.id=? AND cl.user_id=?`, c.req.param("id"), c.get("session")!.userId);
  if (!claim) return c.json({ error: "not_found", message: "Order not found" }, 404);
  if (!["pending_acceptance", "issued"].includes(claim.status))
    return c.json({ error: "conflict", message: `Order is ${claim.status}, cannot cancel` }, 409);
  const now = nowIso();
  const refundDue = (claim.amount_paid_paisa ?? 0) > 0 || claim.fee_status === "paid";
  await run(c.env.DB, `UPDATE claims SET status='cancelled', cancelled_at=?,
    payout_status=?, updated_at=? WHERE id=?`,
    now, refundDue ? "refund_due" : claim.payout_status, now, claim.id);
  await run(c.env.DB, "UPDATE deals SET quantity_claimed=MAX(0, quantity_claimed-?) WHERE id=?",
    claim.party_size, claim.deal_id);
  if (claim.slot_id)
    await run(c.env.DB, "UPDATE deal_slots SET booked=MAX(0, booked-?) WHERE id=?",
      claim.party_size, claim.slot_id);
  if ((claim.points_redeemed ?? 0) > 0) {
    await recordPoints(c.env.DB, claim.user_id, claim.points_redeemed,
      "claim_cancelled_refund", "claim", claim.id,
      { actorKind: "customer", actorId: claim.user_id });
  }
  await bookingEvent(c.env.DB, claim.id, "customer", claim.user_id, "cancelled",
    bookingStage(claim), "cancelled", input.reason ?? "Customer cancelled");
  await notify(c.env.DB, "vendor", claim.vendor_id, "claim_cancelled", "Customer cancelled",
    `${claim.deal_title} · code ${claim.claim_code}${input.reason ? ` · ${input.reason}` : ""}`, "claim", claim.id);
  const bookingFeePaid = claim.fee_status === "paid";
  const refundPaisa = bookingFeePaid ? bookingFeeRefundPaisa(claim) : (claim.amount_paid_paisa ?? 0);
  if (refundDue) {
    if (bookingFeePaid)
      await run(c.env.DB, "UPDATE claims SET fee_status='refund_due', updated_at=? WHERE id=?", now, claim.id);
    await notify(c.env.DB, "nexus", "nexus", "refund_due", "Refund due — send & mark refunded",
      `${claim.deal_title} · code ${claim.claim_code} · NPR ${Math.round(refundPaisa / 100)} to customer.${bookingFeePaid ? " Booking fee only; venue price is not a SaveGara refund." : ""}`,
      "claim", claim.id);
  }
  return c.json({ ok: true, status: "cancelled",
    refund: refundDue ? { status: "refund_due", amountPaisa: refundPaisa,
      note: bookingFeePaid
        ? "Booking-fee refund queued. SaveGara records the refund; sending the money back is manual until merchant refunds are connected. The venue price is paid to the vendor and is not refunded by SaveGara."
        : "Refund queued for Nexus to send back by the original route (manual until payment gateway approval)." }
      : { status: "none", note: "Nothing was paid through SaveGara, so no refund is due." },
    pointsReturned: claim.points_redeemed ?? 0 });
});
app.get("/api/v1/referral/me", requireKind("customer"), async (c) => {
  const user = await first<any>(c.env.DB, "SELECT referral_code, points_balance FROM users WHERE id=?",
    c.get("session")!.userId);
  const rows = await all<any>(c.env.DB,
    "SELECT status, COUNT(*) n, COALESCE(SUM(points_each),0) pts FROM referrals WHERE referrer_user_id=? GROUP BY status",
    c.get("session")!.userId).catch(() => []);
  const pending = rows.find((r) => r.status === "pending")?.n ?? 0;
  const rewarded = rows.find((r) => r.status === "rewarded");
  return c.json({ referralCode: user?.referral_code, pointsBalance: user?.points_balance ?? 0,
    invited: pending + (rewarded?.n ?? 0), pending, rewarded: rewarded?.n ?? 0,
    pointsEarned: rewarded?.pts ?? 0, pointsEach: 100,
    how: "Share your code. When your friend redeems their first deal, you both get 100 points (100 points = NPR 10 off)." });
});
function nexusRole(c: any) { return c.get("session")?.nexusRole ?? ""; }
const canManageCategories = (c: any) => hasNexusPermission(c, "settings.categories");
app.get("/api/v1/nexus/categories", requireKind("nexus"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT cat.*, (SELECT COUNT(DISTINCT d.id) FROM deals d
       LEFT JOIN deal_categories dc ON dc.deal_id=d.id
       WHERE d.deleted_at IS NULL AND (dc.category_id=cat.id OR d.category_id=cat.id)) AS deal_count
     FROM categories cat ORDER BY cat.sort_order, cat.name`);
  return c.json({ categories: rows.map(mapCategory), canManage: await canManageCategories(c) });
});
const categoryInput = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().max(60).optional(),
  parentId: z.string().nullable().optional(),
  icon: z.string().trim().max(8).optional(),
  imageUrl: z.string().trim().max(2048).refine((u) => u === "" || u.startsWith("https://"),
    "Image URL must start with https://").optional(),
  description: z.string().trim().max(500).optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isHero: z.boolean().optional(), isActive: z.boolean().optional(),
});
app.post("/api/v1/nexus/categories", requireKind("nexus"), async (c) => {
  if (!(await canManageCategories(c))) return c.json({ error: "forbidden", message: "Your Nexus role cannot manage categories" }, 403);
  const input = await body(c, categoryInput);
  if (isResponse(input)) return input;
  const slug = slugify(input.slug || input.name);
  if (!slug) return c.json({ error: "validation", message: "Name needs letters/numbers" }, 422);
  if (await first(c.env.DB, "SELECT id FROM categories WHERE slug=? OR name=?", slug, input.name))
    return c.json({ error: "conflict", message: "Category name/slug already exists" }, 409);
  if (input.parentId && !(await first(c.env.DB, "SELECT id FROM categories WHERE id=?", input.parentId)))
    return c.json({ error: "validation", message: "Parent category not found" }, 422);
  const id = newId("cat"), now = nowIso();
  await run(c.env.DB, `INSERT INTO categories
    (id, name, slug, sort_order, is_hero, parent_id, icon, image_url, description, is_active, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, input.name, slug, input.sortOrder ?? 99,
    input.isHero ? 1 : 0, input.parentId ?? null, input.icon ?? null, input.imageUrl || null,
    input.description ?? null, input.isActive === false ? 0 : 1, now);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "category_create", "category", id, null, slug);
  return c.json({ category: mapCategory(await first(c.env.DB, "SELECT * FROM categories WHERE id=?", id)) }, 201);
});
app.patch("/api/v1/nexus/categories/:id", requireKind("nexus"), async (c) => {
  if (!(await canManageCategories(c))) return c.json({ error: "forbidden", message: "Your Nexus role cannot manage categories" }, 403);
  const input = await body(c, categoryInput.partial());
  if (isResponse(input)) return input;
  const cat = await first<any>(c.env.DB, "SELECT * FROM categories WHERE id=?", c.req.param("id"));
  if (!cat) return c.json({ error: "not_found" }, 404);
  if (input.parentId === cat.id)
    return c.json({ error: "validation", message: "A category cannot be its own parent" }, 422);
  if (input.parentId) {
    // Prevent cycles: walk up from the proposed parent.
    let cursor: any = await first(c.env.DB, "SELECT id, parent_id FROM categories WHERE id=?", input.parentId);
    if (!cursor) return c.json({ error: "validation", message: "Parent category not found" }, 422);
    for (let i = 0; cursor && i < 20; i++) {
      if (cursor.id === cat.id)
        return c.json({ error: "validation", message: "That parent would create a category cycle" }, 422);
      cursor = cursor.parent_id
        ? await first(c.env.DB, "SELECT id, parent_id FROM categories WHERE id=?", cursor.parent_id) : null;
    }
  }
  const slug = input.slug || input.name ? slugify(input.slug || input.name!) : cat.slug;
  const clash = await first<any>(c.env.DB,
    "SELECT id FROM categories WHERE (slug=? OR name=?) AND id<>?", slug, input.name ?? cat.name, cat.id);
  if (clash) return c.json({ error: "conflict", message: "Category name/slug already exists" }, 409);
  await run(c.env.DB, `UPDATE categories SET name=?, slug=?, sort_order=?, is_hero=?, parent_id=?,
    icon=?, image_url=?, description=?, is_active=?, updated_at=? WHERE id=?`,
    input.name ?? cat.name, slug, input.sortOrder ?? cat.sort_order,
    input.isHero === undefined ? cat.is_hero : input.isHero ? 1 : 0,
    input.parentId === undefined ? cat.parent_id : input.parentId,
    input.icon ?? cat.icon, input.imageUrl === undefined ? cat.image_url : (input.imageUrl || null),
    input.description ?? cat.description,
    input.isActive === undefined ? (cat.is_active ?? 1) : input.isActive ? 1 : 0, nowIso(), cat.id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "category_update", "category", cat.id, null, slug);
  return c.json({ category: mapCategory(await first(c.env.DB, "SELECT * FROM categories WHERE id=?", cat.id)) });
});
app.delete("/api/v1/nexus/categories/:id", requireKind("nexus"), async (c) => {
  if (!(await canManageCategories(c))) return c.json({ error: "forbidden", message: "Your Nexus role cannot manage categories" }, 403);
  const cat = await first<any>(c.env.DB, "SELECT * FROM categories WHERE id=?", c.req.param("id"));
  if (!cat) return c.json({ error: "not_found" }, 404);
  const used = await first<any>(c.env.DB,
    `SELECT (SELECT COUNT(*) FROM deals WHERE category_id=?) +
            (SELECT COUNT(*) FROM deal_categories WHERE category_id=?) +
            (SELECT COUNT(*) FROM categories WHERE parent_id=?) AS n`, cat.id, cat.id, cat.id);
  if ((used?.n ?? 0) > 0)
    return c.json({ error: "conflict",
      message: "Category is in use (deals/subcategories) — deactivate it instead of deleting." }, 409);
  await run(c.env.DB, "DELETE FROM categories WHERE id=?", cat.id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "category_delete", "category", cat.id, null, cat.slug);
  return c.json({ ok: true });
});
// Nexus team roles: built-in presets + custom roles created by Super Admin.
// Custom role = name + ticked permissions, stored in nexus_roles and
// assigned via nexus_users.role_id. API enforces permissions (middleware).
const NEXUS_ROLES = ["nexus_super_admin", "platform_admin", "vendor_manager", "finance_admin", "support_admin"] as const;
async function seedSystemRoles(db: D1Database) {
  for (const [slug, def] of Object.entries(BUILTIN_ROLES)) {
    await run(db, `INSERT OR IGNORE INTO nexus_roles
      (id, slug, name, description, permissions_json, is_system, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)`,
      `role_${slug}`, slug, def.name, def.description,
      JSON.stringify(def.permissions), nowIso(), nowIso()).catch(() => {});
  }
}
function mapRole(r: any, memberCount = 0) {
  let permissions: string[] = [];
  try { permissions = cleanPermissions(JSON.parse(r.permissions_json ?? "[]")); } catch { permissions = []; }
  return { id: r.id, slug: r.slug, name: r.name, description: r.description ?? "",
    permissions, isSystem: !!r.is_system, isActive: r.is_active !== 0,
    memberCount, createdAt: r.created_at, updatedAt: r.updated_at };
}
app.get("/api/v1/nexus/roles", requireKind("nexus"), async (c) => {
  await seedSystemRoles(c.env.DB);
  const rows = await all<any>(c.env.DB,
    `SELECT r.*, (SELECT COUNT(*) FROM nexus_users u WHERE u.role_id=r.id) members
       FROM nexus_roles r ORDER BY r.is_system DESC, r.name`).catch(() => []);
  const roles = rows.length ? rows.map((r) => mapRole(r, r.members ?? 0))
    : Object.entries(BUILTIN_ROLES).map(([slug, def]) => ({
        id: `role_${slug}`, slug, name: def.name, description: def.description,
        permissions: def.permissions, isSystem: true, isActive: true, memberCount: 0 }));
  return c.json({ roles, permissions: NEXUS_PERMISSIONS,
    note: "Built-in roles are presets. Create a custom role, tick only needed permissions, then assign it to a team member. Super Admin always has full access." });
});
const roleInput = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).optional(),
  permissions: z.array(z.string().trim().max(60)).min(1).max(60),
});
app.post("/api/v1/nexus/roles", requireKind("nexus"), async (c) => {
  if (nexusRole(c) !== "nexus_super_admin")
    return c.json({ error: "forbidden", message: "Super Admin only" }, 403);
  const input = await body(c, roleInput); if (isResponse(input)) return input;
  const permissions = cleanPermissions(input.permissions);
  if (!permissions.length)
    return c.json({ error: "validation", message: "Tick at least one real permission." }, 422);
  await seedSystemRoles(c.env.DB);
  const slug = slugify(input.name).slice(0, 48) || "custom-role";
  if (await first(c.env.DB, "SELECT id FROM nexus_roles WHERE slug=?", slug).catch(() => null))
    return c.json({ error: "conflict", message: "A role with that name already exists." }, 409);
  const id = newId("role"), now = nowIso();
  await run(c.env.DB, `INSERT INTO nexus_roles
    (id, slug, name, description, permissions_json, is_system, is_active, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?, ?)`, id, slug, input.name,
    input.description ?? "", JSON.stringify(permissions),
    c.get("session")!.nexusUserId, now, now);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "nexus_role_create", "nexus_role", id, null,
    `${input.name}: ${permissions.join(", ")}`);
  return c.json({ role: mapRole(await first(c.env.DB, "SELECT * FROM nexus_roles WHERE id=?", id)),
    message: `Role "${input.name}" created. Assign it to a team member below.` }, 201);
});
app.patch("/api/v1/nexus/roles/:id", requireKind("nexus"), async (c) => {
  if (nexusRole(c) !== "nexus_super_admin")
    return c.json({ error: "forbidden", message: "Super Admin only" }, 403);
  const input = await body(c, roleInput.partial().extend({
    isActive: z.boolean().optional() }));
  if (isResponse(input)) return input;
  await seedSystemRoles(c.env.DB);
  const role = await first<any>(c.env.DB, "SELECT * FROM nexus_roles WHERE id=?", c.req.param("id"));
  if (!role) return c.json({ error: "not_found" }, 404);
  if (role.is_system && (input.permissions || input.isActive === false))
    return c.json({ error: "conflict",
      message: "Built-in preset permissions cannot be edited. Create a custom role instead." }, 409);
  const permissions = input.permissions ? cleanPermissions(input.permissions) : null;
  if (input.permissions && !permissions?.length)
    return c.json({ error: "validation", message: "Tick at least one real permission." }, 422);
  await run(c.env.DB, `UPDATE nexus_roles SET name=?, description=?,
      permissions_json=?, is_active=?, updated_at=? WHERE id=?`,
    input.name ?? role.name, input.description ?? role.description,
    permissions ? JSON.stringify(permissions) : role.permissions_json,
    input.isActive === undefined ? role.is_active : input.isActive ? 1 : 0,
    nowIso(), role.id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "nexus_role_update", "nexus_role", role.id, null,
    JSON.stringify(input));
  return c.json({ role: mapRole(await first(c.env.DB, "SELECT * FROM nexus_roles WHERE id=?", role.id)),
    message: "Role updated. Members get the new permissions on their next request." });
});
app.delete("/api/v1/nexus/roles/:id", requireKind("nexus"), async (c) => {
  if (nexusRole(c) !== "nexus_super_admin")
    return c.json({ error: "forbidden", message: "Super Admin only" }, 403);
  const role = await first<any>(c.env.DB, "SELECT * FROM nexus_roles WHERE id=?", c.req.param("id"));
  if (!role) return c.json({ error: "not_found" }, 404);
  if (role.is_system) return c.json({ error: "conflict", message: "Built-in roles cannot be deleted." }, 409);
  const members = await first<any>(c.env.DB,
    "SELECT COUNT(*) n FROM nexus_users WHERE role_id=?", role.id);
  if ((members?.n ?? 0) > 0)
    return c.json({ error: "conflict",
      message: `${members.n} member(s) still use this role. Reassign them first, or deactivate the role.` }, 409);
  await run(c.env.DB, "DELETE FROM nexus_roles WHERE id=?", role.id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "nexus_role_delete", "nexus_role", role.id, null, role.name);
  return c.json({ ok: true, message: `Role "${role.name}" deleted.` });
});
async function resolveRoleAssignment(db: D1Database, roleId?: string | null) {
  if (!roleId) return { role: "support_admin", roleId: null, roleName: "Support Admin" };
  await seedSystemRoles(db);
  const role = await first<any>(db, "SELECT * FROM nexus_roles WHERE id=? AND is_active=1", roleId)
    .catch(() => null);
  if (!role) return null;
  const builtin = (NEXUS_ROLES as readonly string[]).includes(role.slug);
  return { role: builtin ? role.slug : "support_admin",
    roleId: builtin ? null : role.id, roleName: role.name };
}
app.post("/api/v1/nexus/users", requireKind("nexus"), async (c) => {
  if (nexusRole(c) !== "nexus_super_admin")
    return c.json({ error: "forbidden", message: "Super Admin only" }, 403);
  const input = await body(c, z.object({ name: z.string().trim().min(2).max(80),
    email: emailSchema, password: z.string().min(12).max(200),
    role: z.enum(NEXUS_ROLES).optional(),
    roleId: z.string().trim().max(80).nullable().optional() }));
  if (isResponse(input)) return input;
  if (await first(c.env.DB, "SELECT id FROM nexus_users WHERE email=?", input.email))
    return c.json({ error: "conflict", message: "Email already has a Nexus account" }, 409);
  let role = input.role ?? "support_admin", roleId: string | null = null, roleName = BUILTIN_ROLES[role].name;
  if (input.roleId) {
    const resolved = await resolveRoleAssignment(c.env.DB, input.roleId);
    if (!resolved) return c.json({ error: "validation", message: "Role not found or inactive." }, 422);
    role = resolved.role as typeof role; roleId = resolved.roleId; roleName = resolved.roleName;
  }
  const id = newId("nex"), now = nowIso();
  await run(c.env.DB, `INSERT INTO nexus_users
      (id, name, email, password_hash, role, role_id, status, must_change_password, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`, id, input.name, input.email,
    await hashPassword(input.password), role, roleId, now, now)
    .catch(async () => run(c.env.DB, `INSERT INTO nexus_users
      (id, name, email, password_hash, role, status, must_change_password, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', 1, ?, ?)`, id, input.name, input.email,
      await hashPassword(input.password), role, now, now));
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "nexus_user_create", "nexus_user", id, null, roleName);
  return c.json({ user: { id, name: input.name, email: input.email,
    role, roleId, roleName, status: "active", mustChangePassword: true },
    message: "Temporary password only: they must set their own password at first sign-in, then turn on 2FA." }, 201);
});
app.patch("/api/v1/nexus/users/:id", requireKind("nexus"), async (c) => {
  if (nexusRole(c) !== "nexus_super_admin")
    return c.json({ error: "forbidden", message: "Super Admin only" }, 403);
  const input = await body(c, z.object({ role: z.enum(NEXUS_ROLES).optional(),
    roleId: z.string().trim().max(80).nullable().optional(),
    status: z.enum(["active", "disabled"]).optional() }));
  if (isResponse(input)) return input;
  const target = await first<any>(c.env.DB, "SELECT * FROM nexus_users WHERE id=?", c.req.param("id"));
  if (!target) return c.json({ error: "not_found" }, 404);
  let role = input.role ?? target.role, roleId = target.role_id ?? null;
  if (input.role && input.roleId === undefined) roleId = null;
  if (input.roleId !== undefined) {
    if (!input.roleId) { roleId = null; }
    else {
      const resolved = await resolveRoleAssignment(c.env.DB, input.roleId);
      if (!resolved) return c.json({ error: "validation", message: "Role not found or inactive." }, 422);
      role = resolved.role; roleId = resolved.roleId;
    }
  }
  const losingSuper = target.role === "nexus_super_admin" && !target.role_id &&
    ((role !== "nexus_super_admin" || roleId) || input.status === "disabled");
  if (losingSuper) {
    const supers = await first<any>(c.env.DB,
      "SELECT COUNT(*) n FROM nexus_users WHERE role='nexus_super_admin' AND role_id IS NULL AND status='active'")
      .catch(() => first<any>(c.env.DB,
        "SELECT COUNT(*) n FROM nexus_users WHERE role='nexus_super_admin' AND status='active'"));
    if ((supers?.n ?? 0) <= 1)
      return c.json({ error: "conflict", message: "Cannot remove the last active Super Admin" }, 409);
  }
  await run(c.env.DB, "UPDATE nexus_users SET role=?, role_id=?, status=?, updated_at=? WHERE id=?",
    role, roleId, input.status ?? target.status, nowIso(), target.id)
    .catch(() => run(c.env.DB, "UPDATE nexus_users SET role=?, status=?, updated_at=? WHERE id=?",
      role, input.status ?? target.status, nowIso(), target.id));
  if (input.status === "disabled")
    await run(c.env.DB,
      "UPDATE sessions SET revoked_at=? WHERE nexus_user_id=? AND revoked_at IS NULL",
      nowIso(), target.id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "nexus_user_update", "nexus_user", target.id, null,
    JSON.stringify({ ...input, role, roleId }));
  return c.json({ ok: true, role, roleId });
});
// Refund queue: records the manual send (gateway refunds need merchant approval).
app.get("/api/v1/nexus/refunds", requireKind("nexus"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT cl.id, cl.claim_code, cl.amount_paid_paisa, cl.booking_fee_paisa, cl.fee_status,
            cl.receipt_number, cl.status, cl.payout_status, cl.created_at,
            d.title AS deal_title, v.business_name, u.name AS customer_name, u.mobile,
            COALESCE(br.provider, p.provider) AS provider,
            COALESCE(br.transaction_ref, p.transaction_ref) AS transaction_ref
     FROM claims cl JOIN deals d ON d.id=cl.deal_id JOIN vendors v ON v.id=cl.vendor_id
     JOIN users u ON u.id=cl.user_id
     LEFT JOIN booking_receipts br ON br.claim_id = cl.id
     LEFT JOIN payments p ON p.id = (
       SELECT id FROM payments WHERE claim_id=cl.id AND status='verified' ORDER BY created_at DESC LIMIT 1)
     WHERE cl.payout_status='refund_due' OR cl.fee_status='refund_due'
     ORDER BY cl.created_at`);
  return c.json({ refunds: rows.map((r) => {
    const bookingFee = isBookingFeeRefund(r);
    return {
      id: r.id, claimCode: r.claim_code,
      amountPaisa: bookingFee ? bookingFeeRefundPaisa(r) : r.amount_paid_paisa,
      dealTitle: r.deal_title, vendorName: r.business_name,
      customerName: r.customer_name, mobile: r.mobile, createdAt: r.created_at,
      kind: bookingFee ? "booking_fee" : "prepaid",
      feeStatus: r.fee_status ?? "none",
      receiptNumber: r.receipt_number ?? null,
      provider: r.provider ?? null,
      transactionRef: r.transaction_ref ?? null,
    };
  }),
    note: "Send the refund by the original route, then mark refunded with method + reference. Booking-fee refunds are the locked SaveGara fee only. Sending money back is manual until merchant refunds are connected." });
});
app.post("/api/v1/nexus/refunds/:claimId/mark-refunded", requireKind("nexus"), async (c) => {
  if (!(await hasNexusPermission(c, "money.refunds")))
    return c.json({ error: "forbidden", permission: "money.refunds",
      message: "Your role cannot mark refunds sent." }, 403);
  const input = await body(c, z.object({ method: z.string().trim().min(2).max(40),
    reference: z.string().trim().min(2).max(120), confirmSent: z.literal(true) }));
  if (isResponse(input)) return input;
  const claim = await first<any>(c.env.DB, "SELECT * FROM claims WHERE id=?", c.req.param("claimId"));
  if (!claim || (claim.payout_status !== "refund_due" && claim.fee_status !== "refund_due"))
    return c.json({ error: "conflict", message: "No refund due on this claim" }, 409);
  const now = nowIso();
  const bookingFee = isBookingFeeRefund(claim) || claim.fee_status === "refund_due" || claim.fee_status === "paid";
  const amountPaisa = bookingFee ? bookingFeeRefundPaisa(claim) : claim.amount_paid_paisa;
  const upd = await run(c.env.DB,
    `UPDATE claims SET payout_status='refunded',
       fee_status=CASE WHEN fee_status IN ('paid','refund_due') THEN 'refunded' ELSE fee_status END,
       updated_at=?
     WHERE id=? AND (payout_status='refund_due' OR fee_status='refund_due')`, now, claim.id);
  if (!upd?.meta?.changes) return c.json({ error: "conflict", message: "Refund already changed — refresh Money" }, 409);
  await run(c.env.DB, `INSERT INTO payout_ledger (id, vendor_id, claim_id, entry_kind, amount_paisa, method, reference, note, created_by, created_at)
    VALUES (?, ?, ?, 'refunded', ?, ?, ?, ?, ?, ?)`,
    newId("pay"), claim.vendor_id, claim.id, amountPaisa, input.method,
    input.reference, bookingFee ? "Booking-fee refund recorded; money sent manually" : "Customer refund sent manually",
    c.get("session")!.nexusUserId, now);
  await bookingEvent(c.env.DB, claim.id, "nexus", c.get("session")!.nexusUserId ?? "nexus",
    "refunded", "cancelled", "cancelled", `Refund via ${input.method} ref ${input.reference}`);
  await notify(c.env.DB, "customer", claim.user_id, "refund_sent", "Refund sent",
    bookingFee
      ? `Your booking-fee refund was recorded as sent via ${input.method} (ref ${input.reference}). SaveGara records the refund; the send itself is manual until merchant refunds are connected.`
      : `Your refund was sent via ${input.method} (ref ${input.reference}).`,
    "claim", claim.id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "refund_marked", "claim", claim.id, claim.vendor_id,
    `${input.method} ${input.reference}`);
  return c.json({ ok: true, payoutStatus: "refunded", feeStatus: bookingFee ? "refunded" : (claim.fee_status ?? "none") });
});


// ---------------------------------------------------------------- Nexus invoicing (migration 017)
// Nepal: standard VAT 13% (1300 bps) only when seller profile says
// VAT-registered; PAN-only sellers must not charge VAT. Sequence resets
// each Nepal fiscal year (Shrawan 1, approx. 16 July; confirm exact BS
// calendar date with accountant/IRD before first live issue).
const invoiceLineSchema = z.object({
  description: z.string().trim().min(2).max(240),
  category: z.string().trim().max(80).optional(),
  quantity: z.number().positive().max(100000).default(1),
  unit: z.string().trim().min(1).max(30).default("service"),
  unitPricePaisa: z.number().int().min(0).max(100_000_000_00),
  discountPaisa: z.number().int().min(0).default(0),
  vatRateBps: z.number().int().min(0).max(10000).default(1300),
});
const invoiceInputSchema = z.object({
  vendorId: z.string().min(3),
  vendorAddress: z.string().trim().max(300).optional(),
  vendorPan: z.string().trim().max(30).optional(),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  supplyDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  paymentTermsDays: z.number().int().min(0).max(365).default(30),
  reference: z.string().trim().max(120).optional(),
  customerReference: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
  paymentInstructions: z.string().trim().max(1000).optional(),
  lines: z.array(invoiceLineSchema).min(1).max(100),
  issue: z.boolean().default(false),
});
const invoiceProfileSchema = z.object({
  legalName: z.string().trim().max(160).default(""),
  address: z.string().trim().max(300).default(""),
  panVat: z.string().trim().max(30).default(""),
  registration: z.string().trim().max(80).default(""),
  email: z.string().trim().max(160).default(""),
  phone: z.string().trim().max(60).default(""),
  issuedBy: z.string().trim().max(120).default("SaveGara Nexus Admin"),
  vatRegistered: z.boolean().default(false),
  paymentInstructions: z.string().trim().max(1000).default(""),
  bankName: z.string().trim().max(120).default(""),
  accountName: z.string().trim().max(160).default(""),
  accountNumber: z.string().trim().max(80).default(""),
  esewa: z.string().trim().max(80).default(""),
  khalti: z.string().trim().max(80).default(""),
  fonepay: z.string().trim().max(80).default(""),
});
const DEFAULT_INVOICE_PROFILE = invoiceProfileSchema.parse({});
async function invoiceProfile(db: D1Database) {
  const p = await companyProfile(db);
  return { ...DEFAULT_INVOICE_PROFILE, legalName: p.legalName,
    address: publicCompanyProfile(p).address, panVat: p.panVat,
    registration: p.registration, email: p.financeEmail || p.supportEmail,
    phone: p.supportPhone, issuedBy: p.issuedBy, vatRegistered: p.vatRegistered,
    paymentInstructions: p.paymentInstructions, bankName: p.bankName,
    accountName: p.accountName, accountNumber: p.accountNumber,
    esewa: p.esewa, khalti: p.khalti, fonepay: p.fonepay,
    tradingName: p.tradingName, supportEmail: p.supportEmail,
    supportPhone: p.supportPhone, whatsapp: p.whatsapp, website: p.website };
}
function nepalFiscalYear(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  const bsStartYear = (m > 7 || (m === 7 && d >= 16)) ? y + 57 : y + 56;
  return { startYear: bsStartYear, label: `${bsStartYear}/${String((bsStartYear + 1) % 100).padStart(2, "0")}` };
}
export function amountInWordsNpr(paisa: number) {
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (n: number): string => n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? " " + ones[n % 10] : ""}`;
  const three = (n: number): string => `${n >= 100 ? ones[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " " : "") : ""}${n % 100 ? two(n % 100) : ""}`;
  let rupees = Math.floor(Math.abs(paisa) / 100); const p = Math.abs(paisa) % 100;
  if (!rupees && !p) return "Zero Rupees only";
  const parts: string[] = [];
  for (const [value, label] of [[10000000, "Crore"], [100000, "Lakh"], [1000, "Thousand"]] as const) {
    if (rupees >= value) { parts.push(`${three(Math.floor(rupees / value))} ${label}`); rupees %= value; }
  }
  if (rupees) parts.push(three(rupees));
  return `${parts.join(" ") || "Zero"} Rupees${p ? ` and ${two(p)} Paisa` : ""} only`;
}
function calcInvoiceLines(lines: z.infer<typeof invoiceLineSchema>[], vatRegistered: boolean) {
  const calculated = lines.map((l) => {
    const gross = Math.round(l.quantity * l.unitPricePaisa);
    const discount = Math.min(l.discountPaisa, gross);
    const taxable = gross - discount;
    const rate = vatRegistered ? l.vatRateBps : 0;
    const vat = Math.round(taxable * rate / 10000);
    return { ...l, grossPaisa: gross, discountPaisa: discount, vatRateBps: rate,
      taxablePaisa: taxable, vatPaisa: vat, totalPaisa: taxable + vat };
  });
  const sum = (k: string) => calculated.reduce((a: number, l: any) => a + l[k], 0);
  return { lines: calculated, subtotalPaisa: sum("grossPaisa"), discountPaisa: sum("discountPaisa"),
    taxablePaisa: sum("taxablePaisa"), vatPaisa: sum("vatPaisa"), totalPaisa: sum("totalPaisa") };
}
const moneyNpr = (paisa: number) => `NPR ${(paisa / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
function invoiceBalance(inv: any) {
  return Math.max(0, inv.total_paisa - inv.paid_paisa - inv.credited_paisa);
}
function invoiceStatus(inv: any) {
  if (inv.status === "issued" || inv.status === "partially_paid") {
    if (invoiceBalance(inv) <= 0) return "paid";
    if (inv.due_date < new Date().toISOString().slice(0, 10)) return "overdue";
  }
  return inv.status;
}
async function invoiceDetail(db: D1Database, id: string) {
  const inv = await first<any>(db, "SELECT * FROM vendor_invoices WHERE id=?", id);
  if (!inv) return null;
  const lines = await all<any>(db, "SELECT * FROM vendor_invoice_lines WHERE invoice_id=? ORDER BY position", id);
  const payments = await all<any>(db, "SELECT * FROM vendor_invoice_payments WHERE invoice_id=? ORDER BY received_at, created_at", id);
  const credits = await all<any>(db, "SELECT * FROM vendor_credit_notes WHERE invoice_id=? ORDER BY issue_date, created_at", id);
  return { inv, lines, payments, credits };
}
function mapInvoice(d: any) {
  const inv = d.inv ?? d;
  return {
    id: inv.id, invoiceNumber: inv.invoice_number, vendorId: inv.vendor_id,
    vendorNumber: vendorNumberLabel(inv.vendor_number), vendorName: inv.vendor_name,
    vendorEmail: inv.vendor_email, vendorAddress: inv.vendor_address, vendorPan: inv.vendor_pan,
    status: invoiceStatus(inv), storedStatus: inv.status, currency: inv.currency,
    issueDate: inv.issue_date, supplyDate: inv.supply_date, dueDate: inv.due_date,
    fiscalYear: nepalFiscalYear(inv.issue_date).label,
    paymentTermsDays: inv.payment_terms_days, reference: inv.reference,
    customerReference: inv.customer_reference, notes: inv.notes,
    paymentInstructions: inv.payment_instructions,
    seller: JSON.parse(inv.seller_profile_json || "{}"),
    subtotalPaisa: inv.subtotal_paisa, discountPaisa: inv.discount_paisa,
    taxablePaisa: inv.taxable_paisa, vatPaisa: inv.vat_paisa, totalPaisa: inv.total_paisa,
    paidPaisa: inv.paid_paisa, creditedPaisa: inv.credited_paisa,
    balancePaisa: invoiceBalance(inv), amountInWords: amountInWordsNpr(inv.total_paisa),
    sentAt: inv.sent_at, voidedAt: inv.voided_at, voidReason: inv.void_reason,
    createdAt: inv.created_at, updatedAt: inv.updated_at,
    ...(d.lines ? { lines: d.lines.map((l: any) => ({ id: l.id, description: l.description,
      category: l.category, quantity: l.quantity, unit: l.unit, unitPricePaisa: l.unit_price_paisa,
      discountPaisa: l.discount_paisa, vatRateBps: l.vat_rate_bps, taxablePaisa: l.taxable_paisa,
      vatPaisa: l.vat_paisa, totalPaisa: l.total_paisa })) } : {}),
    ...(d.payments ? { payments: d.payments.map((p: any) => ({ id: p.id, amountPaisa: p.amount_paisa,
      method: p.method, reference: p.reference, receivedAt: p.received_at, note: p.note })) } : {}),
    ...(d.credits ? { creditNotes: d.credits.map((cn: any) => ({ id: cn.id,
      creditNoteNumber: cn.credit_note_number, issueDate: cn.issue_date, reason: cn.reason,
      taxablePaisa: cn.taxable_paisa, vatPaisa: cn.vat_paisa, totalPaisa: cn.total_paisa, sentAt: cn.sent_at })) } : {}),
  };
}
function invoicePdfData(d: any) {
  const inv = d.inv, seller = JSON.parse(inv.seller_profile_json || "{}");
  return {
    documentTitle: seller.vatRegistered ? "TAX INVOICE" : "INVOICE",
    number: inv.invoice_number ?? "DRAFT", issueDate: inv.issue_date, supplyDate: inv.supply_date,
    dueDate: inv.due_date, vendorNumber: vendorNumberLabel(inv.vendor_number),
    vendorName: inv.vendor_name, vendorEmail: inv.vendor_email, vendorAddress: inv.vendor_address,
    vendorPan: inv.vendor_pan, reference: inv.reference, customerReference: inv.customer_reference,
    seller, lines: d.lines.map((l: any) => ({ description: l.description, quantity: l.quantity,
      unit: l.unit, unitPrice: moneyNpr(l.unit_price_paisa), discount: moneyNpr(l.discount_paisa),
      vatRate: `${l.vat_rate_bps / 100}%`, taxable: moneyNpr(l.taxable_paisa),
      vat: moneyNpr(l.vat_paisa), total: moneyNpr(l.total_paisa) })),
    subtotal: moneyNpr(inv.subtotal_paisa), discount: moneyNpr(inv.discount_paisa),
    taxable: moneyNpr(inv.taxable_paisa), vat: moneyNpr(inv.vat_paisa), total: moneyNpr(inv.total_paisa),
    paid: moneyNpr(inv.paid_paisa), credited: moneyNpr(inv.credited_paisa),
    balance: moneyNpr(invoiceBalance(inv)),
    notes: [inv.notes, `Amount in words: ${amountInWordsNpr(inv.total_paisa)}`,
      `Nepal fiscal year: ${nepalFiscalYear(inv.issue_date).label}`].filter(Boolean).join("\n"),
    paymentInstructions: inv.payment_instructions,
  };
}
async function nextInvoiceNumber(db: D1Database, table: string, issueDate: string, prefix: string) {
  const fy = nepalFiscalYear(issueDate);
  const row = await first<any>(db,
    `SELECT COALESCE(MAX(sequence_number),0)+1 AS n FROM ${table} WHERE sequence_year=?`, fy.startYear);
  const seq = Number(row.n);
  return { year: fy.startYear, seq, number: `${prefix}-${fy.label}-${String(seq).padStart(4, "0")}` };
}
async function saveInvoice(c: AppContext, input: z.infer<typeof invoiceInputSchema>, existingId?: string) {
  const vendor = await first<any>(c.env.DB,
    `SELECT v.*, b.address AS branch_address, b.municipality, b.ward, b.tole, b.landmark
     FROM vendors v LEFT JOIN vendor_branches b ON b.vendor_id=v.id AND b.is_primary=1
     WHERE v.id=? AND v.deleted_at IS NULL`, input.vendorId);
  if (!vendor) return { error: c.json({ error: "not_found", message: "Vendor not found" }, 404) };
  const profile = await invoiceProfile(c.env.DB);
  const calc = calcInvoiceLines(input.lines, !!profile.vatRegistered);
  if (calc.totalPaisa <= 0) return { error: c.json({ error: "validation", message: "Invoice total must be above zero" }, 422) };
  const issueDate = input.issueDate ?? new Date().toISOString().slice(0, 10);
  const due = new Date(`${issueDate}T00:00:00Z`); due.setUTCDate(due.getUTCDate() + input.paymentTermsDays);
  const dueDate = due.toISOString().slice(0, 10);
  const address = input.vendorAddress || [vendor.branch_address, vendor.tole, vendor.ward ? `Ward ${vendor.ward}` : "",
    vendor.municipality, vendor.landmark].filter(Boolean).join(", ") || null;
  const paymentLines = [
    input.paymentInstructions || profile.paymentInstructions,
    profile.bankName && `Bank: ${profile.bankName}`,
    profile.accountName && `Account name: ${profile.accountName}`,
    profile.accountNumber && `Account: ${profile.accountNumber}`,
    profile.esewa && `eSewa: ${profile.esewa}`,
    profile.khalti && `Khalti: ${profile.khalti}`,
    profile.fonepay && `FonePay: ${profile.fonepay}`,
  ].filter(Boolean) as string[];
  const paymentInstructions = [...new Set(paymentLines)].join("\n") || null;
  const now = nowIso(), id = existingId ?? newId("inv");
  let numbering: any = null;
  if (input.issue) numbering = await nextInvoiceNumber(c.env.DB, "vendor_invoices", issueDate, "SG-INV");
  const values = [numbering?.number ?? null, numbering?.year ?? null, numbering?.seq ?? null,
    vendor.id, vendor.vendor_number, vendor.business_name, vendor.email, address,
    input.vendorPan || vendor.pan_or_registration || null, input.issue ? "issued" : "draft",
    issueDate, input.supplyDate ?? issueDate, dueDate, input.paymentTermsDays,
    input.reference ?? null, input.customerReference ?? null, input.notes ?? null,
    paymentInstructions, JSON.stringify(profile), calc.subtotalPaisa, calc.discountPaisa,
    calc.taxablePaisa, calc.vatPaisa, calc.totalPaisa, c.get("session")!.nexusUserId ?? null, now];
  if (existingId) {
    await run(c.env.DB, `UPDATE vendor_invoices SET invoice_number=?,sequence_year=?,sequence_number=?,
      vendor_id=?,vendor_number=?,vendor_name=?,vendor_email=?,vendor_address=?,vendor_pan=?,status=?,
      issue_date=?,supply_date=?,due_date=?,payment_terms_days=?,reference=?,customer_reference=?,
      notes=?,payment_instructions=?,seller_profile_json=?,subtotal_paisa=?,discount_paisa=?,
      taxable_paisa=?,vat_paisa=?,total_paisa=?,created_by=?,updated_at=? WHERE id=? AND status='draft'`,
      ...values, id);
    await run(c.env.DB, "DELETE FROM vendor_invoice_lines WHERE invoice_id=?", id);
  } else {
    await run(c.env.DB, `INSERT INTO vendor_invoices
      (id,invoice_number,sequence_year,sequence_number,vendor_id,vendor_number,vendor_name,vendor_email,
       vendor_address,vendor_pan,status,issue_date,supply_date,due_date,payment_terms_days,reference,
       customer_reference,notes,payment_instructions,seller_profile_json,subtotal_paisa,discount_paisa,
       taxable_paisa,vat_paisa,total_paisa,created_by,updated_at,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, ...values, now);
  }
  for (let i = 0; i < calc.lines.length; i++) {
    const l = calc.lines[i];
    await run(c.env.DB, `INSERT INTO vendor_invoice_lines
      (id,invoice_id,position,description,category,quantity,unit,unit_price_paisa,discount_paisa,
       vat_rate_bps,taxable_paisa,vat_paisa,total_paisa) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      newId("inl"), id, i + 1, l.description, l.category ?? null, l.quantity, l.unit,
      l.unitPricePaisa, l.discountPaisa, l.vatRateBps, l.taxablePaisa, l.vatPaisa, l.totalPaisa);
  }
  await audit(c.env.DB, c.get("session")!.nexusUserId!, input.issue ? "invoice_issued" : "invoice_draft_saved",
    "invoice", id, vendor.id, numbering?.number ?? null, { totalPaisa: calc.totalPaisa }, true);
  return { detail: await invoiceDetail(c.env.DB, id) };
}
function financeAllowed(c: AppContext) {
  return hasNexusPermission(c, "money.invoices");
}
app.get("/api/v1/nexus/invoice-profile", requireKind("nexus"), async (c) =>
  c.json({ profile: await invoiceProfile(c.env.DB),
    guidance: "Nepal VAT is 13% only if SaveGara is VAT-registered. PAN-only: vatRegistered=false and no VAT is charged. Confirm legal name, address, PAN/VAT and IRD e-billing/CBMS duties with Nepal accountant before live issue." }));
app.put("/api/v1/nexus/invoice-profile", requireKind("nexus"), async (c) => {
  if (!(await financeAllowed(c))) return c.json({ error: "forbidden", message: "Finance/Super Admin only" }, 403);
  const input = await body(c, invoiceProfileSchema); if (isResponse(input)) return input;
  const central = { ...(await companyProfile(c.env.DB)), legalName: input.legalName,
    address: input.address, panVat: input.panVat, registration: input.registration,
    supportEmail: input.email, financeEmail: input.email, supportPhone: input.phone,
    issuedBy: input.issuedBy, vatRegistered: input.vatRegistered,
    paymentInstructions: input.paymentInstructions, bankName: input.bankName,
    accountName: input.accountName, accountNumber: input.accountNumber,
    esewa: input.esewa, khalti: input.khalti, fonepay: input.fonepay };
  await saveSiteSetting(c.env.DB, "company_profile", central, c.get("session")!.nexusUserId!);
  await saveSiteSetting(c.env.DB, "invoice_profile", input, c.get("session")!.nexusUserId!);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "company_profile_updated", "site_settings", "company_profile", null, "Updated via invoice profile");
  return c.json({ profile: await invoiceProfile(c.env.DB) });
});
app.get("/api/v1/nexus/invoices", requireKind("nexus"), async (c) => {
  const rows = await all<any>(c.env.DB, "SELECT * FROM vendor_invoices ORDER BY issue_date DESC, created_at DESC LIMIT 1000");
  const q = (c.req.query("q") ?? "").toLowerCase(), status = c.req.query("status") ?? "all";
  const mapped = rows.map((r) => mapInvoice(r));
  const filtered = mapped.filter((i: any) => (status === "all" || i.status === status) &&
    (!q || [i.invoiceNumber, i.vendorNumber, i.vendorName, i.vendorEmail, i.reference]
      .some((v) => String(v ?? "").toLowerCase().includes(q))));
  const live = mapped.filter((i: any) => !["draft", "void"].includes(i.status));
  const summary = {
    invoicedPaisa: live.reduce((a: number, i: any) => a + i.totalPaisa, 0),
    vatPaisa: live.reduce((a: number, i: any) => a + i.vatPaisa, 0),
    receivedPaisa: live.reduce((a: number, i: any) => a + i.paidPaisa, 0),
    creditedPaisa: live.reduce((a: number, i: any) => a + i.creditedPaisa, 0),
    outstandingPaisa: live.reduce((a: number, i: any) => a + i.balancePaisa, 0),
    overduePaisa: live.filter((i: any) => i.status === "overdue").reduce((a: number, i: any) => a + i.balancePaisa, 0),
    counts: Object.fromEntries(["draft", "issued", "partially_paid", "paid", "overdue", "void"]
      .map((s) => [s, mapped.filter((i: any) => i.status === s).length])),
  };
  return c.json({ invoices: filtered, summary, profile: await invoiceProfile(c.env.DB) });
});
app.post("/api/v1/nexus/invoices", requireKind("nexus"), async (c) => {
  if (!(await financeAllowed(c))) return c.json({ error: "forbidden", message: "Finance/Super Admin only" }, 403);
  const input = await body(c, invoiceInputSchema); if (isResponse(input)) return input;
  const saved: any = await saveInvoice(c, input as any);
  if (saved.error) return saved.error;
  return c.json({ invoice: mapInvoice(saved.detail) }, 201);
});
app.get("/api/v1/nexus/invoices/:id", requireKind("nexus"), async (c) => {
  const d = await invoiceDetail(c.env.DB, c.req.param("id")!);
  return d ? c.json({ invoice: mapInvoice(d) }) : c.json({ error: "not_found" }, 404);
});
app.patch("/api/v1/nexus/invoices/:id", requireKind("nexus"), async (c) => {
  if (!(await financeAllowed(c))) return c.json({ error: "forbidden", message: "Finance/Super Admin only" }, 403);
  const existing = await first<any>(c.env.DB, "SELECT status FROM vendor_invoices WHERE id=?", c.req.param("id"));
  if (!existing) return c.json({ error: "not_found" }, 404);
  if (existing.status !== "draft") return c.json({ error: "conflict", message: "Issued invoices cannot be edited; use a credit note" }, 409);
  const input = await body(c, invoiceInputSchema); if (isResponse(input)) return input;
  const saved: any = await saveInvoice(c, input as any, c.req.param("id"));
  if (saved.error) return saved.error;
  return c.json({ invoice: mapInvoice(saved.detail) });
});
app.post("/api/v1/nexus/invoices/:id/issue", requireKind("nexus"), async (c) => {
  if (!(await financeAllowed(c))) return c.json({ error: "forbidden", message: "Finance/Super Admin only" }, 403);
  const d = await invoiceDetail(c.env.DB, c.req.param("id")!);
  if (!d) return c.json({ error: "not_found" }, 404);
  if (d.inv.status !== "draft") return c.json({ invoice: mapInvoice(d) });
  const numbering = await nextInvoiceNumber(c.env.DB, "vendor_invoices", d.inv.issue_date, "SG-INV");
  await run(c.env.DB, `UPDATE vendor_invoices SET status='issued',invoice_number=?,sequence_year=?,
    sequence_number=?,seller_profile_json=?,updated_at=? WHERE id=? AND status='draft'`,
    numbering.number, numbering.year, numbering.seq,
    JSON.stringify(await invoiceProfile(c.env.DB)), nowIso(), d.inv.id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "invoice_issued", "invoice", d.inv.id, d.inv.vendor_id, numbering.number, null, true);
  return c.json({ invoice: mapInvoice(await invoiceDetail(c.env.DB, d.inv.id)) });
});
async function sendInvoiceEmail(c: AppContext, id: string) {
  let d = await invoiceDetail(c.env.DB, id);
  if (!d) return c.json({ error: "not_found" }, 404);
  if (d.inv.status === "draft") {
    const numbering = await nextInvoiceNumber(c.env.DB, "vendor_invoices", d.inv.issue_date, "SG-INV");
    await run(c.env.DB, `UPDATE vendor_invoices SET status='issued',invoice_number=?,sequence_year=?,
      sequence_number=?,seller_profile_json=?,updated_at=? WHERE id=?`,
      numbering.number, numbering.year, numbering.seq, JSON.stringify(await invoiceProfile(c.env.DB)), nowIso(), id);
    d = (await invoiceDetail(c.env.DB, id))!;
  }
  if (!d.inv.vendor_email) return c.json({ error: "validation", message: "Vendor has no invoice email" }, 422);
  const pdf = buildInvoicePdf(invoicePdfData(d));
  let binary = ""; for (let i = 0; i < pdf.length; i += 8192)
    binary += String.fromCharCode(...pdf.subarray(i, i + 8192));
  const result = await sendEmail(c.env, {
    to: d.inv.vendor_email,
    subject: `SaveGara invoice ${d.inv.invoice_number} — ${moneyNpr(invoiceBalance(d.inv))} due ${d.inv.due_date}`,
    text: [`Namaste ${d.inv.vendor_name},`, "",
      `Invoice ${d.inv.invoice_number} (${vendorNumberLabel(d.inv.vendor_number) ?? "vendor"}) is attached as PDF.`,
      `Total: ${moneyNpr(d.inv.total_paisa)}`, `Balance due: ${moneyNpr(invoiceBalance(d.inv))}`,
      `Due date: ${d.inv.due_date}`, d.inv.payment_instructions ?? "",
      "", "Please use the invoice number as payment reference.", "— SaveGara"].filter(Boolean).join("\n"),
    idempotencyKey: `invoice/${d.inv.id}/${d.inv.sent_at ?? "first"}`,
    tag: "vendor_invoice",
    attachments: [{ filename: `${d.inv.invoice_number}.pdf`, content: btoa(binary) }],
  });
  if (!result.ok) return c.json({ error: "email_failed",
    message: "Invoice issued and saved, but email was not sent (check Resend). Download PDF or retry Send." }, 502);
  await run(c.env.DB, "UPDATE vendor_invoices SET sent_at=?,email_provider_id=?,updated_at=? WHERE id=?",
    nowIso(), result.providerId ?? null, nowIso(), id);
  await notify(c.env.DB, "vendor", d.inv.vendor_id, "invoice_issued", `Invoice ${d.inv.invoice_number}`,
    `${moneyNpr(invoiceBalance(d.inv))} due ${d.inv.due_date}`, "invoice", id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "invoice_sent", "invoice", id, d.inv.vendor_id, d.inv.invoice_number, null, true);
  return c.json({ invoice: mapInvoice(await invoiceDetail(c.env.DB, id)), emailSent: true });
}
app.post("/api/v1/nexus/invoices/:id/send", requireKind("nexus"), async (c) => {
  if (!(await financeAllowed(c))) return c.json({ error: "forbidden", message: "Finance/Super Admin only" }, 403);
  return sendInvoiceEmail(c, c.req.param("id")!);
});
app.get("/api/v1/nexus/invoices/:id/pdf", requireKind("nexus"), async (c) => {
  const d = await invoiceDetail(c.env.DB, c.req.param("id")!);
  if (!d) return c.json({ error: "not_found" }, 404);
  return invoicePdfResponse(`${d.inv.invoice_number ?? "savegara-invoice-draft"}.pdf`, invoicePdfData(d));
});
app.post("/api/v1/nexus/invoices/:id/payments", requireKind("nexus"), async (c) => {
  if (!(await financeAllowed(c))) return c.json({ error: "forbidden", message: "Finance/Super Admin only" }, 403);
  const input = await body(c, z.object({ amountPaisa: z.number().int().positive(),
    method: z.string().trim().min(2).max(50), reference: z.string().trim().max(160).optional(),
    receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), note: z.string().trim().max(500).optional() }));
  if (isResponse(input)) return input;
  const d = await invoiceDetail(c.env.DB, c.req.param("id")!);
  if (!d) return c.json({ error: "not_found" }, 404);
  if (["draft", "void"].includes(d.inv.status)) return c.json({ error: "conflict", message: "Issue invoice before recording payment" }, 409);
  if (input.amountPaisa > invoiceBalance(d.inv)) return c.json({ error: "validation", message: "Payment exceeds balance due" }, 422);
  const paid = d.inv.paid_paisa + input.amountPaisa;
  const balance = d.inv.total_paisa - paid - d.inv.credited_paisa;
  const upd = await run(c.env.DB, "UPDATE vendor_invoices SET paid_paisa=?,status=?,updated_at=? WHERE id=? AND paid_paisa=? AND credited_paisa=? AND status NOT IN ('draft','void')",
    paid, balance <= 0 ? "paid" : "partially_paid", nowIso(), d.inv.id, d.inv.paid_paisa, d.inv.credited_paisa);
  if (!upd?.meta?.changes) return c.json({ error: "conflict", message: "Invoice changed — refresh before recording payment" }, 409);
  await run(c.env.DB, `INSERT INTO vendor_invoice_payments
    (id,invoice_id,amount_paisa,method,reference,received_at,note,recorded_by,created_at)
    VALUES (?,?,?,?,?,?,?,?,?)`, newId("ivp"), d.inv.id, input.amountPaisa, input.method,
    input.reference ?? null, input.receivedAt ?? new Date().toISOString().slice(0, 10),
    input.note ?? null, c.get("session")!.nexusUserId, nowIso());
  await notify(c.env.DB, "vendor", d.inv.vendor_id, "invoice_payment_received",
    `Payment received for ${d.inv.invoice_number}`, `${moneyNpr(input.amountPaisa)} via ${input.method}`, "invoice", d.inv.id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "invoice_payment_recorded", "invoice", d.inv.id,
    d.inv.vendor_id, input.reference ?? input.method, { amountPaisa: input.amountPaisa }, true);
  return c.json({ invoice: mapInvoice(await invoiceDetail(c.env.DB, d.inv.id)) });
});
app.post("/api/v1/nexus/invoices/:id/credit-notes", requireKind("nexus"), async (c) => {
  if (!(await financeAllowed(c))) return c.json({ error: "forbidden", message: "Finance/Super Admin only" }, 403);
  const input = await body(c, z.object({ reason: z.string().trim().min(3).max(500),
    taxablePaisa: z.number().int().min(0).optional(), totalPaisa: z.number().int().positive().optional(),
    issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }));
  if (isResponse(input)) return input;
  const d = await invoiceDetail(c.env.DB, c.req.param("id")!);
  if (!d) return c.json({ error: "not_found" }, 404);
  if (["draft", "void"].includes(d.inv.status)) return c.json({ error: "conflict", message: "Credit note needs an issued invoice" }, 409);
  const remaining = d.inv.total_paisa - d.inv.credited_paisa;
  const total = input.totalPaisa ?? remaining;
  if (total > remaining) return c.json({ error: "validation", message: "Credit exceeds uncredited invoice total" }, 422);
  const seller = JSON.parse(d.inv.seller_profile_json || "{}");
  const taxable = input.taxablePaisa ?? (seller.vatRegistered ? Math.round(total * 100 / 113) : total);
  if (taxable > total) return c.json({ error: "validation", message: "Taxable amount cannot exceed credit total" }, 422);
  const vat = Math.max(0, total - taxable);
  const issueDate = input.issueDate ?? new Date().toISOString().slice(0, 10);
  const credited = d.inv.credited_paisa + total;
  const balance = d.inv.total_paisa - d.inv.paid_paisa - credited;
  const upd = await run(c.env.DB, "UPDATE vendor_invoices SET credited_paisa=?,status=?,updated_at=? WHERE id=? AND paid_paisa=? AND credited_paisa=? AND status NOT IN ('draft','void')",
    credited, balance <= 0 ? "paid" : d.inv.paid_paisa ? "partially_paid" : "issued", nowIso(), d.inv.id, d.inv.paid_paisa, d.inv.credited_paisa);
  if (!upd?.meta?.changes) return c.json({ error: "conflict", message: "Invoice changed — refresh before credit note" }, 409);
  const numbering = await nextInvoiceNumber(c.env.DB, "vendor_credit_notes", issueDate, "SG-CN");
  const cnId = newId("cn");
  await run(c.env.DB, `INSERT INTO vendor_credit_notes
    (id,credit_note_number,sequence_year,sequence_number,invoice_id,vendor_id,issue_date,reason,
     taxable_paisa,vat_paisa,total_paisa,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    cnId, numbering.number, numbering.year, numbering.seq, d.inv.id, d.inv.vendor_id,
    issueDate, input.reason, taxable, vat, total, c.get("session")!.nexusUserId, nowIso());
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "credit_note_issued", "credit_note", cnId,
    d.inv.vendor_id, numbering.number, { invoice: d.inv.invoice_number, totalPaisa: total }, true);
  return c.json({ invoice: mapInvoice(await invoiceDetail(c.env.DB, d.inv.id)),
    creditNoteNumber: numbering.number }, 201);
});
app.post("/api/v1/nexus/invoices/:id/void", requireKind("nexus"), async (c) => {
  if (!(await financeAllowed(c))) return c.json({ error: "forbidden", message: "Finance/Super Admin only" }, 403);
  const input = await body(c, z.object({ reason: z.string().trim().min(3).max(500) }));
  if (isResponse(input)) return input;
  const d = await invoiceDetail(c.env.DB, c.req.param("id")!);
  if (!d) return c.json({ error: "not_found" }, 404);
  if (d.inv.paid_paisa || d.inv.credited_paisa)
    return c.json({ error: "conflict", message: "Paid/credited invoice cannot be voided; use credit note/refund process" }, 409);
  await run(c.env.DB, "UPDATE vendor_invoices SET status='void',voided_at=?,void_reason=?,updated_at=? WHERE id=?",
    nowIso(), input.reason, nowIso(), d.inv.id);
  await audit(c.env.DB, c.get("session")!.nexusUserId!, "invoice_voided", "invoice", d.inv.id,
    d.inv.vendor_id, input.reason, { invoice: d.inv.invoice_number }, true);
  return c.json({ invoice: mapInvoice(await invoiceDetail(c.env.DB, d.inv.id)) });
});
app.get("/api/v1/nexus/export/invoices.csv", requireKind("nexus"), async (c) => {
  const rows = await all<any>(c.env.DB, "SELECT * FROM vendor_invoices ORDER BY issue_date, created_at");
  const esc = (v: any) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const csv = [["invoice_number","fiscal_year","vendor_number","vendor","vendor_pan","status","issue_date","due_date",
    "taxable_npr","vat_npr","total_npr","paid_npr","credited_npr","balance_npr","sent_at"],
    ...rows.map((r) => [r.invoice_number, nepalFiscalYear(r.issue_date).label, vendorNumberLabel(r.vendor_number),
      r.vendor_name, r.vendor_pan, invoiceStatus(r), r.issue_date, r.due_date,
      r.taxable_paisa / 100, r.vat_paisa / 100, r.total_paisa / 100, r.paid_paisa / 100,
      r.credited_paisa / 100, invoiceBalance(r) / 100, r.sent_at])]
    .map((r) => r.map(esc).join(",")).join("\n");
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8",
    "content-disposition": 'attachment; filename="savegara-invoices.csv"' } });
});
app.get("/api/v1/vendor/invoices", requireKind("vendor"), async (c) => {
  const rows = await all<any>(c.env.DB,
    "SELECT * FROM vendor_invoices WHERE vendor_id=? AND status!='draft' ORDER BY issue_date DESC",
    c.get("session")!.vendorId);
  return c.json({ invoices: rows.map((r) => mapInvoice(r)) });
});
app.get("/api/v1/vendor/invoices/:id/pdf", requireKind("vendor"), async (c) => {
  const d = await invoiceDetail(c.env.DB, c.req.param("id")!);
  if (!d || d.inv.vendor_id !== c.get("session")!.vendorId || d.inv.status === "draft")
    return c.json({ error: "not_found" }, 404);
  return invoicePdfResponse(`${d.inv.invoice_number}.pdf`, invoicePdfData(d));
});

async function latestFeeAgreementSafe(db: D1Database, vendorId: string) {
  const ready = await vendorFeeReady(db, vendorId);
  return ready.agreement
    ? { commissionRateBps: ready.agreement.commission_rate_bps,
        agreedDiscountBps: ready.agreement.agreed_discount_bps ?? null,
        signerName: ready.agreement.signer_name,
        acceptedAt: ready.agreement.accepted_at, current: ready.accepted }
    : null;
}

registerBookingFeeRoutes(app);

export default app;
