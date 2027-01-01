import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  fetchCategories, fetchDealDetail, fetchLocationPresets, fetchNearby, fetchReferralMe,
  type ApiCategory, type Deal,
} from "../shared/api";
import { CATEGORIES } from "../shared/api";
import { useText } from "../shared/SiteText";
import { DealCard } from "./DealCard";
import { DealPagination, useDealPageSize } from "./Pagination";
import { remapDealPage } from "../shared/layout";
import {
  clusterNearbyPins, fitNearbyMapView, focusMapOnPin, NEARBY_MAP_ZOOM_MAX, NEARBY_MAP_ZOOM_MIN,
  osmEmbedUrl, panMapView, pinPositionInMap, zoomMapView,
} from "../shared/location-input";
import {
  RADIUS_PRESETS_MI, presetLabel, effectiveRadius, switchRadiusUnit, stableCategoryOrder,
  parseStoredNearbyRadius, serializeNearbyRadius, NEARBY_RADIUS_STORAGE_KEY,
  type NearbyRadiusState,
} from "../shared/interface";

/** Nearby deals: GPS (permission-first, coordinates never stored by the
 *  server), preset areas for searching elsewhere, radius in miles or km,
 *  real OpenStreetMap frame + clustered deal pins + list/directions. */
interface NearbyMapPin {
  dealId: string;
  title: string;
  vendorName?: string;
  lat: number;
  lng: number;
  distanceKm: number;
  distanceMiles?: number;
}

export function Nearby({ onOpen, embedded = false }: { onOpen: (d: Deal) => void; embedded?: boolean }) {
  const t = useText();
  const [presets, setPresets] = useState<{ id: string; label: string }[]>([]);
  const [preset, setPreset] = useState("thamel");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  // Radius selection is by preset index (physical distance), persisted so
  // unit switches and reloads keep the same selection highlighted.
  const [radiusState, setRadiusState] = useState<NearbyRadiusState>(() => {
    try { return parseStoredNearbyRadius(window.localStorage.getItem(NEARBY_RADIUS_STORAGE_KEY)); }
    catch { return parseStoredNearbyRadius(null); }
  });
  const { unit, presetIdx, custom } = radiusState;
  useEffect(() => {
    try { window.localStorage.setItem(NEARBY_RADIUS_STORAGE_KEY, serializeNearbyRadius(radiusState)); }
    catch { /* private mode: selection simply won't persist */ }
  }, [radiusState]);
  const [deals, setDeals] = useState<Deal[] | null>(null);
  const [pins, setPins] = useState<NearbyMapPin[]>([]);
  const [, setUnlocated] = useState(0);
  const [unlocatedDeals, setUnlocatedDeals] = useState<Deal[]>([]);
  const [msg, setMsg] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  // Unpinned deals are hidden by default: radius results are strict.
  const [showUnlocated, setShowUnlocated] = useState(false);
  const [unlocatedCount, setUnlocatedCount] = useState(0);
  const [centre, setCentre] = useState<{ lat: number; lng: number; label?: string } | null>(null);
  const [radiusKm, setRadiusKm] = useState(8.05);
  const [openCluster, setOpenCluster] = useState<string | null>(null);
  // Pin tap focuses the shop address. The deal opens from this card or the list.
  const [focusedPin, setFocusedPin] = useState<NearbyMapPin | null>(null);
  // User zoom from the map buttons. Null means the fitted opening view.
  // Wheel, pinch, double-tap, and hover never change zoom.
  const [mapZoom, setMapZoom] = useState<number | null>(null);
  // User pan from press-and-drag. Null means the fitted opening centre.
  const [mapPan, setMapPan] = useState<{ lat: number; lng: number } | null>(null);
  const [dragPx, setDragPx] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const mapFitKey = useRef("");
  const skipPinClick = useRef(false);
  const panDrag = useRef<{
    pointerId: number; x: number; y: number; t: number; type: string;
    panning: boolean; scrollIntent: boolean;
  } | null>(null);
  const dealPageSize = useDealPageSize();
  const prevDealPageSize = useRef(dealPageSize);
  useEffect(() => {
    const from = prevDealPageSize.current;
    if (from === dealPageSize) return;
    prevDealPageSize.current = dealPageSize;
    setNearbyPage((page) => remapDealPage(page, from, dealPageSize));
    setUnlocatedPage((page) => remapDealPage(page, from, dealPageSize));
  }, [dealPageSize]);
  const [nearbyPage, setNearbyPage] = useState(1);
  const [totalNearby, setTotalNearby] = useState(0);
  const [unlocatedPage, setUnlocatedPage] = useState(1);
  const mapRef = useRef<HTMLDivElement>(null);
  const searchSeq = useRef(0);
  const [mapSize, setMapSize] = useState({ width: 1000, height: 420 });
  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const update = () => setMapSize({ width: Math.max(300, el.clientWidth), height: Math.max(220, el.clientHeight) });
    update();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [deals?.length]);
  useEffect(() => {
    fetchLocationPresets().then((r) => setPresets(r.presets)).catch(() => {});
  }, []);

  // Radius/area/GPS changes detect offers automatically — no extra tap.
  // Debounced so typing a custom radius does not fire per keystroke.
  useEffect(() => {
    const t = window.setTimeout(() => { void search(coords, preset); }, 350);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [radiusState, preset, coords, showUnlocated, nearbyPage, unlocatedPage, dealPageSize]);

  const search = async (useCoords: { lat: number; lng: number } | null, presetId: string,
    page = nearbyPage, unlocated = unlocatedPage) => {
    const seq = ++searchSeq.current;
    setBusy(true); setMsg("");
    const { value: r, unit: rUnit } = effectiveRadius(radiusState);
    try {
      const result = await fetchNearby(useCoords
        ? { ...useCoords, includeUnlocated: showUnlocated, page, unlocatedPage: unlocated, limit: dealPageSize,
            ...(rUnit === "mi" ? { radiusMiles: r } : { radiusKm: r }) }
        : { preset: presetId, includeUnlocated: showUnlocated, page, unlocatedPage: unlocated, limit: dealPageSize,
            ...(rUnit === "mi" ? { radiusMiles: r } : { radiusKm: r }) });
      if (searchSeq.current !== seq) return;
      setDeals(result.deals.slice(0, dealPageSize));
      setPins((result.pins ?? []).flatMap((pin) => pin.lat == null || pin.lng == null ? [] : [{
        dealId: pin.dealId, title: pin.title, vendorName: pin.vendorName,
        lat: pin.lat, lng: pin.lng, distanceKm: pin.distanceKm, distanceMiles: pin.distanceMiles,
      }]));
      setTotalNearby(result.totalNearby ?? result.deals.length);
      if (result.page && result.page !== page) setNearbyPage(result.page);
      if (result.unlocatedPage && result.unlocatedPage !== unlocated)
        setUnlocatedPage(result.unlocatedPage);
      const nextCentre = result.centre ?? (useCoords ? { ...useCoords } : null);
      const nextFitKey = nextCentre
        ? `${nextCentre.lat},${nextCentre.lng},${result.radiusKm}` : "";
      if (nextFitKey !== mapFitKey.current) {
        mapFitKey.current = nextFitKey;
        setMapZoom(null);
        setMapPan(null);
        setDragPx({ x: 0, y: 0 });
        setFocusedPin(null);
      }
      setCentre(nextCentre);
      setRadiusKm(result.radiusKm); setOpenCluster(null);
      setUnlocated(result.unlocatedLiveDeals);
      setUnlocatedCount(result.unlocatedLiveDeals);
      setUnlocatedDeals(showUnlocated
        ? (result.unlocatedDeals ?? []).slice(0, dealPageSize) : []);
      const where = useCoords ? "your GPS location" : (result.centre?.label ?? presetId);
      const total = result.totalNearby ?? result.deals.length;
      setStatus(total
        ? `✓ ${total} deal${total === 1 ? "" : "s"} within ${r} ${rUnit === "mi" ? "miles" : "km"} of ${where}`
        : `No deals with a map pin within ${r} ${rUnit === "mi" ? "miles" : "km"} of ${where} — widen the radius or pick another area.`);
      if (!total) setMsg("");
    } catch (e) {
      if (searchSeq.current === seq) {
        setDeals([]); setPins([]); setMsg(e instanceof Error ? e.message : "Nearby search failed.");
      }
    } finally { if (searchSeq.current === seq) setBusy(false); }
  };

  const useGps = () => {
    if (!navigator.geolocation) { setMsg("This browser has no GPS — pick an area below."); return; }
    setBusy(true); setMsg("Asking your browser for location…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const c = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setNearbyPage(1); setUnlocatedPage(1);
        setCoords(c); // radius effect auto-searches from GPS
      },
      () => { setBusy(false); setMsg("Location permission denied — no problem, pick an area below instead."); },
      { timeout: 10000 },
    );
  };

  const located = useMemo(() => pins.map((pin) => ({ pin, lat: pin.lat, lng: pin.lng })), [pins]);
  const openPinnedDeal = async (dealId: string) => {
    const listed = deals?.find((deal) => deal.id === dealId);
    if (listed) { onOpen(listed); return; }
    try { onOpen(await fetchDealDetail(dealId)); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Could not open that deal."); }
  };
  const clusters = useMemo(() => clusterNearbyPins(located), [located]);
  const focusPinAddress = (pin: NearbyMapPin) => {
    const currentZoom = mapViewRef.current?.zoom ?? 15;
    const next = focusMapOnPin(pin, currentZoom);
    setMapPan({ lat: next.lat, lng: next.lng });
    setMapZoom(next.zoom);
    setDragPx({ x: 0, y: 0 });
    setFocusedPin(pin);
    setOpenCluster(null);
  };
  const fittedView = centre && located.length
    ? fitNearbyMapView(centre, located, radiusKm, mapSize.width, mapSize.height) : null;
  const mapView = fittedView
    ? {
        lat: mapPan?.lat ?? fittedView.lat,
        lng: mapPan?.lng ?? fittedView.lng,
        zoom: mapZoom ?? fittedView.zoom,
      } : null;
  const mapViewRef = useRef(mapView);
  mapViewRef.current = mapView;
  const zoomBy = (delta: number) => {
    if (!mapView) return;
    setMapZoom(zoomMapView(mapView, delta).zoom);
  };
  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const blockPinchOrPanScroll = (e: TouchEvent) => {
      if (e.touches.length > 1 || panDrag.current?.panning) e.preventDefault();
    };
    el.addEventListener("touchmove", blockPinchOrPanScroll, { passive: false });
    return () => el.removeEventListener("touchmove", blockPinchOrPanScroll);
  }, [deals?.length]);
  const onMapPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(".sg-nearby-map-zoom, .sg-map-pin-card")) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (panDrag.current && panDrag.current.pointerId !== e.pointerId) {
      panDrag.current = null;
      setPanning(false);
      setDragPx({ x: 0, y: 0 });
      return;
    }
    panDrag.current = {
      pointerId: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now(),
      type: e.pointerType, panning: false, scrollIntent: false,
    };
  };
  const onMapPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = panDrag.current;
    if (!drag || drag.pointerId !== e.pointerId || drag.scrollIntent) return;
    if (e.pointerType === "mouse" && e.buttons === 0) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    const dist = Math.hypot(dx, dy);
    if (!drag.panning) {
      if (dist < 8) return;
      if (drag.type === "touch") {
        const sideways = Math.abs(dx) >= Math.abs(dy);
        const clearDrag = Date.now() - drag.t >= 160;
        if (!sideways && !clearDrag) {
          drag.scrollIntent = true;
          return;
        }
      }
      drag.panning = true;
      skipPinClick.current = true;
      setPanning(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    e.preventDefault();
    setDragPx({ x: dx, y: dy });
  };
  const endMapPan = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = panDrag.current;
    panDrag.current = null;
    setPanning(false);
    setDragPx({ x: 0, y: 0 });
    if (!drag || drag.pointerId !== e.pointerId || !drag.panning) {
      window.setTimeout(() => { skipPinClick.current = false; }, 0);
      return;
    }
    const view = mapViewRef.current;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (view && Math.hypot(dx, dy) >= 8) {
      const next = panMapView(view, dx, dy);
      setMapPan({ lat: next.lat, lng: next.lng });
    }
    window.setTimeout(() => { skipPinClick.current = false; }, 0);
  };
  const centrePos = mapView && centre
    ? pinPositionInMap(mapView, centre, mapSize.width, mapSize.height) : null;
  const visibleDealCount = mapView
    ? clusters.reduce((count, cluster) => pinPositionInMap(mapView, cluster, mapSize.width, mapSize.height)
      ? count + cluster.items.length : count, 0)
    : 0;

  return (
    <section className={embedded ? "sg-panel sg-nearby-home" : "sg-panel"} id="sg-nearby" aria-label="Nearby deals">
      {embedded ? <h2 className="sg-section-title">{t("nearby.title")}</h2> : <h1>{t("nearby.title")}</h1>}
      <p className="sg-muted">{t("nearby.help")}</p>
      <div className="sg-row sg-nearby-controls">
        <button className="sg-btn-primary" disabled={busy} aria-busy={busy} onClick={useGps}>
          {busy ? "Locating…" : t("nearby.gpsButton")}
        </button>
        <label className="sg-nearby-area">Or area{" "}
          <select className="sg-nearby-select" value={preset} disabled={busy}
            onChange={(e) => { setPreset(e.target.value); setCoords(null);
              setNearbyPage(1); setUnlocatedPage(1); }}>
            {presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <button className="sg-btn-ghost" disabled={busy} aria-busy={busy}
          onClick={() => { setNearbyPage(1); setUnlocatedPage(1);
            setMapZoom(null); setMapPan(null); setDragPx({ x: 0, y: 0 }); setFocusedPin(null);
            void search(coords, preset, 1, 1); }}>{coords ? "Search from my GPS" : t("nearby.searchArea")}</button>
      </div>
      <div className="sg-chip-rail" aria-label="Radius">
        {RADIUS_PRESETS_MI.map((_, idx) => (
          <button key={idx} aria-pressed={presetIdx === idx && !custom} disabled={busy}
            className={presetIdx === idx && !custom ? "sg-chip active" : "sg-chip"}
            onClick={() => { setNearbyPage(1); setUnlocatedPage(1);
              setRadiusState((s) => ({ ...s, presetIdx: idx, custom: "" })); }}>
            {presetLabel(idx, unit)}</button>
        ))}
        <button className="sg-chip" disabled={busy}
          aria-label="Switch radius unit (same distance, converted label)"
          onClick={() => { setNearbyPage(1); setUnlocatedPage(1);
            setRadiusState((s) => switchRadiusUnit(s)); }}>
          Unit: {unit === "mi" ? "miles" : "km"} ⇄
        </button>
        <input type="number" min="0.1" step="0.5" placeholder={`Custom ${unit}`}
          className="sg-nearby-custom" disabled={busy}
          value={custom}
          onChange={(e) => { setNearbyPage(1); setUnlocatedPage(1);
            setRadiusState((s) => ({ ...s, custom: e.target.value })); }}
          aria-label={`Custom radius in ${unit}`} />
      </div>
      {busy && <p className="sg-muted" role="status">Checking deals inside your radius…</p>}
      {!busy && status && <p className="sg-nearby-status" role="status">{status}</p>}
      {msg && <p className="sg-muted" role="status">{msg}</p>}
      {deals && deals.length > 0 && (
        <>
          {mapView && (
            <div className={"sg-nearby-map" + (panning ? " is-panning" : "")} ref={mapRef}
              onPointerDown={onMapPointerDown} onPointerMove={onMapPointerMove}
              onPointerUp={endMapPan} onPointerCancel={endMapPan}
              onDoubleClick={(e) => e.preventDefault()}>
              <div className="sg-nearby-map-stage"
                style={{ transform: `translate(${dragPx.x}px, ${dragPx.y}px)` }}>
                <iframe title="Map of nearby SaveGara deals" loading="lazy" tabIndex={-1}
                  src={osmEmbedUrl(mapView, mapSize.width, mapSize.height)} />
                <div className="sg-nearby-map-overlay">
                  {centrePos && <span className="sg-map-centre" title="Search centre"
                    style={{ left: `${centrePos.leftPct}%`, top: `${centrePos.topPct}%` }}>◎</span>}
                  {clusters.map((cluster) => {
                    const pos = pinPositionInMap(mapView, cluster, mapSize.width, mapSize.height);
                    if (!pos) return null;
                    const key = `${cluster.lat.toFixed(5)},${cluster.lng.toFixed(5)}`;
                    const first = cluster.items[0].pin;
                    return <button key={key} type="button"
                      className={"sg-map-pin" + (cluster.items.length > 1 ? " is-cluster" : "")}
                      style={{ left: `${pos.leftPct}%`, top: `${pos.topPct}%` }}
                      aria-label={cluster.items.length > 1
                        ? `${cluster.items.length} deals at ${first.vendorName ?? "this place"}`
                        : `${first.title}, ${first.distanceKm} kilometres away`}
                      title={cluster.items.length > 1
                        ? `${cluster.items.length} deals here — tap to choose`
                        : `${first.title} · show this address`}
                      onClick={() => {
                        if (skipPinClick.current) return;
                        cluster.items.length > 1
                          ? setOpenCluster(openCluster === key ? null : key)
                          : focusPinAddress(first);
                      }}>
                      <span aria-hidden>📍</span>
                      {cluster.items.length > 1 && <b>{cluster.items.length}</b>}
                    </button>;
                  })}
                </div>
              </div>
              {/* Blocks the OpenStreetMap embed from hover, wheel, pinch, and double-tap.
                  Press and drag pans. A vertical touch swipe can still scroll the page. */}
              <div className="sg-nearby-map-shield" aria-hidden="true" />
              <div className="sg-nearby-map-zoom" role="group" aria-label="Map zoom">
                <button type="button" aria-label="Zoom in"
                  disabled={mapView.zoom >= NEARBY_MAP_ZOOM_MAX}
                  onClick={() => zoomBy(1)}>+</button>
                <button type="button" aria-label="Zoom out"
                  disabled={mapView.zoom <= NEARBY_MAP_ZOOM_MIN}
                  onClick={() => zoomBy(-1)}>−</button>
              </div>
              {focusedPin && (
                <div className="sg-map-pin-card" role="group" aria-label="Shop address on the map">
                  <strong>{focusedPin.vendorName ?? focusedPin.title}</strong>
                  <span>{focusedPin.title}</span>
                  <button type="button" onClick={() => void openPinnedDeal(focusedPin.dealId)}>Open deal</button>
                  <button type="button" className="sg-map-pin-card-close" aria-label="Close shop address"
                    onClick={() => setFocusedPin(null)}>×</button>
                </div>
              )}
            </div>
          )}
          {mapView && (
            <p className="sg-nearby-map-note">Map © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
              {" "}· ◎ search centre · drag to look around · tap a pin to see the address{clusters.some((c) => c.items.length > 1) ? " · numbered pin = several deals at one place" : ""}
              {visibleDealCount === pins.length
                ? ` · ${pins.length} deal${pins.length === 1 ? "" : "s"} on the map`
                : ` · ${visibleDealCount} of ${pins.length} deals shown · the rest are in the list below`}</p>
          )}
          {openCluster && (() => {
            const cluster = clusters.find((c) => `${c.lat.toFixed(5)},${c.lng.toFixed(5)}` === openCluster);
            if (!cluster) return null;
            return <div className="sg-map-cluster-list" role="group" aria-label="Deals at this pin">
              <strong>{cluster.items.length} deals at {cluster.items[0].pin.vendorName ?? "this place"}</strong>
              {cluster.items.map(({ pin }) => <button key={pin.dealId} type="button" onClick={() => focusPinAddress(pin)}>
                {pin.title} · {unit === "mi" ? `${pin.distanceMiles ?? pin.distanceKm} miles` : `${pin.distanceKm} km`} away →
              </button>)}
            </div>;
          })()}
          <div className="sg-deal-grid" id="sg-nearby-list">
            {deals.slice(0, dealPageSize).map((d) => (
              <DealCard key={d.id} deal={d} onOpen={() => onOpen(d)}
                distanceLabel={`📍 ${unit === "mi" ? `${d.distanceMiles} miles` : `${d.distanceKm} km`} away`} />
            ))}
          </div>
          <DealPagination page={nearbyPage} total={totalNearby} pageSize={dealPageSize} busy={busy}
            label="Nearby deal pages"
            onPage={(page) => { setNearbyPage(page);
              window.setTimeout(() => document.getElementById("sg-nearby-list")
                ?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); }} />
        </>
      )}
      {unlocatedCount > 0 && (
        <p className="sg-row">
          <button type="button" className="sg-btn-ghost" aria-expanded={showUnlocated}
            onClick={() => { setUnlocatedPage(1); setShowUnlocated((v) => !v); }}>
            {showUnlocated ? "Hide" : "Show"} {unlocatedCount} live deal{unlocatedCount === 1 ? "" : "s"} without a map pin
            (not radius-checked — may be far away)
          </button>
        </p>
      )}
      {showUnlocated && unlocatedDeals.length > 0 && (
        <>
          <h2>Outside radius check — no map pin yet</h2>
          <p className="sg-muted">These vendors have not dropped a GPS pin yet, so no distance
            is shown (never guessed). Area and landmark still show; directions are on the deal page.</p>
          <div className="sg-deal-grid" id="sg-unlocated-list">
            {unlocatedDeals.slice(0, dealPageSize).map((d) => (
              <DealCard key={d.id} deal={d} onOpen={() => onOpen(d)}
                distanceLabel={d.areaMatch ? `📍 In this area · ${t("nearby.noPin").toLowerCase()}` : `📍 ${t("nearby.noPin")}`} />
            ))}
          </div>
          <DealPagination page={unlocatedPage} total={unlocatedCount} pageSize={dealPageSize} busy={busy}
            label="Deals without a map pin pages"
            onPage={(page) => { setUnlocatedPage(page);
              window.setTimeout(() => document.getElementById("sg-unlocated-list")
                ?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); }} />
        </>
      )}
    </section>
  );
}

/** Dynamic categories page: admin-managed tree with icons/images/counts. */
export function CategoriesPage({ onPick }: { onPick: (slug: string) => void }) {
  const [tree, setTree] = useState<ApiCategory[] | null>(null);
  useEffect(() => {
    fetchCategories().then((r) => setTree(r.tree)).catch(() => setTree([]));
  }, []);
  if (tree === null) return (
    <section className="sg-panel sg-categories-page" aria-busy="true">
      <h1 className="sg-page-title">Categories</h1>
      <p className="sg-muted">Tap a category — subcategories roll up into their parent.</p>
      <div className="sg-cat-grid" aria-label="Loading categories">
        {[0,1,2,3,4,5,6,7].map((i) => <div key={i} className="sg-skeleton sg-cat-skeleton" />)}
      </div>
    </section>
  );
  const ordered = stableCategoryOrder(tree, CATEGORIES.map((c) => c.slug));
  const liveCount = ordered.filter((c) => (c.dealCount ?? 0) > 0).length;
  return (
    <section className="sg-panel sg-categories-page">
      <h1 className="sg-page-title">Categories</h1>
      <p className="sg-muted">Tap a category — subcategories roll up into their parent.
        {liveCount < ordered.length &&
          <> Categories marked <strong>Coming soon</strong> have no live deals yet.</>}</p>
      <div className="sg-cat-grid">
        {ordered.map((cat) => (
          <div key={cat.id}
            className={"sg-cat-card" + ((cat.dealCount ?? 0) === 0 ? " is-empty" : " is-live")}>
            <button className="sg-cat-main" onClick={() => onPick(cat.slug)}
              aria-label={(cat.dealCount ?? 0) === 0
                ? `${cat.name} — coming soon, no live deals yet` : cat.name}>
              {cat.imageUrl
                ? <img src={cat.imageUrl} alt="" className="sg-cat-img" width={96} height={96} loading="lazy" decoding="async" />
                : <span className="sg-cat-icon" aria-hidden>{cat.icon ?? "🎟️"}</span>}
              <strong>{cat.name}</strong>
              {(cat.dealCount ?? 0) > 0
                ? <small className="sg-cat-live">{cat.dealCount} live deal{cat.dealCount === 1 ? "" : "s"}</small>
                : <small className="sg-cat-soon">Coming soon</small>}
              {cat.description && <small>{cat.description}</small>}
            </button>
            {(cat.children?.length ?? 0) > 0 && (
              <div className="sg-row">
                {cat.children!.map((sub) => (
                  <button key={sub.id} className="sg-chip" onClick={() => onPick(sub.slug)}>
                    {sub.icon ?? ""} {sub.name} ({sub.dealCount ?? 0})
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

export function ReferralCard() {
  const t = useText();
  const [data, setData] = useState<any>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { fetchReferralMe().then(setData).catch(() => setData(null)); }, []);
  if (!data) return null;
  const link = `${window.location.origin}/?ref=${data.referralCode}`;
  const share = async () => {
    const text = `Join SaveGara with my code ${data.referralCode} — we both get 100 points after your first deal.`;
    if (navigator.share) {
      try { await navigator.share({ title: "SaveGara", text, url: link }); return; }
      catch { /* cancelled: fall through to copy */ }
    }
    try { await navigator.clipboard.writeText(`${text} ${link}`); setCopied(true); } catch { /* manual copy */ }
  };
  return (
    <section className="sg-panel sg-profile-card sg-invite-card">
      <div className="sg-profile-head"><h2>{t("invite.title")}</h2><span>+100 pts each</span></div>
<p className="sg-muted">{t("invite.text")}</p>
      <div className="sg-invite-stats" aria-label="Invite progress">
        <div><b>{data.invited}</b><small>Joined</small></div>
        <div><b>{data.pending}</b><small>Waiting</small></div>
        <div><b>{data.rewarded}</b><small>Rewarded</small></div>
        <div><b>{data.pointsEarned}</b><small>Points earned</small></div>
      </div>
      <div className="sg-invite-code"><span>Your code</span><strong>{data.referralCode}</strong></div>
      <div className="sg-row">
        <button className="sg-btn-grab" onClick={() => void share()}>Share invite</button>
        <button className="sg-btn-ghost" onClick={async () => {
          try { await navigator.clipboard.writeText(link); setCopied(true); } catch { /* manual copy */ }
        }}>{copied ? "Link copied ✓" : "Copy link"}</button>
      </div>
    </section>
  );
}
