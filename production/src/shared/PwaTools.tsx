import { useEffect, useState } from "react";

/** PWA: install prompt, offline banner, update notice. Rendered on every
 *  surface (customer/vendor/Nexus); install button only appears when the
 *  browser offers it, plus honest iOS instructions. */
export function PwaTools() {
  const [installEvent, setInstallEvent] = useState<any>(null);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [updateReady, setUpdateReady] = useState<ServiceWorker | null>(null);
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
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistration().then((reg) => {
        if (!reg) return;
        if (reg.waiting) setUpdateReady(reg.waiting);
        reg.addEventListener("updatefound", () => {
          const worker = reg.installing;
          worker?.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller)
              setUpdateReady(worker);
          });
        });
      }).catch(() => {});
      let reloading = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!reloading) { reloading = true; window.location.reload(); }
      });
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstall);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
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
  if (updateReady) return <div style={bar} role="status">
    <span>A new SaveGara version is ready.</span>
    <button style={btn} onClick={() => updateReady.postMessage("SKIP_WAITING")}>Update now</button></div>;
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
