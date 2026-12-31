import "../shared/portal.css";
import { useCallback, useEffect, useState } from "react";
import { api, patch, post, npr, when } from "../shared/portal-api";
import { AccountSecurity, ApiMonitoring, AuditLog, VendorManage } from "./Extras";
import { Analytics, CompanyProfile, Customers, Support } from "./Operations";
import { PortalChangePassword, PortalResetRedeem, PortalResetRequest } from "../shared/PasswordForms";
import { NexusExports, NexusReview, PayoutDetailsButton } from "./Batch2";
import { DevQa } from "./DevQa";
import { Categories, RefundQueue, TeamRoles } from "./Upgrade";
import { NexusInvoices } from "./Invoices";
import { SiteTextEditor } from "./SiteTextEditor";
import { SiteTextProvider, useText } from "../shared/SiteText";

type Tab = "today" | "vendors" | "customers" | "money" | "support" | "insights" | "settings" | "dev";

/** One place per job — no duplicated lists. Old tabs merged:
 *  Categories & Roles + Account + Audit -> Settings; CRM vendor list ->
 *  Vendors registry "Manage"; Invoices + refund queue + exports -> Money;
 *  Plus & Rewards -> Customers; API monitoring -> Dev/QA. */
const TABS: { id: Tab; label: string; purpose: string; permission?: string }[] = [
  { id: "today", permission: "dashboard.view", label: "Today", purpose: "What needs you now: pending approvals, exceptions inbox, headline numbers." },
  { id: "vendors", permission: "vendors.view", label: "Vendors", purpose: "Vendor registry (SG-V numbers). Manage = CRM stage, notes, suspend, takeover, password reset. Review = documents + price proof. Duplicate = copy an offer to a vendor." },
  { id: "customers", permission: "customers.view", label: "Customers", purpose: "Customers, Plus payments, scratch & prizes — separate desks, filters first." },
  { id: "money", permission: "money.view", label: "Money", purpose: "Accounting: payables, receivables, VAT, ledger, invoices and exports." },
  { id: "support", permission: "support.view", label: "Support", purpose: "Desks: customers, vendors, deals, payments, account/password, webpage/app, guarantee, reports." },
  { id: "insights", permission: "insights.view", label: "Insights", purpose: "Filtered period/category/vendor/payment/place insights with previous-period comparison. Today has headline numbers." },
  { id: "settings", label: "Settings", purpose: "Company, site text, categories, team & custom roles, account, audit, Nexus guide." },
  { id: "dev", permission: "dev.view", label: "Dev / QA", purpose: "Owner only: Coming Soon gate, site text, system checks, launch gates, QA checklist, API keys & logs." },
];

export default function App() {
  const [nexus, setNexus] = useState<any>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [mustChange, setMustChange] = useState(false);
  const [checked, setChecked] = useState(false);
  const [tab, setTab] = useState<Tab>("today");
  const [settingsSub, setSettingsSub] = useState<"company" | "text" | "categories" | "team" | "account" | "audit" | "guide">("company");
  const [vendorFocus, setVendorFocus] = useState<{ id?: string; contract?: string }>({});
  const [texts, setTexts] = useState<Record<string, string> | null>(null);
  useEffect(() => { api<any>("/site-status").then((d) => setTexts(d.texts ?? null)).catch(() => {}); }, []);
  const check = useCallback(async () => {
    try {
      const me: any = await api("/nexus/me");
      setMustChange(!!me.nexus?.mustChangePassword);
      setPermissions(me.nexus?.permissions ?? []);
      setNexus(true);
    } catch { setNexus(null); setMustChange(false); } finally { setChecked(true); }
  }, []);
  useEffect(() => { check(); }, [check]);
  const visibleTabs = TABS.filter((t) => !t.permission || permissions.includes(t.permission));
  const activeTab = visibleTabs.some((t) => t.id === tab) ? tab : (visibleTabs[0]?.id ?? "settings");
  if (!checked) return <main className="pt-shell"><p className="pt-muted">Loading Nexus…</p></main>;
  if (!nexus) return <Login onDone={check} />;
  if (mustChange) return <main className="pt-shell"><div className="pt-auth">
    <header className="pt-header"><a className="pt-logo" href="/"><span className="pt-logo-mark">S</span> SaveGara Nexus</a></header>
    <section className="pt-card"><h1>Set your own password</h1>
      <p className="pt-muted">A Super Admin gave you a temporary password. Company standard:
        temporary passwords cannot open Nexus. Set a personal 12+ character password now,
        then turn on 2FA in Settings → My account.</p>
      <PortalChangePassword minLength={12} onChanged={check} />
      <button className="pt-btn-ghost" onClick={async () => {
        await post("/auth/logout", {}).catch(() => {}); setNexus(null); setMustChange(false);
      }}>Sign out instead</button>
    </section></div></main>;
  return (
    <SiteTextProvider texts={texts}>
    <main className="pt-shell pt-nexus-shell">
      <header className="pt-header">
        <a className="pt-logo" href="/"><span className="pt-logo-mark">S</span> SaveGara Nexus Super Admin</a>
        <div className="pt-flex"><span className="pt-badge">Exceptions only</span>
          <button className="pt-btn-ghost" onClick={async () => { await post("/auth/logout", {}).catch(() => {}); setNexus(null); }}>Sign out</button></div>
      </header>
      <nav className="pt-tabs" aria-label="Nexus">
        {visibleTabs.map((t) => (
          <button key={t.id} className={`pt-tab ${activeTab === t.id ? "active" : ""}`}
            aria-current={activeTab === t.id ? "page" : undefined} onClick={() => setTab(t.id)}>
            {t.label}
          </button>))}
      </nav>
      <p className="pt-tab-purpose">{TABS.find((t) => t.id === activeTab)?.purpose}</p>
      {activeTab === "today" && <Overview
        openPartner={(id: string) => { setVendorFocus({ id }); setTab("vendors"); }}
        openContractQueue={() => { setVendorFocus({ contract: "needs_acknowledgement" }); setTab("vendors"); }} />}
      {activeTab === "vendors" && <VendorsTab focus={vendorFocus} />}
      {activeTab === "customers" && <CustomersTab />}
      {activeTab === "money" && <MoneyTab
        onEditCompany={() => { setSettingsSub("company"); setTab("settings"); }}
        onCustomers={() => setTab("customers")} />}
      {activeTab === "support" && <Support />}
      {activeTab === "insights" && <Analytics />}
      {activeTab === "settings" && <SettingsTab sub={settingsSub} setSub={setSettingsSub} />}
      {activeTab === "dev" && <><DevQa /><ApiMonitoring /></>}
    </main>
    </SiteTextProvider>
  );
}

function SubTabs<T extends string>({ items, value, onChange, label }:
  { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return <div className="pt-flex pt-subtabs" role="group" aria-label={label}>
    {items.map((i) => <button key={i.id} type="button" aria-pressed={value === i.id}
      className={`pt-tab ${value === i.id ? "active" : ""}`} onClick={() => onChange(i.id)}>{i.label}</button>)}
  </div>;
}

function VendorsTab({ focus }: { focus?: { id?: string; contract?: string } }) {
  const [sub, setSub] = useState<"registry" | "review" | "duplicate">("registry");
  return <>
    <SubTabs label="Vendors sections" value={sub} onChange={setSub} items={[
      { id: "registry", label: "Registry & manage" },
      { id: "review", label: "Review: documents & price proof" },
      { id: "duplicate", label: "Duplicate offer" }]} />
    {sub === "registry" && <Vendors focus={focus} />}
    {sub === "review" && <NexusReview />}
    {sub === "duplicate" && <NexusOffers />}
  </>;
}

function BookingFeeQueue() {
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setData(await api<any>("/nexus/booking-fees")); setError(""); }
    catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 10000); return () => clearInterval(t); }, [load]);
  return <section className="pt-card"><h2>Booking fees to confirm</h2>
    <p className="pt-muted">Customer pays only this fee to SaveGara by eSewa, Khalti, Fonepay/QR or bank. Confirm the transaction ID to issue the claim code and receipt. The venue price is paid to the vendor.</p>
    {error && <p className="pt-error">{error}</p>}
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    {data && <p className="pt-muted">Paid fees {data.summary.paidCount} · fee income {npr(data.summary.feeIncomePaisa)} · redeemed {data.summary.redeemedCount}. {data.note}</p>}
    {data?.pending?.length ? <div className="pt-table-wrap"><table className="pt-table"><thead><tr>
      <th>Customer</th><th>Deal</th><th>Fee</th><th>Paid via</th><th>Transaction ID</th><th></th></tr></thead>
      <tbody>{data.pending.map((r: any) => <tr key={r.id}>
        <td><strong>{r.customerName}</strong><br /><span className="pt-muted">{r.mobile}</span></td>
        <td>{r.dealTitle}<br /><span className="pt-muted">{r.vendorName}</span></td>
        <td>{npr(r.amountPaisa)}</td><td>{r.provider}</td><td>{r.transactionRef}</td>
        <td><div className="pt-flex">
          <button className="pt-btn" onClick={async () => {
            try { const v = await post<any>(`/nexus/booking-fees/${r.id}/verify`, { approve: true });
              setMsg(`Confirmed. Code ${v.claimCode} and receipt ${v.receiptNumber} issued.`); void load(); }
            catch (e: any) { setMsg(e.message); }
          }}>Confirm & issue code</button>
          <button className="pt-btn-ghost" onClick={async () => {
            try { await post(`/nexus/booking-fees/${r.id}/verify`, { approve: false });
              setMsg("Rejected. No fee kept and no code issued."); void load(); }
            catch (e: any) { setMsg(e.message); }
          }}>Reject</button>
        </div></td>
      </tr>)}</tbody></table></div>
      : <p className="pt-empty">No booking-fee payments waiting.</p>}
  </section>;
}

function CustomersTab() {
  const [sub, setSub] = useState<"customers" | "plus" | "fees" | "rewards">("customers");
  return <>
    <SubTabs label="Customers sections" value={sub} onChange={setSub} items={[
      { id: "customers", label: "Customers" },
      { id: "plus", label: "Plus payments" },
      { id: "fees", label: "Booking fees" },
      { id: "rewards", label: "Scratch, wheel & prizes" }]} />
    {sub === "customers" && <Customers />}
    {sub === "plus" && <Rewards section="plus" />}
    {sub === "fees" && <><BookingFeeQueue /><BookingFeeLedger /></>}
    {sub === "rewards" && <Rewards section="rewards" />}
  </>;
}

function BookingFeeLedger() {
  const { data, error } = useLoad<any>("/nexus/money/booking-fee-ledger");
  const today = new Date().toISOString().slice(0, 10);
  const todayRow = (data?.daily ?? []).find((d: any) => d.date === today);
  const totals = data?.totals;
  return <section className="pt-card">
    <div className="pt-flex"><h2>Booking-fee ledger</h2>
      <a className="pt-btn-ghost pt-export-btn" href="/api/v1/nexus/export/booking-fee-ledger.csv">⬇ Export CSV</a></div>
    <p className="pt-muted">Confirmed booking-fee receipts only. SaveGara does not invent payments. Venue prices stay with the vendor.</p>
    {error && <p className="pt-error">{error}</p>}
    {!data && !error && <p className="pt-muted">Loading ledger…</p>}
    {totals && <p className="pt-muted">
      Today ({today}): confirmed fees {npr(todayRow?.confirmedFeePaisa ?? 0)} · refunds due {npr(todayRow?.refundsDuePaisa ?? 0)} · refunds recorded {npr(todayRow?.refundsRecordedPaisa ?? 0)}.
      All receipts: confirmed {npr(totals.confirmedFeePaisa)} · refunds due {npr(totals.refundsDuePaisa)} · refunds recorded {npr(totals.refundsRecordedPaisa)}.
    </p>}
    {data?.daily?.length ? <div className="pt-table-wrap"><table className="pt-table"><thead><tr>
      <th>Date</th><th>Confirmed fees</th><th>Refunds due</th><th>Refunds recorded</th></tr></thead>
      <tbody>{data.daily.map((d: any) => <tr key={d.date}>
        <td>{d.date}</td>
        <td>{npr(d.confirmedFeePaisa)} · {d.confirmedCount}</td>
        <td>{npr(d.refundsDuePaisa)} · {d.refundsDueCount}</td>
        <td>{npr(d.refundsRecordedPaisa)} · {d.refundsRecordedCount}</td>
      </tr>)}</tbody></table></div> : data ? <p className="pt-empty">No booking-fee receipts yet.</p> : null}
    {data?.entries?.length ? <div className="pt-table-wrap"><table className="pt-table"><thead><tr>
      <th>Date</th><th>Receipt</th><th>Vendor</th><th>Customer</th><th>Fee</th><th>VAT</th>
      <th>Provider</th><th>Transaction ID</th><th>Refund</th></tr></thead>
      <tbody>{data.entries.map((r: any) => <tr key={r.receiptNumber}>
        <td>{r.date}</td><td>{r.receiptNumber}</td><td>{r.vendorName}</td><td>{r.customerName}</td>
        <td>{npr(r.feePaisa)}</td><td>{r.vatPaisa ? npr(r.vatPaisa) : "—"}</td>
        <td>{r.provider ?? "—"}</td><td>{r.transactionRef ?? "—"}</td>
        <td>{r.refundStatus === "refund_due" ? "Refund due" : r.refundStatus === "refunded" ? "Refunded" : "—"}</td>
      </tr>)}</tbody></table></div> : null}
  </section>;
}

function MoneyTab({ onEditCompany, onCustomers }:
  { onEditCompany: () => void; onCustomers: () => void }) {
  const [sub, setSub] = useState<"queues" | "ledger" | "invoices" | "exports">("queues");
  return <>
    <SubTabs label="Money sections" value={sub} onChange={setSub} items={[
      { id: "queues", label: "Accounting & payables" },
      { id: "ledger", label: "Booking-fee ledger" },
      { id: "invoices", label: "Invoices & VAT" },
      { id: "exports", label: "Exports" }]} />
    {sub === "queues" && <><Money onGoSub={setSub} onCustomers={onCustomers} /><RefundQueue /></>}
    {sub === "ledger" && <BookingFeeLedger />}
    {sub === "invoices" && <NexusInvoices onEditCompany={onEditCompany} />}
    {sub === "exports" && <NexusExports />}
  </>;
}

function SettingsTab({ sub, setSub }: {
  sub: "company" | "text" | "categories" | "team" | "account" | "audit" | "guide";
  setSub: (v: "company" | "text" | "categories" | "team" | "account" | "audit" | "guide") => void;
}) {
  return <>
    <SubTabs label="Settings sections" value={sub} onChange={setSub} items={[
      { id: "company", label: "Company profile" },
      { id: "text", label: "Site text" },
      { id: "categories", label: "Categories" },
      { id: "team", label: "Team & roles" },
      { id: "account", label: "My account" },
      { id: "audit", label: "Audit log" },
      { id: "guide", label: "Where is everything?" }]} />
    {sub === "company" && <CompanyProfile />}
    {sub === "text" && <SiteTextEditor />}
    {sub === "categories" && <Categories />}
    {sub === "team" && <TeamRoles />}
    {sub === "account" && <AccountSecurity />}
    {sub === "audit" && <AuditLog />}
    {sub === "guide" && <NexusGuide />}
  </>;
}

function NexusGuide() {
  return <section className="pt-card pt-guide">
    <h2>Where is everything? — Nexus guide</h2>
    <div className="pt-table-wrap"><table className="pt-table">
      <thead><tr><th>Tab</th><th>Use it for</th></tr></thead>
      <tbody>{TABS.map((t) => <tr key={t.id}><td><strong>{t.label}</strong></td>
        <td>{t.purpose}</td></tr>)}</tbody></table></div>
    <p className="pt-muted">One place per job: CRM is Vendors → Manage; review is
      Vendors → Review; Plus and scratch/prizes are separate Customers desks;
      payouts, refunds, invoices/VAT and exports are under Money; company,
      site text, categories, team/custom roles, account and audit are here in Settings.</p>
  </section>;
}

function Login({ onDone }: { onDone: () => void }) {
  const [setup, setSetup] = useState<{ setupRequired: boolean; setupConfigured: boolean } | null>(null);
  useEffect(() => { api<any>("/nexus/setup/status").then(setSetup).catch(() => setSetup(null)); }, []);
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false); const [notice, setNotice] = useState("");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const r: any = await post("/nexus/auth/login", { email, password });
      if (r.requires2fa) { setChallenge(r.challengeToken); setPassword(""); setNotice(r.message); }
      else onDone();
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  async function submit2fa(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const r: any = await post("/nexus/auth/login/2fa", { challengeToken: challenge, code });
      setChallenge(""); setCode("");
      if (r.warning) setNotice(r.warning);
      onDone();
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  if (setup?.setupRequired) return <Setup configured={setup.setupConfigured} onDone={onDone} />;
  return <main className="pt-shell"><div className="pt-auth">
    <header className="pt-header"><a className="pt-logo" href="/"><span className="pt-logo-mark">S</span> SaveGara Nexus</a></header>
    <section className="pt-card"><h1>Nexus login</h1>
      <p className="pt-muted">Owner/team accounts only. Every sensitive action is audited and vendor-visible where it touches a vendor.</p>
      {notice && <p className="pt-ok" role="status">{notice}</p>}
      {error && <p className="pt-error" role="alert">{error}</p>}
      {!forgot && challenge && <form className="pt-form" onSubmit={submit2fa}>
        <h2>Two-factor code</h2>
        <p className="pt-muted">Password accepted. Enter the 6-digit authenticator code,
          or one recovery code (SG2F-…). This challenge expires in 10 minutes.</p>
        <label>Authenticator / recovery code
          <input required autoFocus autoComplete="one-time-code" value={code}
            onChange={(e) => setCode(e.target.value)} placeholder="123456 or SG2F-XXXXX-XXXXX" /></label>
        <button className="pt-btn" disabled={busy}>{busy ? "Checking…" : "Verify and sign in"}</button>
        <button type="button" className="pt-btn-ghost"
          onClick={() => { setChallenge(""); setCode(""); setNotice(""); }}>Back to password</button>
      </form>}
      {!forgot && !challenge && <form className="pt-form" onSubmit={submit}>
        <label>Email<input required type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label>Password<input required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button className="pt-btn" disabled={busy}>{busy ? "Please wait…" : "Sign in to Nexus"}</button>
      </form>}
      {!challenge && <p><button className="pt-btn-ghost" onClick={() => setForgot(!forgot)}>
        {forgot ? "Back to sign in" : "Forgot password?"}</button></p>}
      {forgot && <>
        <PortalResetRequest kind="nexus" />
        <p className="pt-muted">No access to that inbox? Another Nexus Super Admin can
          issue you a one-time token (Account tab). Sole owner locked out with no
          email access? Use break-glass below with a temporarily re-added
          SETUP_TOKEN secret in Cloudflare, then delete the secret again.</p>
        <PortalResetRedeem kind="nexus" minLength={12} onDone={(identifier) => {
          setEmail(identifier); setPassword(""); setForgot(false);
          setNotice("Password reset ✓ Sign in with your new password.");
        }} />
        <BreakGlass onDone={(identifier) => {
          setEmail(identifier); setPassword(""); setForgot(false);
          setNotice("Password reset ✓ Sign in, then delete the SETUP_TOKEN secret in Cloudflare and redeploy.");
        }} />
      </>}
    </section></div></main>;
}

/** Sole-owner break-glass: SETUP_TOKEN secret temporarily re-added in
 *  Cloudflare (only someone with Cloudflare access can set it). */
function BreakGlass({ onDone }: { onDone: (email: string) => void }) {
  const [email, setEmail] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (password !== confirm) { setError("New passwords do not match."); return; }
    setBusy(true);
    try {
      await post("/nexus/auth/password-reset/break-glass",
        { email, setupToken, newPassword: password });
      setSetupToken(""); setPassword(""); setConfirm("");
      onDone(email);
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  return <form className="pt-form" onSubmit={submit}>
    <h2>Sole owner break-glass</h2>
    <p className="pt-muted">In Cloudflare: Workers &amp; Pages → savegara-app-test → Settings →
      Variables and Secrets → re-add secret <strong>SETUP_TOKEN</strong> (long random value, 32+ characters),
      redeploy, reset here, then <strong>delete the secret and redeploy again</strong>.
      Never put the value in GitHub or chat. All Nexus sessions are signed out.</p>
    {error && <p className="pt-error" role="alert">{error}</p>}
    <label>Nexus owner email<input required type="email" autoComplete="username"
      value={email} onChange={(e) => setEmail(e.target.value)} /></label>
    <label>Setup token (SETUP_TOKEN secret)<input required type="password" autoComplete="off"
      value={setupToken} onChange={(e) => setSetupToken(e.target.value)} /></label>
    <label>New password (12+ characters)<input required type="password" minLength={12}
      autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
    <label>Confirm new password<input required type="password" minLength={12}
      autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
    <button className="pt-btn-accent" disabled={busy}>{busy ? "Resetting…" : "Reset Nexus owner password"}</button>
  </form>;
}

/** One-time first-owner creation. Shown only while no Nexus owner exists;
 *  the API permanently disables it after the first owner is created. */
function Setup({ configured, onDone }: { configured: boolean; onDone: () => void }) {
  const [name, setName] = useState(""); const [email, setEmail] = useState("");
  const [password, setPassword] = useState(""); const [confirm, setConfirm] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (password !== confirm) { setError("Passwords do not match"); return; }
    setBusy(true);
    try {
      await post("/nexus/setup", { setupToken, name, email, password });
      setSetupToken(""); setPassword(""); setConfirm("");
      onDone();
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  return <main className="pt-shell"><div className="pt-auth">
    <header className="pt-header"><a className="pt-logo" href="/"><span className="pt-logo-mark">S</span> SaveGara Nexus</a></header>
    <section className="pt-card"><h1>Create Nexus owner</h1>
      <p className="pt-muted">One-time setup — no Nexus owner exists yet. This creates the Nexus Super Admin and then disables itself permanently.</p>
      {!configured && <p className="pt-alert" role="alert">Setup token not configured yet. In Cloudflare: Workers &amp; Pages → savegara-app-test → Settings → Variables and Secrets → add secret <strong>SETUP_TOKEN</strong> (a long random value, 32+ characters), redeploy, then reload this page. Never put the value in GitHub or chat.</p>}
      {error && <p className="pt-error" role="alert">{error}</p>}
      <form className="pt-form" onSubmit={submit}>
        <label>Your name<input required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
        <label>Email<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></label>
        <label>New password (12+ characters)<input required type="password" minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></label>
        <label>Confirm password<input required type="password" minLength={12} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></label>
        <label>Setup token (the SETUP_TOKEN secret you set in Cloudflare)
          <input required type="password" value={setupToken} onChange={(e) => setSetupToken(e.target.value)} autoComplete="off" /></label>
        <button className="pt-btn" disabled={busy || !configured}>{busy ? "Creating owner…" : "Create Nexus owner"}</button>
      </form>
      <p className="pt-muted">After this succeeds: delete the SETUP_TOKEN secret in Cloudflare. Setup stays disabled either way.</p>
    </section></div></main>;
}

function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null); const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try { setData(await api<T>(path)); setError(""); } catch (e: any) { setError(e.message); }
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload };
}

function Overview({ openPartner, openContractQueue }:
  { openPartner: (id: string) => void; openContractQueue: () => void }) {
  const { data, error, reload } = useLoad<any>("/nexus/overview");
  const [notesView, setNotesView] = useState<"inbox" | "archived">("inbox");
  const notes = useLoad<any>(`/notifications?view=${notesView}`);
  const [msg, setMsg] = useState("");
  async function acknowledgeContract(v: any) {
    const note = window.prompt(
      `Acknowledge and park ${v.businessName}'s signed contract? Optional note:`, "");
    if (note === null) return;
    setMsg("");
    try {
      const r: any = await post(`/nexus/vendors/${v.id}/contract/acknowledge`,
        { note: note || undefined });
      setMsg(`${v.businessName}: ${r.message} Next: ${r.nextAction.label}.`);
      reload();
    } catch (e: any) { setMsg(e.message); }
  }
  async function approve(id: string, name: string) {
    setMsg("");
    try { await post(`/nexus/vendors/${id}/approve`, {}); setMsg(`${name} approved ✓ — vendor notified, action audited.`); reload(); }
    catch (e: any) { setMsg(e.message); }
  }
  if (error) return <p className="pt-error" role="alert">{error}</p>;
  if (!data) return <p className="pt-muted">Loading overview…</p>;
  const k = data.kpis;
  return <>
    <div className="pt-grid">
      {[["Vendors", k.vendors], ["Pending approval", k.pendingVendors], ["Live deals", k.liveDeals],
        ["Customers", k.customers], ["Claims", k.claims], ["Redeemed", k.redeemed], ["Open support", k.openTickets],
        ["Contracts to acknowledge", k.contractNeedsAck ?? 0]
      ].map(([label, v]) => <div className="pt-kpi" key={label as string}><b>{v as number}</b><span>{label}</span></div>)}
    </div>
    {msg && <p className="pt-ok">{msg}</p>}
    <section className="pt-card"><h2>Exceptions — pending vendor approvals</h2>
      {data.exceptions.pendingVendorApprovals.length ? <div className="pt-list">
        {data.exceptions.pendingVendorApprovals.map((v: any) => (
          <article className="pt-item" key={v.id}><div className="pt-flex"><strong>{v.businessName}</strong>
            <button className="pt-btn" onClick={() => approve(v.id, v.businessName)}>Approve vendor</button></div>
            <p className="pt-muted">{v.category ?? "—"} · {v.email} · {v.mobile} · joined {when(v.createdAt)}</p></article>))}
      </div> : <p className="pt-empty">No pending approvals. Nothing needs Nexus right now.</p>}
    </section>
    <section className="pt-card pt-contract-queue">
      <div className="pt-flex"><h2>🤝 Contract signed — acknowledge &amp; park partner</h2>
        <button className="pt-btn-ghost" onClick={openContractQueue}>Open in Vendors</button></div>
      <p className="pt-muted">When a company signs, it lands here once. Check the signed copy,
        acknowledge it, and the partner record is parked in <strong>Vendors → Manage</strong> forever.
        If they are still pending approval, approve/reject is the next step; if approved,
        help them finish pin/first offer. Nothing else is needed from Admin.</p>
      {data.exceptions.contractSignings?.length ? <div className="pt-list">
        {data.exceptions.contractSignings.map((v: any) => (
          <article className="pt-item" key={v.id}>
            <div className="pt-flex"><strong>{v.vendorNumber ?? ""} {v.businessName}</strong>
              <span className="pt-badge warn">{v.status.replaceAll("_", " ")}</span></div>
            <p className="pt-muted">Signed by {v.signerName} · {when(v.acceptedAt)} · {v.email} · {v.mobile}</p>
            <p><strong>Next:</strong> {v.nextAction.label}. <span className="pt-muted">{v.nextAction.detail}</span></p>
            <div className="pt-flex">
              <a className="pt-btn-ghost" href={`/api/v1/nexus/vendors/${v.id}/contract/signed-copy.pdf`}>
                ⬇ Signed copy PDF</a>
              <button className="pt-btn" onClick={() => void acknowledgeContract(v)}>
                ✓ Acknowledge &amp; park partner</button>
              <button className="pt-btn-ghost" onClick={() => openPartner(v.id)}>Open partner</button>
              {v.status === "pending_approval" &&
                <button className="pt-btn-ghost" onClick={() => approve(v.id, v.businessName)}>
                  Approve vendor</button>}
            </div>
          </article>))}
      </div> : <p className="pt-empty">No signed contracts waiting. New signatures appear here automatically.</p>}
    </section>
    <LiveActivity />
    <details className="pt-card" onToggle={(e) => {
      if ((e.currentTarget as HTMLDetailsElement).open && notesView === "inbox")
        void post("/notifications/read-all", {}).then(() => notes.reload()).catch(() => {});
    }}>
      <summary><strong>Notifications {notes.data ? `(${notes.data.unread} unread · ${notes.data.archivedCount ?? 0} archived)` : ""}</strong>
      <span className="pt-muted"> — seen archives after 24h</span></summary>
      <p className="pt-muted">{notes.data?.archiveRule ??
        "Seen → archived after 24 hours. Unseen info → 72 hours. Unseen important → 7 days."}
        {" "}Live activity above is the action inbox; resolved approval/contract
        notifications archive automatically so counts cannot disagree.</p>
      <div className="pt-flex pt-subtabs" role="tablist" aria-label="Notifications view">
        <button className={`pt-tab ${notesView === "inbox" ? "active" : ""}`}
          onClick={() => setNotesView("inbox")}>Inbox</button>
        <button className={`pt-tab ${notesView === "archived" ? "active" : ""}`}
          onClick={() => setNotesView("archived")}>Archived ({notes.data?.archivedCount ?? 0})</button>
        {notesView === "inbox" && <button className="pt-btn-ghost" onClick={async () => {
          await post("/notifications/archive-seen", {}).catch(() => {}); notes.reload();
        }}>Archive seen now</button>}
      </div>
      {notes.data?.notifications.length ? <div className="pt-list">{notes.data.notifications.map((n: any) => (
        <article className="pt-item" key={n.id}><div className="pt-flex"><strong>{n.title}</strong>
          {notesView === "archived"
            ? <button className="pt-btn-ghost" onClick={async () => {
                await post(`/notifications/${n.id}/restore`, {}).catch(() => {}); notes.reload();
              }}>Restore</button>
            : <button className="pt-btn-ghost" aria-label={`Archive ${n.title}`}
                onClick={async () => { await post(`/notifications/${n.id}/dismiss`, {}).catch(() => {}); notes.reload(); }}>Archive</button>}</div>
          <p className="pt-muted">{n.body} · {when(n.createdAt)}
            {n.archivedAt ? ` · archived ${when(n.archivedAt)}` : n.autoArchiveAt ? ` · archives ${when(n.autoArchiveAt)}` : ""}</p></article>))}
      </div> : <p className="pt-empty">{notesView === "archived" ? "Nothing archived yet." : "Inbox clear."}</p>}
    </details>
  </>;
}

const PRIORITY_LABEL: Record<string, string> = {
  critical: "🔴 Critical", important: "🟠 Important", routine: "Routine", noise: "Noise",
};

/** Live activity = exceptions inbox. Default shows only critical+important;
 *  routine auto-archives (7d), noise 2d, important 30d, critical never. */
function LiveActivity() {
  const [view, setView] = useState("needs_action");
  const [priority, setPriority] = useState(""); const [category, setCategory] = useState("");
  const [vendorId, setVendorId] = useState(""); const [q, setQ] = useState("");
  const [range, setRange] = useState("all"); const [group, setGroup] = useState("none");
  const [page, setPage] = useState(1); const [selected, setSelected] = useState<Set<string>>(new Set());
  const [data, setData] = useState<any>(null); const [msg, setMsg] = useState(""); const [error, setError] = useState("");
  const from = range === "all" ? "" : new Date(Date.now() -
    ({ "24h": 1, "7d": 7, "30d": 30 } as any)[range] * 86400000).toISOString();
  const qs = new URLSearchParams({ view, page: String(page), pageSize: "25", group,
    ...(priority ? { priority } : {}), ...(category ? { category } : {}),
    ...(vendorId ? { vendorId } : {}), ...(q ? { q } : {}), ...(from ? { from } : {}) });
  const load = useCallback(async () => {
    try { setData(await api(`/nexus/activity?${qs}`)); setError(""); }
    catch (e: any) { setError(e.message); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, priority, category, vendorId, q, range, group, page]);
  useEffect(() => { const t = setTimeout(load, q ? 350 : 0); return () => clearTimeout(t); }, [load, q]);
  const reset = (fn: () => void) => () => { fn(); setPage(1); setSelected(new Set()); };
  async function archive(bodyObj: any, label: string) {
    if (!window.confirm(label)) return;
    try {
      const r: any = await post("/nexus/activity/archive", bodyObj);
      setMsg(`Archived ${r.archived} item(s) ✓`); setSelected(new Set()); load();
    } catch (e: any) { setMsg(e.message); }
  }
  const filters = { priority: priority || undefined, category: category || undefined,
    vendorId: vendorId || undefined, q: q || undefined, from: from || undefined };
  const c = data?.counts;
  return <section className="pt-card">
    <div className="pt-flex"><h2>Live activity — needs action first</h2>
      {c && <span className="pt-badge">{c.needsAction} need action · {c.routine} routine · {c.archived} archived</span>}</div>
    <p className="pt-muted">Critical never auto-archives. Important auto-archives after 30 days, routine 7 days, noise 2 days. Archived items are deleted after 180 days (critical kept).</p>
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    {error && <p className="pt-error" role="alert">{error}</p>}
    <div className="pt-flex pt-activity-tabs" role="tablist" aria-label="Activity view">
      {[["needs_action", `Needs action${c ? ` (${c.needsAction})` : ""}`],
        ["all", "All live"], ["archived", `Archived${c ? ` (${c.archived})` : ""}`]].map(([v, label]) =>
        <button key={v} className={`pt-tab ${view === v ? "active" : ""}`}
          onClick={reset(() => setView(v))}>{label}</button>)}
    </div>
    <div className="pt-activity-filters">
      <input aria-label="Search activity" placeholder="Search summary, event, company…"
        value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      <select aria-label="Priority" value={priority} onChange={(e) => reset(() => setPriority(e.target.value))()}>
        <option value="">All priorities</option>
        {Object.entries(PRIORITY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <select aria-label="Category" value={category} onChange={(e) => reset(() => setCategory(e.target.value))()}>
        <option value="">All categories</option>
        {(data?.byCategory ?? []).map((r: any) =>
          <option key={r.category} value={r.category}>{r.category} ({r.count})</option>)}
      </select>
      <select aria-label="Company" value={vendorId} onChange={(e) => reset(() => setVendorId(e.target.value))()}>
        <option value="">All companies</option>
        {(data?.vendors ?? []).map((v: any) =>
          <option key={v.id} value={v.id}>{v.name} ({v.count}{v.critical ? `, ${v.critical} critical` : ""})</option>)}
      </select>
      <select aria-label="Date range" value={range} onChange={(e) => reset(() => setRange(e.target.value))()}>
        <option value="all">All time</option><option value="24h">Last 24 hours</option>
        <option value="7d">Last 7 days</option><option value="30d">Last 30 days</option>
      </select>
      <select aria-label="Group by" value={group} onChange={(e) => setGroup(e.target.value)}>
        <option value="none">No grouping</option><option value="vendor">Group by company</option>
        <option value="category">Group by category</option><option value="day">Group by day</option>
      </select>
    </div>
    {group !== "none" && data?.groups?.length > 0 && <div className="pt-grid">
      {data.groups.map((g: any) => <button key={String(g.key)} className="pt-kpi pt-group-card"
        onClick={reset(() => {
          if (group === "vendor" && g.key) setVendorId(g.key);
          if (group === "category") setCategory(g.key);
          setGroup("none");
        })}>
        <b>{g.count}</b><span>{g.label}{g.critical ? ` · 🔴 ${g.critical}` : ""} · latest {when(g.latestAt)}</span>
      </button>)}
    </div>}
    {view !== "archived" && data?.activity?.length > 0 && <div className="pt-flex">
      <span className="pt-muted">{data.total} item(s) · page {data.page}/{data.pages}</span>
      <span className="pt-flex">
        <button className="pt-btn-ghost" disabled={!selected.size}
          onClick={() => archive({ ids: [...selected] }, `Archive ${selected.size} selected item(s)?`)}>
          Archive selected ({selected.size})</button>
        <button className="pt-btn-ghost"
          onClick={() => archive({ filters }, "Archive all matching items? Critical items are kept.")}>
          Archive matching (keep critical)</button>
      </span>
    </div>}
    {!data ? <p className="pt-muted">Loading activity…</p>
      : data.activity.length ? <div className="pt-table-wrap"><table className="pt-table">
        <thead><tr>{view !== "archived" && <th><input type="checkbox" aria-label="Select page"
          checked={data.activity.every((a: any) => selected.has(a.id))}
          onChange={(e) => setSelected(e.target.checked
            ? new Set(data.activity.map((a: any) => a.id)) : new Set())} /></th>}
          <th>Priority</th><th>When</th><th>Company</th><th>Event</th><th>Summary</th><th></th></tr></thead>
        <tbody>{data.activity.map((a: any) => <tr key={a.id}>
          {view !== "archived" && <td><input type="checkbox" aria-label={`Select ${a.summary}`}
            checked={selected.has(a.id)} onChange={(e) => {
              const next = new Set(selected);
              e.target.checked ? next.add(a.id) : next.delete(a.id); setSelected(next);
            }} /></td>}
          <td><span className={`pt-badge ${a.priority === "critical" ? "warn" : a.priority === "routine" || a.priority === "noise" ? "grey" : ""}`}>
            {PRIORITY_LABEL[a.priority] ?? a.priority}</span></td>
          <td>{when(a.createdAt)}</td><td>{a.vendorName ?? "—"}</td>
          <td>{a.eventKind.replaceAll("_", " ")}</td><td>{a.summary}</td>
          <td>{view === "archived"
            ? <button className="pt-btn-ghost" onClick={async () => {
                await post(`/nexus/activity/${a.id}/unarchive`, {}); setMsg("Restored ✓"); load(); }}>Restore</button>
            : <button className="pt-btn-ghost" onClick={() => archive({ ids: [a.id] }, "Archive this item?")}>Archive</button>}</td>
        </tr>)}</tbody></table></div>
      : <p className="pt-empty">{view === "needs_action"
          ? "Nothing needs action. Routine activity is under All live and auto-archives itself."
          : "No activity matches these filters."}</p>}
    {data && data.pages > 1 && <div className="pt-flex">
      <button className="pt-btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Prev</button>
      <span className="pt-muted">Page {data.page} of {data.pages}</span>
      <button className="pt-btn-ghost" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next →</button>
    </div>}
  </section>;
}

function Vendors({ focus }: { focus?: { id?: string; contract?: string } }) {
  const [q, setQ] = useState(""); const [status, setStatus] = useState("all");
  const [category, setCategory] = useState("all");
  const [contract, setContract] = useState(focus?.contract ?? "all");
  const [sort, setSort] = useState("number");
  const params = new URLSearchParams({ q, status, category, contract, sort });
  const { data, error, reload } = useLoad<any>(`/nexus/vendors?${params}`);
  const [msg, setMsg] = useState("");
  const [manageId, setManageId] = useState<string | null>(focus?.id ?? null);
  useEffect(() => {
    if (focus?.contract) setContract(focus.contract);
    if (focus?.id) setManageId(focus.id);
  }, [focus?.contract, focus?.id]);
  async function approve(id: string, name: string) {
    try { await post(`/nexus/vendors/${id}/approve`, {}); setMsg(`${name} approved ✓`); reload(); }
    catch (e: any) { setMsg(e.message); }
  }
  const exportHref = `/api/v1/nexus/export/vendors.csv?${new URLSearchParams({ q, status, category })}`;
  return <section className="pt-card pt-registry">
    <div className="pt-flex"><h2>Vendor registry</h2>
      <span className="pt-badge">{data ? `${data.vendors.length} of ${data.total} vendors` : "…"}</span>
      {!!data?.counts?.contractNeedsAck &&
        <span className="pt-badge warn">{data.counts.contractNeedsAck} contract(s) to acknowledge</span>}</div>
    <p className="pt-muted">Signed copy and full history: Manage.</p>
    <div className="pt-flex">
      <button className="pt-btn" onClick={async () => {
        const reason = window.prompt("Reason for applying 10% commission to every vendor:", "Flat 10% SaveGara commission");
        if (reason == null) return;
        if (reason.trim().length < 3) { setMsg("Enter a reason of at least 3 characters."); return; }
        if (!window.confirm("Apply 10% SaveGara commission to every vendor? Agreed discounts above 10% stay. Missing discounts or discounts of 10% or less become 25%. Vendors must accept the new pair before new booking-fee deals.")) return;
        try {
          const r: any = await post("/nexus/vendors/commission-flat", { reason: reason.trim() });
          setMsg(`Updated ${r.updated}, unchanged ${r.unchanged}, skipped ${r.skipped}. ${r.discountRule}`);
          reload();
        } catch (e: any) { setMsg(e.message); }
      }}>Apply 10% commission to all vendors</button>
      <button className="pt-btn-ghost" onClick={async () => {
        if (!window.confirm("Retire legacy deals? Unclaimed legacy deals will be deleted. Legacy deals with claims, receipts, or payments will be paused. Booking-fee deals stay as they are. Claims, receipts, and payments are not wiped.")) return;
        try {
          const r: any = await post("/nexus/offers/retire-legacy", { reason: "Retire legacy deals from Nexus" });
          setMsg(`Deleted ${r.deletedCount} legacy deal(s), paused ${r.pausedCount}, kept ${r.keptBookingFee} booking-fee deal(s).`);
          reload();
        } catch (e: any) { setMsg(e.message); }
      }}>Retire legacy deals</button>
    </div>
    {error && <p className="pt-error">{error}</p>}{msg && <p className="pt-ok" role="status">{msg}</p>}
    <div className="pt-filter-grid">
      <label className="pt-filter-search">Search
        <input value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="SG-V-0001, business, owner, email, mobile…" /></label>
      <label>Status<select value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="all">All statuses</option><option value="pending_approval">Pending approval</option>
        <option value="active">Active</option><option value="suspended">Suspended</option>
        <option value="rejected">Rejected</option></select></label>
      <label>Category<select value={category} onChange={(e) => setCategory(e.target.value)}>
        <option value="all">All categories</option>
        {(data?.categories ?? []).map((c: string) => <option key={c} value={c}>{c}</option>)}</select></label>
      <label>Contract<select value={contract} onChange={(e) => setContract(e.target.value)}>
        <option value="all">Signed or not</option>
        <option value="needs_acknowledgement">Signed — needs acknowledgement</option>
        <option value="acknowledged">Signed — acknowledged &amp; parked</option>
        <option value="unsigned">Not signed</option></select></label>
      <label>Sort<select value={sort} onChange={(e) => setSort(e.target.value)}>
        <option value="number">Vendor number</option><option value="newest">Newest first</option>
        <option value="name">Business name</option><option value="deals">Most deals</option></select></label>
      <a className="pt-btn-ghost pt-export-btn" href={exportHref}>⬇ Export CSV</a>
    </div>
    {data?.vendors.length ? <div className="pt-table-wrap"><table className="pt-table"><thead><tr>
      <th>Number</th><th>Business</th><th>Status</th><th>Contract</th><th>Deals</th>
      <th>Claims / redeemed</th><th>Contact</th><th></th></tr></thead>
      <tbody>{data.vendors.map((v: any) => <tr key={v.id}>
        <td><span className="pt-vendor-no">{v.vendorNumber ?? "—"}</span></td>
        <td><strong>{v.businessName}</strong><br />
          <span className="pt-muted">{v.category ?? "—"} · joined {when(v.createdAt)}</span></td>
        <td><span className={`pt-badge ${v.status === "active" ? "" : "warn"}`}>{v.status.replace("_", " ")}</span></td>
        <td>{v.contractStatus === "acknowledged"
          ? <span className="pt-badge">🤝 Partner parked ✓</span>
          : v.contractStatus === "needs_acknowledgement"
          ? <span className="pt-badge warn">Signed — acknowledge</span>
          : <span className="pt-muted">Not signed</span>}
          {v.nextAction && v.nextAction.code !== "partner_active" &&
            <><br /><span className="pt-muted">{v.nextAction.label}</span></>}</td>
        <td>{v.deals}</td><td>{v.claims} / {v.redeemed}</td>
        <td>{v.email}<br /><span className="pt-muted">{v.mobile}</span></td>
        <td><div className="pt-flex">
          {v.status === "pending_approval" &&
            <button className="pt-btn" onClick={() => approve(v.id, v.businessName)}>Approve</button>}
          <button className="pt-btn-ghost" aria-expanded={manageId === v.id}
            onClick={() => setManageId(manageId === v.id ? null : v.id)}>
            {manageId === v.id ? "✕ Close" : "Manage"}</button>
        </div></td>
      </tr>)}</tbody></table></div>
      : <p className="pt-empty">{data?.total ? "No vendors match these filters." : "No vendors yet."}</p>}
    {manageId && <VendorManage key={manageId} vendorId={manageId}
      onClose={() => setManageId(null)} onChanged={reload} />}
  </section>;
}

function Money({ onGoSub, onCustomers }:
  { onGoSub: (v: "queues" | "ledger" | "invoices" | "exports") => void; onCustomers: () => void }) {
  const t = useText();
  const [q, setQ] = useState("");
  const [ledgerKind, setLedgerKind] = useState("all");
  const [days, setDays] = useState("30");
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ q, ledgerKind, days, page: String(page), pageSize: "25" });
  const { data, error, reload } = useLoad<any>(`/nexus/money?${params}`);
  const [msg, setMsg] = useState("");
  const [forms, setForms] = useState<Record<string, { method: string; reference: string }>>({});
  async function markPaid(item: any) {
    const f = forms[item.claimId] ?? { method: "bank", reference: "" };
    if (!window.confirm(`Confirm you actually sent ${npr(item.vendorPayablePaisa)} to ${item.vendorName} via ${f.method}, ref ${f.reference}?`)) return;
    try {
      await post(`/nexus/payouts/${item.claimId}/mark-paid`,
        { method: f.method, reference: f.reference, confirmSent: true });
      setMsg(`Paid out ✓ ${item.vendorName} notified with reference`); reload();
    } catch (e: any) { setMsg(e.message); }
  }
  const sum = data?.summary, acc = data?.accounting;
  const daily: any[] = acc?.dailyClaims ?? [];
  const maxDaily = Math.max(1, ...daily.map((d) => Math.max(d.grossPaidPaisa, d.commissionPaisa)));
  const ledgerByKind = (acc?.dailyLedger ?? []).reduce((m: any, r: any) => {
    m[r.kind] = (m[r.kind] ?? 0) + r.amountPaisa; return m;
  }, {});
  const maxKind = Math.max(1, ...Object.values(ledgerByKind).map((v: any) => Number(v)));
  return <section className="pt-card pt-money pt-accounting">
    <div className="pt-flex"><h2>{t("nexus.moneyTitle")}</h2>
      <label className="pt-inline-select">Period
        <select value={days} onChange={(e) => setDays(e.target.value)}>
          <option value="7">7 days</option><option value="30">30 days</option>
          <option value="90">90 days</option><option value="365">1 year</option>
        </select></label></div>
    {error && <p className="pt-error">{error}</p>}
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    {!data && !error && <p className="pt-muted">Loading accounting…</p>}
    {data && sum && <>
      <div className="pt-acct-kpis">
        {[["Vendor payables", npr(sum.released.vendorPayablePaisa), `${sum.released.count} released`],
          ["Held for vendors", npr(sum.held.vendorPayablePaisa), `${sum.held.count} awaiting redemption`],
          ["Refunds payable", npr(sum.refundDue.customerPaidPaisa), `${sum.refundDue.count} due`],
          ["Invoices receivable", npr(sum.invoiceOutstandingPaisa), `${sum.invoiceOpenCount} open · ${sum.invoiceOverdueCount} overdue`],
          ["Commission income", npr(sum.commissionEarnedPaisa), "token/prepay, plus confirmed booking fees in Customers"],
          ["VAT payable", npr(acc?.vat?.netVatPaisa ?? 0), acc?.vat?.registered ? "Nepal VAT 13%" : "PAN-only — no VAT"]]
          .map(([label, value, note]) => <div className="pt-acct-kpi" key={label}>
            <span>{label}</span><strong>{value}</strong><small>{note}</small></div>)}
      </div>

      <div className="pt-acct-actions">
        {data.actions.map((a: any) => <button key={a.code}
          className={a.count ? "needs-action" : ""}
          onClick={() => a.tab === "customers" ? onCustomers() : onGoSub(a.tab)}>
          <strong>{a.label}</strong><span>{a.count} · {npr(a.amountPaisa)}</span>
        </button>)}
      </div>

      <div className="pt-acct-grid">
        <section className="pt-acct-panel">
          <h3>Cash through SaveGara — last {days} days</h3>
          {daily.length ? <div className="pt-column-chart" aria-label="Daily gross paid chart">
            {daily.slice(-31).map((d) => <div key={d.day}
              title={`${d.day}: gross ${npr(d.grossPaidPaisa)}, commission ${npr(d.commissionPaisa)}, ${d.claims} claims`}>
              <i style={{ height: `${Math.max(3, d.grossPaidPaisa / maxDaily * 100)}%` }} />
              <span>{d.day.slice(5)}</span></div>)}
          </div> : <p className="pt-empty">No paid claims in this period. Pay-at-venue cash stays with vendors.</p>}
          <p className="pt-muted">Gross paid via SaveGara by claim date. Commission is separated at claim creation.</p>
        </section>
        <section className="pt-acct-panel">
          <h3>Ledger movement — last {days} days</h3>
          {Object.keys(ledgerByKind).length ? <div className="pt-bars">
            {Object.entries(ledgerByKind).sort((a: any, b: any) => b[1] - a[1]).map(([kind, amount]: any) =>
              <div className="pt-bar-row" key={kind}><span>{kind.replaceAll("_", " ")}</span>
                <span className="pt-bar-track"><i style={{ width: `${amount / maxKind * 100}%` }} /></span>
                <strong>{npr(amount)}</strong></div>)}
          </div> : <p className="pt-empty">No ledger movement in this period.</p>}
        </section>
      </div>

      <section className="pt-acct-panel">
        <div className="pt-flex"><h3>Accounts summary</h3>
          <span className="pt-muted">Legacy pay-at-venue: {sum.payAtVenueClaims} claims · {sum.payAtVenueRedeemed} redeemed. Booking-fee deals are confirmed under Customers → Booking fees.</span></div>
        <div className="pt-table-wrap"><table className="pt-table pt-acct-table">
          <thead><tr><th>Code</th><th>Account</th><th className="pt-inv-num">Debit</th>
            <th className="pt-inv-num">Credit</th><th>Note</th></tr></thead>
          <tbody>{(acc?.accounts ?? []).map((a: any) => <tr key={a.code}>
            <td>{a.code}</td><td><strong>{a.account}</strong></td>
            <td className="pt-inv-num">{a.debitPaisa ? npr(a.debitPaisa) : "—"}</td>
            <td className="pt-inv-num">{a.creditPaisa ? npr(a.creditPaisa) : "—"}</td>
            <td className="pt-muted">{a.note}</td></tr>)}</tbody>
        </table></div>
      </section>

      <div className="pt-acct-grid">
        <section className="pt-acct-panel">
          <h3>Nepal VAT</h3>
          <p><strong>Yes — Nepal VAT is 13%</strong> on most services.</p>
          <p className="pt-muted">{acc?.vat?.explanation}</p>
          <div className="pt-table-wrap"><table className="pt-table pt-acct-table"><tbody>
            <tr><td>Taxable invoiced</td><td className="pt-inv-num">{npr(acc?.vat?.taxablePaisa ?? 0)}</td></tr>
            <tr><td>Output VAT</td><td className="pt-inv-num">{npr(acc?.vat?.outputVatPaisa ?? 0)}</td></tr>
            <tr><td>VAT credited</td><td className="pt-inv-num">−{npr(acc?.vat?.creditedVatPaisa ?? 0)}</td></tr>
            <tr><td><strong>Net VAT payable</strong></td><td className="pt-inv-num"><strong>{npr(acc?.vat?.netVatPaisa ?? 0)}</strong></td></tr>
          </tbody></table></div>
          <button className="pt-btn-ghost" onClick={() => onGoSub("invoices")}>Invoices &amp; VAT →</button>
        </section>
        <section className="pt-acct-panel">
          <h3>Receivables aging</h3>
          {acc?.invoiceAging?.length ? <div className="pt-table-wrap"><table className="pt-table pt-acct-table">
            <thead><tr><th>Bucket</th><th>Invoices</th><th className="pt-inv-num">Outstanding</th></tr></thead>
            <tbody>{acc.invoiceAging.map((r: any) => <tr key={r.bucket}>
              <td>{r.bucket}</td><td>{r.count}</td>
              <td className="pt-inv-num">{npr(r.amountPaisa)}</td></tr>)}</tbody>
          </table></div> : <p className="pt-empty">No outstanding vendor invoices.</p>}
          <p className="pt-muted">Received on invoices: {npr(sum.invoiceReceivedPaisa)}.
            Drafts: {sum.invoiceDraftCount}. Plus to verify: {sum.plusPendingCount} ({npr(sum.plusPendingPaisa)}).</p>
        </section>
      </div>

      <div className="pt-filter-grid pt-money-filters">
        <label className="pt-filter-search">Search vendor, deal, claim code or reference
          <input value={q} placeholder="SG-V-0001, Thamel, SG-123456, bank ref…"
            onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
        <label>Ledger entry<select value={ledgerKind}
          onChange={(e) => { setLedgerKind(e.target.value); setPage(1); }}>
          <option value="all">All entries</option>
          {["held", "released", "paid_out", "refund_due", "refunded", "forfeited", "adjustment"]
            .map((k) => <option key={k} value={k}>{k.replaceAll("_", " ")}</option>)}
        </select></label>
      </div>

      <h3>Vendor payables — released ({data.queueTotal})</h3>
      {data.payoutQueue?.length ? <div className="pt-table-wrap"><table className="pt-table pt-acct-table">
        <thead><tr><th>Vendor</th><th>Deal / code</th><th>Redeemed</th>
          <th className="pt-inv-num">Payable</th><th className="pt-inv-num">Commission</th><th>Pay</th></tr></thead>
        <tbody>{data.payoutQueue.map((item: any) => {
          const f = forms[item.claimId] ?? { method: "bank", reference: "" };
          const set = (patch: any) => setForms({ ...forms, [item.claimId]: { ...f, ...patch } });
          return <tr key={item.claimId}>
            <td><strong>{item.vendorNumber ?? ""} {item.vendorName}</strong></td>
            <td>{item.dealTitle}<br /><span className="pt-muted">{item.claimCode}</span></td>
            <td>{when(item.redeemedAt)}</td>
            <td className="pt-inv-num"><strong>{npr(item.vendorPayablePaisa)}</strong></td>
            <td className="pt-inv-num">{npr(item.commissionPaisa)}</td>
            <td><div className="pt-pay-cell">
              <select aria-label="Payout method" value={f.method} onChange={(e) => set({ method: e.target.value })}>
                <option value="bank">Bank</option><option value="esewa">eSewa</option>
                <option value="khalti">Khalti</option><option value="fonepay">FonePay</option>
                <option value="cash">Cash</option></select>
              <input aria-label="Payout reference" value={f.reference}
                onChange={(e) => set({ reference: e.target.value })} placeholder="Txn reference" />
              <PayoutDetailsButton vendorId={item.vendorId} vendorName={item.vendorName} />
              <button className="pt-btn" disabled={f.reference.trim().length < 3}
                onClick={() => void markPaid(item)}>Mark paid</button>
            </div></td></tr>;
        })}</tbody></table></div>
        : <p className="pt-empty">No released payables match. Held money releases on redemption.</p>}

      <h3>General ledger ({data.ledgerTotal})</h3>
      {data.ledger?.length ? <div className="pt-table-wrap"><table className="pt-table pt-acct-table">
        <thead><tr><th>Date</th><th>Vendor</th><th>Entry</th>
          <th className="pt-inv-num">Amount</th><th>Method / reference</th></tr></thead>
        <tbody>{data.ledger.map((l: any) => <tr key={l.id}><td>{when(l.createdAt)}</td>
          <td>{l.vendorNumber ?? ""} {l.vendorName}</td>
          <td><span className="pt-badge grey">{l.kind.replaceAll("_", " ")}</span></td>
          <td className="pt-inv-num">{npr(l.amountPaisa)}</td>
          <td>{l.method ?? ""} {l.reference ?? l.note ?? ""}</td></tr>)}</tbody>
      </table></div> : <p className="pt-empty">No ledger entries match.</p>}
      {data.pages > 1 && <div className="pt-flex">
        <button className="pt-btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Prev</button>
        <span className="pt-muted">Ledger page {data.page} of {data.pages}</span>
        <button className="pt-btn-ghost" disabled={page >= data.pages}
          onClick={() => setPage(page + 1)}>Next →</button>
      </div>}
      <p className="pt-muted">Record only after money actually moved. SaveGara records method/reference and notifies; it does not move bank/wallet money itself.</p>
    </>}
  </section>;
}

function Rewards({ section = "rewards" }: { section?: "plus" | "rewards" }) {
  const plus = useLoad<any>("/nexus/plus/pending");
  const rewards = useLoad<any>("/nexus/rewards");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [config, setConfig] = useState<any>(null);
  const [drawForm, setDrawForm] = useState({ title: "", prizeDescription: "", cadence: "weekly",
    sponsorName: "", prizeValue: "", terms: "", maxEntriesPerUser: "20", endsAt: "" });
  const [fulfil, setFulfil] = useState<Record<string, any>>({});
  useEffect(() => {
    if (rewards.data?.config && !config) setConfig(rewards.data.config);
    if (rewards.data?.config && config?.updatedAt !== rewards.data.config.updatedAt &&
        busy === "config-done") setConfig(rewards.data.config);
  }, [rewards.data, config, busy]);
  async function act(key: string, fn: () => Promise<string>) {
    setBusy(key); setMsg("");
    try { setMsg(await fn()); plus.reload(); rewards.reload(); }
    catch (e: any) { setMsg(e.message); } finally { setBusy(""); }
  }
  const oddsTotal = config ? ["weightSmall", "weightMedium", "weightLarge", "weightDrawEntry", "weightNone"]
    .reduce((sum, k) => sum + Number(config[k] || 0), 0) : 0;
  const expectedPoints = config && oddsTotal ? (
    Number(config.weightSmall) * Number(config.pointsSmall) +
    Number(config.weightMedium) * Number(config.pointsMedium) +
    Number(config.weightLarge) * Number(config.pointsLarge)) / oddsTotal : 0;
  const num = (key: string, text: string, min = 0, max = 100000) =>
    <label key={key}>{text}<input type="number" min={min} max={max} value={config?.[key] ?? ""}
      onChange={(e) => setConfig({ ...config, [key]: Number(e.target.value) })} /></label>;
  return <>
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    {section === "plus" && <section className="pt-card"><h2>SaveGara Plus — payments to verify</h2>
      {plus.error && <p className="pt-error">{plus.error}</p>}
      {plus.data && <>
        <p className="pt-muted">Active members: <strong>{plus.data.activeMembers}</strong>. {plus.data.note}</p>
        {plus.data.pending.length ? <div className="pt-table-wrap"><table className="pt-table"><thead><tr>
          <th>Customer</th><th>Plan</th><th>Amount</th><th>Paid via</th><th>Transaction ID</th><th></th></tr></thead>
          <tbody>{plus.data.pending.map((r: any) => <tr key={r.id}>
            <td><strong>{r.customerName}</strong><br /><span className="pt-muted">{r.mobile}{r.email ? ` · ${r.email}` : ""}</span></td>
            <td>{r.plan}</td><td>{npr(r.pricePaisa)}</td><td>{r.provider}</td><td>{r.transactionRef}</td>
            <td><div className="pt-flex">
              <button className="pt-btn" disabled={busy === r.id}
                onClick={() => act(r.id, async () => {
                  await post(`/nexus/plus/${r.id}/verify`, { approve: true });
                  return `Plus activated for ${r.customerName} ✓ — customer notified, action audited.`;
                })}>Verify &amp; activate</button>
              <button className="pt-btn-ghost" disabled={busy === r.id}
                onClick={() => act(r.id, async () => {
                  await post(`/nexus/plus/${r.id}/verify`, { approve: false });
                  return `Rejected ${r.customerName}'s payment — customer notified to re-check the transaction ID.`;
                })}>Reject</button>
            </div></td>
          </tr>)}</tbody></table></div>
          : <p className="pt-empty">No Plus payments waiting.</p>}
      </>}
    </section>}

    {section === "rewards" && <section className="pt-card pt-rewards-admin"><h2>Scratch, wheel &amp; prizes</h2>
      <p className="pt-muted">Budget first, then odds. Open only the part you need.</p>
      {rewards.error && <p className="pt-error">{rewards.error}</p>}
      {rewards.data?.scratchToday && <div className="pt-grid">
        {[["Scratch today", rewards.data.scratchToday.plays],
          ["Points issued today", rewards.data.scratchToday.pointsAwarded],
          ["Draw entries today", rewards.data.scratchToday.drawEntriesAwarded],
          ["No prize today", rewards.data.scratchToday.noPrize],
          ["Daily budget left", rewards.data.scratchToday.budgetLeft ?? "No cap"]]
          .map(([k, v]: any) => <div className="pt-kpi" key={k}><b>{v}</b><span>{k}</span></div>)}
      </div>}
      {config && <div className="pt-form">
        <details className="pt-collapse" open>
        <summary><strong>On / off, odds &amp; expected cost</strong></summary>
        <div className="pt-flex">
          <label className="pt-check"><input type="checkbox" checked={!!config.scratchEnabled}
            onChange={(e) => setConfig({ ...config, scratchEnabled: e.target.checked })} /> Scratch on</label>
          <label className="pt-check"><input type="checkbox" checked={!!config.wheelEnabled}
            onChange={(e) => setConfig({ ...config, wheelEnabled: e.target.checked })} /> Wheel / draw entry on</label>
          <label className="pt-check"><input type="checkbox" checked={config.weeklyDropEnabled !== false}
            onChange={(e) => setConfig({ ...config, weeklyDropEnabled: e.target.checked })} /> Weekly Drop on</label>
          <label className="pt-check"><input type="checkbox" checked={config.monthlyDropEnabled !== false}
            onChange={(e) => setConfig({ ...config, monthlyDropEnabled: e.target.checked })} /> Monthly Drop on</label>
          <span className={`pt-badge ${oddsTotal === 100 ? "" : "warn"}`}>Odds total {oddsTotal}%</span>
          <span className="pt-badge">Expected {expectedPoints.toFixed(2)} points/play ·
            {(expectedPoints * 100).toFixed(0)} points / 100 plays ·
            ≈ {npr(Math.round(expectedPoints * 1000))} value / 100 plays</span>
        </div>
        <h3>Point prizes &amp; odds (%)</h3>
        <div className="pt-filter-grid">
          {num("pointsSmall", "Small prize points", 0, 10000)}
          {num("weightSmall", "Small odds %", 0, 100)}
          {num("pointsMedium", "Medium prize points", 0, 10000)}
          {num("weightMedium", "Medium odds %", 0, 100)}
          {num("pointsLarge", "Large prize points", 0, 10000)}
          {num("weightLarge", "Large odds %", 0, 100)}
          {num("weightDrawEntry", "Draw-entry odds %", 0, 100)}
          {num("weightNone", "No-prize odds %", 0, 100)}
        </div>
        </details>
        <details className="pt-collapse">
        <summary><strong>Weekly &amp; Monthly Drop cards</strong></summary>
        <p className="pt-muted">Titles/prizes shown before a live draw is created.</p>
        <div className="pt-filter-grid">
          <label>Weekly title<input value={config.weeklyDropTitle ?? "Weekly Drop"}
            onChange={(e) => setConfig({ ...config, weeklyDropTitle: e.target.value })} /></label>
          <label>Weekly prize teaser<input value={config.weeklyDropPrize ?? ""}
            placeholder="e.g. Free spa session"
            onChange={(e) => setConfig({ ...config, weeklyDropPrize: e.target.value })} /></label>
          <label>Monthly title<input value={config.monthlyDropTitle ?? "Monthly Drop"}
            onChange={(e) => setConfig({ ...config, monthlyDropTitle: e.target.value })} /></label>
          <label>Monthly prize teaser<input value={config.monthlyDropPrize ?? ""}
            placeholder="e.g. NPR 10,000 travel voucher"
            onChange={(e) => setConfig({ ...config, monthlyDropPrize: e.target.value })} /></label>
        </div>
        </details>
        <details className="pt-collapse">
        <summary><strong>Budget, sponsor &amp; entry rules</strong></summary>
        <div className="pt-filter-grid">
          {num("dailyPointsBudget", "Daily points budget (0 = no cap)", 0, 10000000)}
          {num("freeWheelEntries", "Free wheel entries / draw", 0, 100)}
          {num("plusWheelEntries", "Extra entries for Plus", 0, 100)}
          {num("scratchDrawEntries", "Entries when scratch wins draw", 0, 100)}
          {num("maxEntriesPerUser", "Max entries per user / draw", 1, 1000)}
          <label>Prize budget (NPR)<input type="number" min="0" value={(config.prizeBudgetPaisa ?? 0) / 100}
            onChange={(e) => setConfig({ ...config, prizeBudgetPaisa: Math.round(Number(e.target.value) * 100) })} /></label>
          <label>Default sponsor<input value={config.sponsorName ?? ""}
            placeholder="Vendor sponsoring the prize"
            onChange={(e) => setConfig({ ...config, sponsorName: e.target.value })} /></label>
        </div>
        <label>Prize terms shown to customers<textarea value={config.terms ?? ""}
          onChange={(e) => setConfig({ ...config, terms: e.target.value })} /></label>
        </details>
        <div><button className="pt-btn" disabled={busy === "config" || oddsTotal !== 100}
          onClick={() => act("config", async () => {
            const r: any = await api("/nexus/rewards/config",
              { method: "PUT", body: JSON.stringify(config) });
            setConfig(r.config);
            return `Reward controls saved ✓ Expected ${r.economics.expectedPointsPerPlay} points/play.`;
          })}>Save scratch &amp; wheel controls</button></div>
        <details className="pt-collapse"><summary>Decision guide</summary>
          <ul className="pt-muted">{(rewards.data?.decisionGuide ?? [])
            .map((x: string) => <li key={x}>{x}</li>)}</ul></details>
      </div>}

      <details className="pt-collapse" open={!!rewards.data?.draws?.length}>
        <summary><strong>Lucky draws &amp; prize fulfilment ({rewards.data?.draws?.length ?? 0})</strong></summary>
      {rewards.data?.draws?.length ? <div className="pt-list">{rewards.data.draws.map((d: any) => {
        const f = fulfil[d.id] ?? {};
        return <article className="pt-item" key={d.id}>
          <div className="pt-flex"><strong>{d.title}</strong>
            <span className="pt-badge">{d.cadence ?? "special"} · {d.status} · {d.entries} entries ·
              fulfilment {String(d.fulfilmentStatus).replaceAll("_", " ")}</span></div>
          <p className="pt-muted">{d.prizeDescription}
            {d.prizeValuePaisa ? ` · value ${npr(d.prizeValuePaisa)}` : ""}
            {d.sponsorName ? ` · sponsor ${d.sponsorName}` : ""}
            {d.endsAt ? ` · ends ${when(d.endsAt)}` : ""} · max {d.maxEntriesPerUser}/user
            {d.winnerName ? ` · winner ${d.winnerName}` : ""}</p>
          {d.terms && <p className="pt-muted">{d.terms}</p>}
          {d.fulfilmentNote && <p className="pt-muted">Fulfilment: {d.fulfilmentNote}</p>}
          <div className="pt-filter-grid pt-filter-grid-3">
            <label>Fulfilment status<select value={f.fulfilmentStatus ?? d.fulfilmentStatus}
              onChange={(e) => setFulfil({ ...fulfil, [d.id]: { ...f, fulfilmentStatus: e.target.value } })}>
              {["not_started", "contacted", "fulfilled", "unclaimed", "cancelled"]
                .map((x) => <option key={x} value={x}>{x.replaceAll("_", " ")}</option>)}</select></label>
            <label>Fulfilment note<input value={f.fulfilmentNote ?? d.fulfilmentNote ?? ""}
              placeholder="Contacted winner, prize handed over, reference…"
              onChange={(e) => setFulfil({ ...fulfil, [d.id]: { ...f, fulfilmentNote: e.target.value } })} /></label>
          </div>
          <div className="pt-flex">
            {d.status === "open" && <button className="pt-btn-ghost" disabled={busy === d.id}
              onClick={() => act(d.id, async () => {
                await patch(`/nexus/draws/${d.id}`, { status: "closed" });
                return "Draw closed — no new entries ✓";
              })}>Close entries</button>}
            {d.status === "closed" && <button className="pt-btn-ghost" disabled={busy === d.id}
              onClick={() => act(d.id, async () => {
                await patch(`/nexus/draws/${d.id}`, { status: "open" });
                return "Draw reopened ✓";
              })}>Reopen</button>}
            {d.status !== "drawn" && <button className="pt-btn" disabled={busy === d.id}
              onClick={() => act(d.id, async () => {
                const r: any = await post(`/nexus/draws/${d.id}/draw-winner`, {});
                return `Winner: ${r.winner.name} (from ${r.entries} entries) 🎉 — notified; now contact and fulfil the prize.`;
              })}>Draw winner</button>}
            <button className="pt-btn-ghost" disabled={busy === `fulfil-${d.id}`}
              onClick={() => act(`fulfil-${d.id}`, async () => {
                await patch(`/nexus/draws/${d.id}`, {
                  fulfilmentStatus: f.fulfilmentStatus ?? d.fulfilmentStatus,
                  fulfilmentNote: f.fulfilmentNote ?? d.fulfilmentNote ?? "" });
                return "Prize fulfilment saved ✓";
              })}>Save fulfilment</button>
          </div>
        </article>;
      })}</div> : <p className="pt-empty">No draws yet.</p>}
      </details>

      <details className="pt-collapse">
      <summary><strong>Create Weekly / Monthly Drop</strong></summary>
      <form className="pt-form" onSubmit={(e) => { e.preventDefault();
        void act("create", async () => {
          await post("/nexus/draws", {
            title: drawForm.title, prizeDescription: drawForm.prizeDescription,
            cadence: drawForm.cadence,
            sponsorName: drawForm.sponsorName || undefined,
            prizeValuePaisa: drawForm.prizeValue
              ? Math.round(Number(drawForm.prizeValue) * 100) : undefined,
            terms: drawForm.terms || undefined,
            maxEntriesPerUser: Number(drawForm.maxEntriesPerUser) || undefined,
            ...(drawForm.endsAt ? { endsAt: new Date(drawForm.endsAt).toISOString() } : {}) });
          setDrawForm({ title: "", prizeDescription: "", cadence: "weekly", sponsorName: "",
            prizeValue: "", terms: "", maxEntriesPerUser: String(config?.maxEntriesPerUser ?? 20), endsAt: "" });
          return "Lucky draw created and open ✓ — customers enter free in Rewards.";
        }); }}>
        <div className="pt-filter-grid pt-filter-grid-3">
          <label>Drop type<select value={drawForm.cadence}
            onChange={(e) => setDrawForm({ ...drawForm, cadence: e.target.value })}>
            <option value="weekly">Weekly Drop</option>
            <option value="monthly">Monthly Drop</option>
            <option value="special">Special draw</option>
          </select></label>
          <label>Draw title<input required value={drawForm.title}
            onChange={(e) => setDrawForm({ ...drawForm, title: e.target.value })}
            placeholder="Kathmandu Launch Draw" /></label>
          <label>Real prize<input required value={drawForm.prizeDescription}
            onChange={(e) => setDrawForm({ ...drawForm, prizeDescription: e.target.value })}
            placeholder="Free spa session at Thamel Spa" /></label>
          <label>Sponsor<input value={drawForm.sponsorName}
            onChange={(e) => setDrawForm({ ...drawForm, sponsorName: e.target.value })} /></label>
          <label>Prize value (NPR)<input type="number" min="0" value={drawForm.prizeValue}
            onChange={(e) => setDrawForm({ ...drawForm, prizeValue: e.target.value })} /></label>
          <label>Max entries / user<input type="number" min="1" max="1000"
            value={drawForm.maxEntriesPerUser}
            onChange={(e) => setDrawForm({ ...drawForm, maxEntriesPerUser: e.target.value })} /></label>
          <label>Ends<input type="datetime-local" value={drawForm.endsAt}
            onChange={(e) => setDrawForm({ ...drawForm, endsAt: e.target.value })} /></label>
        </div>
        <label>Terms<textarea value={drawForm.terms}
          placeholder="No purchase necessary. Winner contacted in-app; claim within 7 days."
          onChange={(e) => setDrawForm({ ...drawForm, terms: e.target.value })} /></label>
        <div><button className="pt-btn" disabled={busy === "create"}>
          {busy === "create" ? "Creating…" : "Create open draw"}</button></div>
      </form>
      </details>
    </section>}
  </>;
}

function NexusOffers() {
  const { data, error, reload } = useLoad<any>("/nexus/offers");
  const [open, setOpen] = useState(false);
  const [targets, setTargets] = useState<Record<string,string>>({});
  const [msg, setMsg] = useState("");
  const [q, setQ] = useState(""); const [status, setStatus] = useState("all");
  const [vendorFilter, setVendorFilter] = useState("all"); const [shown, setShown] = useState(10);
  const offers: any[] = data?.offers ?? [];
  const vendorLabel = (v: any) => `${v.vendorNumber ? `${v.vendorNumber} · ` : ""}${v.businessName}`;
  const filtered = offers.filter((o) =>
    (status === "all" || o.status === status) &&
    (vendorFilter === "all" || o.vendorId === vendorFilter) &&
    (!q.trim() || `${o.title} ${o.vendorName}`.toLowerCase().includes(q.trim().toLowerCase())));
  return <section className="pt-card pt-duplicate">
    <div className="pt-flex"><h2>Duplicate offer</h2>
      <button className="pt-btn-ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? "✕ Close" : `Open (${offers.length})`}</button></div>
    {open && <>
    {msg && <p className="pt-ok" role="status">{msg}</p>}{error && <p className="pt-error">{error}</p>}
    <div className="pt-filter-grid pt-filter-grid-3">
      <label className="pt-filter-search">Search
        <input value={q} onChange={(e) => { setQ(e.target.value); setShown(10); }}
          placeholder="Offer or vendor…" /></label>
      <label>Status<select value={status} onChange={(e) => { setStatus(e.target.value); setShown(10); }}>
        <option value="all">All statuses</option><option value="live">Live</option>
        <option value="paused">Paused / draft</option><option value="ended">Ended</option></select></label>
      <label>From vendor<select value={vendorFilter}
        onChange={(e) => { setVendorFilter(e.target.value); setShown(10); }}>
        <option value="all">All vendors</option>
        {(data?.vendors ?? []).map((v: any) =>
          <option key={v.id} value={v.id}>{vendorLabel(v)}</option>)}
      </select></label>
    </div>
    <p className="pt-muted pt-count-line">{filtered.length} of {offers.length} offers</p>
    {filtered.length ? <div className="pt-list">{filtered.slice(0, shown).map((o:any)=>
      <article className="pt-item pt-dup-item" key={o.id}>
        <div className="pt-dup-main">
          <strong>{o.title}</strong>
          <span className="pt-muted">{o.vendorName} · {npr(o.dealPricePaisa)} ·
            {" "}{o.quantityLeft}/{o.quantityTotal} left</span>
        </div>
        <span className={`pt-badge ${o.status === "live" ? "" : "warn"}`}>{o.status}</span>
        <div className="pt-dup-actions">
          <select aria-label={`Copy to vendor: ${o.title}`} value={targets[o.id] ?? o.vendorId}
            onChange={(e)=>setTargets({...targets,[o.id]:e.target.value})}>
            {data.vendors.map((v:any)=>
              <option key={v.id} value={v.id}>{vendorLabel(v)} ({v.status})</option>)}
          </select>
          <button className="pt-btn" onClick={async()=>{
            try { const r=await post<any>(`/nexus/offers/${o.id}/duplicate`,
              {targetVendorId:targets[o.id] ?? o.vendorId,copySlots:true});
              setMsg(`Paused copy created for ${r.targetVendorName} ✓`); reload();
            } catch(e:any){ setMsg(e.message); }
          }}>⧉ Duplicate</button>
          <button className="pt-btn-ghost" onClick={async()=>{
            if (!window.confirm(`Delete “${o.title}”? Offers with claims cannot be deleted — pause those instead so booking history, receipts, and paid fees stay.`)) return;
            try {
              await api(`/nexus/offers/${o.id}`, { method: "DELETE" });
              setMsg(`Deleted ${o.title} ✓`); reload();
            } catch(e:any){ setMsg(e.message); }
          }}>Delete offer</button>
        </div>
        <form className="pt-form pt-row" onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const agreedDiscountPercent = Number((form.elements.namedItem("agreed") as HTMLInputElement).value);
          const commissionPercent = Number((form.elements.namedItem("commission") as HTMLInputElement).value);
          try {
            const r: any = await patch(`/nexus/offers/${o.id}/fee-split`, {
              agreedDiscountPercent, commissionPercent, reason: "Deal-level booking-fee override",
            });
            setMsg(`Override saved for ${o.title}: discount ${r.agreedDiscountBps / 100}%, commission ${r.commissionRateBps / 100}%, venue ${npr(r.dealPricePaisa)}.`);
            reload();
          } catch (err: any) { setMsg(err.message); }
        }}>
          <span className="pt-muted">{o.feeOverride ? "Deal override" : "Vendor default"} ·
            discount {o.agreedDiscountBps == null ? "—" : `${o.agreedDiscountBps / 100}%`} ·
            commission {o.commissionRateBps == null ? "—" : `${o.commissionRateBps / 100}%`}</span>
          <label>Discount %<input name="agreed" type="number" min="0.5" max="99.5" step="0.5"
            defaultValue={o.agreedDiscountBps == null ? 25 : o.agreedDiscountBps / 100} /></label>
          <label>Commission %<input name="commission" type="number" min="0" max="50" step="0.5"
            defaultValue={o.commissionRateBps == null ? 10 : o.commissionRateBps / 100} /></label>
          <button className="pt-btn-ghost">Save deal override</button>
        </form>
      </article>)}</div> : <p className="pt-empty">No offers match.</p>}
    {filtered.length > shown && <button className="pt-btn-ghost" onClick={() => setShown(shown + 10)}>
      Show 10 more ({filtered.length - shown} hidden)</button>}
    </>}
  </section>;
}
