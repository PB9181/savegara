import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import CustomerApp from "./customer/App";
import VendorApp from "./vendor/App";
import NexusApp from "./nexus/App";
import "./shared/tokens.css";
import "./customer/app.css";
import "./shared/portal.css";

// Routing: /vendor = Vendor Portal, /nexus = Nexus Super Admin, else customer.
// (SPA fallback on Cloudflare Pages serves index.html for these paths.)
const path = window.location.pathname;
const App = path.startsWith("/vendor") ? VendorApp
  : path.startsWith("/nexus") ? NexusApp
  : CustomerApp;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
