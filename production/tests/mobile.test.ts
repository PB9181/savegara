import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/customer/app.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/customer/App.tsx", import.meta.url), "utf8");
const mobile = css.slice(css.indexOf("mobile UI system"));

describe("mobile UI system", () => {
  it("one gutter and calm header/hero on mobile", () => {
    expect(mobile).toContain("--sg-mobile-gutter: 16px");
    expect(mobile).toMatch(/\.sg-utility-bar \{ display: none; \}/);
    expect(mobile).toMatch(/\.sg-hero-visual \{ display: none; \}/);
    expect(mobile).toMatch(/\.sg-trust-chips \{ display: none; \}/);
    expect(mobile).toMatch(/\.sg-hero h1 \{ font-size: 28px/);
  });
  it("section heads never wrap and rails are touch-first", () => {
    expect(mobile).toMatch(/\.sg-section-head \{ flex-wrap: nowrap/);
    expect(mobile).toMatch(/\.sg-rail-wrap \{ padding-inline: 0/);
    expect(mobile).toMatch(/\.sg-rail-arrow \{ display: none; \}/);
    expect(mobile).toMatch(/\.sg-chip \{ min-height: 44px/);
  });
  it("filters collapse behind a toggle on mobile, open on desktop", () => {
    expect(css).toMatch(/\.sg-filter-toggle \{ display: none; \}/);
    expect(mobile).toMatch(/\.sg-filter-grid \{ display: none; \}/);
    expect(mobile).toMatch(/\.sg-filter-grid\.is-open \{ display: grid/);
    expect(app).toContain("sg-filter-toggle");
    expect(app).toContain("aria-expanded={filtersOpen}");
  });
  it("cards, collections and panels share compact mobile structure", () => {
    expect(mobile).toMatch(/\.sg-collections \{ grid-template-columns: 1fr 1fr/);
    expect(mobile).toMatch(/\.sg-save-btn \{ width: 44px; height: 44px/);
    expect(mobile).toMatch(/\.sg-btn-grab \{ min-height: 44px/);
    expect(mobile).toMatch(/\.sg-panel \{ padding: 18px 16px/);
  });
  it("detail sheet, FAQ, footer and bottom nav are aligned and touch-sized", () => {
    expect(app).toContain('<details className="sg-about" open>');
    expect(mobile).toMatch(/\.sg-faqs summary \{ display: flex; align-items: center; min-height: 48px/);
    expect(mobile).toMatch(/\.sg-footer-grid \{ grid-template-columns: 1fr 1fr/);
    expect(mobile).toMatch(/\.sg-bottom-nav \{ left: 0; right: 0; transform: none; width: 100%/);
    expect(mobile).toMatch(/\.sg-bottom-nav button \{ flex: 1; min-height: 54px/);
    expect(mobile).toContain("env(safe-area-inset-bottom)");
  });
  it("visible-fix: mobile entry row, icon Ask, obvious filters, image shape", () => {
    expect(app).toContain("sg-mobile-links");
    expect(app).toContain("Rewards &amp; Plus</button>");
    expect(app).toContain("Sell on SaveGara</button>");
    expect(app).toContain('placeholder="Search spa, food, dental…"');
    expect(app).toContain("Show filters");
    expect(app).toContain('aria-controls="sg-filters"');
    expect(app).toContain("width={640} height={480}");
    expect(app).toContain("!selected && <AskSaveGara");
    expect(mobile).toMatch(/\.sg-chat-fab \{ width: 54px; height: 54px/);
    expect(mobile).toMatch(/\.sg-chat-label \{ display: none; \}/);
    expect(mobile).toMatch(/\.sg-filter-toggle \{ border: 1\.5px solid var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-mobile-links \{ display: none; \}/);
  });
});
