/** Shared domain types. Money is always integer paisa (NPR x 100). */

export type Paisa = number;
export type IsoTimestamp = string;

export type PaymentMode = "pay_at_venue" | "token" | "full_prepay";

export type DealStatus =
  | "draft"
  | "paused"
  | "live"
  | "sold_out"
  | "expired"
  | "ended";

export type ClaimStatus =
  | "pending_acceptance"
  | "issued"
  | "redeemed"
  | "expired"
  | "cancelled"
  | "no_show"
  | "disputed";

export type PayoutStatus =
  | "none"
  | "held"
  | "released"
  | "paid_out"
  | "refund_due"
  | "refunded"
  | "forfeited";

export type VendorStatus =
  | "pending_approval"
  | "active"
  | "suspended"
  | "rejected";

export type VendorRole = "owner" | "manager" | "staff" | "viewer";

export type NexusRole =
  | "nexus_super_admin"
  | "platform_admin"
  | "vendor_manager"
  | "finance_admin"
  | "support_admin";
