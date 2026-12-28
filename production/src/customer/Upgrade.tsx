import { useEffect, useMemo, useRef, useState } from "react";
import {
  createAddress, deleteAddress, fetchAddresses, fetchCategories, fetchLocationPresets,
  fetchNearby, fetchReferralMe, fetchSiteStatus,
  type ApiCategory, type Deal, type SavedAddress,
} from "../shared/api";
import { encodePlusCode } from "../shared/address";
import { CATEGORIES, NEARBY_HELP_DEFAULT } from "../shared/api";
import { DealCard } from "./DealCard";
import { clusterNearbyPins, fitNearbyMapView, osmEmbedUrl, pinPositionInMap } from "../shared/location-input";
import {
  RADIUS_PRESETS_MI, presetLabel, effectiveRadius, switchRadiusUnit, stableCategoryOrder,
  parseStoredNearbyRadius, serializeNearbyRadius, NEARBY_RADIUS_STORAGE_KEY,
  type NearbyRadiusState,
} from "../shared/interface";

/** Nearby deals: GPS (permission-first, coordinates never stored by the
 *  server), preset areas for searching elsewhere, radius in miles or km,
 *  real OpenStreetMap frame + clustered deal pins + list/directions. */
export function Nearby({ onOpen, embedded = false }: { onOpen: (d: Deal) => void; embedded?: boolean }) {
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
  const [, setUnlocated] = useState(0);
  const [unlocatedDeals, setUnlocatedDeals] = useState<Deal[]>([]);
  const [msg, setMsg] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  // Unpinned deals are hidden by default: radius results are strict.
  const [showUnlocated, setShowUnlocated] = useState(false);
  const [unlocatedCount, setUnlocatedCount] = useState(0);
  // Owner-editable in Nexus (Dev/QA → Site text); short default otherwise.
  const [helpText, setHelpText] = useState(NEARBY_HELP_DEFAULT);
  const [centre, setCentre] = useState<{ lat: number; lng: number; label?: string } | null>(null);
  const [radiusKm, setRadiusKm] = useState(8.05);
  const [openCluster, setOpenCluster] = useState<string | null>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const [mapSize, setMapSize] = useState({ width: 1000, height: 320 });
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
    fetchSiteStatus().then((r) => { if (r.nearbyHelpText) setHelpText(r.nearbyHelpText); }).catch(() => {});
  }, []);

  useEffect(() => {
    fetchLocationPresets().then((r) => setPresets(r.presets)).catch(() => {});
  }, []);

  // Radius/area/GPS changes detect offers automatically — no extra tap.
  // Debounced so typing a custom radius does not fire per keystroke.
  useEffect(() => {
    const t = window.setTimeout(() => { void search(coords, preset); }, 350);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [radiusState, preset, coords, showUnlocated]);

  const search = async (useCoords: { lat: number; lng: number } | null, presetId: string) => {
    setBusy(true); setMsg("");
    const { value: r, unit: rUnit } = effectiveRadius(radiusState);
    try {
      const result = await fetchNearby(useCoords
        ? { ...useCoords, includeUnlocated: showUnlocated, ...(rUnit === "mi" ? { radiusMiles: r } : { radiusKm: r }) }
        : { preset: presetId, includeUnlocated: showUnlocated, ...(rUnit === "mi" ? { radiusMiles: r } : { radiusKm: r }) });
      setDeals(result.deals); setCentre(result.centre ?? (useCoords ? { ...useCoords } : null));
      setRadiusKm(result.radiusKm); setOpenCluster(null);
      setUnlocated(result.unlocatedLiveDeals);
      setUnlocatedCount(result.unlocatedLiveDeals);
      setUnlocatedDeals(showUnlocated ? (result.unlocatedDeals ?? []) : []);
      const where = useCoords ? "your GPS location" : (result.centre?.label ?? presetId);
      setStatus(result.deals.length
        ? `✓ ${result.deals.length} deal${result.deals.length === 1 ? "" : "s"} within ${r} ${rUnit === "mi" ? "miles" : "km"} of ${where}`
        : `No deals with a map pin within ${r} ${rUnit === "mi" ? "miles" : "km"} of ${where} — widen the radius or pick another area.`);
      if (!result.deals.length) setMsg("");
    } catch (e) {
      setDeals([]); setMsg(e instanceof Error ? e.message : "Nearby search failed.");
    } finally { setBusy(false); }
  };

  const useGps = () => {
    if (!navigator.geolocation) { setMsg("This browser has no GPS — pick an area below."); return; }
    setBusy(true); setMsg("Asking your browser for location…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const c = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCoords(c); // radius effect auto-searches from GPS
      },
      () => { setBusy(false); setMsg("Location permission denied — no problem, pick an area below instead."); },
      { timeout: 10000 },
    );
  };

  const located = useMemo(() => (deals ?? [])
    .filter((d) => d.latitude != null && d.longitude != null)
    .map((deal) => ({ deal, lat: deal.latitude!, lng: deal.longitude! })), [deals]);
  const clusters = useMemo(() => clusterNearbyPins(located), [located]);
  const mapView = centre && located.length
    ? fitNearbyMapView(centre, located, radiusKm, mapSize.width, mapSize.height) : null;
  const centrePos = mapView && centre
    ? pinPositionInMap(mapView, centre, mapSize.width, mapSize.height) : null;

  return (
    <section className={embedded ? "sg-panel sg-nearby-home" : "sg-panel"} id="sg-nearby" aria-label="Nearby deals">
      {embedded ? <h2 className="sg-section-title">📍 Deals near you</h2> : <h1>📍 Nearby deals</h1>}
      <p className="sg-muted">{helpText}</p>
      <div className="sg-row sg-nearby-controls">
        <button className="sg-btn-primary" disabled={busy} aria-busy={busy} onClick={useGps}>
          {busy ? "Locating…" : "Use my GPS location"}
        </button>
        <label className="sg-nearby-area">Or area{" "}
          <select className="sg-nearby-select" value={preset} disabled={busy}
            onChange={(e) => { setPreset(e.target.value); setCoords(null); }}>
            {presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <button className="sg-btn-ghost" disabled={busy} aria-busy={busy}
          onClick={() => void search(coords, preset)}>Search {coords ? "from my GPS" : "this area"}</button>
      </div>
      <div className="sg-chip-rail" aria-label="Radius">
        {RADIUS_PRESETS_MI.map((_, idx) => (
          <button key={idx} aria-pressed={presetIdx === idx && !custom} disabled={busy}
            className={presetIdx === idx && !custom ? "sg-chip active" : "sg-chip"}
            onClick={() => setRadiusState((s) => ({ ...s, presetIdx: idx, custom: "" }))}>
            {presetLabel(idx, unit)}</button>
        ))}
        <button className="sg-chip" disabled={busy}
          aria-label="Switch radius unit (same distance, converted label)"
          onClick={() => setRadiusState((s) => switchRadiusUnit(s))}>
          Unit: {unit === "mi" ? "miles" : "km"} ⇄
        </button>
        <input type="number" min="0.1" step="0.5" placeholder={`Custom ${unit}`}
          className="sg-nearby-custom" disabled={busy}
          value={custom}
          onChange={(e) => setRadiusState((s) => ({ ...s, custom: e.target.value }))}
          aria-label={`Custom radius in ${unit}`} />
      </div>
      {busy && <p className="sg-muted" role="status">Checking deals inside your radius…</p>}
      {!busy && status && <p className="sg-nearby-status" role="status">{status}</p>}
      {msg && <p className="sg-muted" role="status">{msg}</p>}
      {deals && deals.length > 0 && (
        <>
          {mapView && (
            <div className="sg-nearby-map" ref={mapRef}>
              <iframe title="Map of nearby SaveGara deals" loading="lazy"
                src={osmEmbedUrl(mapView, mapSize.width, mapSize.height)} />
              <div className="sg-nearby-map-overlay">
                {centrePos && <span className="sg-map-centre" title="Search centre"
                  style={{ left: `${centrePos.leftPct}%`, top: `${centrePos.topPct}%` }}>◎</span>}
                {clusters.map((cluster) => {
                  const pos = pinPositionInMap(mapView, cluster, mapSize.width, mapSize.height);
                  if (!pos) return null;
                  const key = `${cluster.lat.toFixed(5)},${cluster.lng.toFixed(5)}`;
                  const first = cluster.items[0].deal;
                  return <button key={key} type="button"
                    className={"sg-map-pin" + (cluster.items.length > 1 ? " is-cluster" : "")}
                    style={{ left: `${pos.leftPct}%`, top: `${pos.topPct}%` }}
                    aria-label={cluster.items.length > 1
                      ? `${cluster.items.length} deals at ${first.vendorName ?? "this place"}`
                      : `${first.title}, ${first.distanceKm} kilometres away`}
                    title={cluster.items.length > 1
                      ? `${cluster.items.length} deals here — tap to choose`
                      : `${first.title} · ${first.distanceKm} km`}
                    onClick={() => cluster.items.length > 1
                      ? setOpenCluster(openCluster === key ? null : key) : onOpen(first)}>
                    <span aria-hidden>📍</span>
                    {cluster.items.length > 1 && <b>{cluster.items.length}</b>}
                  </button>;
                })}
              </div>
              <small>Map © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
                {" "}· ◎ search centre · tap a pin{clusters.some((c) => c.items.length > 1) ? " · numbered pin = several deals at one place" : ""}</small>
            </div>
          )}
          {openCluster && (() => {
            const cluster = clusters.find((c) => `${c.lat.toFixed(5)},${c.lng.toFixed(5)}` === openCluster);
            if (!cluster) return null;
            return <div className="sg-map-cluster-list" role="group" aria-label="Deals at this pin">
              <strong>{cluster.items.length} deals at {cluster.items[0].deal.vendorName ?? "this place"}</strong>
              {cluster.items.map(({ deal }) => <button key={deal.id} type="button" onClick={() => onOpen(deal)}>
                {deal.title} · {unit === "mi" ? `${deal.distanceMiles} miles` : `${deal.distanceKm} km`} away →
              </button>)}
            </div>;
          })()}
          <div className="sg-deal-grid">
            {deals.map((d) => (
              <DealCard key={d.id} deal={d} onOpen={() => onOpen(d)}
                distanceLabel={`📍 ${unit === "mi" ? `${d.distanceMiles} miles` : `${d.distanceKm} km`} away`}
                directionsUrl={d.latitude != null
                  ? `https://www.google.com/maps/dir/?api=1&destination=${d.latitude},${d.longitude}`
                  : d.address?.directionsUrl} />
            ))}
          </div>
        </>
      )}
      {unlocatedCount > 0 && (
        <p className="sg-row">
          <button type="button" className="sg-btn-ghost" aria-expanded={showUnlocated}
            onClick={() => setShowUnlocated((v) => !v)}>
            {showUnlocated ? "Hide" : "Show"} {unlocatedCount} live deal{unlocatedCount === 1 ? "" : "s"} without a map pin
            (not radius-checked — may be far away)
          </button>
        </p>
      )}
      {showUnlocated && unlocatedDeals.length > 0 && (
        <>
          <h2>Outside radius check — no map pin yet</h2>
          <p className="sg-muted">These vendors have not dropped a GPS pin yet, so no distance
            is shown (never guessed). Area, landmark and directions still work.</p>
          <div className="sg-deal-grid">
            {unlocatedDeals.map((d) => (
              <DealCard key={d.id} deal={d} onOpen={() => onOpen(d)}
                distanceLabel={d.areaMatch ? "📍 In this area · no map pin yet" : "📍 No map pin yet"}
                directionsUrl={d.address?.directionsUrl} />
            ))}
          </div>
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
  const [data, setData] = useState<any>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { fetchReferralMe().then(setData).catch(() => setData(null)); }, []);
  if (!data) return null;
  const link = `${window.location.origin}/?ref=${data.referralCode}`;
  return (
    <section className="sg-panel">
      <h2>🎁 Invite friends, both earn points</h2>
      <p className="sg-muted">{data.how}</p>
      <p>Your code: <strong>{data.referralCode}</strong> · Invited {data.invited} ·
        Pending {data.pending} · Rewarded {data.rewarded} · Earned {data.pointsEarned} pts</p>
      <div className="sg-row">
        <button className="sg-btn-ghost" onClick={async () => {
          try { await navigator.clipboard.writeText(link); setCopied(true); } catch { /* manual copy */ }
        }}>{copied ? "Link copied ✓" : "Copy invite link"}</button>
        <span className="sg-muted">{link}</span>
      </div>
    </section>
  );
}

/** Customer saved addresses — Nepal free-pin: GPS pin + municipality/ward/
 *  tole/landmark/directions + Plus Code. No postcode, no paid Maps API. */
export function AddressBook() {
  const [list, setList] = useState<SavedAddress[] | null>(null);
  const [form, setForm] = useState({ label: "Home", area: "", municipality: "", ward: "",
    tole: "", landmark: "", directionsNote: "", lat: "", lng: "" });
  const [msg, setMsg] = useState("");
  const load = () => fetchAddresses().then((r) => setList(r.addresses)).catch(() => setList([]));
  useEffect(() => { void load(); }, []);
  const pin = () => {
    if (!navigator.geolocation) { setMsg("No GPS in this browser — type area/landmark instead."); return; }
    setMsg("Getting your pin…");
    navigator.geolocation.getCurrentPosition(
      (pos) => { setForm((f) => ({ ...f, lat: String(pos.coords.latitude), lng: String(pos.coords.longitude) }));
        setMsg("Pin dropped ✓ Plus Code fills itself."); },
      () => setMsg("Location denied — area + landmark still works."),
      { timeout: 10000 });
  };
  const plus = form.lat && form.lng ? encodePlusCode(parseFloat(form.lat), parseFloat(form.lng)) : "";
  const save = async () => {
    try {
      await createAddress({ label: form.label, area: form.area || undefined,
        municipality: form.municipality || undefined, ward: form.ward || undefined,
        tole: form.tole || undefined, landmark: form.landmark || undefined,
        directionsNote: form.directionsNote || undefined,
        lat: form.lat ? parseFloat(form.lat) : undefined,
        lng: form.lng ? parseFloat(form.lng) : undefined, isDefault: (list?.length ?? 0) === 0 });
      setMsg("Address saved ✓"); void load();
    } catch (e) { setMsg(e instanceof Error ? e.message : "Save failed"); }
  };
  return (
    <section className="sg-panel">
      <h2>📍 My addresses</h2>
      <p className="sg-muted">Nepal has no postcode for most homes — SaveGara uses a GPS pin +
        ward/tole + landmark + Plus Code, so riders and vendors can actually find you.</p>
      {list === null ? <p className="sg-muted">Loading…</p> : list.map((a) => (
        <p key={a.id}><strong>{a.label}</strong>{a.isDefault ? " · default" : ""} — {a.formatted}{" "}
          <a href={a.directionsUrl} target="_blank" rel="noreferrer">Directions ↗</a>{" "}
          <button className="sg-btn-ghost" onClick={async () => { await deleteAddress(a.id); void load(); }}>Delete</button></p>
      ))}
      <div className="sg-filter-grid">
        <label>Label<input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></label>
        <label>Area<input value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} placeholder="Thamel" /></label>
        <label>Municipality<input value={form.municipality} onChange={(e) => setForm({ ...form, municipality: e.target.value })} placeholder="Kathmandu Metropolitan" /></label>
        <label>Ward<input value={form.ward} onChange={(e) => setForm({ ...form, ward: e.target.value })} placeholder="26" /></label>
        <label>Tole<input value={form.tole} onChange={(e) => setForm({ ...form, tole: e.target.value })} placeholder="Jyatha Tole" /></label>
        <label>Landmark<input value={form.landmark} onChange={(e) => setForm({ ...form, landmark: e.target.value })} placeholder="Near Garden of Dreams gate" /></label>
        <label>Directions note<input value={form.directionsNote} onChange={(e) => setForm({ ...form, directionsNote: e.target.value })} placeholder="Blue gate, 2nd floor" /></label>
      </div>
      <div className="sg-row">
        <button className="sg-btn-ghost" onClick={pin}>📍 Drop my GPS pin</button>
        {plus && <span>Plus Code: <strong>{plus}</strong></span>}
        <button className="sg-btn-primary" onClick={() => void save()}>Save address</button>
      </div>
      {msg && <p className="sg-muted" role="status">{msg}</p>}
    </section>
  );
}
