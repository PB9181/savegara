import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ApiError,
  CATEGORIES,
  createClaim,
  customerLogin,
  customerLogout,
  customerSignup,
  discountPct,
  fetchClaims,
  fetchDealDetail,
  fetchDeals,
  fetchMe,
  formatNpr,
  sendOtp,
  verifyOtp,
  type Claim,
  type Customer,
  type Deal,
  type DealsResult,
} from "../shared/api";

type Tab = "home" | "deals" | "rewards" | "wallet" | "profile";

const QUICK_FILTERS = [
  { id: "trending", label: "Trending" },
  { id: "discount", label: "Biggest steals" },
  { id: "ending", label: "Ending soon" },
  { id: "newest", label: "Newest" },
] as const;

export default function App() {
  const goVendor = () => { window.location.href = "/vendor"; };
  const goNexus = () => { window.location.href = "/nexus"; };
  const [tab, setTab] = useState<Tab>("home");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<(typeof QUICK_FILTERS)[number]["id"]>("trending");
  const [deliveryOnly, setDeliveryOnly] = useState(false);
  const [plusOnly, setPlusOnly] = useState(false);
  const [result, setResult] = useState<DealsResult | null>(null);
  const [selected, setSelected] = useState<Deal | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [user, setUser] = useState<Customer | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [claims, setClaims] = useState<Claim[] | null>(null);
  const [claimsError, setClaimsError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let live = true;
    fetchDeals({ search, category, sort, deliveryOnly, plusOnly }).then((r) => {
      if (live) setResult(r);
    });
    return () => { live = false; };
  }, [search, category, sort, deliveryOnly, plusOnly, refreshKey]);

  useEffect(() => {
    fetchMe()
      .then((u) => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setAuthChecked(true));
  }, []);

  const loadClaims = useCallback(async () => {
    setClaimsError("");
    try {
      setClaims(await fetchClaims());
    } catch (e) {
      setClaims([]);
      setClaimsError(e instanceof Error ? e.message : "Could not load your wallet.");
    }
  }, []);

  useEffect(() => {
    if (user && tab === "wallet") void loadClaims();
  }, [user, tab, loadClaims, refreshKey]);

  const deals = useMemo(() => result?.deals ?? [], [result]);

  const openDeal = async (deal: Deal) => {
    setSelected(deal);
    try {
      // Detail carries bookable slots/branches the list does not.
      setSelected(await fetchDealDetail(deal.id));
    } catch {
      /* keep list version; claim errors will surface honestly */
    }
  };

  const onClaimed = () => {
    setRefreshKey((k) => k + 1);
    void loadClaims();
  };

  return (
    <main className="sg-shell">
      <header className="sg-header">
        <button className="sg-logo" onClick={() => setTab("home")}>
          <span className="sg-logo-mark">S</span> SaveGara
        </button>
        <nav className="sg-header-links">
          <button onClick={goVendor}>Vendor Portal</button>
          <button onClick={goNexus}>Nexus Admin</button>
          <button onClick={() => setTab("profile")}>{user ? user.name.split(" ")[0] : "Sign in"}</button>
        </nav>
      </header>

      {result?.source === "empty-fallback" && (
        <p className="sg-banner" role="status">
          First deals are being listed now — Kathmandu Valley first. No
          subscription needed for normal deals; Plus is only for early/member
          deals.
        </p>
      )}

      {(tab === "home" || tab === "deals") && (
        <>
          <section className="sg-hero">
            <h1>Save gara!</h1>
            <p>
              Empty chairs, quiet tables and unsold slots — filled today, for
              less. Kathmandu Valley first.
            </p>
            <label className="sg-search">
              <span aria-hidden>🔍</span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search dental, spa, food, stays…"
                aria-label="Search deals"
              />
            </label>
            <div className="sg-trust-chips">
              <span>✓ Verified redemption</span>
              <span>✓ Purchase Guarantee</span>
              <span>✓ Bookable slots</span>
            </div>
          </section>

          <div className="sg-chip-rail" aria-label="Quick filters">
            {QUICK_FILTERS.map((f) => (
              <button
                key={f.id}
                className={sort === f.id ? "sg-chip active" : "sg-chip"}
                onClick={() => setSort(f.id)}
              >
                {f.label}
              </button>
            ))}
            <button
              className={deliveryOnly ? "sg-chip active" : "sg-chip"}
              onClick={() => setDeliveryOnly((v) => !v)}
            >
              Delivered
            </button>
            <button
              className={plusOnly ? "sg-chip active" : "sg-chip"}
              onClick={() => setPlusOnly((v) => !v)}
            >
              Plus
            </button>
          </div>

          <div className="sg-chip-rail" aria-label="Categories">
            {CATEGORIES.map((c) => (
              <button
                key={c.slug}
                className={category === c.slug ? "sg-chip active" : "sg-chip"}
                onClick={() => setCategory(c.slug)}
              >
                {c.icon} {c.label}
              </button>
            ))}
          </div>

          <section aria-label="Deals">
            <h2 className="sg-section-title">
              {tab === "home" ? "Today's best steals" : "All deals"}
              <span className="sg-muted"> · {deals.length} found</span>
            </h2>
            {result === null ? (
              <p className="sg-empty">Loading deals…</p>
            ) : deals.length === 0 ? (
              <div className="sg-empty">
                <p><strong>0 deals live yet.</strong></p>
                <p>
                  Real vendors are onboarding now. Check back soon — or join as
                  a vendor and list the first offer.
                </p>
                <button className="sg-btn-primary" onClick={goVendor}>
                  Join as Vendor
                </button>
              </div>
            ) : (
              <div className="sg-deal-grid">
                {deals.map((deal) => (
                  <DealCard
                    key={deal.id}
                    deal={deal}
                    saved={saved.has(deal.id)}
                    onToggleSave={() =>
                      setSaved((prev) => {
                        const next = new Set(prev);
                        if (next.has(deal.id)) next.delete(deal.id);
                        else next.add(deal.id);
                        return next;
                      })
                    }
                    onOpen={() => void openDeal(deal)}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="sg-panel">
            <h2>How it works</h2>
            <ol className="sg-steps">
              <li>Find a deal near you</li>
              <li>Grab it — pick your time slot</li>
              <li>Get your code in Wallet</li>
              <li>Show code, save money</li>
            </ol>
          </section>

          <section className="sg-panel">
            <h2>SaveGara Plus</h2>
            <p>
              Deals sabai bhanda agadi — members get early access, member-only
              deals and a show-&amp;-save QR card. NPR 299/month or
              NPR 2,499/year. Normal deals never need a subscription.
            </p>
            <button className="sg-btn-primary" onClick={() => setTab("rewards")}>
              See Plus &amp; Rewards
            </button>
          </section>
        </>
      )}

      {tab === "rewards" && (
        <section className="sg-panel">
          <h1>Rewards</h1>
          <p>Scratch &amp; Win, lucky draw, points and SaveGara Plus live here.</p>
          <p className="sg-muted">
            Prizes are vendor-funded and only appear when real sponsors are
            live — no fake prizes.
          </p>
        </section>
      )}

      {tab === "wallet" && (
        <section className="sg-panel">
          <h1>Wallet</h1>
          {!authChecked ? (
            <p className="sg-muted">Loading…</p>
          ) : !user ? (
            <>
              <p>Sign in to see your claimed coupons, codes, slots and balances.</p>
              <button className="sg-btn-primary" onClick={() => setTab("profile")}>
                Sign in / create account
              </button>
            </>
          ) : claims === null ? (
            <p className="sg-muted">Loading your claims…</p>
          ) : (
            <>
              {claimsError && <p className="sg-error" role="alert">{claimsError}</p>}
              {claims.length === 0 ? (
                <p className="sg-muted">No claims yet — grab a deal and your code appears here.</p>
              ) : (
                claims.map((cl) => (
                  <article key={cl.id} className="sg-claim-card">
                    <h3>{cl.dealTitle}</h3>
                    <p className="sg-muted">
                      {cl.vendorName ? `${cl.vendorName} · ` : ""}
                      {cl.status === "issued" ? "Accepted — you're entitled" : cl.status}
                      {cl.expiresAt ? ` · expires ${new Date(cl.expiresAt).toLocaleDateString()}` : ""}
                    </p>
                    <p className="sg-claim-code">{cl.claimCode}</p>
                    <p>
                      {cl.paymentMode === "pay_at_venue"
                        ? `Pay ${formatNpr(cl.balanceDuePaisa)} at the venue`
                        : `Balance due ${formatNpr(cl.balanceDuePaisa)}`}
                    </p>
                  </article>
                ))
              )}
            </>
          )}
        </section>
      )}

      {tab === "profile" && (
        <section className="sg-panel">
          <h1>Profile</h1>
          {!authChecked ? (
            <p className="sg-muted">Loading…</p>
          ) : user ? (
            <>
              <p><strong>{user.name}</strong></p>
              <p className="sg-muted">
                {user.mobile}{user.email ? ` · ${user.email}` : ""} ·{" "}
                {user.mobileVerified ? "Mobile verified ✓" : "Mobile not verified yet"}
              </p>
              <p className="sg-muted">
                Pay-at-venue deals can be claimed with your account. Token/prepay
                deals need a verified mobile.
              </p>
              {!user.mobileVerified && (
                <OtpVerify user={user} onVerified={(u) => setUser(u)} />
              )}
              <div className="sg-row">
                <button className="sg-btn-primary" onClick={() => setTab("wallet")}>
                  My Wallet
                </button>
                <button
                  className="sg-btn-ghost"
                  onClick={async () => { await customerLogout(); setUser(null); setClaims(null); }}
                >
                  Sign out
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                Create a free account with your Nepal mobile (98…) or
                international number (+46…), then grab deals and get your code
                in Wallet. No subscription needed for normal deals.
              </p>
              <AuthForm onDone={(u) => setUser(u)} />
            </>
          )}
          <div className="sg-row" style={{ marginTop: 16 }}>
            <button className="sg-btn-ghost" onClick={goVendor}>Vendor Portal</button>
            <button className="sg-btn-ghost" onClick={goNexus}>Nexus Admin</button>
          </div>
        </section>
      )}

      <footer className="sg-footer">
        <p>© SaveGara · savegara.com · Kathmandu Valley first</p>
        <nav>
          <button onClick={goVendor}>Sell on SaveGara</button>
          <button onClick={() => setTab("profile")}>Help &amp; privacy</button>
        </nav>
      </footer>

      {selected && (
        <DealDetail
          deal={selected}
          user={user}
          onUser={setUser}
          onClose={() => setSelected(null)}
          onClaimed={onClaimed}
          onGoWallet={() => { setSelected(null); setTab("wallet"); }}
        />
      )}

      <nav className="sg-bottom-nav" aria-label="Main">
        {(
          [
            ["home", "🏠", "Home"],
            ["deals", "🎟️", "Deals"],
            ["rewards", "🎁", "Rewards"],
            ["wallet", "👛", "Wallet"],
            ["profile", "👤", "Profile"],
          ] as [Tab, string, string][]
        ).map(([id, icon, label]) => (
          <button
            key={id}
            className={tab === id ? "active" : ""}
            onClick={() => setTab(id)}
            aria-current={tab === id ? "page" : undefined}
          >
            <span aria-hidden>{icon}</span>
            {label}
          </button>
        ))}
      </nav>
    </main>
  );
}

function DealCard({
  deal, saved, onToggleSave, onOpen,
}: {
  deal: Deal; saved: boolean; onToggleSave: () => void; onOpen: () => void;
}) {
  const pct = discountPct(deal);
  return (
    <article className="sg-deal-card">
      <div className="sg-deal-media">
        {(deal.photoUrl || deal.imageUrl) ? (
          <img src={deal.photoUrl || deal.imageUrl} alt={deal.title} loading="lazy" />
        ) : (
          <span className="sg-deal-media-fallback" aria-hidden>🎟️</span>
        )}
        {pct > 0 && <span className="sg-off-badge">{pct}% OFF</span>}
        <button
          className="sg-save-btn"
          onClick={onToggleSave}
          aria-label={saved ? "Remove from saved" : "Save deal"}
        >
          {saved ? "♥" : "♡"}
        </button>
      </div>
      <div className="sg-deal-body">
        <h3>{deal.title}</h3>
        <p className="sg-muted">
          {deal.vendorName} · {deal.area}
          {deal.rating ? ` · ★ ${deal.rating} (${deal.reviewCount ?? 0})` : ""}
        </p>
        <p className="sg-price-row">
          <s>{formatNpr(deal.normalPricePaisa)}</s>{" "}
          <strong>{formatNpr(deal.dealPricePaisa)}</strong>
          <span className="sg-save-amt">
            {" "}You save {formatNpr(deal.normalPricePaisa - deal.dealPricePaisa)}
          </span>
        </p>
        <p className="sg-muted">
          {deal.quantityLeft} left
          {deal.paymentMode === "pay_at_venue"
            ? " · Pay at venue"
            : deal.paymentMode === "token"
              ? " · Token via SaveGara"
              : " · Prepay via SaveGara"}
        </p>
        <button className="sg-btn-grab" onClick={onOpen}>Grab deal</button>
      </div>
    </article>
  );
}

function AuthForm({ onDone }: { onDone: (u: Customer) => void }) {
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    setError("");
    if (mode === "signup" && !consent) {
      setError("Please tick the terms/privacy consent to create your account.");
      return;
    }
    setBusy(true);
    try {
      const u = mode === "signup"
        ? await customerSignup({ name, mobile, email: email || undefined, password })
        : await customerLogin(mobile, password);
      onDone(u);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sg-form">
      <div className="sg-row" role="tablist" aria-label="Account">
        <button className={mode === "signup" ? "sg-chip active" : "sg-chip"} onClick={() => setMode("signup")}>
          Create account
        </button>
        <button className={mode === "login" ? "sg-chip active" : "sg-chip"} onClick={() => setMode("login")}>
          I have an account
        </button>
      </div>
      {mode === "signup" && (
        <label>Your name
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="e.g. Prakash" />
        </label>
      )}
      <label>{mode === "signup" ? "Mobile (98… or +46…)" : "Mobile or email"}
        <input value={mobile} onChange={(e) => setMobile(e.target.value)} autoComplete="username" placeholder="98XXXXXXXX or +46…" inputMode="tel" />
      </label>
      {mode === "signup" && (
        <label>Email (optional)
          <input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com" inputMode="email" />
        </label>
      )}
      <label>Password{mode === "signup" ? " (8+ characters)" : ""}
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "signup" ? "new-password" : "current-password"} />
      </label>
      {mode === "signup" && (
        <label className="sg-check">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>I agree to SaveGara terms &amp; privacy policy.</span>
        </label>
      )}
      {error && <p className="sg-error" role="alert">{error}</p>}
      <button className="sg-btn-grab" disabled={busy} onClick={() => void submit()}>
        {busy ? "Please wait…" : mode === "signup" ? "Create account & continue" : "Sign in & continue"}
      </button>
    </div>
  );
}

function OtpVerify({
  user, onVerified, actionLabel,
}: {
  user: Customer;
  onVerified: (u: Customer) => void;
  actionLabel?: string;
}) {
  const [code, setCode] = useState("");
  const [testCode, setTestCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const send = async () => {
    setError(""); setNotice(""); setBusy(true);
    try {
      const r = await sendOtp(user.mobile);
      setSent(true);
      if (r.testMode && r.testCode) {
        setTestCode(r.testCode);
        setNotice("Test mode — no SMS sent yet. Your test code is shown below.");
      } else {
        setNotice(`Code sent to ${user.mobile}. It expires in 5 minutes.`);
      }
    } catch (e) {
      // Production: provider not connected (501) — say so plainly, never fake a code.
      setError(e instanceof Error ? e.message : "Could not send a code.");
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setError(""); setBusy(true);
    try {
      await verifyOtp(user.mobile, code.trim());
      onVerified({ ...user, mobileVerified: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Wrong code. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sg-form">
      <p>
        Verify your mobile <strong>{user.mobile}</strong> with a 6-digit code.
        Token/prepay deals need this; pay-at-venue deals do not.
      </p>
      {!sent ? (
        <button className="sg-btn-grab" disabled={busy} onClick={() => void send()}>
          {busy ? "Sending…" : "Send OTP code"}
        </button>
      ) : (
        <>
          {testCode && <p className="sg-banner">Test mode code: <strong>{testCode}</strong></p>}
          <label>6-digit code
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="123456" />
          </label>
          <button className="sg-btn-grab" disabled={busy || code.length !== 6} onClick={() => void verify()}>
            {busy ? "Verifying…" : actionLabel ?? "Verify mobile"}
          </button>
          <button className="sg-btn-ghost" disabled={busy} onClick={() => void send()}>
            Resend code
          </button>
        </>
      )}
      {notice && <p className="sg-muted" role="status">{notice}</p>}
      {error && <p className="sg-error" role="alert">{error}</p>}
    </div>
  );
}

function DealDetail({
  deal, user, onUser, onClose, onClaimed, onGoWallet,
}: {
  deal: Deal;
  user: Customer | null;
  onUser: (u: Customer) => void;
  onClose: () => void;
  onClaimed: () => void;
  onGoWallet: () => void;
}) {
  const [slotId, setSlotId] = useState<string | null>(null);
  const [step, setStep] = useState<"detail" | "auth" | "otp" | "done">("detail");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [claim, setClaim] = useState<Claim | null>(null);

  const slots = deal.bookableSlots ?? [];
  const needsSlot = slots.length > 0;
  const needsVerified = deal.paymentMode !== "pay_at_venue";

  const doClaim = async () => {
    setError(""); setBusy(true);
    try {
      const cl = await createClaim(deal.id, slotId ?? undefined);
      setClaim(cl);
      setStep("done");
      onClaimed();
    } catch (e) {
      if (e instanceof ApiError && e.code === "verification_required") {
        setStep("otp");
      } else if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        setStep("auth");
        setError("Sign in first, then your claim continues.");
      } else {
        setError(e instanceof Error ? e.message : "Could not claim this deal.");
        setStep("detail");
      }
    } finally {
      setBusy(false);
    }
  };

  const grab = (u: Customer | null) => {
    setError("");
    if (needsSlot && !slotId) {
      setError("Pick a time slot first — tap one of the times above.");
      return;
    }
    if (!u) { setStep("auth"); return; }
    if (needsVerified && !u.mobileVerified) { setStep("otp"); return; }
    void doClaim();
  };

  return (
    <div className="sg-sheet-backdrop" role="dialog" aria-modal="true" aria-label={deal.title}>
      <div className="sg-sheet">
        <button className="sg-sheet-close" onClick={onClose} aria-label="Close">✕</button>
        {(deal.photoUrl || deal.imageUrl) && (
          <img src={deal.photoUrl || deal.imageUrl} alt={deal.title} style={{ width: "100%", maxHeight: 280, objectFit: "cover", borderRadius: 16, marginBottom: 12 }} />
        )}
        <h2>{deal.title}</h2>
        <p className="sg-muted">{deal.vendorName} · {deal.area}, {deal.city}</p>
        <p className="sg-price-row">
          <s>{formatNpr(deal.normalPricePaisa)}</s>{" "}
          <strong>{formatNpr(deal.dealPricePaisa)}</strong>{" "}
          <span className="sg-off-badge inline">{discountPct(deal)}% OFF</span>
        </p>
        <p>
          {deal.quantityLeft} of {deal.quantityTotal} left ·{" "}
          {deal.paymentMode === "pay_at_venue"
            ? "Pay at venue — claim with your free account, no subscription needed"
            : "Money passes through SaveGara first; vendor is paid after redemption"}
        </p>

        {step === "done" && claim ? (
          <div className="sg-form">
            <p><strong>🎉 Offer accepted — you're entitled.</strong></p>
            <p className="sg-muted">Show this code at {deal.vendorName}:</p>
            <p className="sg-claim-code">{claim.claimCode}</p>
            <p>
              {claim.paymentMode === "pay_at_venue"
                ? `Pay ${formatNpr(claim.balanceDuePaisa)} at the venue.`
                : `Balance due ${formatNpr(claim.balanceDuePaisa)}.`}
              {claim.quantityLeft != null ? ` ${claim.quantityLeft} left after your claim.` : ""}
            </p>
            <button className="sg-btn-grab" onClick={onGoWallet}>View in Wallet</button>
            <button className="sg-btn-ghost" onClick={onClose}>Keep browsing</button>
          </div>
        ) : step === "auth" ? (
          <>
            <h3>One quick account, then your code</h3>
            <p className="sg-muted">
              Free account keeps limited deals fair — one active claim per deal.
              No subscription needed for this deal.
            </p>
            {error && <p className="sg-error" role="alert">{error}</p>}
            <AuthForm
              onDone={(u) => {
                onUser(u);
                if (needsVerified && !u.mobileVerified) setStep("otp");
                else void doClaim();
              }}
            />
            <button className="sg-btn-ghost" onClick={() => setStep("detail")}>Back to deal</button>
          </>
        ) : step === "otp" && user ? (
          <>
            <h3>Verify mobile to claim</h3>
            {error && <p className="sg-error" role="alert">{error}</p>}
            <OtpVerify
              user={user}
              actionLabel="Verify & claim deal"
              onVerified={(u) => { onUser(u); void doClaim(); }}
            />
            <button className="sg-btn-ghost" onClick={() => setStep("detail")}>Back to deal</button>
          </>
        ) : (
          <>
            {needsSlot && (
              <>
                <h3>Pick a time slot</h3>
                <div className="sg-chip-rail">
                  {slots.map((s) => (
                    <button
                      key={s.id}
                      disabled={s.capacityLeft <= 0}
                      className={slotId === s.id ? "sg-chip active" : "sg-chip"}
                      onClick={() => setSlotId(s.id)}
                    >
                      {s.label}{s.capacityLeft <= 0 ? " · FULL" : ` · ${s.capacityLeft} left`}
                    </button>
                  ))}
                </div>
              </>
            )}
            {deal.terms && (<><h3>Terms / inclusions</h3><p>{deal.terms}</p></>)}
            {deal.redemptionMethod && (<><h3>How to redeem</h3><p>{deal.redemptionMethod}</p></>)}
            <p className="sg-muted">
              Purchase Guarantee: if the vendor dishonours this deal, SaveGara
              refunds your token or rebooks you.
            </p>
            {error && <p className="sg-error" role="alert">{error}</p>}
            <button className="sg-btn-grab" disabled={busy} onClick={() => grab(user)}>
              {busy
                ? "Claiming…"
                : !user
                  ? "Grab deal — create free account"
                  : needsVerified && !user.mobileVerified
                    ? "Grab deal — verify mobile to claim"
                    : "Grab deal — get my code"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
