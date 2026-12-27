import { useCallback, useEffect, useState } from "react";
import { apiDelete, apiGet, apiPost, formatNpr, type Claim, type Customer } from "../shared/api";

/** Batch B customer extras: reviews, saved/alerts, community, bill cashback. */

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
  const [f, setF] = useState({ title: "", vendorName: "", area: "", deal: "" });
  const [msg, setMsg] = useState("");
  const load = useCallback(() => { apiGet<any>("/community").then((d) => setItems(d.community)).catch(() => setItems([])); }, []);
  useEffect(load, [load]);
  return (
    <section className="sg-panel sg-community">
      <h2>👀 Community spotted deals</h2>
      <p className="sg-muted">Real deals spotted by customers, checked by Nexus before showing. Vote for the best.</p>
      {items.length === 0 ? <p className="sg-muted">None approved yet — spot one below.</p> :
        items.map((i) => (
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

export function MyExtras({ user }: { user: Customer }) {
  const [saved, setSaved] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any>(null);
  const [bills, setBills] = useState<any[]>([]);
  const [keyword, setKeyword] = useState("");
  const [bill, setBill] = useState({ vendorId: "", billRef: "", amount: "" });
  const [msg, setMsg] = useState("");
  const load = useCallback(() => {
    apiGet<any>("/saved").then((d) => setSaved(d.saved)).catch(() => {});
    apiGet<any>("/alerts").then(setAlerts).catch(() => {});
    apiGet<any>("/cashback/mine").then((d) => setBills(d.claims)).catch(() => {});
  }, []);
  useEffect(load, [load]);
  return (
    <>
      <section className="sg-panel">
        <h2>❤️ Saved &amp; price watch</h2>
        {saved.length === 0 ? <p className="sg-muted">Tap ♡ on a deal to save it here.</p> :
          saved.map((s) => <p key={s.id}><strong>{s.title}</strong> · {formatNpr(s.dealPricePaisa)}
            {s.priceWatchHit ? " · 🎯 target price hit!" : ""}{" "}
            <button className="sg-btn-ghost" onClick={async () => { await apiDelete(`/saved/${s.id}`); load(); }}>Remove</button></p>)}
        <h3>🔔 Deal alerts</h3>
        {alerts?.alerts?.map((a: any) => <p key={a.id}>{a.keyword ?? a.categorySlug}
          {a.maxPricePaisa ? ` under ${formatNpr(a.maxPricePaisa)}` : ""}{" "}
          <button className="sg-btn-ghost" onClick={async () => { await apiDelete(`/alerts/${a.id}`); load(); }}>Delete</button></p>)}
        {alerts?.matches?.length > 0 && <p className="sg-banner">Matching now: {alerts.matches.map((m: any) => m.title).join(" · ")}</p>}
        <div className="sg-row">
          <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="Keyword e.g. dental, momo" style={{ flex: 1 }} />
          <button className="sg-btn-primary" onClick={async () => {
            try { await apiPost("/alerts", { keyword }); setKeyword(""); load(); } catch (e: any) { setMsg(e.message); }
          }}>Add alert</button>
        </div>
      </section>
      <section className="sg-panel">
        <h2>🧾 Bill cashback</h2>
        <p className="sg-muted">Paid a SaveGara vendor directly? Submit the bill — vendor verifies, you earn 5% back in points (cap 500). Duplicate bills are refused.</p>
        {bills.map((b) => <p key={b.id}>{b.vendorName} · {b.billRef} · {formatNpr(b.billAmountPaisa)} · {b.status} · {b.pointsAwarded} pts</p>)}
        <div className="sg-form">
          <input value={bill.vendorId} onChange={(e) => setBill({ ...bill, vendorId: e.target.value })} placeholder="Vendor ID (from deal page / vendor)" />
          <div className="sg-row">
            <input value={bill.billRef} onChange={(e) => setBill({ ...bill, billRef: e.target.value })} placeholder="Bill number" />
            <input value={bill.amount} onChange={(e) => setBill({ ...bill, amount: e.target.value })} placeholder="Bill NPR" type="number" />
          </div>
          <button className="sg-btn-primary" onClick={async () => {
            try {
              const r = await apiPost<any>("/cashback/bill", { vendorId: bill.vendorId.trim(), billRef: bill.billRef,
                billAmountPaisa: Math.round(parseFloat(bill.amount) * 100) });
              setMsg(`Submitted — ${r.pointsIfApproved} points if vendor approves.`); load();
            } catch (e: any) { setMsg(e.message); }
          }}>Submit bill</button>
          {msg && <p className="sg-muted">{msg}</p>}
        </div>
        <p className="sg-muted">Signed in as {user.name} · {user.pointsBalance ?? 0} points</p>
      </section>
    </>
  );
}
