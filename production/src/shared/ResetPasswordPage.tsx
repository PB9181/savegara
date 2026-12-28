import "./portal.css";
import { useEffect, useState } from "react";
import { post } from "./portal-api";

/** Landing page for emailed password-reset links:
 *  /reset-password?token=<256-bit hex>
 *  The token is lifted out of the address bar immediately (so it does not
 *  linger in history/screenshots/referrers), kept only in memory, and
 *  POSTed once with the new password. It is never stored in the browser.
 *  Opening the link does NOT consume it — mail scanners that prefetch
 *  links cannot burn it; only submitting a new password does. */
export default function ResetPasswordPage() {
  const [token, setToken] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ message: string; signInPath: string } | null>(null);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("token") ?? "";
    setToken(t);
    if (t) window.history.replaceState(null, "", "/reset-password");
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (next !== confirm) { setError("New passwords do not match."); return; }
    setBusy(true);
    try {
      const r = await post<any>("/auth/password-reset/redeem-link",
        { token, newPassword: next });
      setToken(""); setNext(""); setConfirm("");
      setDone({ message: r.message, signInPath: r.signInPath ?? "/" });
    } catch (err: any) {
      setError(err.message);
    } finally { setBusy(false); }
  }

  return (
    <main className="pt-shell"><div className="pt-auth">
      <header className="pt-header">
        <a className="pt-logo" href="/"><span className="pt-logo-mark">S</span> SaveGara</a>
      </header>
      <section className="pt-card">
        <h1>Reset your password</h1>
        {done ? <>
          <p className="pt-ok" role="status">{done.message}</p>
          <p><a className="pt-btn" href={done.signInPath}>Sign in with your new password</a></p>
        </> : !token ? <>
          <p className="pt-muted">This page needs the reset link from your email.
            The link works once and expires 30 minutes after it is sent.</p>
          <p className="pt-muted">Request a fresh link from the sign-in page:</p>
          <div className="pt-flex">
            <a className="pt-btn-ghost" href="/">Customer sign in</a>
            <a className="pt-btn-ghost" href="/vendor">Vendor login</a>
            <a className="pt-btn-ghost" href="/nexus">Nexus login</a>
          </div>
        </> : <>
          <p className="pt-muted">Choose a new password (8+ characters; Nexus accounts 12+).
            It must be different from your old password. All previous sessions
            are signed out; nobody at SaveGara sees your password.</p>
          {error && <p className="pt-error" role="alert">{error}</p>}
          <form className="pt-form" onSubmit={submit}>
            <label>New password<input required type="password" minLength={8}
              autoComplete="new-password" value={next}
              onChange={(e) => setNext(e.target.value)} /></label>
            <label>Confirm new password<input required type="password" minLength={8}
              autoComplete="new-password" value={confirm}
              onChange={(e) => setConfirm(e.target.value)} /></label>
            <button className="pt-btn" disabled={busy}>
              {busy ? "Resetting…" : "Set new password"}
            </button>
          </form>
          <p className="pt-muted">Link expired or already used? Request a new one
            from the sign-in page — each link works once, for 30 minutes.</p>
        </>}
      </section>
    </div></main>
  );
}
