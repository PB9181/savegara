import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import CustomerApp from "./customer/App";
import VendorApp from "./vendor/App";
import NexusApp from "./nexus/App";
import ResetPasswordPage from "./shared/ResetPasswordPage";
import "./shared/tokens.css";
import "./customer/app.css";
import "./shared/portal.css";

// Routing: /vendor = Vendor Portal, /nexus = Nexus Super Admin,
// /reset-password = emailed reset-link landing page, else customer.
// (Workers static-assets SPA fallback in wrangler.toml serves index.html.)
const path = window.location.pathname;
const App = path.startsWith("/reset-password") ? ResetPasswordPage
  : path.startsWith("/vendor") ? VendorApp
  : path.startsWith("/nexus") ? NexusApp
  : CustomerApp;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
