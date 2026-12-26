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
  normalPricePaisa: number;
  dealPricePaisa: number;
  memberPricePaisa?: number;
  quantityLeft: number;
  quantityTotal: number;
  rating?: number;
  reviewCount?: number;
  expiresAt?: string;
  paymentMode: PaymentMode;
  bookable?: boolean;
  bookableSlots?: { id: string; label: string; capacityLeft: number }[];
  terms?: string;
  redemptionMethod?: string;
  plusOnly?: boolean;
  earlyAccess?: boolean;
  deliveryAvailable?: boolean;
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
];

export interface DealsResult {
  deals: Deal[];
  /** "api" = live production data. "empty-fallback" = API not deployed yet. */
  source: "api" | "empty-fallback";
}

const API_BASE =
  (import.meta.env.VITE_API_BASE as string | undefined) ?? "/api/v1";

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { accept: "application/json" },
    credentials: "include",
  });
  if (!res.ok) throw new Error(`API ${res.status} for ${path}`);
  return (await res.json()) as T;
}

export interface DealFilters {
  search?: string;
  category?: string;
  sort?: "trending" | "discount" | "ending" | "newest" | "price_low";
  maxPricePaisa?: number;
  minDiscountPct?: number;
  deliveryOnly?: boolean;
  plusOnly?: boolean;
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
  try {
    const data = await getJson<{ deals: Deal[] }>(`/deals?${q.toString()}`);
    return { deals: data.deals ?? [], source: "api" };
  } catch {
    // API not deployed yet — honest empty state, never invented deals.
    return { deals: [], source: "empty-fallback" };
  }
}

export function formatNpr(paisa: number): string {
  return `NPR ${Math.round(paisa / 100).toLocaleString("en-IN")}`;
}

export function discountPct(deal: Deal): number {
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
  claimCode: string;
  status: string;
  dealId: string;
  dealTitle: string;
  vendorName?: string;
  partySize: number;
  paymentMode: PaymentMode;
  balanceDuePaisa: number;
  prepaidDuePaisa?: number;
  quantityLeft?: number | null;
  expiresAt?: string | null;
  createdAt?: string;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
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
    );
  }
  return data as T;
}

const post = <T>(path: string, body: unknown) =>
  requestJson<T>(path, { method: "POST", body: JSON.stringify(body) });

export async function fetchMe(): Promise<Customer | null> {
  try {
    const data = await requestJson<{ user: Customer }>("/me");
    return data.user;
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null;
    throw e;
  }
}

export async function customerSignup(input: {
  name: string; mobile: string; email?: string; password: string;
}): Promise<Customer> {
  const data = await post<{ user: Customer }>("/auth/customer/signup", { ...input, consent: true });
  return data.user;
}

export async function customerLogin(identifier: string, password: string): Promise<Customer> {
  const data = await post<{ user: Customer }>("/auth/customer/login", { identifier, password });
  return data.user;
}

export async function customerLogout(): Promise<void> {
  await post("/auth/logout", {}).catch(() => undefined);
}

export interface OtpSendResult { testMode?: boolean; testCode?: string; message?: string }

export function sendOtp(destination: string): Promise<OtpSendResult> {
  return post<OtpSendResult>("/auth/otp/send", { destination, channel: "sms" });
}

export function verifyOtp(destination: string, code: string): Promise<{ ok: boolean }> {
  return post("/auth/otp/verify", { destination, code });
}

export async function fetchDealDetail(id: string): Promise<Deal> {
  const data = await requestJson<{ deal: Deal }>(`/deals/${encodeURIComponent(id)}`);
  return data.deal;
}

export async function createClaim(dealId: string, slotId?: string): Promise<Claim> {
  const data = await post<{ claim: Claim }>("/claims", { dealId, ...(slotId ? { slotId } : {}), partySize: 1 });
  return data.claim;
}

export async function fetchClaims(): Promise<Claim[]> {
  const data = await requestJson<{ claims: Claim[] }>("/claims");
  return data.claims ?? [];
}
