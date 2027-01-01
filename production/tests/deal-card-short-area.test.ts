import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatNepalAddress, shortAreaLabel } from "../src/shared/address";

const card = readFileSync(new URL("../src/customer/DealCard.tsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/customer/App.tsx", import.meta.url), "utf8");

// Silver, 30 Dec 2026: landing/listed deal cards must not show
// "📍 Kathmandu Valley · 7MV7P886+MP" or the full address
// "📍 Kumaripati, Kumaripati, Ward 5, Lalitpur Metropolitan City,
//  Kathmandu Valley, near near Kumaripati chowk · 7MV7M8F9+6J".
// Cards show the short area only; the full address is on the deal page.
describe("listing cards show short area only, no Plus Code/full address", () => {
  it("short label is just the area for the Kumaripati example", () => {
    expect(shortAreaLabel({
      area: "Kumaripati", tole: "Kumaripati", ward: "5",
      municipality: "Lalitpur Metropolitan City", city: "Kathmandu Valley",
      landmark: "near Kumaripati chowk", plusCode: "7MV7M8F9+6J",
    })).toBe("Kumaripati");
  });

  it("no area = no pin label, never generic Kathmandu Valley or a Plus Code", () => {
    expect(shortAreaLabel({ city: "Kathmandu Valley", plusCode: "7MV7P886+MP" })).toBe("");
    expect(shortAreaLabel({})).toBe("");
    expect(shortAreaLabel({ area: "7MV7P886+MP" })).toBe("");
  });

  it("falls back to tole, then a real city; strips address junk", () => {
    expect(shortAreaLabel({ tole: "Thamel", city: "Kathmandu Valley" })).toBe("Thamel");
    expect(shortAreaLabel({ city: "Pokhara" })).toBe("Pokhara");
    expect(shortAreaLabel({ area: "Baneshwor, Ward 10 · 7MV7M8RP+JQ" })).toBe("Baneshwor");
  });

  it("DealCard never renders the formatted full address or Plus Code", () => {
    expect(card).toContain("shortAreaLabel");
    expect(card).not.toContain("address?.formatted");
    expect(card).not.toContain("plusCode");
  });

  it("featured landing deal uses the same short-area rule", () => {
    expect(app).toMatch(/sg-featured-body[\s\S]*?shortAreaLabel/);
  });

  it("full address stays on the deal/product page (Where to redeem)", () => {
    expect(app).toContain("deal.address?.formatted");
    expect(app).toContain("Plus Code {plusCode}"); // branch-aware, deal page only
  });

  it("full address no longer duplicates parts or says 'near near'", () => {
    const full = formatNepalAddress({
      area: "Kumaripati", tole: "Kumaripati", ward: "5",
      municipality: "Lalitpur Metropolitan City", city: "Kathmandu Valley",
      landmark: "near Kumaripati chowk", plusCode: "7MV7M8F9+6J",
    });
    expect(full).toBe(
      "Kumaripati, Ward 5, Lalitpur Metropolitan City, Kathmandu Valley, near Kumaripati chowk · 7MV7M8F9+6J");
    expect(full).not.toContain("near near");
  });
});
