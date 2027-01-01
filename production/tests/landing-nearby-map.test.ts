import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  clusterNearbyPins, fitNearbyMapView, mapTiles, pinPositionInMap,
} from "../src/shared/location-input";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const app = read("src/customer/App.tsx");
const nearby = read("src/customer/Upgrade.tsx");
const css = read("src/customer/app.css");
const vendor = read("src/vendor/App.tsx");

describe("Nearby list, no landing map (Silver, 1 Jan 2027)", () => {
  it("clusters several deals at one shop into one numbered pin", () => {
    const pin = { lat: 27.716664, lng: 85.311767 };
    const clusters = clusterNearbyPins([
      { id: "a", ...pin }, { id: "b", ...pin },
      { id: "c", lat: pin.lat + 0.0002, lng: pin.lng },
      { id: "d", lat: 27.7041, lng: 85.312 },
    ]);
    expect(clusters).toHaveLength(2);
    expect(clusters[0].items.map((x) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("fits centre and pins inside the frame at area level, capped at 14", () => {
    const centre = { lat: 27.7041, lng: 85.312 }; // New Road
    const pins = [{ lat: 27.716664, lng: 85.311767 }]; // Thamel test pin
    const view = fitNearbyMapView(centre, pins, 16.09, 1100, 420);
    expect(view.zoom).toBeGreaterThanOrEqual(13);
    expect(view.zoom).toBeLessThanOrEqual(14);
    for (const point of [centre, ...pins]) {
      const pos = pinPositionInMap(view, point, 1100, 420)!;
      expect(pos.leftPct).toBeGreaterThanOrEqual(8);
      expect(pos.leftPct).toBeLessThanOrEqual(92);
      expect(pos.topPct).toBeGreaterThanOrEqual(10);
      expect(pos.topPct).toBeLessThanOrEqual(90);
    }
    expect(mapTiles(view, 1100, 420)[0].url).toContain("tile.openstreetmap.org/");
  });

  it("opens at area level for a 5-mile Thamel search, not zoomed out to the valley", () => {
    // Regression (31 Dec live check): fitting every pin spread across
    // Kathmandu into a short wide frame forced zoom 12, pins clustered.
    const centre = { lat: 27.7154, lng: 85.3123 }; // Thamel preset
    const pins = [
      { lat: 27.711, lng: 85.318 },   // Durbar Marg
      { lat: 27.722, lng: 85.322 },   // Lazimpat
      { lat: 27.7025, lng: 85.31 },   // New Road
      { lat: 27.702, lng: 85.315 },   // Bagbazar
      { lat: 27.7, lng: 85.314 },     // Sundhara
      { lat: 27.735, lng: 85.312 },   // Gongabu
      { lat: 27.6915, lng: 85.337 },  // Baneshwor
      { lat: 27.677, lng: 85.313 },   // Jhamsikhel
    ];
    for (const [width, height] of [[1100, 420], [390, 340]] as const) {
      const view = fitNearbyMapView(centre, pins, 8.05, width, height);
      expect(view.zoom).toBeGreaterThanOrEqual(13);
      expect(view.zoom).toBeLessThanOrEqual(15);
      // Search centre stays on the map.
      expect(pinPositionInMap(view, centre, width, height)).not.toBeNull();
    }
  });

  it("never zooms out to country level for a wide radius, and ignores out-of-radius pins", () => {
    const centre = { lat: 27.7154, lng: 85.3123 };
    const wide = fitNearbyMapView(centre, [
      { lat: 27.671, lng: 85.429 },  // Bhaktapur
      { lat: 27.776, lng: 85.363 },  // Budhanilkantha
      { lat: 27.679, lng: 85.277 },  // Kirtipur
    ], 16.09, 1100, 420);
    expect(wide.zoom).toBeGreaterThanOrEqual(12);
    const withOutlier = fitNearbyMapView(centre, [
      { lat: 27.711, lng: 85.318 },
      { lat: 59.33, lng: 18.07 }, // Stockholm — must not drag the view
    ], 8.05, 1100, 420);
    expect(withOutlier.zoom).toBeGreaterThanOrEqual(13);
    expect(Math.abs(withOutlier.lat - centre.lat)).toBeLessThan(0.05);
    expect(Math.abs(withOutlier.lng - centre.lng)).toBeLessThan(0.05);
  });

  it("caps a single-shop search at 15 instead of opening at rooftop level", () => {
    const centre = { lat: 27.7154, lng: 85.3123 };
    const view = fitNearbyMapView(centre, [{ lat: 27.716664, lng: 85.311767 }], 4.83, 390, 340);
    expect(view.zoom).toBe(15);
  });

  it("landing renders NO map at any width; list/controls/pagination stay", () => {
    expect(nearby).not.toContain("OsmMap");
    expect(nearby).not.toContain("sg-nearby-map");
    expect(nearby).not.toContain("sg-map-cluster-list");
    expect(nearby).not.toContain("useSmallScreen");
    expect(css).not.toContain(".sg-nearby-map");
    expect(css).not.toContain(".sg-map-cluster-list");
    expect(nearby).toContain('id="sg-nearby"');
    expect(nearby).toContain('id="sg-nearby-list"');
    expect(nearby).toContain("sg-nearby-controls");
    expect(nearby).toContain("<DealPagination");
    // The only customer map is inside the deal page.
    expect(app).toContain('className="sg-redeem-map"');
    expect(read("src/shared/OsmMap.tsx")).toContain("OpenStreetMap contributors");
  });
});

describe("landing search, footer Nearby and sign-in", () => {
  it("filters live after a short debounce and reports matching count", () => {
    expect(app).toContain("setTimeout(() => setDebouncedSearch(search.trim()), 250)");
    expect(app).toContain("fetchDeals({ search: debouncedSearch");
    expect(app).toContain("Searching live…");
    expect(app).toContain("matching deal");
    expect(app).toContain('if (e.key === "Enter") commitSearch()');
  });

  it("footer Deals near you clears filters so the section is visible", () => {
    expect(app).toContain("const goNearby = () => {");
    expect(app).toContain('setSearch(""); setDebouncedSearch(""); setCategory("all")');
    expect(app).toContain('<button onClick={goNearby}>{t("nearby.title")');
    expect(app).toContain('document.getElementById("sg-nearby")');
  });

  it("Sign in opens sign-in first, signup second", () => {
    expect(app).toContain('useState<"signup" | "login" | "forgot">("login")');
    expect(app.indexOf('onClick={() => setMode("login")}')).toBeLessThan(
      app.indexOf('onClick={() => setMode("signup")}'));
    expect(app).toContain('t("profile.title")');
  });

  it("vendor photo guidance rejects test/unrelated photos", () => {
    expect(vendor).toContain("real, bright, landscape photo of this exact offer");
    expect(vendor).toContain("No stock/test images, unrelated food");
    expect(vendor).toContain("Make the clearest photo the ★ cover");
  });
});
