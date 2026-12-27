import { useCallback, useEffect, useState } from "react";
import { api, patch, post, npr, when } from "../shared/portal-api";
import { PortalChangePassword, ResetTokenIssuer } from "../shared/PasswordForms";

/** Nexus sections: vendor manage (CRM/takeover), customers, insights,
 *  API monitoring (Dev/QA), audit log (Settings), support, account. */
function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try { setData(await api<T>(path)); setError(""); } catch (e: any) { setError(e.message); }
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload };
}

/** CRM + takeover for ONE vendor, opened from the registry "Manage"
 *  button — the vendor list itself lives only in the registry. */
export function VendorManage({ vendorId, onClose, onChanged }:
  { vendorId: string; onClose: () => void; onChanged?: () => void }) {
  const [detail, setDetail] = useState<any>(null);
  const [note, setNote] = useState("");
  const [stage, setStage] = useState("active");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");
  const [takeover, setTakeover] = useState<any>(null);
  const [resetStaffId, setResetStaffId] = useState("");
  const open = useCallback(async (id: string) => {
    try {
      const d = await api<any>(`/nexus/crm/vendors/${id}`);
      setDetail(d); setStage(d.crm.stage);
      setResetStaffId(d.staff?.find((x: any) => x.role === "owner")?.id ?? d.staff?.[0]?.id ?? "");
    } catch (e: any) { setMsg(e.message); }
  }, []);
  useEffect(() => { void open(vendorId); }, [open, vendorId]);
  return <section className="pt-card pt-manage-card">
    <div className="pt-flex"><h2>Manage vendor{detail ? ` — ${detail.vendor.businessName}` : ""}</h2>
      <button className="pt-btn-ghost" onClick={onClose}>✕ Close</button></div>
    <p className="pt-muted">CRM stage &amp; notes, suspend/reactivate, secure takeover,
      vendor password reset, vendor-visible audit — for this vendor only.</p>
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    {!detail && <p className="pt-muted">Loading vendor…</p>}
    {detail && <div className="pt-form pt-manage">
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
              setMsg(`Vendor ${st} ✓ (vendor notified, audited)`); onChanged?.(); open(detail.vendor.id);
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
        <h3>Vendor forgot password? (Super Admin)</h3>
        <p className="pt-muted">Takeover above lets Nexus act in the portal; a reset token lets the
          vendor set a new password themselves. Current passwords can never be shown.</p>
        {detail.staff?.length > 1 && <label>Staff account<select value={resetStaffId}
          onChange={(e) => setResetStaffId(e.target.value)}>
          {detail.staff.map((x: any) => <option key={x.id} value={x.id}>
            {x.name} · {x.email} · {x.role} · {x.status}</option>)}
        </select></label>}
        <ResetTokenIssuer
          endpoint={`/nexus/vendors/${detail.vendor.id}/password-reset-token`}
          label={detail.vendor.businessName}
          extraBody={resetStaffId ? { staffId: resetStaffId } : undefined} />
        {detail.audit.length > 0 && <><h3>Vendor-visible audit</h3>
          {detail.audit.map((a: any) => <p key={a.id} className="pt-muted">{a.action} · {a.reason ?? ""} · {when(a.createdAt)}</p>)}</>}
      </div>}
  </section>;
}

export function Customers() {
  const customers = useLoad<any>("/nexus/customers");
  const [resetCustomer, setResetCustomer] = useState<any>(null);
  return <section className="pt-card"><h2>Customers</h2>
    <p className="pt-muted">Everyone who claimed or joined Plus. Reset issues a one-time
      token the customer uses to set a new password — current passwords are never shown.</p>
    {customers.error && <p className="pt-error">{customers.error}</p>}
      {customers.data?.customers.length ? <table className="pt-table"><thead><tr><th>Name</th><th>Mobile</th><th>Segment</th><th>Claims</th><th>Points</th><th>Status</th><th></th></tr></thead>
        <tbody>{customers.data.customers.map((u: any) => <tr key={u.id}><td>{u.name}</td><td>{u.mobile}{u.mobileVerified ? " ✓" : ""}</td>
          <td>{u.segment}</td><td>{u.claims} ({u.redeemed} redeemed)</td><td>{u.pointsBalance}</td><td>{u.status}</td>
          <td><button className="pt-btn-ghost" onClick={() => setResetCustomer(u)}>Reset password</button></td></tr>)}</tbody></table>
        : <p className="pt-empty">No customers yet.</p>}
      {resetCustomer && <ResetTokenIssuer
        endpoint={`/nexus/customers/${resetCustomer.id}/password-reset-token`}
        label={`${resetCustomer.name} (${resetCustomer.mobile})`} />}
    </section>;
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

export function Analytics() {
  const analytics = useLoad<any>("/nexus/analytics");
  const f = analytics.data?.funnel;
  return <>
    <section className="pt-card"><h2>Analytics — north star: redemptions/week</h2>
      {analytics.error && <p className="pt-error">{analytics.error}</p>}
      {f && <div className="pt-grid">
        {[["Plus active members", f.plus_active], ["Open guarantees", f.open_guarantees]].map(([label, v]: any) => (
          <div className="pt-kpi" key={label}><b>{v}</b><span>{label}</span></div>))}
      </div>}
      {analytics.data?.revenue && <div className="pt-grid">
        {[["Gross paid via SaveGara", npr(analytics.data.revenue.grossPaidPaisa)],
          ["Commission", npr(analytics.data.revenue.commissionPaisa)],
          ["Vendor payable", npr(analytics.data.revenue.vendorPayablePaisa)],
          ["Refunds due", npr(analytics.data.revenue.refundsDuePaisa)]].map(([label, v]: any) => (
          <div className="pt-kpi" key={label}><b>{v}</b><span>{label}</span></div>))}
      </div>}
      {analytics.data?.popularDeals?.length > 0 && <><h3>Popular deals</h3>
        {analytics.data.popularDeals.map((d: any) => <p key={d.id} className="pt-muted">{d.title} · {d.vendorName} · {d.claimed} claimed · {d.saved} saved · {d.redeemed} redeemed</p>)}</>}
      {analytics.data?.daily.length > 0 && <table className="pt-table"><thead><tr><th>Day</th><th>Claims</th><th>Redeemed</th><th>Commission</th></tr></thead>
        <tbody>{analytics.data.daily.map((d: any) => <tr key={d.day}><td>{d.day}</td><td>{d.claims}</td><td>{d.redeemed ?? 0}</td><td>{npr(d.commission)}</td></tr>)}</tbody></table>}
      {analytics.data?.topVendors.length > 0 && <><h3>Top vendors</h3>
        {analytics.data.topVendors.map((v: any) => <p key={v.businessName} className="pt-muted">{v.businessName} · {v.redeemed} redeemed · {v.claims} claims · commission {npr(v.commissionPaisa)}</p>)}</>}
      <p className="pt-muted">{analytics.data?.note}</p>
    </section>

  </>;
}

/** Vendor API keys + call logs — Dev/QA (owner), not business admin. */
export function ApiMonitoring() {
  const monitoring = useLoad<any>("/nexus/api-monitoring");
  return     <section className="pt-card"><h2>API &amp; integrations</h2>
      <p className="pt-muted">{monitoring.data?.note}</p>
      {monitoring.data?.keys.length ? monitoring.data.keys.map((k: any) => (
        <p key={k.id}>{k.vendorName} · {k.name} · <code>{k.keyPrefix}…</code> · {k.rateLimitPerMinute}/min
          {k.revokedAt ? " · revoked" : <> <button className="pt-btn-ghost" onClick={async () => { await post(`/nexus/api-keys/${k.id}/revoke`, {}); monitoring.reload(); }}>Revoke</button></>}</p>
      )) : <p className="pt-empty">No vendor API keys yet.</p>}
      {monitoring.data?.logs.length > 0 && <table className="pt-table"><thead><tr><th>When</th><th>Call</th><th>Status</th><th>ms</th></tr></thead>
        <tbody>{monitoring.data.logs.slice(0, 20).map((l: any) => <tr key={l.id}><td>{when(l.createdAt)}</td><td>{l.method} {l.path}</td><td>{l.statusCode}</td><td>{l.latencyMs}</td></tr>)}</tbody></table>}
    </section>;
}

/** Immutable admin action log — Settings. */
export function AuditLog() {
  const audit = useLoad<any>("/nexus/audit");
  return     <section className="pt-card"><h2>Audit log</h2>
      {audit.data?.audit.length ? audit.data.audit.slice(0, 30).map((a: any) => (
        <p key={a.id} className="pt-muted">{a.action} · {a.entityKind} {a.entityId} · {a.reason ?? ""} · {when(a.createdAt)}</p>
      )) : <p className="pt-empty">No audited actions yet.</p>}
    </section>;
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
      <strong>{t.subject}</strong><p className="pt-muted">{t.vendorName ?? t.customerName ?? "Guest"} · {t.source} · {t.status} · {when(t.createdAt)}</p>
      {t.body && <p>{t.body}</p>}
      {t.subject?.startsWith("Password reset request") && (t.vendorId || t.userId) && (
        <ResetTokenIssuer
          endpoint={t.vendorId
            ? `/nexus/vendors/${t.vendorId}/password-reset-token`
            : `/nexus/customers/${t.userId}/password-reset-token`}
          label={t.vendorName ?? t.customerName ?? "account holder"} />
      )}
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

/** Nexus Account tab: change own password; Super Admin issues one-time
 *  reset tokens for other Nexus users. Sole-owner lockout uses the
 *  SETUP_TOKEN break-glass on the Nexus login screen. */
export function AccountSecurity() {
  const me = useLoad<any>("/nexus/me");
  const users = useLoad<any>("/nexus/users");
  const [resetUser, setResetUser] = useState<any>(null);
  return <>
    <section className="pt-card"><h2>Your Nexus account</h2>
      {me.error && <p className="pt-error">{me.error}</p>}
      {me.data && <p className="pt-muted">
        <strong>{me.data.nexus.name}</strong> · {me.data.nexus.email} · {me.data.nexus.role.replaceAll("_", " ")}
      </p>}
      <p className="pt-muted">Current passwords can never be shown — only secure hashes are stored.
        Locked out? “Forgot password?” on the Nexus login emails a one-time reset link
        (once Resend is configured — docs/EMAIL_PASSWORD_RESET.md); token issuance below is the fallback.</p>
    </section>
    <PortalChangePassword minLength={12} />
    <section className="pt-card"><h2>Team password resets (Super Admin)</h2>
      {users.error && <p className="pt-muted">Team list/reset issuance is Super Admin only. {users.error}</p>}
      {users.data?.users.map((u: any) => <p key={u.id}>
        <strong>{u.name}</strong> · {u.email} · {u.role.replaceAll("_", " ")} · {u.status}{" "}
        {me.data && u.id !== me.data.nexus.id &&
          <button className="pt-btn-ghost" onClick={() => setResetUser(u)}>Issue reset token</button>}
        {me.data && u.id === me.data.nexus.id && <span className="pt-muted">(you — change password above)</span>}
      </p>)}
      {resetUser && <ResetTokenIssuer
        endpoint={`/nexus/users/${resetUser.id}/password-reset-token`}
        label={`${resetUser.name} (${resetUser.email})`} />}
      <p className="pt-muted">Sole owner locked out? Sign out, use “Forgot password?” on the Nexus
        login screen: break-glass with a temporarily re-added SETUP_TOKEN secret in Cloudflare,
        then delete the secret again.</p>
    </section>
  </>;
}
