import { Hono } from "hono";
import { z } from "zod";
import {
  all, first, run, notify, activity, newId, nowIso, slugify,
  hashPassword, verifyPassword, sha256Hex, timingSafeEqual, randomDigits, claimCode,
  mobileSchema, emailSchema, passwordSchema, DEFAULT_CATEGORIES,
  type Env,
} from "./lib";
import { optionalSession, requireKind, createSession, logout, type AppContext } from "./auth";

type Vars = { session?: import("./lib").SessionUser };
const app = new Hono<{ Bindings: Env; Variables: Vars }>();

app.use("*", optionalSession);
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

// ---------------------------------------------------------------- health/site
app.get("/api/v1/health", (c) => c.json({ ok: true, service: "savegara-api", env: c.env.APP_ENV ?? "local" }));

app.get("/api/v1/categories", async (c) => {
  const rows = await all<any>(c.env.DB, "SELECT id, name, slug, sort_order, is_hero FROM categories ORDER BY sort_order, name");
  const categories = rows.length
    ? rows.map((r) => ({ id: r.id, name: r.name, slug: r.slug, sortOrder: r.sort_order, isHero: !!r.is_hero }))
    : DEFAULT_CATEGORIES.map(([id, name, slug, sortOrder, isHero]) => ({ id, name, slug, sortOrder, isHero: !!isHero }));
  return c.json({ categories, source: rows.length ? "db" : "defaults" });
});

// ---------------------------------------------------------------- deals
const DEAL_SELECT = `
  SELECT d.*, v.business_name AS vendor_name, v.status AS vendor_status,
         cat.slug AS category_slug, cat.name AS category_name,
         b.area AS branch_area, b.city AS branch_city,
         COALESCE((SELECT AVG(rating) FROM reviews r WHERE r.deal_id = d.id AND r.status='published'), 0) AS rating,
         (SELECT COUNT(*) FROM reviews r WHERE r.deal_id = d.id AND r.status='published') AS review_count
  FROM deals d
  JOIN vendors v ON v.id = d.vendor_id
  LEFT JOIN categories cat ON cat.id = d.category_id
  LEFT JOIN vendor_branches b ON b.vendor_id = d.vendor_id AND b.is_primary = 1`;

/** photo_keys_json entries: an https image URL, or "r2:<key>" for a direct
 *  upload in the MEDIA bucket (served by this Worker at /media/<key>). */
function photoUrlFrom(r: any): string | undefined {
  try {
    const keys = JSON.parse(r.photo_keys_json ?? "[]");
    const first = Array.isArray(keys) ? keys[0] : undefined;
    if (typeof first !== "string") return undefined;
    if (first.startsWith("https://")) return first;
    if (first.startsWith("r2:")) return `/media/${first.slice(3)}`;
    return undefined;
  } catch { return undefined; }
}

function storedPhoto(photoUrl: string | undefined): string | null {
  if (!photoUrl) return null;
  // Vendor edit form round-trips the resolved /media/<key> URL: keep the key.
  if (photoUrl.startsWith("/media/")) return JSON.stringify([`r2:${photoUrl.slice(7)}`]);
  return JSON.stringify([photoUrl]);
}

function mapDeal(r: any) {
  const total = r.quantity_total ?? 0;
  const photoUrl = photoUrlFrom(r);
  return {
    id: r.id, title: r.title, description: r.description ?? undefined,
    vendorId: r.vendor_id, vendorName: r.vendor_name,
    category: r.category_slug ?? "all", categoryName: r.category_name ?? undefined,
    area: r.branch_area ?? "", city: r.branch_city ?? "Kathmandu Valley",
    normalPricePaisa: r.normal_price_paisa, dealPricePaisa: r.deal_price_paisa,
    memberPricePaisa: r.member_price_paisa ?? undefined,
    quantityTotal: total, quantityLeft: Math.max(0, total - (r.quantity_claimed ?? 0)),
    rating: r.rating ? Number(r.rating) : undefined, reviewCount: r.review_count ?? 0,
    expiresAt: r.expires_at ?? undefined, paymentMode: r.payment_mode,
    tokenAmountPaisa: r.token_amount_paisa ?? undefined,
    terms: r.terms_inclusions ?? undefined, redemptionMethod: r.redemption_method ?? undefined,
    cancellationPolicy: r.cancellation_policy ?? undefined,
    photoUrl, imageUrl: photoUrl,
    plusOnly: !!r.plus_member_only, earlyAccess: (r.plus_early_access_minutes ?? 0) > 0,
    deliveryAvailable: r.delivery_mode !== "visit", bookable: !!r.bookable,
    status: r.status, createdAt: r.created_at,
  };
}

app.get("/api/v1/deals", async (c) => {
  const q = c.req.query();
  const where = ["d.status = 'live'", "v.status = 'active'", "d.deleted_at IS NULL",
    "(d.expires_at IS NULL OR d.expires_at > ?)"];
  const params: unknown[] = [nowIso()];
  if (q.search) { where.push("(d.title LIKE ? OR d.description LIKE ? OR v.business_name LIKE ?)"); const s = `%${q.search}%`; params.push(s, s, s); }
  if (q.category && q.category !== "all") { where.push("cat.slug = ?"); params.push(q.category); }
  if (q.max_price_paisa && Number.isFinite(+q.max_price_paisa)) { where.push("d.deal_price_paisa <= ?"); params.push(+q.max_price_paisa); }
  if (q.min_discount && Number.isFinite(+q.min_discount))
    { where.push("d.normal_price_paisa > 0 AND (1.0 - CAST(d.deal_price_paisa AS REAL)/d.normal_price_paisa)*100 >= ?"); params.push(+q.min_discount); }
  if (q.delivery === "1") where.push("d.delivery_mode IN ('delivery','both')");
  if (q.plus === "1") where.push("(d.plus_member_only = 1 OR d.member_price_paisa IS NOT NULL)");
  if (q.area) { where.push("b.area = ?"); params.push(q.area); }
  const order = {
    discount: "CAST(d.deal_price_paisa AS REAL)/NULLIF(d.normal_price_paisa,0) ASC",
    ending: "d.expires_at ASC",
    newest: "d.created_at DESC",
    price_low: "d.deal_price_paisa ASC",
    trending: "d.quantity_claimed DESC, d.created_at DESC",
  }[q.sort ?? "trending"] ?? "d.quantity_claimed DESC, d.created_at DESC";
  const limit = Math.min(100, Math.max(1, parseInt(q.limit ?? "50") || 50));
  const rows = await all<any>(c.env.DB, `${DEAL_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ?`, ...params, limit);
  return c.json({ deals: rows.map(mapDeal) });
});

app.get("/api/v1/deals/:id", async (c) => {
  const row = await first<any>(c.env.DB, `${DEAL_SELECT} WHERE d.id = ? AND d.deleted_at IS NULL`, c.req.param("id"));
  if (!row || row.status !== "live" || row.vendor_status !== "active")
    return c.json({ error: "not_found", message: "Deal not found or not live" }, 404);
  const slots = await all<any>(c.env.DB,
    "SELECT * FROM deal_slots WHERE deal_id = ? ORDER BY slot_date, starts_at", row.id);
  const branches = await all<any>(c.env.DB,
    "SELECT id, name, area, city, address FROM vendor_branches WHERE vendor_id = ? ORDER BY is_primary DESC", row.vendor_id);
  return c.json({
    deal: {
      ...mapDeal(row),
      bookableSlots: slots.map((s) => ({
        id: s.id, date: s.slot_date, startsAt: s.starts_at, endsAt: s.ends_at,
        label: `${s.slot_date} ${s.starts_at}`, capacity: s.capacity,
        capacityLeft: Math.max(0, s.capacity - s.booked), isPeak: !!s.is_peak, branchId: s.branch_id,
      })),
      branches,
    },
  });
});

// ---------------------------------------------------------------- customer auth
const customerSignup = z.object({
  name: z.string().trim().min(2).max(80),
  mobile: mobileSchema,
  email: emailSchema.optional(),
  password: passwordSchema,
  consent: z.literal(true, { message: "Terms/privacy consent required" }),
});

app.post("/api/v1/auth/customer/signup", async (c) => {
  const input = await body(c, customerSignup);
  if (isResponse(input)) return input;
  const existing = await first(c.env.DB,
    "SELECT id FROM users WHERE mobile = ? OR (? IS NOT NULL AND email = ?)",
    input.mobile, input.email ?? null, input.email ?? null);
  if (existing) return c.json({ error: "conflict", message: "Mobile or email already registered" }, 409);
  const id = newId("usr"), now = nowIso();
  await run(c.env.DB,
    `INSERT INTO users (id, name, mobile, email, password_hash, referral_code, consent_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, input.name, input.mobile, input.email ?? null, await hashPassword(input.password),
    `SG${randomDigits(6)}`, now, now, now);
  const token = await createSession(c, { userId: id });
  await activity(c.env.DB, "customer", id, "customer_joined", "user", id, `${input.name} joined`);
  return c.json({ user: { id, name: input.name, mobile: input.mobile, email: input.email ?? null, mobileVerified: false }, token }, 201);
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3), // mobile or email
  password: z.string().min(1),
});

app.post("/api/v1/auth/customer/login", async (c) => {
  const input = await body(c, loginSchema);
  if (isResponse(input)) return input;
  const ident = input.identifier.replace(/[\s-]/g, "");
  const user = await first<any>(c.env.DB,
    "SELECT * FROM users WHERE (mobile = ? OR email = ?) AND status = 'active' AND deleted_at IS NULL",
    ident, input.identifier.toLowerCase());
  if (!user || !(await verifyPassword(input.password, user.password_hash)))
    return c.json({ error: "unauthorized", message: "Wrong mobile/email or password" }, 401);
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

app.get("/api/v1/me", requireKind("customer"), async (c) => {
  const user = await first<any>(c.env.DB, "SELECT * FROM users WHERE id = ?", c.get("session")!.userId);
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
  // Production has no SMS/email provider yet: refuse before creating a code
  // nobody can receive (and before burning the 60s resend window).
  if (c.env.APP_ENV === "production")
    return c.json({ ok: false, error: "provider_not_connected", message: "SMS/email provider not connected yet — mobile verification is not available yet. Pay-at-venue deals can still be claimed with your account." }, 501);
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

// ---------------------------------------------------------------- claims
const claimCreate = z.object({
  dealId: z.string().min(1),
  slotId: z.string().optional(),
  branchId: z.string().optional(),
  partySize: z.number().int().min(1).max(20).default(1),
});

app.post("/api/v1/claims", requireKind("customer"), async (c) => {
  const input = await body(c, claimCreate);
  if (isResponse(input)) return input;
  const userId = c.get("session")!.userId!;
  const partySize: number = input.partySize ?? 1;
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
  const needsVerified = deal.payment_mode !== "pay_at_venue";
  if (needsVerified && !user.mobile_verified_at)
    return c.json({ error: "verification_required", message: "Verify your mobile first for token/prepay deals" }, 403);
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

  const totalPaisa = deal.deal_price_paisa * partySize;
  const commissionBps = deal.commission_rate_bps ?? 1000; // 10% default
  const prepaidPaisa = deal.payment_mode === "full_prepay" ? totalPaisa
    : deal.payment_mode === "token" ? Math.min(deal.token_amount_paisa ?? 50_000, totalPaisa) : 0;
  const commission = deal.payment_mode === "pay_at_venue" ? 0 : Math.round((totalPaisa * commissionBps) / 10_000);
  const vendorPayable = Math.max(0, prepaidPaisa - commission);
  const status = deal.accept_required ? "pending_acceptance" : "issued";
  const id = newId("clm"), code = claimCode(), now = nowIso();
  await run(c.env.DB,
    `INSERT INTO claims (id, deal_id, vendor_id, user_id, branch_id, slot_id, party_size, status,
       claim_code, payment_mode, amount_paid_paisa, commission_paisa, vendor_payable_paisa,
       balance_due_paisa, payout_status, accepted_at, expires_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'none', ?, ?, ?, ?)`,
    id, deal.id, deal.vendor_id, userId, input.branchId ?? slot?.branch_id ?? null,
    input.slotId ?? null, partySize, status, code, deal.payment_mode,
    commission, vendorPayable, totalPaisa - prepaidPaisa,
    status === "issued" ? now : null, deal.expires_at ?? null, now, now);
  await run(c.env.DB, "UPDATE deals SET quantity_claimed = quantity_claimed + ?, updated_at = ? WHERE id = ?",
    partySize, now, deal.id);
  if (slot) await run(c.env.DB, "UPDATE deal_slots SET booked = booked + ?, updated_at = ? WHERE id = ?",
    partySize, now, slot.id);
  await notify(c.env.DB, "vendor", deal.vendor_id, "claim_new",
    `New claim: ${deal.title}`, `${user.name} claimed for ${partySize}. Code ${code}.`, "claim", id);
  await notify(c.env.DB, "customer", userId, status === "issued" ? "claim_accepted" : "claim_requested",
    status === "issued" ? "Offer accepted — you're entitled" : "Booking requested",
    `${deal.title} · code ${code} · balance due NPR ${Math.round((totalPaisa - prepaidPaisa) / 100)}`, "claim", id);
  await activity(c.env.DB, "customer", userId, "claim", "claim", id, `${user.name} claimed ${deal.title}`);
  return c.json({
    claim: {
      id, claimCode: code, status, dealId: deal.id, dealTitle: deal.title,
      partySize: partySize, paymentMode: deal.payment_mode,
      totalPaisa, prepaidDuePaisa: prepaidPaisa, commissionPaisa: commission,
      vendorPayablePaisa: vendorPayable, balanceDuePaisa: totalPaisa - prepaidPaisa,
      quantityLeft: deal.quantity_total == null ? null : deal.quantity_total - deal.quantity_claimed - partySize,
    },
  }, 201);
});

app.get("/api/v1/claims", requireKind("customer"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT cl.*, d.title AS deal_title, v.business_name AS vendor_name
     FROM claims cl JOIN deals d ON d.id = cl.deal_id JOIN vendors v ON v.id = cl.vendor_id
     WHERE cl.user_id = ? ORDER BY cl.created_at DESC`, c.get("session")!.userId);
  return c.json({ claims: rows.map(mapClaim) });
});

function mapClaim(r: any) {
  return {
    id: r.id, claimCode: r.claim_code, status: r.status, dealId: r.deal_id,
    dealTitle: r.deal_title, vendorName: r.vendor_name, partySize: r.party_size,
    paymentMode: r.payment_mode, amountPaidPaisa: r.amount_paid_paisa,
    commissionPaisa: r.commission_paisa, vendorPayablePaisa: r.vendor_payable_paisa,
    balanceDuePaisa: r.balance_due_paisa, payoutStatus: r.payout_status,
    slotId: r.slot_id, branchId: r.branch_id, expiresAt: r.expires_at,
    redeemedAt: r.redeemed_at, createdAt: r.created_at,
  };
}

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
});

app.post("/api/v1/vendor/auth/signup", async (c) => {
  const input = await body(c, vendorSignup);
  if (isResponse(input)) return input;
  const existing = await first(c.env.DB, "SELECT id FROM vendors WHERE email = ?", input.email);
  if (existing) return c.json({ error: "conflict", message: "Vendor email already registered" }, 409);
  const vendorId = newId("ven"), staffId = newId("stf"), now = nowIso();
  await run(c.env.DB,
    `INSERT INTO vendors (id, business_name, slug, owner_name, email, mobile, category, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?, ?)`,
    vendorId, input.businessName, `${slugify(input.businessName)}-${vendorId.slice(-6)}`,
    input.ownerName, input.email, input.mobile, input.category ?? null, now, now);
  await run(c.env.DB,
    `INSERT INTO vendor_staff (id, vendor_id, name, email, password_hash, role, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'owner', ?, ?)`,
    staffId, vendorId, input.ownerName, input.email, await hashPassword(input.password), now, now);
  await run(c.env.DB,
    `INSERT INTO vendor_branches (id, vendor_id, name, area, city, is_primary, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
    newId("brn"), vendorId, input.businessName, input.area ?? null, input.city, now, now);
  // Record contract acceptance against seeded contract versions when present.
  const contracts = await all<any>(c.env.DB, "SELECT id, body FROM contracts");
  for (const contract of contracts) {
    await run(c.env.DB,
      `INSERT OR IGNORE INTO contract_acceptances
         (id, vendor_id, contract_id, signer_name, content_hash, device_info, session_ref, accepted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      newId("acc"), vendorId, contract.id, input.signerName,
      await sha256Hex(contract.body), c.req.header("user-agent") ?? null, staffId, now);
  }
  await notify(c.env.DB, "nexus", "nexus", "vendor_joined", `New vendor: ${input.businessName}`,
    "Pending Nexus approval", "vendor", vendorId);
  await activity(c.env.DB, "vendor", vendorId, "vendor_joined", "vendor", vendorId,
    `${input.businessName} registered, pending approval`);
  const token = await createSession(c, { vendorStaffId: staffId });
  return c.json({ vendor: { id: vendorId, businessName: input.businessName, status: "pending_approval" }, token }, 201);
});

app.post("/api/v1/vendor/auth/login", async (c) => {
  const input = await body(c, z.object({ email: emailSchema, password: z.string().min(1) }));
  if (isResponse(input)) return input;
  const staff = await first<any>(c.env.DB,
    `SELECT vs.*, v.business_name, v.status AS vendor_status FROM vendor_staff vs
     JOIN vendors v ON v.id = vs.vendor_id
     WHERE vs.email = ? AND vs.status = 'active' AND v.deleted_at IS NULL`, input.email);
  if (!staff || !(await verifyPassword(input.password, staff.password_hash)))
    return c.json({ error: "unauthorized", message: "Wrong email or password" }, 401);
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
  const signed = await first<any>(c.env.DB,
    "SELECT COUNT(*) AS n FROM contract_acceptances WHERE vendor_id = ?", s.vendorId);
  return c.json({
    vendor: {
      id: vendor.id, businessName: vendor.business_name, status: vendor.status,
      email: vendor.email, mobile: vendor.mobile, category: vendor.category,
      contractSigned: (signed?.n ?? 0) > 0,
    },
    role: s.vendorRole,
  });
});

// Vendor offers (minimal v1: create + list, go-live checklist enforced)
const offerCreate = z.object({
  title: z.string().trim().min(3).max(160),
  categorySlug: z.string().trim().max(60).optional(),
  description: z.string().trim().max(2000).optional(),
  normalPricePaisa: z.number().int().positive(),
  dealPricePaisa: z.number().int().positive(),
  quantityTotal: z.number().int().positive().max(100000),
  paymentMode: z.enum(["pay_at_venue", "token", "full_prepay"]).default("pay_at_venue"),
  tokenAmountPaisa: z.number().int().positive().optional(),
  termsInclusions: z.string().trim().min(3).max(2000),
  redemptionMethod: z.string().trim().min(3).max(1000),
  expiresAt: z.string().datetime().optional(),
  photoUrl: z.string().trim().max(2048).refine(
    (u) => u === "" || u.startsWith("https://") || /^\/media\/offers\/[A-Za-z0-9_\-./]+$/.test(u),
    "Photo URL must start with https://").optional(),
  publish: z.boolean().default(false),
});

app.post("/api/v1/vendor/offers", requireKind("vendor"), async (c) => {
  const input = await body(c, offerCreate);
  if (isResponse(input)) return input;
  if (input.dealPricePaisa >= input.normalPricePaisa)
    return c.json({ error: "validation", message: "Deal price must be below normal price" }, 422);
  const s = c.get("session")!;
  const vendor = await first<any>(c.env.DB, "SELECT status FROM vendors WHERE id = ?", s.vendorId);
  const category = input.categorySlug
    ? await first<any>(c.env.DB, "SELECT id FROM categories WHERE slug = ?", input.categorySlug) : null;
  const status = input.publish && vendor?.status === "active" ? "live" : "paused";
  const pausedReason = status === "paused"
    ? (vendor?.status !== "active" ? "Vendor pending Nexus approval" : "Draft — publish to go live") : null;
  const id = newId("deal"), now = nowIso();
  await run(c.env.DB,
    `INSERT INTO deals (id, vendor_id, category_id, title, description, status, paused_reason,
       normal_price_paisa, deal_price_paisa, quantity_total, payment_mode, token_amount_paisa,
       terms_inclusions, redemption_method, expires_at, photo_keys_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, s.vendorId, category?.id ?? null, input.title, input.description ?? null, status, pausedReason,
    input.normalPricePaisa, input.dealPricePaisa, input.quantityTotal, input.paymentMode,
    input.tokenAmountPaisa ?? null, input.termsInclusions, input.redemptionMethod,
    input.expiresAt ?? null, storedPhoto(input.photoUrl), now, now);
  await activity(c.env.DB, "vendor", s.vendorId!, status === "live" ? "deal_published" : "deal_created",
    "deal", id, input.title);
  return c.json({ offer: { id, title: input.title, status, pausedReason, photoUrl: input.photoUrl || undefined } }, 201);
});

app.get("/api/v1/vendor/offers", requireKind("vendor"), async (c) => {
  const rows = await all<any>(c.env.DB, `${DEAL_SELECT} WHERE d.vendor_id = ? AND d.deleted_at IS NULL ORDER BY d.created_at DESC`,
    c.get("session")!.vendorId);
  return c.json({ offers: rows.map((r) => ({ ...mapDeal(r), pausedReason: r.paused_reason })) });
});

app.get("/api/v1/vendor/orders", requireKind("vendor"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT cl.*, d.title AS deal_title, u.name AS customer_name
     FROM claims cl JOIN deals d ON d.id = cl.deal_id JOIN users u ON u.id = cl.user_id
     WHERE cl.vendor_id = ? ORDER BY cl.created_at DESC`, c.get("session")!.vendorId);
  return c.json({ orders: rows.map((r) => ({ ...mapClaim(r), customerName: r.customer_name })) });
});

const redeemSchema = z.object({ claimCode: z.string().trim().min(4).max(32) });
app.post("/api/v1/vendor/orders/redeem", requireKind("vendor"), async (c) => {
  const input = await body(c, redeemSchema);
  if (isResponse(input)) return input;
  const s = c.get("session")!;
  const claim = await first<any>(c.env.DB,
    `SELECT cl.*, d.title AS deal_title FROM claims cl JOIN deals d ON d.id = cl.deal_id
     WHERE cl.claim_code = ?`, input.claimCode.toUpperCase());
  if (!claim) return c.json({ error: "not_found", message: "Claim code not found" }, 404);
  if (claim.vendor_id !== s.vendorId)
    return c.json({ error: "forbidden", message: "This code belongs to another vendor" }, 403);
  if (claim.status === "redeemed") return c.json({ error: "conflict", message: "Already redeemed" }, 409);
  if (claim.status !== "issued")
    return c.json({ error: "conflict", message: `Claim is ${claim.status}, cannot redeem` }, 409);
  const now = nowIso();
  const payout = claim.payout_status === "held" ? "released" : claim.payout_status;
  await run(c.env.DB,
    "UPDATE claims SET status='redeemed', redeemed_at=?, redeemed_by_staff_id=?, payout_status=?, updated_at=? WHERE id=?",
    now, s.vendorStaffId, payout, now, claim.id);
  if (payout === "released")
    await run(c.env.DB,
      `INSERT INTO payout_ledger (id, vendor_id, claim_id, entry_kind, amount_paisa, note, created_by, created_at)
       VALUES (?, ?, ?, 'released', ?, 'Released on redemption', ?, ?)`,
      newId("pay"), s.vendorId, claim.id, claim.vendor_payable_paisa, s.vendorStaffId, now);
  await notify(c.env.DB, "customer", claim.user_id, "claim_redeemed", "Deal redeemed",
    `${claim.deal_title} · code ${claim.claim_code}`, "claim", claim.id);
  await activity(c.env.DB, "vendor", s.vendorId!, "redeem", "claim", claim.id, `Redeemed ${claim.deal_title}`);
  return c.json({ ok: true, claim: { id: claim.id, claimCode: claim.claim_code, status: "redeemed", payoutStatus: payout } });
});

// Vendor offer edit / business / money / sales (portal v1)
const offerPatch = offerCreate.partial().extend({ status: z.enum(["paused", "live", "ended"]).optional() });
app.patch("/api/v1/vendor/offers/:id", requireKind("vendor"), async (c) => {
  const input = await body(c, offerPatch);
  if (isResponse(input)) return input;
  const s = c.get("session")!;
  const deal = await first<any>(c.env.DB, "SELECT * FROM deals WHERE id=? AND vendor_id=? AND deleted_at IS NULL", c.req.param("id"), s.vendorId);
  if (!deal) return c.json({ error: "not_found", message: "Offer not found" }, 404);
  const normal = input.normalPricePaisa ?? deal.normal_price_paisa;
  const dealPrice = input.dealPricePaisa ?? deal.deal_price_paisa;
  if (dealPrice >= normal) return c.json({ error: "validation", message: "Deal price must be below normal price" }, 422);
  const vendor = await first<any>(c.env.DB, "SELECT status FROM vendors WHERE id=?", s.vendorId);
  let status = input.status ?? (input.publish ? "live" : deal.status);
  let pausedReason: string | null = deal.paused_reason;
  if (status === "live" && vendor?.status !== "active") { status = "paused"; pausedReason = "Vendor pending Nexus approval"; }
  else if (status === "live") pausedReason = null;
  else if (status === "paused") pausedReason = input.publish ? pausedReason : "Paused by vendor — edit and publish to go live";
  const category = input.categorySlug ? await first<any>(c.env.DB, "SELECT id FROM categories WHERE slug=?", input.categorySlug) : null;
  await run(c.env.DB, `UPDATE deals SET title=?, description=?, category_id=COALESCE(?,category_id), status=?, paused_reason=?,
    normal_price_paisa=?, deal_price_paisa=?, quantity_total=?, payment_mode=?, token_amount_paisa=?,
    terms_inclusions=?, redemption_method=?, expires_at=?, photo_keys_json=?, updated_at=? WHERE id=?`,
    input.title ?? deal.title, input.description ?? deal.description, category?.id ?? null, status, pausedReason,
    normal, dealPrice, input.quantityTotal ?? deal.quantity_total, input.paymentMode ?? deal.payment_mode,
    input.tokenAmountPaisa ?? deal.token_amount_paisa, input.termsInclusions ?? deal.terms_inclusions,
    input.redemptionMethod ?? deal.redemption_method, input.expiresAt ?? deal.expires_at,
    input.photoUrl === undefined ? deal.photo_keys_json : storedPhoto(input.photoUrl),
    nowIso(), deal.id);
  await activity(c.env.DB, "vendor", s.vendorId!, "deal_updated", "deal", deal.id, input.title ?? deal.title);
  return c.json({ offer: { id: deal.id, status, pausedReason } });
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
  let file: unknown;
  try {
    const form = await c.req.formData();
    file = form.get("photo") ?? form.get("file");
  } catch { file = null; }
  if (!(file instanceof File) || file.size === 0)
    return c.json({ error: "validation", message: "Choose a photo file (JPEG, PNG or WebP, max 5 MB)" }, 422);
  if (file.size > MAX_PHOTO_BYTES)
    return c.json({ error: "too_large", message: "Photo is over 5 MB — choose a smaller photo" }, 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffImage(bytes);
  if (!sniffed)
    return c.json({ error: "validation", message: "That file is not a JPEG, PNG or WebP photo" }, 422);
  const key = `offers/${s.vendorId}/${deal.id}/${crypto.randomUUID()}.${sniffed.ext}`;
  await c.env.MEDIA.put(key, bytes, {
    httpMetadata: { contentType: sniffed.contentType, cacheControl: "public, max-age=31536000, immutable" },
    customMetadata: { vendorId: s.vendorId!, dealId: deal.id },
  });
  // Replace previous photo; delete the old R2 object (best effort).
  let oldKey: string | undefined;
  try {
    const prev = JSON.parse(deal.photo_keys_json ?? "[]")?.[0];
    if (typeof prev === "string" && prev.startsWith("r2:")) oldKey = prev.slice(3);
  } catch { /* ignore */ }
  await run(c.env.DB, "UPDATE deals SET photo_keys_json=?, updated_at=? WHERE id=?",
    JSON.stringify([`r2:${key}`]), nowIso(), deal.id);
  if (oldKey && oldKey !== key) await c.env.MEDIA.delete(oldKey).catch(() => {});
  await activity(c.env.DB, "vendor", s.vendorId!, "deal_photo_uploaded", "deal", deal.id, deal.title);
  return c.json({ ok: true, photoUrl: `/media/${key}`, imageUrl: `/media/${key}` }, 201);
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
  const s = c.get("session")!;
  const rows = await all<any>(c.env.DB,
    `SELECT payout_status, COUNT(*) n, COALESCE(SUM(vendor_payable_paisa),0) total
     FROM claims WHERE vendor_id=? GROUP BY payout_status`, s.vendorId);
  const ledger = await all<any>(c.env.DB,
    "SELECT * FROM payout_ledger WHERE vendor_id=? ORDER BY created_at DESC LIMIT 50", s.vendorId);
  return c.json({
    byPayoutStatus: rows.map((r) => ({ status: r.payout_status, count: r.n, totalPaisa: r.total })),
    ledger: ledger.map((l) => ({ id: l.id, kind: l.entry_kind, amountPaisa: l.amount_paisa, note: l.note, createdAt: l.created_at })),
    note: "Pay-at-venue deals carry no commission. Token/prepay money is held by SaveGara, released on redemption, then marked paid out by Nexus. Automatic payout is not connected yet.",
  });
});

app.get("/api/v1/vendor/sales", requireKind("vendor"), async (c) => {
  const s = c.get("session")!;
  const redeemed = await all<any>(c.env.DB,
    `SELECT cl.redeemed_at, cl.amount_paid_paisa, cl.balance_due_paisa, d.title
     FROM claims cl JOIN deals d ON d.id=cl.deal_id
     WHERE cl.vendor_id=? AND cl.status='redeemed' ORDER BY cl.redeemed_at`, s.vendorId);
  const totalPaisa = redeemed.reduce((sum, r) => sum + (r.amount_paid_paisa ?? 0) + (r.balance_due_paisa ?? 0), 0);
  return c.json({
    redeemedCount: redeemed.length, totalSalesPaisa: totalPaisa,
    averageOrderPaisa: redeemed.length ? Math.round(totalPaisa / redeemed.length) : 0,
    byOffer: Object.values(redeemed.reduce((acc: any, r) => {
      acc[r.title] ??= { title: r.title, count: 0, totalPaisa: 0 };
      acc[r.title].count++; acc[r.title].totalPaisa += (r.amount_paid_paisa ?? 0) + (r.balance_due_paisa ?? 0);
      return acc;
    }, {})),
    note: redeemed.length ? "Real redeemed orders only." : "No redeemed orders yet — analytics fill from real redemptions, nothing is estimated.",
  });
});

// Nexus CRM + money (portal v1)
app.get("/api/v1/nexus/vendors", requireKind("nexus"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT v.*, (SELECT COUNT(*) FROM deals d WHERE d.vendor_id=v.id AND d.deleted_at IS NULL) deals,
            (SELECT COUNT(*) FROM claims cl WHERE cl.vendor_id=v.id) claims,
            (SELECT COUNT(*) FROM claims cl WHERE cl.vendor_id=v.id AND cl.status='redeemed') redeemed,
            (SELECT COUNT(*) FROM contract_acceptances ca WHERE ca.vendor_id=v.id) contracts
     FROM vendors v WHERE v.deleted_at IS NULL ORDER BY v.created_at DESC`);
  return c.json({ vendors: rows.map((v) => ({
    id: v.id, businessName: v.business_name, ownerName: v.owner_name, email: v.email, mobile: v.mobile,
    category: v.category, status: v.status, deals: v.deals, claims: v.claims, redeemed: v.redeemed,
    contractSigned: v.contracts > 0, createdAt: v.created_at,
  })) });
});

app.get("/api/v1/nexus/money", requireKind("nexus"), async (c) => {
  const rows = await all<any>(c.env.DB,
    `SELECT payout_status, COUNT(*) n, COALESCE(SUM(vendor_payable_paisa),0) payable,
            COALESCE(SUM(commission_paisa),0) commission FROM claims GROUP BY payout_status`);
  return c.json({
    byPayoutStatus: rows.map((r) => ({ status: r.payout_status, count: r.n, vendorPayablePaisa: r.payable, commissionPaisa: r.commission })),
    note: "Payout queue is read-only in v1: mark-paid-out, refunds and automatic eSewa/Khalti checkout land after merchant approval. No money moves from this screen.",
  });
});

// ---------------------------------------------------------------- notifications
app.get("/api/v1/notifications", async (c) => {
  const s = c.get("session");
  if (!s) return c.json({ error: "unauthorized" }, 401);
  const recipientId = s.kind === "customer" ? s.userId! : s.kind === "vendor" ? s.vendorId! : "nexus";
  const rows = await all<any>(c.env.DB,
    `SELECT * FROM notifications WHERE recipient_kind = ? AND recipient_id = ?
     ORDER BY created_at DESC LIMIT 100`, s.kind, recipientId);
  return c.json({
    notifications: rows.map((r) => ({
      id: r.id, kind: r.kind, title: r.title, body: r.body,
      entityKind: r.entity_kind, entityId: r.entity_id,
      read: !!r.read_at, createdAt: r.created_at,
    })),
    unread: rows.filter((r) => !r.read_at).length,
  });
});

app.post("/api/v1/notifications/:id/read", async (c) => {
  const s = c.get("session");
  if (!s) return c.json({ error: "unauthorized" }, 401);
  const recipientId = s.kind === "customer" ? s.userId! : s.kind === "vendor" ? s.vendorId! : "nexus";
  await run(c.env.DB,
    "UPDATE notifications SET read_at = ? WHERE id = ? AND recipient_kind = ? AND recipient_id = ?",
    nowIso(), c.req.param("id"), s.kind, recipientId);
  return c.json({ ok: true });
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
  const user = await first<any>(c.env.DB,
    "SELECT * FROM nexus_users WHERE email = ? AND status = 'active'", input.email);
  if (!user || !(await verifyPassword(input.password, user.password_hash)))
    return c.json({ error: "unauthorized", message: "Wrong email or password" }, 401);
  const token = await createSession(c, { nexusUserId: user.id });
  return c.json({ nexus: { id: user.id, name: user.name, role: user.role }, token });
});

app.get("/api/v1/nexus/overview", requireKind("nexus"), async (c) => {
  const count = async (sql: string, ...p: unknown[]) =>
    (await first<any>(c.env.DB, sql, ...p))?.n ?? 0;
  const [vendors, pendingVendors, liveDeals, customers, claims, redeemed, openTickets] = await Promise.all([
    count("SELECT COUNT(*) n FROM vendors WHERE deleted_at IS NULL"),
    count("SELECT COUNT(*) n FROM vendors WHERE status='pending_approval' AND deleted_at IS NULL"),
    count("SELECT COUNT(*) n FROM deals WHERE status='live' AND deleted_at IS NULL"),
    count("SELECT COUNT(*) n FROM users WHERE deleted_at IS NULL"),
    count("SELECT COUNT(*) n FROM claims"),
    count("SELECT COUNT(*) n FROM claims WHERE status='redeemed'"),
    count("SELECT COUNT(*) n FROM support_tickets WHERE status='open'"),
  ]);
  const pending = await all<any>(c.env.DB,
    `SELECT id, business_name, email, mobile, category, created_at FROM vendors
     WHERE status='pending_approval' AND deleted_at IS NULL ORDER BY created_at`);
  const feed = await all<any>(c.env.DB,
    "SELECT * FROM activity_events ORDER BY created_at DESC LIMIT 50");
  return c.json({
    kpis: { vendors, pendingVendors, liveDeals, customers, claims, redeemed, openTickets },
    exceptions: {
      pendingVendorApprovals: pending.map((v) => ({
        id: v.id, businessName: v.business_name, email: v.email, mobile: v.mobile,
        category: v.category, createdAt: v.created_at,
      })),
      openSupportTickets: openTickets,
    },
    activity: feed.map((a) => ({
      id: a.id, actorKind: a.actor_kind, eventKind: a.event_kind,
      entityKind: a.entity_kind, entityId: a.entity_id, summary: a.summary, createdAt: a.created_at,
    })),
  });
});

app.post("/api/v1/nexus/vendors/:id/approve", requireKind("nexus"), async (c) => {
  const s = c.get("session")!;
  const vendor = await first<any>(c.env.DB, "SELECT * FROM vendors WHERE id = ?", c.req.param("id"));
  if (!vendor) return c.json({ error: "not_found" }, 404);
  await run(c.env.DB,
    "UPDATE vendors SET status='active', approved_by=?, approved_at=?, updated_at=? WHERE id=?",
    s.nexusUserId, nowIso(), nowIso(), vendor.id);
  await run(c.env.DB,
    `INSERT INTO audit_log (id, actor_kind, actor_id, action, entity_kind, entity_id, vendor_id, vendor_visible, created_at)
     VALUES (?, 'nexus', ?, 'vendor_approve', 'vendor', ?, ?, 1, ?)`,
    newId("aud"), s.nexusUserId, vendor.id, vendor.id, nowIso());
  await notify(c.env.DB, "vendor", vendor.id, "vendor_approved", "You're approved on SaveGara",
    "Publish your first offer from the Vendor Portal", "vendor", vendor.id);
  await activity(c.env.DB, "nexus", s.nexusUserId!, "vendor_approved", "vendor", vendor.id, vendor.business_name);
  return c.json({ ok: true, vendor: { id: vendor.id, status: "active" } });
});

export default app;
