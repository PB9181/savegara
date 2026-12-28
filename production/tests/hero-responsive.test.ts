import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/customer/app.css", import.meta.url), "utf8");
const hero = css.slice(css.indexOf("Adaptive hero"));

/** Evaluate clamp(minPx, vw, maxPx) at a viewport width. */
function clampAt(block: string, selector: RegExp, width: number): number {
  const m = block.match(selector);
  if (!m) throw new Error(`missing ${selector}`);
  const [, min, vw, max] = m.map(Number);
  return Math.min(max, Math.max(min, (vw / 100) * width));
}

describe("adaptive hero (Silver, 28 Dec 2026)", () => {
  it("hero can never force horizontal overflow", () => {
    expect(hero).toMatch(/\.sg-hero \{ width: 100%; max-width: 100%; \}/);
    expect(hero).toMatch(/\.sg-hero-inner > \* \{ min-width: 0; \}/);
    expect(hero).toMatch(/grid-template-columns: minmax\(0, 1fr\)/);
    expect(hero).toMatch(/\.sg-hero h1 \{ overflow-wrap: break-word/);
    expect(hero).toMatch(/\.sg-eyebrow \{ max-width: 100%; flex-wrap: wrap/);
    expect(hero).toMatch(/\.sg-hero \.sg-search \{ width: 100%/);
    expect(hero).toMatch(/\.sg-hero \.sg-search button \{ flex: 0 0 auto; \}/);
  });

  it("title and paragraph are fully visible on mobile, never clamped away", () => {
    expect(hero).toMatch(
      /\.sg-hero p\.sg-hero-sub \{ display: block; -webkit-line-clamp: unset;\s+overflow: visible;/,
    );
    // The adaptive block is last in the cascade, after the old 1-line clamp.
    expect(css.indexOf("Adaptive hero")).toBeGreaterThan(css.indexOf("-webkit-line-clamp: 1"));
  });

  it("type, padding and gutter scale continuously below 430px", () => {
    const small = hero.slice(hero.indexOf("@media (max-width: 430px)"));
    const widths = [320, 360, 390, 430];
    const titles = widths.map((w) =>
      clampAt(small, /\.sg-hero h1 \{ font-size: clamp\(([\d.]+)px, ([\d.]+)vw, ([\d.]+)px\)/, w));
    const paras = widths.map((w) =>
      clampAt(small, /\.sg-hero p\.sg-hero-sub \{ font-size: clamp\(([\d.]+)px, ([\d.]+)vw, ([\d.]+)px\)/, w));
    const gutters = widths.map((w) =>
      clampAt(small, /--sg-mobile-gutter: clamp\(([\d.]+)px, ([\d.]+)vw, ([\d.]+)px\)/, w));
    const pads = widths.map((w) =>
      clampAt(small, /\.sg-hero-inner \{ padding: clamp\(([\d.]+)px, ([\d.]+)vw, ([\d.]+)px\)/, w));

    // Monotonic sync with screen size, capped at the 430px design size.
    for (const series of [titles, paras, gutters, pads]) {
      expect(series).toEqual([...series].sort((a, b) => a - b));
    }
    expect(titles[3]).toBe(28);
    expect(titles[0]).toBeGreaterThanOrEqual(23);
    expect(titles[0]).toBeLessThan(24);
    expect(paras[0]).toBeGreaterThanOrEqual(13.5);
    expect(gutters[3]).toBe(16);
    expect(gutters[0]).toBeLessThan(13);

    // Content column stays comfortably inside the viewport at every width:
    // viewport - 2x gutter - 2x hero padding leaves real room for text.
    widths.forEach((w, i) => {
      expect(w - 2 * gutters[i] - 2 * pads[i]).toBeGreaterThan(w * 0.78);
    });
  });

  it("fluid sizing also applies between 431px and 760px", () => {
    const mid = hero.slice(
      hero.indexOf("@media (max-width: 760px)"),
      hero.indexOf("@media (max-width: 430px)"),
    );
    expect(mid).toMatch(/\.sg-hero h1 \{ font-size: clamp\(25px, 7\.4vw, 30px\)/);
    expect(mid).toMatch(/\.sg-hero-inner \{\s+padding: clamp\(/);
    expect(mid).toMatch(/\.sg-eyebrow \{ font-size: clamp\(/);
  });
});
