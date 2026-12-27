import { useEffect, useState } from "react";
import { discountPct, formatNpr, type Deal } from "../shared/api";

export function Countdown({ expiresAt }: { expiresAt?: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!expiresAt) return null;
  const ms = Date.parse(expiresAt) - now;
  if (ms <= 0) return <span>Expired</span>;
  const d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24,
    m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60;
  const text = d > 0 ? `${d}d ${h}h ${m}m` : h > 0 ? `${h}h ${m}m ${sec}s` : `${m}m ${sec}s`;
  return <span aria-label={`Ends in ${text}`}>⏳ Ends in {text}</span>;
}

/** The one real deal card (photo, badge, price) used on Home, Deals and
 *  Nearby — Nearby adds distance + Directions, never a text-only card. */
export function DealCard({
  deal, saved, onToggleSave, onOpen, distanceLabel, directionsUrl,
}: {
  deal: Deal;
  saved?: boolean;
  onToggleSave?: () => void;
  onOpen: () => void;
  distanceLabel?: string;
  directionsUrl?: string;
}) {
  const pct = discountPct(deal);
  return (
    <article className="sg-deal-card">
      <div className="sg-deal-media">
        {(deal.photoUrl || deal.imageUrl) ? (
          <img src={deal.photoUrl || deal.imageUrl} alt={deal.title} loading="lazy" width={640} height={480} decoding="async" />
        ) : (
          <span className="sg-deal-media-fallback" aria-hidden>🎟️</span>
        )}
        {pct > 0 && <span className="sg-off-badge">{deal.isFlash ? "⚡ FLASH · " : ""}{pct}% OFF</span>}
        {onToggleSave && (
          <button
            className="sg-save-btn"
            onClick={onToggleSave}
            aria-label={saved ? "Remove from saved" : "Save deal"}
          >
            {saved ? "♥" : "♡"}
          </button>
        )}
      </div>
      <div className="sg-deal-body">
        <h3>{deal.title}</h3>
        <p className="sg-deal-vendor">
          {deal.vendorName}{deal.address?.formatted ? ` · 📍 ${deal.address.formatted}` : deal.area ? ` · 📍 ${deal.area}` : ""}
          {deal.rating ? <> · <span className="sg-rating">★ {deal.rating}</span> ({deal.reviewCount ?? 0} verified)</> : ""}
        </p>
        {distanceLabel && <p className="sg-deal-distance">{distanceLabel}</p>}
        <p className="sg-price-row">
          <s>{formatNpr(deal.normalPricePaisa)}</s>{" "}
          <strong>{formatNpr(deal.dealPricePaisa)}</strong>
          <span className="sg-save-amt">
            {" "}You save {formatNpr(deal.normalPricePaisa - deal.dealPricePaisa)}
          </span>
        </p>
        <p className="sg-deal-meta">
          <span className={deal.quantityLeft <= 5 ? "sg-urgent" : undefined}>{deal.quantityLeft} left</span>{deal.expiresAt ? <> · <Countdown expiresAt={deal.expiresAt} /></> : ""}
          {deal.paymentMode === "pay_at_venue"
            ? " · Pay at venue"
            : deal.paymentMode === "token"
              ? " · Token via SaveGara"
              : " · Prepay via SaveGara"}
        </p>
        <div className="sg-deal-card-actions">
          <button className="sg-btn-grab" onClick={onOpen}>Grab deal</button>
          {directionsUrl && (
            <a className="sg-btn-ghost sg-deal-directions" target="_blank" rel="noreferrer"
              href={directionsUrl}>Directions ↗</a>
          )}
        </div>
      </div>
    </article>
  );
}
