import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/customer/app.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/customer/App.tsx", import.meta.url), "utf8");
const upgrade = readFileSync(new URL("../src/customer/Upgrade.tsx", import.meta.url), "utf8");
const dealCard = readFileSync(new URL("../src/customer/DealCard.tsx", import.meta.url), "utf8");
const extras = readFileSync(new URL("../src/customer/Extras.tsx", import.meta.url), "utf8");
const rewardsFx = readFileSync(new URL("../src/customer/RewardsFx.tsx", import.meta.url), "utf8");
const declutter = css.slice(css.indexOf("mobile declutter pass"));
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
    expect(app).toContain('⭐ {t("nav.rewards")}</button>');
    expect(app).toContain('🏪 {t("nav.sell")}</button>');
    expect(app).toContain('placeholder={t("hero.searchPlaceholder")}');
    expect(app).toContain("Show filters");
    expect(app).toContain('aria-controls="sg-filters"');
    expect(dealCard).toContain("width={640} height={480}");
    expect(app).toContain("!selected && <AskSaveGara");
    expect(mobile).toMatch(/\.sg-chat-fab \{ width: 54px; height: 54px/);
    expect(mobile).toMatch(/\.sg-chat-label \{ display: none; \}/);
    expect(mobile).toMatch(/\.sg-filter-toggle \{ border: 1\.5px solid var\(--sg-brand\)/);
    expect(css).toMatch(/\.sg-mobile-links \{ display: none; \}/);
  });
  it("declutter: punch line, sections removed on mobile only, Plus button-only", () => {
    expect(app).toContain('t("hero.punch")');
    expect(app).not.toContain("We're onboarding Kathmandu Valley vendors now");
    expect(declutter).toMatch(/\.sg-hero-visual \{ display: none; \}/);
    expect(declutter).toMatch(/\.sg-why \{ display: none; \}/);
    expect(declutter).toMatch(/\.sg-footer-alerts-col \{ display: none; \}/);
    expect(declutter).toMatch(/\.sg-plus-band h2, \.sg-plus-band p \{ display: none; \}/);
    expect(declutter).toMatch(/\.sg-deals-sub > span \{ display: none; \}/);
    expect(declutter).toMatch(/\.sg-collections \{ grid-template-columns: 1fr 1fr/);
    expect(declutter).toMatch(/\.sg-collection \{ min-height: 76px/);
    expect(declutter).toMatch(/\.sg-collection span \{ display: none; \}/);
    // Community spotted deals is removed from Home on every screen:
    // App neither imports nor mounts it, so it cannot render or fetch.
    // The component/backend stay available for a future deliberate return.
    expect(app).not.toContain("<Community");
    expect(app).not.toMatch(/import \{[^}]*\bCommunity\b[^}]*\} from "\.\/Extras"/);
    expect(css).not.toContain(".sg-community");
    expect(extras).toContain('className="sg-panel sg-community"');
    // Why/Never-miss removal remains inside the mobile media query.
    expect(declutter.indexOf("@media (max-width: 760px)"))
      .toBeLessThan(declutter.indexOf(".sg-why { display: none; }"));
    expect(rewardsFx).toContain('className="sg-panel sg-why"');
    expect(app).toContain('className="sg-footer-alerts-col"');
    // Plus details still inside the Rewards page the button opens.
    expect(app).toContain("sg-plus-perks");
    expect(app).toContain("Show-&amp;-save card");
  });
  it("nearby: radius/area/GPS changes auto-detect with a clear status line", () => {
    expect(upgrade).toContain("}, [radiusState, preset, coords, showUnlocated, nearbyPage, unlocatedPage, dealPageSize]);");
    expect(upgrade).toContain("Checking deals inside your radius…");
    expect(upgrade).toContain("sg-nearby-status");
    expect(upgrade).toContain("within ${r}");
    expect(upgrade).toContain("No deals with a map pin within");
    expect(upgrade).toContain("not radius-checked");
  });
});
