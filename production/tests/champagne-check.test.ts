import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { railProgress, railTargetOffset } from "../src/shared/interface";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const css = read("src/customer/app.css");
const app = read("src/customer/App.tsx");
const upgrade = read("src/customer/Upgrade.tsx");
const fix = css.slice(css.indexOf("lavender check fixes"));

describe("lavender check: carousels", () => {
  it("arrow clicks land on item boundaries, never arbitrary pixels", () => {
    const offsets = [0, 130, 260, 390, 520, 650, 780];
    const right = railTargetOffset({ itemOffsets: offsets, current: 0,
      viewport: 600, maxScroll: 700, direction: 1 });
    expect(offsets).toContain(right);
    expect(right).toBeGreaterThan(0);
    const left = railTargetOffset({ itemOffsets: offsets, current: right,
      viewport: 600, maxScroll: 700, direction: -1 });
    expect(offsets).toContain(left);
    expect(left).toBeLessThan(right);
    // true end is reachable and exact; no-overflow rails stay put
    expect(railTargetOffset({ itemOffsets: offsets, current: 650,
      viewport: 600, maxScroll: 700, direction: 1 })).toBe(700);
    expect(railTargetOffset({ itemOffsets: offsets, current: 0,
      viewport: 900, maxScroll: 0, direction: 1 })).toBe(0);
  });

  it("progress thumb reflects position and scrollability", () => {
    expect(railProgress(0, 600, 600).scrollable).toBe(false);
    const start = railProgress(0, 600, 1800);
    const end = railProgress(1200, 600, 1800);
    expect(start.scrollable).toBe(true);
    expect(start.thumbLeftPct).toBe(0);
    expect(end.thumbLeftPct + end.thumbWidthPct).toBeCloseTo(100);
  });

  it("mandatory snap, 44px arrows in gutters, fades, progress bar", () => {
    expect(fix).toContain("scroll-snap-type: x mandatory");
    expect(fix).toMatch(/\.sg-rail-arrow \{ width: 44px; height: 44px;/);
    expect(fix).toContain("padding-inline: 56px");
    expect(fix).toContain(".sg-rail-wrap.can-left.can-right .sg-rail-track");
    expect(fix).toContain(".sg-rail-progress span");
    expect(app).toContain("sg-rail-progress");
    expect(app).toContain("disabled={!pos.canLeft}");
    expect(app).toContain("disabled={!pos.canRight}");
  });
});

describe("lavender check: View All, icons, palette", () => {
  it("lavender page titles on both View All pages, no duplicate deals heading", () => {
    expect(css).toContain(".sg-section-title::after, .sg-page-title::after");
    expect(app).toContain('<h1 className="sg-page-title">');
    expect(upgrade).toContain('<h1 className="sg-page-title">Categories</h1>');
    expect(app).toContain('"Live offers"');
    expect(fix).toContain(".sg-categories-page { border-top: 3px solid rgba(184,174,216,.9); }");
  });

  it("pale icons sit on indigo tiles; selected state has fill + check", () => {
    expect(fix).toMatch(/\.sg-cat-tile \.sg-cat-icon, \.sg-cat-card \.sg-cat-icon,\n\.sg-collection::after \{\n  background: var\(--sg-brand\);/);
    expect(fix).toContain('.sg-cat-tile.active::after { content: "✓";');
    expect(fix).toContain(".sg-chip.active { border: 2px solid rgba(184,174,216,.95);");
  });

  it("collections use one indigo/lavender system", () => {
    expect(fix).toContain(".sg-collection.c1, .sg-collection.c3 { border-top-color: rgba(184,174,216,.95); }");
    expect(fix).not.toContain("border-top-color: var(--sg-lavender)");
    expect(fix).not.toContain("border-top-color: var(--sg-teal)");
  });

  it("zero-deal categories de-emphasised with Coming soon, skeleton loading", () => {
    expect(upgrade).toContain("sg-cat-skeleton");
    expect(upgrade).toContain('aria-busy="true"');
    expect(upgrade).not.toContain("Loading categories…</p>");
    expect(upgrade).toContain(">Coming soon</small>");
    expect(app).toContain('" is-empty"');
    expect(fix).toContain(".sg-cat-card.is-empty, .sg-cat-tile.is-empty { opacity: .62; }");
    expect(fix).toContain(".sg-cat-skeleton { min-height: 148px;");
  });
});
