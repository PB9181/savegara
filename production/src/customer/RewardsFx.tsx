import { useEffect, useRef, useState } from "react";

/** Real finger/mouse scratch card: canvas foil erased with pointer events
 *  (touch + mouse), prize underneath, auto-reveal past ~45% scratched. */
export function ScratchCard({ prizeLabel, onRevealed }: { prizeLabel: string; onRevealed?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const moves = useRef(0);
  const [revealed, setRevealed] = useState(false);
  const [pct, setPct] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(280, rect.width) * dpr;
    canvas.height = 180 * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    const w = canvas.width / dpr, h = 180;
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#5A4E96"); grad.addColorStop(0.55, "#443B78"); grad.addColorStop(1, "#B8AED8");
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.roundRect(0, 0, w, h, 18); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.16)";
    for (let i = 0; i < 40; i++) {
      ctx.beginPath();
      ctx.arc(Math.random() * w, Math.random() * h, 2 + Math.random() * 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.font = "800 30px system-ui, sans-serif";
    ctx.fillText("🎟️ Scratch & Win", w / 2, h / 2 - 8);
    ctx.font = "600 16px system-ui, sans-serif";
    ctx.fillText("Rub here with your finger 👆", w / 2, h / 2 + 24);
  }, []);

  function pos(e: React.PointerEvent) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top, rect };
  }
  function scratch(e: React.PointerEvent) {
    const canvas = canvasRef.current;
    if (!canvas || revealed) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { x, y, rect } = pos(e);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.lineWidth = 44;
    ctx.beginPath();
    if (last.current) { ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(x, y); }
    else { ctx.moveTo(x, y); ctx.lineTo(x + 0.1, y + 0.1); }
    ctx.stroke();
    ctx.restore();
    last.current = { x, y };
    moves.current++;
    if (moves.current % 6 === 0) {
      // Sample alpha to estimate scratched percentage.
      const sample = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let clear = 0, total = 0;
      for (let i = 3; i < sample.length; i += 4 * 37) { total++; if (sample[i] === 0) clear++; }
      const p = Math.round((clear / Math.max(1, total)) * 100);
      setPct(p);
      if (p >= 45) reveal();
      void rect;
    }
  }
  function reveal() {
    if (revealed) return;
    setRevealed(true); setPct(100);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    onRevealed?.();
  }
  return (
    <div className="sg-scratch-wrap">
      <div className={`sg-scratch-prize ${revealed ? "revealed" : ""}`} aria-live={revealed ? "polite" : "off"} aria-hidden={!revealed}>
        <span className="sg-scratch-emoji">🎉</span>
        <strong>{prizeLabel}</strong>
        <span>{revealed ? "Added to your Rewards ✓" : "Keep scratching…"}</span>
      </div>
      {!revealed && (
        <canvas ref={canvasRef} className="sg-scratch-canvas" aria-label="Scratch card — rub to reveal your prize"
          onPointerDown={(e) => { drawing.current = true; last.current = null; (e.target as HTMLElement).setPointerCapture(e.pointerId); scratch(e); }}
          onPointerMove={(e) => { if (drawing.current) scratch(e); }}
          onPointerUp={() => { drawing.current = false; last.current = null; }}
          onPointerCancel={() => { drawing.current = false; last.current = null; }} />
      )}
      <div className="sg-row" style={{ justifyContent: "space-between" }}>
        <span className="sg-muted">{revealed ? "Revealed 🎉" : `${pct}% scratched`}</span>
        {!revealed && <button className="sg-btn-ghost" onClick={reveal}>Reveal for me</button>}
      </div>
    </div>
  );
}

const WHEEL = [
  { label: "Entry ✓", color: "#5A4E96" }, { label: "Save", color: "#B8AED8" },
  { label: "Draw", color: "#332C5C" }, { label: "Entry ✓", color: "#443B78" },
  { label: "Save", color: "#7A6FB0" }, { label: "Draw", color: "#5A4E96" },
  { label: "Entry ✓", color: "#B8AED8" }, { label: "Save", color: "#5A4E96" },
];

/** Lucky-draw wheel: spins with easing and lands on an "Entry ✓" segment.
 *  Entry itself is recorded by the API before the spin; the wheel is the
 *  celebration, never a fake prize promise. */
export function LuckyWheel({ spinning, done }: { spinning: boolean; done: boolean }) {
  const [rotation, setRotation] = useState(0);
  useEffect(() => {
    if (spinning) setRotation((r) => r + 1440);
  }, [spinning]);
  const seg = 360 / WHEEL.length;
  return (
    <div className="sg-wheel-wrap" aria-label="Lucky draw wheel">
      <div className="sg-wheel-pointer">▼</div>
      <div className="sg-wheel" style={{
        transform: `rotate(${rotation}deg)`,
        transition: spinning ? "transform 3.6s cubic-bezier(.12,.8,.08,1)" : "none",
        background: `conic-gradient(${WHEEL.map((s, i) => `${s.color} ${i * seg}deg ${(i + 1) * seg}deg`).join(", ")})`,
      }}>
        {WHEEL.map((s, i) => (
          <span key={i} className="sg-wheel-label" style={{
            transform: `rotate(${i * seg + seg / 2}deg) translateY(-88px) rotate(90deg)`,
          }}>{s.label}</span>
        ))}
        <div className="sg-wheel-hub">{done ? "✓" : "🍀"}</div>
      </div>
      <p className="sg-muted">{spinning ? "Spinning…" : done ? "You're in the draw 🎉 Winner drawn by Nexus from real entries." : "Free entry — winner drawn from real entries, no fake prizes."}</p>
    </div>
  );
}

export function LandingInfo({ onVendor, onPlus, onCategory }: {
  onVendor: () => void; onPlus: () => void; onCategory: (slug: string) => void;
}) {
  const cats: [string, string, string][] = [
    ["dental", "🦷", "Dental"], ["health", "🩺", "Health checkups"], ["food", "🍽️", "Food & Drink"],
    ["spa", "💆", "Spa & Wellness"], ["stays", "🏨", "Stays"], ["education", "🎓", "Education"],
    ["groceries", "🛒", "Groceries"], ["recreation", "🎡", "Recreation"],
  ];
  const faqs: [string, string][] = [
    ["Do I need a subscription to claim deals?", "No. Normal deals are free with an account. SaveGara Plus only adds early access, member-only deals and member prices."],
    ["How does claiming work?", "Grab a deal, pick a slot if shown, get your code in Wallet, show it at the venue. Quantity and slot capacity drop in real time."],
    ["What if the vendor dishonours my deal?", "Open a Purchase Guarantee case from Wallet — Nexus refunds your token, rebooks you, or credits points."],
    ["How do payments work?", "Pay-at-venue deals: pay the vendor, no commission. Token/prepay deals: money passes through SaveGara first and the vendor is paid after redemption. Automatic eSewa/Khalti checkout comes after merchant approval; until then transaction IDs are verified by Nexus."],
    ["Can my business join?", "Yes — vendors run their own portal (offers, bookings, money, analytics). Nexus governs quality and exceptions. Listing is free; commission only where money passes through SaveGara."],
  ];
  return <>
    <section className="sg-panel sg-why">
      <h2>Why SaveGara</h2>
      <div className="sg-why-grid">
        <div><strong>🪑 Empty chairs, filled today</strong><p>Last-minute slots, quiet tables and unsold capacity — for less, in Kathmandu Valley first.</p></div>
        <div><strong>✓ Verified redemption</strong><p>Real claim codes, slot capacity and Purchase Guarantee. No fake discounts — price-proof attested by vendors.</p></div>
        <div><strong>🎟️ Plus show-&amp;-save</strong><p>Members claim early and show a rotating card code. Normal deals never need a subscription.</p></div>
      </div>
      <div className="sg-chip-rail">{cats.map(([slug, icon, label]) => (
        <button key={slug} className="sg-chip" onClick={() => onCategory(slug)}>{icon} {label}</button>))}</div>
    </section>
    <section className="sg-panel">
      <h2>For businesses</h2>
      <p>List deals free, run bookings from your own Vendor Portal, get paid after redemption on token/prepay deals — never chased for commission afterwards.</p>
      <div className="sg-row">
        <button className="sg-btn-primary" onClick={onVendor}>Join as Vendor</button>
        <button className="sg-btn-ghost" onClick={onPlus}>SaveGara Plus</button>
      </div>
    </section>
    <section className="sg-panel">
      <h2>Questions</h2>
      {faqs.map(([q, a]) => <details key={q} className="sg-faq"><summary>{q}</summary><p>{a}</p></details>)}
    </section>
  </>;
}
