import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  clusterNearbyPins, fitNearbyMapView, osmEmbedUrl, pinPositionInMap,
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

  it("fits centre and pins inside the frame without street-level zoom for 10 miles", () => {
    const centre = { lat: 27.7041, lng: 85.312 }; // New Road
    const pins = [{ lat: 27.716664, lng: 85.311767 }]; // Thamel test pin
    const view = fitNearbyMapView(centre, pins, 16.09, 1100, 320);
    expect(view.zoom).toBeLessThanOrEqual(13);
    for (const point of [centre, ...pins]) {
      const pos = pinPositionInMap(view, point, 1100, 320)!;
      expect(pos.leftPct).toBeGreaterThanOrEqual(6);
      expect(pos.leftPct).toBeLessThanOrEqual(94);
      expect(pos.topPct).toBeGreaterThanOrEqual(10);
      expect(pos.topPct).toBeLessThanOrEqual(90);
    }
    expect(osmEmbedUrl(view, 1100, 320)).toContain("openstreetmap.org/export/embed.html?bbox=");
  });

  it("renders a real OSM frame with attribution, not the empty schematic", () => {
    expect(nearby).toContain("osmEmbedUrl(mapView");
    expect(nearby).toContain("OpenStreetMap contributors");
    expect(nearby).toContain("is-cluster");
    expect(nearby).toContain("Deals at this pin");
    expect(nearby).not.toContain("Schematic pin map");
    expect(css).toContain(".sg-nearby-map iframe");
    expect(css).toContain("min-width: 44px; min-height: 44px");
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
    expect(app).toContain("<button onClick={goNearby}>Deals near you</button>");
    expect(app).toContain('document.getElementById("sg-nearby")');
  });

  it("Sign in opens sign-in first, signup second", () => {
    expect(app).toContain('useState<"signup" | "login" | "forgot">("login")');
    expect(app.indexOf('onClick={() => setMode("login")}')).toBeLessThan(
      app.indexOf('onClick={() => setMode("signup")}'));
    expect(app).toContain("Sign in to grab deals");
  });

  it("vendor photo guidance rejects test/unrelated photos", () => {
    expect(vendor).toContain("real, bright, landscape photo of this exact offer");
    expect(vendor).toContain("No stock/test images, unrelated food");
    expect(vendor).toContain("Make the clearest photo the ★ cover");
  });
});
