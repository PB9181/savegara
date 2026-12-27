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
    let taxable = 0, vat = 0, discount = 0;
    for (const l of lines) {
      const gross = Math.round((parseFloat(l.quantity) || 0) * paisa(l.unitPrice));
      const d = Math.min(paisa(l.discount), gross); discount += d;
      taxable += gross - d;
      if (profile?.vatRegistered) vat += Math.round((gross - d) * (parseFloat(l.vatRate) || 0) / 100);
    }
    return { taxable, vat, discount, total: taxable + vat };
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

  return <section className="pt-card">
    <div className="pt-flex" style={{ justifyContent: "space-between" }}>
      <h2>Invoices</h2>
      <a className="pt-btn-ghost" href="/api/v1/nexus/export/invoices.csv">Export CSV</a>
    </div>
    <p className="pt-muted">Vendor charges, VAT, payments received, overdue and credit notes — one CRM register.
      Nepal VAT 13% applies only if SaveGara is VAT-registered; PAN-only means no VAT.</p>
    {error && <p className="pt-error" role="alert">{error}</p>}
    {notice && <p className="pt-ok" role="status">{notice}</p>}
    {s && <div className="pt-grid">
      {[["Invoiced", s.invoicedPaisa], ["VAT", s.vatPaisa], ["Received", s.receivedPaisa],
        ["Outstanding", s.outstandingPaisa], ["Overdue", s.overduePaisa], ["Credited", s.creditedPaisa]]
        .map(([label, v]: any) => <div className="pt-stat" key={label}><strong>{npr(v)}</strong><span>{label}</span></div>)}
    </div>}

    <details>
      <summary><strong>SaveGara invoice profile — legal / PAN / VAT / payment details</strong></summary>
      {profile && <div className="pt-form">
        <label><input type="checkbox" checked={!!profile.vatRegistered}
          onChange={(e) => setProfile({ ...profile, vatRegistered: e.target.checked })} />
          SaveGara is VAT-registered (charge 13% VAT; otherwise PAN-only, no VAT)</label>
        <div className="pt-filter-grid">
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
        <button className="pt-btn" disabled={busy} onClick={saveProfile}>Save invoice profile</button>
        <p className="pt-muted">Confirm legal name/address/PAN-VAT and IRD e-billing/CBMS duties with a Nepal accountant before first live invoice.</p>
      </div>}
    </details>

    <h3>New vendor invoice</h3>
    <div className="pt-form">
      <div className="pt-filter-grid">
        <label>Vendor (unique number + name)<select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
          {vendors.map((v) => <option key={v.id} value={v.id}>{v.vendorNumber ?? "No number"} · {v.businessName}</option>)}
        </select></label>
        <label>Vendor PAN/VAT (optional)<input value={vendorPan} onChange={(e) => setVendorPan(e.target.value)} /></label>
        <label>Vendor address (optional)<input value={vendorAddress} onChange={(e) => setVendorAddress(e.target.value)} /></label>
        <label>Invoice date<input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /></label>
        <label>Supply date<input type="date" value={supplyDate} onChange={(e) => setSupplyDate(e.target.value)} /></label>
        <label>Payment terms (days)<input type="number" min="0" value={terms} onChange={(e) => setTerms(e.target.value)} /></label>
        <label>Our reference<input value={reference} onChange={(e) => setReference(e.target.value)} /></label>
        <label>Vendor reference / PO<input value={customerReference} onChange={(e) => setCustomerReference(e.target.value)} /></label>
      </div>
      {lines.map((l, i) => <div className="pt-filter-grid" key={i}>
        <label>Description<input value={l.description} placeholder="e.g. Featured deal — January"
          onChange={(e) => setLine(i, "description", e.target.value)} /></label>
        <label>Qty<input type="number" step="0.01" value={l.quantity} onChange={(e) => setLine(i, "quantity", e.target.value)} /></label>
        <label>Unit<input value={l.unit} onChange={(e) => setLine(i, "unit", e.target.value)} /></label>
        <label>Unit price excl. VAT (NPR)<input type="number" step="0.01" value={l.unitPrice}
          onChange={(e) => setLine(i, "unitPrice", e.target.value)} /></label>
        <label>Discount (NPR)<input type="number" step="0.01" value={l.discount}
          onChange={(e) => setLine(i, "discount", e.target.value)} /></label>
        <label>VAT %<input type="number" step="0.01" value={profile?.vatRegistered ? l.vatRate : "0"}
          disabled={!profile?.vatRegistered} onChange={(e) => setLine(i, "vatRate", e.target.value)} /></label>
        {lines.length > 1 && <button className="pt-btn-ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove line</button>}
      </div>)}
      <button className="pt-btn-ghost" onClick={() => setLines([...lines, blankLine()])}>+ Add line</button>
      <label>Notes<textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      <p><strong>Taxable {npr(totals.taxable)} · VAT {npr(totals.vat)} · Total {npr(totals.total)}</strong></p>
      <div className="pt-flex">
        <button className="pt-btn-ghost" disabled={busy || !vendorId} onClick={() => create(false)}>Save draft</button>
        <button className="pt-btn-ghost" disabled={busy || !vendorId} onClick={() => create(true)}>Issue invoice</button>
        <button className="pt-btn" disabled={busy || !vendorId} onClick={() => create(true, true)}>Issue + email PDF to vendor</button>
      </div>
    </div>

    <h3>Invoice register</h3>
    <div className="pt-filter-grid">
      <label>Search<input value={q} placeholder="Invoice no., SG-V-0001, vendor…" onChange={(e) => setQ(e.target.value)} /></label>
      <label>Status<select value={status} onChange={(e) => setStatus(e.target.value)}>
        {["all", "draft", "issued", "partially_paid", "paid", "overdue", "void"]
          .map((x) => <option key={x} value={x}>{x.replace("_", " ")}</option>)}
      </select></label>
    </div>
    <div className="pt-table-wrap"><table className="pt-table">
      <thead><tr><th>Invoice</th><th>Vendor</th><th>Due</th><th>Total</th><th>Received</th><th>Balance</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>{(data?.invoices ?? []).map((inv: any) => <tr key={inv.id}>
        <td>{inv.invoiceNumber ?? "Draft"}<br /><small>FY {inv.fiscalYear}</small></td>
        <td>{inv.vendorNumber} · {inv.vendorName}</td><td>{inv.dueDate}</td>
        <td>{npr(inv.totalPaisa)}</td><td>{npr(inv.paidPaisa)}</td><td>{npr(inv.balancePaisa)}</td>
        <td><span className="pt-badge">{inv.status.replace("_", " ")}</span>{inv.sentAt && <><br /><small>emailed</small></>}</td>
        <td><div className="pt-flex">
          <button className="pt-btn-ghost" onClick={() => act(() => api(`/nexus/invoices/${inv.id}`), "Invoice opened below.")}>Manage</button>
          <a className="pt-btn-ghost" href={`/api/v1/nexus/invoices/${inv.id}/pdf`}>PDF</a>
          {inv.status !== "void" && <button className="pt-btn-ghost" disabled={busy}
            onClick={() => act(() => post(`/nexus/invoices/${inv.id}/send`, {}), "Invoice emailed with PDF.")}>Email</button>}
        </div></td></tr>)}
      </tbody></table></div>
    {!data?.invoices?.length && <p className="pt-muted">No invoices match.</p>}

    {selected && <div className="pt-card">
      <h3>{selected.invoiceNumber ?? "Draft"} · {selected.vendorNumber} {selected.vendorName}</h3>
      <p>Total {npr(selected.totalPaisa)} · Received {npr(selected.paidPaisa)} ·
        Credited {npr(selected.creditedPaisa)} · <strong>Balance {npr(selected.balancePaisa)}</strong> ·
        Status {selected.status}</p>
      <p className="pt-muted">{selected.amountInWords}</p>
      {!!selected.payments?.length && <p>Payments: {selected.payments.map((p: any) =>
        `${npr(p.amountPaisa)} ${p.method} ${p.reference ?? ""} (${p.receivedAt})`).join(" · ")}</p>}
      {!!selected.creditNotes?.length && <p>Credit notes: {selected.creditNotes.map((cn: any) =>
        `${cn.creditNoteNumber} ${npr(cn.totalPaisa)}`).join(" · ")}</p>}
      <div className="pt-filter-grid">
        <label>Payment received (NPR)<input type="number" step="0.01" value={payAmount}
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
      <div className="pt-filter-grid">
        <label>Credit note amount incl. VAT (NPR; blank = full remaining)<input type="number" step="0.01"
          value={creditAmount} onChange={(e) => setCreditAmount(e.target.value)} /></label>
        <label>Credit reason<input value={creditReason} onChange={(e) => setCreditReason(e.target.value)} /></label>
      </div>
      <div className="pt-flex">
        <button className="pt-btn-ghost" disabled={busy || !creditReason} onClick={() =>
          act(() => post(`/nexus/invoices/${selected.id}/credit-notes`,
            { reason: creditReason, ...(creditAmount ? { totalPaisa: paisa(creditAmount) } : {}) }),
            "Credit note issued.")}>Issue credit note</button>
        <button className="pt-btn-ghost" disabled={busy} onClick={() => {
          const reason = prompt("Void reason (unpaid invoices only)");
          if (reason) act(() => post(`/nexus/invoices/${selected.id}/void`, { reason }), "Invoice voided.");
        }}>Void invoice</button>
      </div>
    </div>}
  </section>;
}
