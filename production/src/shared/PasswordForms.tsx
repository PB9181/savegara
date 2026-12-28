import { useEffect, useState } from "react";
import { api, post } from "./portal-api";

/** Shared password change / forgot-password forms for Vendor Portal + Nexus.
 *  Self-service first: forgot-password emails a one-time reset link via
 *  Resend when the provider is configured (the form asks the API and says
 *  honestly when it is not). The Nexus-issued one-time token below stays
 *  as fallback for accounts with no email. Passwords/tokens are cleared
 *  after submit and never stored in the browser. */

export function PortalChangePassword({ minLength = 8, onChanged }:
  { minLength?: number; onChanged?: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setMsg(""); setError("");
    if (next !== confirm) { setError("New passwords do not match."); return; }
    setBusy(true);
    try {
      const r = await post<any>("/auth/password/change", { currentPassword: current, newPassword: next });
      setCurrent(""); setNext(""); setConfirm("");
      setMsg(r.message ?? "Password changed ✓");
      onChanged?.();
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  return <section className="pt-card"><h2>Change password</h2>
    <p className="pt-muted">You stay signed in here; every other session is signed out.
      Your current password cannot be shown — it is stored only as a secure hash.</p>
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    {error && <p className="pt-error" role="alert">{error}</p>}
    <form className="pt-form" onSubmit={submit}>
      <label>Current password<input required type="password" autoComplete="current-password"
        value={current} onChange={(e) => setCurrent(e.target.value)} /></label>
      <label>New password ({minLength}+ characters)<input required type="password" minLength={minLength}
        autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></label>
      <label>Confirm new password<input required type="password" minLength={minLength}
        autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
      <button className="pt-btn" disabled={busy}>{busy ? "Changing…" : "Change password"}</button>
    </form>
  </section>;
}

export function PortalResetRequest({ kind }: { kind: "customer" | "vendor" | "nexus" }) {
  const [identifier, setIdentifier] = useState("");
  const [contactNote, setContactNote] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // null = still checking; the API says whether reset links can be emailed.
  const [emailAvailable, setEmailAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    api<any>("/auth/password-reset/status")
      .then((r) => setEmailAvailable(!!r.emailResetAvailable))
      .catch(() => setEmailAvailable(false));
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setMsg(""); setError(""); setBusy(true);
    try {
      const r = await post<any>("/auth/password-reset/request",
        { kind, identifier, contactNote: contactNote || undefined });
      setMsg(r.message);
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  return <form className="pt-form" onSubmit={submit}>
    <h2>Forgot password?</h2>
    {emailAvailable === false
      ? <p className="pt-muted">Reset-link email is not switched on yet, so no email can be sent.
          Send this request instead: Nexus verifies your identity, then gives you a one-time token
          (valid 30 minutes). Never tell anyone your current password.</p>
      : <p className="pt-muted">Enter the email on your account and we will email you a reset link.
          It works once and expires in 30 minutes — you set the new password yourself,
          nobody at SaveGara sees it. Never tell anyone your current password.</p>}
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    {error && <p className="pt-error" role="alert">{error}</p>}
    <label>{kind === "vendor" ? "Vendor email" : kind === "nexus" ? "Nexus email" : "Mobile or email"}
      <input required value={identifier} autoComplete="username"
        onChange={(e) => setIdentifier(e.target.value)} /></label>
    {emailAvailable === false && <label>How can Nexus reach / verify you? (phone or WhatsApp, business details)
      <input value={contactNote} maxLength={500} onChange={(e) => setContactNote(e.target.value)}
        placeholder="e.g. Call +977 98… — I am the owner" /></label>}
    <button className="pt-btn" disabled={busy}>
      {busy ? "Sending…" : emailAvailable === false ? "Request reset help from Nexus" : "Email me a reset link"}
    </button>
  </form>;
}

export function PortalResetRedeem({ kind, minLength = 8, onDone }: {
  kind: "vendor" | "nexus"; minLength?: number; onDone: (identifier: string) => void;
}) {
  const [identifier, setIdentifier] = useState("");
  const [token, setToken] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (next !== confirm) { setError("New passwords do not match."); return; }
    setBusy(true);
    try {
      await post("/auth/password-reset/redeem", { kind, identifier, token, newPassword: next });
      setToken(""); setNext(""); setConfirm("");
      onDone(identifier);
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  return <form className="pt-form" onSubmit={submit}>
    <h2>I have a one-time reset token from Nexus</h2>
    <p className="pt-muted">Tokens work once and expire 30 minutes after Nexus issues them.
      All previous sessions are signed out; sign in again with the new password.</p>
    {error && <p className="pt-error" role="alert">{error}</p>}
    <label>Email<input required type="email" autoComplete="username"
      value={identifier} onChange={(e) => setIdentifier(e.target.value)} /></label>
    <label>One-time reset token<input required autoComplete="off" autoCapitalize="characters"
      value={token} onChange={(e) => setToken(e.target.value)} placeholder="SGPR-XXXXX-XXXXX-XXXXX-XXXXX" /></label>
    <label>New password ({minLength}+ characters)<input required type="password" minLength={minLength}
      autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></label>
    <label>Confirm new password<input required type="password" minLength={minLength}
      autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
    <button className="pt-btn" disabled={busy}>{busy ? "Resetting…" : "Reset password"}</button>
  </form>;
}

/** Nexus Super Admin: issue a one-time token, shown exactly once. */
export function ResetTokenIssuer({ endpoint, label, extraBody }: {
  endpoint: string; label: string; extraBody?: Record<string, unknown>;
}) {
  const [reason, setReason] = useState("");
  const [verified, setVerified] = useState(false);
  const [issued, setIssued] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function issue() {
    setError(""); setMsg(""); setBusy(true);
    try {
      const r = await post<any>(endpoint,
        { reason, identityVerified: true, ...(extraBody ?? {}) });
      setIssued(r);
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  return <div className="pt-form">
    <h3>Password reset token — {label}</h3>
    <p className="pt-muted">Fallback for when they cannot use the emailed reset link
      (no email on the account, or no access to that inbox). Verify their identity out of band first
      (never ask for their current password), then issue a one-time token and give it only
      to them through a trusted channel. Shown once, valid 30 minutes, audited.</p>
    {error && <p className="pt-error" role="alert">{error}</p>}
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    {!issued && <>
      <label>Identity-check note / reason<input value={reason} maxLength={500}
        onChange={(e) => setReason(e.target.value)}
        placeholder="e.g. Called owner on registered mobile, confirmed business + last deal" /></label>
      <label className="pt-check"><input type="checkbox" checked={verified}
        onChange={(e) => setVerified(e.target.checked)} />
        <span>I verified this person's identity out of band.</span></label>
      <button className="pt-btn-accent" disabled={busy || !verified || reason.trim().length < 5}
        onClick={() => void issue()}>{busy ? "Issuing…" : "Issue one-time reset token"}</button>
    </>}
    {issued && <div className="pt-alert" role="alert">
      <p><strong>One-time reset token — shown once only.</strong> Expires {new Date(issued.expiresAt).toLocaleTimeString()} (30 minutes).</p>
      <p className="pt-token"><code>{issued.resetToken}</code></p>
      <p>{issued.warning}</p>
      <div className="pt-flex">
        <button className="pt-btn" onClick={async () => {
          try { await navigator.clipboard.writeText(issued.resetToken); setMsg("Token copied ✓"); }
          catch { setError("Copy failed — select the token text and copy it manually."); }
        }}>Copy token</button>
        <button className="pt-btn-ghost" onClick={() => {
          setIssued(null); setReason(""); setVerified(false); setMsg("");
        }}>I have given it to them — hide token</button>
      </div>
    </div>}
  </div>;
}
