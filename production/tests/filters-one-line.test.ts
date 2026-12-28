import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("Filters in one line on desktop (28 Dec 2026, Silver)", () => {
  it("rating is in the top row, before Bookable slots; no NPR on Max price", () => {
    const app = read("src/customer/App.tsx");
    expect(app).not.toContain("Max price NPR");
    expect(app).toContain('className="sg-filter-price">{t("filters.maxPrice")}<');
    expect(app).toContain('className="sg-filter-discount">{t("filters.minDiscount")}<');
    const order = ["sg-filter-area", "sg-filter-price", "sg-filter-discount",
      "sg-filter-payment", "sg-filter-ending", "sg-filter-rating",
      "sg-filter-bookable", "sg-filter-clear"];
    const positions = order.map((c) => app.indexOf(c));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    // Compact Clear keeps its full accessible name.
    expect(app).toContain('aria-label="Clear all filters"');
  });

  it("desktop filter bar never wraps; price/discount are text-width", () => {
    const css = read("src/customer/app.css");
    const tail = css.slice(css.indexOf("Filters in one line on desktop"));
    expect(tail).toContain("@media (min-width: 961px)");
    expect(tail).toContain(".sg-filter-grid { display: flex; flex-wrap: nowrap;");
    expect(tail).toContain(".sg-filter-price { flex: 0 0 78px; }");
    expect(tail).toContain(".sg-filter-discount { flex: 0 0 98px; }");
    // Payment / Ending resized down so rating fits in the same line.
    expect(tail).toContain(".sg-filter-payment { flex: 0 1 140px; min-width: 112px; }");
    expect(tail).toContain(".sg-filter-ending { flex: 0 1 118px; min-width: 102px; }");
    expect(tail).toContain(".sg-filter-rating { flex: 0 1 124px; min-width: 110px; }");
    expect(tail).toContain("white-space: nowrap");
  });
});
