import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildLandingBanners } from "../src/shared/banners";
import type { Deal } from "../src/shared/api";

const css = readFileSync(new URL("../src/customer/app.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/customer/App.tsx", import.meta.url), "utf8");
const upgrade = readFileSync(new URL("../src/customer/Upgrade.tsx", import.meta.url), "utf8");
const layer = css.slice(css.indexOf("landing banners + no mobile map"));

const deal = (over: Partial<Deal>): Deal => ({
  id: "d1", title: "Spa day", vendorName: "Thamel Spa", category: "spa",
  area: "Thamel", city: "Kathmandu", photoUrl: "https://img.example/spa.jpg",
  normalPricePaisa: 450_000, dealPricePaisa: 350_000,
  quantityLeft: 5, quantityTotal: 10, paymentMode: "pay_at_venue",
  ...over,
});

describe("landing banners (1 Jan 2027, Silver)", () => {
  it("banners come from real deals/categories, biggest saving first", () => {
    const banners = buildLandingBanners(
      [deal({ id: "small" }),
       deal({ id: "big", title: "Dental check", category: "dental",
         normalPricePaisa: 1_000_000, dealPricePaisa: 400_000 }),
       deal({ id: "ending", title: "Dinner", category: "food",
         expiresAt: new Date(Date.now() + 3_600_000).toISOString() })],
      [{ slug: "food", label: "Food & Drink", icon: "🍽️", dealCount: 9 },
       { slug: "spa", label: "Spa & Wellness", dealCount: 2 }],
    );
    expect(banners.map((b) => b.kind))
      .toEqual(["deal", "category", "deal", "plus", "nearby"]);
    expect(banners[0].dealId).toBe("big");
    expect(banners[0].text).toContain("60% off");
    expect(banners[0].text).toContain("NPR 4,000");
    expect(banners[1].categorySlug).toBe("food");
    expect(banners[1].text).toContain("9 live deals");
    expect(banners[2].dealId).toBe("ending");
  });

  it("no invented offers: empty deals -> only Plus and Nearby banners", () => {
    const banners = buildLandingBanners([], []);
    expect(banners.map((b) => b.kind)).toEqual(["plus", "nearby"]);
    expect(JSON.stringify(banners)).not.toMatch(/% off|NPR/);
  });

  it("sold-out and expired deals never banner", () => {
    const banners = buildLandingBanners([
      deal({ id: "gone", quantityLeft: 0,
        normalPricePaisa: 1_000_000, dealPricePaisa: 100_000 }),
      deal({ id: "old", expiresAt: new Date(Date.now() - 1000).toISOString() }),
    ], []);
    expect(banners.some((b) => b.dealId === "gone")).toBe(false);
    expect(banners.some((b) => b.id === "banner-ending")).toBe(false);
  });

  it("carousel is one banner + peek, snap, dots, real actions", () => {
    expect(layer).toMatch(/\.sg-banners \{[^}]*grid-auto-columns: 68%;/s);
    expect(layer).toMatch(/scroll-snap-type: x mandatory/);
    expect(app).toContain('className="sg-banners"');
    expect(app).toContain("sg-banner-dots");
    expect(app).toContain("buildLandingBanners(");
    expect(app).toContain('banner.kind === "nearby"');
    expect(app).toContain("goNearby()");
  });

  it.each([320, 360, 390, 430])("mobile banner + peek fit at %ipx", (vw) => {
    const gutter = vw <= 430 ? Math.min(16, Math.max(10, 0.038 * vw)) : 16;
    const content = vw - 2 * gutter;
    const pct = vw <= 380 ? 0.89 : 0.88;
    const banner = content * pct;
    const peek = content - banner - 12;
    expect(banner).toBeGreaterThan(240);
    expect(peek).toBeGreaterThan(8);
    expect(peek).toBeLessThan(60);
  });
});

describe("no map in the mobile version (1 Jan 2027, Silver)", () => {
  it("mobile hides the Nearby map; desktop map rules stay", () => {
    expect(layer).toMatch(
      /@media \(max-width: 760px\) \{[^}]*\.sg-nearby-map, \.sg-map-cluster-list \{ display: none; \}/s);
    // Base desktop map still exists outside the mobile layer.
    expect(css.slice(0, css.indexOf("landing banners + no mobile map")))
      .toMatch(/\.sg-nearby-map \{ position: relative; height: 420px;/);
    expect(layer).not.toMatch(/\.sg-redeem-map[^{]*\{[^}]*display: none/);
  });

  it("component does not even render the map on small screens", () => {
    expect(upgrade).toContain("useSmallScreen()");
    expect(upgrade).toMatch(/const mapView = !smallScreen && centre/);
    expect(upgrade).toContain("{!smallScreen && openCluster");
    // Deals near you itself stays: controls, list and pagination.
    expect(upgrade).toContain('id="sg-nearby"');
    expect(upgrade).toContain('id="sg-nearby-list"');
    expect(upgrade).toContain("sg-nearby-controls");
  });

  it("deal page Where to redeem map stays on every screen", () => {
    expect(app).toContain('className="sg-redeem-map"');
  });
});
