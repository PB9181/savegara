import { useCallback, useEffect, useMemo, useState } from "react";
import { api, post, npr } from "../shared/portal-api";

const today = () => new Date().toISOString().slice(0, 10);
const paisa = (v: string) => Math.round((parseFloat(v) || 0) * 100);
type Line = { description: string; category: string; quantity: string; unit: string;
  unitPrice: string; discount: string; vatRate: string };
const blankLine = (): Line => ({ description: "", category: "SaveGara service", quantity: "1",
  unit: "service", unitPrice: "", discount: "0", vatRate: "13" });

export function NexusInvoices() {
  const [data, setData] = useState<any>(null);
  const [vendors, setVendors] = useState<any[]>([]);
  const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [q, setQ] = useState(""); const [status, setStatus] = useState("all");
  const [vendorId, setVendorId] = useState(""); const [issueDate, setIssueDate] = useState(today());
  const [supplyDate, setSupplyDate] = useState(today()); const [terms, setTerms] = useState("30");
  const [reference, setReference] = useState(""); const [customerReference, setCustomerReference] = useState("");
  const [vendorPan, setVendorPan] = useState(""); const [vendorAddress, setVendorAddress] = useState("");
  const [notes, setNotes] = useState(""); const [lines, setLines] = useState<Line[]>([blankLine()]);
  const [profile, setProfile] = useState<any>(null); const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<any>(null);
  const [payAmount, setPayAmount] = useState(""); const [payMethod, setPayMethod] = useState("bank");
  const [payReference, setPayReference] = useState(""); const [creditAmount, setCreditAmount] = useState("");
  const [creditReason, setCreditReason] = useState("");

  const load = useCallback(async () => {
    try {
      const [inv, ven] = await Promise.all([
        api<any>(`/nexus/invoices?q=${encodeURIComponent(q)}&status=${status}`),
        api<any>("/nexus/vendors"),
      ]);
      setData(inv); setVendors(ven.vendors ?? []); setProfile(inv.profile);
      if (!vendorId && ven.vendors?.[0]) setVendorId(ven.vendors[0].id);
    } catch (e: any) { setError(e.message); }
  }, [q, status, vendorId]);
  useEffect(() => { load(); }, [load]);

  const totals = useMemo(() => {
    let taxable = 0, vat = 0, discount = 0, grossTotal = 0;
    for (const l of lines) {
      const gross = Math.round((parseFloat(l.quantity) || 0) * paisa(l.unitPrice));
      const d = Math.min(paisa(l.discount), gross); discount += d; grossTotal += gross;
      taxable += gross - d;
      if (profile?.vatRegistered) vat += Math.round((gross - d) * (parseFloat(l.vatRate) || 0) / 100);
    }
    return { gross: grossTotal, taxable, vat, discount, total: taxable + vat };
  }, [lines, profile]);

  async function act(fn: () => Promise<any>, ok: string) {
    setBusy(true); setError(""); setNotice("");
    try { const r = await fn(); setNotice(ok); if (r?.invoice) setSelected(r.invoice); await load(); return r; }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  const payload = (issue: boolean) => ({ vendorId, vendorPan: vendorPan || undefined,
    vendorAddress: vendorAddress || undefined, issueDate, supplyDate,
    paymentTermsDays: parseInt(terms) || 0, reference: reference || undefined,
    customerReference: customerReference || undefined, notes: notes || undefined, issue,
    lines: lines.map((l) => ({ description: l.description, category: l.category,
      quantity: parseFloat(l.quantity) || 1, unit: l.unit, unitPricePaisa: paisa(l.unitPrice),
      discountPaisa: paisa(l.discount), vatRateBps: Math.round((parseFloat(l.vatRate) || 0) * 100) })) });
  async function create(issue: boolean, send = false) {
    const r = await act(() => post<any>("/nexus/invoices", payload(issue)),
      issue ? "Invoice issued and registered in CRM." : "Draft saved.");
    if (send && r?.invoice?.id)
      await act(() => post<any>(`/nexus/invoices/${r.invoice.id}/send`, {}),
        "Invoice emailed to vendor with PDF attached.");
  }
  async function saveProfile() {
    await act(async () => {
      const r = await fetch("/api/v1/nexus/invoice-profile", { method: "PUT", credentials: "include",
        headers: { "content-type": "application/json" }, body: JSON.stringify(profile) });
      const j:any = await r.json(); if (!r.ok) throw new Error(j.message ?? "Save failed"); return j;
    }, "Invoice profile saved. Future invoices use these details.");
  }
  const setLine = (i: number, k: keyof Line, v: string) =>
    setLines(lines.map((l, j) => j === i ? { ...l, [k]: v } : l));
  const s = data?.summary;
  const duePreview = (() => { const d = new Date(`${issueDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + (parseInt(terms) || 0)); return d.toISOString().slice(0, 10); })();
  const chosenVendor = vendors.find((v) => v.id === vendorId);
  const lineTotal = (l: Line) => { const gross = Math.round((parseFloat(l.quantity) || 0) * paisa(l.unitPrice));
    const net = gross - Math.min(paisa(l.discount), gross);
    return net + (profile?.vatRegistered ? Math.round(net * (parseFloat(l.vatRate) || 0) / 100) : 0); };

  return <section className="pt-card pt-invoices">
    <div className="pt-inv-head">
      <div><h2>Invoices</h2>
        <p className="pt-muted">Vendor charges, VAT, payments received, overdue and credit notes — one CRM register.
          Nepal VAT 13% applies only if SaveGara is VAT-registered; PAN-only means no VAT.</p></div>
      <a className="pt-btn-ghost" href="/api/v1/nexus/export/invoices.csv">⬇ Export CSV</a>
    </div>
    {error && <p className="pt-error" role="alert">{error}</p>}
    {notice && <p className="pt-ok" role="status">{notice}</p>}
    {s && <div className="pt-inv-stats">
      {[["Invoiced", s.invoicedPaisa], ["VAT", s.vatPaisa], ["Received", s.receivedPaisa],
        ["Outstanding", s.outstandingPaisa], ["Overdue", s.overduePaisa], ["Credited", s.creditedPaisa]]
        .map(([label, v]: any) => <div className={`pt-inv-stat${label === "Overdue" && v > 0 ? " warn" : ""}`} key={label}>
          <span>{label}</span><strong>{npr(v)}</strong></div>)}
    </div>}

    <details className="pt-inv-section">
      <summary><span className="pt-inv-step">⚙</span><strong>SaveGara invoice profile</strong>
        <span className="pt-muted">legal name · PAN/VAT · payment details shown on every invoice</span></summary>
      {profile && <div className="pt-form pt-inv-form">
        <label className="pt-check"><input type="checkbox" checked={!!profile.vatRegistered}
          onChange={(e) => setProfile({ ...profile, vatRegistered: e.target.checked })} />
          SaveGara is VAT-registered (charge 13% VAT; otherwise PAN-only, no VAT)</label>
        <div className="pt-inv-grid">
          {[["legalName", "Legal name *"], ["panVat", "PAN / VAT no. *"], ["registration", "Company registration"],
            ["address", "Registered address *"], ["email", "Invoice email"], ["phone", "Phone"],
            ["issuedBy", "Issued by"], ["bankName", "Bank"], ["accountName", "Account name"],
            ["accountNumber", "Account number"], ["esewa", "eSewa"], ["khalti", "Khalti"], ["fonepay", "FonePay"]]
            .map(([k, label]) => <label key={k}>{label}<input value={profile[k] ?? ""}
              placeholder={k === "legalName" || k === "panVat" || k === "address" ? "To confirm" : ""}
              onChange={(e) => setProfile({ ...profile, [k]: e.target.value })} /></label>)}
        </div>
        <label>Payment instructions<textarea value={profile.paymentInstructions ?? ""}
          onChange={(e) => setProfile({ ...profile, paymentInstructions: e.target.value })} /></label>
        <div><button className="pt-btn" disabled={busy} onClick={saveProfile}>Save invoice profile</button></div>
        <p className="pt-muted">Confirm legal name/address/PAN-VAT and IRD e-billing/CBMS duties with a Nepal accountant before first live invoice.</p>
      </div>}
    </details>

    <div className="pt-inv-section">
      <h3 className="pt-inv-title">New vendor invoice
        <span className="pt-badge">SaveGara → vendor</span></h3>

      <div className="pt-inv-block">
        <p className="pt-inv-eyebrow"><span className="pt-inv-step">1</span> Vendor</p>
        <div className="pt-inv-grid">
          <label className="pt-inv-wide">Vendor (unique number + name)
            <select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.vendorNumber ?? "No number"} · {v.businessName}</option>)}
            </select></label>
          <label>Vendor PAN/VAT (optional)<input value={vendorPan} onChange={(e) => setVendorPan(e.target.value)} /></label>
          <label>Vendor address (optional)<input value={vendorAddress} onChange={(e) => setVendorAddress(e.target.value)} /></label>
        </div>
        {chosenVendor && <p className="pt-inv-chosen">Billing <strong>{chosenVendor.vendorNumber ?? ""} {chosenVendor.businessName}</strong>
          {chosenVendor.email ? <> · invoice goes to {chosenVendor.email}</> : null}</p>}
      </div>

      <div className="pt-inv-block">
        <p className="pt-inv-eyebrow"><span className="pt-inv-step">2</span> Dates, terms &amp; references</p>
        <div className="pt-inv-grid">
          <label>Invoice date<input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /></label>
          <label>Supply date<input type="date" value={supplyDate} onChange={(e) => setSupplyDate(e.target.value)} /></label>
          <label>Payment terms<select value={terms} onChange={(e) => setTerms(e.target.value)}>
            <option value="0">Due on receipt</option><option value="7">7 days net</option>
            <option value="14">14 days net</option><option value="30">30 days net</option>
            <option value="45">45 days net</option><option value="60">60 days net</option>
          </select></label>
          <label>Due date<input value={duePreview} readOnly aria-label="Due date (calculated)" /></label>
          <label>Our reference<input value={reference} onChange={(e) => setReference(e.target.value)} /></label>
          <label>Vendor reference / PO<input value={customerReference} onChange={(e) => setCustomerReference(e.target.value)} /></label>
        </div>
      </div>

      <div className="pt-inv-block">
        <p className="pt-inv-eyebrow"><span className="pt-inv-step">3</span> Lines
          <span className="pt-muted">— prices excl. VAT, one line per charge</span></p>
        <div className="pt-inv-lines">
          <div className="pt-inv-line pt-inv-line-head" aria-hidden="true">
            <span>Description</span><span>Qty</span><span>Unit</span><span>Unit price</span>
            <span>Discount</span><span>VAT %</span><span className="pt-inv-num">Line total</span><span /></div>
          {lines.map((l, i) => <div className="pt-inv-line" key={i}>
            <label className="pt-inv-desc"><span className="pt-inv-mobile-label">Description</span>
              <input value={l.description} placeholder="e.g. Featured deal — January"
                onChange={(e) => setLine(i, "description", e.target.value)} /></label>
            <label><span className="pt-inv-mobile-label">Qty</span>
              <input type="number" step="0.01" value={l.quantity} onChange={(e) => setLine(i, "quantity", e.target.value)} /></label>
            <label><span className="pt-inv-mobile-label">Unit</span>
              <input value={l.unit} onChange={(e) => setLine(i, "unit", e.target.value)} /></label>
            <label><span className="pt-inv-mobile-label">Unit price excl. VAT (NPR)</span>
              <input type="number" step="0.01" value={l.unitPrice}
                onChange={(e) => setLine(i, "unitPrice", e.target.value)} /></label>
            <label><span className="pt-inv-mobile-label">Discount (NPR)</span>
              <input type="number" step="0.01" value={l.discount}
                onChange={(e) => setLine(i, "discount", e.target.value)} /></label>
            <label><span className="pt-inv-mobile-label">VAT %</span>
              <input type="number" step="0.01" value={profile?.vatRegistered ? l.vatRate : "0"}
                disabled={!profile?.vatRegistered} onChange={(e) => setLine(i, "vatRate", e.target.value)} /></label>
            <span className="pt-inv-line-total">{npr(lineTotal(l))}</span>
            {lines.length > 1
              ? <button className="pt-btn-ghost pt-inv-remove" aria-label={`Remove line ${i + 1}`}
                  onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</button>
              : <span />}
          </div>)}
        </div>
        <button className="pt-btn-ghost" onClick={() => setLines([...lines, blankLine()])}>+ Add line</button>
      </div>

      <div className="pt-inv-foot">
        <label className="pt-inv-notes">Notes (shown on invoice)
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <div className="pt-inv-totals" aria-live="polite">
          <div><span>Subtotal excl. VAT</span><strong>{npr(totals.gross)}</strong></div>
          <div><span>Discount</span><strong>−{npr(totals.discount)}</strong></div>
          <div><span>Taxable amount</span><strong>{npr(totals.taxable)}</strong></div>
          <div><span>VAT{profile?.vatRegistered ? "" : " (PAN-only)"}</span><strong>{npr(totals.vat)}</strong></div>
          <div className="pt-inv-grand"><span>Total due NPR</span><strong>{npr(totals.total)}</strong></div>
          <p className="pt-muted">Due {duePreview} · {terms === "0" ? "on receipt" : `${terms} days net`}</p>
        </div>
      </div>
      <div className="pt-inv-actions">
        <button className="pt-btn-ghost" disabled={busy || !vendorId} onClick={() => create(false)}>Save draft</button>
        <button className="pt-btn-ghost" disabled={busy || !vendorId} onClick={() => create(true)}>Issue invoice</button>
        <button className="pt-btn" disabled={busy || !vendorId} onClick={() => create(true, true)}>Issue + email PDF to vendor</button>
      </div>
    </div>

    <div className="pt-inv-section">
      <h3 className="pt-inv-title">Invoice register</h3>
      <div className="pt-inv-grid pt-inv-register-filters">
        <label>Search<input value={q} placeholder="Invoice no., SG-V-0001, vendor…" onChange={(e) => setQ(e.target.value)} /></label>
        <label>Status<select value={status} onChange={(e) => setStatus(e.target.value)}>
          {["all", "draft", "issued", "partially_paid", "paid", "overdue", "void"]
            .map((x) => <option key={x} value={x}>{x.replace("_", " ")}</option>)}
        </select></label>
      </div>
      <div className="pt-table-wrap"><table className="pt-table pt-inv-table">
        <thead><tr><th>Invoice</th><th>Vendor</th><th>Due</th><th className="pt-inv-num">Total</th>
          <th className="pt-inv-num">Received</th><th className="pt-inv-num">Balance</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>{(data?.invoices ?? []).map((inv: any) => <tr key={inv.id}>
          <td><strong>{inv.invoiceNumber ?? "Draft"}</strong><br /><small>FY {inv.fiscalYear}</small></td>
          <td>{inv.vendorNumber} · {inv.vendorName}</td><td>{inv.dueDate}</td>
          <td className="pt-inv-num">{npr(inv.totalPaisa)}</td>
          <td className="pt-inv-num">{npr(inv.paidPaisa)}</td>
          <td className="pt-inv-num"><strong>{npr(inv.balancePaisa)}</strong></td>
          <td><span className={`pt-badge${inv.status === "overdue" ? " warn" : ""}`}>{inv.status.replace("_", " ")}</span>
            {inv.sentAt && <><br /><small>emailed</small></>}</td>
          <td><div className="pt-flex pt-inv-row-actions">
            <button className="pt-btn-ghost" onClick={() => act(() => api(`/nexus/invoices/${inv.id}`), "Invoice opened below.")}>Manage</button>
            <a className="pt-btn-ghost" href={`/api/v1/nexus/invoices/${inv.id}/pdf`}>PDF</a>
            {inv.status !== "void" && <button className="pt-btn-ghost" disabled={busy}
              onClick={() => act(() => post(`/nexus/invoices/${inv.id}/send`, {}), "Invoice emailed with PDF.")}>Email</button>}
          </div></td></tr>)}
        </tbody></table></div>
      {!data?.invoices?.length && <p className="pt-empty">No invoices match.</p>}
    </div>

    {selected && <div className="pt-inv-section pt-inv-selected">
      <div className="pt-inv-head"><h3 className="pt-inv-title">{selected.invoiceNumber ?? "Draft"}
        <span className="pt-muted"> · {selected.vendorNumber} {selected.vendorName}</span></h3>
        <span className={`pt-badge${selected.status === "overdue" ? " warn" : ""}`}>{selected.status.replace("_", " ")}</span></div>
      <div className="pt-inv-totals pt-inv-selected-totals">
        <div><span>Total</span><strong>{npr(selected.totalPaisa)}</strong></div>
        <div><span>Received</span><strong>{npr(selected.paidPaisa)}</strong></div>
        <div><span>Credited</span><strong>{npr(selected.creditedPaisa)}</strong></div>
        <div className="pt-inv-grand"><span>Balance due</span><strong>{npr(selected.balancePaisa)}</strong></div>
      </div>
      <p className="pt-muted">{selected.amountInWords}</p>
      {!!selected.payments?.length && <p>Payments: {selected.payments.map((p: any) =>
        `${npr(p.amountPaisa)} ${p.method} ${p.reference ?? ""} (${p.receivedAt})`).join(" · ")}</p>}
      {!!selected.creditNotes?.length && <p>Credit notes: {selected.creditNotes.map((cn: any) =>
        `${cn.creditNoteNumber} ${npr(cn.totalPaisa)}`).join(" · ")}</p>}

      <div className="pt-inv-block">
        <p className="pt-inv-eyebrow"><span className="pt-inv-step">＋</span> Record payment received</p>
        <div className="pt-inv-grid">
          <label>Amount (NPR)<input type="number" step="0.01" value={payAmount}
            onChange={(e) => setPayAmount(e.target.value)} /></label>
          <label>Method<select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
            {["bank", "esewa", "khalti", "fonepay", "cash", "cheque"].map((m) => <option key={m}>{m}</option>)}
          </select></label>
          <label>Transaction reference<input value={payReference} onChange={(e) => setPayReference(e.target.value)} /></label>
        </div>
        <button className="pt-btn" disabled={busy || !payAmount} onClick={() =>
          act(() => post(`/nexus/invoices/${selected.id}/payments`,
            { amountPaisa: paisa(payAmount), method: payMethod, reference: payReference || undefined }),
            "Payment recorded.")}>Record payment received</button>
      </div>

      <div className="pt-inv-block">
        <p className="pt-inv-eyebrow"><span className="pt-inv-step">−</span> Credit note / void</p>
        <div className="pt-inv-grid">
          <label>Credit amount incl. VAT (NPR; blank = full remaining)<input type="number" step="0.01"
            value={creditAmount} onChange={(e) => setCreditAmount(e.target.value)} /></label>
          <label>Credit reason<input value={creditReason} onChange={(e) => setCreditReason(e.target.value)} /></label>
        </div>
        <div className="pt-inv-actions">
          <button className="pt-btn-ghost" disabled={busy || !creditReason} onClick={() =>
            act(() => post(`/nexus/invoices/${selected.id}/credit-notes`,
              { reason: creditReason, ...(creditAmount ? { totalPaisa: paisa(creditAmount) } : {}) }),
              "Credit note issued.")}>Issue credit note</button>
          <button className="pt-btn-ghost" disabled={busy} onClick={() => {
            const reason = prompt("Void reason (unpaid invoices only)");
            if (reason) act(() => post(`/nexus/invoices/${selected.id}/void`, { reason }), "Invoice voided.");
          }}>Void invoice</button>
        </div>
      </div>
    </div>}
  </section>;
}
