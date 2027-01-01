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

  it("deal page shows Where to redeem with a real map + centred pin", () => {
    const app = read("src/customer/App.tsx");
    expect(app).toContain("function WhereToRedeem");
    expect(app).toContain("<WhereToRedeem deal={deal} />");
    expect(app).toContain('<h3>{t("deal.whereRedeem")}</h3>');
    expect(app).toContain("osmEmbedUrl(view, mapSize.width, mapSize.height)");
    expect(app).toContain("pinPositionInMap(view, shop, mapSize.width, mapSize.height)");
    expect(app).toContain('className="sg-redeem-pin"');
    expect(app).toContain('t("deal.getDirections")');
    expect(app).toContain("OpenStreetMap contributors");
    expect(app).not.toContain("Where &amp; when");
    // No pin = honest note, never a fake map
    expect(app).toContain("Map pin not set by the vendor yet");
    const css = read("src/customer/app.css");
    expect(css).toContain(".sg-redeem-map {");
    expect(css).toContain(".sg-redeem-pin {");
  });

  it("deal map ignores hover, wheel, and pinch, and pans only after press-and-drag", () => {
    const app = read("src/customer/App.tsx");
    const css = read("src/customer/app.css");
    expect(css).toContain(".sg-redeem-map iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0;\n  pointer-events: none; }");
    expect(css).toContain(".sg-redeem-map-shield");
    expect(css).toContain(".sg-redeem-map { position: relative; height: 300px; border-radius: 16px; overflow: hidden;\n  border: 1px solid var(--sg-border, #E3DEF0); background: #EEF3F0;\n  touch-action: pan-y; cursor: grab; }");
    expect(app).toContain('aria-label="Zoom in"');
    expect(app).toContain('aria-label="Zoom out"');
    expect(app).toContain("zoomMapView(current, delta)");
    expect(app).toContain("panMapView(current, dx, dy)");
    expect(app).toContain("onPointerDown={onMapPointerDown}");
    expect(app).toContain("onPointerMove={onMapPointerMove}");
    expect(app).toContain("e.touches.length > 1 || panDrag.current?.panning");
    expect(app).not.toContain("onWheel");
  });

  it("pin tap focuses the shop address, and zoom can reach street level", () => {
    const app = read("src/customer/App.tsx");
    const location = read("src/shared/location-input.ts");
    expect(app).toContain("focusMapOnPin(shop, current.zoom)");
    expect(app).toContain('className="sg-redeem-pin"');
    expect(app).toContain("onClick={focusShop}");
    expect(location).toContain("NEARBY_MAP_ZOOM_MAX = 19");
    expect(location).toContain("MAP_PIN_FOCUS_ZOOM = 17");
  });
});
