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

describe("indigo / lavender / lavender-white / charcoal identity (clean)", () => {
  it("uses the exact chosen palette in both token files", () => {
    for (const hex of ["#443B78", "#F5F3FA", "#B8AED8", "#FFFFFF",
      "#29283A", "#5F5B73", "#B8AED8", "#443B78"]) {
      expect(tokens).toContain(hex);
      expect(designTokens).toContain(hex);
    }
    expect(tokens).toContain("--sg-brand: #443B78");
    expect(tokens).toContain("--sg-bg: #F5F3FA");
    expect(tokens).toContain("--sg-lavender: #B8AED8");
    expect(tokens).toContain("--sg-surface: #FFFFFF");
    expect(tokens).toContain("--sg-footer: #443B78");
    // previous navy/green/purple identities are fully gone
    for (const src of [tokens, designTokens, css, portal]) {
      for (const old of ["#173B57", "#14532D", "#51345F", "#CDB47E", "--sg-navy"]) {
        expect(src).not.toContain(old);
      }
    }
  });

  it("indigo dominant; lavender-white / white surfaces, charcoal text", () => {
    expect(css).toMatch(/\.sg-hero \{ background: var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-btn-primary, \.sg-btn-grab \{ background: var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-plus-band \{ background: var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-footer \{ background: var\(--sg-footer\)/);
    expect(portal).toContain("background:var(--sg-brand)");
  });

  it("text pairs meet WCAG AA; exact lavender is accent-only", () => {
    expect(contrast("#29283A", "#F5F3FA")).toBeGreaterThan(4.5); // body on lavender-white
    expect(contrast("#29283A", "#FFFFFF")).toBeGreaterThan(4.5); // body on card
    expect(contrast("#5F5B73", "#F5F3FA")).toBeGreaterThan(4.5); // secondary
    expect(contrast("#FFFFFF", "#443B78")).toBeGreaterThan(4.5); // green buttons/hero/footer
    expect(contrast("#443B78", "#FFFFFF")).toBeGreaterThan(4.5); // price/savings
    // badge is charcoal on lavender; search/footer use indigo under white text
    expect(contrast("#FFFFFF", "#B8AED8")).toBeLessThan(4.5);
    expect(contrast("#FFFFFF", "#443B78")).toBeGreaterThan(4.5);
    expect(css).toMatch(/\.sg-off-badge \{ background: var\(--sg-lavender\); color: var\(--sg-text\);/);
    expect(css).toMatch(/\.sg-search button \{ background: var\(--sg-brand\); color: #fff; \}/);
    // exact lavender still present as promo accent (collection bar, underline)
    expect(css).toContain("border-top-color: var(--sg-lavender)");
  });

  it("lavender stays sparing and decorative on indigo", () => {
    expect(contrast("#B8AED8", "#443B78")).toBeGreaterThan(4.5);
    expect(css).toContain(".sg-footer { border-top: 3px solid var(--sg-lavender); }");
    expect(css).not.toMatch(/(^|[^-])color:\s*var\(--sg-lavender\)/);
  });

  it("nav is quiet text, not bold filled pills/highlights", () => {
    const clean = css.slice(css.indexOf("indigo identity, clean"));
    expect(clean).toMatch(/\.sg-main-nav button \{ font-weight: 500;/);
    expect(clean).toMatch(/\.sg-main-nav button\.active \{ color: var\(--sg-brand\); background: none;\s+font-weight: 600; box-shadow: inset 0 -2px 0 var\(--sg-lavender\); \}/);
    expect(clean).toMatch(/\.sg-bottom-nav button\.active \{ color: var\(--sg-brand\);\s+background: var\(--sg-primary-soft\); font-weight: 600; box-shadow: none; \}/);
    expect(clean).not.toMatch(/\.sg-main-nav button\.active \{[^}]*background: var\(--sg-brand\)/);
    expect(portal).toMatch(/\.pt-tab\.active \{ background: var\(--sg-primary-soft\);/);
  });

  it("category icons are clearly visible on solid indigo tiles", () => {
    const clean = css.slice(css.indexOf("indigo identity, clean"));
    expect(clean).toMatch(/\.sg-cat-tile \.sg-cat-icon, \.sg-cat-card \.sg-cat-icon, \.sg-collection::after \{\s+background: var\(--sg-brand\); color: #fff; font-size: 30px; opacity: 1;/);
    expect(clean).toMatch(/\.sg-cat-card\.is-empty \.sg-cat-icon, \.sg-cat-tile\.is-empty \.sg-cat-icon \{\s+filter: none; opacity: 1; \}/);
    expect(contrast("#B8AED8", "#443B78")).toBeGreaterThan(4.5); // lavender ring on tile
    expect(contrast("#29283A", "#B8AED8")).toBeGreaterThan(4.5); // badge text
  });
});
