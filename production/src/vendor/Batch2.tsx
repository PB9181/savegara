import { useCallback, useEffect, useState } from "react";
import { api, post, patch, npr, when, type Offer } from "../shared/portal-api";

/** Parity batch 2 vendor UI: copywriter, price proof, documents/hours/payout, CSV. */

export function Copywriter({ form, apply }: {
  form: { title: string; categorySlug: string; normal: string; deal: string; terms: string };
  apply: (v: { title: string; description: string; terms: string; redemption: string }) => void;
}) {
  const [variants, setVariants] = useState<any[]>([]);
  const [note, setNote] = useState(""); const [error, setError] = useState("");
  const [language, setLanguage] = useState("en"); const [busy, setBusy] = useState(false);
  async function generate() {
    setBusy(true); setError("");
    try {
      const r = await post<any>("/vendor/copywriter", {
        title: form.title || "Special offer", category: form.categorySlug,
        normalPricePaisa: form.normal ? Math.round(parseFloat(form.normal) * 100) : undefined,
        dealPricePaisa: form.deal ? Math.round(parseFloat(form.deal) * 100) : undefined,
        inclusions: form.terms || undefined, language,
      });
      setVariants(r.variants); setNote(r.honestNote);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  return <div className="pt-item" style={{ margin: "10px 0" }}>
    <strong>✍️ Offer copywriter</strong>
    <p className="pt-muted">Template assistant — not an AI model. It rewrites only facts you typed above; check every line before publishing.</p>
    {error && <p className="pt-error" role="alert">{error}</p>}
    <div className="pt-flex">
      <select aria-label="Copy language" value={language} onChange={(e) => setLanguage(e.target.value)}>
        <option value="en">English</option><option value="roman_np">Roman Nepali</option>
      </select>
      <button type="button" className="pt-btn-ghost" disabled={busy || form.title.trim().length < 3} onClick={generate}>
        {busy ? "Writing…" : "Write my offer copy"}</button>
    </div>
    {variants.map((v) => <article key={v.label} className="pt-item" style={{ marginTop: 8 }}>
      <strong>{v.label}: {v.title}</strong>
      <p className="pt-muted">{v.description}</p>
      <button type="button" className="pt-btn" onClick={() => apply(v)}>Use this copy</button>
    </article>)}
    {note && <p className="pt-muted">{note}</p>}
  </div>;
}

export function PriceProof({ offer, reload }: { offer: Offer; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const [signer, setSigner] = useState(""); const [source, setSource] = useState("menu");
  const [evidenceUrl, setEvidenceUrl] = useState(""); const [note, setNote] = useState("");
  const [ticked, setTicked] = useState(false); const [msg, setMsg] = useState("");
  const proof = (offer as any).priceProof as { status: string; attestedAt?: string; verifiedAt?: string; source?: string } | undefined;
  return <div className={`pt-offer-tool${open ? " is-open" : ""}`}>
    <button className="pt-btn-ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
      {open ? "Hide price proof" : `✓ Price proof: ${proof?.status ?? "none"}`}</button>
    {open && <div className="pt-form pt-tool-panel">
      <p className="pt-muted"><strong>What is price proof?</strong> Proof that your normal (strikethrough) price
        {` ${npr(offer.normalPricePaisa)}`} is real — a price you actually charge today, not an inflated number
        invented to make the discount look bigger. You sign a short statement saying where that price is shown;
        Nexus may check it, and only then does the customer page show “✓ Price proof verified”.
        Optional, but recommended: it is how customers trust the saving. Changing either price resets it.</p>
      {msg && <p className="pt-ok">{msg}</p>}
      <div className="pt-row">
        <label>Your name (signer)<input value={signer} onChange={(e) => setSigner(e.target.value)} /></label>
        <label>Normal price source<select value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="menu">Menu</option><option value="price_list">Price list</option>
          <option value="till_pos">Till / POS</option><option value="website">My own website / social page</option>
          <option value="invoice">Invoice</option><option value="other">Other (Nexus asked for it)</option></select></label>
      </div>
      <label>Evidence link (https, optional) — link to YOUR menu/price page (your own website, Facebook/Instagram
        menu photo, Google listing…), not SaveGara<input type="url" value={evidenceUrl}
        onChange={(e) => setEvidenceUrl(e.target.value)} placeholder="https://…/menu.jpg" /></label>
      <label>Note (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Menu page 2, updated Jan 2027" /></label>
      <label className="pt-check"><input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />
        I attest the normal price is genuine and actually charged.</label>
      <button className="pt-btn" disabled={!ticked || signer.trim().length < 2} onClick={async () => {
        try {
          await post(`/vendor/offers/${offer.id}/price-proof`, {
            attested: true, signerName: signer, source,
            evidenceUrl: evidenceUrl.trim() || undefined, note: note.trim() || undefined });
          setMsg("Price proof attested ✓ Nexus can verify it."); reload();
        } catch (e: any) { setMsg(e.message); }
      }}>Attest price proof</button>
    </div>}
  </div>;
}

const DAYS = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"],
  ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]] as const;

export function BusinessDetails({ me, reload }: { me: any; reload: () => void }) {
  const v = me.vendor;
  const [pan, setPan] = useState(v.panOrRegistration ?? "");
  const [hours, setHours] = useState<any>(v.openingHours ?? {});
  const [holidays, setHolidays] = useState((v.holidays ?? []).join("\n"));
  const [payoutMethod, setPayoutMethod] = useState(v.payout?.method ?? "bank");
  const [accountName, setAccountName] = useState(v.payout?.accountName ?? "");
  const [details, setDetails] = useState("");
  const [msg, setMsg] = useState(""); const [error, setError] = useState("");
  const [docs, setDocs] = useState<any[]>([]); const [docKind, setDocKind] = useState("registration");
  const [docFile, setDocFile] = useState<File | null>(null); const [busy, setBusy] = useState(false);

  const loadDocs = useCallback(async () => {
    try { const r = await api<any>("/vendor/documents"); setDocs(r.documents); } catch { /* shown on upload */ }
  }, []);
  useEffect(() => { void loadDocs(); }, [loadDocs]);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setMsg(""); setError(""); setBusy(true);
    try {
      const cleanHours: any = {};
      for (const [day] of DAYS) {
        const d = hours[day];
        if (d?.closed) cleanHours[day] = { closed: true };
        else if (d?.open && d?.close) cleanHours[day] = { open: d.open, close: d.close };
      }
      const r = await patch<any>("/vendor/profile-details", {
        panOrRegistration: pan || undefined, openingHours: cleanHours,
        holidays: holidays.split("\n").map((h: string) => h.trim()).filter(Boolean),
        payoutMethod, payoutAccountName: accountName || undefined,
        payoutDetails: details.trim() || undefined,
      });
      setDetails("");
      setMsg(`Saved ✓ Payout ${r.payout.configured ? `configured (${r.payout.masked})` : "not configured yet"}.`);
      reload();
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  async function uploadDoc() {
    if (!docFile) return;
    setBusy(true); setError("");
    try {
      const form = new FormData(); form.append("kind", docKind); form.append("document", docFile);
      const res = await fetch("/api/v1/vendor/documents", { method: "POST", credentials: "include", body: form });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message ?? `Upload failed (${res.status})`);
      setMsg("Document submitted ✓ Nexus will verify it."); setDocFile(null); loadDocs();
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }

  return <>
    <section className="pt-card"><h2>Hours, PAN &amp; payout details</h2>
      {msg && <p className="pt-ok">{msg}</p>}{error && <p className="pt-error" role="alert">{error}</p>}
      <form className="pt-form" onSubmit={save}>
        <label>PAN / registration number<input value={pan} onChange={(e) => setPan(e.target.value)} /></label>
        <h3>Opening hours</h3>
        {DAYS.map(([day, label]) => {
          const d = hours[day] ?? {};
          const set = (patchDay: any) => setHours({ ...hours, [day]: { ...d, ...patchDay } });
          return <div className="pt-row" key={day}>
            <label>{label} opens<input type="time" disabled={d.closed} value={d.open ?? ""} onChange={(e) => set({ open: e.target.value })} /></label>
            <label>closes<input type="time" disabled={d.closed} value={d.close ?? ""} onChange={(e) => set({ close: e.target.value })} /></label>
            <label className="pt-check"><input type="checkbox" checked={!!d.closed} onChange={(e) => set({ closed: e.target.checked })} /> Closed</label>
          </div>;
        })}
        <label>Holidays / closed dates (one per line)<textarea rows={2} value={holidays}
          onChange={(e) => setHolidays(e.target.value)} placeholder="Dashain — closed 3 days" /></label>
        <h3>Payout details (where SaveGara sends your money)</h3>
        <p className="pt-muted">Encrypted at rest; portal shows only {v.payout?.masked ?? "the last 4 digits"}.
          Nexus opens full details only to pay you, and every view is audited. Never send these by chat.</p>
        <div className="pt-row">
          <label>Method<select value={payoutMethod} onChange={(e) => setPayoutMethod(e.target.value)}>
            <option value="bank">Bank</option><option value="esewa">eSewa</option>
            <option value="khalti">Khalti</option><option value="fonepay">FonePay</option></select></label>
          <label>Account name<input value={accountName} onChange={(e) => setAccountName(e.target.value)} /></label>
        </div>
        <label>Account / wallet number {v.payout?.configured ? `(saved ${v.payout.masked} — type only to replace)` : ""}
          <input value={details} onChange={(e) => setDetails(e.target.value)} autoComplete="off"
            placeholder="Bank account or wallet number" /></label>
        <button className="pt-btn" disabled={busy}>{busy ? "Saving…" : "Save hours & payout"}</button>
      </form>
    </section>
    <section className="pt-card"><h2>Business documents</h2>
      <p className="pt-muted"><strong>Which documents?</strong> Nothing is required to create drafts.
        Upload what applies to you so Nexus can verify your business and pay you:
        business registration certificate and PAN/VAT (most businesses);
        sector licence only if your trade needs one (e.g. health, food, spa);
        citizenship only if you trade as an individual without registration;
        bank proof only if your payout account name differs from the business name.
        Private to you and Nexus — customers never see these.</p>
      {docs.length ? <div className="pt-list">{docs.map((d) => <article className="pt-item" key={d.id}>
        <div className="pt-flex"><strong>{d.kind.replace("_", " ")}</strong>
          <span className={`pt-badge ${d.status === "verified" ? "" : "warn"}`}>{d.status}</span></div>
        <p className="pt-muted">{d.originalName} · {when(d.createdAt)}{d.reviewNote ? ` · ${d.reviewNote}` : ""}</p>
        <a className="pt-btn-ghost" href={`/api/v1/documents/${d.id}/download`}>Download</a>
        {d.status !== "verified" && <button className="pt-btn-ghost" onClick={async () => {
          await api(`/vendor/documents/${d.id}`, { method: "DELETE" }); loadDocs();
        }}>Delete</button>}
      </article>)}</div> : <p className="pt-empty">No documents yet.</p>}
      <div className="pt-form" style={{ marginTop: 10 }}>
        <div className="pt-row">
          <label>Document type<select value={docKind} onChange={(e) => setDocKind(e.target.value)}>
            <option value="registration">Business registration</option><option value="pan">PAN / VAT</option>
            <option value="citizenship">Citizenship</option><option value="licence">Sector licence</option>
            <option value="bank">Bank proof</option><option value="other">Other (Nexus asked for it)</option></select></label>
          <label>File (PDF/photo, max 10 MB)<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp"
            onChange={(e) => setDocFile(e.target.files?.[0] ?? null)} /></label>
        </div>
        <button className="pt-btn" disabled={!docFile || busy} onClick={uploadDoc}>Upload document</button>
      </div>
    </section>
    <section className="pt-card"><h2>Export CSV / PDF</h2>
      <p className="pt-muted">Your own data, for Excel/accounting.</p>
      <div className="pt-flex">
        <a className="pt-btn-ghost" href="/api/v1/vendor/export/orders.csv">Orders CSV</a>
        <a className="pt-btn-ghost" href="/api/v1/vendor/export/offers.csv">Offers CSV</a>
        <a className="pt-btn-ghost" href="/api/v1/vendor/export/money.csv">Payouts CSV</a>
        <a className="pt-btn-ghost" href="/api/v1/vendor/export/orders.pdf">Orders PDF</a>
        <a className="pt-btn-ghost" href="/api/v1/vendor/export/money.pdf">Payouts PDF</a>
      </div>
    </section>
  </>;
}
