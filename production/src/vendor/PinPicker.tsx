import { useEffect, useRef, useState } from "react";
import { post } from "../shared/portal-api";
import { encodePlusCode, isOutsideNepalPin } from "../shared/address";
import {
  isGoogleShortMapLink, nominatimSearchUrl, osmEmbedUrl, panMapView,
  parseLocationInput, parseNominatimResults, pinPositionInMap,
  pointFromMapClick, searchVendorMapPlaces,
  type MapPlace, type MapView, type PinPoint,
} from "../shared/location-input";

/**
 * Laptop pin picker: search an area (e.g. Balaju), click the exact shop on
 * the map, or paste a Google Maps link / Plus Code / coordinates.
 * OpenStreetMap embed + optional one-tap Nominatim search — no API key,
 * no Google billing. Search does NOT set the pin (area centre ≠ shop);
 * only a map click, paste, or GPS sets it.
 */
export function PinPicker({ value, onChange, initialArea }: {
  value: PinPoint | null;
  onChange: (pin: PinPoint) => void;
  initialArea?: string;
}) {
  const startPlace = searchVendorMapPlaces(initialArea ?? "")[0];
  const valueInNepal = value && !isOutsideNepalPin(value.lat, value.lng) ? value : null;
  const [view, setView] = useState<MapView>(() => valueInNepal
    ? { ...valueInNepal, zoom: 17 }
    : { lat: startPlace?.lat ?? 27.71, lng: startPlace?.lng ?? 85.32, zoom: startPlace ? 15 : 13 });
  const [query, setQuery] = useState(initialArea ?? "");
  const [results, setResults] = useState<MapPlace[]>(() => searchVendorMapPlaces(initialArea ?? ""));
  const [paste, setPaste] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [size, setSize] = useState({ width: 800, height: 420 });
  const frameRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const queryTouchedRef = useRef(false);

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const update = () => setSize({ width: Math.max(280, el.clientWidth), height: Math.max(240, el.clientHeight || 360) });
    update();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(el);
    return () => observer?.disconnect();
  }, []);

  // Typing the branch Area (e.g. Balaju) pre-fills map search until the
  // vendor edits the search box themselves.
  useEffect(() => {
    if (!initialArea || queryTouchedRef.current) return;
    setQuery(initialArea);
    const places = searchVendorMapPlaces(initialArea);
    setResults(places);
    if (places[0] && !value) setView({ lat: places[0].lat, lng: places[0].lng, zoom: 15 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialArea]);

  const centreOn = (place: MapPlace) => {
    setView({ lat: place.lat, lng: place.lng, zoom: 16 });
    setMsg(`Map centred on ${place.label}. Now click your exact shop building to drop the pin.`);
  };

  const search = async () => {
    const q = query.trim();
    if (!q) { setResults(searchVendorMapPlaces("")); return; }
    const local = searchVendorMapPlaces(q);
    setResults(local);
    if (local.length && local[0].label.toLowerCase().startsWith(q.toLowerCase())) {
      centreOn(local[0]);
      return;
    }
    // One explicit search tap only (never autocomplete): Nepal-only
    // OpenStreetMap Nominatim, cached, at most 1 request/second.
    const cacheKey = `sg-place-search:v1:${q.toLowerCase()}`;
    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const places = parseNominatimResults(JSON.parse(cached));
        if (places.length) { setResults(places); centreOn(places[0]); return; }
      }
      setBusy(true);
      const last = Number(localStorage.getItem("sg-place-search:last") ?? 0);
      const wait = Math.max(0, 1000 - (Date.now() - last));
      if (wait) await new Promise((r) => setTimeout(r, wait));
      localStorage.setItem("sg-place-search:last", String(Date.now()));
      const res = await fetch(nominatimSearchUrl(q), { headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(`search ${res.status}`);
      const json = await res.json();
      localStorage.setItem(cacheKey, JSON.stringify(json));
      const places = parseNominatimResults(json);
      if (!places.length) {
        setMsg(local.length ? "Pick an area below, then click your shop."
          : "No place found. Try a nearby chowk/landmark, or paste a Google Maps link below.");
        return;
      }
      setResults(places);
      centreOn(places[0]);
    } catch {
      setMsg(local.length ? "Map search is busy — pick an area below, then click your shop."
        : "Map search unavailable right now. Paste a Google Maps link / Plus Code below, or drag the map and click your shop.");
    } finally { setBusy(false); }
  };

  const applyPaste = async () => {
    const text = paste.trim();
    if (!text) return;
    let parsed = parseLocationInput(text, view);
    if (!parsed && isGoogleShortMapLink(text)) {
      try {
        setBusy(true);
        const resolved = await post<any>("/vendor/location/resolve-link", { url: text });
        parsed = resolved.pin ?? null;
      } catch (e: any) {
        setMsg(e.message || "Could not open that short link. Open it in Google Maps, then copy the full link, Plus Code, or coordinates.");
        return;
      } finally { setBusy(false); }
    }
    if (!parsed) {
      setMsg("No exact pin found in that text. Paste a Google Maps link, a Plus Code (e.g. P8M2+GFM Balaju), or coordinates (27.73205, 85.304).");
      return;
    }
    if (parsed.outsideNepal) {
      setMsg(`That pin (${parsed.plusCode}) is outside Nepal — Nearby in Nepal would never show your deals. Search your shop area above and click the shop instead.`);
      return;
    }
    onChange({ lat: parsed.lat, lng: parsed.lng });
    setView({ lat: parsed.lat, lng: parsed.lng, zoom: 17 });
    setMsg(`Pin set ✓ ${parsed.plusCode}${parsed.note ? ` — ${parsed.note}` : ""}`);
  };

  const pinPos = value ? pinPositionInMap(view, value, size.width, size.height) : null;
  return <div className="pt-pin-picker">
    <div className="pt-pin-search">
      <label>Search area / landmark
        <input value={query} onChange={(e) => { queryTouchedRef.current = true; setQuery(e.target.value); setResults(searchVendorMapPlaces(e.target.value)); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void search(); } }}
          placeholder="Balaju, Thamel, Patan…" autoComplete="off" />
      </label>
      <button type="button" className="pt-btn-ghost" disabled={busy} onClick={() => void search()}>
        {busy ? "Searching…" : "🔎 Search map"}</button>
    </div>
    {results.length > 0 && <div className="pt-pin-results" aria-label="Map search results">
      {results.slice(0, 6).map((place) => <button type="button" key={place.id}
        className="pt-pin-result" onClick={() => centreOn(place)}>📍 {place.label}</button>)}
    </div>}
    <div className="pt-pin-map" ref={frameRef}>
      <iframe title="Shop location map — click your exact shop" loading="lazy"
        src={osmEmbedUrl(view, size.width, size.height)} />
      <div className="pt-pin-overlay" role="button" tabIndex={0}
        aria-label="Map. Click your exact shop to drop the pin. Drag to move the map."
        onPointerDown={(e) => { dragRef.current = { x: e.clientX, y: e.clientY }; }}
        onPointerUp={(e) => {
          const start = dragRef.current; dragRef.current = null;
          if (!start) return;
          const dx = e.clientX - start.x, dy = e.clientY - start.y;
          if (Math.hypot(dx, dy) > 6) { setView((v) => panMapView(v, dx, dy)); return; }
          const rect = frameRef.current!.getBoundingClientRect();
          const pin = pointFromMapClick(view, rect.width, rect.height,
            e.clientX - rect.left, e.clientY - rect.top);
          if (isOutsideNepalPin(pin.lat, pin.lng)) {
            setMsg(`That pin (${encodePlusCode(pin.lat, pin.lng)}) is outside Nepal — search your shop area and click the shop instead.`);
            return;
          }
          onChange(pin);
          setMsg(`Pin dropped ✓ ${encodePlusCode(pin.lat, pin.lng)} — zoom in and click again if it is not exactly on your shop.`);
        }}
        onKeyDown={(e) => {
          const step = 60;
          if (e.key === "ArrowLeft") setView((v) => panMapView(v, step, 0));
          else if (e.key === "ArrowRight") setView((v) => panMapView(v, -step, 0));
          else if (e.key === "ArrowUp") setView((v) => panMapView(v, 0, step));
          else if (e.key === "ArrowDown") setView((v) => panMapView(v, 0, -step));
          else if (e.key === "Enter") {
            if (isOutsideNepalPin(view.lat, view.lng)) {
              setMsg("Map centre is outside Nepal — search your shop area first.");
              e.preventDefault(); return;
            }
            onChange({ lat: view.lat, lng: view.lng });
            setMsg(`Pin set at map centre ✓ ${encodePlusCode(view.lat, view.lng)}`);
          } else return;
          e.preventDefault();
        }}>
        {pinPos && <span className="pt-pin-marker" style={{ left: `${pinPos.leftPct}%`, top: `${pinPos.topPct}%` }}>📍</span>}
      </div>
      <div className="pt-pin-zoom">
        <button type="button" aria-label="Zoom in" onClick={() => setView((v) => ({ ...v, zoom: Math.min(19, v.zoom + 1) }))}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => setView((v) => ({ ...v, zoom: Math.max(11, v.zoom - 1) }))}>−</button>
      </div>
    </div>
    <p className="pt-muted pt-pin-help">Click your exact shop to drop the pin · drag to move map · +/− to zoom.
      Map © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> — no API key, no billing.</p>
    <div className="pt-pin-paste">
      <label>Or paste Google Maps link / Plus Code / coordinates
        <input value={paste} onChange={(e) => setPaste(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void applyPaste(); } }}
          placeholder="maps.app.goo.gl/… · P8M2+GFM Balaju · 27.73205, 85.304" autoComplete="off" />
      </label>
      <button type="button" className="pt-btn-ghost" disabled={busy || !paste.trim()} onClick={() => void applyPaste()}>Use this pin</button>
      <button type="button" className="pt-btn-ghost" onClick={() => {
        if (!navigator.geolocation) { setMsg("No GPS on this device — search the map or paste a link."); return; }
        navigator.geolocation.getCurrentPosition((pos) => {
          const pin = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          if (isOutsideNepalPin(pin.lat, pin.lng)) {
            setMsg(`Your GPS is outside Nepal (${encodePlusCode(pin.lat, pin.lng)}) — that pins where you are, not your shop. Search your shop area above (e.g. Thamel) and click the shop building instead.`);
            return;
          }
          onChange(pin); setView({ ...pin, zoom: 17 });
          setMsg(`GPS pin set ✓ ${encodePlusCode(pin.lat, pin.lng)}`);
        }, () => setMsg("Location denied. On a laptop, search Balaju/your area above and click your shop instead."),
        { timeout: 10000 });
      }}>📍 Use my GPS</button>
    </div>
    {value
      ? <p className="pt-pin-selected">{isOutsideNepalPin(value.lat, value.lng)
          ? <>⚠ Saved pin is outside Nepal — it will not show in Nearby. Search your shop area and click the shop to fix it. </>
          : null}📍 Pin: <strong>{value.lat.toFixed(6)}, {value.lng.toFixed(6)}</strong>
          {" "}· Plus Code <strong>{encodePlusCode(value.lat, value.lng)}</strong>
          {" "}· <a href={`https://www.google.com/maps/search/?api=1&query=${value.lat},${value.lng}`}
            target="_blank" rel="noreferrer">Check in Google Maps ↗</a></p>
      : <p className="pt-muted">No pin selected yet — search your area, then click your shop.</p>}
    {msg && <p className={/outside Nepal|No exact|No place|denied|busy|unavailable|Could not/.test(msg) ? "pt-error" : "pt-ok"} role="status">{msg}</p>}
  </div>;
}
