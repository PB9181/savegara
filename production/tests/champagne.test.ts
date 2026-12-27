import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const tokens = read("src/shared/tokens.css");
const designTokens = read("src/shared/design-tokens.ts");
const css = read("src/customer/app.css");
const portal = read("src/shared/portal.css");
const gold = css.slice(css.indexOf("gold accent"));

function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("gold accent identity", () => {
  it("uses the exact refined palette in both token files", () => {
    for (const hex of ["#51345F", "#CDB47E", "#F7F4F0", "#FFFFFF",
      "#29252D", "#6B4A7A", "#655E6B"]) {
      expect(tokens).toContain(hex);
      expect(designTokens).toContain(hex);
    }
    expect(tokens).toContain("--sg-gold: #CDB47E");
    expect(tokens).toContain("--sg-bg: #F7F4F0");
    expect(tokens).toContain("--sg-brand: #51345F");
    expect(tokens).not.toContain("#F6F5F0"); // superseded ivory
    expect(css).not.toContain("#F6F5F0");
  });

  it("purple stays dominant; ivory/white surfaces, charcoal text", () => {
    expect(css).toMatch(/\.sg-hero \{ background: var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-footer \{ background: var\(--sg-footer\)/);
    expect(css).toMatch(/\.sg-btn-primary, \.sg-btn-grab \{ background: var\(--sg-brand\)/);
    expect(tokens).toContain("--sg-surface: #FFFFFF");
    expect(tokens).toContain("--sg-text: #29252D");
    expect(tokens).toContain("--sg-text-muted: #655E6B");
    expect(contrast("#29252D", "#F7F4F0")).toBeGreaterThan(4.5);
    expect(contrast("#655E6B", "#F7F4F0")).toBeGreaterThan(4.5);
    expect(contrast("#FFFFFF", "#51345F")).toBeGreaterThan(4.5);
  });

  it("gold is decorative only: dividers, selected accents, hover detail", () => {
    // section divider, hero underline, selected nav/chip/category accents
    expect(gold).toContain(".sg-section-title::after");
    expect(gold).toContain("text-decoration-color: var(--sg-gold)");
    expect(gold).toContain("box-shadow: inset 0 -3px 0 var(--sg-gold)");
    expect(gold).toContain(".sg-cat-tile.active .sg-cat-icon { box-shadow: 0 0 0 2px var(--sg-gold); }");
    expect(gold).toContain(".sg-footer { border-top: 3px solid var(--sg-gold); }");
    expect(gold).toContain(".sg-deal-card:hover");
    expect(portal).toContain(".pt-tab.active { box-shadow: inset 0 -3px 0 var(--sg-gold); }");
    // never gold body text, never a gold surface/background block,
    // no metallic or gold gradients, no black-and-gold look
    expect(gold).not.toMatch(/(^|[^-])color:\s*var\(--sg-gold\)/);
    expect(gold).not.toMatch(/\.sg-(hero|footer|plus-band|deal-card|collection|header|btn-primary)[^{]*\{[^}]*background:\s*var\(--sg-gold\)/);
    // no gold/metallic gradients (edge-fade masks are plain transparency)
    expect(gold).not.toMatch(/linear-gradient\([^)]*(213,185,130|--sg-gold|#CDB47E)/);
    expect(portal).not.toMatch(/(^|[^-])color:\s*var\(--sg-gold\)/);
    expect(css.toLowerCase()).not.toContain("#000000");
    // gold backgrounds: 44x3px section divider bar + discount badge
    const goldBgs = gold.match(/background:\s*var\(--sg-gold\)/g) ?? [];
    expect(goldBgs).toHaveLength(2);
    expect(gold).toMatch(/width: 44px; height: 3px;[^}]*background: var\(--sg-gold\)/s);
  });

  it("discount badge stays highly visible with contrasting colours", () => {
    expect(gold).toMatch(/\.sg-off-badge \{ background: var\(--sg-gold\); color: var\(--sg-text\);/);
    expect(contrast("#29252D", "#CDB47E")).toBeGreaterThan(4.5); // badge charcoal-on-gold AA
    expect(contrast("#CDB47E", "#51345F")).toBeGreaterThan(4.5); // gold detail on purple reads
    // teal remains savings/positive only
    expect(css).toMatch(/\.sg-price-row strong \{ color: var\(--sg-teal-dark\)/);
  });
});
