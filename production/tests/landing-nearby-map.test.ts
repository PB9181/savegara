import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  clusterNearbyPins, fitNearbyMapView, focusMapOnPin, osmEmbedUrl, panMapView, pinPositionInMap, zoomMapView,
} from "../src/shared/location-input";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const app = read("src/customer/App.tsx");
const nearby = read("src/customer/Upgrade.tsx");
const css = read("src/customer/app.css");
const vendor = read("src/vendor/App.tsx");

describe("Nearby real map", () => {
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
    expect(osmEmbedUrl(view, 1100, 420)).toContain("openstreetmap.org/export/embed.html?bbox=");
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
    expect(css).toContain(".sg-nearby-map { position: relative; height: 420px");
  });

  it("renders a real OSM frame with attribution, not the empty schematic", () => {
    expect(nearby).toContain("osmEmbedUrl(mapView");
    expect(nearby).toContain("OpenStreetMap contributors");
    expect(nearby).toContain("is-cluster");
    expect(nearby).toContain("Deals at this pin");
    expect(nearby).toContain("result.pins");
    expect(nearby).toContain("sg-nearby-map-note");
    expect(nearby).toContain("deals shown");
    expect(css).not.toContain(".sg-nearby-map small { position: absolute");
    expect(nearby).not.toContain("Schematic pin map");
    expect(css).toContain(".sg-nearby-map iframe");
    expect(css).toContain("min-width: 44px; min-height: 44px");
  });

  it("pans only after press-and-drag, keeps zoom on the buttons, and leaves Search active", () => {
    expect(css).toContain(".sg-nearby-map iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0;\n  pointer-events: none; }");
    expect(css).toContain(".sg-nearby-map-shield");
    expect(css).toContain("touch-action: pan-y");
    expect(nearby).toContain("sg-nearby-map-shield");
    expect(nearby).toContain('aria-label="Zoom in"');
    expect(nearby).toContain('aria-label="Zoom out"');
    expect(nearby).toContain("zoomMapView(mapView, delta)");
    expect(nearby).toContain("panMapView(view, dx, dy)");
    expect(nearby).toContain("onPointerDown={onMapPointerDown}");
    expect(nearby).toContain("onPointerMove={onMapPointerMove}");
    expect(nearby).toContain('t("nearby.searchArea")');
    expect(nearby).toContain("setMapZoom(null); setMapPan(null)");
    expect(nearby).toContain("drag to look around");
    expect(nearby).not.toContain("onWheel");
    expect(nearby).toContain("e.touches.length > 1 || panDrag.current?.panning");
  });

  it("pans without changing zoom so pins stay on the same map math", () => {
    const view = { lat: 27.7154, lng: 85.3123, zoom: 14 };
    const pin = { lat: 27.716664, lng: 85.311767 };
    const panned = panMapView(view, 80, 0);
    expect(panned.zoom).toBe(14);
    expect(panned.lng).not.toBe(view.lng);
    const before = pinPositionInMap(view, pin, 1100, 420)!;
    const after = pinPositionInMap(panned, pin, 1100, 420)!;
    expect(after.leftPct).not.toBe(before.leftPct);
    expect(pinPositionInMap(panned, pin, 1100, 420)).toEqual(after);
    expect(osmEmbedUrl(panned, 1100, 420)).not.toBe(osmEmbedUrl(view, 1100, 420));
  });

  it("zooms around the same centre so a pin stays on the same map math", () => {
    const view = { lat: 27.7154, lng: 85.3123, zoom: 14 };
    const pin = { lat: 27.716664, lng: 85.311767 };
    const zoomedIn = zoomMapView(view, 1);
    const zoomedOut = zoomMapView(view, -1);
    expect(zoomedIn).toEqual({ lat: view.lat, lng: view.lng, zoom: 15 });
    expect(zoomedOut).toEqual({ lat: view.lat, lng: view.lng, zoom: 13 });
    expect(zoomMapView({ ...view, zoom: 18 }, 1).zoom).toBe(19);
    expect(zoomMapView({ ...view, zoom: 19 }, 1).zoom).toBe(19);
    expect(zoomMapView({ ...view, zoom: 11 }, -1).zoom).toBe(11);
    const before = pinPositionInMap(view, pin, 1100, 420)!;
    const after = pinPositionInMap(zoomedIn, pin, 1100, 420)!;
    expect(before).not.toEqual(after);
    expect(pinPositionInMap(zoomedIn, pin, 1100, 420)).toEqual(after);
    expect(osmEmbedUrl(zoomedIn, 1100, 420)).not.toBe(osmEmbedUrl(view, 1100, 420));
  });

  it("focuses a tapped pin on a close street view and keeps a closer zoom", () => {
    const pin = { lat: 27.716664, lng: 85.311767 };
    const focused = focusMapOnPin(pin, 14);
    expect(focused).toEqual({ lat: pin.lat, lng: pin.lng, zoom: 17 });
    expect(focusMapOnPin(pin, 19).zoom).toBe(19);
    const pos = pinPositionInMap(focused, pin, 1100, 420)!;
    expect(pos.leftPct).toBeCloseTo(50, 5);
    expect(pos.topPct).toBeCloseTo(50, 5);
    expect(nearby).toContain("focusMapOnPin(pin, currentZoom)");
    expect(nearby).toContain("Open deal");
    expect(nearby).toContain("tap a pin to see the address");
    expect(nearby).not.toContain(": void openPinnedDeal(first.dealId)");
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
