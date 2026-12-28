import { useCallback, useEffect, useState } from "react";
import { api, patch, post, npr, when } from "../shared/portal-api";
import { ResetTokenIssuer } from "../shared/PasswordForms";
import { SUPPORT_CATEGORY_OPTIONS } from "../shared/support-sections";
import { useText } from "../shared/SiteText";

function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try { setData(await api<T>(path)); setError(""); }
    catch (e: any) { setError(e.message); }
  }, [path]);
  useEffect(() => { const t = setTimeout(reload, path.includes("q=") ? 250 : 0); return () => clearTimeout(t); }, [reload, path]);
  return { data, error, reload };
}
const label = (v: string) => v.replaceAll("_", " ");

/** Central company identity: enter once, used by invoices, Plus payments,
 * footer, support and vendor communication. */
export function CompanyProfile() {
  const [profile, setProfile] = useState<any>(null);
  const [msg, setMsg] = useState(""); const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<any>("/nexus/company-profile")
    .then((d) => setProfile(d.profile)).catch((e) => setError(e.message)); }, []);
  if (!profile) return <section className="pt-card"><h2>Company profile</h2>
    {error ? <p className="pt-error">{error}</p> : <p className="pt-muted">Loading…</p>}</section>;
  const field = (key: string, text: string, type = "text", hint = "") =>
    <label key={key}>{text}<input type={type} value={profile[key] ?? ""} placeholder={hint}
      onChange={(e) => setProfile({ ...profile, [key]: e.target.value })} /></label>;
  const check = (key: string, text: string) =>
    <label className="pt-check" key={key}><input type="checkbox" checked={!!profile[key]}
      onChange={(e) => setProfile({ ...profile, [key]: e.target.checked })} /> {text}</label>;
  async function save() {
    setBusy(true); setMsg(""); setError("");
    try {
      const r = await api<any>("/nexus/company-profile", { method: "PUT", body: JSON.stringify(profile) });
      setProfile(r.profile); setMsg(r.message);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  return <section className="pt-card pt-company">
    <h2>Company profile — enter once, used everywhere</h2>
    <p className="pt-muted">This is the single source for SaveGara legal details, real email/phone,
      bank/eSewa/Khalti/FonePay, invoices, Plus payment details, customer footer, support and
      vendor communication. Bank/wallet details appear on invoices and Plus payment instructions —
      enter only accounts SaveGara really controls.</p>
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    {error && <p className="pt-error" role="alert">{error}</p>}
    <div className="pt-form pt-company-form">
      <h3>1 · Company &amp; legal identity</h3>
      <div className="pt-filter-grid pt-filter-grid-3">
        {field("tradingName", "Trading name")}
        {field("legalName", "Legal company name *", "text", "After registration")}
        {field("registration", "Company registration no.")}
        {field("panVat", "PAN / VAT no. *")}
        {field("website", "Website")}
        {field("issuedBy", "Invoice issued by")}
      </div>
      {check("vatRegistered", "VAT-registered in Nepal — charge VAT 13% and issue TAX INVOICE (off = PAN-only: Nepal still has VAT, but SaveGara must not charge it)")}
      <h3>2 · Registered address (Nepal pin address)</h3>
      <div className="pt-filter-grid pt-filter-grid-3">
        {field("address", "Address *")}
        {field("municipality", "Municipality / city")}
        {field("ward", "Ward")}
        {field("tole", "Tole / area")}
        {field("landmark", "Landmark")}
        {field("plusCode", "Plus Code")}
      </div>
      <h3>3 · Real contact details</h3>
      <div className="pt-filter-grid pt-filter-grid-3">
        {field("supportEmail", "Support email", "email", "support@savegara.com")}
        {field("supportPhone", "Support phone")}
        {field("whatsapp", "WhatsApp")}
        {field("vendorEmail", "Vendor email", "email")}
        {field("vendorPhone", "Vendor phone")}
        {field("financeEmail", "Finance / invoice email", "email")}
        {field("supportHours", "Support hours", "text", "Sun–Fri 9–6 NPT")}
        {field("grievanceName", "Grievance officer")}
        {field("grievanceEmail", "Grievance email", "email")}
        {field("grievancePhone", "Grievance phone")}
      </div>
      <h3>4 · Super Admin / owner (private unless you publish)</h3>
      <div className="pt-filter-grid pt-filter-grid-3">
        {field("ownerName", "Owner / Super Admin name")}
        {field("ownerTitle", "Title")}
        {field("ownerEmail", "Owner email", "email")}
        {field("ownerPhone", "Owner phone")}
      </div>
      {check("showOwnerPublicly", "Show owner name/contact publicly in footer")}
      <h3>5 · Bank &amp; wallets for invoices / Plus payments</h3>
      <div className="pt-filter-grid pt-filter-grid-3">
        {field("bankName", "Bank name")}
        {field("accountName", "Account name")}
        {field("accountNumber", "Account number")}
        {field("esewa", "eSewa ID / number")}
        {field("khalti", "Khalti ID / number")}
        {field("fonepay", "FonePay ID / number")}
      </div>
      <label>Payment instructions shown on invoice / Plus
        <textarea value={profile.paymentInstructions ?? ""}
          placeholder="Pay to the account above and use the invoice number as reference."
          onChange={(e) => setProfile({ ...profile, paymentInstructions: e.target.value })} /></label>
      <h3>6 · Support automation</h3>
      {check("supportAutoAssign", "Auto-assign new tickets/guarantee cases to the least-loaded Nexus admin")}
      <div><button className="pt-btn" disabled={busy} onClick={save}>
        {busy ? "Saving…" : "Save company profile"}</button></div>
      <p className="pt-muted">Confirm legal name/address/PAN-VAT and IRD e-billing/CBMS duties with a
        Nepal accountant before the first live statutory invoice.</p>
    </div>
  </section>;
}

export function Customers() {
  const t = useText();
  const [q, setQ] = useState(""); const [segment, setSegment] = useState("");
  const [status, setStatus] = useState(""); const [plus, setPlus] = useState("");
  const [verified, setVerified] = useState(""); const [activity, setActivity] = useState("");
  const [sort, setSort] = useState("newest"); const [page, setPage] = useState(1);
  const [resetCustomer, setResetCustomer] = useState<any>(null);
  const [pointsCustomer, setPointsCustomer] = useState<any>(null);
  const [pointsData, setPointsData] = useState<any>(null);
  const [pointsType, setPointsType] = useState("");
  const [pointsPage, setPointsPage] = useState(1);
  const [msg, setMsg] = useState("");
  const qs = new URLSearchParams({ page: String(page), pageSize: "25", sort,
    ...(q ? { q } : {}), ...(segment ? { segment } : {}), ...(status ? { status } : {}),
    ...(plus ? { plus } : {}), ...(verified ? { verified } : {}), ...(activity ? { activity } : {}) });
  const { data, error, reload } = useLoad<any>(`/nexus/customers?${qs}`);
  const resetPage = (fn: () => void) => () => { fn(); setPage(1); };
  const s = data?.summary;
  async function loadPoints(u: any, type = pointsType, page = 1) {
    setPointsCustomer(u); setPointsType(type); setPointsPage(page);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: "25",
        ...(type ? { type } : {}) });
      setPointsData(await api<any>(`/nexus/customers/${u.id}/points?${qs}`));
    } catch (e: any) { setMsg(e.message); }
  }
  async function setCustomerStatus(u: any) {
    const next = u.status === "blocked" ? "active" : "blocked";
    const reason = window.prompt(`${next === "blocked" ? "Block" : "Unblock"} ${u.name} — reason`);
    if (!reason) return;
    try { await post(`/nexus/customers/${u.id}/status`, { status: next, reason });
      setMsg(`${u.name} ${next} ✓`); reload(); } catch (e: any) { setMsg(e.message); }
  }
  return <section className="pt-card pt-customers"><h2>{t("nexus.customersTitle")}</h2>
    <p className="pt-muted">Search first. Open a customer only for points, password help or blocking.</p>
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    {error && <p className="pt-error">{error}</p>}
    {s && <>
      <div className="pt-acct-kpis pt-customer-kpis">
        {[["Total", s.total], ["Verified", s.verified], ["Plus active", s.plusActive],
          ["Plus pending", s.plusPending], ["Active 30d", s.active30], ["Blocked", s.blocked]]
          .map(([k, v]: any) => <div className="pt-acct-kpi" key={k}><span>{k}</span><strong>{v}</strong></div>)}
      </div>
      <details className="pt-collapse"><summary>More customer numbers</summary>
        <p className="pt-muted">Repeat no-show {s.repeatNoShow} · dormant points {s.dormantPoints} ·
          points outstanding {s.pointsOutstanding ?? 0} · issued {s.pointsIssued ?? 0} ·
          redeemed {s.pointsRedeemed ?? 0} · liability {npr(s.pointsLiabilityPaisa ?? 0)}
          {s.segments ? ` · Segments: ${Object.entries(s.segments)
            .map(([k, v]) => `${label(k)} ${v}`).join(" · ")}` : ""}</p>
      </details>
    </>}
    <div className="pt-filter-grid pt-customer-filters">
      <label className="pt-filter-search">Search<input value={q} placeholder="Name, mobile, email, referral…"
        onChange={(e) => resetPage(() => setQ(e.target.value))()} /></label>
      <label>Segment<select value={segment} onChange={(e) => resetPage(() => setSegment(e.target.value))()}>
        <option value="">All segments</option>{["plus", "loyal", "redeemed", "claimed", "new"]
          .map((x) => <option key={x} value={x}>{label(x)}</option>)}</select></label>
      <label>Plus<select value={plus} onChange={(e) => resetPage(() => setPlus(e.target.value))()}>
        <option value="">All Plus</option><option value="active">Active</option>
        <option value="pending">Payment pending</option><option value="none">Not member</option></select></label>
      <label>Verified<select value={verified} onChange={(e) => resetPage(() => setVerified(e.target.value))()}>
        <option value="">Any</option><option value="yes">Mobile verified</option>
        <option value="no">Not verified</option></select></label>
      <label>Activity<select value={activity} onChange={(e) => resetPage(() => setActivity(e.target.value))()}>
        <option value="">Any activity</option><option value="active30">Active 30 days</option>
        <option value="dormant90">Dormant 90 days</option></select></label>
      <label>Status / sort<select value={status || sort} onChange={(e) => resetPage(() => {
        if (["active", "blocked"].includes(e.target.value)) setStatus(e.target.value);
        else { setStatus(""); setSort(e.target.value); } })()}>
        <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
        <option value="points">Most points</option><option value="claims">Most claims</option>
        <option value="active">Active only</option><option value="blocked">Blocked only</option></select></label>
    </div>
    <p className="pt-muted pt-count-line">{data ? `${data.total} customers · page ${data.page}/${data.pages}` : "Loading…"}</p>
    {data?.customers?.length ? <div className="pt-table-wrap"><table className="pt-table">
      <thead><tr><th>Customer</th><th>Segment</th><th>Claims</th><th>Points</th><th>Plus</th><th>Status</th><th></th></tr></thead>
      <tbody>{data.customers.map((u: any) => <tr key={u.id}>
        <td><strong>{u.name}</strong><br /><span className="pt-muted">{u.mobile}{u.mobileVerified ? " ✓" : ""}
          {u.email ? ` · ${u.email}` : ""}<br />joined {when(u.createdAt)}
          {u.lastClaimAt ? ` · last claim ${when(u.lastClaimAt)}` : ""}</span></td>
        <td><span className="pt-badge">{label(u.segment)}</span></td>
        <td>{u.claims} ({u.redeemed} redeemed){u.noShowCount ? ` · ${u.noShowCount} no-show` : ""}</td>
        <td><strong>{u.pointsBalance}</strong><br /><span className="pt-muted">
          earned {u.pointsEarned ?? 0} · redeemed {u.pointsRedeemed ?? 0}</span></td>
        <td>{u.plusStatus ?? "—"}</td><td>{u.status}</td>
        <td><div className="pt-row-actions">
          <button className="pt-btn-ghost" title="Points ledger"
            onClick={() => void loadPoints(u, "", 1)}>Points</button>
          <button className="pt-btn-ghost" onClick={() => setResetCustomer(u)}>Password</button>
          <button className="pt-btn-ghost" onClick={() => void setCustomerStatus(u)}>
            {u.status === "blocked" ? "Unblock" : "Block"}</button>
        </div></td></tr>)}</tbody></table></div>
      : data && <p className="pt-empty">No customers match these filters.</p>}
    <div className="pt-flex">
      <button className="pt-btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Previous</button>
      <button className="pt-btn-ghost" disabled={!data || page >= data.pages}
        onClick={() => setPage(page + 1)}>Next →</button>
    </div>
    {pointsCustomer && <div className="pt-item">
      <div className="pt-flex"><strong>⭐ Points — {pointsCustomer.name}</strong>
        <button className="pt-btn-ghost" onClick={() => { setPointsCustomer(null); setPointsData(null); }}>Close</button></div>
      {pointsData ? <>
        <div className="pt-grid">
          {[["Balance", pointsData.summary.balance], ["Earned", pointsData.summary.earned],
            ["Redeemed", pointsData.summary.redeemed], ["Returned", pointsData.summary.returned],
            ["Ready value", npr(pointsData.summary.redeemableNowPaisa)],
            ["Ledger entries", pointsData.summary.entries]]
            .map(([k, v]: any) => <div className="pt-kpi" key={k}><b>{v}</b><span>{k}</span></div>)}
        </div>
        <p className="pt-muted">{pointsData.summary.rules.redeem}</p>
        {!!pointsData.byReason?.length && <p className="pt-muted">By reason: {pointsData.byReason
          .map((r: any) => `${r.label} +${r.credited}/-${r.debited} (${r.entries})`).join(" · ")}</p>}
        <div className="pt-flex">
          {[["", "All"], ["earned", "Earned"], ["redeemed", "Redeemed"], ["returned", "Returned"]]
            .map(([v, text]) => <button key={v || "all"}
              className={`pt-tab ${pointsType === v ? "active" : ""}`}
              onClick={() => void loadPoints(pointsCustomer, v, 1)}>{text}</button>)}
        </div>
        {pointsData.ledger?.length ? <div className="pt-table-wrap"><table className="pt-table">
          <thead><tr><th>When</th><th>Reason</th><th>Change</th><th>Balance after</th><th>Note / source</th></tr></thead>
          <tbody>{pointsData.ledger.map((e: any) => <tr key={e.id}>
            <td>{when(e.createdAt)}</td><td>{e.label}</td>
            <td><strong>{e.delta >= 0 ? "+" : ""}{e.delta}</strong></td>
            <td>{e.balanceAfter ?? "—"}</td>
            <td>{e.note ?? ""}{e.entityKind ? ` ${e.entityKind}` : ""}{e.actorKind ? ` · ${e.actorKind}` : ""}</td>
          </tr>)}</tbody></table></div>
          : <p className="pt-empty">No ledger entries in this view.</p>}
        <div className="pt-flex">
          <button className="pt-btn-ghost" disabled={pointsPage <= 1}
            onClick={() => void loadPoints(pointsCustomer, pointsType, pointsPage - 1)}>← Previous</button>
          <span className="pt-muted">{pointsData.total} entries · page {pointsData.page}/{pointsData.pages}</span>
          <button className="pt-btn-ghost" disabled={pointsPage >= pointsData.pages}
            onClick={() => void loadPoints(pointsCustomer, pointsType, pointsPage + 1)}>Next →</button>
        </div>
      </> : <p className="pt-muted">Loading points ledger…</p>}
    </div>}
    {resetCustomer && <ResetTokenIssuer
      endpoint={`/nexus/customers/${resetCustomer.id}/password-reset-token`}
      label={`${resetCustomer.name} (${resetCustomer.mobile})`} />}
  </section>;
}

export function Analytics() {
  const [days, setDays] = useState("30"); const [category, setCategory] = useState("");
  const [vendorId, setVendorId] = useState(""); const [paymentMode, setPaymentMode] = useState("");
  const [claimStatus, setClaimStatus] = useState(""); const [city, setCity] = useState("");
  const qs = new URLSearchParams({ days, ...(category ? { category } : {}),
    ...(vendorId ? { vendorId } : {}), ...(paymentMode ? { paymentMode } : {}),
    ...(claimStatus ? { claimStatus } : {}), ...(city ? { city } : {}) });
  const { data, error } = useLoad<any>(`/nexus/analytics?${qs}`);
  const s = data?.summary, change = data?.changePct;
  const pct = (v: any) => v == null ? "—" : `${v > 0 ? "+" : ""}${v}% vs previous`;
  return <section className="pt-card"><h2>Insights — filtered, compared, aggregated</h2>
    <p className="pt-muted">Every number below uses the same filters. Nothing raw is loaded;
      change is versus the previous equal-length period.</p>
    {error && <p className="pt-error">{error}</p>}
    <div className="pt-filter-grid">
      <label>Period<select value={days} onChange={(e) => setDays(e.target.value)}>
        <option value="7">Last 7 days</option><option value="30">Last 30 days</option>
        <option value="90">Last 90 days</option><option value="365">Last year</option></select></label>
      <label>Category<select value={category} onChange={(e) => setCategory(e.target.value)}>
        <option value="">All categories</option>{(data?.options?.categories ?? [])
          .map((c: any) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select></label>
      <label>Vendor<select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
        <option value="">All vendors</option>{(data?.options?.vendors ?? [])
          .map((v: any) => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
      <label>Payment<select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
        <option value="">All payment modes</option><option value="pay_at_venue">Pay at venue</option>
        <option value="token">Token via SaveGara</option><option value="full_prepay">Full prepay</option></select></label>
      <label>Claim status<select value={claimStatus} onChange={(e) => setClaimStatus(e.target.value)}>
        <option value="">All statuses</option>{["pending_acceptance", "issued", "redeemed", "cancelled", "no_show", "expired", "disputed"]
          .map((x) => <option key={x} value={x}>{label(x)}</option>)}</select></label>
      <label>City / municipality<select value={city} onChange={(e) => setCity(e.target.value)}>
        <option value="">All places</option>{(data?.options?.cities ?? [])
          .map((x: string) => <option key={x} value={x}>{x}</option>)}</select></label>
    </div>
    {s && <div className="pt-grid">
      {[["Claims", s.claims, pct(change?.claims)], ["Redeemed", s.redeemed, pct(change?.redeemed)],
        ["Redemption rate", `${s.redemptionRate}%`, `${s.cancelled} cancelled · ${s.noShows} no-show`],
        ["Customers", s.customers, `${s.vendors} vendors active`],
        ["Gross paid via SaveGara", npr(s.grossPaidPaisa), pct(change?.grossPaid)],
        ["Commission", npr(s.commissionPaisa), pct(change?.commission)],
        ["Vendor payable", npr(s.vendorPayablePaisa), "released on redemption"],
        ["Refunds due", npr(s.refundsDuePaisa), "Money queue"]]
        .map(([k, v, note]: any) => <div className="pt-kpi" key={k}><b>{v}</b><span>{k}<br />{note}</span></div>)}
    </div>}
    {data?.byCategory?.length > 0 && <><h3>By category</h3><div className="pt-table-wrap">
      <table className="pt-table"><thead><tr><th>Category</th><th>Claims</th><th>Redeemed</th><th>Commission</th></tr></thead>
      <tbody>{data.byCategory.map((r: any) => <tr key={r.slug}><td>{r.category}</td>
        <td>{r.claims}</td><td>{r.redeemed ?? 0}</td><td>{npr(r.commission)}</td></tr>)}</tbody></table></div></>}
    {data?.daily?.length > 0 && <><h3>Daily trend</h3><div className="pt-table-wrap">
      <table className="pt-table"><thead><tr><th>Day</th><th>Claims</th><th>Redeemed</th><th>Gross paid</th><th>Commission</th></tr></thead>
      <tbody>{[...data.daily].reverse().slice(0, 31).map((d: any) => <tr key={d.day}>
        <td>{d.day}</td><td>{d.claims}</td><td>{d.redeemed}</td>
        <td>{npr(d.grossPaidPaisa)}</td><td>{npr(d.commission)}</td></tr>)}</tbody></table></div></>}
    {data?.popularDeals?.length > 0 && <><h3>Popular deals in this slice</h3>
      {data.popularDeals.map((d: any) => <p className="pt-muted" key={d.id}>
        {d.title} · {d.vendorName} · {d.claimed} claimed · {d.redeemed} redeemed · {d.saved} saved</p>)}</>}
    {data?.topVendors?.length > 0 && <><h3>Top vendors in this slice</h3>
      {data.topVendors.map((v: any) => <p className="pt-muted" key={v.id}>
        {v.vendorNumber} {v.businessName} · {v.redeemed} redeemed · {v.claims} claims ·
        commission {npr(v.commissionPaisa)}</p>)}</>}
    <p className="pt-muted">{data?.note}</p>
  </section>;
}

export function Support() {
  const t = useText();
  const [section, setSection] = useState("all");
  const [view, setView] = useState("action"); const [q, setQ] = useState("");
  const [category, setCategory] = useState(""); const [priority, setPriority] = useState("");
  const [assignee, setAssignee] = useState(""); const [page, setPage] = useState(1);
  const [msg, setMsg] = useState(""); const [drafts, setDrafts] = useState<Record<string, any>>({});
  const [selectedTickets, setSelectedTickets] = useState<string[]>([]);
  const qs = new URLSearchParams({ view, section, page: String(page), pageSize: "25",
    ...(q ? { q } : {}), ...(category ? { category } : {}),
    ...(priority ? { priority } : {}), ...(assignee ? { assignee } : {}) });
  const { data, error, reload } = useLoad<any>(`/nexus/support?${qs}`);
  const act = async (fn: () => Promise<any>, done: string) => {
    try { const r = await fn(); setMsg(r?.next ? `${done} ${r.next}` : done); reload(); }
    catch (e: any) { setMsg(e.message); }
  };
  const draft = (id: string) => drafts[id] ?? {};
  const setDraft = (id: string, patchObj: any) =>
    setDrafts({ ...drafts, [id]: { ...draft(id), ...patchObj } });
  const teamOptions = (value: string, onChange: (v: string) => void, aria: string) =>
    <select aria-label={aria} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Unassigned</option>
      {(data?.team ?? []).map((n: any) => <option key={n.id} value={n.id}>
        {n.name} · {label(n.role)} · {n.openTickets + n.openGuarantees} open</option>)}
    </select>;
  const c = data?.counts;
  const categoryOptions = (current?: string) => <>
    {SUPPORT_CATEGORY_OPTIONS.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    {current && !SUPPORT_CATEGORY_OPTIONS.some(([v]) => v === current) &&
      <option value={current}>{label(current)} (old)</option>}
  </>;
  return <section className="pt-card pt-support"><h2>{t("nexus.supportTitle")}</h2>
    <p className="pt-muted">Choose a desk. Ask SaveGara solves first; only real issues become tickets.</p>
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    {error && <p className="pt-error">{error}</p>}
    {c && <div className="pt-acct-kpis pt-support-kpis">
      {[["Open", c.openTickets], ["Mine", c.mine], ["Unassigned", c.unassigned], ["Overdue", c.overdue]]
        .map(([k, v]: any) => <div className="pt-acct-kpi" key={k}><span>{k}</span><strong>{v}</strong></div>)}
    </div>}
    <div className="pt-support-desks" role="tablist" aria-label="Support desks">
      {(data?.sections ?? []).map((s: any) => <button key={s.id} role="tab"
        aria-selected={section === s.id}
        className={`pt-support-desk ${section === s.id ? "active" : ""}`}
        onClick={() => { setSection(s.id); setPage(1); setSelectedTickets([]); }}>
        <strong>{s.label}</strong><span>{s.open} open</span><small>{s.hint}</small>
      </button>)}
    </div>
    <div className="pt-flex pt-subtabs" role="tablist" aria-label="Support view">
      {[["action", "Needs action"], ["mine", "Mine"], ["unassigned", "Unassigned"],
        ["overdue", "Overdue"], ["all", "All"], ["closed", "Resolved / closed"]]
        .map(([v, text]) => <button key={v} className={`pt-tab ${view === v ? "active" : ""}`}
          onClick={() => { setView(v); setPage(1); }}>{text}</button>)}
    </div>
    <div className="pt-filter-grid">
      <label className="pt-filter-search">Search<input value={q} placeholder="Subject, customer, vendor…"
        onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
      <label>Category<select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
        <option value="">All categories</option>{categoryOptions(category)}</select></label>
      <label>Priority<select value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1); }}>
        <option value="">All priorities</option>{["urgent", "high", "normal", "low"]
          .map((x) => <option key={x} value={x}>{label(x)}</option>)}</select></label>
      <label>Assignee<select value={assignee} onChange={(e) => { setAssignee(e.target.value); setPage(1); }}>
        <option value="">Anyone</option><option value="unassigned">Unassigned</option>
        {(data?.team ?? []).map((n: any) => <option key={n.id} value={n.id}>{n.name}</option>)}</select></label>
    </div>
    <p className="pt-muted pt-count-line">{data ? `${data.total} tickets · page ${data.page}/${data.pages}` : "Loading…"}</p>
    {!!selectedTickets.length && <div className="pt-flex">
      <strong>{selectedTickets.length} selected</strong>
      <button className="pt-btn" onClick={() => {
        if (!window.confirm(`Resolve + delete ${selectedTickets.length} selected ticket(s) from the queue?`)) return;
        void act(async () => {
          const r = await post("/nexus/support/resolve-delete-bulk", {
            ids: selectedTickets, reason: "Resolved by Nexus and removed from the support queue." });
          setSelectedTickets([]); return r;
        }, "Selected tickets resolved + deleted ✓");
      }}>✓ Resolve + delete selected</button>
      <button className="pt-btn-ghost" onClick={() => setSelectedTickets([])}>Clear selection</button>
    </div>}

    <h3>Tickets</h3>
    {data?.tickets?.map((t: any) => { const d = draft(t.id); return <article className="pt-item" key={t.id}>
      <div className="pt-flex">
        <label className="pt-check"><input type="checkbox"
          checked={selectedTickets.includes(t.id)}
          onChange={(e) => setSelectedTickets(e.target.checked
            ? [...selectedTickets, t.id]
            : selectedTickets.filter((id) => id !== t.id))} /> Select</label>
        <strong>{t.subject}</strong>
        <span className={`pt-badge ${t.overdue || t.priority === "urgent" ? "warn" : ""}`}>
          {label(t.section ?? t.category)} · {label(t.category)} · {label(t.priority)} · {label(t.status)}{t.overdue ? " · OVERDUE" : ""}</span></div>
      <p className="pt-muted">{t.vendorName ?? t.customerName ?? "Guest"} · {t.source} ·
        assigned {t.assignedName ?? "—"} · due {when(t.dueAt)} · opened {when(t.createdAt)}
        {t.claimCode ? ` · code ${t.claimCode}` : ""}
        {t.spamScore ? ` · spam score ${t.spamScore}` : ""}
        {t.spamFlags?.length ? ` (${t.spamFlags.join(", ")})` : ""}</p>
      {(() => { const phone = t.contactPhone ?? t.customerMobile ?? t.vendorMobile;
        const email = t.contactEmail ?? t.customerEmail ?? t.vendorEmail;
        const name = t.contactName ?? t.customerName ?? t.vendorOwnerName ?? t.vendorName;
        return (phone || email) ? <p className="pt-muted">Contact {name ?? ""}{" "}
          {phone && <><a href={`tel:${phone}`}>📞 {phone}</a>{" · "}
            <a href={`https://wa.me/${String(phone).replace(/[^0-9]/g, "")}`}
              target="_blank" rel="noreferrer">WhatsApp</a></>}
          {email && <>{" · "}<a href={`mailto:${email}`}>✉️ {email}</a></>}</p> : null; })()}
      {t.body && <p>{t.body}</p>}
      {t.transcript && <details><summary>Chat transcript</summary><pre className="pt-pre">{t.transcript}</pre></details>}
      {!!t.messages?.length && <div className="pt-list">{t.messages.map((m: any) =>
        <p className="pt-muted" key={m.id}>{m.visibility === "internal" ? "🔒 Internal" : "💬 Reply"} ·
          {" "}{m.authorName ?? m.authorKind} · {when(m.createdAt)}<br />{m.body}</p>)}</div>}
      {t.subject?.startsWith("Password reset request") && (t.vendorId || t.userId) &&
        <ResetTokenIssuer endpoint={t.vendorId
          ? `/nexus/vendors/${t.vendorId}/password-reset-token`
          : `/nexus/customers/${t.userId}/password-reset-token`}
          label={t.vendorName ?? t.customerName ?? "account holder"} />}
      <div className="pt-filter-grid pt-filter-grid-3">
        <label>Assign to{teamOptions(d.assignedTo ?? t.assignedTo ?? "",
          (v) => setDraft(t.id, { assignedTo: v }), `Assign ${t.subject}`)}</label>
        <label>Priority<select value={d.priority ?? t.priority}
          onChange={(e) => setDraft(t.id, { priority: e.target.value })}>
          {["urgent", "high", "normal", "low"].map((x) => <option key={x} value={x}>{label(x)}</option>)}</select></label>
        <label>Category<select value={d.category ?? t.category}
          onChange={(e) => setDraft(t.id, { category: e.target.value })}>
          {categoryOptions(d.category ?? t.category)}</select></label>
      </div>
      <div className="pt-form">
        <label>Reply to customer/vendor<textarea value={d.reply ?? ""}
          onChange={(e) => setDraft(t.id, { reply: e.target.value })} /></label>
        <label>Internal note (never sent)<textarea value={d.internalNote ?? ""}
          onChange={(e) => setDraft(t.id, { internalNote: e.target.value })} /></label>
        <label>Resolution — what was done<textarea value={d.resolution ?? t.resolution ?? ""}
          onChange={(e) => setDraft(t.id, { resolution: e.target.value })} /></label>
      </div>
      <div className="pt-flex">
        <button className="pt-btn-ghost" onClick={() => act(() => patch(`/nexus/support/${t.id}`, {
          assignedTo: d.assignedTo === undefined ? undefined : d.assignedTo || null,
          priority: d.priority, category: d.category }), "Assignment saved ✓")}>Save assignment</button>
        <button className="pt-btn" disabled={!d.reply && !d.internalNote}
          onClick={() => act(() => patch(`/nexus/support/${t.id}`, {
            reply: d.reply || undefined, internalNote: d.internalNote || undefined,
            assignedTo: d.assignedTo === undefined ? undefined : d.assignedTo || null,
            priority: d.priority, category: d.category }), "Reply/note saved ✓")}>Send reply / save note</button>
        <button className="pt-btn-ghost" onClick={() => act(() => patch(`/nexus/support/${t.id}`,
          { status: "in_progress" }), "In progress ✓")}>Start work</button>
        <button className="pt-btn" disabled={!(d.resolution ?? t.resolution)}
          onClick={() => act(() => patch(`/nexus/support/${t.id}`, {
            status: "resolved", resolution: d.resolution ?? t.resolution,
            reply: d.reply || undefined }), "Ticket resolved ✓ requester notified")}>Resolve</button>
        <button className="pt-btn-ghost" disabled={!(d.resolution ?? t.resolution)}
          onClick={() => act(() => patch(`/nexus/support/${t.id}`, {
            status: "closed", resolution: d.resolution ?? t.resolution }), "Ticket closed ✓")}>Close</button>
      </div>
    </article>; })}
    {data && !data.tickets.length && <p className="pt-empty">No tickets in this view.</p>}
    <div className="pt-flex">
      <button className="pt-btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Previous</button>
      <button className="pt-btn-ghost" disabled={!data || page >= data.pages}
        onClick={() => setPage(page + 1)}>Next →</button>
    </div>

    {(section === "all" || section === "guarantee") && <>
    <h3>Purchase Guarantee cases ({data?.guarantees.length ?? 0} open)</h3>
    <p className="pt-muted">{data?.workflow?.guarantee}</p>
    {data?.guarantees.map((g: any) => { const d = draft(g.id); return <article className="pt-item" key={g.id}>
      <div className="pt-flex"><strong>{g.dealTitle}</strong>
        <span className="pt-badge warn">{label(g.priority)} · due {when(g.dueAt)}</span></div>
      <p className="pt-muted">{g.customerName} · {g.vendorName} · code {g.claimCode} ·
        claim {label(g.claimStatus)} · paid {npr(g.amountPaidPaisa)} · balance {npr(g.balanceDuePaisa)} ·
        assigned {g.assignedName ?? "—"}</p>
      <p>{g.reason}</p>
      <div className="pt-filter-grid pt-filter-grid-3">
        <label>Assign to{teamOptions(d.assignedTo ?? g.assignedTo ?? "",
          (v) => setDraft(g.id, { assignedTo: v }), `Assign guarantee ${g.claimCode}`)}</label>
        <label>Vendor response / evidence<input value={d.vendorResponse ?? g.vendorResponse ?? ""}
          onChange={(e) => setDraft(g.id, { vendorResponse: e.target.value })} /></label>
        <label>Decision note<input value={d.note ?? ""} placeholder="Evidence + why this outcome"
          onChange={(e) => setDraft(g.id, { note: e.target.value })} /></label>
      </div>
      <div className="pt-flex">
        <button className="pt-btn-ghost" onClick={() => act(() => patch(`/nexus/guarantee/${g.id}`, {
          assignedTo: d.assignedTo === undefined ? undefined : d.assignedTo || null,
          vendorResponse: d.vendorResponse }), "Guarantee assignment/evidence saved ✓")}>Save owner/evidence</button>
        {([["refund", "Refund via Money"], ["rebook", "Rebook"],
          ["points_credit", "200 points"], ["rejected", "Reject"]] as const).map(([r, text]) =>
          <button key={r} className="pt-btn-ghost" disabled={!d.note}
            onClick={() => act(() => post(`/nexus/guarantee/${g.id}/resolve`, {
              resolution: r, points: r === "points_credit" ? 200 : undefined, note: d.note,
              assignedTo: d.assignedTo === undefined ? undefined : d.assignedTo || null,
              vendorResponse: d.vendorResponse }), `Guarantee ${label(r)} ✓ customer notified`)}>{text}</button>)}
      </div>
    </article>; })}

    </>}
    {(section === "all" || section === "community_reports") && <>
    <h3>Community pending ({data?.communityPending.length ?? 0})</h3>
    <p className="pt-muted">{data?.workflow?.community}</p>
    {data?.communityPending.map((i: any) => { const d = draft(i.id); return <article className="pt-item" key={i.id}>
      <strong>{i.title}</strong>
      <p className="pt-muted">{i.vendorName} · {i.area ?? ""} · scout {i.scoutName} ·
        assigned {i.assignedName ?? "—"} · {when(i.createdAt)}</p>
      {i.details && <p>{i.details}</p>}
      <div className="pt-filter-grid pt-filter-grid-3">
        <label>Assign to{teamOptions(d.assignedTo ?? i.assignedTo ?? "",
          (v) => setDraft(i.id, { assignedTo: v }), `Assign community ${i.title}`)}</label>
        <label>Review reason<input value={d.reason ?? ""} placeholder="Price/vendor checked, duplicate, wrong area…"
          onChange={(e) => setDraft(i.id, { reason: e.target.value })} /></label>
      </div>
      <div className="pt-flex">
        <button className="pt-btn" onClick={() => act(() => post(`/nexus/community/${i.id}/moderate`,
          { approve: true, reason: d.reason || undefined,
            assignedTo: d.assignedTo === undefined ? undefined : d.assignedTo || null }),
          "Approved +25 scout points ✓")}>Approve</button>
        <button className="pt-btn-ghost" disabled={!d.reason}
          onClick={() => act(() => post(`/nexus/community/${i.id}/moderate`,
            { approve: false, reason: d.reason,
              assignedTo: d.assignedTo === undefined ? undefined : d.assignedTo || null }),
            "Rejected with reason ✓")}>Reject</button>
      </div></article>; })}

    <h3>Reported reviews / deal reports</h3>
    <p className="pt-muted">{data?.workflow?.reports}</p>
    {data?.reportedReviews.map((r: any) => { const d = draft(r.id); return <article className="pt-item" key={r.id}>
      <strong>{r.rating}★ {r.dealTitle}</strong>
      <p>{r.body}</p>
      <p className="pt-muted">{r.customerName} · {r.vendorName} · reported {when(r.reportedAt ?? r.createdAt)}
        {r.reportReason ? ` · ${r.reportReason}` : ""} · assigned {r.assignedName ?? "—"}</p>
      <label>Moderation reason<input value={d.reason ?? ""}
        onChange={(e) => setDraft(r.id, { reason: e.target.value })} /></label>
      <div className="pt-flex">
        <button className="pt-btn-ghost" onClick={() => act(() => post(`/nexus/reviews/${r.id}/moderate`,
          { action: "hide", reason: d.reason || undefined }), "Review hidden ✓")}>Hide review</button>
        <button className="pt-btn-ghost" onClick={() => act(() => post(`/nexus/reviews/${r.id}/moderate`,
          { action: "publish", reason: d.reason || undefined }), "Review restored ✓")}>Restore review</button>
      </div></article>; })}
    {data?.dealReports.map((r: any) => { const d = draft(r.id); return <article className="pt-item" key={r.id}>
      <strong>Deal report — {r.dealTitle ?? r.dealId}</strong>
      <p>{r.reason}</p>
      <p className="pt-muted">{r.customerName} · {r.vendorName ?? ""} · deal {r.dealStatus ?? ""} ·
        assigned {r.assignedName ?? "—"} · {when(r.createdAt)}</p>
      <label>Resolution<input value={d.resolution ?? ""} placeholder="Checked price with vendor; corrected/paused/dismissed because…"
        onChange={(e) => setDraft(r.id, { resolution: e.target.value })} /></label>
      <div className="pt-flex">
        <button className="pt-btn" disabled={!d.resolution}
          onClick={() => act(() => post(`/nexus/deal-reports/${r.id}/resolve`,
            { action: "resolved", resolution: d.resolution }), "Deal report resolved ✓")}>Resolve</button>
        <button className="pt-btn-ghost" disabled={!d.resolution}
          onClick={() => act(() => post(`/nexus/deal-reports/${r.id}/resolve`,
            { action: "resolved", resolution: d.resolution, pauseDeal: true }),
            "Report resolved + deal paused ✓")}>Resolve + pause deal</button>
        <button className="pt-btn-ghost" disabled={!d.resolution}
          onClick={() => act(() => post(`/nexus/deal-reports/${r.id}/resolve`,
            { action: "dismissed", resolution: d.resolution, restoreDeal: true }),
            "Report dismissed + deal restored if paused ✓")}>Dismiss + restore</button>
      </div></article>; })}
    </>}
  </section>;
}
