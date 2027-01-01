import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dealPageSizeForWidth } from "../src/shared/layout";

const css = readFileSync(new URL("../src/customer/app.css", import.meta.url), "utf8");
const card = readFileSync(new URL("../src/customer/DealCard.tsx", import.meta.url), "utf8");
// The one-per-row layer must come after the older two-column mobile
// rules so it wins the cascade at equal specificity.
const layer = css.slice(css.indexOf("mobile one-deal-per-row"));

describe("mobile one deal per row (1 Jan 2027, Silver)", () => {
  it("layer exists after the two-column rules it replaces", () => {
    expect(layer.length).toBeGreaterThan(0);
    expect(css.indexOf("mobile one-deal-per-row"))
      .toBeGreaterThan(css.lastIndexOf("grid-template-columns: repeat(2, minmax(0, 1fr))"));
  });

  it("main deal lists are one full-width column at <=760px", () => {
    expect(layer).toMatch(/@media \(max-width: 760px\)/);
    expect(layer).toMatch(/\.sg-deal-grid \{\s+grid-template-columns: minmax\(0, 1fr\);/);
    expect(layer).toMatch(/\.sg-deal-grid \.sg-deal-card \{ max-width: none; width: 100%; \}/);
    expect(layer).not.toMatch(/\.sg-deal-grid \{[^}]*repeat\(2/);
  });

  it("rails show one card plus a peek of the next, snap scrolling", () => {
    expect(layer).toMatch(/\.sg-deal-rail \{\s+grid-auto-columns: 86%;/);
    expect(layer).toMatch(/scroll-snap-type: x mandatory/);
    expect(layer).toMatch(/\.sg-deal-rail > \* \{ scroll-snap-align: start;/);
  });

  it("card is photo-first and readable: 16/9 media, big title and price", () => {
    expect(layer).toMatch(/\.sg-deal-media \{ aspect-ratio: 16\/9; \}/);
    expect(layer).toMatch(/\.sg-deal-body h3 \{\s+font-size: clamp\(17px, 4\.8vw, 19px\)/);
    expect(layer).toMatch(/\.sg-price-row strong \{\s+font-size: clamp\(22px, 6\.4vw, 25px\)/);
    expect(layer).toMatch(/\.sg-deal-body \.sg-btn-grab \{[^}]*width: 100%; min-height: 50px;/s);
    expect(layer).toMatch(/\.sg-save-btn \{ width: 44px; height: 44px;/);
  });

  it("no text is clipped in the new layer", () => {
    expect(layer).not.toContain("text-overflow: ellipsis");
    expect(layer).not.toMatch(/-webkit-line-clamp: [0-9]/);
    expect(layer).not.toMatch(/\.sg-deal-(body|vendor|meta)[^{]*\{[^}]*overflow: hidden/);
  });

  it("featured and wallet cards follow the same one-per-row language", () => {
    expect(layer).toMatch(/\.sg-featured \{ grid-template-columns: minmax\(0, 1fr\);/);
    expect(layer).toMatch(/\.sg-featured-media \{ aspect-ratio: 16\/9;/);
    expect(layer).toMatch(/\.sg-claim-card \{ width: 100%;/);
    expect(layer).toMatch(/\.sg-skeleton \{ min-height: 360px;/);
  });

  it("empty distance row is marked and hidden only on mobile", () => {
    expect(card).toContain('"sg-deal-distance is-empty"');
    expect(layer).toMatch(/\.sg-deal-distance\.is-empty \{ display: none; \}/);
  });

  it("pagination unchanged: 6 per page small screens, 12 larger", () => {
    expect(dealPageSizeForWidth(320)).toBe(6);
    expect(dealPageSizeForWidth(430)).toBe(6);
    expect(dealPageSizeForWidth(760)).toBe(6);
    expect(dealPageSizeForWidth(761)).toBe(12);
    expect(dealPageSizeForWidth(1280)).toBe(12);
  });

  // Width arithmetic: shell gutter 16px (clamp(10px,3.8vw,16px) <=430px),
  // one column, body padding 16px (14px <=380px). Card, photo, price and
  // rail peek must fit without horizontal overflow at phone widths.
  it.each([320, 360, 390, 430])("full-width card + rail peek fit at %ipx", (vw) => {
    const gutter = vw <= 430 ? Math.min(16, Math.max(10, 0.038 * vw)) : 16;
    const content = vw - 2 * gutter;
    const padding = vw <= 380 ? 14 : 16;
    const inner = content - 2 * padding;
    // Photo 16/9 across the full card.
    expect(content * 9 / 16).toBeGreaterThan(150);
    // Worst price pair "NPR 10,00,000" struck + deal on one line, else wraps.
    const strongPx = Math.min(25, Math.max(22, 0.064 * vw));
    const struckPx = Math.min(15.5, Math.max(14, 0.04 * vw));
    expect(13 * 0.58 * strongPx).toBeLessThan(inner);
    expect(13 * 0.55 * struckPx).toBeLessThan(inner);
    // Rail: 86% card (87% <=380px) + gap leaves a visible peek of next.
    const railCard = (vw <= 380 ? 0.87 : 0.86) * content;
    const gap = vw <= 380 ? 12 : 14;
    const peek = content - railCard - gap;
    expect(peek).toBeGreaterThan(20);
    expect(peek).toBeLessThan(70);
  });
});
