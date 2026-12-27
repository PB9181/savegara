import { useEffect, useMemo, useState } from "react";
import {
  fetchCategories, fetchLocationPresets, fetchNearby, fetchReferralMe, formatNpr,
  type ApiCategory, type Deal,
} from "../shared/api";

/** Nearby deals: GPS (permission-first, coordinates never stored by the
 *  server), preset areas for searching elsewhere, radius in miles or km,
 *  schematic pin map + list with distances + directions links. */
export function Nearby({ onOpen }: { onOpen: (d: Deal) => void }) {
  const [presets, setPresets] = useState<{ id: string; label: string }[]>([]);
  const [preset, setPreset] = useState("thamel");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [unit, setUnit] = useState<"mi" | "km">("mi");
  const [radius, setRadius] = useState(5);
  const [custom, setCustom] = useState("");
  const [deals, setDeals] = useState<Deal[] | null>(null);
  const [unlocated, setUnlocated] = useState(0);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchLocationPresets().then((r) => setPresets(r.presets)).catch(() => {});
  }, []);

  const search = async (useCoords: { lat: number; lng: number } | null, presetId: string) => {
    setBusy(true); setMsg("");
    const r = custom ? parseFloat(custom) : radius;
    try {
      const result = await fetchNearby(useCoords
        ? { ...useCoords, ...(unit === "mi" ? { radiusMiles: r } : { radiusKm: r }) }
        : { preset: presetId, ...(unit === "mi" ? { radiusMiles: r } : { radiusKm: r }) });
      setDeals(result.deals); setUnlocated(result.unlocatedLiveDeals);
      if (!result.deals.length)
        setMsg("No located deals inside that radius yet — try a bigger radius or another area.");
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
        setCoords(c); void search(c, preset);
      },
      () => { setBusy(false); setMsg("Location permission denied — no problem, pick an area below instead."); },
      { timeout: 10000 },
    );
  };

  const pins = useMemo(() => {
    const located = (deals ?? []).filter((d) => d.latitude != null && d.longitude != null);
    if (!located.length) return [];
    const lats = located.map((d) => d.latitude!), lngs = located.map((d) => d.longitude!);
    const minLat = Math.min(...lats), maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
    const span = (a: number, b: number) => Math.max(0.01, b - a);
    return located.map((d) => ({
      deal: d,
      x: 8 + ((d.longitude! - minLng) / span(minLng, maxLng)) * 84,
      y: 92 - ((d.latitude! - minLat) / span(minLat, maxLat)) * 84,
    }));
  }, [deals]);

  return (
    <section className="sg-panel">
      <h1>📍 Nearby deals</h1>
      <p className="sg-muted">
        Your GPS is used only to calculate distances for this search — SaveGara
        does not store your location. Or search another area.
      </p>
      <div className="sg-row">
        <button className="sg-btn-primary" disabled={busy} onClick={useGps}>
          {busy ? "Locating…" : "Use my GPS location"}
        </button>
        <label>Or area{" "}
          <select value={preset} onChange={(e) => { setPreset(e.target.value); setCoords(null); }}>
            {presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <button className="sg-btn-ghost" disabled={busy}
          onClick={() => void search(coords, preset)}>Search {coords ? "from my GPS" : "this area"}</button>
      </div>
      <div className="sg-chip-rail" aria-label="Radius">
        {[1, 3, 5, 10, 25].map((r) => (
          <button key={r} className={radius === r && !custom ? "sg-chip active" : "sg-chip"}
            onClick={() => { setRadius(r); setCustom(""); }}>{r} {unit}</button>
        ))}
        <button className="sg-chip" onClick={() => setUnit(unit === "mi" ? "km" : "mi")}>
          Unit: {unit === "mi" ? "miles" : "km"} ⇄
        </button>
        <input type="number" min="0.1" step="0.5" placeholder={`Custom ${unit}`}
          value={custom} onChange={(e) => setCustom(e.target.value)}
          aria-label={`Custom radius in ${unit}`} style={{ width: 110 }} />
      </div>
      {msg && <p className="sg-muted" role="status">{msg}</p>}
      {deals && deals.length > 0 && (
        <>
          <div className="sg-nearby-map" role="img" aria-label="Schematic map of nearby deal pins">
            <span className="sg-map-centre" title="Search centre">◎</span>
            {pins.map(({ deal, x, y }) => (
              <button key={deal.id} className="sg-map-pin" style={{ left: `${x}%`, top: `${y}%` }}
                title={`${deal.title} · ${deal.distanceKm} km`}
                onClick={() => onOpen(deal)}>📍</button>
            ))}
            <small>Schematic pin map — tap a pin, or Directions for the real map.</small>
          </div>
          <div className="sg-deal-grid">
            {deals.map((d) => (
              <article key={d.id} className="sg-claim-card">
                <h3>{d.title}</h3>
                <p className="sg-muted">{d.vendorName} · {d.area || d.city}</p>
                <p><strong>{formatNpr(d.dealPricePaisa)}</strong>{" "}
                  <s>{formatNpr(d.normalPricePaisa)}</s> · {d.discountPct}% off</p>
                <p>📍 {unit === "mi" ? `${d.distanceMiles} miles` : `${d.distanceKm} km`} away</p>
                <div className="sg-row">
                  <button className="sg-btn-primary" onClick={() => onOpen(d)}>View deal</button>
                  {d.latitude != null && (
                    <a className="sg-btn-ghost" target="_blank" rel="noreferrer"
                      href={`https://www.google.com/maps/dir/?api=1&destination=${d.latitude},${d.longitude}`}>
                      Directions ↗</a>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
      {unlocated > 0 && (
        <p className="sg-muted">{unlocated} live deal{unlocated === 1 ? "" : "s"} not shown here —
          the vendor has not added branch coordinates yet.</p>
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
  if (tree === null) return <section className="sg-panel"><p className="sg-muted">Loading categories…</p></section>;
  return (
    <section className="sg-panel">
      <h1>Categories</h1>
      <p className="sg-muted">Tap a category — subcategories roll up into their parent.</p>
      <div className="sg-cat-grid">
        {tree.map((cat) => (
          <div key={cat.id} className="sg-cat-card">
            <button className="sg-cat-main" onClick={() => onPick(cat.slug)}>
              {cat.imageUrl
                ? <img src={cat.imageUrl} alt="" className="sg-cat-img" />
                : <span className="sg-cat-icon" aria-hidden>{cat.icon ?? "🎟️"}</span>}
              <strong>{cat.name}</strong>
              <small>{cat.dealCount ?? 0} live deal{(cat.dealCount ?? 0) === 1 ? "" : "s"}</small>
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
