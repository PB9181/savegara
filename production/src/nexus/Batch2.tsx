import { useCallback, useEffect, useState } from "react";
import { api, post, npr, when } from "../shared/portal-api";

/** Vendors → Review (documents + price proof) and Money → Exports. */
export function NexusReview() {
  const [docs, setDocs] = useState<any[]>([]);
  const [proofs, setProofs] = useState<any[]>([]);
  const [msg, setMsg] = useState(""); const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const [d, p] = await Promise.all([api<any>("/nexus/documents"), api<any>("/nexus/price-proof")]);
      setDocs(d.documents); setProofs(p.items); setError("");
    } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function review(path: string, decision: string, label: string) {
    const note = decision === "rejected" ? window.prompt(`Reason for rejecting ${label} (vendor sees this):`) : undefined;
    if (decision === "rejected" && !note) return;
    try { await post(path, { decision, note: note || undefined }); setMsg(`${label}: ${decision} ✓ vendor notified`); load(); }
    catch (e: any) { setError(e.message); }
  }

  return <>
    {msg && <p className="pt-ok">{msg}</p>}{error && <p className="pt-error" role="alert">{error}</p>}
    <section className="pt-card"><h2>Vendor documents — review</h2>
      <p className="pt-muted">What vendors were asked for: registration + PAN/VAT for most; sector licence only
        where the trade needs one; citizenship only for unregistered individuals; bank proof only when the payout
        name differs. Nothing is required just to create drafts — verify what they uploaded, reject with a reason.</p>
      {docs.length ? <div className="pt-list">{docs.map((d) => <article className="pt-item" key={d.id}>
        <div className="pt-flex"><strong>{d.vendorName} · {d.kind.replace("_", " ")}</strong>
          <span className={`pt-badge ${d.status === "verified" ? "" : "warn"}`}>{d.status}</span></div>
        <p className="pt-muted">{d.originalName} · {when(d.createdAt)}{d.reviewNote ? ` · ${d.reviewNote}` : ""}</p>
        <div className="pt-flex">
          <a className="pt-btn-ghost" href={`/api/v1/documents/${d.id}/download`}>Open document</a>
          {d.status !== "verified" && <button className="pt-btn" onClick={() => review(`/nexus/documents/${d.id}/review`, "verified", d.kind)}>Verify</button>}
          {d.status !== "rejected" && <button className="pt-btn-ghost" onClick={() => review(`/nexus/documents/${d.id}/review`, "rejected", d.kind)}>Reject</button>}
        </div>
      </article>)}</div> : <p className="pt-empty">No vendor documents submitted yet.</p>}
    </section>
    <section className="pt-card"><h2>Price proof — verify normal prices</h2>
      <p className="pt-muted"><strong>Price proof</strong> = vendor's signed statement that the normal
        (strikethrough) price is genuinely charged, with where it is shown (menu / price list / till /
        their own website or social page / invoice). “Website” means the vendor's own page, never SaveGara.
        Verify against that evidence before the customer-facing badge appears; reject inflated prices.</p>
      {proofs.length ? <div className="pt-list">{proofs.map((p) => <article className="pt-item" key={p.dealId}>
        <div className="pt-flex"><strong>{p.title}</strong>
          <span className={`pt-badge ${p.status === "verified" ? "" : "warn"}`}>{p.status}</span></div>
        <p className="pt-muted">{p.vendorName} · normal {npr(p.normalPricePaisa)} → deal {npr(p.dealPricePaisa)} ·
          source {String(p.source ?? "").replace("_", " ")} · attested by {p.signerName} {when(p.attestedAt)}
          {p.note ? ` · ${p.note}` : ""}</p>
        <div className="pt-flex">
          {p.evidenceUrl && <a className="pt-btn-ghost" href={p.evidenceUrl} target="_blank" rel="noreferrer">Evidence</a>}
          {p.status !== "verified" && <button className="pt-btn" onClick={() => review(`/nexus/deals/${p.dealId}/price-proof/verify`, "verified", p.title)}>Verify price</button>}
          <button className="pt-btn-ghost" onClick={() => review(`/nexus/deals/${p.dealId}/price-proof/verify`, "rejected", p.title)}>Reject</button>
        </div>
      </article>)}</div> : <p className="pt-empty">No price-proof attestations yet.</p>}
    </section>
  </>;
}

/** All exports in one place — Money tab. */
export function NexusExports() {
  return <section className="pt-card"><h2>Export CSV / PDF</h2>
      <p className="pt-muted">Vendor registry CSV (with filters) is on Vendors → Registry.
        These are the money/claims exports for accounting.</p>
      <div className="pt-flex">
        <a className="pt-btn-ghost" href="/api/v1/nexus/export/vendors.csv">Vendors CSV</a>
        <a className="pt-btn-ghost" href="/api/v1/nexus/export/claims.csv">Claims CSV</a>
        <a className="pt-btn-ghost" href="/api/v1/nexus/export/payouts.csv">Payouts CSV</a>
        <a className="pt-btn-ghost" href="/api/v1/nexus/export/claims.pdf">Claims PDF</a>
        <a className="pt-btn-ghost" href="/api/v1/nexus/export/payouts.pdf">Payouts PDF</a>
      </div>
      <p className="pt-muted">Payout account numbers are never in CSV — masked only. Full details open per-vendor in Money → Payouts, audited.</p>
    </section>;
}

/** Audited full payout details for one vendor (Money tab). */
export function PayoutDetailsButton({ vendorId, vendorName }: { vendorId?: string; vendorName: string }) {
  const [text, setText] = useState("");
  if (!vendorId) return null;
  return <span>
    <button className="pt-btn-ghost" onClick={async () => {
      try {
        const r = await api<any>(`/nexus/vendors/${vendorId}/payout-details`);
        setText(r.configured ? `${r.method} · ${r.accountName ?? ""} · ${r.details}` : r.message);
      } catch (e: any) { setText(e.message); }
    }}>Payout details for {vendorName}</button>
    {text && <span className="pt-muted"> {text}</span>}
  </span>;
}
