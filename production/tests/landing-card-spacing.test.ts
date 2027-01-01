import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("landing You may like cards", () => {
  it("keeps Grab deal inside the recommended rail on desktop and mobile", () => {
    const app = read("src/customer/App.tsx");
    const css = read("src/customer/app.css");
    expect(app).toContain('ariaLabel="Recommended deals"');
    expect(app).toContain('className="sg-recommended-item"');
    expect(app).toContain('className="sg-deal-reason"');
    expect(css).toContain(".sg-recommended-item {");
    expect(css).toContain(".sg-deal-rail .sg-recommended-item .sg-deal-card {");
    expect(css).toContain("height: auto; flex: 1 1 auto; min-height: 0;");
    expect(css).toContain(".sg-deal-rail { padding-bottom: 22px; }");
    expect(css).toMatch(/@media \(max-width: 760px\) \{[\s\S]*\.sg-deal-rail \{ padding: 8px 2px 24px; \}/);
  });

  it("listing cards keep the % OFF badge and prices, without the deposit sentence", () => {
    const card = read("src/customer/DealCard.tsx");
    expect(card).toContain("sg-off-badge");
    expect(card).toContain("% OFF");
    expect(card).toContain("customerPricePaisa(deal)");
    expect(card).toContain("formatNpr(deal.normalPricePaisa)");
    expect(card).not.toContain("off the normal price");
    expect(card).not.toContain("Book with a");
    expect(card).not.toContain("sg-deal-fee");
    expect(card).not.toContain("Deposit to book");
  });

  it("deal page still explains the deposit and venue amount", () => {
    const app = read("src/customer/App.tsx");
    expect(app).toContain("Pay a ${formatNpr(deal.bookingFeePaisa ?? 0)} deposit to SaveGara to secure the booking.");
    expect(app).toContain("Pay ${formatNpr(deal.dealPricePaisa)} at the venue.");
  });
});
