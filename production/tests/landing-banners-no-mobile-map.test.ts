import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildLandingBanners } from "../src/shared/banners";
import type { Deal } from "../src/shared/api";

const css = readFileSync(new URL("../src/customer/app.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/customer/App.tsx", import.meta.url), "utf8");
const upgrade = readFileSync(new URL("../src/customer/Upgrade.tsx", import.meta.url), "utf8");
const layer = css.slice(css.indexOf("landing banners + no landing map"));

const deal = (over: Partial<Deal>): Deal => ({
  id: "d1", title: "Spa day", vendorName: "Thamel Spa", category: "spa",
  area: "Thamel", city: "Kathmandu", photoUrl: "https://img.example/spa.jpg",
  normalPricePaisa: 450_000, dealPricePaisa: 350_000,
  quantityLeft: 5, quantityTotal: 10, paymentMode: "pay_at_venue",
  ...over,
});

describe("landing banner mosaic (1 Jan 2027, Silver)", () => {
  it("banners come from real deals/categories, biggest saving first", () => {
    const banners = buildLandingBanners(
      [deal({ id: "small" }),
       deal({ id: "big", title: "Dental check", category: "dental",
         normalPricePaisa: 1_000_000, dealPricePaisa: 400_000 }),
       deal({ id: "ending", title: "Dinner", category: "food",
         expiresAt: new Date(Date.now() + 3_600_000).toISOString() })],
      [{ slug: "food", label: "Food & Drink", icon: "🍽️", dealCount: 9 },
       { slug: "spa", label: "Spa & Wellness", dealCount: 2 },
       { slug: "dental", label: "Dental", dealCount: 5 },
       { slug: "stays", label: "Stays", dealCount: 1 }],
    );
    // Mosaic: biggest-saving deal is the big main banner, the top
    // four categories are the 2x2 tiles — no fillers needed.
    expect(banners).toHaveLength(5);
    expect(banners.map((b) => b.kind))
      .toEqual(["deal", "category", "category", "category", "category"]);
    expect(banners[0].dealId).toBe("big");
    expect(banners[0].text).toContain("60% off");
    expect(banners[0].text).toContain("NPR 4,000");
    expect(banners.slice(1).map((b) => b.categorySlug))
      .toEqual(["food", "dental", "spa", "stays"]);
    expect(banners[1].text).toContain("9 live deals");
    // Tile photo comes from a real deal in that category.
    expect(banners[1].imageUrl).toBe("https://img.example/spa.jpg");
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

  it("fillers only fill empty mosaic slots", () => {
    const banners = buildLandingBanners(
      [deal({ id: "big", normalPricePaisa: 1_000_000, dealPricePaisa: 400_000 }),
       deal({ id: "ending", category: "food",
         expiresAt: new Date(Date.now() + 3_600_000).toISOString() })],
      [{ slug: "food", label: "Food & Drink", dealCount: 3 }],
    );
    expect(banners.map((b) => b.kind))
      .toEqual(["deal", "category", "deal", "plus", "nearby"]);
    expect(banners[2].dealId).toBe("ending");
  });

  it("mosaic: big main left, 2x2 tiles right, no carousel/dots", () => {
    expect(layer).toMatch(
      /\.sg-banners \{[^}]*grid-template-columns: 2fr 1fr 1fr;[^}]*grid-template-rows: 1fr 1fr;/s);
    expect(layer).toMatch(/\.sg-landing-banner\.is-main \{ grid-row: 1 \/ span 2; \}/);
    expect(app).toContain("sg-banners-count-${banners.length}");
    expect(app).toContain('index === 0 ? "is-main" : "is-tile"');
    expect(app).not.toContain("sg-banner-dots");
    expect(layer).not.toContain("scroll-snap");
    expect(app).toContain("buildLandingBanners(");
    expect(app).toContain('banner.kind === "nearby"');
    expect(app).toContain("goNearby()");
  });

  it.each([320, 360, 390, 430])("mobile mosaic fits at %ipx", (vw) => {
    // Shell padding 14px each side on small screens, 10px gap.
    const content = vw - 28;
    const tile = (content - 10) / 2;
    expect(content).toBeGreaterThan(280); // big banner full width
    expect(tile).toBeGreaterThan(135); // readable 2x2 tile
    expect(layer).toMatch(
      /@media \(max-width: 760px\)[\s\S]*?\.sg-landing-banner\.is-main \{[^}]*grid-column: 1 \/ -1;/);
    expect(layer).toMatch(/grid-template-columns: 1fr 1fr;/);
  });
});

describe("no map on the landing page, any width (1 Jan 2027, Silver)", () => {
  it("landing Nearby renders no map or pin cluster list; list stays", () => {
    expect(upgrade).not.toContain("OsmMap");
    expect(upgrade).not.toContain("sg-nearby-map");
    expect(upgrade).not.toContain("useSmallScreen");
    expect(css).not.toContain(".sg-nearby-map");
    expect(css).not.toContain(".sg-map-cluster-list");
    expect(upgrade).toContain('id="sg-nearby"');
    expect(upgrade).toContain('id="sg-nearby-list"');
    expect(upgrade).toContain("sg-nearby-controls");
    expect(upgrade).toContain("<DealPagination");
  });

  it("deal page Where to redeem map stays on every screen, branch-switchable", () => {
    expect(app).toContain('className="sg-redeem-map"');
    expect(app).toContain("sg-redeem-branch-picker");
    expect(app).toContain("setBranchId(b.id)");
    expect(css).not.toMatch(/\.sg-redeem-map[^{]*\{[^}]*display: none/);
    expect(css).toContain(".sg-redeem-map { position: relative; height: 300px;");
    expect(css).toMatch(/@media \(max-width: 760px\) \{\s*\.sg-redeem-map \{ height: 240px;/);
  });
});
