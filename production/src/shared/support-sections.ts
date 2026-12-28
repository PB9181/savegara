/** Support desks (Silver, 28 Dec 2026): one queue, clear sections.
 * A ticket's section is derived from who it is for + its category, so
 * old tickets land in the right desk without a data rewrite. */
export const SUPPORT_SECTIONS = [
  { id: "all", label: "All support", hint: "Every open desk together" },
  { id: "customers", label: "👤 Customers", hint: "Customer help" },
  { id: "vendors", label: "🏪 Vendors", hint: "Vendor / partner help" },
  { id: "deals", label: "🎟️ Deals & bookings", hint: "Claims, codes, slots, deal problems" },
  { id: "payments", label: "💳 Payments & refunds", hint: "Token, Plus, payout, invoice, refund" },
  { id: "account_password", label: "🔐 Account & password", hint: "Login, OTP, reset, verification" },
  { id: "webpage_app", label: "🌐 Webpage & app", hint: "Bug, page not loading, voice/chat" },
  { id: "guarantee", label: "🛡 Guarantee", hint: "Vendor dishonoured a claim" },
  { id: "community_reports", label: "🚩 Community & reports", hint: "Spotted deals, reviews, deal reports" },
] as const;
export type SupportSectionId = typeof SUPPORT_SECTIONS[number]["id"];
export const SUPPORT_CATEGORY_OPTIONS = [
  ["customer", "Customer"], ["vendor", "Vendor"], ["deal", "Deal"],
  ["booking", "Booking / claim code"], ["payment_refund", "Payment / refund"],
  ["account_password", "Account & password"], ["webpage_app", "Webpage & app"],
  ["guarantee", "Purchase Guarantee"], ["general", "General"], ["other", "Other"],
] as const;
export function supportSectionFor(t: {
  category?: string | null; userId?: string | null; vendorId?: string | null;
}): SupportSectionId {
  const c = t.category ?? "general";
  if (c === "guarantee") return "guarantee";
  if (["account", "account_password"].includes(c)) return "account_password";
  if (["technical", "webpage_app"].includes(c)) return "webpage_app";
  if (c === "payment_refund") return "payments";
  if (["booking", "deal"].includes(c)) return "deals";
  if (c === "vendor" || (t.vendorId && !t.userId)) return "vendors";
  if (c === "customer" || t.userId) return "customers";
  return "customers";
}
