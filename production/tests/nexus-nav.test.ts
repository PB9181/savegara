import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("Nexus simplified navigation (11 tabs -> 8, no duplication)", () => {
  const app = read("src/nexus/App.tsx");
  const extras = read("src/nexus/Extras.tsx");
  const operations = read("src/nexus/Operations.tsx");
  const upgrade = read("src/nexus/Upgrade.tsx");
  const batch2 = read("src/nexus/Batch2.tsx");
  const guide = read("docs/NEXUS_GUIDE.md");

  it("8 tabs with one-line purposes + in-app guide", () => {
    for (const label of ["Today", "Vendors", "Customers", "Money", "Support",
      "Insights", "Settings", "Dev / QA"]) {
      expect(app).toContain(`label: "${label}"`);
    }
    expect(app).toContain("pt-tab-purpose");
    expect(app).toContain("Where is everything? — Nexus guide");
    // Old duplicated/mixed tabs gone from navigation
    for (const old of ['"Categories & Roles"', '"CRM + Takeover"', '"Money / payouts"',
      '"Plus & Rewards"', '"Analytics / API"', '"Support / Guarantee"']) {
      expect(app).not.toContain(old);
    }
  });

  it("CRM merged into registry Manage; no second vendor list", () => {
    expect(app).toContain("VendorManage");
    expect(app).toContain('manageId === v.id ? "✕ Close" : "Manage"');
    expect(extras).toContain("export function VendorManage");
    expect(extras).not.toContain("export function Crm");
    expect(extras).not.toContain('useLoad<any>("/nexus/vendors")');
    expect(extras).toContain("Secure takeover (Super Admin)");
  });

  it("money things together: payouts + refunds + invoices + exports", () => {
    expect(app).toContain("Accounting & payables");
    expect(app).toContain("<RefundQueue />");
    expect(app).toContain("<NexusInvoices onEditCompany={onEditCompany} />");
    expect(app).toContain("<NexusExports />");
    expect(upgrade).toContain("export function RefundQueue");
    expect(batch2).toContain("export function NexusExports");
    expect(batch2).toContain("export function NexusReview");
  });

  it("settings together; API in Dev/QA; audit in Settings; Plus with Customers", () => {
    expect(app).toContain("<Categories />");
    expect(app).toContain("<TeamRoles />");
    expect(app).toContain("<AccountSecurity />");
    expect(app).toContain("<AuditLog />");
    expect(app).toContain("<DevQa /><ApiMonitoring />");
    expect(app).toContain("<CustomersTab />");
    expect(app).toContain('<Rewards section="plus" />');
    expect(app).toContain('<Rewards section="rewards" />');
    expect(upgrade).toContain("export function Categories");
    expect(upgrade).toContain("export function TeamRoles");
    expect(extras).toContain("export function ApiMonitoring");
    expect(extras).toContain("export function AuditLog");
    expect(extras).not.toContain("export function AnalyticsApi");
  });

  it("insights does not repeat Today KPIs; notifications collapsed history", () => {
    expect(operations).not.toContain('["Active vendors", f.active_vendors]');
    expect(operations).toContain("filtered, compared, aggregated");
    expect(operations).toContain("Company profile — enter once, used everywhere");
    expect(app).toContain("Live activity above is the action inbox");
    expect(app).toContain("cannot disagree");
  });

  it("guide doc explains every tab and the merges", () => {
    for (const word of ["Today", "Vendors", "Customers", "Money", "Support",
      "Insights", "Settings", "Dev / QA", "SG-V-0001", "one list, one place"]) {
      expect(guide).toContain(word);
    }
    const css = read("src/shared/portal.css");
    expect(css).toContain(".pt-tab-purpose");
    expect(css).toContain(".pt-subtabs");
  });
});
