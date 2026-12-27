import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const tokens = read("src/shared/tokens.css");
const css = read("src/customer/app.css");
const app = read("src/customer/App.tsx");

function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("premium visual identity", () => {
  it("uses the exact deep-green/cream/coral/champagne palette", () => {
    for (const hex of ["#14532D", "#F7F3E8", "#FFFFFF", "#292E2B", "#5A665E",
      "#17663A", "#D5B982", "#B94A2A", "#E7E0D2"]) {
      expect(tokens).toContain(hex);
    }
    expect(tokens).toContain("--sg-footer: #14532D");
    // old bright blue/green/orange identity is gone from tokens
    for (const old of ["#1463d8", "#0a7a4b", "#f26a1b", "#38b6e8"]) {
      expect(tokens.toLowerCase()).not.toContain(old);
    }
  });

  it("palette pairs meet WCAG AA for normal text", () => {
    expect(contrast("#292E2B", "#F7F3E8")).toBeGreaterThan(4.5); // body on cream
    expect(contrast("#5A665E", "#FFFFFF")).toBeGreaterThan(4.5); // secondary on card
    expect(contrast("#5A665E", "#F7F3E8")).toBeGreaterThan(4.5);
    expect(contrast("#FFFFFF", "#14532D")).toBeGreaterThan(4.5); // deep-green buttons/footer
    expect(contrast("#FFFFFF", "#17663A")).toBeGreaterThan(4.5); // teal
    expect(contrast("#FFFFFF", "#B94A2A")).toBeGreaterThan(4.5); // coral badge/search
    expect(contrast("#14532D", "#FFFFFF")).toBeGreaterThan(4.5); // savings price
  });

  it("deep-green primary buttons, green savings, coral discount badge only", () => {
    expect(css).toMatch(/\.sg-btn-primary, \.sg-btn-grab \{ background: var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-price-row strong \{ color: var\(--sg-teal-dark\)/);
    expect(css).toMatch(/\.sg-off-badge \{ background: var\(--sg-coral-dark\)/);
    expect(css).toMatch(/\.sg-footer \{ background: var\(--sg-footer\)/);
    expect(css).toMatch(/\.sg-hero \{ background: var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-plus-band \{ background: var\(--sg-brand\)/);
  });

  it("carousels + view-all discovery are wired to existing state", () => {
    expect(app).toContain("View All Categories →");
    expect(app.match(/View All Deals →/g)?.length).toBeGreaterThanOrEqual(4);
    expect(app).toContain('setTab("categories")');
    expect(app).toContain('className="sg-deal-rail" ariaLabel="Biggest discounts"');
    expect(app).toContain('className="sg-deal-rail" ariaLabel="Flash deals"');
    expect(app).toContain('className="sg-deal-rail" ariaLabel="Recommended deals"');
    expect(app).toContain('className="sg-cat-tiles" ariaLabel="Categories"');
    expect(css).toContain(".sg-deal-rail");
    expect(css).toMatch(/\.sg-rail-arrow \{\n  width: 42px; height: 42px;/);
    expect(css).toContain("-webkit-overflow-scrolling: touch");
  });

  it("animations are tasteful and respect reduced motion", () => {
    expect(app).toContain("IntersectionObserver");
    expect(app).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain(".sg-reveal.is-visible");
    const reduced = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toContain(".sg-reveal { opacity: 1; transform: none; transition: none; }");
    expect(reduced).toContain("animation: none");
  });
});
