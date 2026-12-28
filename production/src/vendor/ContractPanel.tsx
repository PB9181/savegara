import { useState } from "react";
import {
  CONTRACT_DOWNLOADS, CONTRACT_FULL_CLAUSES, CONTRACT_ONE_PAGE,
  CONTRACT_SECTIONS, CONTRACT_SUMMARY_NP, CONTRACT_VERSION, CONTRACT_WHY_US,
} from "../shared/vendor-contract";
import { useText } from "../shared/SiteText";

export interface ContractAcceptance {
  signerName: string; acceptedAt: string; version: string; contentHash: string;
  acknowledgedAt?: string | null; acknowledgedByName?: string | null;
}

/** Contract in the portal: a short Why SaveGara summary, the full
 *  agreement, PDF downloads, and (when unsigned) tick-and-sign. Signed
 *  vendors keep view/download access with their acceptance record. */
export function ContractPanel({ acceptance, signer, setSigner, ticked, setTicked, showSignForm }: {
  acceptance?: ContractAcceptance | null;
  signer?: string; setSigner?: (v: string) => void;
  ticked?: boolean[]; setTicked?: (v: boolean[]) => void;
  showSignForm?: boolean;
}) {
  const t = useText();
  const [view, setView] = useState<"one" | "full">("one");
  return (
    <div className="pt-contract">
      <div className="pt-contract-head">
        <div>
          <h3>{t("vendor.whyTitle")}</h3>
          <p className="pt-muted">Vendor agreement v{CONTRACT_VERSION} · growth-first draft for Nepal lawyer review.</p>
        </div>
        {acceptance && <span className="pt-badge">Signed ✓</span>}
      </div>
      {acceptance && <p className="pt-contract-signed" role="status">
        Signed by {acceptance.signerName} ·{" "}
        {new Date(acceptance.acceptedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })} ·{" "}
        version {acceptance.version} · hash {acceptance.contentHash.slice(0, 12)}…
        {acceptance.acknowledgedAt
          ? <> · SaveGara acknowledged &amp; parked it {new Date(acceptance.acknowledgedAt)
              .toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</>
          : <> · SaveGara Admin will acknowledge and park the signed copy</>}</p>}
      <div className="pt-contract-toolbar">
        <div className="pt-contract-tabs" role="tablist" aria-label="Contract view">
          <button type="button" role="tab" aria-selected={view === "one"}
            className={view === "one" ? "active" : ""} onClick={() => setView("one")}>Summary</button>
          <button type="button" role="tab" aria-selected={view === "full"}
            className={view === "full" ? "active" : ""} onClick={() => setView("full")}>Full agreement</button>
        </div>
        <div className="pt-contract-downloads">
          <a href={CONTRACT_DOWNLOADS.onePagePdf} download>⬇ One-page PDF</a>
          <a href={CONTRACT_DOWNLOADS.summaryAndFullPdf} download>⬇ Full PDF</a>
          {acceptance && <a href="/api/v1/vendor/contract/signed-copy.pdf" download>
            ⬇ My signed copy PDF</a>}
        </div>
      </div>
      {view === "one" ? (
        <div>
          <ul className="pt-why-us">
            {CONTRACT_WHY_US.map(([title, body]) => (
              <li key={title}><span aria-hidden="true">✓</span><p><strong>{title}.</strong> {body}</p></li>
            ))}
          </ul>
          <p className="pt-contract-duty"><strong>Your part:</strong> truthful prices,
            honour accepted claims, and give every customer a bill.</p>
          <div className="pt-contract-money" aria-label="How money works">
            {CONTRACT_ONE_PAGE.money.map(([a, b, c]) => (
              <div key={a}><strong>{a}</strong><span>{b}</span><span>{c}</span></div>
            ))}
          </div>
          <details className="pt-contract-np">
            <summary>Saral bhasama (Roman Nepali)</summary>
            <p className="pt-muted">{CONTRACT_SUMMARY_NP}</p>
          </details>
          <p className="pt-muted pt-contract-note">Summary only — the full agreement controls.</p>
        </div>
      ) : (
        <div className="pt-contract-full">
          {CONTRACT_FULL_CLAUSES.map(([title, body]) => (
            <article key={title}><h4>{title}</h4><p className="pt-muted">{body}</p></article>
          ))}
          <p className="pt-muted">{CONTRACT_SUMMARY_NP}</p>
        </div>
      )}
      {showSignForm && ticked && setTicked && setSigner && (
        <div className="pt-contract-sign">
          <h4>Tick every section to sign</h4>
          {CONTRACT_SECTIONS.map((s, i) => (
            <label key={s} className="pt-check">
              <input type="checkbox" checked={ticked[i]}
                onChange={() => setTicked(ticked.map((v, j) => j === i ? !v : v))} />
              <span>{s}</span>
            </label>
          ))}
          <label>Signer name (authorised person)
            <input required value={signer ?? ""} onChange={(e) => setSigner(e.target.value)}
              placeholder="Full name" autoComplete="name" /></label>
          <p className="pt-muted">Signing records version, text hash, signer, date and device/session.</p>
        </div>
      )}
    </div>
  );
}
