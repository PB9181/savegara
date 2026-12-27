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

describe("purple / gold / ivory / charcoal identity (clean)", () => {
  it("uses the exact chosen palette in both token files", () => {
    for (const hex of ["#51345F", "#F7F4F0", "#CDB47E", "#FFFFFF",
      "#29252D", "#655E6B", "#CDB47E", "#51345F"]) {
      expect(tokens).toContain(hex);
      expect(designTokens).toContain(hex);
    }
    expect(tokens).toContain("--sg-brand: #51345F");
    expect(tokens).toContain("--sg-bg: #F7F4F0");
    expect(tokens).toContain("--sg-gold: #CDB47E");
    expect(tokens).toContain("--sg-surface: #FFFFFF");
    expect(tokens).toContain("--sg-footer: #51345F");
    // navy identity is fully gone
    for (const src of [tokens, designTokens, css, portal]) {
      expect(src).not.toContain("#173B57");
      expect(src).not.toContain("--sg-navy");
    }
  });

  it("purple dominant; ivory/white surfaces, charcoal text", () => {
    expect(css).toMatch(/\.sg-hero \{ background: var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-btn-primary, \.sg-btn-grab \{ background: var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-plus-band \{ background: var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-footer \{ background: var\(--sg-footer\)/);
    expect(portal).toContain("background:var(--sg-brand)");
  });

  it("text pairs meet WCAG AA; exact gold is accent-only", () => {
    expect(contrast("#29252D", "#F7F4F0")).toBeGreaterThan(4.5); // body on ivory
    expect(contrast("#29252D", "#FFFFFF")).toBeGreaterThan(4.5); // body on card
    expect(contrast("#655E6B", "#F7F4F0")).toBeGreaterThan(4.5); // secondary
    expect(contrast("#FFFFFF", "#51345F")).toBeGreaterThan(4.5); // green buttons/hero/footer
    expect(contrast("#51345F", "#FFFFFF")).toBeGreaterThan(4.5); // price/savings
    // badge is charcoal on gold; search/footer use purple under white text
    expect(contrast("#FFFFFF", "#CDB47E")).toBeLessThan(4.5);
    expect(contrast("#FFFFFF", "#51345F")).toBeGreaterThan(4.5);
    expect(css).toMatch(/\.sg-off-badge \{ background: var\(--sg-gold\); color: var\(--sg-text\);/);
    expect(css).toMatch(/\.sg-search button \{ background: var\(--sg-brand\); color: #fff; \}/);
    // exact gold still present as promo accent (collection bar, underline)
    expect(css).toContain("border-top-color: var(--sg-gold)");
  });

  it("gold stays sparing and decorative on purple", () => {
    expect(contrast("#CDB47E", "#51345F")).toBeGreaterThan(4.5);
    expect(css).toContain(".sg-footer { border-top: 3px solid var(--sg-gold); }");
    expect(css).not.toMatch(/(^|[^-])color:\s*var\(--sg-gold\)/);
  });

  it("nav is quiet text, not bold filled pills/highlights", () => {
    const clean = css.slice(css.indexOf("purple identity, clean"));
    expect(clean).toMatch(/\.sg-main-nav button \{ font-weight: 500;/);
    expect(clean).toMatch(/\.sg-main-nav button\.active \{ color: var\(--sg-brand\); background: none;\s+font-weight: 600; box-shadow: inset 0 -2px 0 var\(--sg-gold\); \}/);
    expect(clean).toMatch(/\.sg-bottom-nav button\.active \{ color: var\(--sg-brand\);\s+background: var\(--sg-primary-soft\); font-weight: 600; box-shadow: none; \}/);
    expect(clean).not.toMatch(/\.sg-main-nav button\.active \{[^}]*background: var\(--sg-brand\)/);
    expect(portal).toMatch(/\.pt-tab\.active \{ background: var\(--sg-primary-soft\);/);
  });

  it("category icons are clearly visible on solid purple tiles", () => {
    const clean = css.slice(css.indexOf("purple identity, clean"));
    expect(clean).toMatch(/\.sg-cat-tile \.sg-cat-icon, \.sg-cat-card \.sg-cat-icon, \.sg-collection::after \{\s+background: var\(--sg-brand\); color: #fff; font-size: 30px; opacity: 1;/);
    expect(clean).toMatch(/\.sg-cat-card\.is-empty \.sg-cat-icon, \.sg-cat-tile\.is-empty \.sg-cat-icon \{\s+filter: none; opacity: 1; \}/);
    expect(contrast("#CDB47E", "#51345F")).toBeGreaterThan(4.5); // gold ring on tile
    expect(contrast("#29252D", "#CDB47E")).toBeGreaterThan(4.5); // badge text
  });
});
