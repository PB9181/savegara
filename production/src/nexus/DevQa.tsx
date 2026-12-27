import { useCallback, useEffect, useState } from "react";
import { api, patch } from "../shared/portal-api";

/** Owner-only Dev/QA: separate from business Nexus work (Silver's rule).
 *  Read-only health/launch checks, Coming Soon toggle, QA checklist,
 *  playbooks. No demo data is seeded into production from here. */
export function DevQa() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => {
    try { setData(await api<any>("/nexus/dev")); setError(""); }
    catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (error) return <section className="pt-card"><h2>Dev / QA</h2><p className="pt-error">{error}</p></section>;
  if (!data) return <section className="pt-card"><h2>Dev / QA</h2><p className="pt-muted">Loading checks…</p></section>;

  const toggleComingSoon = async () => {
    const next = !data.comingSoon;
    if (!window.confirm(next
      ? "Turn Coming Soon ON? Visitors see the gate and claims stop. Vendor/Nexus keep working, and you preview the real site while signed in to Nexus."
      : "Turn Coming Soon OFF? The site opens and customers can claim again.")) return;
    try {
      await patch("/nexus/dev", { comingSoon: next });
      setMsg(next ? "Coming Soon ON — visitors gated, claims paused." : "Coming Soon OFF — site open, claims live.");
      await load();
    } catch (e: any) { setMsg(e.message); }
  };
  const toggleQa = async (id: string, done: boolean) => {
    setData({ ...data, qa: data.qa.map((q: any) => q.id === id ? { ...q, done } : q) });
    try { await patch("/nexus/dev", { qa: { [id]: done } }); }
    catch (e: any) { setMsg(e.message); await load(); }
  };

  return <>
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    <section className="pt-card"><h2>Coming Soon</h2>
      <p>{data.comingSoon
        ? "🟠 ON — visitors see the Coming Soon gate, new claims are paused. Vendor Portal and Nexus work normally; signed-in Nexus previews the real site."
        : "🟢 OFF — site is open and customers can claim."}</p>
      <button className="pt-btn" onClick={toggleComingSoon}>
        {data.comingSoon ? "Turn Coming Soon OFF (open site)" : "Turn Coming Soon ON (gate visitors)"}
      </button>
    </section>
    <SiteText />
    <section className="pt-card"><h2>System checks</h2>
      {data.checks.map((ch: any) => (
        <p key={ch.id}>{ch.ok ? "✅" : "⚠️"} <strong>{ch.label}</strong> · <span className="pt-muted">{ch.detail}</span></p>
      ))}
      <p className="pt-muted">{data.note}</p>
    </section>
    <section className="pt-card"><h2>Launch gates (live counts)</h2>
      <p>Active vendors: <strong>{data.launch.activeVendors ?? "—"}</strong> ·
        Live deals: <strong>{data.launch.liveDeals ?? "—"}</strong> ·
        Customers: <strong>{data.launch.customers ?? "—"}</strong> ·
        Claims: <strong>{data.launch.claims ?? "—"}</strong> ·
        Redeemed: <strong>{data.launch.redeemed ?? "—"}</strong></p>
      <p className="pt-muted">{data.launch.gates}</p>
    </section>
    <section className="pt-card"><h2>QA checklist (phone test)</h2>
      {data.qa.map((q: any) => (
        <label key={q.id} style={{ display: "flex", gap: 8, alignItems: "flex-start", margin: "6px 0" }}>
          <input type="checkbox" checked={q.done} onChange={(e) => void toggleQa(q.id, e.target.checked)} />
          <span>{q.label}</span>
        </label>
      ))}
    </section>
    <section className="pt-card"><h2>Playbooks</h2>
      {data.playbooks.map((pb: string) => <p key={pb} className="pt-muted">• {pb}</p>)}
    </section>
  </>;
}

/** Owner-editable customer-facing copy (no code change needed). */
function SiteText() {
  const [text, setText] = useState("");
  const [def, setDef] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    api<any>("/nexus/settings").then((r) => {
      setText(r.nearbyHelpText ?? ""); setDef(r.nearbyHelpDefault ?? "");
    }).catch(() => {});
  }, []);
  const save = async (value: string) => {
    try {
      const r = await patch<any>("/nexus/settings", { nearbyHelpText: value });
      setText(r.nearbyHelpText ?? value);
      setMsg("Saved ✓ Customers see this under “Deals near you” on the homepage.");
    } catch (e: any) { setMsg(e.message); }
  };
  return (
    <section className="pt-card"><h2>Site text — Deals near you</h2>
      <p className="pt-muted">The short line under “📍 Deals near you” on the customer
        homepage. Keep it one line. Leave empty and save to restore the default.</p>
      <label>Nearby helper text
        <input value={text} maxLength={300} style={{ width: "100%" }}
          onChange={(e) => setText(e.target.value)} placeholder={def} />
      </label>
      <div className="pt-flex">
        <button className="pt-btn" onClick={() => void save(text)}>Save text</button>
        <button className="pt-btn-ghost" onClick={() => void save("")}>Restore default</button>
      </div>
      {def && <p className="pt-muted">Default: “{def}”</p>}
      {msg && <p className="pt-ok" role="status">{msg}</p>}
    </section>
  );
}
