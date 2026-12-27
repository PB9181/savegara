import { useCallback, useEffect, useState } from "react";

/** Private in-app claim chat. Works for customer + vendor sessions;
 *  phone numbers are never shown to either side. */
export function ClaimMessages({ claimId, apiBase = "/api/v1" }: { claimId: string; apiBase?: string }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<any[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const r = await fetch(`${apiBase}/claims/${claimId}/messages`, { credentials: "include", headers: { accept: "application/json" } });
      const d: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message ?? "Could not load messages");
      setMessages(d.messages ?? []); setError("");
    } catch (e: any) { setError(e.message); }
  }, [claimId, apiBase]);
  useEffect(() => { if (open) void load(); }, [open, load]);
  async function send() {
    if (!text.trim()) return;
    try {
      const r = await fetch(`${apiBase}/claims/${claimId}/messages`, {
        method: "POST", credentials: "include",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ body: text.trim() }),
      });
      const d: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message ?? "Could not send");
      setText(""); await load();
    } catch (e: any) { setError(e.message); }
  }
  return <div style={{ marginTop: 10 }}>
    <button type="button" className="pt-btn-ghost sg-btn-ghost" onClick={() => setOpen((v) => !v)}>
      {open ? "Hide messages" : "💬 Message"}
    </button>
    {open && <div style={{ marginTop: 8, textAlign: "left" }}>
      {error && <p role="alert" style={{ color: "#b42318" }}>{error}</p>}
      {messages.length ? messages.map((m) => (
        <p key={m.id} style={{ margin: "6px 0" }}>
          <strong>{m.senderName}:</strong> {m.body}{" "}
          <span style={{ color: "#655E6B", fontSize: 12 }}>{new Date(m.createdAt).toLocaleString()}</span>
        </p>)) : <p style={{ color: "#655E6B" }}>No messages yet. Numbers stay private.</p>}
      <div style={{ display: "flex", gap: 8 }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message…"
          onKeyDown={(e) => { if (e.key === "Enter") void send(); }} style={{ flex: 1 }} />
        <button type="button" onClick={() => void send()}>Send</button>
      </div>
    </div>}
  </div>;
}
