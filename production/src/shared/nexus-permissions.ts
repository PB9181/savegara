/** Nexus roles & permissions (Silver, 28 Dec 2026).
 * Built-in roles are presets. Super Admin can create custom roles with
 * exactly the permissions ticked here; assignment is stored on the user
 * (nexus_users.role_id) and enforced by the API, not just hidden in UI. */
export interface PermissionDef { key: string; label: string; group: string }
const p = (key: string, label: string, group: string): PermissionDef => ({ key, label, group });
export const NEXUS_PERMISSIONS: PermissionDef[] = [
  p("dashboard.view", "See Today / overview", "Dashboard"),
  p("vendors.view", "See vendor registry", "Vendors"),
  p("vendors.manage", "Manage vendors, CRM, contract acknowledge", "Vendors"),
  p("vendors.approve", "Approve / suspend vendors", "Vendors"),
  p("vendors.review", "Review documents & price proof", "Vendors"),
  p("customers.view", "See customers & points", "Customers"),
  p("customers.manage", "Block/unblock customers, reset help", "Customers"),
  p("plus.verify", "Verify Plus payments", "Customers"),
  p("rewards.manage", "Scratch, wheel, drops & prizes", "Customers"),
  p("money.view", "See Money / accounting", "Money"),
  p("money.payouts", "Mark vendor payouts paid", "Money"),
  p("money.refunds", "Mark customer refunds sent", "Money"),
  p("money.invoices", "Create / issue / collect invoices", "Money"),
  p("money.exports", "Download money exports", "Money"),
  p("support.view", "See support queues", "Support"),
  p("support.reply", "Reply / assign / note tickets", "Support"),
  p("support.resolve", "Resolve, guarantee & moderation decisions", "Support"),
  p("insights.view", "See Insights", "Insights"),
  p("settings.company", "Edit company profile & payment details", "Settings"),
  p("settings.site_text", "Edit site text", "Settings"),
  p("settings.categories", "Manage categories", "Settings"),
  p("settings.team", "Manage team & roles", "Settings"),
  p("audit.view", "See audit log & export", "Settings"),
  p("dev.view", "Dev / QA, API keys & logs", "Settings"),
];
export const PERMISSION_KEYS = new Set(NEXUS_PERMISSIONS.map((x) => x.key));
export const ALL_PERMISSIONS = NEXUS_PERMISSIONS.map((x) => x.key);
export const BUILTIN_ROLES: Record<string, { name: string; description: string; permissions: string[] }> = {
  nexus_super_admin: { name: "Super Admin", description: "Owner. Everything, including team, roles and break-glass decisions.", permissions: ALL_PERMISSIONS },
  platform_admin: { name: "Platform Admin", description: "Runs the platform day to day; no team/role management.", permissions: ALL_PERMISSIONS.filter((k) => k !== "settings.team") },
  vendor_manager: { name: "Vendor Manager", description: "Vendors, review, customers and support.", permissions: ["dashboard.view", "vendors.view", "vendors.manage", "vendors.approve", "vendors.review", "customers.view", "support.view", "support.reply", "insights.view", "settings.categories"] },
  finance_admin: { name: "Finance Admin", description: "Money, invoices, refunds, exports and audit.", permissions: ["dashboard.view", "vendors.view", "customers.view", "plus.verify", "money.view", "money.payouts", "money.refunds", "money.invoices", "money.exports", "support.view", "insights.view", "audit.view"] },
  support_admin: { name: "Support Admin", description: "Support desks and customer/vendor lookup.", permissions: ["dashboard.view", "vendors.view", "customers.view", "support.view", "support.reply", "support.resolve"] },
};
export function cleanPermissions(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return [...new Set(input.filter((x): x is string =>
    typeof x === "string" && PERMISSION_KEYS.has(x)))];
}
export function permissionsForRole(role: string, custom?: unknown): string[] {
  // A custom assignment is authoritative even when it grants nothing
  // (for example a deactivated role) — never fall back to a preset.
  if (custom !== undefined && custom !== null) return cleanPermissions(custom);
  return BUILTIN_ROLES[role]?.permissions ?? BUILTIN_ROLES.support_admin.permissions;
}
