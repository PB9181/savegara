import { useState } from "react";
import {
  CONTRACT_DOWNLOADS, CONTRACT_FULL_CLAUSES, CONTRACT_ONE_PAGE,
  CONTRACT_SECTIONS, CONTRACT_SUMMARY_NP, CONTRACT_VERSION,
} from "../shared/vendor-contract";

export interface ContractAcceptance {
  signerName: string; acceptedAt: string; version: string; contentHash: string;
}

/** Both contract forms in the portal: one-page summary + full agreement,
 *  PDF downloads, and (when unsigned) tick-and-sign. Signed vendors keep
 *  view/download access with their acceptance record. */
export function ContractPanel({ acceptance, signer, setSigner, ticked, setTicked, showSignForm }: {
  acceptance?: ContractAcceptance | null;
  signer?: string; setSigner?: (v: string) => void;
  ticked?: boolean[]; setTicked?: (v: boolean[]) => void;
  showSignForm?: boolean;
}) {
  const [view, setView] = useState<"one" | "full">("one");
  return (
    <div>
      <h3>Vendor contract v{CONTRACT_VERSION} — sign digitally</h3>
      <p className="pt-muted">Growth-first draft for Nepal lawyer review. No fee, no binding
        period, no exclusivity. Read the one-page summary or the full agreement, download
        either PDF, then tick and sign.</p>
      {acceptance && <p className="pt-ok" role="status">Signed ✓ by {acceptance.signerName} ·{" "}
        {new Date(acceptance.acceptedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })} ·{" "}
        version {acceptance.version} · hash {acceptance.contentHash.slice(0, 12)}…</p>}
      <div className="pt-flex" role="tablist" aria-label="Contract view">
        <button type="button" className={`pt-tab ${view === "one" ? "active" : ""}`} onClick={() => setView("one")}>One-page summary</button>
        <button type="button" className={`pt-tab ${view === "full" ? "active" : ""}`} onClick={() => setView("full")}>Full agreement</button>
      </div>
      <p className="pt-flex">
        <a className="pt-btn-ghost" href={CONTRACT_DOWNLOADS.onePagePdf} download>⬇ One-page PDF</a>
        <a className="pt-btn-ghost" href={CONTRACT_DOWNLOADS.summaryAndFullPdf} download>⬇ Summary + full PDF</a>
      </p>
      {view === "one" ? (
        <div>
          <div className="pt-grid">
            {CONTRACT_ONE_PAGE.promises.map(([title, body]) => (
              <div className="pt-kpi" key={title}><b>{title}</b><span>{body}</span></div>
            ))}
          </div>
          <div className="pt-row">
            <div><h4>SaveGara promises</h4><ul>{CONTRACT_ONE_PAGE.saveGaraPromises.map((x) => <li key={x}>{x}</li>)}</ul></div>
            <div><h4>Vendor promises</h4><ul>{CONTRACT_ONE_PAGE.vendorPromises.map((x) => <li key={x}>{x}</li>)}</ul></div>
          </div>
          <table className="pt-table"><thead><tr><th>Money</th><th>Who pays</th><th>Commission</th></tr></thead>
            <tbody>{CONTRACT_ONE_PAGE.money.map(([a, b, c]) => <tr key={a}><td>{a}</td><td>{b}</td><td>{c}</td></tr>)}</tbody></table>
          <p className="pt-muted">{CONTRACT_SUMMARY_NP}</p>
          <p className="pt-muted">Summary only — the full agreement controls.</p>
        </div>
      ) : (
        <div>
          {CONTRACT_FULL_CLAUSES.map(([title, body]) => (
            <article key={title}><h4>{title}</h4><p className="pt-muted">{body}</p></article>
          ))}
          <p className="pt-muted">{CONTRACT_SUMMARY_NP}</p>
        </div>
      )}
      {showSignForm && ticked && setTicked && setSigner && (
        <>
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
        </>
      )}
    </div>
  );
}
