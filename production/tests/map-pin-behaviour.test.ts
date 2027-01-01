import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  NEPAL_MAP_BOUNDS, clampMapViewToNepal, isMapDragGesture, mapBbox, mapTiles,
  panMapView, pinPixelPosition, pointFromMapClick, zoomMapAtPoint,
} from "../src/shared/location-input";
import { isOutsideNepalPin } from "../src/shared/address";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const THAMEL = { lat: 27.7154, lng: 85.3123, zoom: 15 };

describe("real map behaviour (Silver, 1 Jan 2027: pin floats / can be taken abroad)", () => {
  it("drag pans live and the pin stays fixed to its coordinate", () => {
    const pin = { lat: 27.716664, lng: 85.311767 };
    const before = pinPixelPosition(THAMEL, pin, 1000, 420);
    const panned = panMapView(THAMEL, 120, -40, 1000, 420); // drag right/up
    const after = pinPixelPosition(panned, pin, 1000, 420);
    // Pin moves WITH the map by exactly the drag distance…
    expect(after.x - before.x).toBeCloseTo(120, 0);
    expect(after.y - before.y).toBeCloseTo(-40, 0);
    // …and the coordinate under the pin's new pixel is still the pin.
    const under = pointFromMapClick(panned, 1000, 420, after.x, after.y);
    expect(under.lat).toBeCloseTo(pin.lat, 5);
    expect(under.lng).toBeCloseTo(pin.lng, 5);
  });

  it("zoom keeps the point under the cursor in place; pin coordinate unchanged", () => {
    const pin = { lat: 27.716664, lng: 85.311767 };
    const zoomed = zoomMapAtPoint(THAMEL, 1000, 420, 700, 150, 17);
    const anchorBefore = pointFromMapClick(THAMEL, 1000, 420, 700, 150);
    const anchorAfter = pointFromMapClick(zoomed, 1000, 420, 700, 150);
    expect(anchorAfter.lat).toBeCloseTo(anchorBefore.lat, 4);
    expect(anchorAfter.lng).toBeCloseTo(anchorBefore.lng, 4);
    const pos = pinPixelPosition(zoomed, pin, 1000, 420);
    const under = pointFromMapClick(zoomed, 1000, 420, pos.x, pos.y);
    expect(under.lat).toBeCloseTo(pin.lat, 5);
    expect(under.lng).toBeCloseTo(pin.lng, 5);
  });

  it("map cannot be dragged or zoomed out to another country", () => {
    // Huge drags in every direction from Kathmandu, repeated.
    let view = { ...THAMEL };
    for (let i = 0; i < 20; i++) view = panMapView(view, -5000, -5000, 1000, 420);
    let bbox = mapBbox(view, 1000, 420);
    expect(bbox.east).toBeLessThanOrEqual(NEPAL_MAP_BOUNDS.east + 0.01);
    expect(bbox.north).toBeLessThanOrEqual(NEPAL_MAP_BOUNDS.north + 0.01);
    for (let i = 0; i < 40; i++) view = panMapView(view, 5000, 5000, 1000, 420);
    bbox = mapBbox(view, 1000, 420);
    expect(bbox.west).toBeGreaterThanOrEqual(NEPAL_MAP_BOUNDS.west - 0.01);
    expect(bbox.south).toBeGreaterThanOrEqual(NEPAL_MAP_BOUNDS.south - 0.01);
    // Zooming far out stops at Nepal level, centred on Nepal.
    const out = zoomMapAtPoint(THAMEL, 1000, 420, 500, 210, 2);
    expect(out.zoom).toBe(8);
    expect(isOutsideNepalPin(out.lat, out.lng)).toBe(false);
    // A view handed in from abroad (old saved pin) is clamped into Nepal.
    const clamped = clampMapViewToNepal({ lat: 59.33, lng: 18.07, zoom: 13 }, 800, 420);
    expect(isOutsideNepalPin(clamped.lat, clamped.lng)).toBe(false);
  });

  it("click vs drag: a moved press is a drag, never a pin drop", () => {
    expect(isMapDragGesture(2, 2)).toBe(false);
    expect(isMapDragGesture(6, 0)).toBe(false);
    expect(isMapDragGesture(7, 0)).toBe(true);
    expect(isMapDragGesture(200, 120)).toBe(true);
    const osm = read("src/shared/OsmMap.tsx");
    expect(osm).toContain("g.moved");
    expect(osm).toContain("a drag release never drops the pin");
    expect(osm).toContain("setPointerCapture");
    expect(osm).toContain('addEventListener("wheel"');
  });

  it("tiles cover the frame from OSM, no iframe embed anywhere", () => {
    const tiles = mapTiles(THAMEL, 1000, 420);
    expect(tiles.length).toBeGreaterThan(6);
    expect(tiles.every((t) => t.url.startsWith("https://tile.openstreetmap.org/15/"))).toBe(true);
    for (const file of ["src/vendor/PinPicker.tsx", "src/customer/App.tsx"]) {
      const src = read(file);
      expect(src).not.toContain("osmEmbedUrl");
      expect(src).not.toContain("export/embed.html");
      expect(src).toContain("OsmMap");
    }
    // Landing page has no map at all (Silver, 1 Jan 2027).
    expect(read("src/customer/Upgrade.tsx")).not.toContain("OsmMap");
  });

  it("pin picker: click drops pin in Nepal only, plain message outside", () => {
    const picker = read("src/vendor/PinPicker.tsx");
    expect(picker).toContain("Pin must be in Nepal");
    expect(picker).toContain("onMapClick={dropPin}");
    expect(picker).toContain("The pin stays where you drop it, inside Nepal");
    // Server still rejects outside-Nepal pins on save.
    const server = read("src/server/app.ts");
    expect(server).toContain("isOutsideNepalPin(lat, lng)");
    expect(server).toContain("outside Nepal");
  });

  it("deal-page map is read-only, no pin-drop; vendor picker keeps its map", () => {
    const app = read("src/customer/App.tsx");
    expect(app).not.toContain("onMapClick");
    expect(read("src/vendor/PinPicker.tsx")).toContain("<OsmMap");
    expect(app).toContain("the pin stays on the shop");
    const css = read("src/customer/app.css");
    expect(css).not.toContain(".sg-redeem-pin { position: absolute; left: 50%");
  });
});
