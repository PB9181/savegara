import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const tokens = read("src/shared/tokens.css");
const designTokens = read("src/shared/design-tokens.ts");
const css = read("src/customer/app.css");
const portal = read("src/shared/portal.css");
const champagne = css.slice(css.indexOf("champagne gold accent"));

function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("champagne gold accent identity", () => {
  it("uses the exact refined palette in both token files", () => {
    for (const hex of ["#173B57", "#D6B878", "#F7F5EF", "#FFFFFF",
      "#253342", "#11766F", "#52616D"]) {
      expect(tokens).toContain(hex);
      expect(designTokens).toContain(hex);
    }
    expect(tokens).toContain("--sg-gold: #D6B878");
    expect(tokens).toContain("--sg-bg: #F7F5EF");
    expect(tokens).toContain("--sg-navy: #173B57");
    expect(tokens).not.toContain("#F6F5F0"); // superseded ivory
    expect(css).not.toContain("#F6F5F0");
  });

  it("navy stays dominant; ivory/white surfaces, charcoal text", () => {
    expect(css).toMatch(/\.sg-hero \{ background: var\(--sg-navy\)/);
    expect(css).toMatch(/\.sg-footer \{ background: var\(--sg-footer\)/);
    expect(css).toMatch(/\.sg-btn-primary, \.sg-btn-grab \{ background: var\(--sg-navy\)/);
    expect(tokens).toContain("--sg-surface: #FFFFFF");
    expect(tokens).toContain("--sg-text: #253342");
    expect(tokens).toContain("--sg-text-muted: #52616D");
    expect(contrast("#253342", "#F7F5EF")).toBeGreaterThan(4.5);
    expect(contrast("#52616D", "#F7F5EF")).toBeGreaterThan(4.5);
    expect(contrast("#FFFFFF", "#173B57")).toBeGreaterThan(4.5);
  });

  it("gold is decorative only: dividers, selected accents, hover detail", () => {
    // section divider, hero underline, selected nav/chip/category accents
    expect(champagne).toContain(".sg-section-title::after");
    expect(champagne).toContain("text-decoration-color: var(--sg-gold)");
    expect(champagne).toContain("box-shadow: inset 0 -3px 0 var(--sg-gold)");
    expect(champagne).toContain(".sg-cat-tile.active .sg-cat-icon { box-shadow: 0 0 0 2px var(--sg-gold); }");
    expect(champagne).toContain(".sg-footer { border-top: 3px solid var(--sg-gold); }");
    expect(champagne).toContain(".sg-deal-card:hover");
    expect(portal).toContain(".pt-tab.active { box-shadow: inset 0 -3px 0 var(--sg-gold); }");
    // never gold body text, never a gold surface/background block,
    // no metallic or gold gradients, no black-and-gold look
    expect(champagne).not.toMatch(/(^|[^-])color:\s*var\(--sg-gold\)/);
    expect(champagne).not.toMatch(/\.sg-(hero|footer|plus-band|deal-card|collection|header|btn-primary)[^{]*\{[^}]*background:\s*var\(--sg-gold\)/);
    // no gold/metallic gradients (edge-fade masks are plain transparency)
    expect(champagne).not.toMatch(/linear-gradient\([^)]*(214,184,120|--sg-gold|#D6B878)/);
    expect(portal).not.toMatch(/(^|[^-])color:\s*var\(--sg-gold\)/);
    expect(css.toLowerCase()).not.toContain("#000000");
    // the only gold background is the 44x3px section divider bar
    const goldBgs = champagne.match(/background:\s*var\(--sg-gold\)/g) ?? [];
    expect(goldBgs).toHaveLength(1);
    expect(champagne).toMatch(/width: 44px; height: 3px;[^}]*background: var\(--sg-gold\)/s);
  });

  it("discount badge stays highly visible with contrasting colours", () => {
    expect(champagne).toMatch(/\.sg-off-badge \{ background: var\(--sg-coral\); color: #fff;/);
    expect(contrast("#FFFFFF", "#B94F32")).toBeGreaterThan(4.5); // badge text AA
    expect(contrast("#D6B878", "#173B57")).toBeGreaterThan(4.5); // gold detail on navy reads
    // teal remains savings/positive only
    expect(css).toMatch(/\.sg-price-row strong \{ color: var\(--sg-teal-dark\)/);
  });
});
