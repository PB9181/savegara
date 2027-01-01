import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite available Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";
import { encodePlusCode } from "../src/shared/address";
import {
  decodePlusCode, isGoogleShortMapLink, mapBbox, nominatimSearchUrl,
  mapTiles, panMapView, parseLocationInput, parseNominatimResults,
  pinPositionInMap, pointFromMapClick, recoverShortPlusCode,
  searchVendorMapPlaces,
} from "../src/shared/location-input";

function makeD1() {
  const db = new DatabaseSync(":memory:");
  const root = join(process.cwd(), "database");
  db.exec(readFileSync(join(root, "schema.sql"), "utf8"));
  db.exec(readFileSync(join(root, "seed-demo.sql"), "utf8"));
  const prepare = (sql: string) => {
    let params: unknown[] = [];
    const stmt = {
      bind(...p: unknown[]) { params = p; return stmt; },
      async first() { return db.prepare(sql).get(...(params as any[])) ?? null; },
      async all() { return { results: db.prepare(sql).all(...(params as any[])) }; },
      async run() {
        const r = db.prepare(sql).run(...(params as any[]));
        return { meta: { changes: Number(r.changes) } };
      },
    };
    return stmt;
  };
  return { prepare, batch: async (s: any[]) => Promise.all(s.map((x) => x.run())), raw: db } as any;
}
async function req(db: any, path: string, opts: any = {}) {
  const res = await app.request(path, {
    method: opts.method ?? "GET",
    headers: { "content-type": "application/json",
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test" });
  return { status: res.status, json: await res.json() as any };
}
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
afterEach(() => vi.unstubAllGlobals());

describe("Vendor laptop pin picker (27 Dec 2026)", () => {
  it("Balaju is a first-class map search starting point", () => {
    const [balaju] = searchVendorMapPlaces("Balaju");
    expect(balaju.label).toContain("Balaju");
    expect(balaju.lat).toBeCloseTo(27.73205, 5);
    expect(balaju.lng).toBeCloseTo(85.304, 5);
    expect(searchVendorMapPlaces("balaju chowk")[0].id).toBe("balaju");
    expect(searchVendorMapPlaces("lakeside")[0].id).toBe("pokhara");
  });

  it("clicking the map centre returns the centre; offsets move the pin", () => {
    const view = { lat: 27.73205, lng: 85.304, zoom: 16 };
    const centre = pointFromMapClick(view, 800, 420, 400, 210);
    expect(centre.lat).toBeCloseTo(view.lat, 6);
    expect(centre.lng).toBeCloseTo(view.lng, 6);
    const east = pointFromMapClick(view, 800, 420, 600, 210);
    expect(east.lng).toBeGreaterThan(view.lng);
    expect(east.lat).toBeCloseTo(view.lat, 6);
    const north = pointFromMapClick(view, 800, 420, 400, 110);
    expect(north.lat).toBeGreaterThan(view.lat);
    const pos = pinPositionInMap(view, centre, 800, 420)!;
    expect(pos.leftPct).toBeCloseTo(50, 5);
    expect(pos.topPct).toBeCloseTo(50, 5);
    expect(pinPositionInMap(view, { lat: 28.2096, lng: 83.9856 }, 800, 420)).toBeNull();
    const bbox = mapBbox(view, 800, 420);
    expect(bbox.west).toBeLessThan(view.lng); expect(bbox.east).toBeGreaterThan(view.lng);
    expect(bbox.south).toBeLessThan(view.lat); expect(bbox.north).toBeGreaterThan(view.lat);
    expect(mapTiles(view, 800, 420)[0].url).toContain("tile.openstreetmap.org/");
    expect(mapTiles(view, 800, 420)[0].url).not.toContain("key=");
    const panned = panMapView(view, 100, 0); // drag right -> map moves east view west
    expect(panned.lng).toBeLessThan(view.lng);
  });

  it("parses Google links, Plus Codes and coordinates a vendor can copy", () => {
    const exact = parseLocationInput(
      "https://www.google.com/maps/place/Balaju+Park/@27.70,85.30,13z/data=!3d27.733846!4d85.30118")!;
    expect(exact.lat).toBeCloseTo(27.733846, 6); // exact place beats viewport
    expect(exact.lng).toBeCloseTo(85.30118, 6);
    expect(exact.source).toBe("google-link");

    const query = parseLocationInput("https://www.google.com/maps/search/?api=1&query=27.73205%2C85.304")!;
    expect(query.lat).toBeCloseTo(27.73205, 6);

    const viewport = parseLocationInput("https://www.google.com/maps/@27.73205,85.304,17z")!;
    expect(viewport.note).toContain("map centre");

    const full = encodePlusCode(27.733846, 85.30118);
    const decoded = decodePlusCode(full)!;
    expect(decoded.lat).toBeCloseTo(27.733846, 3);
    expect(parseLocationInput(full)!.plusCode).toBe(full);

    // Short code as shown by Google Maps, with locality and without.
    const short = parseLocationInput("P8M2+GFM Balaju")!;
    expect(short.lat).toBeCloseTo(27.7338, 3);
    expect(short.lng).toBeCloseTo(85.3012, 3);
    expect(short.source).toBe("short-plus-code");
    const recovered = recoverShortPlusCode("P8M2+GFM", { lat: 27.73205, lng: 85.304 })!;
    expect(recovered.lat).toBeCloseTo(short.lat, 6);

    expect(parseLocationInput("27.73205, 85.304")!.source).toBe("coordinates");
    expect(parseLocationInput("lat: 27.73205, lng: 85.304")!.lng).toBeCloseTo(85.304, 6);
    const swapped = parseLocationInput("85.304, 27.73205")!;
    expect(swapped.lat).toBeCloseTo(27.73205, 6);
    expect(swapped.note).toContain("swapped");
    const dms = parseLocationInput(`27°43'55.4"N 85°18'14.4"E`)!;
    expect(dms.lat).toBeCloseTo(27.73205, 4);
    expect(dms.lng).toBeCloseTo(85.304, 4);

    expect(parseLocationInput("Balaju chowk near the park")).toBeNull(); // search + click instead
    expect(isGoogleShortMapLink("https://maps.app.goo.gl/abc123")).toBe(true);
    expect(parseLocationInput("https://maps.app.goo.gl/abc123")).toBeNull(); // resolved server-side
  });

  it("Nominatim fallback is Nepal-only, explicit-search shaped, parsed safely", () => {
    const url = nominatimSearchUrl("Balaju Chowk");
    expect(url).toContain("nominatim.openstreetmap.org/search?");
    expect(url).toContain("countrycodes=np");
    expect(url).not.toContain("key=");
    const places = parseNominatimResults([
      { place_id: 1, display_name: "Balaju Chowk, Kathmandu, Nepal", lat: "27.7273", lon: "85.3047" },
      { place_id: 2, display_name: "Broken", lat: "x", lon: "y" },
    ]);
    expect(places).toHaveLength(1);
    expect(places[0].lat).toBeCloseTo(27.7273, 6);
    expect(parseNominatimResults({ error: "no" })).toEqual([]);
  });

  it("resolves Google short links server-side; rejects other hosts; guests blocked", async () => {
    const db = makeD1();
    const guest = await req(db, "/api/v1/vendor/location/resolve-link", {
      method: "POST", body: { url: "https://maps.app.goo.gl/abc123" } });
    expect(guest.status).toBe(401);

    const login = await req(db, "/api/v1/vendor/auth/login", { method: "POST",
      body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    expect(login.status).toBe(200);
    const token = login.json.token;

    const fetchMock = vi.fn(async () => new Response(null, {
      status: 302,
      headers: { location: "https://www.google.com/maps/place/Balaju/@27.70,85.30,13z/data=!3d27.733846!4d85.30118" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const resolved = await req(db, "/api/v1/vendor/location/resolve-link", {
      method: "POST", token, body: { url: "https://maps.app.goo.gl/abc123" } });
    expect(resolved.status).toBe(200);
    expect(resolved.json.pin.lat).toBeCloseTo(27.733846, 6);
    expect(resolved.json.pin.plusCode).toBe(encodePlusCode(27.733846, 85.30118));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Not a general fetcher: arbitrary/shortened non-Google hosts refused
    // before any outbound request.
    fetchMock.mockClear();
    const evil = await req(db, "/api/v1/vendor/location/resolve-link", {
      method: "POST", token, body: { url: "https://example.com/maps/@27.7,85.3" } });
    expect(evil.status).toBe(200); // coordinates already in link: parsed, never fetched
    expect(fetchMock).not.toHaveBeenCalled();
    const noPin = await req(db, "/api/v1/vendor/location/resolve-link", {
      method: "POST", token, body: { url: "https://example.com/redirect-me" } });
    expect(noPin.status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("saved laptop pin lands on the branch with its Plus Code", async () => {
    const db = makeD1();
    const login = await req(db, "/api/v1/vendor/auth/login", { method: "POST",
      body: { email: "demo-vendor@savegara.local", password: "demo-vendor-password" } });
    const token = login.json.token;
    const branches = await req(db, "/api/v1/vendor/branches", { token });
    const branch = branches.json.branches[0];
    const pin = parseLocationInput("P8M2+GFM Balaju")!;
    const saved = await req(db, `/api/v1/vendor/branches/${branch.id}`, {
      method: "PATCH", token, body: { lat: pin.lat, lng: pin.lng } });
    expect(saved.status).toBe(200);
    const after = await req(db, "/api/v1/vendor/branches", { token });
    expect(after.json.branches[0].lat).toBeCloseTo(pin.lat, 6);
    expect(after.json.branches[0].plusCode).toBe(pin.plusCode);
    const presets = await req(db, "/api/v1/locations/presets");
    expect(presets.json.presets.some((p: any) => p.id === "balaju")).toBe(true);
  });

  it("vendor UI offers search + click + paste, with attribution and no API key", () => {
    const picker = read("src/vendor/PinPicker.tsx");
    expect(picker).toContain("Search area / landmark");
    expect(picker).toContain("Balaju, Thamel, Patan");
    expect(picker).toContain("click your exact shop");
    expect(picker).toContain("paste Google Maps link / Plus Code / coordinates");
    expect(read("src/shared/OsmMap.tsx")).toContain("OpenStreetMap contributors");
    expect(picker).toContain("/vendor/location/resolve-link");
    expect(picker).not.toContain("GOOGLE_MAPS_API_KEY");
    expect(picker).not.toContain("maps.googleapis.com");
    const extras = read("src/vendor/Extras.tsx");
    expect(extras).toContain("Set pin on map / paste link");
    expect(extras).toContain("Save shop pin");
    expect(extras).toContain("<PinPicker");
    expect(extras).not.toContain("window.prompt(\"Coordinates");
  });
});
