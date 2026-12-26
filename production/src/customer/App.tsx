import { useEffect, useMemo, useState } from "react";
import {
  CATEGORIES,
  discountPct,
  fetchDeals,
  formatNpr,
  type Deal,
  type DealsResult,
} from "../shared/api";

type Tab = "home" | "deals" | "rewards" | "wallet" | "profile";
type Surface = "customer" | "vendor" | "nexus";

const QUICK_FILTERS = [
  { id: "trending", label: "Trending" },
  { id: "discount", label: "Biggest steals" },
  { id: "ending", label: "Ending soon" },
  { id: "newest", label: "Newest" },
] as const;

export default function App() {
  const [surface, setSurface] = useState<Surface>("customer");
  const [tab, setTab] = useState<Tab>("home");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<(typeof QUICK_FILTERS)[number]["id"]>("trending");
  const [deliveryOnly, setDeliveryOnly] = useState(false);
  const [plusOnly, setPlusOnly] = useState(false);
  const [result, setResult] = useState<DealsResult | null>(null);
  const [selected, setSelected] = useState<Deal | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    fetchDeals({ search, category, sort, deliveryOnly, plusOnly }).then((r) => {
      if (live) setResult(r);
    });
    return () => {
      live = false;
    };
  }, [search, category, sort, deliveryOnly, plusOnly]);

  const deals = useMemo(() => result?.deals ?? [], [result]);

  if (surface !== "customer") {
    return (
      <main className="sg-shell">
        <header className="sg-header">
          <button className="sg-logo" onClick={() => setSurface("customer")}>
            <span className="sg-logo-mark">S</span> SaveGara
          </button>
        </header>
        <section className="sg-panel">
          <h1>{surface === "vendor" ? "Vendor Portal" : "Nexus Super Admin"}</h1>
          <p>
            {surface === "vendor"
              ? "Vendors operate their own business here: Today bookings, offers, sales peak/off-peak, money and staff/API. Full portal lands in the next production step — this is the entry placeholder, no fake data."
              : "Nexus governs by exception: onboarding approval, CRM, money/payout queue, trust, API monitoring, audit and secure vendor takeover. Full Nexus lands in the next production step — this is the entry placeholder, no fake data."}
          </p>
          <button className="sg-btn-primary" onClick={() => setSurface("customer")}>
            Back to customer app
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="sg-shell">
      <header className="sg-header">
        <button className="sg-logo" onClick={() => setTab("home")}>
          <span className="sg-logo-mark">S</span> SaveGara
        </button>
        <nav className="sg-header-links">
          <button onClick={() => setSurface("vendor")}>Vendor Portal</button>
          <button onClick={() => setSurface("nexus")}>Nexus Admin</button>
          <button onClick={() => setTab("profile")}>Profile</button>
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
                <p>
                  <strong>0 deals live yet.</strong>
                </p>
                <p>
                  Real vendors are onboarding now. Check back soon — or join as
                  a vendor and list the first offer.
                </p>
                <button
                  className="sg-btn-primary"
                  onClick={() => setSurface("vendor")}
                >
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
                    onOpen={() => setSelected(deal)}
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
          <p>
            Your claimed coupons, codes/QR, slots and balances will appear
            here after you grab a deal.
          </p>
          <p className="sg-muted">No claims yet.</p>
        </section>
      )}

      {tab === "profile" && (
        <section className="sg-panel">
          <h1>Profile</h1>
          <p>
            Sign up with your Nepal mobile (98…) or international number
            (+46…), verify by OTP, and claim with confidence — one genuine
            person per account keeps limited deals fair.
          </p>
          <p className="sg-muted">
            Account sign-in lands with the production API. Until then this
            screen is an honest placeholder — nothing is saved.
          </p>
          <div className="sg-row">
            <button className="sg-btn-primary" onClick={() => setSurface("vendor")}>
              Vendor Portal
            </button>
            <button className="sg-btn-ghost" onClick={() => setSurface("nexus")}>
              Nexus Admin
            </button>
          </div>
        </section>
      )}

      <footer className="sg-footer">
        <p>© SaveGara · savegara.com · Kathmandu Valley first</p>
        <nav>
          <button onClick={() => setSurface("vendor")}>Sell on SaveGara</button>
          <button onClick={() => setTab("profile")}>Help &amp; privacy</button>
        </nav>
      </footer>

      {selected && (
        <DealDetail deal={selected} onClose={() => setSelected(null)} />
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
  deal,
  saved,
  onToggleSave,
  onOpen,
}: {
  deal: Deal;
  saved: boolean;
  onToggleSave: () => void;
  onOpen: () => void;
}) {
  const pct = discountPct(deal);
  return (
    <article className="sg-deal-card">
      <div className="sg-deal-media">
        {deal.imageUrl ? (
          <img src={deal.imageUrl} alt="" loading="lazy" />
        ) : (
          <span className="sg-deal-media-fallback" aria-hidden>
            🎟️
          </span>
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
            {" "}
            You save {formatNpr(deal.normalPricePaisa - deal.dealPricePaisa)}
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
        <button className="sg-btn-grab" onClick={onOpen}>
          Grab deal
        </button>
      </div>
    </article>
  );
}

function DealDetail({ deal, onClose }: { deal: Deal; onClose: () => void }) {
  const [slot, setSlot] = useState<string | null>(null);
  return (
    <div className="sg-sheet-backdrop" role="dialog" aria-modal="true" aria-label={deal.title}>
      <div className="sg-sheet">
        <button className="sg-sheet-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <h2>{deal.title}</h2>
        <p className="sg-muted">
          {deal.vendorName} · {deal.area}, {deal.city}
        </p>
        <p className="sg-price-row">
          <s>{formatNpr(deal.normalPricePaisa)}</s>{" "}
          <strong>{formatNpr(deal.dealPricePaisa)}</strong>{" "}
          <span className="sg-off-badge inline">{discountPct(deal)}% OFF</span>
        </p>
        <p>
          {deal.quantityLeft} of {deal.quantityTotal} left ·{" "}
          {deal.paymentMode === "pay_at_venue"
            ? "Pay at venue, no commission games"
            : "Money passes through SaveGara first; vendor is paid after redemption"}
        </p>
        {deal.bookableSlots && deal.bookableSlots.length > 0 && (
          <>
            <h3>Pick a time slot</h3>
            <div className="sg-chip-rail">
              {deal.bookableSlots.map((s) => (
                <button
                  key={s.label}
                  disabled={s.capacityLeft <= 0}
                  className={slot === s.label ? "sg-chip active" : "sg-chip"}
                  onClick={() => setSlot(s.label)}
                >
                  {s.label}
                  {s.capacityLeft <= 0 ? " · FULL" : ` · ${s.capacityLeft} left`}
                </button>
              ))}
            </div>
          </>
        )}
        {deal.terms && (
          <>
            <h3>Terms / inclusions</h3>
            <p>{deal.terms}</p>
          </>
        )}
        {deal.redemptionMethod && (
          <>
            <h3>How to redeem</h3>
            <p>{deal.redemptionMethod}</p>
          </>
        )}
        <p className="sg-muted">
          Purchase Guarantee: if the vendor dishonours this deal, SaveGara
          refunds your token or rebooks you.
        </p>
        <button className="sg-btn-grab" disabled={!!deal.bookableSlots?.length && !slot}>
          {deal.bookableSlots?.length && !slot
            ? "Pick a slot first"
            : "Grab deal — verify mobile to claim"}
        </button>
      </div>
    </div>
  );
}
