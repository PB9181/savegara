import { useCallback, useEffect, useMemo, useState } from "react";
import { api, post } from "../shared/portal-api";
import { SITE_TEXT_DEFS, SITE_TEXT_DEFAULTS, fillTemplate } from "../shared/site-text";

/** Nexus → Settings → Site text: every app line, editable by admin.
 *  Defaults are built in; only changed lines are stored. Save = live on
 *  next app load, no Git/deploy. Reset one line or everything. */
export function SiteTextEditor() {
  const [draft, setDraft] = useState<Record<string, string>>({ ...SITE_TEXT_DEFAULTS });
  const [saved, setSaved] = useState<Record<string, string>>({ ...SITE_TEXT_DEFAULTS });
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("All");
  const [changedOnly, setChangedOnly] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api<any>("/nexus/site-texts");
      setDraft({ ...SITE_TEXT_DEFAULTS, ...r.texts });
      setSaved({ ...SITE_TEXT_DEFAULTS, ...r.texts });
      setLoaded(true);
    } catch (e: any) { setMsg(e.message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const groups = useMemo(
    () => ["All", ...new Set(SITE_TEXT_DEFS.map((d) => d.group))], []);
  const isChanged = (key: string) =>
    (draft[key] ?? "").trim() !== SITE_TEXT_DEFAULTS[key];
  const unsaved = SITE_TEXT_DEFS.filter((d) => draft[d.key] !== saved[d.key]).length;
  const changedCount = SITE_TEXT_DEFS.filter((d) => isChanged(d.key)).length;
  const visible = SITE_TEXT_DEFS.filter((d) => {
    if (group !== "All" && d.group !== group) return false;
    if (changedOnly && !isChanged(d.key)) return false;
    const q = search.trim().toLowerCase();
    return !q || d.label.toLowerCase().includes(q) || d.key.includes(q) ||
      (draft[d.key] ?? "").toLowerCase().includes(q) ||
      d.default.toLowerCase().includes(q);
  });

  const save = async () => {
    setBusy(true);
    try {
      const r = await api<any>("/nexus/site-texts", {
        method: "PUT", body: JSON.stringify({ texts: draft }) });
      setDraft({ ...SITE_TEXT_DEFAULTS, ...r.texts });
      setSaved({ ...SITE_TEXT_DEFAULTS, ...r.texts });
      setMsg(r.message ?? "Saved ✓");
    } catch (e: any) { setMsg(e.message); }
    setBusy(false);
  };
  const resetOne = (key: string) =>
    setDraft((d) => ({ ...d, [key]: SITE_TEXT_DEFAULTS[key] }));
  const resetAll = async () => {
    if (!window.confirm("Reset ALL site text to the built-in defaults? Your custom wording will be removed."))
      return;
    setBusy(true);
    try {
      const r = await post<any>("/nexus/site-texts/reset", {});
      setDraft({ ...SITE_TEXT_DEFAULTS, ...r.texts });
      setSaved({ ...SITE_TEXT_DEFAULTS, ...r.texts });
      setMsg(r.message ?? "Reset ✓");
    } catch (e: any) { setMsg(e.message); }
    setBusy(false);
  };

  const preview = (key: string, vars?: Record<string, string | number>) =>
    fillTemplate(draft[key] ?? SITE_TEXT_DEFAULTS[key] ?? "", vars ?? {});

  return (
    <section className="pt-card" aria-label="Site text editor">
      <h2>Site text — your words everywhere</h2>
      <p className="pt-muted">
        Customer app, Vendor Portal and Nexus Admin lines. Search “Nexus account”
        for Settings → My account text. Edit, preview, Save — live on next load.
        Empty/reset brings back the built-in default. Keep {"{count}"}-style
        placeholders; the app fills them in. {changedCount} line(s) customised
        {unsaved ? ` · ${unsaved} unsaved change(s)` : ""}.
      </p>
      {msg && <p className="pt-ok" role="status">{msg}</p>}
      {!loaded && <p className="pt-muted">Loading site text…</p>}

      <div className="pt-flex" style={{ justifyContent: "flex-start" }}>
        <input aria-label="Search site text" placeholder="Search text, label or key…"
          value={search} onChange={(e) => setSearch(e.target.value)}
          style={{ flex: "1 1 220px" }} />
        <select aria-label="Site text group" value={group}
          onChange={(e) => setGroup(e.target.value)}>
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={changedOnly}
            onChange={(e) => setChangedOnly(e.target.checked)} />
          Changed only
        </label>
        <button className="pt-btn" disabled={busy || !unsaved} onClick={() => void save()}>
          {busy ? "Saving…" : `Save site text${unsaved ? ` (${unsaved})` : ""}`}
        </button>
        <button className="pt-btn-ghost" disabled={busy} onClick={() => void resetAll()}>
          Reset all to defaults
        </button>
      </div>

      <div aria-label="Site text preview" style={{
        border: "1px solid var(--sg-border)", borderRadius: 16, padding: 16,
        margin: "14px 0", background: "#F5F3FA" }}>
        <small className="pt-muted">Preview (unsaved edits included)</small>
        <p style={{ margin: "6px 0" }}>{preview("header.utilityLeft")}</p>
        <h3 style={{ margin: "4px 0" }}>{preview("hero.title")}</h3>
        <p style={{ margin: "4px 0" }}>{preview("hero.punch")}</p>
        <p style={{ margin: "4px 0" }}>
          <strong>{preview("nav.home")}</strong> · {preview("nav.deals")} ·{" "}
          {preview("nav.rewards")} · {preview("nav.myDeals")} ·{" "}
          <strong>{preview("deal.grab")}</strong>
        </p>
        <p style={{ margin: "4px 0" }}>{preview("nearby.title")} — {preview("nearby.help")}</p>
        <p style={{ margin: "4px 0" }}>💬 {preview("chat.title")}: {preview("chat.greeting")}</p>
        <p style={{ margin: "4px 0" }} className="pt-muted">
          {preview("footer.base", { year: new Date().getFullYear() })} · {preview("footer.slogan")}
        </p>
      </div>

      <p className="pt-muted">{visible.length} line(s) shown</p>
      {visible.map((d) => (
        <div key={d.key} style={{
          display: "grid", gap: 4, padding: "10px 0",
          borderTop: "1px solid var(--sg-border)" }}>
          <label htmlFor={`site-text-${d.key}`}>
            <strong>{d.label}</strong>{" "}
            <span className="pt-muted">{d.group} · {d.key}</span>
            {isChanged(d.key) && <span className="pt-badge"> your text</span>}
          </label>
          {d.multiline || (draft[d.key] ?? "").length > 90
            ? <textarea id={`site-text-${d.key}`} rows={2} maxLength={1000}
                value={draft[d.key] ?? ""}
                onChange={(e) => setDraft((s) => ({ ...s, [d.key]: e.target.value }))} />
            : <input id={`site-text-${d.key}`} maxLength={1000}
                value={draft[d.key] ?? ""}
                onChange={(e) => setDraft((s) => ({ ...s, [d.key]: e.target.value }))} />}
          <div className="pt-flex" style={{ justifyContent: "flex-start" }}>
            <span className="pt-muted">Default: “{d.default}”</span>
            {isChanged(d.key) && (
              <button className="pt-btn-ghost" onClick={() => resetOne(d.key)}>
                Reset this line
              </button>)}
          </div>
        </div>
      ))}
      {visible.length === 0 &&
        <p className="pt-muted">No lines match — clear search or the Changed-only tick.</p>}
      <div className="pt-flex" style={{ justifyContent: "flex-start", marginTop: 12 }}>
        <button className="pt-btn" disabled={busy || !unsaved} onClick={() => void save()}>
          {busy ? "Saving…" : `Save site text${unsaved ? ` (${unsaved})` : ""}`}
        </button>
      </div>
    </section>
  );
}
