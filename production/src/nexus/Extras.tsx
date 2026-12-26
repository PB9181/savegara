import { useCallback, useEffect, useState } from "react";
import { api, patch, post, npr, when } from "../shared/portal-api";

/** Batch C Nexus extras: CRM, takeover, analytics, API, support/guarantee. */
function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try { setData(await api<T>(path)); setError(""); } catch (e: any) { setError(e.message); }
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload };
}

export function Crm() {
  const vendors = useLoad<any>("/nexus/vendors");
  const customers = useLoad<any>("/nexus/customers");
  const [detail, setDetail] = useState<any>(null);
  const [note, setNote] = useState("");
  const [stage, setStage] = useState("active");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");
  const [takeover, setTakeover] = useState<any>(null);
  async function open(id: string) {
    try { setDetail(await api(`/nexus/crm/vendors/${id}`)); } catch (e: any) { setMsg(e.message); }
  }
  return <>
    <section className="pt-card"><h2>Vendor CRM</h2>
      {msg && <p className="pt-ok">{msg}</p>}
      {vendors.error && <p className="pt-error">{vendors.error}</p>}
      <div className="pt-list">{vendors.data?.vendors.map((v: any) => (
        <article className="pt-item" key={v.id}>
          <div className="pt-flex"><strong>{v.businessName}</strong><span className="pt-badge">{v.status}</span></div>
          <p className="pt-muted">{v.email} · {v.mobile} · {v.deals} deals · {v.claims} claims · {v.redeemed} redeemed · contract {v.contractSigned ? "✓" : "—"}</p>
          <button className="pt-btn-ghost" onClick={() => open(v.id)}>Open CRM</button>
        </article>))}</div>
      {detail && <div className="pt-form">
        <h3>{detail.vendor.businessName} — stage: {detail.crm.stage}</h3>
        <p className="pt-muted">Claims {detail.claims.total} · redeemed {detail.claims.redeemed ?? 0} · commission {npr(detail.claims.commission)} · payable {npr(detail.claims.payable)}</p>
        {detail.notes.map((n: any) => <p key={n.id} className="pt-muted">📝 {n.body} · {when(n.createdAt)}</p>)}
        <div className="pt-row">
          <label>Stage<select value={stage} onChange={(e) => setStage(e.target.value)}>
            {["lead", "contacted", "onboarded", "active", "at_risk", "churned"].map((s) => <option key={s}>{s}</option>)}</select></label>
          <label>Note<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Call outcome, next step…" /></label>
        </div>
        <button className="pt-btn" onClick={async () => {
          await patch(`/nexus/crm/vendors/${detail.vendor.id}`, { stage, note: note || undefined });
          setNote(""); open(detail.vendor.id); setMsg("CRM saved ✓");
        }}>Save CRM</button>
        <label>Suspend / reactivate reason<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <div className="pt-flex">
          {["active", "suspended", "pending_approval"].map((st) => (
            <button key={st} className="pt-btn-ghost" disabled={reason.length < 3} onClick={async () => {
              await post(`/nexus/vendors/${detail.vendor.id}/status`, { status: st, reason });
              setMsg(`Vendor ${st} ✓ (vendor notified, audited)`); vendors.reload(); open(detail.vendor.id);
            }}>{st}</button>))}
        </div>
        <h3>Secure takeover (Super Admin)</h3>
        <p className="pt-muted">Vendor is notified, every action audit-logged and vendor-visible. Type TAKEOVER to confirm.</p>
        <Takeover vendorId={detail.vendor.id} onDone={(t) => { setTakeover(t); setMsg(t.banner); }} />
        {takeover && <div>
          <p className="pt-alert">{takeover.banner}<br />Vendor token (Bearer, keep private): <code>{takeover.vendorToken.slice(0, 12)}…</code></p>
          <button className="pt-btn" onClick={async () => {
            await post(`/nexus/takeover/${takeover.takeoverId}/end`, {});
            setTakeover(null); setMsg("Takeover ended, vendor session revoked ✓");
          }}>End takeover &amp; revoke</button>
        </div>}
        {detail.audit.length > 0 && <><h3>Vendor-visible audit</h3>
          {detail.audit.map((a: any) => <p key={a.id} className="pt-muted">{a.action} · {a.reason ?? ""} · {when(a.createdAt)}</p>)}</>}
      </div>}
    </section>
    <section className="pt-card"><h2>Customers</h2>
      {customers.data?.customers.length ? <table className="pt-table"><thead><tr><th>Name</th><th>Mobile</th><th>Segment</th><th>Claims</th><th>Points</th><th>Status</th></tr></thead>
        <tbody>{customers.data.customers.map((u: any) => <tr key={u.id}><td>{u.name}</td><td>{u.mobile}{u.mobileVerified ? " ✓" : ""}</td>
          <td>{u.segment}</td><td>{u.claims} ({u.redeemed} redeemed)</td><td>{u.pointsBalance}</td><td>{u.status}</td></tr>)}</tbody></table>
        : <p className="pt-empty">No customers yet.</p>}
    </section>
  </>;
}

function Takeover({ vendorId, onDone }: { vendorId: string; onDone: (t: any) => void }) {
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  return <div className="pt-form">
    {error && <p className="pt-error">{error}</p>}
    <label>Reason<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Fix paused offer for vendor" /></label>
    <label>Type TAKEOVER<input value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
    <button className="pt-btn-accent" disabled={confirm !== "TAKEOVER" || reason.length < 5} onClick={async () => {
      try { onDone(await post(`/nexus/vendors/${vendorId}/takeover`, { reason, confirm })); }
      catch (e: any) { setError(e.message); }
    }}>Enter vendor portal (audited)</button>
  </div>;
}

export function AnalyticsApi() {
  const analytics = useLoad<any>("/nexus/analytics");
  const monitoring = useLoad<any>("/nexus/api-monitoring");
  const audit = useLoad<any>("/nexus/audit");
  const f = analytics.data?.funnel;
  return <>
    <section className="pt-card"><h2>Analytics — north star: redemptions/week</h2>
      {analytics.error && <p className="pt-error">{analytics.error}</p>}
      {f && <div className="pt-grid">
        {[["Customers", f.customers], ["Active vendors", f.active_vendors], ["Live deals", f.live_deals],
          ["Claims", f.claims], ["Redeemed", f.redeemed], ["Plus active", f.plus_active],
          ["Open tickets", f.open_tickets], ["Open guarantees", f.open_guarantees]].map(([label, v]: any) => (
          <div className="pt-kpi" key={label}><b>{v}</b><span>{label}</span></div>))}
      </div>}
      {analytics.data?.daily.length > 0 && <table className="pt-table"><thead><tr><th>Day</th><th>Claims</th><th>Redeemed</th><th>Commission</th></tr></thead>
        <tbody>{analytics.data.daily.map((d: any) => <tr key={d.day}><td>{d.day}</td><td>{d.claims}</td><td>{d.redeemed ?? 0}</td><td>{npr(d.commission)}</td></tr>)}</tbody></table>}
      {analytics.data?.topVendors.length > 0 && <><h3>Top vendors</h3>
        {analytics.data.topVendors.map((v: any) => <p key={v.businessName} className="pt-muted">{v.businessName} · {v.redeemed} redeemed · {v.claims} claims · commission {npr(v.commissionPaisa)}</p>)}</>}
      <p className="pt-muted">{analytics.data?.note}</p>
    </section>
    <section className="pt-card"><h2>API &amp; integrations</h2>
      <p className="pt-muted">{monitoring.data?.note}</p>
      {monitoring.data?.keys.length ? monitoring.data.keys.map((k: any) => (
        <p key={k.id}>{k.vendorName} · {k.name} · <code>{k.keyPrefix}…</code> · {k.rateLimitPerMinute}/min
          {k.revokedAt ? " · revoked" : <> <button className="pt-btn-ghost" onClick={async () => { await post(`/nexus/api-keys/${k.id}/revoke`, {}); monitoring.reload(); }}>Revoke</button></>}</p>
      )) : <p className="pt-empty">No vendor API keys yet.</p>}
      {monitoring.data?.logs.length > 0 && <table className="pt-table"><thead><tr><th>When</th><th>Call</th><th>Status</th><th>ms</th></tr></thead>
        <tbody>{monitoring.data.logs.slice(0, 20).map((l: any) => <tr key={l.id}><td>{when(l.createdAt)}</td><td>{l.method} {l.path}</td><td>{l.statusCode}</td><td>{l.latencyMs}</td></tr>)}</tbody></table>}
    </section>
    <section className="pt-card"><h2>Audit log</h2>
      {audit.data?.audit.length ? audit.data.audit.slice(0, 30).map((a: any) => (
        <p key={a.id} className="pt-muted">{a.action} · {a.entityKind} {a.entityId} · {a.reason ?? ""} · {when(a.createdAt)}</p>
      )) : <p className="pt-empty">No audited actions yet.</p>}
    </section>
  </>;
}

export function Support() {
  const { data, error, reload } = useLoad<any>("/nexus/support");
  const [msg, setMsg] = useState("");
  const act = async (fn: () => Promise<any>, done: string) => {
    try { await fn(); setMsg(done); reload(); } catch (e: any) { setMsg(e.message); }
  };
  return <section className="pt-card"><h2>Support, guarantee &amp; moderation</h2>
    {msg && <p className="pt-ok">{msg}</p>}{error && <p className="pt-error">{error}</p>}
    <h3>Tickets ({data?.tickets.length ?? 0})</h3>
    {data?.tickets.map((t: any) => <article className="pt-item" key={t.id}>
      <strong>{t.subject}</strong><p className="pt-muted">{t.customerName ?? "Guest"} · {t.source} · {t.status} · {when(t.createdAt)}</p>
      {t.body && <p>{t.body}</p>}
      <div className="pt-flex">{["in_progress", "resolved", "closed"].map((st) => (
        <button key={st} className="pt-btn-ghost" onClick={() => act(() => patch(`/nexus/support/${t.id}`, { status: st }), `Ticket ${st} ✓`)}>{st}</button>))}</div>
    </article>)}
    <h3>Purchase Guarantee cases ({data?.guarantees.length ?? 0})</h3>
    {data?.guarantees.map((g: any) => <article className="pt-item" key={g.id}>
      <strong>{g.dealTitle}</strong><p className="pt-muted">{g.customerName} · code {g.claimCode} · {g.status}</p><p>{g.reason}</p>
      {g.status === "open" && <div className="pt-flex">
        {(["refund", "rebook", "points_credit", "rejected"] as const).map((r) => (
          <button key={r} className="pt-btn-ghost" onClick={() => act(
            () => post(`/nexus/guarantee/${g.id}/resolve`, { resolution: r, points: r === "points_credit" ? 200 : undefined }),
            `Guarantee ${r} ✓ customer notified`)}>{r.replaceAll("_", " ")}</button>))}
      </div>}
    </article>)}
    <h3>Community pending ({data?.communityPending.length ?? 0})</h3>
    {data?.communityPending.map((i: any) => <article className="pt-item" key={i.id}>
      <strong>{i.title}</strong><p className="pt-muted">{i.vendorName} · {i.area ?? ""} · scout {i.scoutName}</p>
      <div className="pt-flex">
        <button className="pt-btn" onClick={() => act(() => post(`/nexus/community/${i.id}/moderate`, { approve: true }), "Approved +25 scout points ✓")}>Approve</button>
        <button className="pt-btn-ghost" onClick={() => act(() => post(`/nexus/community/${i.id}/moderate`, { approve: false }), "Rejected ✓")}>Reject</button>
      </div></article>)}
    <h3>Reported reviews / deal reports</h3>
    {data?.reportedReviews.map((r: any) => <p key={r.id}>{r.rating}★ {r.body} — {r.customerName}{" "}
      <button className="pt-btn-ghost" onClick={() => act(() => post(`/nexus/reviews/${r.id}/moderate`, { action: "hide" }), "Review hidden ✓")}>Hide</button>
      <button className="pt-btn-ghost" onClick={() => act(() => post(`/nexus/reviews/${r.id}/moderate`, { action: "publish" }), "Review restored ✓")}>Restore</button></p>)}
    {data?.dealReports.map((r: any) => <p key={r.id} className="pt-muted">Deal {r.dealId}: {r.reason} · {when(r.createdAt)}</p>)}
  </section>;
}
