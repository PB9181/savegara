/**
 * SaveGara API client.
 *
 * Talks to the production Workers API (/api/v1, see docs/API_ROUTES.md).
 * Until that API is deployed, requests fail and the client returns a
 * clearly-labelled empty fallback: no fake deals, prices or accounts.
 * The UI must surface `source: "empty-fallback"` honestly (banner:
 * "First deals are being listed now"), never as live data.
 */
import type { PaymentMode } from "./types";

export interface Deal {
  id: string;
  title: string;
  vendorName: string;
  category: string;
  area: string;
  city: string;
  imageUrl?: string;
  photoUrl?: string;
  photoUrls?: string[];
  videoUrl?: string;
  priceProof?: { status: string; source?: string; attestedAt?: string; verifiedAt?: string };
  openingHours?: Record<string, { closed?: boolean; open?: string; close?: string }>;
  holidays?: string[];
  normalPricePaisa: number;
  dealPricePaisa: number;
  memberPricePaisa?: number;
  quantityLeft: number;
  quantityTotal: number;
  rating?: number;
  reviewCount?: number;
  expiresAt?: string;
  paymentMode: PaymentMode;
  feeModel?: "legacy" | "booking_fee";
  bookingFeePaisa?: number;
  commissionRateBps?: number;
  agreedDiscountBps?: number | null;
  customerDiscountBps?: number | null;
  customerDiscountPct?: number | null;
  feeOverride?: boolean;
  bookable?: boolean;
  bookableSlots?: { id: string; label: string; capacityLeft: number }[];
  description?: string;
  terms?: string;
  redemptionMethod?: string;
  cancellationPolicy?: string;
  acceptRequired?: boolean;
  plusOnly?: boolean;
  earlyAccess?: boolean;
  deliveryAvailable?: boolean;
  deliveryMode?: string;
  delivery?: { areas?: string | null; prepMinutes?: number | null; freeThresholdPaisa?: number | null };
  categories?: string[]; dealType?: string; isFlash?: boolean;
  discountPct?: number; savingsPaisa?: number; popularity?: number;
  latitude?: number; longitude?: number; branchAddress?: string;
  address?: { area?: string; city?: string; municipality?: string; ward?: string; tole?: string;
    landmark?: string; directionsNote?: string; address?: string; latitude?: number; longitude?: number;
    plusCode?: string; formatted: string; directionsUrl: string };
  branches?: { id: string; name: string; formatted: string; directionsUrl: string; plusCode?: string;
    landmark?: string; directionsNote?: string; ward?: string; tole?: string; area?: string;
    latitude?: number; longitude?: number }[];
  areaMatch?: boolean;
  distanceKm?: number; distanceMiles?: number; reason?: string;
}

export interface Category {
  slug: string;
  label: string;
  icon: string;
}

export const CATEGORIES: Category[] = [
  { slug: "all", label: "All", icon: "🎟️" },
  { slug: "dental", label: "Dental", icon: "🦷" },
  { slug: "health", label: "Health", icon: "🩺" },
  { slug: "food", label: "Food & Drink", icon: "🍽️" },
  { slug: "spa", label: "Spa & Wellness", icon: "💆" },
  { slug: "stays", label: "Stays", icon: "🏨" },
  { slug: "education", label: "Education", icon: "🎓" },
  { slug: "schools", label: "Schools", icon: "🏫" },
  { slug: "recreation", label: "Recreation", icon: "🎡" },
  { slug: "groceries", label: "Groceries", icon: "🛒" },
  { slug: "salon", label: "Salon", icon: "💇" },
  { slug: "fitness", label: "Fitness", icon: "🏋️" },
  { slug: "transport", label: "Bus & Airlines", icon: "✈️" },
  { slug: "lifestyle", label: "Lifestyle", icon: "✨" },
  { slug: "fashion", label: "Fashion", icon: "👗" },
  { slug: "beauty", label: "Beauty", icon: "💄" },
  { slug: "electronics", label: "Electronics", icon: "📱" },
  { slug: "entertainment", label: "Entertainment", icon: "🎬" },
  { slug: "travel", label: "Travel", icon: "🧳" },
];

export interface DealsResult {
  deals: Deal[]; totalLive?: number; totalMatching?: number;
  page?: number; pageSize?: number; totalPages?: number; limit?: number; offset?: number;
  source: "api" | "empty-fallback" | "error";
  error?: string;
}

const API_BASE =
  (import.meta.env.VITE_API_BASE as string | undefined) ?? "/api/v1";

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const external = init.signal;
  const onAbort = () => controller.abort();
  external?.addEventListener("abort", onAbort, { once: true });
  try { return await fetch(input, { ...init, signal: controller.signal }); }
  finally { clearTimeout(timer); external?.removeEventListener("abort", onAbort); }
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetchWithTimeout(`${API_BASE}${path}`, {
    headers: { accept: "application/json" },
    credentials: "include",
  });
  if (!res.ok) throw new Error(`API ${res.status} for ${path}`);
  return (await res.json()) as T;
}

export interface DealFilters {
  search?: string;
  category?: string;
  sort?: "trending" | "discount" | "ending" | "newest" | "price_low" | "price_high" | "rating" | "savings" | "popularity";
  flashOnly?: boolean;
  maxPricePaisa?: number;
  minPricePaisa?: number;
  minDiscountPct?: number;
  deliveryOnly?: boolean;
  plusOnly?: boolean;
  area?: string;
  paymentMode?: string;
  bookableOnly?: boolean;
  endingWithinHours?: number;
  minRating?: number;
  limit?: number;
  offset?: number;
}

export async function fetchDeals(filters: DealFilters = {}): Promise<DealsResult> {
  const q = new URLSearchParams();
  if (filters.search) q.set("search", filters.search);
  if (filters.category && filters.category !== "all")
    q.set("category", filters.category);
  if (filters.sort) q.set("sort", filters.sort);
  if (filters.maxPricePaisa) q.set("max_price_paisa", String(filters.maxPricePaisa));
  if (filters.minDiscountPct) q.set("min_discount", String(filters.minDiscountPct));
  if (filters.deliveryOnly) q.set("delivery", "1");
  if (filters.plusOnly) q.set("plus", "1");
  if (filters.minPricePaisa) q.set("min_price_paisa", String(filters.minPricePaisa));
  if (filters.area) q.set("area", filters.area);
  if (filters.paymentMode) q.set("payment_mode", filters.paymentMode);
  if (filters.bookableOnly) q.set("bookable", "1");
  if (filters.endingWithinHours) q.set("ending_within_hours", String(filters.endingWithinHours));
  if (filters.minRating) q.set("min_rating", String(filters.minRating));
  if (filters.flashOnly) q.set("flash", "1");
  if (filters.limit) q.set("limit", String(filters.limit));
  if (filters.offset) q.set("offset", String(filters.offset));
  try {
    const data = await getJson<DealsResult>(`/deals?${q.toString()}`);
    return { ...data, deals: data.deals ?? [], source: "api" };
  } catch (e) {
    return { deals: [], source: "error", error: e instanceof Error ? e.message : "Could not load deals" };
  }
}

export function formatNpr(paisa: number): string {
  return `NPR ${Math.round(paisa / 100).toLocaleString("en-IN")}`;
}

/** Customer-facing price. Booking-fee deals show the total the customer pays:
 *  SaveGara deposit plus the venue price. Legacy deals keep the deal price. */
export function customerPricePaisa(deal: { feeModel?: string; dealPricePaisa: number; bookingFeePaisa?: number }): number {
  if (deal.feeModel === "booking_fee") return deal.dealPricePaisa + (deal.bookingFeePaisa ?? 0);
  return deal.dealPricePaisa;
}

export function discountPct(deal: Deal): number {
  if (deal.feeModel === "booking_fee" && deal.customerDiscountPct != null)
    return deal.customerDiscountPct;
  if (typeof deal.discountPct === "number" && deal.feeModel === "booking_fee")
    return deal.discountPct;
  if (!deal.normalPricePaisa) return 0;
  return Math.round(
    ((deal.normalPricePaisa - deal.dealPricePaisa) / deal.normalPricePaisa) * 100,
  );
}

// ---------------------------------------------------------------- customer
export interface Customer {
  id: string;
  name: string;
  mobile: string;
  email: string | null;
  mobileVerified: boolean;
  emailVerified?: boolean;
  pointsBalance?: number;
  referralCode?: string;
}

export interface Claim {
  id: string;
  claimCode: string | null;
  feeStatus?: string;
  bookingFeePaisa?: number;
  feeRateBps?: number | null;
  receiptNumber?: string | null;
  payoutStatus?: string;
  feeHoldExpiresAt?: string | null;
  status: string;
  stage?: string;
  stageLabel?: string;
  checkedInAt?: string | null;
  dealId: string;
  dealTitle: string;
  vendorName?: string;
  partySize: number;
  paymentMode: PaymentMode;
  balanceDuePaisa: number;
  prepaidDuePaisa?: number;
  pointsRedeemed?: number;
  pointsDiscountPaisa?: number;
  quantityLeft?: number | null;
  expiresAt?: string | null;
  createdAt?: string;
  delivery?: { partner: string; feePaisa: number; status: string; address?: string };
  slot?: { date: string; startsAt: string; endsAt?: string };
  vendorId?: string;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  /** Field-level validation problems from the API (path = field name). */
  issues?: { path: string; message: string }[];
  constructor(status: number, message: string, code?: string, issues?: { path: string; message: string }[]) {
    super(message);
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetchWithTimeout(`${API_BASE}${path}`, {
      ...init,
      headers: { accept: "application/json", "content-type": "application/json", ...(init?.headers ?? {}) },
      credentials: "include",
    });
  } catch {
    throw new ApiError(0, "Could not reach SaveGara. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) {
    const issue = data?.issues?.[0];
    throw new ApiError(
      res.status,
      data?.message ?? (issue ? `${issue.path}: ${issue.message}` : `Request failed (${res.status})`),
      data?.error,
      Array.isArray(data?.issues) ? data.issues : undefined,
    );
  }
  return data as T;
}

const post = <T>(path: string, body: unknown) =>
  requestJson<T>(path, { method: "POST", body: JSON.stringify(body) });

export async function fetchMe(): Promise<Customer | null> {
  try {
    const data = await requestJson<{ user: Customer | null }>("/me");
    return data.user ?? null;
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null;
    throw e;
  }
}

export interface SignupAddress {
  label?: string; area?: string; municipality?: string; ward?: string; tole?: string;
  landmark?: string; directionsNote?: string; city?: string; lat?: number; lng?: number;
}
export async function customerSignup(input: {
  name: string; mobile: string; email: string; password: string; referralCode?: string;
  address?: SignupAddress; interestCategorySlugs?: string[];
  website?: string; turnstileToken?: string;
}): Promise<Customer> {
  const data = await post<{ user: Customer }>("/auth/customer/signup", { ...input, consent: true });
  return data.user;
}

export async function customerLogin(identifier: string, password: string): Promise<Customer> {
  const data = await post<{ user: Customer }>("/auth/customer/login", { identifier, password });
  return data.user;
}

export function changeCustomerPassword(currentPassword: string, newPassword: string) {
  return post<{ ok: boolean; message: string }>("/auth/password/change", { currentPassword, newPassword });
}

/** Forgot password (self-service): the API emails a one-time reset link
 *  via Resend when configured; otherwise Nexus verifies identity and
 *  issues a one-time token. Requesting never reveals whether an account
 *  exists or has an email. */
export function requestPasswordReset(identifier: string, contactNote?: string) {
  return post<{ ok: boolean; message: string }>("/auth/password-reset/request",
    { kind: "customer", identifier, contactNote: contactNote || undefined });
}
export function fetchPasswordResetStatus() {
  return requestJson<{ ok: boolean; emailResetAvailable: boolean; expiresInMinutes: number }>(
    "/auth/password-reset/status");
}
export function redeemPasswordReset(identifier: string, token: string, newPassword: string) {
  return post<{ ok: boolean; message: string }>("/auth/password-reset/redeem",
    { kind: "customer", identifier, token, newPassword });
}

export async function customerLogout(): Promise<void> {
  await post("/auth/logout", {}).catch(() => undefined);
}

export interface OtpSendResult { testMode?: boolean; testCode?: string; message?: string }

export function sendOtp(destination: string): Promise<OtpSendResult> {
  return post<OtpSendResult>("/auth/otp/send", { destination, channel: "sms" });
}

export function resendEmailVerification() {
  return post<{ ok: boolean; message: string; alreadyVerified?: boolean }>("/auth/email-verification/resend", {});
}
export function verifyOtp(destination: string, code: string): Promise<{ ok: boolean }> {
  return post("/auth/otp/verify", { destination, code });
}

export async function fetchDealDetail(id: string): Promise<Deal> {
  const data = await requestJson<{ deal: Deal }>(`/deals/${encodeURIComponent(id)}`);
  return data.deal;
}

export interface DeliveryChoice { fulfillment: "visit" | "delivery"; deliveryPartner?: string; deliveryDistanceKm?: number; deliveryAddress?: string; deliverySpeed?: string; deliveryAddressId?: string; deliveryLandmark?: string; deliveryWard?: string; deliveryTole?: string; deliveryLat?: number; deliveryLng?: number }
export async function createClaim(dealId: string, slotId?: string, delivery?: DeliveryChoice, redeemPoints?: number): Promise<Claim> {
  const data = await post<{ claim: Claim }>("/claims", { dealId, ...(slotId ? { slotId } : {}), partySize: 1, ...(delivery ?? {}), ...(redeemPoints ? { redeemPoints } : {}) });
  return data.claim;
}
export async function deliveryQuote(dealId: string, distanceKm: number, partner = "cheapest", speed = "standard") {
  return post<any>("/delivery/quote", { dealId, distanceKm, partner, speed, quantity: 1 });
}
export const apiGet = <T,>(path: string) => requestJson<T>(path);
export const apiPost = <T,>(path: string, body: unknown) => post<T>(path, body);
export const apiPatch = <T,>(path: string, body: unknown) => requestJson<T>(path, { method: "PATCH", body: JSON.stringify(body) });
export const apiDelete = <T,>(path: string) => requestJson<T>(path, { method: "DELETE" });

export async function fetchClaims(): Promise<Claim[]> {
  const data = await requestJson<{ claims: Claim[] }>("/claims");
  return data.claims ?? [];
}

// ---------------------------------------------------------- Plus / rewards / chat
export interface PlusPlan { plan: "monthly" | "yearly"; pricePaisa: number; days: number; label: string }
export interface PlusPlans {
  plans: PlusPlan[]; perks: string[];
  payment: { mode: string; methods: string[]; detailsPublished: boolean; details: unknown; note: string };
}
export interface PlusMe {
  plus: { id: string; plan: string; pricePaisa: number; status: string; expiresAt?: string | null } | null;
  isMember: boolean; cardCode: string | null; cardNote?: string;
}
export interface RewardDraw {
  id: string; title: string; prizeDescription: string; status: string; endsAt?: string | null;
  cadence?: "weekly" | "monthly" | "special"; myEntries?: number; sponsorName?: string | null;
  prizeValuePaisa?: number | null; terms?: string | null; maxEntriesPerUser?: number;
  fulfilmentStatus?: string;
}
export interface RewardDrop {
  cadence: "weekly" | "monthly"; enabled: boolean; title: string;
  prizeDescription: string; draw: RewardDraw | null;
}
export interface PointsLedgerEntry {
  id: string; delta: number; reason: string; label: string;
  entityKind?: string | null; entityId?: string | null;
  balanceAfter?: number | null; note?: string | null;
  actorKind?: string | null; createdAt: string;
}
export interface PointsSummary {
  balance: number; earned: number; redeemed: number; returned: number;
  entries: number; redeemableNowPaisa: number; valuePaisa: number;
  rules: { pointsPer10Npr: number; paisaPer100Points: number; maxSharePct: number;
    minPoints: number; earn: string[]; redeem: string };
}
export interface RewardsMe {
  pointsBalance: number;
  pointsSummary?: PointsSummary;
  pointsLedger?: PointsLedgerEntry[];
  scratch: { enabled?: boolean; odds?: { prize: string; pct: number }[]; terms?: string;
    playedToday: boolean; today: { prizeKind: string; pointsAwarded: number; drawEntriesAwarded: number } | null; note: string };
  wheel?: { enabled: boolean; freeEntries: number; plusEntries: number; terms?: string };
  draw: RewardDraw | null;
  drops?: { weekly: RewardDrop; monthly: RewardDrop };
  plus: { isMember: boolean; expiresAt: string | null };
  pointsCatalogue?: { pointsPer10Npr: number; paisaPer100Points: number; maxSharePct: number;
    minPoints: number; redeemableNowPaisa: number; how: string };
}
/** Short Nearby helper line; owner can edit it in Nexus → Dev/QA → Site text. */
export const NEARBY_HELP_DEFAULT =
  "Only deals inside your chosen distance are shown. Your location is never stored.";

export interface PublicCompany {
  tradingName: string; legalName: string; registration: string; panVat: string;
  vatRegistered: boolean; address: string; website: string;
  supportEmail: string; supportPhone: string; whatsapp: string;
  vendorEmail: string; vendorPhone: string; financeEmail: string;
  grievanceName: string; grievanceEmail: string; grievancePhone: string;
  supportHours: string;
  owner: { name: string; title: string; email: string; phone: string } | null;
}
export interface SiteStatus {
  comingSoon: boolean;
  /** Admin-editable copy, merged over defaults (Nexus → Settings → Site text). */
  texts?: Record<string, string>;
  nearbyHelpText?: string;
  company?: PublicCompany;
  notifications: { inApp: boolean; email: boolean;
    push: { available: boolean; reason: string } };
  points: { pointsPer10Npr: number; maxSharePct: number; minPoints: number };
  signupProtection?: { emailVerification: boolean; smsVerificationAvailable: boolean };
}
export const fetchSiteStatus = () => requestJson<SiteStatus>("/site-status");
export const fetchPlusPlans = () => requestJson<PlusPlans>("/plus/plans");
export const fetchPlusMe = () => requestJson<PlusMe>("/plus/me");
export const subscribePlus = (plan: string, provider: string, transactionRef: string) =>
  post<{ ok: boolean; status: string; message: string }>("/plus/subscribe", { plan, provider, transactionRef });
export const fetchRewardsMe = () => requestJson<RewardsMe>("/rewards/me");
export const playScratch = () =>
  post<{ ok: boolean; prizeKind: string; pointsAwarded: number; drawEntriesAwarded: number; pointsBalance: number; message: string }>("/rewards/scratch", {});
export const enterDraw = (drawId?: string) =>
  post<{ ok: boolean; message: string; draw: RewardsMe["draw"] }>("/rewards/draw/enter",
    drawId ? { drawId } : {});

export interface ChatDeal {
  id: string; title: string; vendorName: string; area: string; city: string;
  normalPricePaisa: number; dealPricePaisa: number; quantityLeft: number;
  paymentMode: PaymentMode; photoUrl?: string;
  feeModel?: "legacy" | "booking_fee"; bookingFeePaisa?: number;
}
export interface ChatReply {
  reply: string; deals: ChatDeal[]; quickPrompts: string[]; source: string;
  resolved?: boolean; needsHuman?: boolean; intent?: string; suggestedAction?: string;
  /** Exact-filter search: labels applied + true match count. */
  exact?: boolean; filters?: string[]; totalMatches?: number;
}
export const askSaveGara = (message: string) => post<ChatReply>("/chat", { message });
export interface EscalateChatInput {
  message: string; transcript?: string; attemptedResolution?: boolean;
  stillNeedsHuman?: boolean; claimCode?: string; contactName?: string;
  contactPhone?: string; contactEmail?: string; contactConsent?: boolean;
}
export const escalateChat = (input: EscalateChatInput | string, transcript?: string) =>
  post<{ ok: boolean; ticketId?: string; ticketCreated?: boolean; duplicate?: boolean;
    message: string }>("/chat/escalate",
    typeof input === "string" ? { message: input, transcript } : input);

// ---- upgrade: dynamic categories, nearby, recommendations, referral
export interface ApiCategory {
  id: string; name: string; slug: string; sortOrder: number; isHero: boolean;
  parentId: string | null; icon?: string; imageUrl?: string; description?: string;
  isActive: boolean; dealCount?: number; children?: ApiCategory[];
}
export async function fetchCategories(): Promise<{ categories: ApiCategory[]; tree: ApiCategory[] }> {
  try { return await getJson("/categories"); }
  catch { return { categories: [], tree: [] }; }
}
export interface NearbyResult {
  deals: Deal[]; unlocatedDeals?: Deal[]; radiusKm: number; unlocatedLiveDeals: number; privacy: string;
  totalNearby?: number; page?: number; pageSize?: number; totalPages?: number;
  unlocatedPage?: number; unlocatedTotalPages?: number;
  centre?: { lat: number; lng: number; label?: string };
  pins: { dealId: string; title: string; vendorName?: string; lat?: number; lng?: number;
    distanceKm: number; distanceMiles?: number }[];
}
export function fetchNearby(params: { lat?: number; lng?: number; preset?: string;
  radiusKm?: number; radiusMiles?: number; includeUnlocated?: boolean;
  page?: number; unlocatedPage?: number; limit?: number }): Promise<NearbyResult> {
  const q = new URLSearchParams();
  if (params.preset) q.set("preset", params.preset);
  else { q.set("lat", String(params.lat)); q.set("lng", String(params.lng)); }
  if (params.includeUnlocated) q.set("include_unlocated", "1");
  if (params.radiusMiles) q.set("radius_miles", String(params.radiusMiles));
  else if (params.radiusKm) q.set("radius_km", String(params.radiusKm));
  // Nearby lists page at 6 on smaller screens, 12 on desktop (server
  // clamps to max 12); page numbers are 1-based.
  q.set("limit", String(params.limit ?? 12));
  if (params.page && params.page > 1) q.set("page", String(params.page));
  if (params.unlocatedPage && params.unlocatedPage > 1)
    q.set("unlocated_page", String(params.unlocatedPage));
  return getJson(`/deals/nearby?${q.toString()}`);
}
export function fetchLocationPresets() {
  return getJson<{ presets: { id: string; label: string; lat: number; lng: number }[];
    note: string; privacy: string }>("/locations/presets");
}
export async function fetchRecommendations(): Promise<{ deals: Deal[]; personalised: boolean }> {
  try { return await getJson("/recommendations"); }
  catch { return { deals: [], personalised: false }; }
}
export function fetchReferralMe() {
  return requestJson<{ referralCode: string; pointsBalance: number; invited: number;
    pending: number; rewarded: number; pointsEarned: number; how: string }>("/referral/me");
}
export function cancelClaim(claimId: string, reason?: string) {
  return post<{ ok: boolean; refund: { status: string; amountPaisa?: number; note: string };
    pointsReturned: number }>(`/claims/${claimId}/cancel`, { reason });
}

// ---- Nepal free-pin saved addresses (009)
export interface SavedAddress {
  id: string; label: string; recipient?: string; mobile?: string;
  municipality?: string; ward?: string; tole?: string; area?: string; city: string;
  landmark?: string; directionsNote?: string; address?: string;
  latitude?: number; longitude?: number; plusCode?: string;
  isDefault: boolean; formatted: string; directionsUrl: string;
}
export const fetchAddresses = () => requestJson<{ addresses: SavedAddress[] }>("/addresses");
export const createAddress = (body: Record<string, unknown>) =>
  post<{ ok: boolean; address: SavedAddress }>("/addresses", body);
export const deleteAddress = (id: string) => apiDelete(`/addresses/${id}`);
