import { useEffect, useState } from "react";

/** PWA: install prompt and offline banner. Rendered on every surface
 *  (customer/vendor/Nexus); install button only appears when the browser
 *  offers it, plus honest iOS instructions. App updates are silent: a
 *  waiting worker is activated immediately and the page reloads once when
 *  control changes — no floating update banner, nothing to tap. */
export function PwaTools() {
  const [installEvent, setInstallEvent] = useState<any>(null);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [dismissed, setDismissed] = useState(false);
  const standalone = window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as any).standalone === true;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);

  useEffect(() => {
    const onInstall = (e: Event) => { e.preventDefault(); setInstallEvent(e); };
    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    window.addEventListener("beforeinstallprompt", onInstall);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    let registration: ServiceWorkerRegistration | null = null;
    let updateTimer: number | undefined;
    const checkForUpdate = () => { registration?.update().catch(() => {}); };
    const onVisible = () => { if (document.visibilityState === "visible") checkForUpdate(); };
    if ("serviceWorker" in navigator) {
      // Silent auto-update: activate any waiting/new worker straight away.
      // The first-ever claim (fresh install) must not reload the page; a
      // later controller change means a new version took over, so reload
      // once to run it. No banner and no tap needed.
      let controlled = Boolean(navigator.serviceWorker.controller);
      let reloading = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!controlled) { controlled = true; return; }
        if (!reloading) { reloading = true; window.location.reload(); }
      });
      navigator.serviceWorker.getRegistration().then((reg) => {
        if (!reg) return;
        registration = reg;
        if (reg.waiting && navigator.serviceWorker.controller)
          reg.waiting.postMessage("SKIP_WAITING");
        reg.addEventListener("updatefound", () => {
          const worker = reg.installing;
          worker?.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller)
              worker.postMessage("SKIP_WAITING");
          });
        });
        checkForUpdate();
      }).catch(() => {});
      // Long-open tabs (e.g. Nexus left open all day) still pick up new
      // versions: check hourly and whenever the tab becomes visible.
      updateTimer = window.setInterval(checkForUpdate, 60 * 60 * 1000);
      document.addEventListener("visibilitychange", onVisible);
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstall);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
      if (updateTimer !== undefined) window.clearInterval(updateTimer);
    };
  }, []);

  const bar: React.CSSProperties = {
    position: "fixed", left: 12, right: 12, bottom: 12, zIndex: 90,
    background: "#29283A", color: "#fff", borderRadius: 14, padding: "12px 16px",
    display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between",
    boxShadow: "0 8px 30px rgba(0,0,0,.25)", fontSize: 14,
  };
  const btn: React.CSSProperties = {
    background: "#443B78", color: "#fff", border: 0, borderRadius: 10,
    padding: "9px 14px", fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap",
  };

  if (offline) return <div style={bar} role="status">
    <span>📴 Offline — showing last-seen deals. Claims and Wallet need internet.</span></div>;
  if (!standalone && !dismissed && installEvent) return <div style={bar}>
    <span>Install SaveGara for one-tap deals &amp; Wallet codes.</span>
    <span style={{ display: "flex", gap: 8 }}>
      <button style={btn} onClick={async () => {
        installEvent.prompt();
        const choice = await installEvent.userChoice.catch(() => null);
        if (choice?.outcome === "accepted") setInstallEvent(null); else setDismissed(true);
      }}>Install app</button>
      <button style={{ ...btn, background: "transparent", border: "1px solid #5F5B73" }}
        onClick={() => setDismissed(true)}>Later</button>
    </span></div>;
  if (!standalone && !dismissed && isIos) return <div style={bar}>
    <span>Install: tap Share, then “Add to Home Screen”.</span>
    <button style={{ ...btn, background: "transparent", border: "1px solid #5F5B73" }}
      onClick={() => setDismissed(true)}>Got it</button></div>;
  return null;
}
