import { useCallback, useEffect, useState } from "react";
import { api, post, patch, uploadOfferPhoto, npr, toPaisa, when, type VendorMe, type Offer, type Order, type Notification } from "../shared/portal-api";
import { CATEGORIES } from "../shared/api";
import { Analytics, BusinessExtras, DeliverySettings } from "./Extras";
import { PortalChangePassword, PortalResetRedeem, PortalResetRequest } from "../shared/PasswordForms";
import { CONTRACT_SECTIONS, CONTRACT_VERSION } from "../shared/vendor-contract";
import { ContractPanel } from "./ContractPanel";
import { ClaimMessages } from "../shared/ClaimMessages";
import { QrCode, downloadPoster } from "../shared/QrCode";
import { Copywriter, PriceProof, BusinessDetails } from "./Batch2";

type Tab = "today" | "offers" | "sales" | "money" | "business";

export default function App() {
  const [me, setMe] = useState<VendorMe | null>(null);
  const [checked, setChecked] = useState(false);
  const [tab, setTab] = useState<Tab>("today");
  const loadMe = useCallback(async () => {
    try { setMe(await api<VendorMe>("/vendor/me")); } catch { setMe(null); } finally { setChecked(true); }
  }, []);
  useEffect(() => { loadMe(); }, [loadMe]);

  if (!checked) return <main className="pt-shell"><p className="pt-muted">Loading Vendor Portal…</p></main>;
  if (!me) return <Auth onDone={loadMe} />;

  return (
    <main className="pt-shell">
      <header className="pt-header">
        <a className="pt-logo" href="/"><span className="pt-logo-mark">S</span> SaveGara Vendor Portal</a>
        <div className="pt-flex">
          <span className={`pt-badge ${me.vendor.status === "active" ? "" : "warn"}`}>{me.vendor.businessName} · {me.vendor.status.replace("_", " ")}</span>
          <button className="pt-btn-ghost" onClick={async () => { await post("/auth/logout", {}).catch(() => {}); setMe(null); }}>Sign out</button>
        </div>
      </header>
      {me.vendor.status !== "active" && <p className="pt-alert" role="status">Pending Nexus approval — you can prepare offers now; they go live after approval. Contract {me.vendor.contractSigned ? "signed ✓" : "not signed yet"}.</p>}
      {me.vendor.status === "active" && !me.vendor.contractSigned && <p className="pt-alert" role="status">New vendor agreement v{CONTRACT_VERSION} — no fee, no binding period, no exclusivity. Please review and accept it in the Business tab.</p>}
      <nav className="pt-tabs" aria-label="Vendor Portal">
        {(["today", "offers", "sales", "money", "business"] as Tab[]).map((t) => (
          <button key={t} className={`pt-tab ${tab === t ? "active" : ""}`} onClick={() => setTab(t)}>
            {{ today: "Today bookings", offers: "Offers", sales: "Sales", money: "Money", business: "Business" }[t]}
          </button>
        ))}
      </nav>
      {tab === "today" && <Today />}
      {tab === "offers" && <Offers />}
      {tab === "sales" && <Analytics />}
      {tab === "money" && <Money />}
      {tab === "business" && <div className="pt-business">
        <p className="pt-muted pt-business-intro">Essentials first. Open a section only when you need it.</p>
        <Business me={me} reload={loadMe} />
        <details className="pt-collapse"><summary>Hours, payout, documents & exports</summary><BusinessDetails me={me} reload={loadMe} /></details>
        <details className="pt-collapse"><summary>Password</summary><PortalChangePassword /></details>
        <details className="pt-collapse"><summary>Delivery</summary><DeliverySettings /></details>
        <details className="pt-collapse"><summary>Branches, staff, API, reviews & cashback</summary><BusinessExtras /></details>
      </div>}
    </main>
  );
}

function Auth({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [notice, setNotice] = useState("");
  const [f, setF] = useState({ businessName: "", ownerName: "", email: "", mobile: "", password: "", category: "spa", area: "", signerName: "" });
  const [ticked, setTicked] = useState<boolean[]>(CONTRACT_SECTIONS.map(() => false));
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      if (mode === "login") await post("/vendor/auth/login", { email: f.email, password: f.password });
      else {
        if (!ticked.every(Boolean)) throw new Error("Tick all contract sections to register.");
        await post("/vendor/auth/signup", { ...f, city: "Kathmandu Valley", contractAccepted: true });
      }
      onDone();
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <main className="pt-shell"><div className="pt-auth">
      <header className="pt-header"><a className="pt-logo" href="/"><span className="pt-logo-mark">S</span> SaveGara Vendor Portal</a></header>
      <section className="pt-card">
        <h1>{mode === "login" ? "Vendor login" : mode === "register" ? "Join as a vendor" : "Forgot vendor password"}</h1>
        <p className="pt-muted">Join free. No lock-in. Sell anywhere.</p>
        {notice && <p className="pt-ok" role="status">{notice}</p>}
        {error && <p className="pt-error" role="alert">{error}</p>}
        {mode === "forgot" && <>
          <PortalResetRequest kind="vendor" />
          <PortalResetRedeem kind="vendor" onDone={(identifier) => {
            setF({ ...f, email: identifier, password: "" });
            setMode("login");
            setNotice("Password reset ✓ Sign in with your new password.");
          }} />
        </>}
        {mode !== "forgot" && <form className="pt-form" onSubmit={submit}>
          {mode === "register" && <>
            <label>Business name<input required value={f.businessName} onChange={set("businessName")} placeholder="Thamel Spa and Sauna" /></label>
            <div className="pt-row">
              <label>Owner name<input required value={f.ownerName} onChange={set("ownerName")} /></label>
              <label>Mobile (98… or +46…)<input required value={f.mobile} onChange={set("mobile")} /></label>
            </div>
            <div className="pt-row">
              <label>Category<select value={f.category} onChange={set("category")}>{CATEGORIES.filter((c) => c.slug !== "all").map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}</select></label>
              <label>Area<input value={f.area} onChange={set("area")} placeholder="Thamel" /></label>
            </div>
          </>}
          <label>Email<input required type="email" autoComplete="username" value={f.email} onChange={set("email")} /></label>
          <label>Password<input required type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={f.password} onChange={set("password")} /></label>
          {mode === "register" && <ContractPanel showSignForm ticked={ticked} setTicked={setTicked}
            signer={f.signerName} setSigner={(v) => setF({ ...f, signerName: v })} />}
          <button className="pt-btn" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create vendor account"}</button>
        </form>}
        <p><button className="pt-btn-ghost" onClick={() => setMode(mode === "login" ? "register" : "login")}>
          {mode === "login" ? "New vendor? Join SaveGara" : "Already registered? Sign in"}</button>
        {mode === "login" && <button className="pt-btn-ghost" onClick={() => setMode("forgot")}>
          Forgot password?</button>}</p>
      </section>
    </div></main>
  );
}

function useLoad<T>(path: string, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null); const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try { setData(await api<T>(path)); setError(""); } catch (e: any) { setError(e.message); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload };
}

function Today() {
  const orders = useLoad<{ orders: Order[] }>("/vendor/orders");
  const notes = useLoad<{ notifications: Notification[]; unread: number; importantUnread?: number; infoUnread?: number }>("/notifications");
  const [noteError, setNoteError] = useState("");
  async function dismissNote(id: string) {
    setNoteError("");
    try { await post(`/notifications/${id}/dismiss`, {}); notes.reload(); }
    catch (e: any) { setNoteError(e.message); }
  }
  const [code, setCode] = useState(""); const [msg, setMsg] = useState(""); const [error, setError] = useState("");
  async function redeem(e: React.FormEvent) {
    e.preventDefault(); setMsg(""); setError("");
    try {
      const r = await post<any>("/vendor/orders/redeem", { claimCode: code.trim() });
      setMsg(`Redeemed ✓ ${r.claim.claimCode} — payout ${r.claim.payoutStatus}.`); setCode("");
      orders.reload(); notes.reload();
    } catch (err: any) { setError(err.message); }
  }
  const list = orders.data?.orders ?? [];
  const today = list.filter((o) => new Date(o.createdAt).toDateString() === new Date().toDateString());
  return <>
    <section className="pt-card"><h2>Redeem customer code</h2>
      <p className="pt-muted">Customer shows their Wallet code at the counter. Redeeming releases held token/prepay money to you.</p>
      {msg && <p className="pt-ok">{msg}</p>}{error && <p className="pt-error" role="alert">{error}</p>}
      <form className="pt-form" onSubmit={redeem}>
        <label>Claim code<input required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="SG-XXXXXX" /></label>
        <button className="pt-btn-accent">Verify &amp; redeem</button>
      </form>
    </section>
    <section className="pt-card"><h2>Today bookings ({today.length})</h2>
      {orders.error && <p className="pt-error">{orders.error}</p>}
      {!list.length ? <p className="pt-empty">No bookings yet. When a customer claims, you get an in-app notification here in real time — customer, deal, code and balance due.</p> :
        <div className="pt-list">{list.map((o) => (
          <article className="pt-item" key={o.id}><div className="pt-flex"><strong>{o.dealTitle}</strong><span className={`pt-badge ${o.status === "redeemed" ? "" : "warn"}`}>{o.status}</span></div>
            <p className="pt-muted">{o.customerName} · party {o.partySize} · code {o.claimCode} · {when(o.createdAt)}{o.slot ? ` · slot ${o.slot.date} ${o.slot.startsAt}` : ""}<br />
            {o.paymentMode.replaceAll("_", " ")} · balance due {npr(o.balanceDuePaisa)} · payout {o.payoutStatus}</p>
            {o.status === "pending_acceptance" && <div className="pt-flex">
              <button className="pt-btn" onClick={async () => { try { await post(`/vendor/orders/${o.id}/accept`, {}); setMsg("Booking accepted ✓ customer entitled"); orders.reload(); } catch (e: any) { setError(e.message); } }}>Accept booking</button>
              <button className="pt-btn-ghost" onClick={async () => {
                const reason = window.prompt("Reason for declining (customer sees this):");
                if (!reason) return;
                try { await post(`/vendor/orders/${o.id}/decline`, { reason }); setMsg("Booking declined — quantity/slot restored"); orders.reload(); }
                catch (e: any) { setError(e.message); }
              }}>Decline</button>
            </div>}
            <ClaimMessages claimId={o.id} />
            {(o as any).delivery && <p className="pt-muted">🛵 {(o as any).delivery.address} · {(o as any).delivery.partner.replaceAll("_", " ")} · fee {npr((o as any).delivery.feePaisa)} · {(o as any).delivery.status}{" "}
              {["accepted", "dispatched", "delivered"].map((st) => <button key={st} className="pt-btn-ghost" onClick={async () => { await patch(`/vendor/orders/${o.id}/delivery`, { status: st }); orders.reload(); }}>{st}</button>)}</p>}
          </article>
        ))}</div>}
    </section>
    {(() => {
      const all = notes.data?.notifications ?? [];
      const important = all.filter((n) => n.category !== "info");
      const info = all.filter((n) => n.category === "info");
      const importantUnread = notes.data?.importantUnread ?? important.filter((n) => !n.read).length;
      return <details className="pt-card pt-notifications" open={importantUnread > 0}>
        <summary><span>Notifications{importantUnread ? ` (${importantUnread} important unread)` : ""}</span>
          <span className="pt-muted">Sales & refunds stay here</span></summary>
        <div className="pt-notifications-body">
          {noteError && <p className="pt-error" role="alert">{noteError}</p>}
          {important.length ? <div className="pt-list">{important.slice(0,20).map((n) => (
            <article className={`pt-note important${n.read ? "" : " unread"}`} key={n.id}>
              <span className="pt-note-icon" aria-hidden="true">{n.kind.includes("payout") || n.kind.includes("refund") ? "💰" : n.kind.includes("message") ? "💬" : "🛎️"}</span>
              <div><strong>{n.title}</strong><p className="pt-muted">{n.body} · {when(n.createdAt)}</p></div>
            </article>))}
          </div> : <p className="pt-empty">No sales, refund or booking notifications yet.</p>}
          {!!info.length && <div className="pt-note-info">
            <p className="pt-note-info-head">Information <span>auto-removed after 7 days</span></p>
            <div className="pt-list">{info.slice(0,20).map((n) => (
              <article className="pt-note info" key={n.id}>
                <span className="pt-note-icon" aria-hidden="true">ℹ️</span>
                <div><strong>{n.title}</strong><p className="pt-muted">{n.body} · {when(n.createdAt)}</p></div>
                <button type="button" className="pt-note-dismiss" aria-label={`Dismiss: ${n.title}`}
                  title="Dismiss" onClick={() => dismissNote(n.id)}>×</button>
              </article>))}
            </div>
          </div>}
        </div>
      </details>;
    })()}
  </>;
}

const emptyOffer = { title: "", categorySlug: "spa", description: "", normal: "", deal: "", quantity: "20", paymentMode: "token", token: "500", terms: "", redemption: "", expires: "", photoUrl: "", photoUrls: "", videoUrl: "", deliveryMode: "visit", deliveryAreas: "", memberPrice: "", plusOnly: false, earlyMins: "0", peakPrice: "", offPeakPrice: "", bookable: false, acceptRequired: false, extraCategories: "", dealType: "discount" };

type PendingPhoto = { file: File; preview: string; cover: boolean };

async function shrinkPhoto(file: File): Promise<File> {
  if (file.size <= 5 * 1024 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
    if (blob && blob.size <= 5 * 1024 * 1024)
      return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch { /* fall through to honest error */ }
  throw new Error(`"${file.name}" is over 5 MB and could not be shrunk — choose a smaller photo.`);
}

function Offers() {
  const offers = useLoad<{ offers: Offer[] }>("/vendor/offers");
  const [f, setF] = useState(emptyOffer); const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState(""); const [msg, setMsg] = useState("");
  const [gallery, setGallery] = useState<string[]>([]);
  const [pending, setPending] = useState<PendingPhoto[]>([]);
  const [photoUrlInput, setPhotoUrlInput] = useState("");
  const [busy, setBusy] = useState(false);
  const totalPhotos = gallery.length + pending.length;
  function clearPending() { pending.forEach((x) => URL.revokeObjectURL(x.preview)); setPending([]); }
  async function pickPhotos(files: FileList | null) {
    setError("");
    const list = files ? [...files] : [];
    if (!list.length) return;
    if (totalPhotos + list.length > 8) {
      setError(`Gallery holds max 8 photos — you have ${totalPhotos}. Remove one first.`); return;
    }
    const next: PendingPhoto[] = [];
    for (const file of list) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        setError(`"${file.name}" is not JPEG, PNG or WebP (HEIC photos: convert/screenshot first).`); return;
      }
      try { const ready = await shrinkPhoto(file);
        next.push({ file: ready, preview: URL.createObjectURL(ready), cover: false });
      } catch (err: any) { setError(err.message); return; }
    }
    if (!gallery.length && !pending.length && next[0]) next[0].cover = true;
    setPending([...pending, ...next]);
  }
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  function edit(o: Offer, note = "") {
    clearPending(); setPhotoUrlInput("");
    setEditing(o.id);
    setGallery([...((o as any).photoUrls ?? [])]);
    setF({ title: o.title, categorySlug: o.category || "spa", description: o.description ?? "",
      normal: String(o.normalPricePaisa / 100), deal: String(o.dealPricePaisa / 100),
      quantity: String(o.quantityTotal), paymentMode: o.paymentMode, token: "500",
      terms: o.terms ?? "", redemption: o.redemptionMethod ?? "", expires: o.expiresAt?.slice(0, 16) ?? "", photoUrl: "", photoUrls: "", videoUrl: (o as any).videoUrl ?? "", deliveryMode: (o as any).deliveryMode ?? "visit", deliveryAreas: (o as any).delivery?.areas ?? "", memberPrice: o.memberPricePaisa ? String(o.memberPricePaisa / 100) : "", plusOnly: !!(o as any).plusOnly, earlyMins: "0", peakPrice: "", offPeakPrice: "", bookable: !!o.bookable, acceptRequired: !!o.acceptRequired, extraCategories: ((o as any).categories ?? []).filter((x: string) => x !== o.category).join(", "), dealType: (o as any).dealType ?? "discount" });
    if (note) setMsg(note);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function resetEditor() {
    clearPending(); setGallery([]); setPhotoUrlInput("");
    setEditing(null); setF(emptyOffer); setError(""); setMsg("");
  }
  async function duplicate(o: Offer) {
    setError(""); setMsg("");
    try {
      const r = await post<any>(`/vendor/offers/${o.id}/duplicate`, { copySlots: true });
      await offers.reload();
      edit(r.offer, `Copy created as paused draft (${r.slotsCopied} future slot(s) copied). Change title/photos below, then Save & go live.`);
    } catch (err: any) { setError(err.message); }
  }
  async function save(publish: boolean) {
    setError(""); setMsg("");
    if (f.title.trim().length < 3) { setError("Title needs at least 3 characters."); return; }
    if (!(parseFloat(f.deal) > 0) || !(parseFloat(f.normal) > parseFloat(f.deal))) {
      setError("Deal price must be below normal price."); return;
    }
    const body = { title: f.title, categorySlug: f.categorySlug,
      categorySlugs: [f.categorySlug, ...f.extraCategories.split(",").map((x) => x.trim()).filter(Boolean)],
      dealType: f.dealType, description: f.description || undefined,
      normalPricePaisa: toPaisa(f.normal), dealPricePaisa: toPaisa(f.deal),
      quantityTotal: parseInt(f.quantity) || 0, paymentMode: f.paymentMode,
      tokenAmountPaisa: f.paymentMode === "token" ? toPaisa(f.token) : undefined,
      termsInclusions: f.terms, redemptionMethod: f.redemption,
      expiresAt: f.expires ? new Date(f.expires).toISOString() : undefined,
      videoUrl: f.videoUrl.trim(), publish,
      deliveryMode: f.deliveryMode, deliveryAreas: f.deliveryAreas || undefined,
      memberPricePaisa: f.memberPrice ? toPaisa(f.memberPrice) : undefined, plusMemberOnly: f.plusOnly,
      plusEarlyAccessMinutes: parseInt(f.earlyMins) || 0,
      peakPricePaisa: f.peakPrice ? toPaisa(f.peakPrice) : undefined,
      offPeakPricePaisa: f.offPeakPrice ? toPaisa(f.offPeakPrice) : undefined,
      bookable: f.bookable, acceptRequired: f.acceptRequired };
    setBusy(true);
    try {
      let offerId = editing;
      const uploaded: { url: string; cover: boolean }[] = [];
      if (offerId) {
        for (const item of pending) {
          const up = await uploadOfferPhoto(offerId, item.file, item.cover ? "front" : undefined);
          uploaded.push({ url: up.photoUrl, cover: item.cover });
        }
      }
      const finalGallery = [
        ...uploaded.filter((u) => u.cover).map((u) => u.url),
        ...gallery,
        ...uploaded.filter((u) => !u.cover).map((u) => u.url),
      ].slice(0, 8);
      let r: any;
      if (offerId) {
        r = await patch<any>(`/vendor/offers/${offerId}`, { ...body, photoUrls: finalGallery });
      } else {
        r = await post<any>("/vendor/offers", { ...body, photoUrls: gallery });
        offerId = r.offer.id;
        for (const item of pending) {
          const up = await uploadOfferPhoto(offerId!, item.file, item.cover ? "front" : undefined);
          uploaded.push({ url: up.photoUrl, cover: item.cover });
        }
        if (uploaded.length) {
          const ordered = [...uploaded.filter((u) => u.cover).map((u) => u.url),
            ...gallery, ...uploaded.filter((u) => !u.cover).map((u) => u.url)].slice(0, 8);
          r = await patch<any>(`/vendor/offers/${offerId}`, { photoUrls: ordered, publish });
        }
      }
      const photoNote = uploaded.length ? ` ${uploaded.length} photo(s) uploaded ✓` : "";
      const note = `Saved ✓ — "${r.offer.title ?? f.title}" is ${r.offer.status}` +
        `${r.offer.pausedReason ? `: ${r.offer.pausedReason}` : ""}.${photoNote}`;
      await offers.reload();
      if (r.offer.id && r.offer.title) edit(r.offer, note);
      else { setMsg(note); resetEditor(); setMsg(note); }
    } catch (err: any) {
      setError(`Not saved: ${err.message}`);
      offers.reload();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally { setBusy(false); }
  }
  return <>
    <section className="pt-card pt-offer-editor"><h2>{editing ? "Edit offer" : "Create offer"}</h2>
      <p className="pt-muted">Essentials first. Terms/inclusions and redemption method are required to go live — a paused offer always says why.</p>
      {msg && <p className="pt-ok">{msg}</p>}{error && <p className="pt-error" role="alert">{error}</p>}
      <form className="pt-form" onSubmit={(e) => e.preventDefault()}>
        <label>Title<input required value={f.title} onChange={set("title")} placeholder="Post-trekking massage in Thamel" /></label>
        <Copywriter form={f} apply={(v) => setF({ ...f, title: v.title, description: v.description, terms: v.terms, redemption: v.redemption })} />
        <div className="pt-row">
          <label>Main category<select value={f.categorySlug} onChange={set("categorySlug")}>{CATEGORIES.filter((c) => c.slug !== "all").map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}</select></label>
          <label>Deal type<select value={f.dealType} onChange={set("dealType")}>
            <option value="discount">Discount</option><option value="flash_sale">⚡ Flash sale</option>
            <option value="last_minute">Last-minute</option><option value="coupon">Coupon</option>
            <option value="bundle">Bundle</option></select></label>
          <label>Quantity total<input required type="number" min="1" value={f.quantity} onChange={set("quantity")} /></label>
        </div>
        <label>Also list in categories (slugs, comma separated — e.g. beauty, lifestyle)
          <input value={f.extraCategories} onChange={set("extraCategories")} placeholder="beauty, lifestyle" /></label>
        <div className="pt-row">
          <label>Normal price (NPR)<input required type="number" min="1" value={f.normal} onChange={set("normal")} /></label>
          <label>Deal price (NPR)<input required type="number" min="1" value={f.deal} onChange={set("deal")} /></label>
        </div>
        <div className="pt-row">
          <label>Payment mode<select value={f.paymentMode} onChange={set("paymentMode")}>
            <option value="pay_at_venue">Pay at venue — no commission</option>
            <option value="token">Token via SaveGara</option>
            <option value="full_prepay">Full prepay via SaveGara</option></select></label>
          {f.paymentMode === "token" && <label>Token amount (NPR)<input type="number" min="1" value={f.token} onChange={set("token")} /></label>}
        </div>
        <div className="pt-gallery-box">
          <strong>Offer photos <span className="pt-muted">({totalPhotos}/8 — first photo is the cover customers see)</span></strong>
          {totalPhotos === 0 && <p className="pt-muted">No photos yet. Add up to 8 — tap ★ Make cover on the best one.</p>}
          <div className="pt-gallery">
            {gallery.map((url, i) => (
              <figure key={url + i} className={i === 0 ? "is-cover" : ""}>
                <img src={url} alt={`Offer photo ${i + 1}`} />
                {i === 0 && <span className="pt-gallery-cover">★ Cover</span>}
                <figcaption>
                  {i > 0 && <button type="button" onClick={() => setGallery([url, ...gallery.filter((_, j) => j !== i)])}>★ Make cover</button>}
                  <button type="button" aria-label="Move photo earlier" disabled={i === 0}
                    onClick={() => { const g = [...gallery]; [g[i - 1], g[i]] = [g[i], g[i - 1]]; setGallery(g); }}>←</button>
                  <button type="button" aria-label="Move photo later" disabled={i === gallery.length - 1}
                    onClick={() => { const g = [...gallery]; [g[i + 1], g[i]] = [g[i], g[i + 1]]; setGallery(g); }}>→</button>
                  <button type="button" aria-label="Remove photo"
                    onClick={() => setGallery(gallery.filter((_, j) => j !== i))}>✕ Remove</button>
                </figcaption>
              </figure>))}
            {pending.map((item, i) => (
              <figure key={item.preview} className={item.cover ? "is-cover" : ""}>
                <img src={item.preview} alt={`New photo ${i + 1} (not saved yet)`} />
                <span className="pt-gallery-cover">{item.cover ? "★ New cover" : "New — save to upload"}</span>
                <figcaption>
                  {!item.cover && <button type="button"
                    onClick={() => setPending(pending.map((x, j) => ({ ...x, cover: j === i })))}>★ Make cover</button>}
                  <button type="button" aria-label="Remove photo"
                    onClick={() => { URL.revokeObjectURL(item.preview); setPending(pending.filter((_, j) => j !== i)); }}>✕ Remove</button>
                </figcaption>
              </figure>))}
          </div>
          <label className="pt-add-photos">📷 Add photos (pick many at once, JPEG/PNG/WebP)
            <input type="file" multiple accept="image/jpeg,image/png,image/webp"
              onChange={(e) => { pickPhotos(e.target.files); e.target.value = ""; }} /></label>
          <div className="pt-flex">
            <input type="url" value={photoUrlInput} onChange={(e) => setPhotoUrlInput(e.target.value)}
              placeholder="…or paste an https image link" aria-label="Photo URL" style={{ flex: 1 }} />
            <button type="button" className="pt-btn-ghost" onClick={() => {
              const url = photoUrlInput.trim();
              if (!url.startsWith("https://")) { setError("Photo link must start with https://"); return; }
              if (totalPhotos >= 8) { setError("Gallery is full (max 8) — remove one first."); return; }
              setGallery([...gallery, url]); setPhotoUrlInput(""); setError("");
            }}>Add link</button>
          </div>
          <p className="pt-muted">Photo changes apply when you press Save below. Removing a photo here does not touch other offers that share it.</p>
        </div>
        <details className="pt-collapse pt-form-collapse"><summary>Video, delivery & Plus options</summary><div className="pt-form">
        <label>Video URL (YouTube/Vimeo or .mp4/.webm, optional)<input type="url" value={f.videoUrl} onChange={set("videoUrl")} placeholder="https://youtube.com/watch?v=…" /></label>
        <div className="pt-row">
          <label>Fulfilment<select value={f.deliveryMode} onChange={set("deliveryMode")}>
            <option value="visit">Visit only</option><option value="both">Visit + delivery</option><option value="delivery">Delivery only</option></select></label>
          {f.deliveryMode !== "visit" && <label>Delivery areas<input value={f.deliveryAreas} onChange={set("deliveryAreas")} placeholder="Thamel, Lazimpat…" /></label>}
        </div>
        <div className="pt-row">
          <label>Plus member price (NPR, optional)<input type="number" min="1" value={f.memberPrice} onChange={set("memberPrice")} /></label>
          <label>Plus early access (minutes)<input type="number" min="0" value={f.earlyMins} onChange={set("earlyMins")} /></label>
        </div>
        <label className="pt-check"><input type="checkbox" checked={f.plusOnly} onChange={(e) => setF({ ...f, plusOnly: e.target.checked })} /> Plus member-only deal</label>
        <div className="pt-flex">
          <label className="pt-check"><input type="checkbox" checked={f.bookable} onChange={(e) => setF({ ...f, bookable: e.target.checked })} /> Bookable time slots</label>
          <label className="pt-check"><input type="checkbox" checked={f.acceptRequired} onChange={(e) => setF({ ...f, acceptRequired: e.target.checked })} /> I accept/decline each booking</label>
        </div>
        <p className="pt-muted">Save offer first, then add dates/times/capacity under My offers → Time slots.</p>
        <div className="pt-row">
          <label>Peak price (NPR, optional)<input type="number" min="1" value={f.peakPrice} onChange={set("peakPrice")} /></label>
          <label>Off-peak price (NPR, optional)<input type="number" min="1" value={f.offPeakPrice} onChange={set("offPeakPrice")} /></label>
        </div>
        </div></details>
        <label>Description<textarea rows={3} value={f.description} onChange={set("description")} /></label>
        <label>Terms / inclusions (required)<textarea required rows={3} value={f.terms} onChange={set("terms")} placeholder="60-minute massage, towel and tea included. One per customer." /></label>
        <label>Redemption method (required)<textarea required rows={2} value={f.redemption} onChange={set("redemption")} placeholder="Show Wallet code at reception; we verify and redeem it." /></label>
        <label>Expires<input type="datetime-local" value={f.expires} onChange={set("expires")} /></label>
        <div className="pt-flex">
          <button className="pt-btn" disabled={busy} onClick={() => save(true)}>{busy ? "Saving…" : "Save & go live"}</button>
          <button className="pt-btn-ghost" disabled={busy} onClick={() => save(false)}>Save paused/draft</button>
          {editing && <button className="pt-btn-ghost" onClick={resetEditor}>Done — new offer</button>}
        </div>
      </form>
    </section>
    <section className="pt-card pt-offers">
      <div className="pt-section-head">
        <div><h2>My offers</h2><p className="pt-muted pt-offers-sub">Edit, duplicate and manage every live deal from one place.</p></div>
        <div className="pt-offers-counts" aria-label="Offer counts">
          <span><strong>{offers.data?.offers.filter((o) => o.status === "live").length ?? 0}</strong> live</span>
          <span><strong>{offers.data?.offers.length ?? 0}</strong> total</span>
        </div>
      </div>
      {offers.error && <p className="pt-error">{offers.error}</p>}
      {offers.data?.offers.length ? <div className="pt-offer-list">{offers.data.offers.map((o) => {
        const photos: string[] = (o as any).photoUrls?.length ? (o as any).photoUrls : [o.photoUrl || o.imageUrl].filter(Boolean);
        const discount = o.normalPricePaisa > o.dealPricePaisa
          ? Math.round((1 - o.dealPricePaisa / o.normalPricePaisa) * 100) : 0;
        const sold = Math.max(0, o.quantityTotal - o.quantityLeft);
        const soldPct = o.quantityTotal > 0 ? Math.min(100, Math.round((sold / o.quantityTotal) * 100)) : 0;
        return <article className="pt-offer-card" key={o.id}>
          <div className="pt-offer-main">
            <div className="pt-offer-media">
              {photos[0]
                ? <img src={photos[0]} alt="" width={320} height={240} loading="lazy" decoding="async" />
                : <span className="pt-offer-placeholder" aria-hidden="true">S</span>}
              {discount > 0 && <span className="pt-offer-off">{discount}% off</span>}
              {photos.length > 1 && <span className="pt-offer-photos">▦ {photos.length}</span>}
              {(o as any).videoUrl && <span className="pt-offer-video" title="Has video">▶</span>}
            </div>
            <div className="pt-offer-content">
              <div className="pt-offer-title-row">
                <h3>{o.title}</h3>
                <span className={`pt-badge ${o.status === "live" ? "" : "warn"}`}>{o.status}</span>
              </div>
              <p className="pt-offer-price"><strong>{npr(o.dealPricePaisa)}</strong>
                {discount > 0 && <s>{npr(o.normalPricePaisa)}</s>}
                <span>{o.paymentMode.replaceAll("_", " ")}</span></p>
              <div className="pt-offer-meta">
                <span>🎟️ {o.quantityLeft}/{o.quantityTotal} left</span>
                {o.category && <span>{o.category.replaceAll("_", " ")}</span>}
                {o.expiresAt && <span>Ends {when(o.expiresAt)}</span>}
                {o.bookable && <span>🕐 Bookable slots</span>}
              </div>
              <div className="pt-offer-stock" aria-label={`${sold} of ${o.quantityTotal} claimed`}>
                <span style={{ width: `${soldPct}%` }} />
              </div>
              {o.status !== "live" && <p className="pt-offer-paused">Not live yet — {o.pausedReason ?? "paused"}.
                <button className="pt-btn-ghost" onClick={() => edit(o)}>Fix</button></p>}
            </div>
          </div>
          <div className="pt-offer-actions">
            <button className="pt-btn" onClick={() => edit(o)}>Edit offer</button>
            <button className="pt-btn-ghost" onClick={() => duplicate(o)}>⧉ Duplicate</button>
          </div>
          <div className="pt-offer-tools">
            <PriceProof offer={o} reload={offers.reload} />
            <SlotManager offer={o} />
            <Poster offer={o} />
          </div>
        </article>;
      })}</div>
        : <div className="pt-empty pt-offers-empty"><strong>No offers yet</strong>
            <p>Create your first offer above — it takes a title, two prices and clear terms.</p></div>}
    </section>
  </>;
}

function SlotManager({ offer }: { offer: Offer }) {
  const [open, setOpen] = useState(false);
  const [slots, setSlots] = useState<any[]>([]);
  const [f, setF] = useState({ date: "", startsAt: "10:00", endsAt: "11:00", capacity: "4" });
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => {
    try { const r = await api<any>(`/vendor/offers/${offer.id}/slots`); setSlots(r.slots); }
    catch (e: any) { setMsg(e.message); }
  }, [offer.id]);
  useEffect(() => { if (open) void load(); }, [open, load]);
  return <div className={`pt-offer-tool${open ? " is-open" : ""}`}>
    <button className="pt-btn-ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Hide time slots" : "🕐 Time slots"}</button>
    {open && <div className="pt-form pt-tool-panel">
      {msg && <p className="pt-ok">{msg}</p>}
      {slots.length ? slots.map((sl) => <p key={sl.id} className="pt-muted">
        {sl.date} {sl.startsAt}{sl.endsAt ? `–${sl.endsAt}` : ""} · {sl.booked}/{sl.capacity} booked · {sl.capacityLeft} left{" "}
        <button className="pt-btn-ghost" onClick={async () => {
          const cap = window.prompt("New capacity", String(sl.capacity)); if (!cap) return;
          try { await patch(`/vendor/offers/${offer.id}/slots/${sl.id}`, { capacity: parseInt(cap) }); load(); }
          catch (e: any) { setMsg(e.message); }
        }}>Capacity</button>
        <button className="pt-btn-ghost" onClick={async () => {
          try { await api(`/vendor/offers/${offer.id}/slots/${sl.id}`, { method: "DELETE" }); load(); }
          catch (e: any) { setMsg(e.message); }
        }}>Delete</button>
      </p>) : <p className="pt-empty">No slots yet.</p>}
      <div className="pt-row">
        <label>Date<input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
        <label>Starts<input type="time" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} /></label>
        <label>Ends<input type="time" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} /></label>
        <label>Capacity<input type="number" min="1" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} /></label>
      </div>
      <button className="pt-btn" onClick={async () => {
        try {
          await post(`/vendor/offers/${offer.id}/slots`, { date: f.date, startsAt: f.startsAt,
            endsAt: f.endsAt || undefined, capacity: parseInt(f.capacity) || 0 });
          setMsg("Slot added ✓ customers can book it"); load();
        } catch (e: any) { setMsg(e.message); }
      }}>Add slot</button>
    </div>}
  </div>;
}

function Poster({ offer }: { offer: Offer }) {
  const [open, setOpen] = useState(false);
  const url = `${window.location.origin}/?deal=${offer.id}`;
  return <div className={`pt-offer-tool${open ? " is-open" : ""}`}>
    <button className="pt-btn-ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Hide QR poster" : "▦ QR poster"}</button>
    {open && <div className="pt-tool-panel pt-poster-panel">
      <h3>SaveGara</h3><p><strong>{offer.title}</strong></p>
      <p>{npr(offer.dealPricePaisa)} <s>{npr(offer.normalPricePaisa)}</s></p>
      <QrCode value={url} size={220} label={`Scan to open ${offer.title}`} />
      <p className="pt-muted">Scan to grab this deal<br />{url}</p>
      <button className="pt-btn" onClick={() => void downloadPoster({
        title: offer.title, businessName: offer.vendorName ?? "SaveGara vendor",
        priceText: npr(offer.dealPricePaisa), url })}>Download printable poster PNG</button>
    </div>}
  </div>;
}

function Money() {
  const { data, error } = useLoad<any>("/vendor/money");
  return <section className="pt-card"><h2>Money</h2>
    {error && <p className="pt-error">{error}</p>}
    {data && <>
      <div className="pt-grid">{data.byPayoutStatus.length ? data.byPayoutStatus.map((r: any) => (
        <div className="pt-kpi" key={r.status}><b>{npr(r.totalPaisa)}</b><span>{r.status.replaceAll("_", " ")} · {r.count} claim(s)</span></div>
      )) : <p className="pt-empty">No payout activity yet. Held → released on redemption → paid out by Nexus.</p>}</div>
      <p className="pt-muted">{data.note}</p>
      {data.ledger.length ? <table className="pt-table"><thead><tr><th>When</th><th>Entry</th><th>Amount</th><th>Note</th></tr></thead>
        <tbody>{data.ledger.map((l: any) => <tr key={l.id}><td>{when(l.createdAt)}</td><td>{l.kind}</td><td>{npr(l.amountPaisa)}</td><td>{l.note}</td></tr>)}</tbody></table> : null}
    </>}
  </section>;
}

function Business({ me, reload }: { me: VendorMe; reload: () => void }) {
  const [f, setF] = useState({ businessName: me.vendor.businessName, category: me.vendor.category ?? "", mobile: me.vendor.mobile ?? "", description: me.vendor.description ?? "" });
  const [msg, setMsg] = useState(""); const [error, setError] = useState("");
  const [signer, setSigner] = useState("");
  const [ticked, setTicked] = useState<boolean[]>(CONTRACT_SECTIONS.map(() => false));
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  async function acceptContract(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (!ticked.every(Boolean)) { setError("Tick all contract sections to sign."); return; }
    try { const r = await post<any>("/vendor/contract/accept", { signerName: signer, contractAccepted: true });
      setMsg(`Contract signed ✓ ${r.contractAcceptance?.signerName ?? signer} · v${r.contractVersion}`); reload(); }
    catch (err: any) { setError(err.message); }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); setMsg(""); setError("");
    try { await patch("/vendor/business", f); setMsg("Business profile saved ✓"); reload(); }
    catch (err: any) { setError(err.message); }
  }
  return <section className="pt-card"><h2>Business</h2>
    <p className="pt-muted">Status: <span className="pt-badge">{me.vendor.status.replace("_", " ")}</span> · Role: {me.role} ·
      Contract: {me.vendor.contractSigned ? "signed ✓" : "not signed"} · Email: {me.vendor.email}</p>
    {msg && <p className="pt-ok">{msg}</p>}{error && <p className="pt-error" role="alert">{error}</p>}
    <form className="pt-form" onSubmit={save}>
      <label>Business name<input required value={f.businessName} onChange={set("businessName")} /></label>
      <div className="pt-row">
        <label>Category<input value={f.category} onChange={set("category")} /></label>
        <label>Mobile<input value={f.mobile} onChange={set("mobile")} /></label>
      </div>
      <label>Description<textarea rows={3} value={f.description} onChange={set("description")} /></label>
      <button className="pt-btn">Save business profile</button>
    </form>
    <form className="pt-form" onSubmit={acceptContract}>
      <ContractPanel acceptance={me.vendor.contractAcceptance}
        showSignForm={!me.vendor.contractSigned}
        ticked={ticked} setTicked={setTicked} signer={signer} setSigner={setSigner} />
      {!me.vendor.contractSigned && <button className="pt-btn">Sign contract digitally</button>}
    </form>

  </section>;
}
