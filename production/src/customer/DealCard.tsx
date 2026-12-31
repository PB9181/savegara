import { useEffect, useState } from "react";
import { shortAreaLabel } from "../shared/address";
import { discountPct, formatNpr, type Deal } from "../shared/api";
import { useText } from "../shared/SiteText";

// One shared ticker for every countdown on the page (was one interval per
// card). Pauses while the tab is hidden.
const tickerListeners = new Set<(now: number) => void>();
let ticker: number | undefined;
function subscribeTicker(fn: (now: number) => void) {
  tickerListeners.add(fn);
  if (ticker === undefined) ticker = window.setInterval(() => {
    if (!document.hidden) tickerListeners.forEach((f) => f(Date.now()));
  }, 1000);
  return () => {
    tickerListeners.delete(fn);
    if (!tickerListeners.size && ticker !== undefined) { clearInterval(ticker); ticker = undefined; }
  };
}
export function Countdown({ expiresAt }: { expiresAt?: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => subscribeTicker(setNow), []);
  if (!expiresAt) return null;
  const ms = Date.parse(expiresAt) - now;
  if (ms <= 0) return <span>Expired</span>;
  const d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24,
    m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60;
  const text = d > 0 ? `${d}d ${h}h ${m}m` : h > 0 ? `${h}h ${m}m ${sec}s` : `${m}m ${sec}s`;
  return <span aria-label={`Ends in ${text}`}>⏳ Ends in {text}</span>;
}

/** The one real deal card (photo, badge, price) used on Home, Deals and
 *  Nearby. One CTA only — Grab deal (Silver, 28 Dec 2026): no Directions
 *  button on listings (directions live on the deal page map), no "You save"
 *  line (struck price + % OFF already show the saving), title and photo
 *  are clickable, and the save heart has no round background. */
export function DealCard({
  deal, saved, onToggleSave, onOpen, distanceLabel,
}: {
  deal: Deal;
  saved?: boolean;
  onToggleSave?: () => void;
  onOpen: () => void;
  distanceLabel?: string;
}) {
  const t = useText();
  const pct = discountPct(deal);
  // Cards show the short area only (Silver, 30 Dec 2026) — no full
  // address, no Plus Code. Full address is on the deal page.
  const areaLabel = shortAreaLabel({
    area: deal.area || deal.address?.area,
    tole: deal.address?.tole,
    city: deal.city || deal.address?.city,
  });
  const ended = deal.quantityLeft <= 0 || (!!deal.expiresAt && Date.parse(deal.expiresAt) <= Date.now());
  return (
    <article className="sg-deal-card">
      <div className="sg-deal-media">
        <button type="button" className="sg-deal-media-open" onClick={onOpen}
          aria-label={`Open deal: ${deal.title}`} tabIndex={-1} aria-hidden="true">
          {(deal.photoUrl || deal.imageUrl) ? (
            <img src={deal.photoUrl || deal.imageUrl} alt="" loading="lazy" width={640} height={480} decoding="async" />
          ) : (
            <span className="sg-deal-media-fallback" aria-hidden>🎟️</span>
          )}
        </button>
        {pct > 0 && <span className="sg-off-badge">{deal.isFlash ? "⚡ FLASH · " : ""}{pct}% OFF</span>}
        {onToggleSave && (
          <button
            className="sg-save-btn"
            onClick={onToggleSave}
            aria-label={saved ? "Remove from saved" : "Save deal"} aria-pressed={!!saved}
          >
            {saved ? "♥" : "♡"}
          </button>
        )}
      </div>
      <div className="sg-deal-body">
        <h3><button type="button" className="sg-deal-title" onClick={onOpen}>{deal.title}</button></h3>
        <p className="sg-deal-vendor">
          {deal.vendorName}{areaLabel ? ` · 📍 ${areaLabel}` : ""}
          {deal.rating ? <> · <span className="sg-rating">★ {deal.rating}</span> ({deal.reviewCount ?? 0} verified)</> : ""}
        </p>
        {/* Distance row is always reserved so every card lines up,
          with or without a distance label. */}
        <p className="sg-deal-distance" aria-hidden={!distanceLabel}>
          {distanceLabel ?? "\u00A0"}</p>
        <p className="sg-price-row">
          <s>{formatNpr(deal.normalPricePaisa)}</s>{" "}
          <strong>{formatNpr(deal.dealPricePaisa)}</strong>
        </p>
        {deal.memberPricePaisa ? <p className="sg-member-price">⭐ Plus {formatNpr(deal.memberPricePaisa)}</p> : null}
        {deal.earlyAccess ? <p className="sg-member-price">⭐ Plus early access</p> : null}
        {deal.feeModel === "booking_fee" ? (
          <p className="sg-deal-fee">
            Pay {formatNpr(deal.bookingFeePaisa ?? 0)} to SaveGara · {formatNpr(deal.dealPricePaisa)} at the venue
            {deal.customerDiscountPct != null ? ` · ${deal.customerDiscountPct}% customer discount` : ""}
          </p>
        ) : null}
        <p className="sg-deal-meta">
          <span className={deal.quantityLeft <= 5 ? "sg-urgent" : undefined}>{t("deal.left", { count: deal.quantityLeft })}</span>{deal.expiresAt ? <> · <Countdown expiresAt={deal.expiresAt} /></> : ""}
          {deal.feeModel === "booking_fee"
            ? " · Booking fee"
            : deal.paymentMode === "pay_at_venue"
            ? ` · ${t("deal.payAtVenue")}`
            : deal.paymentMode === "token"
              ? ` · ${t("deal.token")}`
              : ` · ${t("deal.fullPrepay")}`}
        </p>
        <button className="sg-btn-grab" onClick={onOpen} disabled={ended} aria-disabled={ended}>
          {ended ? (deal.quantityLeft <= 0 ? "Sold out" : "Ended") : t("deal.grab")}
        </button>
      </div>
    </article>
  );
}
