import { useCallback, useEffect, useState } from "react";
import { api, patch, post, npr, when } from "../shared/portal-api";
import { PortalChangePassword, ResetTokenIssuer } from "../shared/PasswordForms";
import { QrCode } from "../shared/QrCode";
import { useText } from "../shared/SiteText";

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
        <form className="pt-form" key={`${detail.agreedDiscountBps}-${detail.commissionRateBps}`} onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const percent = Number((form.elements.namedItem("commissionPercent") as HTMLInputElement).value);
          const agreed = Number((form.elements.namedItem("agreedDiscountPercent") as HTMLInputElement).value);
          const reason = (form.elements.namedItem("commissionReason") as HTMLInputElement).value;
          try {
            const r: any = await patch(`/nexus/vendors/${detail.vendor.id}/commission`, {
              commissionPercent: percent, agreedDiscountPercent: agreed, reason,
            });
            setMsg(`Agreed discount ${r.agreedDiscountBps / 100}%, SaveGara commission ${r.commissionRateBps / 100}%, customer keeps ${r.customerDiscountBps / 100}%. Vendor must accept this pair before new booking-fee deals.`);
            open(detail.vendor.id); onChanged?.();
          } catch (err: any) { setMsg(err.message); }
        }}>
          <h3>Booking-fee split</h3>
          <p className="pt-muted">Agreed discount: {detail.agreedDiscountBps == null ? "not set" : `${detail.agreedDiscountBps / 100}%`}.
            SaveGara commission: {detail.commissionRateBps == null ? "not set" : `${detail.commissionRateBps / 100}%`}.
            {detail.agreedDiscountBps != null && detail.commissionRateBps != null
              ? ` Customer keeps ${Math.max(0, detail.agreedDiscountBps - detail.commissionRateBps) / 100}%.` : ""}
            {detail.feeAgreement?.current ? ` Accepted by ${detail.feeAgreement.signerName}.` : " Vendor has not accepted the current pair."}
            The commission is a slice of the agreed discount, not an extra charge. The customer pays SaveGara the fee and pays the venue price to the vendor. Commission cannot be greater than the agreed discount.</p>
          <div className="pt-row">
            <label>Agreed customer discount %<input name="agreedDiscountPercent" type="number" min="0.5" max="99.5" step="0.5" defaultValue={detail.agreedDiscountBps == null ? 25 : detail.agreedDiscountBps / 100} /></label>
            <label>SaveGara commission %<input name="commissionPercent" type="number" min="0" max="50" step="0.5" defaultValue={detail.commissionRateBps == null ? 10 : detail.commissionRateBps / 100} /></label>
            <label>Reason<input name="commissionReason" required minLength={3} placeholder="Agreed split for this vendor" /></label>
          </div>
          <button className="pt-btn">Save booking-fee split</button>
        </form>
        <section className="pt-contract-park">
          <div className="pt-flex"><h3>🤝 Business Partner contract</h3>
            <span className={`pt-badge ${detail.contract && !detail.contract.acknowledgedAt ? "warn" : ""}`}>
              {!detail.contract ? "Not signed"
                : detail.contract.acknowledgedAt ? "Acknowledged & parked ✓"
                : "Signed — needs acknowledgement"}</span></div>
          {detail.contract ? <>
            <p className="pt-muted">Signed by <strong>{detail.contract.signerName}</strong> · {when(detail.contract.acceptedAt)} ·
              version {detail.contract.version} · hash {detail.contract.contentHash.slice(0, 12)}…
              {detail.contract.acknowledgedAt && <> · acknowledged {when(detail.contract.acknowledgedAt)}
                {detail.contract.acknowledgedByName ? ` by ${detail.contract.acknowledgedByName}` : ""}
                {detail.contract.acknowledgementNote ? ` — ${detail.contract.acknowledgementNote}` : ""}</>}</p>
            <div className="pt-flex">
              <a className="pt-btn-ghost"
                href={`/api/v1/nexus/vendors/${detail.vendor.id}/contract/signed-copy.pdf`}>
                ⬇ Signed copy PDF</a>
              {!detail.contract.acknowledgedAt &&
                <button className="pt-btn" onClick={async () => {
                  const note = window.prompt("Acknowledge and park this signed contract? Optional note:", "");
                  if (note === null) return;
                  try {
                    const r: any = await post(
                      `/nexus/vendors/${detail.vendor.id}/contract/acknowledge`,
                      { note: note || undefined });
                    setMsg(`${r.message} Next: ${r.nextAction.label}.`);
                    open(detail.vendor.id); onChanged?.();
                  } catch (e: any) { setMsg(e.message); }
                }}>✓ Acknowledge &amp; park partner</button>}
            </div>
          </> : <>
            <p className="pt-muted">Vendor signs in Vendor Portal → Business. Draft offers are allowed;
              publishing needs Nexus approval + signed agreement.</p>
            <button className="pt-btn-ghost" onClick={async () => {
              try {
                const r: any = await post(`/nexus/vendors/${detail.vendor.id}/contract/remind`, {});
                setMsg(r.message);
              } catch (e: any) { setMsg(e.message); }
            }}>Remind vendor to sign</button>
          </>}
          {detail.nextAction && <p><strong>Next step:</strong> {detail.nextAction.label}.{" "}
            <span className="pt-muted">{detail.nextAction.detail}</span></p>}
          {detail.setup && <p className="pt-muted">Setup: map pin {detail.setup.pinnedBranches ? "✓" : "missing"} ·
            live offers {detail.setup.liveDeals} · verified documents {detail.setup.verifiedDocuments}
            {detail.setup.submittedDocuments ? ` (${detail.setup.submittedDocuments} waiting review)` : ""} ·
            payout details {detail.setup.payoutConfigured ? "saved ✓" : "not saved (token/prepay only)"}</p>}
        </section>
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

/** Immutable admin action log — Settings. Evidence, not a message inbox:
 *  rows are never auto-deleted. Scale = filters, facets, pagination, export. */
export function AuditLog() {
  const t = useText();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [severity, setSeverity] = useState("");
  const [action, setAction] = useState("");
  const [actorId, setActorId] = useState("");
  const [range, setRange] = useState("30d");
  const [vendorVisible, setVendorVisible] = useState("");
  const [page, setPage] = useState(1);
  const from = range === "all" ? ""
    : new Date(Date.now() - ({ "24h": 1, "7d": 7, "30d": 30, "365d": 365 } as any)[range] * 86400000)
      .toISOString();
  const params = new URLSearchParams({
    page: String(page), pageSize: "25",
    ...(q ? { q } : {}), ...(category ? { category } : {}),
    ...(severity ? { severity } : {}), ...(action ? { action } : {}),
    ...(actorId ? { actorId } : {}), ...(from ? { from } : {}),
    ...(vendorVisible ? { vendorVisible } : {}),
  });
  const audit = useLoad<any>(`/nexus/audit?${params}`);
  const reset = (fn: () => void) => () => { fn(); setPage(1); };
  const data = audit.data;
  let lastDay = "";
  return <section className="pt-card pt-audit">
    <div className="pt-flex"><h2>{t("nexus.auditTitle")}</h2>
      <a className="pt-btn-ghost" href={`/api/v1/nexus/export/audit.csv?${params}`}>
        ⬇ Export filtered CSV</a></div>
    <p className="pt-muted">{t("nexus.auditHelp")}</p>
    <details className="pt-collapse"><summary>Why not Git?</summary>
      <p className="pt-muted">Git is code history. It cannot prove live money, contract,
        takeover or security actions, and putting operational records there would expose
        sensitive data. The database audit log + filtered CSV export is the correct record.
        Rows are never auto-deleted; organisation is summary → category → filters → one page.</p>
    </details>
    {audit.error && <p className="pt-error">{audit.error}</p>}
    {data && <>
      <div className="pt-grid">
        <div className="pt-kpi"><b>{data.summary.total}</b><span>All audit rows</span></div>
        <div className="pt-kpi"><b>{data.summary.last24h}</b><span>Last 24 hours</span></div>
        <div className="pt-kpi"><b>{data.total}</b><span>Matching filters</span></div>
        <div className="pt-kpi"><b>{data.summary.vendorVisible}</b>
          <span>Vendor-visible rows</span></div>
      </div>
      <div className="pt-audit-chips" aria-label="Audit categories">
        {[["", "All"], ["money", "💰 Money"], ["security", "🔐 Security"],
          ["vendors", "🤝 Vendors"], ["support", "🎧 Support"], ["settings", "⚙️ Settings"]]
          .map(([v, text]) => <button key={v || "all"}
            className={`pt-tab ${category === v ? "active" : ""}`}
            onClick={() => reset(() => setCategory(v))()}>{text}</button>)}
        {[["", "Any severity"], ["critical", "🔴 Critical"], ["important", "🟠 Important"]]
          .map(([v, text]) => <button key={v || "any"}
            className={`pt-tab ${severity === v ? "active" : ""}`}
            onClick={() => reset(() => setSeverity(v))()}>{text}</button>)}
      </div>
      <details className="pt-collapse">
      <summary><strong>Search &amp; detailed filters</strong>
        <span className="pt-muted"> — default last 30 days</span></summary>
      <div className="pt-activity-filters pt-audit-filters">
        <input aria-label="Search audit log" placeholder="Search action, person, vendor, reason, ID…"
          value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <select aria-label="Category" value={category}
          onChange={(e) => reset(() => setCategory(e.target.value))()}>
          <option value="">All categories</option>
          <option value="security">🔐 Security</option>
          <option value="money">💰 Money</option>
          <option value="vendors">🤝 Vendors & contracts</option>
          <option value="support">🎧 Support</option>
          <option value="settings">⚙️ Settings</option>
        </select>
        <select aria-label="Severity" value={severity}
          onChange={(e) => reset(() => setSeverity(e.target.value))()}>
          <option value="">All severity</option>
          <option value="critical">🔴 Critical</option>
          <option value="important">🟠 Important</option>
        </select>
        <select aria-label="Action" value={action}
          onChange={(e) => reset(() => setAction(e.target.value))()}>
          <option value="">All actions</option>
          {data.facets.actions.map((a: any) =>
            <option key={a.action} value={a.action}>{a.label} ({a.count})</option>)}
        </select>
        <select aria-label="Actor" value={actorId}
          onChange={(e) => reset(() => setActorId(e.target.value))()}>
          <option value="">All people / system</option>
          {data.facets.actors.map((a: any) =>
            <option key={`${a.actorKind}-${a.actorId}`} value={a.actorId}>
              {a.actorName ?? `${a.actorKind} ${String(a.actorId).slice(0, 14)}`} ({a.count})</option>)}
        </select>
        <select aria-label="Date range" value={range}
          onChange={(e) => reset(() => setRange(e.target.value))()}>
          <option value="all">All time</option><option value="24h">Last 24 hours</option>
          <option value="7d">Last 7 days</option><option value="30d">Last 30 days</option>
          <option value="365d">Last year</option>
        </select>
        <select aria-label="Vendor visible" value={vendorVisible}
          onChange={(e) => reset(() => setVendorVisible(e.target.value))()}>
          <option value="">Vendor-visible or not</option>
          <option value="1">Vendor can see it</option>
          <option value="0">Nexus only</option>
        </select>
      </div>
      </details>
      {data.facets.days.length > 1 && <p className="pt-muted">Busiest recent days:{" "}
        {data.facets.days.slice(0, 7).map((d: any) => `${d.day} (${d.count})`).join(" · ")}</p>}
      {data.audit.length ? <div className="pt-audit-list">
        {data.audit.map((a: any) => {
          const day = String(a.createdAt).slice(0, 10);
          const showDay = day !== lastDay; lastDay = day;
          return <div key={a.id}>
            {showDay && <h3 className="pt-audit-day">{day}</h3>}
            <article className={`pt-audit-row sev-${a.severity}`}>
              <span className={`pt-badge ${a.severity === "critical" ? "warn" : a.severity === "routine" ? "grey" : ""}`}>
                {a.severity === "critical" ? "🔴" : a.severity === "important" ? "🟠" : "·"} {a.category}
              </span>
              <div>
                <strong>{a.actionLabel}</strong>
                <span className="pt-muted"> · {a.actorName ?? `${a.actorKind} ${String(a.actorId).slice(0, 14)}`}
                  {a.vendorName ? ` · ${a.vendorNumber ?? ""} ${a.vendorName}` : ""}
                  {a.entityKind ? ` · ${a.entityKind}` : ""} · {when(a.createdAt)}
                  {a.vendorVisible ? " · vendor-visible" : ""}</span>
                {a.reason && <p className="pt-muted">{a.reason}</p>}
                {(a.details || a.entityId) && <details>
                  <summary>Evidence details</summary>
                  <code>{JSON.stringify({ entityId: a.entityId, details: a.details }, null, 2)}</code>
                </details>}
              </div>
            </article>
          </div>;
        })}
      </div> : <p className="pt-empty">No audit rows match these filters.</p>}
      {data.pages > 1 && <div className="pt-flex">
        <button className="pt-btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Prev</button>
        <span className="pt-muted">Page {data.page} of {data.pages} · {data.total} rows</span>
        <button className="pt-btn-ghost" disabled={page >= data.pages}
          onClick={() => setPage(page + 1)}>Next →</button>
      </div>}
      <p className="pt-muted">{data.retention}</p>
    </>}
  </section>;
}

export function AccountSecurity() {
  const t = useText();
  const security = useLoad<any>("/nexus/me/security");
  const users = useLoad<any>("/nexus/users");
  const [resetUser, setResetUser] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<any>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const data = security.data;
  async function act(key: string, fn: () => Promise<string>) {
    setBusy(key); setMsg(""); setError("");
    try { setMsg(await fn()); security.reload(); users.reload(); }
    catch (e: any) { setError(e.message); } finally { setBusy(""); }
  }
  return <>
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    {error && <p className="pt-error" role="alert">{error}</p>}
    <section className="pt-card"><h2>{t("nexus.accountTitle")}</h2>
      <p className="pt-muted">{t("nexus.accountIntro")}</p>
      {security.error && <p className="pt-error">{security.error}</p>}
      {data && <>
        <p><strong>{data.account.name}</strong> · {data.account.email} ·{" "}
          {data.account.role.replaceAll("_", " ")}</p>
        <div className="pt-grid">
          <div className="pt-kpi"><b>{data.account.mustChangePassword ? "Temporary" : "Personal"}</b>
            <span>Password {data.account.passwordChangedAt
              ? `· changed ${when(data.account.passwordChangedAt)}` : ""}</span></div>
          <div className="pt-kpi"><b>{data.twoFactor.enabled ? "2FA on ✓" : "2FA off"}</b>
            <span>{data.twoFactor.enabled
              ? `${data.twoFactor.recoveryCodesLeft} recovery code(s) left`
              : "Turn on authenticator below"}</span></div>
          <div className="pt-kpi"><b>{data.sessions.length}</b><span>Active session(s)</span></div>
        </div>
        <details className="pt-collapse">
          <summary><strong>Password policy</strong></summary>
          <ul>{data.policy.map((line: string) => <li key={line}>{line}</li>)}</ul>
          <p className="pt-muted">Yes: you change your own password here while signed in.
            A Super Admin never sees or sets your personal password — they can only issue a
            one-time reset, or create you with a temporary password you must replace at first sign-in.</p>
        </details>
      </>}
    </section>

    <PortalChangePassword minLength={12} onChanged={() => security.reload()} />

    <details className="pt-card pt-collapse-card">
      <summary><strong>Two-factor authentication (2FA)</strong>
        <span className="pt-muted"> — {data?.twoFactor.enabled ? "on ✓" : "off"}</span></summary>
      {data && <>
        <p className="pt-muted">{data.twoFactor.setupNote}</p>
        {!data.twoFactor.enabled && !setup && <div className="pt-form">
          <label>Current password<input type="password" autoComplete="current-password"
            value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <div><button className="pt-btn" disabled={busy === "setup" || !password ||
            !data.twoFactor.setupAvailable}
            onClick={() => void act("setup", async () => {
              const r: any = await post("/nexus/me/2fa/setup", { currentPassword: password });
              setSetup(r); setPassword("");
              return r.message;
            })}>Start 2FA setup</button></div>
        </div>}
        {!data.twoFactor.enabled && setup && <div className="pt-form">
          <p><strong>1.</strong> Scan with Google Authenticator / Microsoft Authenticator / Authy / 1Password.</p>
          <QrCode value={setup.otpauthUrl} size={190} label="SaveGara Nexus 2FA setup QR" />
          <p className="pt-muted">Cannot scan? Enter this secret manually once: <code>{setup.secret}</code></p>
          <p><strong>2.</strong> Enter the 6-digit code to confirm.</p>
          <label>Authenticator code<input inputMode="numeric" autoComplete="one-time-code"
            value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" /></label>
          <div className="pt-flex">
            <button className="pt-btn" disabled={busy === "confirm" || code.trim().length < 6}
              onClick={() => void act("confirm", async () => {
                const r: any = await post("/nexus/me/2fa/confirm", { code });
                setRecoveryCodes(r.recoveryCodes); setSetup(null); setCode("");
                return r.message;
              })}>Confirm and turn on 2FA</button>
            <button className="pt-btn-ghost" onClick={() => { setSetup(null); setCode(""); }}>
              Cancel setup</button>
          </div>
        </div>}
        {data.twoFactor.enabled && <div className="pt-form">
          <p className="pt-ok">2FA is on since {when(data.twoFactor.enabledAt)}.
            Recovery codes left: {data.twoFactor.recoveryCodesLeft}.</p>
          <label>Current password<input type="password" autoComplete="current-password"
            value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <label>Authenticator / recovery code<input autoComplete="one-time-code"
            value={code} onChange={(e) => setCode(e.target.value)}
            placeholder="123456 or SG2F-XXXXX-XXXXX" /></label>
          <div className="pt-flex">
            <button className="pt-btn-ghost" disabled={busy === "recovery" || !password || !code}
              onClick={() => void act("recovery", async () => {
                const r: any = await post("/nexus/me/2fa/recovery-codes",
                  { currentPassword: password, code });
                setRecoveryCodes(r.recoveryCodes); setPassword(""); setCode("");
                return r.message;
              })}>Generate new recovery codes</button>
            <button className="pt-btn-accent" disabled={busy === "disable" || !password || !code}
              onClick={() => {
                if (!window.confirm("Turn off 2FA? Other sessions will be signed out.")) return;
                void act("disable", async () => {
                  const r: any = await post("/nexus/me/2fa/disable",
                    { currentPassword: password, code });
                  setRecoveryCodes([]); setPassword(""); setCode("");
                  return r.message;
                });
              }}>Turn off 2FA</button>
          </div>
        </div>}
        {recoveryCodes.length > 0 && <div className="pt-alert" role="alert">
          <p><strong>Recovery codes — shown once.</strong> Save offline (password manager / printed).
            Each works once if you lose your phone.</p>
          <p>{recoveryCodes.map((c) => <code key={c} className="pt-recovery-code">{c}</code>)}</p>
          <button className="pt-btn-ghost" onClick={async () => {
            try { await navigator.clipboard.writeText(recoveryCodes.join("\n")); setMsg("Recovery codes copied ✓"); }
            catch { setError("Copy failed — select and copy them manually."); }
          }}>Copy codes</button>{" "}
          <button className="pt-btn-ghost" onClick={() => setRecoveryCodes([])}>
            I saved them — hide</button>
        </div>}
      </>}
    </details>

    <details className="pt-card pt-collapse-card">
      <summary><strong>{t("nexus.sessionsTitle")}</strong>
        <span className="pt-muted"> — {data?.sessions.length ?? 0} active; open only if a device looks wrong</span></summary>
      <p className="pt-muted">{t("nexus.sessionsHelp")}</p>
      {data?.sessions.length ? <div className="pt-list">{data.sessions.map((session: any) => (
        <article className="pt-item" key={session.id}>
          <div className="pt-flex"><strong>{session.current ? "This device ✓" : "Other device"}</strong>
            {!session.current && <button className="pt-btn-ghost" disabled={busy === session.id}
              onClick={() => void act(session.id, async () => {
                const r: any = await post(`/nexus/me/sessions/${session.id}/revoke`, {});
                return r.message;
              })}>Sign out this device</button>}</div>
          <p className="pt-muted">{session.device}</p>
          <p className="pt-muted">Signed in {when(session.createdAt)} · last active {when(session.lastSeenAt)} ·
            expires {when(session.expiresAt)}</p>
        </article>))}</div> : <p className="pt-empty">No active sessions found.</p>}
      {data && data.sessions.length > 1 &&
        <button className="pt-btn" disabled={busy === "revoke-others"}
          onClick={() => void act("revoke-others", async () => {
            const r: any = await post("/nexus/me/sessions/revoke-others", {});
            return r.message;
          })}>Sign out all other devices</button>}
    </details>

    <details className="pt-card pt-collapse-card">
      <summary><strong>Team password &amp; 2FA resets (Super Admin)</strong></summary>
      {users.error && <p className="pt-muted">Team list/reset issuance is Super Admin only. {users.error}</p>}
      {users.data?.users.map((u: any) => <article className="pt-item" key={u.id}>
        <div className="pt-flex"><strong>{u.name}</strong>
          <span className="pt-badge grey">{u.twoFactorEnabled ? "2FA on" : "2FA off"}</span>
          {u.mustChangePassword && <span className="pt-badge warn">Temporary password</span>}</div>
        <p className="pt-muted">{u.email} · {u.role.replaceAll("_", " ")} · {u.status} ·
          {u.activeSessions} session(s){u.lastSeenAt ? ` · last active ${when(u.lastSeenAt)}` : ""}</p>
        {data && u.id !== data.account.id && <div className="pt-flex">
          <button className="pt-btn-ghost" onClick={() => setResetUser(u)}>Issue password reset token</button>
          {u.twoFactorEnabled && <button className="pt-btn-ghost" disabled={busy === `2fa-${u.id}`}
            onClick={() => {
              const reason = window.prompt(
                `Identity-check note for resetting ${u.name}'s 2FA (required):`, "");
              if (!reason || reason.trim().length < 5) return;
              if (!window.confirm(`Reset ${u.name}'s 2FA and sign out all their sessions?`)) return;
              void act(`2fa-${u.id}`, async () => {
                const r: any = await post(`/nexus/users/${u.id}/2fa/reset`,
                  { reason, identityVerified: true });
                return r.message;
              });
            }}>Reset their 2FA</button>}
        </div>}
        {data && u.id === data.account.id &&
          <span className="pt-muted">(you — use password/2FA sections above)</span>}
      </article>)}
      {resetUser && <ResetTokenIssuer
        endpoint={`/nexus/users/${resetUser.id}/password-reset-token`}
        label={`${resetUser.name} (${resetUser.email})`} />}
      <p className="pt-muted">Sole owner locked out? Forgot-password email first. Break-glass
        (temporarily re-added SETUP_TOKEN in Cloudflare) resets password only — 2FA/recovery
        code is still required at sign-in, then delete the secret again.</p>
    </details>
  </>;
}
