import { useCallback, useEffect, useState } from "react";
import { api, patch, post, npr, when } from "../shared/portal-api";
import { PortalChangePassword, ResetTokenIssuer } from "../shared/PasswordForms";

/** Nexus sections: vendor manage (CRM/takeover), API monitoring (Dev/QA),
 *  audit log (Settings), account. Company/customers/insights/support live
 *  in Operations.tsx. */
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
