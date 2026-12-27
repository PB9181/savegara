import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stableCategoryOrder } from "../src/shared/interface";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const css = read("src/customer/app.css");
const app = read("src/customer/App.tsx");
const upgrade = read("src/customer/Upgrade.tsx");

describe("premium check fixes", () => {
  it("category order is deterministic regardless of DB sort_order", () => {
    const canonical = ["all", "dental", "health", "food", "spa", "travel"];
    const shuffled = [
      { slug: "spa", sortOrder: 0, name: "Spa" },
      { slug: "travel", sortOrder: 0, name: "Travel" },
      { slug: "dental", sortOrder: 99, name: "Dental" },
      { slug: "custom-b", sortOrder: 5, name: "B" },
      { slug: "custom-a", sortOrder: 5, name: "A" },
    ];
    expect(stableCategoryOrder(shuffled, canonical).map((c) => c.slug))
      .toEqual(["dental", "spa", "travel", "custom-a", "custom-b"]);
    expect(shuffled[0].slug).toBe("spa"); // input not mutated
    expect(app).toContain("stableCategoryOrder(apiCats");
    expect(upgrade).toContain("stableCategoryOrder(tree");
    expect(app).not.toContain("scrollIntoView({ inline: \"center\"");
  });

  it("View All Deals is a dedicated page with no self-loop", () => {
    expect(app).toContain('className="sg-deals-head"');
    expect(app).toContain('{tab === "home" && (<>\n          <section className="sg-hero">');
    expect(app).toContain('{tab === "home" && (\n              <button type="button" className="sg-view-all"');
    // How/Plus/landing sections are home-only, deals page stays focused
    expect(app).toContain('{tab === "home" && (<>\n          <Reveal><section className="sg-panel">');
  });

  it("carousel arrows use reserved gutters and small steps", () => {
    expect(css).toContain(".sg-rail-wrap { padding-inline: 52px; }");
    expect(css).toContain(".sg-rail-arrow.left { left: 0; }");
    expect(app).not.toContain("clientWidth * 0.7");
    expect(app).toContain("railTargetOffset({");
  });

  it("hero cannot clip and palette stays indigo/lavender-white/lavender", () => {
    expect(css).toContain("translateY(5px)");
    expect(css).not.toContain("translateY(-8px)");
    expect(css).toMatch(/\.sg-hero h1 \.sg-hero-accent \{ color: #FFFFFF/);
    expect(css).toContain("text-decoration-color: var(--sg-lavender)"); // lavender underline (later layer wins)
    // collections are white cards now, not four saturated blocks
    expect(css).toMatch(/\.sg-collection\.c1 \{ background: #fff; border-top-color: var\(--sg-lavender\); \}/);
    expect(css).toMatch(/\.sg-collection\.c3 \{ background: #fff; border-top-color: var\(--sg-teal\); \}/);
  });

  it("filter controls cannot overlap and checkbox aligns", () => {
    expect(css).toContain(".sg-filter-grid label { min-width: 0; }");
    expect(css).toMatch(/\.sg-filter-grid input, \.sg-filter-grid select \{\n  width: 100%; min-width: 0; min-height: 46px; font-size: 16px; \}/);
    expect(css).toContain("accent-color: var(--sg-brand)");
  });

  it("pale category icons get a darker tile and shadow", () => {
    expect(css).toContain(".sg-cat-tile .sg-cat-icon { background: #ECE8F6;");
    expect(css).toContain(".sg-cat-card .sg-cat-icon");
    expect(css).toContain("drop-shadow(0 1px 1px rgba(68,59,120,.45))");
  });

  it("low-inventory copy is honest", () => {
    expect(app).toContain("Real deals near you — grab, show your code, save.");
    expect(app).not.toContain("Tables worth booking tonight");
    expect(app).not.toContain("slots dropping in real time");
    expect(app).not.toContain("today only</span>");
  });

  it("View All is a 44px tap target; mobile safeguards exist", () => {
    expect(css).toMatch(/\.sg-view-all \{ min-height: 44px;/);
    expect(css).toContain(".sg-header-links .sg-vendor-cta { display: none; }");
    expect(css).toContain(".sg-filter-grid { grid-template-columns: 1fr 1fr;");
    expect(css).toContain(".sg-chat-fab { right: 12px; bottom: 96px;");
    expect(css).toContain(".sg-deal-grid .sg-deal-card { max-width: 380px;");
  });
});
