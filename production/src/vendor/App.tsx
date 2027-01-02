import "../shared/portal.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, post, patch, uploadOfferPhoto, npr, toPaisa, when, type VendorMe, type Offer, type Order, type Notification } from "../shared/portal-api";
import { CATEGORIES } from "../shared/api";
import { Analytics, BusinessExtras, DeliverySettings } from "./Extras";
import { PortalChangePassword, PortalResetRedeem, PortalResetRequest } from "../shared/PasswordForms";
import { CONTRACT_SECTIONS } from "../shared/vendor-contract";
import { ContractPanel } from "./ContractPanel";
import { ClaimMessages } from "../shared/ClaimMessages";
import { QrCode, downloadPoster } from "../shared/QrCode";
import { Copywriter, PriceProof, BusinessDetails } from "./Batch2";
import { SiteTextProvider, useText } from "../shared/SiteText";
import { Honeypot, Turnstile, useTurnstileSiteKey } from "../shared/Turnstile";
import { parseVoucherCode, cameraErrorMessage, chooseQrDecoder } from "../shared/voucher-scan";

type Tab = "bookings" | "offers" | "sales" | "business";

export default function App() {
  const [texts, setTexts] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    api<any>("/site-status").then((d) => setTexts(d.texts ?? null)).catch(() => {});
  }, []);
  return (
    <SiteTextProvider texts={texts}>
      <VendorApp />
    </SiteTextProvider>
  );
}

function VendorApp() {
  const t = useText();
  const [me, setMe] = useState<VendorMe | null>(null);
  const [checked, setChecked] = useState(false);
  const [tab, setTab] = useState<Tab>("bookings");
  const [company, setCompany] = useState<any>(null);
  useEffect(() => { api<any>("/site-status").then((d) => setCompany(d.company)).catch(() => {}); }, []);
  const loadMe = useCallback(async () => {
    try { setMe(await api<VendorMe>("/vendor/me")); } catch { setMe(null); } finally { setChecked(true); }
  }, []);
  useEffect(() => { loadMe(); }, [loadMe]);

  if (!checked) return <main className="pt-shell"><p className="pt-muted">Loading Vendor Portal…</p></main>;
  if (!me) return <Auth onDone={loadMe} />;

  return (
    <main className="pt-shell">
      <header className="pt-header">
        <a className="pt-logo" href="/"><span className="pt-logo-mark">S</span> {t("vendor.portalTitle")}</a>
        <div className="pt-flex">
          <span className={`pt-badge ${me.vendor.status === "active" ? "" : "warn"}`}>{me.vendor.vendorNumber ? `${me.vendor.vendorNumber} · ` : ""}{me.vendor.businessName} · {me.vendor.status.replace("_", " ")}</span>
          <a className="pt-btn-ghost" href="/nexus">🔐 Admin</a>
          <button className="pt-btn-ghost" onClick={async () => { await post("/auth/logout", {}).catch(() => {}); setMe(null); }}>Sign out</button>
        </div>
      </header>
      {me.vendor.emailVerified === false && <VendorEmailVerifyBanner email={me.vendor.email} />}
      <section className="pt-card" aria-label="Onboarding checklist">
        <h2>Onboarding checklist</h2>
        <ul className="pt-muted">
          <li>Contract signed: {me.vendor.contractSigned ? "yes" : "not yet — sign in Business"}</li>
          <li>Email verified: {me.vendor.emailVerified === false ? "not yet" : "yes"}</li>
          <li>Current fee pair accepted: {(me.vendor as any).feeAgreementAccepted ? "yes" : "not yet — accept in Sales"}</li>
          <li>Booking-fee deal: {((me.vendor as any).bookingFeeDealCount ?? 0) > 0
            ? `yes (${(me.vendor as any).bookingFeeDealCount})`
            : "none yet"}</li>
        </ul>
      </section>
      {!(me.vendor as any).publishGate?.canPublish && <p className="pt-alert" role="status">
        <strong>Drafts only for now — customers cannot see your offers yet.</strong>{" "}
        To publish you need: Nexus approval {(me.vendor as any).publishGate?.approved ? "✓" : "— waiting"} ·
        signed vendor agreement {(me.vendor as any).publishGate?.contractSigned ? "✓" : "— sign in the Business tab"} ·
        verified email {(me.vendor as any).publishGate?.emailVerified ? "✓" : "— open the link we emailed"}.
        You can prepare offers, photos and prices as drafts meanwhile.</p>}
      <nav className="pt-tabs" aria-label="Vendor Portal">
        {(["bookings", "offers", "sales", "business"] as Tab[]).map((id) => (
          <button key={id} className={`pt-tab ${tab === id ? "active" : ""}`} onClick={() => setTab(id)}>
            {{ bookings: t("vendor.bookings"), offers: t("vendor.offers"),
               sales: t("vendor.sales"), business: t("vendor.business") }[id]}
          </button>
        ))}
      </nav>
      {tab === "bookings" && <Bookings />}
      {tab === "offers" && <Offers me={me} />}
      {tab === "sales" && <><Analytics /><BookingFeeSales /><Payouts /></>}
      {tab === "business" && <div className="pt-business">
        <p className="pt-muted pt-business-intro">Essentials first. Open a section only when you need it.</p>
        {company && (company.vendorEmail || company.vendorPhone || company.supportEmail || company.supportPhone) &&
          <p className="pt-alert">SaveGara vendor support:{" "}
            {company.vendorEmail || company.supportEmail}
            {(company.vendorPhone || company.supportPhone) ? ` · ${company.vendorPhone || company.supportPhone}` : ""}
            {company.supportHours ? ` · ${company.supportHours}` : ""}</p>}
        <Business me={me} reload={loadMe} />
        <details className="pt-collapse"><summary>Hours, payout, documents & exports</summary><BusinessDetails me={me} reload={loadMe} /></details>
        <details className="pt-collapse"><summary>Password</summary><PortalChangePassword /></details>
        <details className="pt-collapse"><summary>Delivery</summary><DeliverySettings /></details>
        <details className="pt-collapse"><summary>Branches, staff, API & reviews</summary><BusinessExtras /></details>
      </div>}
    </main>
  );
}

function VendorEmailVerifyBanner({ email }: { email: string }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <p className="pt-alert" role="status">
      ✉️ Verify {email} — open the link we emailed (24 hours). Offers cannot
      publish until your email is verified.{" "}
      <button type="button" className="pt-btn-ghost" disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await post<any>("/auth/email-verification/resend", {});
            setMsg(r.message);
          } catch (e: any) { setMsg(e.message); }
          finally { setBusy(false); }
        }}>{busy ? "Sending…" : "Resend verification email"}</button>
      {msg && <span> {msg}</span>}
    </p>
  );
}

function Auth({ onDone }: { onDone: () => void }) {
  const t = useText();
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [notice, setNotice] = useState("");
  const [f, setF] = useState({ businessName: "", ownerName: "", email: "", mobile: "", password: "", category: "spa", area: "", signerName: "" });
  const [ticked, setTicked] = useState<boolean[]>(CONTRACT_SECTIONS.map(() => false));
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const [website, setWebsite] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileSiteKey = useTurnstileSiteKey();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      if (mode === "login") await post("/vendor/auth/login", { email: f.email, password: f.password });
      else {
        if (!ticked.every(Boolean)) throw new Error("Tick all contract sections to register.");
        const r = await post<any>("/vendor/auth/signup", { ...f, city: "Kathmandu Valley",
          contractAccepted: true, website: website || undefined,
          turnstileToken: turnstileToken || undefined });
        if (r?.emailVerification?.message) setNotice(r.emailVerification.message);
      }
      onDone();
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <main className="pt-shell"><div className="pt-auth">
      <header className="pt-header"><a className="pt-logo" href="/"><span className="pt-logo-mark">S</span> {t("vendor.portalTitle")}</a>
        <a className="pt-btn-ghost" href="/nexus">🔐 Admin</a></header>
      <section className="pt-card">
        <h1>{mode === "login" ? t("vendor.loginTitle") : mode === "register" ? "Join as a vendor" : "Forgot vendor password"}</h1>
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
              <label>Mobile (10 digits, e.g. 9841234567)<input required value={f.mobile} onChange={set("mobile")} /></label>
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
          {mode === "register" && <>
            <Honeypot value={website} onChange={setWebsite} />
            <Turnstile siteKey={turnstileSiteKey} onToken={setTurnstileToken} />
            <p className="pt-muted">Both mobile + email are required. We email a
              verification link (24 hours) — offers can publish only after email
              verification, Nexus approval and signed contract. SMS verification
              opens when the SMS provider connects.</p>
          </>}
          <button className="pt-btn" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create vendor account"}</button>
        </form>}
        <p><button className="pt-btn-ghost" onClick={() => setMode(mode === "login" ? "register" : "login")}>
          {mode === "login" ? t("vendor.apply") : "Already registered? Sign in"}</button>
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

const STAGE_TABS = [
  ["action", "Needs action"], ["awaiting_acceptance", "To accept"],
  ["confirmed", "Confirmed"], ["checked_in", "Checked in"],
  ["redeemed", "Redeemed"], ["cancelled", "Cancelled / no-show"], ["all", "All"],
] as const;
const JOURNEY = ["awaiting_acceptance", "confirmed", "checked_in", "redeemed"] as const;
const JOURNEY_LABEL: Record<string, string> = {
  awaiting_acceptance: "Requested", confirmed: "Confirmed",
  checked_in: "Checked in", redeemed: "Redeemed",
};

function JourneyDots({ stage }: { stage?: string }) {
  if (!stage || !JOURNEY.includes(stage as any))
    return <p className="pt-journey-end">{stage?.replaceAll("_", " ")}</p>;
  const at = JOURNEY.indexOf(stage as any);
  return <ol className="pt-journey" aria-label={`Booking stage: ${JOURNEY_LABEL[stage]}`}>
    {JOURNEY.map((step, i) => <li key={step} className={i < at ? "done" : i === at ? "now" : ""}>
      <span aria-hidden="true">{i < at ? "✓" : i + 1}</span>{JOURNEY_LABEL[step]}</li>)}
  </ol>;
}

function BookingTimeline({ claimId }: { claimId: string }) {
  const [events, setEvents] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  async function load() {
    if (events) return;
    try { setEvents((await api<any>(`/claims/${claimId}/timeline`)).timeline); }
    catch (e: any) { setError(e.message); }
  }
  return <details className="pt-timeline" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) load(); }}>
    <summary>Timeline — who did what, when</summary>
    {error && <p className="pt-error">{error}</p>}
    {events === null ? <p className="pt-muted">Loading…</p> : !events.length
      ? <p className="pt-muted">No timeline events yet (older bookings start recording from now).</p>
      : <ol>{events.map((e) => <li key={e.id}><strong>{e.toStageLabel}</strong>
          <span> · {e.actorKind} · {when(e.createdAt)}{e.note ? ` · ${e.note}` : ""}</span></li>)}</ol>}
  </details>;
}

const WHEN_TABS = [
  ["all", "All dates"], ["today", "Today"], ["tomorrow", "Tomorrow"],
  ["yesterday", "Yesterday"], ["upcoming", "Upcoming"],
  ["past_unused", "Past unused"], ["past", "Past"],
] as const;

function Bookings() {
  const [stage, setStage] = useState<string>("action");
  const [whenFilter, setWhenFilter] = useState<string>("all");
  const [onDate, setOnDate] = useState("");
  const [dealId, setDealId] = useState("");
  const [whenCounts, setWhenCounts] = useState<Record<string, number>>({});
  const [offerOptions, setOfferOptions] = useState<{ id: string; title: string; status: string; bookings: number }[]>([]);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [orders, setOrders] = useState<Order[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [ordersError, setOrdersError] = useState("");
  const [loading, setLoading] = useState(true);
  const [notesView, setNotesView] = useState<"inbox" | "archived">("inbox");
  const notes = useLoad<{ notifications: Notification[]; unread: number; importantUnread?: number; infoUnread?: number; archivedCount?: number; archiveRule?: string }>(`/notifications?view=${notesView}`);
  const [noteError, setNoteError] = useState("");
  const [code, setCode] = useState(""); const [msg, setMsg] = useState(""); const [error, setError] = useState("");
  const [scanMode, setScanMode] = useState<"redeem" | "check-in">("redeem");
  const [scanning, setScanning] = useState(false);
  const [scannedCode, setScannedCode] = useState("");
  const [torchOn, setTorchOn] = useState(false);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanStopRef = useRef(false);

  const ordersSeq = useRef(0); const pagedRef = useRef(false);
  const [acting, setActing] = useState(false);
  const loadOrders = useCallback(async (append = false, offset = 0) => {
    const seq = ++ordersSeq.current;
    if (append) pagedRef.current = true; else if (offset === 0) pagedRef.current = false;
    try {
      const qs = new URLSearchParams({ stage, when: whenFilter, limit: "50", offset: String(offset) });
      if (whenFilter === "date" && onDate) qs.set("date", onDate);
      if (dealId) qs.set("dealId", dealId);
      if (debounced) qs.set("search", debounced);
      const r = await api<any>(`/vendor/orders?${qs}`);
      if (seq !== ordersSeq.current) return;
      setOrders((prev) => append ? [...prev, ...r.orders] : r.orders);
      setCounts(r.counts ?? {}); setWhenCounts(r.whenCounts ?? {}); setOfferOptions(r.offers ?? []); setTotal(r.total ?? r.orders.length); setOrdersError("");
    } catch (e: any) { if (seq === ordersSeq.current) setOrdersError(e.message); }
    finally { if (seq === ordersSeq.current) setLoading(false); }
  }, [stage, whenFilter, onDate, dealId, debounced]);

  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 350); return () => clearTimeout(t); }, [search]);
  useEffect(() => { setLoading(true); loadOrders(); }, [loadOrders]);
  // Quiet auto-refresh so a busy counter sees new claims without tapping.
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden && !pagedRef.current) { loadOrders(); notes.reload(); } }, 10000);
    return () => clearInterval(t);
  }, [loadOrders]);

  async function dismissNote(id: string) {
    setNoteError("");
    try { await post(`/notifications/${id}/dismiss`, {}); notes.reload(); }
    catch (e: any) { setNoteError(e.message); }
  }
  async function submitCode(raw: string, mode: "redeem" | "check-in" = scanMode) {
    const parsed = parseVoucherCode(raw);
    if (!parsed) { setMsg(""); setError("That is not a SaveGara code. It looks like SG-123456 — check the customer's Wallet."); return; }
    raw = parsed;
    setMsg(""); setError(""); setScannedCode("");
    try {
      if (mode === "check-in") {
        const r = await post<any>("/vendor/orders/check-in", { claimCode: raw.trim() });
        setMsg(`Checked in ✓ ${r.claim.claimCode} — redeem the same code when the service is done.`);
      } else {
        const r = await post<any>("/vendor/orders/redeem", { claimCode: raw.trim() });
        setMsg(`Redeemed ✓ ${r.claim.claimCode} · ${r.claim.dealTitle ?? ""} — payout ${r.claim.payoutStatus.replaceAll("_", " ")}${r.claim.balanceDuePaisa ? ` · collect ${npr(r.claim.balanceDuePaisa)} at venue` : ""}.`);
      }
      setCode(""); loadOrders(); notes.reload();
    } catch (err: any) { setError(err.message); }
  }
  function stopCamera() {
    scanStopRef.current = true;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false); setTorchOn(false); setTorchAvailable(false);
  }
  useEffect(() => () => { scanStopRef.current = true; streamRef.current?.getTracks().forEach((t) => t.stop()); }, []);
  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0] as any;
    if (!track?.applyConstraints) return;
    try { await track.applyConstraints({ advanced: [{ torch: !torchOn }] }); setTorchOn(!torchOn); } catch { /* torch unsupported */ }
  }
  async function scanWithCamera() {
    setMsg(""); setError(""); setScannedCode("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser cannot open the camera here. Open app.savegara.com/vendor in Chrome, or type the SG code below."); return;
    }
    scanStopRef.current = false;
    setScanning(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      if (scanStopRef.current) { stream.getTracks().forEach((t) => t.stop()); return; }
      streamRef.current = stream;
      const track = stream.getVideoTracks()[0] as any;
      setTorchAvailable(Boolean(track?.getCapabilities?.().torch));
      // Wait for the viewfinder <video> to mount, then show the camera in it.
      // (Old bug: video was created detached and never shown — nothing to aim with.)
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const video = videoRef.current;
      if (!video) throw new Error("viewfinder missing");
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      const BD = (window as any).BarcodeDetector;
      const kind = chooseQrDecoder(Boolean(BD));
      const detector = kind === "barcode-detector" ? new BD({ formats: ["qr_code"] }) : null;
      const jsQR = kind === "jsqr" ? (await import("jsqr")).default : null;
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const deadline = Date.now() + 60000;
      while (!scanStopRef.current && Date.now() < deadline) {
        let rawValue = "";
        try {
          if (detector) {
            const codes = await detector.detect(video);
            rawValue = codes?.[0]?.rawValue ?? "";
          } else if (jsQR && ctx && video.videoWidth > 0) {
            const scale = Math.min(1, 800 / video.videoWidth);
            canvas.width = Math.round(video.videoWidth * scale);
            canvas.height = Math.round(video.videoHeight * scale);
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            rawValue = jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" })?.data ?? "";
          }
        } catch { /* one bad frame — keep scanning */ }
        const parsed = parseVoucherCode(rawValue);
        if (parsed) {
          stopCamera();
          setCode(parsed); setScannedCode(parsed);
          setMsg(`Scanned ${parsed} ✓ Check it is this customer, then tap ${scanMode === "redeem" ? "“Redeem now”" : "“Check in now”"} below.`);
          return;
        }
        if (rawValue) setError("That QR is not a SaveGara voucher — point at the QR in the customer's SaveGara Wallet.");
        await new Promise((r) => setTimeout(r, 200));
      }
      if (!scanStopRef.current) setError("No SaveGara QR seen. Move closer, avoid glare, or type the SG code below.");
    } catch (err) {
      if (!scanStopRef.current) setError(cameraErrorMessage(err));
    } finally {
      if (streamRef.current) stopCamera(); else setScanning(false);
    }
  }
  async function act(path: string, body: unknown, okMsg: string) {
    if (acting) return;
    setActing(true); setMsg(""); setError("");
    try { await post(path, body); setMsg(okMsg); loadOrders(); notes.reload(); }
    catch (e: any) { setError(e.message); }
    finally { setActing(false); }
  }
  const awaiting = orders.filter((o) => o.stage === "awaiting_acceptance");
  return <>
    <section className="pt-card"><h2>Scan or enter customer code</h2>
      <p className="pt-muted">One scan finishes the journey: status becomes <strong>Redeemed</strong> automatically,
        the customer is notified, and held token/prepay money is released to you — no extra steps.
        Use check-in only if you want an “arrived” step before the service.</p>
      <div className="pt-flex" role="group" aria-label="Scan mode">
        <button type="button" className={`pt-btn-ghost ${scanMode === "redeem" ? "active" : ""}`}
          aria-pressed={scanMode === "redeem"} onClick={() => setScanMode("redeem")}>Redeem (finish)</button>
        <button type="button" className={`pt-btn-ghost ${scanMode === "check-in" ? "active" : ""}`}
          aria-pressed={scanMode === "check-in"} onClick={() => setScanMode("check-in")}>Check in (arrived)</button>
      </div>
      {msg && <p className="pt-ok">{msg}</p>}{error && <p className="pt-error" role="alert">{error}</p>}
      {!scanning && <button type="button" className="pt-btn-accent pt-scan-btn" onClick={scanWithCamera}>
        📷 Scan customer QR</button>}
      {scanning && <div className="pt-scan-box">
        <video ref={videoRef} className="pt-scan-video" playsInline muted autoPlay aria-label="Camera viewfinder — point at the customer QR code" />
        <p className="pt-muted" role="status">Point the camera at the QR in the customer's Wallet. Keep it inside the frame.</p>
        <div className="pt-flex">
          {torchAvailable && <button type="button" className="pt-btn-ghost" onClick={toggleTorch}>{torchOn ? "Torch off" : "🔦 Torch on"}</button>}
          <button type="button" className="pt-btn-ghost" onClick={stopCamera}>Cancel scan</button>
        </div>
      </div>}
      {scannedCode && !scanning && <div className="pt-scan-confirm">
        <strong>{scannedCode}</strong>
        <button type="button" className="pt-btn-accent" onClick={() => submitCode(scannedCode)}>
          {scanMode === "redeem" ? "Redeem now" : "Check in now"}</button>
        <button type="button" className="pt-btn-ghost" onClick={() => { setScannedCode(""); setCode(""); setMsg(""); }}>Not this customer</button>
      </div>}
      <form className="pt-form" onSubmit={(e) => { e.preventDefault(); submitCode(code); }}>
        <label>Or type the code<input required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="SG-123456" autoComplete="off" inputMode="text" /></label>
        <div className="pt-flex">
          <button className="pt-btn-accent">{scanMode === "redeem" ? "Verify & redeem" : "Check in"}</button>
        </div>
      </form>
    </section>
    <section className="pt-card">
      <div className="pt-section-head"><h2>Bookings</h2>
        <button type="button" className="pt-btn-ghost" onClick={() => loadOrders()}>↻ Refresh</button></div>
      <p className="pt-muted">All bookings live here — today, tomorrow and past. Filter by date,
        offering/package or stage. Action first, then by slot time. Auto-refreshes every 10 seconds. Unpaid booking-fee holds stay hidden until the fee is confirmed.</p>
      <div className="pt-stage-tabs" role="tablist" aria-label="Booking date">
        {WHEN_TABS.map(([key, label]) => <button key={key} role="tab" aria-selected={whenFilter === key}
          className={`pt-stage-tab ${whenFilter === key ? "active" : ""}`}
          onClick={() => { setWhenFilter(key); if (key === "past_unused") setStage("all"); }}>
          {label}{whenCounts[key] != null ? ` (${whenCounts[key]})` : ""}</button>)}
      </div>
      <div className="pt-booking-filters">
        <label>Offering / package
          <select value={dealId} onChange={(e) => setDealId(e.target.value)}>
            <option value="">All offerings</option>
            {offerOptions.map((o) => <option key={o.id} value={o.id}>{o.title} ({o.bookings})</option>)}
          </select></label>
        <label>Specific date
          <input type="date" value={onDate} onChange={(e) => { setOnDate(e.target.value); if (e.target.value) setWhenFilter("date"); }} /></label>
        <label>Search code, customer or deal
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="SG-… or name" /></label>
        {(whenFilter !== "all" || dealId || search || stage !== "action") &&
          <button type="button" className="pt-btn-ghost" onClick={() => {
            setWhenFilter("all"); setOnDate(""); setDealId(""); setSearch(""); setStage("action");
          }}>Clear filters</button>}
      </div>
      <p className="pt-muted" role="status">{total} booking{total === 1 ? "" : "s"} · {whenFilter === "date" && onDate ? onDate : WHEN_TABS.find(([k]) => k === whenFilter)?.[1] ?? "All dates"}
        {dealId ? ` · ${offerOptions.find((o) => o.id === dealId)?.title ?? "one offering"}` : " · all offerings"}</p>
      <div className="pt-stage-tabs" role="tablist" aria-label="Booking stage">
        {STAGE_TABS.map(([key, label]) => <button key={key} role="tab" aria-selected={stage === key}
          className={`pt-stage-tab ${stage === key ? "active" : ""}`} onClick={() => setStage(key)}>
          {label}{counts[key] != null ? ` (${counts[key]})` : ""}</button>)}
      </div>
      {stage === "awaiting_acceptance" && awaiting.length > 1 &&
        <p><button className="pt-btn" onClick={() => act("/vendor/orders/bulk-accept",
          { ids: awaiting.map((o) => o.id) }, `Accepted ${awaiting.length} bookings ✓ customers notified`)}>
          Accept all {awaiting.length} shown</button></p>}
      {ordersError && <p className="pt-error">{ordersError}</p>}
      {loading ? <p className="pt-empty">Loading bookings…</p>
        : !orders.length ? <p className="pt-empty">{search
            ? "No bookings match that search."
            : whenFilter === "past_unused" ? "No past unused bookings — every earlier booking was used, cancelled or closed. 🎉"
            : whenFilter !== "all" || dealId ? "No bookings for this date/offering. Try All dates or another offering."
            : stage === "action" ? "Nothing needs action. New claims appear here in real time with customer, deal, code and balance due."
            : "No bookings in this stage yet."}</p>
        : <div className="pt-list">{orders.map((o) => (
          <article className="pt-item" key={o.id}>
            <div className="pt-flex"><strong>{o.dealTitle}</strong>
              <span className={`pt-badge ${o.stage === "redeemed" ? "" : o.stage === "awaiting_acceptance" ? "warn" : "grey"}`}>
                {o.stageLabel ?? o.status}</span></div>
            <JourneyDots stage={o.stage} />
            <p className="pt-muted">📅 {(o as any).bookingDate ?? o.slot?.date ?? ""}{o.slot ? ` · ${o.slot.startsAt}` : " · no slot"}
              {(o as any).pastUnused ? <> · <strong>Past unused</strong></> : ""}<br />
              {o.customerName} · party {o.partySize} · code <strong>{o.claimCode}</strong> · claimed {when(o.createdAt)}<br />
              {o.paymentMode.replaceAll("_", " ")} · balance due {npr(o.balanceDuePaisa)} · payout {o.payoutStatus.replaceAll("_", " ")}</p>
            <div className="pt-offer-actions">
              {o.stage === "awaiting_acceptance" && <>
                <button className="pt-btn" disabled={acting} onClick={() => act(`/vendor/orders/${o.id}/accept`, {}, "Booking accepted ✓ customer entitled")}>Accept booking</button>
                <button className="pt-btn-ghost" disabled={acting} onClick={() => {
                  const reason = window.prompt("Reason for declining (customer sees this):");
                  if (reason) act(`/vendor/orders/${o.id}/decline`, { reason }, "Booking declined — quantity/slot restored, refund queued if prepaid");
                }}>Decline</button></>}
              {o.stage === "confirmed" && <>
                <button className="pt-btn-ghost" onClick={() => act(`/vendor/orders/${o.id}/check-in`, {}, "Checked in ✓")}>Check in</button>
                <button className="pt-btn-ghost" onClick={() => {
                  if (window.confirm("Mark no-show? Held money stays held for Nexus to decide — nothing auto-moves."))
                    act(`/vendor/orders/${o.id}/no-show`, {}, "Marked no-show — customer notified");
                }}>No-show</button></>}
              {(o.stage === "confirmed" || o.stage === "checked_in") &&
                <button className="pt-btn" disabled={acting} onClick={() => submitCode(o.claimCode, "redeem")}>Redeem now</button>}
            </div>
            <BookingTimeline claimId={o.id} />
            <ClaimMessages claimId={o.id} />
            {(o as any).delivery && <p className="pt-muted">🛵 {(o as any).delivery.address} · {(o as any).delivery.partner.replaceAll("_", " ")} · fee {npr((o as any).delivery.feePaisa)} · {(o as any).delivery.status}{" "}
              {["accepted", "dispatched", "delivered"].map((st) => <button key={st} className="pt-btn-ghost" onClick={async () => { await patch(`/vendor/orders/${o.id}/delivery`, { status: st }); loadOrders(); }}>{st}</button>)}</p>}
          </article>
        ))}</div>}
      {orders.length < total && <p><button className="pt-btn-ghost"
        onClick={() => loadOrders(true, orders.length)}>Load more ({orders.length} of {total})</button></p>}
    </section>
    {(() => {
      const all = notes.data?.notifications ?? [];
      const important = all.filter((n) => n.category !== "info");
      const info = all.filter((n) => n.category === "info");
      const importantUnread = notes.data?.importantUnread ?? important.filter((n) => !n.read).length;
      return <details className="pt-card pt-notifications" open={importantUnread > 0}
        onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open && notesView === "inbox")
          post("/notifications/read-all", {}).then(() => notes.reload()).catch((err: any) => setNoteError(err.message)); }}>
        <summary><span>Notifications{importantUnread ? ` (${importantUnread} important unread)` : ""}</span>
          <span className="pt-muted">Seen archives after 24h</span></summary>
        <div className="pt-notifications-body">
          <p className="pt-muted">{notes.data?.archiveRule ??
            "Seen → archived after 24 hours. Unseen info → 72 hours. Unseen important → 7 days."}
            {" "}Bookings, sales and refunds themselves stay in Bookings/Sales.</p>
          <div className="pt-flex pt-subtabs">
            <button type="button" className={`pt-tab ${notesView === "inbox" ? "active" : ""}`}
              onClick={() => setNotesView("inbox")}>Inbox</button>
            <button type="button" className={`pt-tab ${notesView === "archived" ? "active" : ""}`}
              onClick={() => setNotesView("archived")}>Archived ({notes.data?.archivedCount ?? 0})</button>
            {notesView === "inbox" && <button type="button" className="pt-btn-ghost"
              onClick={async () => { try { await post("/notifications/archive-seen", {}); } catch (e: any) { setNoteError(e.message); } notes.reload(); }}>
              Archive seen now</button>}
          </div>
          {noteError && <p className="pt-error" role="alert">{noteError}</p>}
          {important.length ? <div className="pt-list">{important.slice(0,20).map((n) => (
            <article className={`pt-note important${n.read ? "" : " unread"}`} key={n.id}>
              <span className="pt-note-icon" aria-hidden="true">{n.kind.includes("payout") || n.kind.includes("refund") ? "💰" : n.kind.includes("message") ? "💬" : "🛎️"}</span>
              <div><strong>{n.title}</strong><p className="pt-muted">{n.body} · {when(n.createdAt)}
                {n.archivedAt ? ` · archived ${when(n.archivedAt)}` : n.autoArchiveAt ? ` · archives ${when(n.autoArchiveAt)}` : ""}</p></div>
              <button type="button" className="pt-note-dismiss"
                aria-label={`${notesView === "archived" ? "Restore" : "Archive"}: ${n.title}`}
                title={notesView === "archived" ? "Restore" : "Archive"}
                onClick={async () => {
                  try { await post(`/notifications/${n.id}/${notesView === "archived" ? "restore" : "dismiss"}`, {}); }
                  catch (e: any) { setNoteError(e.message); } notes.reload();
                }}>{notesView === "archived" ? "↩" : "×"}</button>
            </article>))}
          </div> : <p className="pt-empty">{notesView === "archived" ? "Nothing archived yet." : "No important notifications."}</p>}
          {!!info.length && <div className="pt-note-info">
            <p className="pt-note-info-head">Information <span>unseen archives after 72 hours</span></p>
            <div className="pt-list">{info.slice(0,20).map((n) => (
              <article className="pt-note info" key={n.id}>
                <span className="pt-note-icon" aria-hidden="true">ℹ️</span>
                <div><strong>{n.title}</strong><p className="pt-muted">{n.body} · {when(n.createdAt)}</p></div>
                <button type="button" className="pt-note-dismiss"
                  aria-label={`${notesView === "archived" ? "Restore" : "Archive"}: ${n.title}`}
                  title={notesView === "archived" ? "Restore" : "Archive"}
                  onClick={async () => {
                    if (notesView === "archived") {
                      await post(`/notifications/${n.id}/restore`, {}).catch(() => {}); notes.reload();
                    } else dismissNote(n.id);
                  }}>{notesView === "archived" ? "↩" : "×"}</button>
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

function Offers({ me }: { me: VendorMe }) {
  const gate = (me.vendor as any).publishGate as { canPublish: boolean; reasons: string[] } | undefined;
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
      quantity: String(o.quantityTotal), paymentMode: o.paymentMode,
      token: o.tokenAmountPaisa ? String(o.tokenAmountPaisa / 100) : "500",
      terms: o.terms ?? "", redemption: o.redemptionMethod ?? "",
      expires: o.expiresAt ? new Date(new Date(o.expiresAt).getTime() - new Date(o.expiresAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "",
      photoUrl: "", photoUrls: "", videoUrl: (o as any).videoUrl ?? "", deliveryMode: (o as any).deliveryMode ?? "visit", deliveryAreas: (o as any).delivery?.areas ?? "", memberPrice: o.memberPricePaisa ? String(o.memberPricePaisa / 100) : "", plusOnly: !!(o as any).plusOnly,
      earlyMins: String(o.earlyAccessMinutes ?? 0),
      peakPrice: o.peakPricePaisa ? String(o.peakPricePaisa / 100) : "",
      offPeakPrice: o.offPeakPricePaisa ? String(o.offPeakPricePaisa / 100) : "", bookable: !!o.bookable, acceptRequired: !!o.acceptRequired, extraCategories: ((o as any).categories ?? []).filter((x: string) => x !== o.category).join(", "), dealType: (o as any).dealType ?? "discount" });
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
    const feeAccepted = !!(me.vendor as any).feeAgreementAccepted;
    const agreedBps = (me.vendor as any).agreedDiscountBps ?? 0;
    const computedDeal = feeAccepted && parseFloat(f.normal) > 0
      ? Math.round(parseFloat(f.normal) * (10000 - agreedBps) / 100) / 100
      : parseFloat(f.deal);
    if (!(parseFloat(f.normal) > 0) || !(computedDeal > 0) || !(parseFloat(f.normal) > computedDeal)) {
      setError("Deal price must be below normal price."); return;
    }
    const body = { title: f.title, categorySlug: f.categorySlug,
      categorySlugs: [f.categorySlug, ...f.extraCategories.split(",").map((x) => x.trim()).filter(Boolean)],
      dealType: f.dealType, description: f.description,
      normalPricePaisa: toPaisa(f.normal), dealPricePaisa: toPaisa(String(computedDeal)),
      quantityTotal: parseInt(f.quantity) || 0, paymentMode: feeAccepted ? "pay_at_venue" : f.paymentMode,
      feeModel: feeAccepted ? "booking_fee" : "legacy",
      tokenAmountPaisa: f.paymentMode === "token" ? toPaisa(f.token) : null,
      termsInclusions: f.terms, redemptionMethod: f.redemption,
      expiresAt: f.expires ? new Date(f.expires).toISOString() : null,
      videoUrl: f.videoUrl.trim(), publish,
      deliveryMode: f.deliveryMode, deliveryAreas: f.deliveryAreas,
      memberPricePaisa: f.memberPrice ? toPaisa(f.memberPrice) : null, plusMemberOnly: f.plusOnly,
      plusEarlyAccessMinutes: parseInt(f.earlyMins) || 0,
      peakPricePaisa: f.peakPrice ? toPaisa(f.peakPrice) : null,
      offPeakPricePaisa: f.offPeakPrice ? toPaisa(f.offPeakPrice) : null,
      bookable: f.bookable, acceptRequired: f.acceptRequired };
    setBusy(true);
    try {
      let offerId = editing;
      const uploaded: { url: string; cover: boolean }[] = [];
      if (offerId) {
        // Apply removals/reorder first so an 8/8 gallery can replace a photo.
        await patch<any>(`/vendor/offers/${offerId}`, { ...body, photoUrls: gallery });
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
        r = await post<any>("/vendor/offers", { ...body, publish: false, photoUrls: gallery });
        offerId = r.offer.id;
        for (const item of pending) {
          const up = await uploadOfferPhoto(offerId!, item.file, item.cover ? "front" : undefined);
          uploaded.push({ url: up.photoUrl, cover: item.cover });
        }
        const ordered = [...uploaded.filter((u) => u.cover).map((u) => u.url),
          ...gallery, ...uploaded.filter((u) => !u.cover).map((u) => u.url)].slice(0, 8);
        r = await patch<any>(`/vendor/offers/${offerId}`, { photoUrls: ordered, publish });
      }
      const photoNote = uploaded.length ? ` ${uploaded.length} photo(s) uploaded ✓` : "";
      const note = `Saved ✓ — "${r.offer.title ?? f.title}" is ${r.offer.status}` +
        `${r.offer.pausedReason ? `: ${r.offer.pausedReason}` : ""}.${photoNote}`;
      await offers.reload();
      if (r.offer.id && r.offer.title) edit(r.offer, note);
      else { setMsg(note); resetEditor(); setMsg(note); }
    } catch (err: any) {
      setError(editing ? `Offer changes may have saved, but a photo/step failed: ${err.message}. Check My offers before retrying — do not create a duplicate.`
        : `Not saved: ${err.message}`);
      offers.reload();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally { setBusy(false); }
  }
  return <>
    <section className="pt-card pt-offer-editor"><h2>{editing ? "Edit offer" : "Create offer"}</h2>
      <p className="pt-muted">Essentials first. Terms/inclusions and redemption method are required to go live — a paused offer always says why.</p>
      {gate && !gate.canPublish && <p className="pt-alert" role="status">🔒 Publishing is locked: {gate.reasons.join(" + ")}.
        Save as draft now; the same draft can go live once both are done.</p>}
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
          {(me.vendor as any).feeAgreementAccepted
            ? <label>Venue price (NPR)<input readOnly type="number" value={parseFloat(f.normal) > 0
              ? String(Math.round(parseFloat(f.normal) * (10000 - ((me.vendor as any).agreedDiscountBps ?? 0)) / 100) / 100)
              : ""} /></label>
            : <label>Deal price (NPR)<input required type="number" min="1" value={f.deal} onChange={set("deal")} /></label>}
        </div>
        {(me.vendor as any).feeAgreementAccepted ? <p className="pt-muted" role="status">
          Agreed discount {((me.vendor as any).agreedDiscountBps ?? 0) / 100}%.
          SaveGara commission locked at {((me.vendor as any).commissionRateBps ?? 0) / 100}% of the normal price.
          Customer discount {Math.max(0, ((me.vendor as any).agreedDiscountBps ?? 0) - ((me.vendor as any).commissionRateBps ?? 0)) / 100}%.
          {parseFloat(f.normal) > 0 ? ` On NPR ${parseFloat(f.normal).toLocaleString("en-IN")}, the customer pays about NPR ${Math.round(parseFloat(f.normal) * ((me.vendor as any).commissionRateBps ?? 0) / 10000).toLocaleString("en-IN")} to SaveGara and NPR ${(Math.round(parseFloat(f.normal) * (10000 - ((me.vendor as any).agreedDiscountBps ?? 0)) / 100) / 100).toLocaleString("en-IN")} to you at the venue.` : ""}
          You cannot edit these rates. The customer gets a code only after the fee is confirmed.
        </p> : <>
        <div className="pt-row">
          <label>Payment mode<select value={f.paymentMode} onChange={set("paymentMode")}>
            <option value="pay_at_venue">Pay at venue — no commission</option>
            <option value="token">Token via SaveGara</option>
            <option value="full_prepay">Full prepay via SaveGara</option></select></label>
          {f.paymentMode === "token" && <label>Token amount (NPR)<input type="number" min="1" value={f.token} onChange={set("token")} /></label>}
        </div>
        {f.paymentMode !== "pay_at_venue" && <p className="pt-muted" role="status">
          Commission shown before publishing: 10% of the deal price
          {parseFloat(f.deal) > 0 ? ` (about NPR ${Math.round(parseFloat(f.deal) * 0.1).toLocaleString("en-IN")} on NPR ${parseFloat(f.deal).toLocaleString("en-IN")})` : ""},
          deducted only from money paid through SaveGara. Pay-at-venue = no commission.</p>}
        </>}
        <div className="pt-gallery-box">
          <strong>Offer photos <span className="pt-muted">({totalPhotos}/8 — first photo is the cover customers see)</span></strong>
          <p className="pt-muted">📸 Use a real, bright, landscape photo of this exact offer or venue.
            No stock/test images, unrelated food, heavy text, logos or watermarks — customers
            must recognise what they are buying. Make the clearest photo the ★ cover.</p>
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
          <button className="pt-btn" disabled={busy || (gate ? !gate.canPublish : false)}
            title={gate && !gate.canPublish ? `Locked: ${gate.reasons.join(" + ")}` : undefined}
            onClick={() => save(true)}>{busy ? "Saving…" : gate && !gate.canPublish ? "🔒 Go live locked" : "Save & go live"}</button>
          <button className={gate && !gate.canPublish ? "pt-btn" : "pt-btn-ghost"} disabled={busy} onClick={() => save(false)}>{editing ? "Save changes" : "Save draft"}</button>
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
            {o.status === "live"
              ? <button className="pt-btn-ghost" onClick={async () => { if (window.confirm("Pause this offer? Customers will stop seeing it.")) { await patch(`/vendor/offers/${o.id}`, { status: "paused" }); offers.reload(); } }}>Pause</button>
              : o.status === "paused"
              ? <button className="pt-btn-ghost" onClick={async () => { await patch(`/vendor/offers/${o.id}`, { status: "live", publish: true }); offers.reload(); }}>Resume / go live</button>
              : null}
            <button className="pt-btn-ghost" onClick={async () => {
              if (!window.confirm(`Delete “${o.title}”? This hides the offer. Offers with claims cannot be deleted — pause those instead so booking history stays.`)) return;
              try {
                await api(`/vendor/offers/${o.id}`, { method: "DELETE" });
                setMsg("Offer deleted ✓"); setError(""); offers.reload();
              } catch (e: any) { setError(e.message); }
            }}>Delete offer</button>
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

function BookingFeeSales() {
  const { data, error } = useLoad<any>("/vendor/booking-fees");
  const [signer, setSigner] = useState("");
  const [msg, setMsg] = useState("");
  return <section className="pt-card"><h2>Booking fees</h2>
    {error && <p className="pt-error">{error}</p>}
    {msg && <p className="pt-ok">{msg}</p>}
    {data && <>
      <p>Agreed discount: <strong>{data.agreedDiscountBps == null ? "not set" : `${data.agreedDiscountBps / 100}%`}</strong>
        {" · "}SaveGara commission: <strong>{data.commissionRateBps == null ? "not set" : `${data.commissionRateBps / 100}%`}</strong>
        {data.customerDiscountBps != null ? <> · Customer keeps <strong>{data.customerDiscountBps / 100}%</strong></> : null}
        {" · "}{data.agreementAccepted ? "accepted" : "not accepted yet"}</p>
      <p className="pt-muted">{data.note} You can see these rates. You cannot edit them.</p>
      {!data.agreementAccepted && data.commissionRateBps != null && data.agreedDiscountBps != null && <form className="pt-form" onSubmit={async (e) => {
        e.preventDefault();
        try { await post("/vendor/fee-agreement/accept", { signerName: signer }); setMsg("Booking-fee split accepted ✓"); }
        catch (err: any) { setMsg(err.message); }
      }}>
        <label>Signer name<input required value={signer} onChange={(e) => setSigner(e.target.value)} /></label>
        <button className="pt-btn">Accept this agreed discount and commission</button>
      </form>}
      {data.sales?.length ? <div className="pt-table-wrap"><table className="pt-table"><thead><tr>
        <th>Deal</th><th>Code</th><th>Fee to SaveGara</th><th>Collect at venue</th><th>Status</th></tr></thead>
        <tbody>{data.sales.map((s: any) => <tr key={s.id}><td>{s.dealTitle}</td><td>{s.claimCode}</td>
          <td>{npr(s.bookingFeePaisa)}</td><td>{npr(s.venueDuePaisa)}</td><td>{s.status}</td></tr>)}</tbody></table></div>
        : <p className="pt-empty">No paid booking-fee sales yet.</p>}
    </>}
  </section>;
}

function Payouts() {
  const { data, error } = useLoad<any>("/vendor/money");
  const sum = data?.summary;
  return <section className="pt-card"><h2>Payouts</h2>
    {error && <p className="pt-error">{error}</p>}
    {data && sum && <>
      <div className="pt-grid">
        <div className="pt-kpi"><b>{npr(sum.readyToPayOutPaisa)}</b><span>To be paid · {sum.readyCount}</span></div>
        <div className="pt-kpi"><b>{npr(sum.heldPaisa)}</b><span>Held · {sum.heldCount} not redeemed yet</span></div>
        <div className="pt-kpi"><b>{npr(sum.paidOutPaisa)}</b><span>Paid to you · {sum.paidOutCount}</span></div>
        <div className="pt-kpi"><b>{npr(sum.commissionPaisa ?? 0)}</b><span>SaveGara fee on token, prepay, and booking-fee deals</span></div>
        <div className="pt-kpi"><b>{npr(sum.refundedPaisa)}</b><span>Refunded · {sum.refundedCount}{sum.refundDueCount ? ` · ${npr(sum.refundDuePaisa)} queued` : ""}</span></div>
      </div>
      {!data.payoutDestination.configured
        ? <p className="pt-alert" role="status">Add payout details in Business so SaveGara can pay you.</p>
        : <p className="pt-muted">Payout to: {data.payoutDestination.method ?? "saved"} {data.payoutDestination.masked ?? ""}</p>}
      <details className="pt-collapse"><summary>Ledger ({data.ledger.length})</summary>
        {data.ledger.length ? <div className="pt-table-wrap"><table className="pt-table">
          <thead><tr><th>When</th><th>Entry</th><th>Deal / code</th><th>Amount</th><th>Method / ref</th></tr></thead>
          <tbody>{data.ledger.map((l: any) => <tr key={l.id}><td>{when(l.createdAt)}</td>
            <td>{l.kind.replaceAll("_", " ")}</td>
            <td>{l.dealTitle ?? "—"}{l.claimCode ? ` · ${l.claimCode}` : ""}</td>
            <td>{npr(l.amountPaisa)}</td>
            <td>{l.method ? `${l.method}${l.reference ? ` · ${l.reference}` : ""}` : "—"}</td></tr>)}</tbody>
          </table></div>
          : <p className="pt-empty">Nothing yet.</p>}
      </details>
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
