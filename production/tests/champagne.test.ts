import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const tokens = read("src/shared/tokens.css");
const designTokens = read("src/shared/design-tokens.ts");
const css = read("src/customer/app.css");
const portal = read("src/shared/portal.css");
const lavender = css.slice(css.indexOf("lavender accent"));

function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("lavender accent identity", () => {
  it("uses the exact refined palette in both token files", () => {
    for (const hex of ["#443B78", "#B8AED8", "#F5F3FA", "#FFFFFF",
      "#29283A", "#5A4E96", "#5F5B73"]) {
      expect(tokens).toContain(hex);
      expect(designTokens).toContain(hex);
    }
    expect(tokens).toContain("--sg-lavender: #B8AED8");
    expect(tokens).toContain("--sg-bg: #F5F3FA");
    expect(tokens).toContain("--sg-brand: #443B78");
    expect(tokens).not.toContain("#F6F5F0"); // superseded lavender-white
    expect(css).not.toContain("#F6F5F0");
  });

  it("indigo stays dominant; lavender-white / white surfaces, charcoal text", () => {
    expect(css).toMatch(/\.sg-hero \{ background: var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-footer \{ background: var\(--sg-footer\)/);
    expect(css).toMatch(/\.sg-btn-primary, \.sg-btn-grab \{ background: var\(--sg-brand\)/);
    expect(tokens).toContain("--sg-surface: #FFFFFF");
    expect(tokens).toContain("--sg-text: #29283A");
    expect(tokens).toContain("--sg-text-muted: #5F5B73");
    expect(contrast("#29283A", "#F5F3FA")).toBeGreaterThan(4.5);
    expect(contrast("#5F5B73", "#F5F3FA")).toBeGreaterThan(4.5);
    expect(contrast("#FFFFFF", "#443B78")).toBeGreaterThan(4.5);
  });

  it("lavender is decorative only: dividers, selected accents, hover detail", () => {
    // section divider, hero underline, selected nav/chip/category accents
    expect(lavender).toContain(".sg-section-title::after");
    expect(lavender).toContain("text-decoration-color: var(--sg-lavender)");
    expect(lavender).toContain("box-shadow: inset 0 -3px 0 var(--sg-lavender)");
    expect(lavender).toContain(".sg-cat-tile.active .sg-cat-icon { box-shadow: 0 0 0 2px var(--sg-lavender); }");
    expect(lavender).toContain(".sg-footer { border-top: 3px solid var(--sg-lavender); }");
    expect(lavender).toContain(".sg-deal-card:hover");
    expect(portal).toContain(".pt-tab.active { box-shadow: inset 0 -3px 0 var(--sg-lavender); }");
    // never lavender body text, never a lavender surface/background block,
    // no metallic or lavender gradients, no black-and-lavender look
    expect(lavender).not.toMatch(/(^|[^-])color:\s*var\(--sg-lavender\)/);
    expect(lavender).not.toMatch(/\.sg-(hero|footer|plus-band|deal-card|collection|header|btn-primary)[^{]*\{[^}]*background:\s*var\(--sg-lavender\)/);
    // no lavender/metallic gradients (edge-fade masks are plain transparency)
    expect(lavender).not.toMatch(/linear-gradient\([^)]*(184,174,216|--sg-lavender|#B8AED8)/);
    expect(portal).not.toMatch(/(^|[^-])color:\s*var\(--sg-lavender\)/);
    expect(css.toLowerCase()).not.toContain("#000000");
    // lavender backgrounds: 44x3px section divider bar + discount badge
    const goldBgs = lavender.match(/background:\s*var\(--sg-lavender\)/g) ?? [];
    expect(goldBgs).toHaveLength(2);
    expect(lavender).toMatch(/width: 44px; height: 3px;[^}]*background: var\(--sg-lavender\)/s);
  });

  it("discount badge stays highly visible with contrasting colours", () => {
    expect(lavender).toMatch(/\.sg-off-badge \{ background: var\(--sg-lavender\); color: var\(--sg-text\);/);
    expect(contrast("#29283A", "#B8AED8")).toBeGreaterThan(4.5); // badge charcoal-on-lavender AA
    expect(contrast("#B8AED8", "#443B78")).toBeGreaterThan(4.5); // lavender detail on indigo reads
    // teal remains savings/positive only
    expect(css).toMatch(/\.sg-price-row strong \{ color: var\(--sg-teal-dark\)/);
  });
});
