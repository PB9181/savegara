import "./portal.css";
import { useEffect, useState } from "react";
import { post } from "./portal-api";

/** Landing page for emailed verification links: /verify-email?token=…
 *  Opening the link does NOT consume it (mail scanners prefetch links);
 *  only tapping "Verify my email" POSTs the token, once. The token is
 *  lifted out of the address bar immediately and never stored. */
export default function VerifyEmailPage() {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ message: string; signInPath: string } | null>(null);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("token") ?? "";
    setToken(t);
    if (t) window.history.replaceState(null, "", "/verify-email");
  }, []);

  async function verify() {
    setBusy(true); setError("");
    try {
      const r = await post<any>("/auth/email-verification/verify", { token });
      setToken("");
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
        <h1>Verify your email</h1>
        {done ? <>
          <p className="pt-ok" role="status">{done.message}</p>
          <p><a className="pt-btn" href={done.signInPath}>Continue to SaveGara</a></p>
        </> : !token ? <>
          <p className="pt-muted">This page needs the verification link from your email.
            The link works once and expires 24 hours after it is sent.</p>
          <p className="pt-muted">Sign in and tap “Resend verification email” for a fresh link:</p>
          <div className="pt-flex">
            <a className="pt-btn-ghost" href="/">Customer sign in</a>
            <a className="pt-btn-ghost" href="/vendor">Vendor login</a>
          </div>
        </> : <>
          <p className="pt-muted">One tap confirms this email belongs to you.
            Until then, some SaveGara features stay limited.</p>
          {error && <p className="pt-error" role="alert">{error}</p>}
          <button className="pt-btn" disabled={busy} onClick={verify}>
            {busy ? "Verifying…" : "Verify my email"}
          </button>
          <p className="pt-muted">Link expired or already used? Sign in and resend
            a fresh one — each link works once, for 24 hours.</p>
        </>}
      </section>
    </div></main>
  );
}
