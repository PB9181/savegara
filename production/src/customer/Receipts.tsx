import { useCallback, useEffect, useState } from "react";
import { apiGet, formatNpr } from "../shared/api";

export interface BookingReceipt {
  receiptNumber: string;
  title: string;
  issuedAt: string;
  dealTitle: string;
  vendorName: string;
  amountPaisa: number;
  vatPaisa: number;
  provider: string | null;
  transactionRef: string | null;
  claimId: string;
  claimStatus: string;
  feeStatus: string;
  refundStatus: "refund_due" | "refunded" | null;
  refundMethod?: string | null;
  refundReference?: string | null;
  venueDuePaisa?: number | null;
  note?: string;
}

function refundLabel(status: BookingReceipt["refundStatus"]) {
  if (status === "refund_due") return "Refund due";
  if (status === "refunded") return "Refunded";
  return null;
}

function issuedLabel(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function ReceiptsSection({ onOpen }: { onOpen: (receiptNumber: string) => void }) {
  const [receipts, setReceipts] = useState<BookingReceipt[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const data = await apiGet<{ receipts: BookingReceipt[] }>("/receipts");
      setReceipts(data.receipts ?? []);
    } catch (e) {
      setReceipts(null);
      setError(e instanceof Error ? e.message : "Could not load receipts.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <section className="sg-panel sg-profile-card sg-receipts-card">
      <div className="sg-profile-head">
        <h2>Receipts</h2>
        <span>{receipts ? `${receipts.length}` : "…"}</span>
      </div>
      <p className="sg-muted">Booking-fee receipts stay here after the visit, a cancel, or a refund. SaveGara books only the fee. The deal price is paid at the venue.</p>
      {error && <p className="sg-error" role="alert">{error} <button className="sg-btn-ghost" onClick={() => void load()}>Try again</button></p>}
      {!error && receipts === null && <p className="sg-muted">Loading receipts…</p>}
      {!error && receipts?.length === 0 && (
        <p className="sg-muted">No booking-fee receipts yet. After SaveGara confirms a booking-fee payment, the receipt appears here and stays after you visit.</p>
      )}
      {receipts && receipts.length > 0 && (
        <div className="sg-receipt-list">
          {receipts.map((r) => (
            <article key={r.receiptNumber} className="sg-receipt-row">
              <div>
                <strong>{r.receiptNumber}</strong>
                <small>{r.title} · {issuedLabel(r.issuedAt)}</small>
                <small>{r.dealTitle} · {r.vendorName}</small>
                <small>{formatNpr(r.amountPaisa)} booking fee{r.vatPaisa ? ` · VAT ${formatNpr(r.vatPaisa)}` : ""}</small>
                {refundLabel(r.refundStatus) && (
                  <span className={`sg-refund-pill ${r.refundStatus}`}>{refundLabel(r.refundStatus)}</span>
                )}
              </div>
              <button className="sg-btn-ghost" onClick={() => onOpen(r.receiptNumber)}>Open receipt</button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function ReceiptViewer({
  receiptNumber, onClose,
}: {
  receiptNumber: string;
  onClose: () => void;
}) {
  const [receipt, setReceipt] = useState<BookingReceipt | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    setReceipt(null); setError("");
    apiGet<{ receipt: BookingReceipt }>(`/receipts/${encodeURIComponent(receiptNumber)}`)
      .then((data) => { if (!cancelled) setReceipt(data.receipt); })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : "Could not open this receipt."); });
    return () => { cancelled = true; };
  }, [receiptNumber]);

  return (
    <div className="sg-receipt-overlay" role="dialog" aria-modal="true" aria-labelledby="sg-receipt-title">
      <div className="sg-receipt-sheet">
        <div className="sg-receipt-toolbar">
          <button className="sg-btn-ghost" onClick={onClose}>Close</button>
          <button className="sg-btn-primary" onClick={() => window.print()} disabled={!receipt}>Print receipt</button>
          {receipt && (
            <a className="sg-btn-ghost" href={`/api/v1/receipts/${encodeURIComponent(receipt.receiptNumber)}/pdf`}>
              Download PDF
            </a>
          )}
        </div>
        {error && <p className="sg-error" role="alert">{error}</p>}
        {!error && !receipt && <p className="sg-muted">Loading receipt…</p>}
        {receipt && (
          <>
            <p className="sg-muted">SaveGara · Nepal</p>
            <h2 id="sg-receipt-title">{receipt.title}</h2>
            <p className="sg-claim-code sg-receipt-number">{receipt.receiptNumber}</p>
            {refundLabel(receipt.refundStatus) && (
              <p className={`sg-refund-pill ${receipt.refundStatus}`}>{refundLabel(receipt.refundStatus)}</p>
            )}
            <dl className="sg-receipt-dl">
              <div><dt>Issued</dt><dd>{issuedLabel(receipt.issuedAt)}</dd></div>
              <div><dt>Deal</dt><dd>{receipt.dealTitle}</dd></div>
              <div><dt>Vendor</dt><dd>{receipt.vendorName}</dd></div>
              <div><dt>Booking fee</dt><dd>{formatNpr(receipt.amountPaisa)}</dd></div>
              <div><dt>VAT</dt><dd>{receipt.vatPaisa ? formatNpr(receipt.vatPaisa) : "Not charged"}</dd></div>
              <div><dt>Paid via</dt><dd>{receipt.provider ?? "—"}</dd></div>
              <div><dt>Transaction ID</dt><dd>{receipt.transactionRef ?? "—"}</dd></div>
              <div><dt>Claim status</dt><dd>{receipt.claimStatus.replaceAll("_", " ")}</dd></div>
              <div><dt>Fee status</dt><dd>{receipt.feeStatus.replaceAll("_", " ")}</dd></div>
              {receipt.refundStatus && (
                <div><dt>Refund</dt><dd>
                  {receipt.refundStatus === "refund_due"
                    ? "Refund due. SaveGara records the booking-fee refund; sending the money back is manual until merchant refunds are connected."
                    : `Refunded${receipt.refundMethod ? ` via ${receipt.refundMethod}` : ""}${receipt.refundReference ? ` · ${receipt.refundReference}` : ""}.`}
                </dd></div>
              )}
              {receipt.venueDuePaisa != null && (
                <div><dt>Pay at venue</dt><dd>{formatNpr(receipt.venueDuePaisa)} to the vendor</dd></div>
              )}
            </dl>
            <p className="sg-muted">{receipt.note}</p>
          </>
        )}
      </div>
    </div>
  );
}

export function WalletReceiptLine({
  claim, onOpen,
}: {
  claim: { receiptNumber?: string | null; feeStatus?: string; payoutStatus?: string };
  onOpen: (receiptNumber: string) => void;
}) {
  if (!claim.receiptNumber) return null;
  const refundDue = claim.feeStatus === "refund_due" || claim.payoutStatus === "refund_due";
  const refunded = claim.feeStatus === "refunded" || claim.payoutStatus === "refunded";
  return (
    <>
      <p className="sg-muted">
        Receipt {claim.receiptNumber}{" "}
        <button className="sg-btn-ghost" onClick={() => onOpen(claim.receiptNumber!)}>Open receipt</button>
      </p>
      {refundDue && !refunded && (
        <p className="sg-banner">Refund due. SaveGara records the booking-fee refund; sending the money back is manual until merchant refunds are connected.</p>
      )}
      {refunded && <p className="sg-banner">Booking fee refunded.</p>}
    </>
  );
}
