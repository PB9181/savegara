/**
 * Nepal free-pin addressing — no postcode needed, no paid Maps API.
 * An address = GPS pin (lat/lng) + municipality/ward/tole/area + landmark
 * + directions note + Plus Code (Open Location Code, computed locally).
 * Google Maps is used only via free directions/search links; the paid
 * Maps Platform API can be added later behind GOOGLE_MAPS_API_KEY.
 */
export interface NepalAddress {
  label?: string; recipient?: string; mobile?: string;
  municipality?: string; ward?: string; tole?: string; area?: string;
  city?: string; landmark?: string; directionsNote?: string;
  address?: string; latitude?: number; longitude?: number; plusCode?: string;
}

/** Nepal bounding box (generous). A shop pin outside it is almost always
 *  GPS dropped where the vendor physically is (e.g. abroad) instead of
 *  where the shop is — Nearby would then never show the deal in Nepal. */
export function isOutsideNepalPin(lat: number, lng: number): boolean {
  return !Number.isFinite(lat) || !Number.isFinite(lng) ||
    lat < 26 || lat > 31 || lng < 80 || lng > 89;
}

const OLC = "23456789CFGHJMPQRVWX";
/** Full 10-char Plus Code, e.g. Thamel 27.7154,85.3123 -> 7MVX... (offline). */
export function encodePlusCode(lat: number, lng: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return "";
  let la = Math.min(90, Math.max(-90, lat)) + 90;
  let lo = ((lng + 180) % 360 + 360) % 360;
  let code = "";
  const latPlace = [20, 1, 0.05, 0.0025, 0.000125];
  const lngPlace = [20, 1, 0.05, 0.0025, 0.000125];
  for (let i = 0; i < 5; i++) {
    const laDigit = Math.min(19, Math.floor(la / latPlace[i]));
    la -= laDigit * latPlace[i];
    const loDigit = Math.min(19, Math.floor(lo / lngPlace[i]));
    lo -= loDigit * lngPlace[i];
    code += OLC[laDigit] + OLC[loDigit];
    if (i === 3) code += "+";
  }
  return code;
}

export function formatNepalAddress(a: NepalAddress): string {
  const parts = [
    a.tole, a.area,
    a.ward ? `Ward ${a.ward}` : undefined,
    a.municipality, a.city,
    a.landmark ? `near ${a.landmark}` : undefined,
  ].filter((x) => x && String(x).trim());
  const base = parts.length ? parts.join(", ") : (a.address ?? "");
  const plus = a.plusCode || (a.latitude != null && a.longitude != null
    ? encodePlusCode(a.latitude, a.longitude) : "");
  return [base, plus].filter(Boolean).join(" · ");
}

/** Free Google Maps directions link (no API key, no billing). */
export function googleDirectionsUrl(a: NepalAddress): string {
  const dest = a.latitude != null && a.longitude != null
    ? `${a.latitude},${a.longitude}`
    : encodeURIComponent(formatNepalAddress(a) || a.address || "Kathmandu, Nepal");
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}`;
}
export function googleSearchUrl(a: NepalAddress): string {
  const q = a.latitude != null && a.longitude != null
    ? `${a.latitude},${a.longitude}`
    : encodeURIComponent(formatNepalAddress(a) || "Kathmandu, Nepal");
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}
