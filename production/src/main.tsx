import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./customer/App";
import "./shared/tokens.css";
import "./customer/app.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
