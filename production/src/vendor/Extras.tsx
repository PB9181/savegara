import { useCallback, useEffect, useState } from "react";
import { api, patch, post, npr, toPaisa, when } from "../shared/portal-api";

/** Batch D vendor extras: analytics, delivery settings, branches/staff/API,
 *  reviews + bill cashback. Nexus audit stays in Nexus. */
function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try { setData(await api<T>(path)); setError(""); } catch (e: any) { setError(e.message); }
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload };
}

export function Analytics() {
  const { data, error } = useLoad<any>("/vendor/analytics");
  if (error) return <section className="pt-card"><p className="pt-error">{error}</p></section>;
  if (!data) return <section className="pt-card"><p className="pt-muted">Loading analytics…</p></section>;
  const maxHour = Math.max(1, ...data.hourly.map((h: any) => h.redeemed));
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return <section className="pt-card"><h2>Sales intelligence</h2>
    <div className="pt-grid">
      {[["Today", data.periods.today], ["7 days", data.periods.week], ["30 days", data.periods.month],
        ["Quarter", data.periods.quarter], ["Year", data.periods.year], ["Total", data.periods.total]].map(([label, p]: any) => (
        <div className="pt-kpi" key={label}><b>{npr(p.salesPaisa)}</b><span>{label} · {p.redeemed} redeemed</span></div>))}
      <div className="pt-kpi"><b>{npr(data.averageOrderPaisa)}</b><span>Average order</span></div>
      <div className="pt-kpi"><b>{data.conversionPct}%</b><span>Claim → redeemed</span></div>
      <div className="pt-kpi"><b>{data.repeatCustomers}</b><span>Repeat customers</span></div>
      <div className="pt-kpi"><b>{data.forecastNext7DaysRedeemed}</b><span>Forecast next 7d redeemed</span></div>
    </div>
    <SalesCharts data={data} />
    <h3>Peak vs off-peak (Kathmandu)</h3>
    <p>🌆 Peak 17:00–21:00: {data.peak.redeemed} redeemed · {npr(data.peak.salesPaisa)}<br />
       🌤️ Off-peak: {data.offPeak.redeemed} redeemed · {npr(data.offPeak.salesPaisa)}</p>
    <h3>Hourly heatmap</h3>
    <div className="pt-heat">{data.hourly.map((h: any) => (
      <div key={h.hour} title={`${h.hour}:00 — ${h.redeemed} redeemed`}
        style={{ opacity: 0.15 + 0.85 * (h.redeemed / maxHour) }}>{h.hour}</div>))}</div>
    <h3>Weekday</h3>
    <p className="pt-muted">{data.weekday.map((d: any) => `${days[d.day]} ${d.redeemed}`).join(" · ")}</p>
    {(data.bestSellers?.length ?? 0) > 0 && <><h3>Best sellers</h3><div className="pt-bars">
      {data.bestSellers.slice(0,5).map((o:any)=><div className="pt-bar-row" key={o.title}>
        <span>{o.title}</span><div className="pt-bar-track"><i style={{width:`${Math.max(3,o.sharePct)}%`}}/></div>
        <strong>{npr(o.salesPaisa)} · {o.sharePct}%</strong></div>)}</div></>}
    {data.byOffer.length > 0 && <table className="pt-table"><thead><tr><th>Offer</th><th>Claims</th><th>Redeemed</th><th>Sales</th></tr></thead>
      <tbody>{data.byOffer.map((o: any) => <tr key={o.title}><td>{o.title}</td><td>{o.claims}</td><td>{o.redeemed}</td><td>{npr(o.salesPaisa)}</td></tr>)}</tbody></table>}
    <h3>Recommendations</h3>
    <ul>{data.recommendations.map((r: string) => <li key={r}>{r}</li>)}</ul>
    <p className="pt-muted">{data.note}</p>
  </section>;
}

function SalesCharts({ data }: { data: any }) {
  const [range, setRange] = useState<"daily"|"weekly"|"monthly">("daily");
  const rows = data[range] ?? [];
  const max = Math.max(1, ...rows.map((r:any)=>r.salesPaisa));
  const points = rows.map((r:any,i:number)=>`${rows.length<2?50:i/(rows.length-1)*100},${92-(r.salesPaisa/max)*78}`).join(" ");
  const trend = data.trends?.[range];
  return <div className="pt-sales-charts">
    <div className="pt-section-head"><h3>Sales trend</h3>
      <div className="pt-flex" role="group" aria-label="Sales range">
        {(["daily","weekly","monthly"] as const).map(r=><button key={r}
          className={`pt-btn-ghost ${range===r?"active":""}`} onClick={()=>setRange(r)}>
          {r==="daily"?"14 days":r==="weekly"?"8 weeks":"6 months"}</button>)}
      </div></div>
    <p className="pt-muted">Latest {npr(trend?.currentPaisa ?? 0)} vs previous {npr(trend?.previousPaisa ?? 0)}
      {trend?.changePct != null ? ` · ${trend.changePct>=0?"▲":"▼"} ${Math.abs(trend.changePct)}%` : " · no previous sales yet"}</p>
    <svg className="pt-line-chart" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`${range} sales trend`}>
      <polyline points={points} fill="none" stroke="var(--sg-brand)" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
    </svg>
    <div className="pt-column-chart" aria-label={`${range} sales bars`}>
      {rows.map((r:any)=><div key={`${r.from}-${r.to}`} title={`${r.label}: ${npr(r.salesPaisa)}, ${r.redeemed} redeemed`}>
        <i style={{height:`${Math.max(3,r.salesPaisa/max*100)}%`}}/><span>{r.label}</span></div>)}
    </div>
    {!rows.some((r:any)=>r.salesPaisa>0) && <p className="pt-empty">Charts fill from real redemptions — no estimated sales.</p>}
  </div>;
}

export function DeliverySettings() {
  const { data, reload } = useLoad<any>("/vendor/delivery-settings");
  const [f, setF] = useState<any>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => { if (data?.settings && !f) setF({
    areas: data.settings.areas ?? "", prep: String(data.settings.prepMinutes),
    base: String(data.settings.baseFeePaisa / 100), perKm: String(data.settings.perKmPaisa / 100),
    free: data.settings.freeThresholdPaisa ? String(data.settings.freeThresholdPaisa / 100) : "",
    partners: data.settings.partners as string[],
  }); }, [data, f]);
  if (!f) return <section className="pt-card"><p className="pt-muted">Loading delivery settings…</p></section>;
  const toggle = (p: string) => setF({ ...f, partners: f.partners.includes(p) ? f.partners.filter((x: string) => x !== p) : [...f.partners, p] });
  return <section className="pt-card"><h2>🛵 Delivery settings</h2>
    <p className="pt-muted">Estimates only — you book Pathao/inDrive/your rider; rider confirms final fare. No delivery API connected yet.</p>
    {msg && <p className="pt-ok">{msg}</p>}
    <div className="pt-form">
      <div className="pt-flex">{[["pathao", "Pathao"], ["indrive", "inDrive"], ["business_rider", "Own rider"]].map(([id, label]) => (
        <label key={id} className="pt-check"><input type="checkbox" checked={f.partners.includes(id)} onChange={() => toggle(id)} /> {label}</label>))}</div>
      <label>Areas<input value={f.areas} onChange={(e) => setF({ ...f, areas: e.target.value })} placeholder="Thamel, Lazimpat, Baluwatar" /></label>
      <div className="pt-row">
        <label>Prep minutes<input type="number" value={f.prep} onChange={(e) => setF({ ...f, prep: e.target.value })} /></label>
        <label>Base fee NPR (first 2 km)<input type="number" value={f.base} onChange={(e) => setF({ ...f, base: e.target.value })} /></label>
        <label>Per km NPR<input type="number" value={f.perKm} onChange={(e) => setF({ ...f, perKm: e.target.value })} /></label>
        <label>Free delivery over NPR<input type="number" value={f.free} onChange={(e) => setF({ ...f, free: e.target.value })} placeholder="optional" /></label>
      </div>
      <button className="pt-btn" onClick={async () => {
        try {
          await patch("/vendor/delivery-settings", { partners: f.partners, areas: f.areas || undefined,
            prepMinutes: parseInt(f.prep) || 30, baseFeePaisa: toPaisa(f.base), perKmPaisa: toPaisa(f.perKm),
            freeThresholdPaisa: f.free ? toPaisa(f.free) : null });
          setMsg("Delivery settings saved ✓"); reload();
        } catch (e: any) { setMsg(e.message); }
      }}>Save delivery settings</button>
    </div>
  </section>;
}

export function BusinessExtras() {
  const branches = useLoad<any>("/vendor/branches");
  const staff = useLoad<any>("/vendor/staff");
  const keys = useLoad<any>("/vendor/api-keys");
  const reviews = useLoad<any>("/vendor/reviews");
  const cashback = useLoad<any>("/vendor/cashback");
  const [branch, setBranch] = useState({ name: "", area: "", address: "", municipality: "", ward: "", tole: "", landmark: "", directionsNote: "", lat: "", lng: "" });
  const [member, setMember] = useState({ name: "", email: "", password: "", role: "staff" });
  const [keyName, setKeyName] = useState("");
  const deliveries = useLoad<any>("/vendor/webhook-deliveries");
  const [hookUrl, setHookUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [msg, setMsg] = useState("");
  const act = async (fn: () => Promise<any>, done: string) => {
    try { const r = await fn(); setMsg(done); return r; } catch (e: any) { setMsg(e.message); }
  };
  return <>
    {msg && <p className="pt-ok">{msg}</p>}
    <section className="pt-card"><h2>Branches</h2>
      <p className="pt-muted">Nepal free-pin address: drop a GPS pin at your shop + ward/tole/landmark. Plus Code fills itself; Nearby + Google directions then work — no postcode, no paid Maps API.</p>
      {branches.data?.branches.map((b: any) => <p key={b.id}><strong>{b.name}</strong> · {b.formatted || `${b.area ?? ""} ${b.city}`}
        {b.lat != null ? ` · 📍 pin set${b.plusCode ? ` (${b.plusCode})` : ""}` : " · ⚠ no pin yet (Nearby shows you without distance)"}
        <button className="pt-btn-ghost" onClick={() => {
          if (!navigator.geolocation) { setMsg("No GPS here — use Set coordinates."); return; }
          navigator.geolocation.getCurrentPosition((pos) => void act(async () => {
            await api(`/vendor/branches/${b.id}`, { method: "PATCH", body: JSON.stringify(
              { lat: pos.coords.latitude, lng: pos.coords.longitude }) }); branches.reload();
          }, "GPS pin saved ✓ Nearby + directions now exact"),
          () => setMsg("Location denied — allow it at the shop, or type coordinates."), { timeout: 10000 });
        }}>📍 Drop GPS pin here</button>
        <button className="pt-btn-ghost" onClick={() => {
          const landmark = window.prompt("Landmark (e.g. opposite Garden of Dreams gate)", b.landmark ?? "");
          if (landmark == null) return;
          const ward = window.prompt("Ward number", b.ward ?? "") ?? b.ward;
          const tole = window.prompt("Tole", b.tole ?? "") ?? b.tole;
          void act(async () => { await api(`/vendor/branches/${b.id}`, { method: "PATCH",
            body: JSON.stringify({ landmark, ward, tole }) }); branches.reload(); }, "Address saved ✓");
        }}>Ward / tole / landmark</button>
        <button className="pt-btn-ghost" onClick={() => {
          const v = window.prompt("Coordinates lat,lng (e.g. 27.7154,85.3123)", b.lat != null ? `${b.lat},${b.lng}` : "");
          if (!v) return; const [lat, lng] = v.split(",").map((x) => parseFloat(x));
          void act(async () => { await api(`/vendor/branches/${b.id}`, { method: "PATCH", body: JSON.stringify({ lat, lng }) }); branches.reload(); }, "Coordinates saved ✓ Nearby now includes this branch");
        }}>Set coordinates</button>
        {b.isPrimary ? " · primary" : <> <button className="pt-btn-ghost" onClick={() => act(async () => {
          await api(`/vendor/branches/${b.id}`, { method: "DELETE" }); branches.reload(); }, "Branch deleted")}>Delete</button></>}</p>)}
      <div className="pt-form">
        <div className="pt-row">
          <label>Branch name<input value={branch.name} onChange={(e) => setBranch({ ...branch, name: e.target.value })} /></label>
          <label>Area<input value={branch.area} onChange={(e) => setBranch({ ...branch, area: e.target.value })} /></label>
        </div>
        <label>Address<input value={branch.address} onChange={(e) => setBranch({ ...branch, address: e.target.value })} /></label>
        <div className="pt-row">
          <label>Municipality<input value={branch.municipality} onChange={(e) => setBranch({ ...branch, municipality: e.target.value })} placeholder="Kathmandu Metropolitan" /></label>
          <label>Ward<input value={branch.ward} onChange={(e) => setBranch({ ...branch, ward: e.target.value })} placeholder="26" /></label>
          <label>Tole<input value={branch.tole} onChange={(e) => setBranch({ ...branch, tole: e.target.value })} placeholder="Jyatha" /></label>
        </div>
        <label>Landmark<input value={branch.landmark} onChange={(e) => setBranch({ ...branch, landmark: e.target.value })} placeholder="Near Garden of Dreams gate" /></label>
        <label>Directions note<input value={branch.directionsNote} onChange={(e) => setBranch({ ...branch, directionsNote: e.target.value })} placeholder="Blue gate, ground floor" /></label>
        <button className="pt-btn-ghost" onClick={() => navigator.geolocation?.getCurrentPosition(
          (pos) => setBranch((b) => ({ ...b, lat: String(pos.coords.latitude), lng: String(pos.coords.longitude) })),
          () => setMsg("Location denied — type coordinates instead."), { timeout: 10000 })}>📍 Use my GPS pin</button>
        <div className="pt-row">
          <label>Latitude<input type="number" step="any" value={branch.lat} onChange={(e) => setBranch({ ...branch, lat: e.target.value })} placeholder="27.7154" /></label>
          <label>Longitude<input type="number" step="any" value={branch.lng} onChange={(e) => setBranch({ ...branch, lng: e.target.value })} placeholder="85.3123" /></label>
        </div>
        <button className="pt-btn" onClick={() => act(async () => {
          await post("/vendor/branches", { name: branch.name, area: branch.area, address: branch.address,
            municipality: branch.municipality || undefined, ward: branch.ward || undefined,
            tole: branch.tole || undefined, landmark: branch.landmark || undefined,
            directionsNote: branch.directionsNote || undefined,
            city: "Kathmandu Valley",
            lat: branch.lat ? parseFloat(branch.lat) : undefined,
            lng: branch.lng ? parseFloat(branch.lng) : undefined });
          setBranch({ name: "", area: "", address: "", municipality: "", ward: "", tole: "", landmark: "", directionsNote: "", lat: "", lng: "" }); branches.reload();
        }, "Branch added ✓")}>Add branch</button>
      </div>
    </section>
    <section className="pt-card"><h2>Staff &amp; roles</h2>
      {staff.data?.staff.map((s: any) => <p key={s.id}><strong>{s.name}</strong> · {s.email} · {s.role} · {s.status}</p>)}
      <div className="pt-form">
        <div className="pt-row">
          <label>Name<input value={member.name} onChange={(e) => setMember({ ...member, name: e.target.value })} /></label>
          <label>Email<input value={member.email} onChange={(e) => setMember({ ...member, email: e.target.value })} /></label>
        </div>
        <div className="pt-row">
          <label>Password<input type="password" value={member.password} onChange={(e) => setMember({ ...member, password: e.target.value })} /></label>
          <label>Role<select value={member.role} onChange={(e) => setMember({ ...member, role: e.target.value })}>
            <option value="manager">Manager</option><option value="staff">Staff</option><option value="viewer">Viewer</option></select></label>
        </div>
        <button className="pt-btn" onClick={() => act(async () => {
          await post("/vendor/staff", member); setMember({ name: "", email: "", password: "", role: "staff" }); staff.reload();
        }, "Staff added ✓ they sign in with email + password")}>Add staff</button>
      </div>
    </section>
    <section className="pt-card"><h2>API keys &amp; webhooks</h2>
      <p className="pt-muted">Keys are hashed, shown once. Integration read: GET /api/v1/integration/offers with x-api-key.</p>
      {secret && <p className="pt-alert">Copy now (shown once): <code>{secret}</code></p>}
      {keys.data?.keys.map((k: any) => <p key={k.id}>{k.name} · <code>{k.keyPrefix}…</code> · {(k.scopes ?? []).join(", ")}
        {k.revokedAt ? " · revoked" : <> <button className="pt-btn-ghost" onClick={() => act(async () => {
          await post(`/vendor/api-keys/${k.id}/revoke`, {}); keys.reload(); }, "Key revoked ✓")}>Revoke</button></>}</p>)}
      <div className="pt-row">
        <input value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="Key name e.g. POS" />
        <button className="pt-btn" onClick={() => act(async () => {
          const r = await post<any>("/vendor/api-keys", { name: keyName, scopes: ["offers:read", "orders:read"] });
          setSecret(r.apiKey); setKeyName(""); keys.reload();
        }, "API key created — copy it now")}>Create key</button>
      </div>
      <h3>Webhooks</h3>
      <p className="pt-muted">Events POST to your https URL, signed
        (x-savegara-signature). Failures retry automatically with backoff;
        retry manually below. Events: claim_new, claim_accepted,
        claim_declined, claim_redeemed, payout_released.</p>
      {keys.data?.webhooks.map((w: any) => <p key={w.id}>{w.url} · {(w.events ?? []).join(", ")} · {w.status}</p>)}
      <div className="pt-row">
        <input value={hookUrl} onChange={(e) => setHookUrl(e.target.value)} placeholder="https://your-pos.example/savegara" />
        <button className="pt-btn" onClick={() => act(async () => {
          const r = await post<any>("/vendor/webhooks", { url: hookUrl,
            events: ["claim_new", "claim_accepted", "claim_declined", "claim_redeemed", "payout_released"] });
          setSecret(r.signingSecret); setHookUrl(""); keys.reload();
        }, "Webhook created — copy the signing secret now")}>Add webhook</button>
      </div>
      {deliveries.data?.note && <p className="pt-muted">{deliveries.data.note}</p>}
      {deliveries.data?.deliveries?.slice(0, 10).map((d: any) => (
        <p key={d.id} className="pt-muted">{d.event} · {d.status} · attempts {d.attempts}
          {d.lastError ? ` · ${d.lastError}` : ""}{d.nextRetryAt ? ` · next retry ${when(d.nextRetryAt)}` : ""}
          {d.status !== "delivered" && <> <button className="pt-btn-ghost" onClick={() => act(async () => {
            await post(`/vendor/webhook-deliveries/${d.id}/retry`, {}); deliveries.reload();
          }, "Retry sent — check status")}>Retry now</button></>}</p>
      ))}
    </section>
    <section className="pt-card"><h2>Reviews</h2>
      {reviews.data?.reviews.length ? reviews.data.reviews.map((r: any) => (
        <article className="pt-item" key={r.id}><p>{"★".repeat(r.rating)} <strong>{r.customerName}</strong> · {r.dealTitle}</p>
          {r.body && <p>{r.body}</p>}{r.vendorReply && <p className="pt-muted">You: {r.vendorReply}</p>}
          <ReplyForm id={r.id} reload={reviews.reload} /></article>
      )) : <p className="pt-empty">No reviews yet.</p>}
    </section>
    <section className="pt-card"><h2>Bill cashback to verify</h2>
      {cashback.data?.claims.length ? cashback.data.claims.map((b: any) => (
        <p key={b.id}>{b.customerName} · bill {b.billRef} · {npr(b.billAmountPaisa)} · {b.pointsAwarded} pts · {b.status}
          {b.status === "pending" && <> <button className="pt-btn-ghost" onClick={() => act(async () => {
            await post(`/vendor/cashback/${b.id}/review`, { approve: true }); cashback.reload(); }, "Cashback approved, points awarded ✓")}>Approve</button>
          <button className="pt-btn-ghost" onClick={() => act(async () => {
            await post(`/vendor/cashback/${b.id}/review`, { approve: false }); cashback.reload(); }, "Cashback rejected")}>Reject</button></>}</p>
      )) : <p className="pt-empty">No bill submissions.</p>}
    </section>
  </>;
}

function ReplyForm({ id, reload }: { id: string; reload: () => void }) {
  const [reply, setReply] = useState("");
  return <div className="pt-row">
    <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply to customer…" />
    <button className="pt-btn-ghost" onClick={async () => { await patch(`/vendor/reviews/${id}/reply`, { reply }); setReply(""); reload(); }}>Reply</button>
  </div>;
}
