import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/customer/app.css", import.meta.url), "utf8");
// The no-truncation layer must come after the older nowrap/ellipsis/clamp
// rules so it wins the cascade at equal specificity.
const layer = css.slice(css.indexOf("Mobile deal-card text never cut"));

describe("mobile deal-card text is never cut (30 Dec 2026 screenshot)", () => {
  it("layer exists and overrides the truncating rules", () => {
    expect(layer.length).toBeGreaterThan(0);
    expect(css.indexOf("Mobile deal-card text never cut"))
      .toBeGreaterThan(css.indexOf("white-space: nowrap; overflow: hidden; text-overflow: ellipsis"));
  });

  it("price row wraps between amounts; each amount never breaks or clips", () => {
    expect(layer).toMatch(/\.sg-price-row \{ flex-wrap: wrap; overflow: visible; white-space: normal;/);
    expect(layer).toMatch(/\.sg-price-row s, \.sg-price-row strong \{ white-space: nowrap; \}/);
    expect(layer).not.toMatch(/\.sg-price-row \{[^}]*overflow: hidden/);
  });

  it("vendor, distance, meta and title wrap in full — no ellipsis or clamp", () => {
    expect(layer).toMatch(/\.sg-deal-vendor, \.sg-deal-distance \{\s+white-space: normal; overflow: visible; text-overflow: clip;/);
    expect(layer).toMatch(/\.sg-deal-meta \{ display: block; -webkit-line-clamp: unset;\s+overflow: visible;/);
    expect(layer).toMatch(/\.sg-deal-title \{ display: block; -webkit-line-clamp: unset;\s+overflow: visible;/);
    expect(layer).not.toContain("text-overflow: ellipsis");
  });

  it("fluid type on small screens and badge cannot collide with the heart", () => {
    expect(layer).toMatch(/@media \(max-width: 760px\)/);
    expect(layer).toMatch(/\.sg-price-row strong \{ font-size: clamp\(15px, 4\.7vw, 17\.5px\)/);
    expect(layer).toMatch(/\.sg-deal-body h3 \{ font-size: clamp\(13px, 3\.8vw, 14\.5px\)/);
    expect(layer).toMatch(/\.sg-off-badge \{ max-width: calc\(100% - 64px\)/);
    expect(layer).toMatch(/@media \(max-width: 380px\) \{\s+\.sg-deal-body \{ padding: 10px; \}/);
  });

  // Width arithmetic for the two-column phone grid: page gutter
  // clamp(10px,3.8vw,16px), grid gap 10px (9px ≤380px), card body
  // padding 11px (10px ≤380px). A bold amount averages ≤0.58em per
  // character; even a lakh-plus price must fit on its own wrapped line.
  it.each([320, 360, 390, 430])("full price fits the card at %ipx wide", (vw) => {
    const gutter = Math.min(16, Math.max(10, 0.038 * vw));
    const gap = vw <= 380 ? 9 : 10;
    const padding = vw <= 380 ? 10 : 11;
    const inner = (vw - 2 * gutter - gap) / 2 - 2 * padding;
    const strongPx = Math.min(17.5, Math.max(15, 0.047 * vw));
    const struckPx = Math.min(13, Math.max(11.5, 0.034 * vw));
    // "NPR 10,00,000" = 13 chars, worst realistic deal price.
    expect(13 * 0.58 * strongPx).toBeLessThan(inner);
    expect(13 * 0.55 * struckPx).toBeLessThan(inner);
    // Screenshot case "NPR 9,000" + "NPR 5,999" (9 chars each): together
    // on one line when they fit, otherwise the row wraps — never clips.
    const together = 9 * 0.55 * struckPx + 7 + 9 * 0.58 * strongPx;
    expect(together < inner || layer.includes("flex-wrap: wrap")).toBe(true);
  });
});
