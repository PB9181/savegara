/** Vendor Portal + Nexus API client (API v1). Cookie session, honest errors. */
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "/api/v1";

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const external = init.signal;
  const onAbort = () => controller.abort();
  external?.addEventListener("abort", onAbort, { once: true });
  try { return await fetch(input, { ...init, signal: controller.signal }); }
  finally { clearTimeout(timer); external?.removeEventListener("abort", onAbort); }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetchWithTimeout(`${API_BASE}${path}`, {
      ...init, credentials: "include",
      headers: { "content-type": "application/json", accept: "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, "API not reachable yet — deploy the Workers API or run it locally. No data is invented here.");
  }
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) {
    const issue = Array.isArray(data.issues) && data.issues[0]
      ? ` (${data.issues[0].path}: ${data.issues[0].message})` : "";
    throw new ApiError(res.status, `${data.message ?? data.error ?? `API ${res.status}`}${issue}`);
  }
  return data as T;
}
export const post = <T,>(path: string, body: unknown) => api<T>(path, { method: "POST", body: JSON.stringify(body) });
export const del = <T,>(path: string, body: unknown) => api<T>(path, { method: "DELETE", body: JSON.stringify(body) });
export const patch = <T,>(path: string, body: unknown) => api<T>(path, { method: "PATCH", body: JSON.stringify(body) });

/** Direct photo upload (multipart). No JSON content-type: the browser sets
 *  the multipart boundary itself. */
export async function uploadOfferPhoto(offerId: string, file: File,
  position?: "front"): Promise<{ photoUrl: string; photoUrls: string[] }> {
  const form = new FormData();
  form.append("photo", file);
  if (position) form.append("position", position);
  let res: Response;
  try {
    res = await fetchWithTimeout(`${API_BASE}/vendor/offers/${offerId}/photo`, {
      method: "POST", credentials: "include", body: form, headers: { accept: "application/json" },
    }, 60000);
  } catch {
    throw new ApiError(0, "API not reachable yet — photo not uploaded.");
  }
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new ApiError(res.status, data.message ?? data.error ?? `API ${res.status}`);
  return data as { photoUrl: string; photoUrls: string[] };
}

export interface VendorMe { vendor: { id: string; vendorNumber?: string | null; businessName: string; status: string; email: string; mobile: string; category?: string; description?: string; contractSigned: boolean; emailVerified?: boolean; mobileVerified?: boolean; contractVersion?: string; contractAcceptance?: { signerName: string; acceptedAt: string; version: string; contentHash: string } | null; panOrRegistration?: string; openingHours?: any; holidays?: string[]; payout?: { method?: string; accountName?: string; masked?: string; configured: boolean } }; role: string }
export interface Offer { id: string; bookable?: boolean; acceptRequired?: boolean; vendorName?: string; title: string; status: string; pausedReason?: string | null; category: string; normalPricePaisa: number; dealPricePaisa: number; quantityTotal: number; quantityLeft: number; paymentMode: string; terms?: string; redemptionMethod?: string; expiresAt?: string; description?: string; photoUrl?: string; imageUrl?: string; photoUrls?: string[]; videoUrl?: string; priceProof?: { status: string; source?: string }; memberPricePaisa?: number; tokenAmountPaisa?: number; commissionRateBps?: number; agreedDiscountBps?: number | null; customerDiscountBps?: number | null; customerDiscountPct?: number | null; bookingFeePaisa?: number; feeModel?: string; feeOverride?: boolean; earlyAccessMinutes?: number; peakPricePaisa?: number; offPeakPricePaisa?: number; categories?: string[]; dealType?: string; deliveryMode?: string; delivery?: any; plusOnly?: boolean }
export interface Order { id: string; slot?: { date: string; startsAt: string; endsAt?: string }; claimCode: string; status: string; stage?: string; stageLabel?: string; checkedInAt?: string | null; dealTitle: string; customerName: string; partySize: number; paymentMode: string; amountPaidPaisa: number; balanceDuePaisa: number; vendorPayablePaisa: number; payoutStatus: string; createdAt: string; redeemedAt?: string }
export interface Notification { id: string; kind: string; title: string; body?: string; read: boolean; createdAt: string; category?: "important" | "info"; dismissible?: boolean; archived?: boolean; archivedAt?: string | null; archiveReason?: string | null; autoArchiveAt?: string | null; autoRemoveAt?: string | null }
export const npr = (paisa: number) => `NPR ${Math.round((paisa ?? 0) / 100).toLocaleString("en-IN")}`;
export const toPaisa = (nprValue: string) => Math.round(parseFloat(nprValue || "0") * 100);
export const when = (iso?: string) => iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "—";
