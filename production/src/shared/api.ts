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
  bookableSlots?: { label: string; capacityLeft: number }[];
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
