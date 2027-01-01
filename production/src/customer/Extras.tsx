import { useCallback, useEffect, useRef, useState } from "react";
import { CATEGORIES, apiDelete, apiGet, apiPost, customerPricePaisa, formatNpr, type Claim, type Customer } from "../shared/api";
import { useText } from "../shared/SiteText";
import { DealPagination, useDealPageSize } from "./Pagination";
import { paginateDeals, remapDealPage } from "../shared/layout";

/** Customer extras: reviews, saved deals, interests/alerts, community. */

export function DealReviews({ dealId }: { dealId: string }) {
  const [data, setData] = useState<any>(null);
  useEffect(() => { apiGet<any>(`/deals/${dealId}/reviews`).then(setData).catch(() => setData(null)); }, [dealId]);
  if (!data) return null;
  return (
    <div>
      <h3>Reviews {data.count ? `· ${data.averageRating}★ (${data.count})` : ""}</h3>
      {data.count === 0 ? <p className="sg-muted">No verified reviews yet — redeem, then review from Wallet.</p> :
        data.reviews.map((r: any) => (
          <article key={r.id} className="sg-claim-card">
            <p>{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)} <strong>{r.customerName}</strong>
              {r.verified ? " · Verified redemption ✓" : ""}</p>
            {r.body && <p>{r.body}</p>}
            {r.vendorReply && <p className="sg-muted">Vendor: {r.vendorReply}</p>}
          </article>
        ))}
    </div>
  );
}

export function ReviewClaim({ claim }: { claim: Claim }) {
  const [rating, setRating] = useState(5);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  if (claim.status !== "redeemed") return null;
  return (
    <div className="sg-form">
      <div className="sg-row" aria-label="Your rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} className={rating === n ? "sg-chip active" : "sg-chip"} onClick={() => setRating(n)}>{n}★</button>
        ))}
      </div>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="How was it? (optional)" />
      <button className="sg-btn-primary" onClick={async () => {
        try { await apiPost(`/claims/${claim.id}/review`, { rating, body: text || undefined }); setMsg("Review posted ✓ Verified badge shown."); }
        catch (e: any) { setMsg(e.message); }
      }}>Post verified review</button>
      {msg && <p className="sg-muted">{msg}</p>}
    </div>
  );
}

export function Community({ user, onNeedAuth }: { user: Customer | null; onNeedAuth: () => void }) {
  const [items, setItems] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [f, setF] = useState({ title: "", vendorName: "", area: "", deal: "" });
  const [msg, setMsg] = useState("");
  const load = useCallback(() => { apiGet<any>("/community").then((d) => setItems(d.community)).catch(() => setItems([])); }, []);
  useEffect(load, [load]);
  const dealPageSize = useDealPageSize();
  const prevDealPageSize = useRef(dealPageSize);
  useEffect(() => {
    const from = prevDealPageSize.current;
    if (from === dealPageSize) return;
    prevDealPageSize.current = dealPageSize;
    setPage((p) => remapDealPage(p, from, dealPageSize));
  }, [dealPageSize]);
  const paged = paginateDeals(items, page, dealPageSize);
  return (
    <section className="sg-panel sg-community">
      <h2>👀 Community spotted deals</h2>
      <p className="sg-muted">Real deals spotted by customers, checked by Nexus before showing. Vote for the best.</p>
      {items.length === 0 ? <p className="sg-muted">None approved yet — spot one below.</p> : <>
        {paged.visible.map((i) => (
          <article key={i.id} className="sg-claim-card">
            <strong>{i.title}</strong>
            <p className="sg-muted">{i.vendorName}{i.area ? ` · ${i.area}` : ""} · scout {i.scoutName}
              {i.dealPricePaisa ? ` · ${formatNpr(i.dealPricePaisa)}` : ""}</p>
            <button className="sg-btn-ghost" onClick={async () => {
              if (!user) return onNeedAuth();
              await apiPost(`/community/${i.id}/vote`, {}).catch(() => {}); load();
            }}>👍 {i.votes} votes</button>
          </article>
        ))}
        <DealPagination page={paged.page} total={paged.total} pageSize={dealPageSize} onPage={setPage}
          label="Community spotted deal pages" />
      </>}
      {msg && <p className="sg-banner">{msg}</p>}
      <div className="sg-form">
        <h3>Spot a deal</h3>
        <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Deal title" />
        <input value={f.vendorName} onChange={(e) => setF({ ...f, vendorName: e.target.value })} placeholder="Business name" />
        <div className="sg-row">
          <input value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} placeholder="Area" />
          <input value={f.deal} onChange={(e) => setF({ ...f, deal: e.target.value })} placeholder="Deal price NPR" type="number" />
        </div>
        <button className="sg-btn-primary" onClick={async () => {
          if (!user) return onNeedAuth();
          try {
            const r = await apiPost<any>("/community", { title: f.title, vendorName: f.vendorName, area: f.area || undefined,
              dealPricePaisa: f.deal ? Math.round(parseFloat(f.deal) * 100) : undefined });
            setMsg(r.message); setF({ title: "", vendorName: "", area: "", deal: "" });
          } catch (e: any) { setMsg(e.message); }
        }}>Submit for Nexus check</button>
      </div>
    </section>
  );
}

export function MyExtras() {
  const t = useText();
  const dealPageSize = useDealPageSize();
  const prevDealPageSize = useRef(dealPageSize);
  const [saved, setSaved] = useState<any[]>([]);
  const [savedPage, setSavedPage] = useState(1);
  const [savedTotal, setSavedTotal] = useState(0);
  const [alerts, setAlerts] = useState<any>(null);
  const [keyword, setKeyword] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const from = prevDealPageSize.current;
    if (from === dealPageSize) return;
    prevDealPageSize.current = dealPageSize;
    setSavedPage((p) => remapDealPage(p, from, dealPageSize));
  }, [dealPageSize]);
  const load = useCallback(() => {
    apiGet<any>(`/saved?limit=${dealPageSize}&page=${savedPage}`)
      .then((d) => { setSaved((d.saved ?? []).slice(0, dealPageSize));
        setSavedTotal(d.total ?? d.saved?.length ?? 0);
        if (d.page && d.page !== savedPage) setSavedPage(d.page); })
      .catch(() => {});
    apiGet<any>("/alerts").then(setAlerts).catch(() => {});
  }, [savedPage, dealPageSize]);
  useEffect(load, [load]);
  const categoryAlerts = new Map<string, any>((alerts?.alerts ?? [])
    .filter((a: any) => a.categorySlug).map((a: any) => [a.categorySlug, a]));
  const keywordAlerts = (alerts?.alerts ?? []).filter((a: any) => a.keyword);
  const toggleInterest = async (slug: string) => {
    setBusy(slug); setMsg("");
    try {
      const existing = categoryAlerts.get(slug);
      if (existing) await apiDelete(`/alerts/${existing.id}`);
      else await apiPost("/alerts", { categorySlug: slug });
      load();
    } catch (e: any) { setMsg(e.message); } finally { setBusy(""); }
  };
  return (
    <>
      <section className="sg-panel sg-profile-card">
        <div className="sg-profile-head"><h2>❤️ Saved</h2><span>{savedTotal}</span></div>
        {saved.length === 0 ? <p className="sg-muted">Tap ♡ on any deal.</p> :
          <div className="sg-saved-list">{saved.slice(0, dealPageSize).map((s) => (
            <article key={s.id}>
              <div><strong>{s.title}</strong><small>{formatNpr(customerPricePaisa(s))}
                {s.priceWatchHit ? " · 🎯 target hit" : ""}</small></div>
              <button className="sg-btn-ghost" aria-label={`Remove ${s.title}`}
                onClick={async () => { await apiDelete(`/saved/${s.id}`);
                  if (saved.length === 1 && savedPage > 1) setSavedPage(savedPage - 1);
                  else load(); }}>Remove</button>
            </article>))}</div>}
        <DealPagination page={savedPage} total={savedTotal} pageSize={dealPageSize} onPage={setSavedPage}
          label="Saved deal pages" />
      </section>

      <section className="sg-panel sg-profile-card sg-alerts-card">
        <div className="sg-profile-head"><h2>{t("alerts.title")}</h2>
          <span>{alerts?.alerts?.length ?? 0} on</span></div>
        <p className="sg-muted">Tick your interests. We’ll surface matching deals here.</p>
        <div className="sg-interest-grid" aria-label="Your interests">
          {CATEGORIES.filter((c) => c.slug !== "all").map((c) => {
            const on = categoryAlerts.has(c.slug);
            return <button key={c.slug} type="button" aria-pressed={on}
              className={on ? "sg-interest on" : "sg-interest"} disabled={busy === c.slug}
              onClick={() => void toggleInterest(c.slug)}>
              <span aria-hidden>{c.icon}</span>{c.label}<b aria-hidden>{on ? "✓" : "+"}</b>
            </button>;
          })}
        </div>
        {keywordAlerts.length > 0 && <div className="sg-alert-chips">
          {keywordAlerts.map((a: any) => <span key={a.id}>“{a.keyword}”
            {a.maxPricePaisa ? ` under ${formatNpr(a.maxPricePaisa)}` : ""}
            <button aria-label={`Delete ${a.keyword} alert`}
              onClick={async () => { await apiDelete(`/alerts/${a.id}`); load(); }}>×</button></span>)}
        </div>}
        {alerts?.matches?.length > 0 &&
          <p className="sg-banner">🎯 Matching now: {alerts.matches.slice(0, dealPageSize).map((m: any) => m.title).join(" · ")}
            {(alerts.totalMatches ?? alerts.matches.length) > dealPageSize
              ? ` · +${(alerts.totalMatches ?? alerts.matches.length) - dealPageSize} more — use search/filters to see them ${dealPageSize} at a time` : ""}</p>}
        <div className="sg-row sg-alert-add">
          <input value={keyword} onChange={(e) => setKeyword(e.target.value)}
            placeholder="Keyword — dental, momo, spa…" aria-label="Alert keyword"
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.nextElementSibling?.dispatchEvent(new MouseEvent("click", { bubbles: true })); }} />
          <button className="sg-btn-primary" disabled={!keyword.trim()} onClick={async () => {
            try { await apiPost("/alerts", { keyword: keyword.trim() }); setKeyword(""); load(); }
            catch (e: any) { setMsg(e.message); }
          }}>Add alert</button>
        </div>
        {msg && <p className="sg-error" role="alert">{msg}</p>}
      </section>
    </>
  );
}
