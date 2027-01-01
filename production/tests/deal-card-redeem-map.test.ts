import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("Deal card CTA cleanup + Where to redeem map (28 Dec 2026, Silver)", () => {
  it("listing card: Grab deal is the only CTA, no Directions", () => {
    const card = read("src/customer/DealCard.tsx");
    expect(card).toContain('className="sg-btn-grab"');
    expect(card).toContain("Grab deal");
    expect(card).not.toContain("Directions ↗");
    expect(card).not.toContain("directionsUrl");
    expect(card).not.toContain("sg-deal-card-actions");
    const upgrade = read("src/customer/Upgrade.tsx");
    expect(upgrade).not.toContain("directionsUrl=");
  });

  it("no 'You save' wording on card, featured listing or buy box", () => {
    for (const f of ["src/customer/DealCard.tsx", "src/customer/App.tsx"]) {
      const src = read(f).replace(/no "You save"/, "");
      expect(src).not.toContain("You save");
    }
  });

  it("title and photo are clickable; save heart has no round background", () => {
    const card = read("src/customer/DealCard.tsx");
    expect(card).toContain('className="sg-deal-title" onClick={onOpen}');
    expect(card).toContain('className="sg-deal-media-open" onClick={onOpen}');
    const css = read("src/customer/app.css");
    const tail = css.slice(css.indexOf("deal card CTA cleanup"));
    expect(tail).toContain(".sg-save-btn { background: transparent; border: 0; box-shadow: none; border-radius: 0;");
    expect(tail).toContain(".sg-deal-title:hover");
    // Featured listing title/photo clickable too
    const app = read("src/customer/App.tsx");
    expect(app).toContain('className="sg-deal-title" onClick={() => void openDeal(featured)}');
  });

  it("deal page shows Where to redeem with a real map + geo-fixed pin", () => {
    const app = read("src/customer/App.tsx");
    expect(app).toContain("function WhereToRedeem");
    expect(app).toContain("<WhereToRedeem deal={deal} />");
    expect(app).toContain('<h3>{t("deal.whereRedeem")}</h3>');
    expect(app).toContain("initialView={{ lat: lat!, lng: lng!, zoom: 16 }}");
    expect(app).toContain('className: "sg-redeem-pin"');
    expect(app).toContain('t("deal.getDirections")');
    expect(read("src/shared/OsmMap.tsx")).toContain("OpenStreetMap contributors");
    expect(app).not.toContain("Where &amp; when");
    // No pin = honest note, never a fake map; outside-Nepal pin too
    expect(app).toContain("Map pin not set by the vendor yet");
    expect(app).toContain("!isOutsideNepalPin(rawLat, rawLng)");
    // Branch picker switches map/address/directions together, remounting
    // the map at the selected branch pin.
    expect(app).toContain("sg-redeem-branch-picker");
    expect(app).toContain("branch?.latitude");
    expect(app).toContain('key={`${deal.id}-${branch?.id ?? "main"}-${lat},${lng}`}');
    // Directions go to the selected branch pin.
    expect(app).toContain("destination=${lat},${lng}");
    const css = read("src/customer/app.css");
    expect(css).toContain(".sg-redeem-map {");
    expect(css).toContain(".sg-redeem-pin {");
  });
});
