import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const tokens = read("src/shared/tokens.css");
const designTokens = read("src/shared/design-tokens.ts");
const css = read("src/customer/app.css");
const portal = read("src/shared/portal.css");

function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("deep green / cream / coral identity (option A)", () => {
  it("uses the exact chosen palette in both token files", () => {
    for (const hex of ["#14532D", "#F7F3E8", "#D95D39", "#FFFFFF",
      "#292E2B", "#5A665E", "#D5B982", "#B94A2A"]) {
      expect(tokens).toContain(hex);
      expect(designTokens).toContain(hex);
    }
    expect(tokens).toContain("--sg-brand: #14532D");
    expect(tokens).toContain("--sg-bg: #F7F3E8");
    expect(tokens).toContain("--sg-coral: #D95D39");
    expect(tokens).toContain("--sg-surface: #FFFFFF");
    expect(tokens).toContain("--sg-footer: #14532D");
    // navy identity is fully gone
    for (const src of [tokens, designTokens, css, portal]) {
      expect(src).not.toContain("#173B57");
      expect(src).not.toContain("--sg-navy");
    }
  });

  it("deep green dominant; cream/white surfaces, charcoal text", () => {
    expect(css).toMatch(/\.sg-hero \{ background: var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-btn-primary, \.sg-btn-grab \{ background: var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-plus-band \{ background: var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-footer \{ background: var\(--sg-footer\)/);
    expect(portal).toContain("background:var(--sg-brand)");
  });

  it("text pairs meet WCAG AA; exact coral is accent-only", () => {
    expect(contrast("#292E2B", "#F7F3E8")).toBeGreaterThan(4.5); // body on cream
    expect(contrast("#292E2B", "#FFFFFF")).toBeGreaterThan(4.5); // body on card
    expect(contrast("#5A665E", "#F7F3E8")).toBeGreaterThan(4.5); // secondary
    expect(contrast("#FFFFFF", "#14532D")).toBeGreaterThan(4.5); // green buttons/hero/footer
    expect(contrast("#14532D", "#FFFFFF")).toBeGreaterThan(4.5); // price/savings
    // white on exact coral #D95D39 is only ~3.8:1, so text-bearing coral
    // surfaces (badge, search, footer alerts) use darker coral #B94A2A
    expect(contrast("#FFFFFF", "#D95D39")).toBeLessThan(4.5);
    expect(contrast("#FFFFFF", "#B94A2A")).toBeGreaterThan(4.5);
    expect(css).toMatch(/\.sg-off-badge \{ background: var\(--sg-coral-dark\); color: #fff;/);
    expect(css).toMatch(/\.sg-search button \{ background: var\(--sg-coral-dark\)/);
    // exact coral still present as promo accent (collection bar, underline)
    expect(css).toContain("border-top-color: var(--sg-coral)");
  });

  it("gold stays sparing and decorative on deep green", () => {
    expect(contrast("#D5B982", "#14532D")).toBeGreaterThan(4.5);
    expect(css).toContain(".sg-footer { border-top: 3px solid var(--sg-gold); }");
    expect(css).not.toMatch(/(^|[^-])color:\s*var\(--sg-gold\)/);
  });
});
