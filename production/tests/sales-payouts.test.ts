import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("Sales + Payouts combined (no Money tab)", () => {
  it("vendor nav has no Money tab; Sales page shows Analytics + Payouts", () => {
    const app = read("src/vendor/App.tsx");
    expect(app).toContain('type Tab = "bookings" | "offers" | "sales" | "business"');
    expect(app).not.toContain('money: "Money"');
    expect(app).not.toContain('tab === "money"');
    expect(app).toContain('{tab === "sales" && <><Analytics /><BookingFeeSales /><Payouts /></>}');
  });
  it("Payouts is concise: 4 figures + ledger, no mumbo-jumbo", () => {
    const app = read("src/vendor/App.tsx");
    for (const needle of ["<h2>Payouts</h2>", "To be paid", "Held ·", "Paid to you",
      "Refunded ·", "Ledger (", "Add payout details in Business"])
      expect(app).toContain(needle);
    for (const gone of ["Money — earnings", "How money moves", "data.purpose",
      "data.flow", "Sales connection:", "never enters Money", "Held safely"])
      expect(app).not.toContain(gone);
  });
  it("Sales page is clean: no intelligence/forecast/recommendations text", () => {
    const extras = read("src/vendor/Extras.tsx");
    expect(extras).toContain("<h2>Sales</h2>");
    for (const gone of ["Sales intelligence", "Forecast next", "<h3>Recommendations</h3>"])
      expect(extras).not.toContain(gone);
    expect(read("src/vendor/Batch2.tsx")).toContain("Payouts CSV");
  });
});
