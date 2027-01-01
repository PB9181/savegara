import { encodePlusCode, isOutsideNepalPin } from "./address";

/**
 * Laptop-friendly vendor pin input — no Google Maps API key, no billing.
 * Parses what a vendor can copy from a laptop: a Google/OpenStreetMap link,
 * a full or short Plus Code, decimal coordinates, or DMS coordinates.
 * Place search is a small local list first (instant, offline); the vendor UI
 * may fall back to one user-triggered OpenStreetMap Nominatim search.
 */
export interface PinPoint { lat: number; lng: number }
export interface ParsedPin extends PinPoint {
  plusCode: string;
  source: "coordinates" | "google-link" | "map-link" | "plus-code" | "short-plus-code";
  /** Human note when the vendor should double-check the pin on the map. */
  note?: string;
  outsideNepal?: boolean;
}
export interface MapPlace extends PinPoint { id: string; label: string; aliases: string[] }

/** Known starting points for map search. Balaju first: a vendor asked for it
 *  from a laptop (27 Dec 2026). Coordinates are area centres, not shops —
 *  the vendor then clicks their exact building on the map. */
export const VENDOR_MAP_PLACES: MapPlace[] = [
  { id: "balaju", label: "Balaju, Kathmandu", lat: 27.73205, lng: 85.304, aliases: ["balaju chowk", "balaju park", "baisdhara"] },
  { id: "thamel", label: "Thamel, Kathmandu", lat: 27.7154, lng: 85.3123, aliases: ["jyatha", "paknajol"] },
  { id: "new-road", label: "New Road, Kathmandu", lat: 27.7041, lng: 85.312, aliases: ["newroad", "khichapokhari"] },
  { id: "baneshwor", label: "Baneshwor, Kathmandu", lat: 27.6892, lng: 85.335, aliases: ["new baneshwor", "old baneshwor"] },
  { id: "boudha", label: "Boudha, Kathmandu", lat: 27.7215, lng: 85.362, aliases: ["bouddha", "boudhanath"] },
  { id: "patan", label: "Patan, Lalitpur", lat: 27.6588, lng: 85.3247, aliases: ["lalitpur", "mangal bazaar", "pulchowk"] },
  { id: "bhaktapur", label: "Bhaktapur", lat: 27.671, lng: 85.4298, aliases: ["suryabinayak"] },
  { id: "kirtipur", label: "Kirtipur", lat: 27.6792, lng: 85.2773, aliases: ["panga", "nayabazar kirtipur"] },
  { id: "kalanki", label: "Kalanki, Kathmandu", lat: 27.6939, lng: 85.2817, aliases: ["kalanki chowk"] },
  { id: "gongabu", label: "Gongabu, Kathmandu", lat: 27.7358, lng: 85.3146, aliases: ["new bus park", "gongabu bus park"] },
  { id: "pokhara", label: "Pokhara", lat: 28.2096, lng: 83.9856, aliases: ["lakeside pokhara", "phewa"] },
  { id: "kathmandu", label: "Kathmandu", lat: 27.71, lng: 85.32, aliases: ["kathmandu valley", "ktm"] },
];

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

export function searchVendorMapPlaces(query: string): MapPlace[] {
  const q = norm(query);
  if (!q) return VENDOR_MAP_PLACES.slice(0, 6);
  return VENDOR_MAP_PLACES
    .map((p) => {
      const hay = [p.label, p.id, ...p.aliases].map(norm);
      const score = hay.some((h) => h === q) ? 0
        : hay.some((h) => h.startsWith(q)) ? 1
        : hay.some((h) => h.includes(q)) ? 2
        : q.split(" ").every((w) => hay.join(" ").includes(w)) ? 3 : 9;
      return { p, score };
    })
    .filter((x) => x.score < 9)
    .sort((a, b) => a.score - b.score || a.p.label.localeCompare(b.p.label))
    .map((x) => x.p);
}

const OLC = "23456789CFGHJMPQRVWX";
const PAIR_RESOLUTIONS = [20, 1, 0.05, 0.0025, 0.000125];

function validPoint(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}
function finish(lat: number, lng: number, source: ParsedPin["source"], note?: string): ParsedPin | null {
  if (!validPoint(lat, lng)) return null;
  const outsideNepal = isOutsideNepalPin(lat, lng);
  return {
    lat: Math.round(lat * 1e7) / 1e7,
    lng: Math.round(lng * 1e7) / 1e7,
    plusCode: encodePlusCode(lat, lng),
    source,
    note: [note, outsideNepal ? "This pin is outside Nepal — check latitude/longitude are not swapped." : ""]
      .filter(Boolean).join(" ") || undefined,
    outsideNepal: outsideNepal || undefined,
  };
}

/** Decode a full Plus Code to the centre of its cell. */
export function decodePlusCode(code: string): PinPoint | null {
  const clean = code.trim().toUpperCase().replace(/\s+/g, "");
  const sep = clean.indexOf("+");
  if (sep !== 8) return null;
  const digits = clean.replace("+", "").replace(/0+$/, "");
  if (digits.length < 2 || digits.length > 15 || [...digits].some((ch) => !OLC.includes(ch))) return null;
  let lat = -90, lng = -180, latRes = PAIR_RESOLUTIONS[0], lngRes = PAIR_RESOLUTIONS[0];
  const pairDigits = Math.min(digits.length, 10);
  for (let i = 0; i + 1 < pairDigits; i += 2) {
    latRes = PAIR_RESOLUTIONS[i / 2]; lngRes = PAIR_RESOLUTIONS[i / 2];
    lat += OLC.indexOf(digits[i]) * latRes;
    lng += OLC.indexOf(digits[i + 1]) * lngRes;
  }
  // Grid refinement digits (11+): each selects a 5-row x 4-column sub-cell.
  for (let i = 10; i < digits.length; i++) {
    const v = OLC.indexOf(digits[i]);
    latRes /= 5; lngRes /= 4;
    lat += Math.floor(v / 4) * latRes;
    lng += (v % 4) * lngRes;
  }
  const centre = { lat: lat + latRes / 2, lng: lng + lngRes / 2 };
  return validPoint(centre.lat, centre.lng) ? centre : null;
}

/** Recover a short Plus Code (e.g. P8M2+GFM) against a nearby reference. */
export function recoverShortPlusCode(code: string, reference: PinPoint): ParsedPin | null {
  const clean = code.trim().toUpperCase().replace(/\s+/g, "");
  const sep = clean.indexOf("+");
  if (sep <= 0 || sep >= 8 || sep % 2 !== 0) return null;
  const digits = clean.replace("+", "");
  if ([...digits].some((ch) => !OLC.includes(ch))) return null;
  const padding = 8 - sep;
  const prefix = encodePlusCode(reference.lat, reference.lng).replace("+", "").slice(0, padding);
  const full = `${prefix}${clean.slice(0, sep)}+${clean.slice(sep + 1)}`;
  const decoded = decodePlusCode(full);
  if (!decoded) return null;
  const resolution = 20 ** (2 - padding / 2);
  let { lat, lng } = decoded;
  if (lat - reference.lat > resolution / 2) lat -= resolution;
  else if (reference.lat - lat > resolution / 2) lat += resolution;
  if (lng - reference.lng > resolution / 2) lng -= resolution;
  else if (reference.lng - lng > resolution / 2) lng += resolution;
  return finish(lat, lng, "short-plus-code",
    "Short Plus Code recovered near your map/search area — check the pin is on your shop.");
}

function referenceForText(text: string, fallback?: PinPoint): PinPoint {
  const places = searchVendorMapPlaces(text);
  // Only trust a locality actually named in the pasted text.
  const named = places.find((p) => norm(text).includes(norm(p.label.split(",")[0])));
  return named ?? fallback ?? VENDOR_MAP_PLACES.find((p) => p.id === "kathmandu")!;
}

function parsePlusCodeInText(text: string, reference?: PinPoint): ParsedPin | null {
  const upper = text.toUpperCase();
  const matches = upper.match(/[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{2,7}/g) ?? [];
  for (const match of matches) {
    const sep = match.indexOf("+");
    if (sep === 8) {
      const decoded = decodePlusCode(match);
      if (decoded) return finish(decoded.lat, decoded.lng, "plus-code");
    } else {
      const recovered = recoverShortPlusCode(match, referenceForText(text, reference));
      if (recovered) return recovered;
    }
  }
  return null;
}

function parseDms(text: string): ParsedPin | null {
  const re = /(\d{1,3})\s*[°º]\s*(\d{1,2})\s*[′']\s*([\d.]+)\s*[″"]?\s*([NSEW])/gi;
  const parts = [...text.matchAll(re)];
  if (parts.length < 2) return null;
  let lat: number | undefined, lng: number | undefined;
  for (const p of parts) {
    const value = Number(p[1]) + Number(p[2]) / 60 + Number(p[3]) / 3600;
    const hemi = p[4].toUpperCase();
    if (hemi === "N" || hemi === "S") lat = hemi === "S" ? -value : value;
    else lng = hemi === "W" ? -value : value;
  }
  return lat != null && lng != null ? finish(lat, lng, "coordinates") : null;
}

function parseDecimalPair(text: string): ParsedPin | null {
  const labelled = text.match(/lat(?:itude)?\s*[:=]?\s*(-?\d+(?:\.\d+)?)\D{0,24}?l(?:ng|on|ongitude)\s*[:=]?\s*(-?\d+(?:\.\d+)?)/i);
  const pair = labelled ?? text.match(/(-?\d{1,3}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)/);
  if (!pair) return null;
  let lat = Number(pair[1]), lng = Number(pair[2]);
  // Common copy mistake: longitude first for Nepal (85..., 27...).
  if (Math.abs(lat) > 80 && Math.abs(lat) < 90 && Math.abs(lng) > 20 && Math.abs(lng) < 35) {
    [lat, lng] = [lng, lat];
    return finish(lat, lng, "coordinates", "Latitude/longitude looked swapped, so SaveGara swapped them — check the pin.");
  }
  return finish(lat, lng, "coordinates");
}

function safeDecode(text: string): string {
  let out = text;
  for (let i = 0; i < 3; i++) {
    try {
      // Never turn "+" into a space here: it is the Plus Code separator.
      const next = decodeURIComponent(out);
      if (next === out) break;
      out = next;
    } catch { break; }
  }
  return out;
}

/** True for Google short links whose destination is hidden until resolved. */
export function isGoogleShortMapLink(text: string): boolean {
  try {
    const u = new URL(text.trim());
    return u.protocol === "https:" && (
      u.hostname === "maps.app.goo.gl" ||
      (u.hostname === "goo.gl" && u.pathname.startsWith("/maps")));
  } catch { return false; }
}

/**
 * Parse a pasted Google Maps / OpenStreetMap / Apple Maps link, Plus Code,
 * or coordinates. Returns null when nothing exact is present (for example a
 * Google short link — resolve it via the vendor endpoint first, or a place
 * name only, which should go through map search + click instead).
 */
export function parseLocationInput(raw: string, reference?: PinPoint): ParsedPin | null {
  const original = raw.trim();
  if (!original) return null;
  const text = safeDecode(original);
  const isGoogle = /google\.[a-z.]+\/maps|maps\.google\.|goo\.gl\/maps|maps\.app\.goo\.gl/i.test(text);
  const source: ParsedPin["source"] = isGoogle ? "google-link" : "map-link";

  // 1. Exact place coordinates embedded by Google (!3d lat !4d lng).
  const exact = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (exact) return finish(Number(exact[1]), Number(exact[2]), source);

  // 2. Query parameters that carry the destination/place.
  try {
    const u = new URL(original);
    for (const key of ["q", "query", "destination", "daddr", "center", "ll", "mlat"]) {
      const value = u.searchParams.get(key);
      if (!value) continue;
      if (key === "mlat") {
        const mlon = u.searchParams.get("mlon");
        if (mlon) return finish(Number(value), Number(mlon), source);
        continue;
      }
      const decoded = safeDecode(value);
      const plus = parsePlusCodeInText(decoded, reference);
      if (plus) return { ...plus, source: plus.source === "plus-code" ? source : plus.source };
      const pair = parseDecimalPair(decoded);
      if (pair) return { ...pair, source };
    }
    const hash = safeDecode(u.hash);
    const osm = hash.match(/map=\d+(?:\.\d+)?\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/);
    if (osm) return finish(Number(osm[1]), Number(osm[2]), source,
      "This link carried the map centre — check the pin is exactly on your shop.");
  } catch { /* not a URL: fall through to text parsing */ }

  // 3. Plus Code anywhere in the text (full, or short + locality).
  const plus = parsePlusCodeInText(text, reference);
  if (plus) return isGoogle && plus.source === "plus-code" ? { ...plus, source } : plus;

  // 4. DMS, then decimal coordinates.
  const dms = parseDms(text);
  if (dms) return dms;

  // 5. Google viewport centre (@lat,lng,zoom) — useful, but may be the
  //    map centre rather than the shop, so say so.
  const viewport = text.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,\d+(?:\.\d+)?z)?/);
  if (viewport) return finish(Number(viewport[1]), Number(viewport[2]), source,
    "This link carried the map centre — drag/click the map so the pin sits exactly on your shop.");

  // Avoid treating dates/prices in random text as coordinates: a bare pair
  // must look like coordinates (decimal places or an explicit label).
  if (/lat|lng|lon|coordinates/i.test(text) || /-?\d+\.\d{3,}\s*[, ]\s*-?\d+\.\d{3,}/.test(text))
    return parseDecimalPair(text);
  return null;
}

/* ---------------- Clickable OpenStreetMap (no API key) ---------------- */
export interface MapView extends PinPoint { zoom: number }
const mercatorY = (lat: number) => {
  const rad = Math.min(85.0511, Math.max(-85.0511, lat)) * Math.PI / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
};
const latFromMercatorY = (y: number) =>
  Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;

export function mapBbox(view: MapView, width: number, height: number) {
  const world = 256 * 2 ** view.zoom;
  const cx = (view.lng + 180) / 360 * world;
  const cy = mercatorY(view.lat) * world;
  const west = (cx - width / 2) / world * 360 - 180;
  const east = (cx + width / 2) / world * 360 - 180;
  const north = latFromMercatorY((cy - height / 2) / world);
  const south = latFromMercatorY((cy + height / 2) / world);
  return { west, south, east, north };
}

/** Convert a click inside the map frame to exact coordinates. */
export function pointFromMapClick(view: MapView, width: number, height: number,
  offsetX: number, offsetY: number): PinPoint {
  const world = 256 * 2 ** view.zoom;
  const cx = (view.lng + 180) / 360 * world;
  const cy = mercatorY(view.lat) * world;
  const x = cx - width / 2 + offsetX;
  const y = cy - height / 2 + offsetY;
  return {
    lat: Math.round(latFromMercatorY(y / world) * 1e7) / 1e7,
    lng: Math.round((x / world * 360 - 180) * 1e7) / 1e7,
  };
}

/** Pin position as % inside the frame, or null when outside the view. */
export function pinPositionInMap(view: MapView, pin: PinPoint, width: number, height: number) {
  const world = 256 * 2 ** view.zoom;
  const cx = (view.lng + 180) / 360 * world;
  const cy = mercatorY(view.lat) * world;
  const x = (pin.lng + 180) / 360 * world - (cx - width / 2);
  const y = mercatorY(pin.lat) * world - (cy - height / 2);
  if (x < 0 || y < 0 || x > width || y > height) return null;
  return { leftPct: x / width * 100, topPct: y / height * 100 };
}

export interface NearbyPinCluster<T extends PinPoint> extends PinPoint { items: T[] }

/** Group deals at the same shop/branch so four offers do not draw four
 *  pins on exactly the same pixel. 80 m also absorbs tiny pin differences
 *  between branches in one building. */
export function clusterNearbyPins<T extends PinPoint>(items: T[], thresholdKm = 0.08): NearbyPinCluster<T>[] {
  const clusters: NearbyPinCluster<T>[] = [];
  for (const item of items) {
    const found = clusters.find((c) => {
      const dLat = (c.lat - item.lat) * 111.32;
      const dLng = (c.lng - item.lng) * 111.32 * Math.cos(item.lat * Math.PI / 180);
      return Math.hypot(dLat, dLng) <= thresholdKm;
    });
    if (found) found.items.push(item);
    else clusters.push({ lat: item.lat, lng: item.lng, items: [item] });
  }
  return clusters;
}

/** Opening view for Nearby: area/street level around the search centre,
 *  never a whole-valley/country view just because pins are spread out.
 *
 *  Why: fitting EVERY pin in a 5-mile Kathmandu search into a short, wide
 *  frame forced zoom 12 (the north–south pin span is the constraint), so
 *  the map opened zoomed out with pins clustered in the middle. Now zoom
 *  is capped above (no closer than 15) AND floored below by radius
 *  (13 for a normal ≤10 km search): if every pin fits at or above the
 *  floor we fit them all with padding; if not, we stay at the floor
 *  centred on the median pin/centre so the nearest deals open at a
 *  readable area level and far pins simply sit off-frame (they are still
 *  in the list below, and the strict radius is unchanged). Pins beyond
 *  the search radius never drag the view. */
export function fitNearbyMapView(centre: PinPoint, pins: PinPoint[], radiusKm: number,
  width = 1000, height = 420): MapView {
  const kmFromCentre = (p: PinPoint) => Math.hypot(
    (p.lat - centre.lat) * 111.32,
    (p.lng - centre.lng) * 111.32 * Math.cos(centre.lat * Math.PI / 180));
  const inRadius = pins.filter((p) => kmFromCentre(p) <= radiusKm * 1.05);
  const points = [centre, ...(inRadius.length ? inRadius : pins)];
  const bboxCentre = {
    lat: (Math.min(...points.map((p) => p.lat)) + Math.max(...points.map((p) => p.lat))) / 2,
    lng: (Math.min(...points.map((p) => p.lng)) + Math.max(...points.map((p) => p.lng))) / 2,
  };
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const medianCentre = {
    lat: median(points.map((p) => p.lat)),
    lng: median(points.map((p) => p.lng)),
  };
  // Cap: never open closer than street/area level. Floor: never open
  // wider than the radius needs — this is the actual zoom-out fix.
  const zoomCap = radiusKm <= 5 ? 15 : 14;
  const zoomFloor = radiusKm <= 10 ? 13 : radiusKm <= 20 ? 12 : 11;
  for (let zoom = zoomCap; zoom >= zoomFloor; zoom--) {
    const view = { ...bboxCentre, zoom };
    const fits = points.every((point) => {
      const pos = pinPositionInMap(view, point, width, height);
      return pos && pos.leftPct >= 8 && pos.leftPct <= 92 && pos.topPct >= 10 && pos.topPct <= 90;
    });
    if (fits) return view;
  }
  return { ...medianCentre, zoom: zoomFloor };
}

/** Pan the view by screen pixels (dragging the map). Clamped to Nepal:
 *  the map cannot be dragged to another country (Silver, 1 Jan 2027). */
export function panMapView(view: MapView, dxPx: number, dyPx: number,
  width = 800, height = 420): MapView {
  const world = 256 * 2 ** view.zoom;
  const cx = (view.lng + 180) / 360 * world - dxPx;
  const cy = mercatorY(view.lat) * world - dyPx;
  return clampMapViewToNepal({
    zoom: view.zoom,
    lat: latFromMercatorY(cy / world),
    lng: cx / world * 360 - 180,
  }, width, height);
}

/* ---- Optional place search fallback (OpenStreetMap Nominatim) ----
 * Only on an explicit Search tap, Nepal-only, max 1 request/second,
 * results cached by the UI, attribution shown. No API key. Policy:
 * https://operations.osmfoundation.org/policies/nominatim/ */
export function nominatimSearchUrl(query: string): string {
  const params = new URLSearchParams({
    q: `${query.trim()}, Nepal`, format: "jsonv2", limit: "5",
    countrycodes: "np", addressdetails: "0",
  });
  return `https://nominatim.openstreetmap.org/search?${params}`;
}
export function parseNominatimResults(json: unknown): MapPlace[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((row: any, i: number) => {
    const lat = Number(row?.lat), lng = Number(row?.lon);
    const label = typeof row?.display_name === "string" ? row.display_name : "";
    if (!label || !validPoint(lat, lng)) return [];
    return [{ id: `osm-${row.place_id ?? i}`, label, lat, lng, aliases: [] }];
  });
}

/* ---- Real slippy-map behaviour (Silver, 1 Jan 2027) ----
 * The old maps were an OSM iframe with pins painted on top: dragging only
 * jumped on release, the deal pin stayed centred while the map slid
 * under it ("pin floats"), and panning was unbounded so the view (and a
 * pressed pin) could be taken to another country. Now tiles + pins are
 * rendered from the same view maths: a pin is fixed to its coordinate,
 * drag pans live, click (not drag-end) places a pin, and the view is
 * clamped to Nepal so it cannot be dragged abroad. */
export const NEPAL_MAP_BOUNDS = { south: 26.3, north: 30.5, west: 80.0, east: 88.3 };
export const MAP_MIN_ZOOM = 8;
export const MAP_MAX_ZOOM = 19;
export const clampMapZoom = (zoom: number) =>
  Math.min(MAP_MAX_ZOOM, Math.max(MAP_MIN_ZOOM, Math.round(zoom)));

/** Clamp a view so its visible bbox stays inside Nepal (+small margin).
 *  At low zoom the frame is wider than Nepal; then centre on Nepal. */
export function clampMapViewToNepal(view: MapView, width = 800, height = 420): MapView {
  const zoom = clampMapZoom(view.zoom);
  const b = mapBbox({ ...view, zoom }, width, height);
  const halfLng = (b.east - b.west) / 2, halfLat = (b.north - b.south) / 2;
  const clampAxis = (centre: number, half: number, lo: number, hi: number) =>
    half * 2 >= hi - lo ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, centre));
  return {
    zoom,
    lng: Math.round(clampAxis(view.lng, halfLng, NEPAL_MAP_BOUNDS.west, NEPAL_MAP_BOUNDS.east) * 1e7) / 1e7,
    lat: Math.round(clampAxis(view.lat, halfLat, NEPAL_MAP_BOUNDS.south, NEPAL_MAP_BOUNDS.north) * 1e7) / 1e7,
  };
}

/** A press that moved >6px is a drag (pan), never a pin drop. */
export const isMapDragGesture = (dxPx: number, dyPx: number) => Math.hypot(dxPx, dyPx) > 6;

/** Zoom keeping the geographic point under (offsetX,offsetY) in place. */
export function zoomMapAtPoint(view: MapView, width: number, height: number,
  offsetX: number, offsetY: number, nextZoom: number): MapView {
  const zoom = clampMapZoom(nextZoom);
  if (zoom === view.zoom) return clampMapViewToNepal(view, width, height);
  const anchor = pointFromMapClick(view, width, height, offsetX, offsetY);
  const world = 256 * 2 ** zoom;
  const cx = (anchor.lng + 180) / 360 * world - (offsetX - width / 2);
  const cy = mercatorY(anchor.lat) * world - (offsetY - height / 2);
  return clampMapViewToNepal({
    zoom,
    lat: latFromMercatorY(cy / world),
    lng: cx / world * 360 - 180,
  }, width, height);
}

/** Pin pixel position inside frame (may be off-frame; caller hides). */
export function pinPixelPosition(view: MapView, pin: PinPoint, width: number, height: number) {
  const world = 256 * 2 ** view.zoom;
  const cx = (view.lng + 180) / 360 * world;
  const cy = mercatorY(view.lat) * world;
  return {
    x: (pin.lng + 180) / 360 * world - (cx - width / 2),
    y: mercatorY(pin.lat) * world - (cy - height / 2),
  };
}

export interface MapTile { key: string; url: string; left: number; top: number }
/** OSM raster tiles covering the frame at this view (256px slippy tiles). */
export function mapTiles(view: MapView, width: number, height: number): MapTile[] {
  const zoom = clampMapZoom(view.zoom);
  const world = 256 * 2 ** zoom;
  const cx = (view.lng + 180) / 360 * world;
  const cy = mercatorY(view.lat) * world;
  const originX = cx - width / 2, originY = cy - height / 2;
  const maxTile = 2 ** zoom - 1;
  const tiles: MapTile[] = [];
  for (let tx = Math.floor(originX / 256); tx * 256 < originX + width; tx++) {
    for (let ty = Math.floor(originY / 256); ty * 256 < originY + height; ty++) {
      if (tx < 0 || ty < 0 || tx > maxTile || ty > maxTile) continue;
      tiles.push({
        key: `${zoom}/${tx}/${ty}`,
        url: `https://tile.openstreetmap.org/${zoom}/${tx}/${ty}.png`,
        left: Math.round(tx * 256 - originX), top: Math.round(ty * 256 - originY),
      });
    }
  }
  return tiles;
}
