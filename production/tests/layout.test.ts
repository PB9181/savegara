import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BEST_STEALS_DESKTOP, BEST_STEALS_SMALL_SCREEN, bestStealsCapForWidth, buildDealFaqs, groupCategoryRails, homeGridDeals, parseInclusions } from "../src/shared/layout";

const app = readFileSync("src/customer/App.tsx", "utf8");
const css = readFileSync("src/customer/app.css", "utf8");
const deal = (id: string, cats: string[]) => ({ id, categories: cats, category: cats[0] });

describe("recommended layout", () => {
  it("Today's best steals shows 8 cards on a large screen and 4 on a smaller screen", () => {
    expect(BEST_STEALS_DESKTOP).toBe(8);
    expect(BEST_STEALS_SMALL_SCREEN).toBe(4);
    expect(bestStealsCapForWidth(1440)).toBe(8);
    expect(bestStealsCapForWidth(761)).toBe(8);
    expect(bestStealsCapForWidth(760)).toBe(4);
    expect(bestStealsCapForWidth(390)).toBe(4);
    expect(app).toContain("homeBestSteals ? bestStealsCap : dealPageSize");
    expect(app).toContain("{!homeBestSteals && <DealPagination");
  });

  it("home grid caps one list at 12 and excludes featured", () => {
    const deals = Array.from({ length: 20 }, (_, i) => deal(`d${i}`, ["spa"]));
    const { visible, hiddenCount } = homeGridDeals(deals, "d0");
    expect(visible).toHaveLength(12);
    expect(visible.some((d) => d.id === "d0")).toBe(false);
    expect(hiddenCount).toBe(7);
    expect(homeGridDeals(deals.slice(0, 3), null).hiddenCount).toBe(0);
  });

  it("category rails need enough deals, biggest first, capped", () => {
    const deals = [
      ...Array.from({ length: 6 }, (_, i) => deal(`s${i}`, ["spa"])),
      ...Array.from({ length: 4 }, (_, i) => deal(`f${i}`, ["food", "spa"])),
      deal("x1", ["dental"]),
    ];
    const rails = groupCategoryRails(deals);
    expect(rails.map((r) => r.slug)).toEqual(["spa", "food"]);
    expect(rails[0].deals).toHaveLength(8);
    expect(groupCategoryRails(deals.slice(0, 3))).toEqual([]);
  });

  it("parses included vs not-included honestly", () => {
    const r = parseInclusions("60-min massage\n• Towel and tea\nNot included: transport\nSauna (not included)");
    expect(r.included).toEqual(["60-min massage", "Towel and tea"]);
    expect(r.excluded).toEqual(["transport", "Sauna"]);
    expect(parseInclusions(undefined)).toEqual({ included: [], excluded: [] });
    expect(parseInclusions("One paragraph only").included).toEqual(["One paragraph only"]);
  });

  it("FAQs come from real deal fields", () => {
    const faqs = buildDealFaqs({
      paymentMode: "pay_at_venue", priceText: "Rs 3,500", normalPriceText: "Rs 4,500",
      quantityLeft: 9, hasSlots: true, acceptRequired: true, deliveryAvailable: false,
      vendorName: "Thamel Spa",
    });
    const text = faqs.map((f) => `${f.q} ${f.a}`).join(" ");
    expect(text).toContain("pay Rs 3,500 at the venue");
    expect(text).toContain("Purchase Guarantee");
    expect(text).toContain("9 left");
    expect(text).not.toContain("delivered");
  });

  it("landing + detail structure is wired, colours untouched", () => {
    expect(app).toContain('t("home.featuredTitle")');
    expect(app).toContain("categoryRails.map");
    expect(app).toContain("sg-buy-box");
    expect(app).toContain('t("deal.similar")');
    expect(app).toContain("More from {deal.vendorName}");
    expect(app).toContain("sg-mobile-buybar");
    expect(css).toContain(".sg-deal-grid { grid-template-columns: repeat(4, 1fr);");
    expect(css).toContain(".sg-buy-box { position: sticky;");
    expect(css).toContain("@media (max-width: 760px)");
    expect(css).not.toContain("#173B57");
  });
});
