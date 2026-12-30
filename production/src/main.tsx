import { Component, StrictMode, Suspense, lazy, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import ResetPasswordPage from "./shared/ResetPasswordPage";
import VerifyEmailPage from "./shared/VerifyEmailPage";
import { PwaTools } from "./shared/PwaTools";
import { clearCachesAndReload, recoverFromChunkError } from "./shared/chunkRecovery";
import "./shared/tokens.css";

// A deploy deletes the previous build's hashed chunks. If this tab (or a
// stale service-worker cache) still asks for one, Vite's preload/dynamic
// import fails — reload once onto the current build instead of dying.
window.addEventListener("vite:preloadError", (event) => {
  if (recoverFromChunkError((event as { payload?: unknown }).payload ?? event))
    event.preventDefault();
});

// Route-level code splitting: customers never download Nexus/Vendor code,
// vendors never download Nexus, and Nexus never downloads the marketplace.
// This is the single biggest first-load win on Nepal mobile networks.
const CustomerApp = lazy(() => import("./customer/App"));
const VendorApp = lazy(() => import("./vendor/App"));
const NexusApp = lazy(() => import("./nexus/App"));

const path = window.location.pathname;
const App = path.startsWith("/verify-email") ? VerifyEmailPage
  : path.startsWith("/reset-password") ? ResetPasswordPage
  : path.startsWith("/vendor") ? VendorApp
  : path.startsWith("/nexus") || path.startsWith("/admin") ? NexusApp
  : CustomerApp;

class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) {
    // Stale hashed chunk after a deploy: clear caches + reload once onto
    // the current build rather than stranding the user on this card.
    recoverFromChunkError(error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="sg-app-fallback" role="alert">
      <div className="sg-app-fallback-card">
        <strong>SaveGara hit a problem loading this page.</strong>
        <p>Your account and deals are safe. Reload to try again.</p>
        <button type="button" onClick={() => void clearCachesAndReload()}>Reload SaveGara</button>
      </div>
    </main>;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppErrorBoundary>
      <Suspense fallback={<main className="sg-app-fallback" aria-busy="true" aria-label="Loading SaveGara">
        <div className="sg-app-fallback-card"><strong>SaveGara</strong><p>Loading…</p></div>
      </main>}>
        <App />
      </Suspense>
    </AppErrorBoundary>
    <PwaTools />
  </StrictMode>,
);

// Updates apply silently: new service worker activates, PwaTools reloads once.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
