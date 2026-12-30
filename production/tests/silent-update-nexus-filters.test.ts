import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("Silent PWA update + Nexus filter row (27 Dec 2026)", () => {
  it("no floating update banner anywhere; updates activate themselves", () => {
    const tools = read("src/shared/PwaTools.tsx");
    expect(tools).not.toContain("A new SaveGara version is ready");
    expect(tools).not.toContain("Update now");
    expect(tools).not.toContain("updateReady");
    // A worker already waiting on page load is activated immediately…
    expect(tools).toContain('reg.waiting.postMessage("SKIP_WAITING")');
    // …and so is one that finishes installing while the page is open.
    expect(tools).toContain('worker.postMessage("SKIP_WAITING")');
    // Long-open tabs check for updates without any banner or tap.
    expect(tools).toContain("registration?.update()");
    expect(tools).toContain("visibilitychange");
    expect(tools).toContain("60 * 60 * 1000");
  });

  it("reloads once when a new version takes over, never on first install", () => {
    const tools = read("src/shared/PwaTools.tsx");
    expect(tools).toContain("controllerchange");
    // First-ever claim only marks the page controlled; it must not reload.
    expect(tools).toContain("if (!controlled) { controlled = true; return; }");
    expect(tools).toContain("if (!reloading) { reloading = true; window.location.reload(); }");
  });

  it("service worker skips waiting on install and claims clients", () => {
    const sw = read("public/sw.js");
    expect(sw).toContain('const VERSION = "savegara-v20261230-chunk-recovery"');
    const install = sw.slice(sw.indexOf('"install"'), sw.indexOf('"activate"'));
    expect(install).toContain("self.skipWaiting()");
    expect(sw).toContain("self.clients.claim()");
    // Fallback message kept for pages still running older code.
    expect(sw).toContain('event.data === "SKIP_WAITING"');
    expect(read("src/main.tsx")).toContain("Updates apply silently");
  });

  it("Nexus activity filters stay inside the card at every width", () => {
    const css = read("src/shared/portal.css");
    // Shrinkable tracks + shrinkable controls: long select labels can no
    // longer force the row wider than the card (the screenshot overflow).
    expect(css).toContain(
      ".pt-activity-filters{display:grid;grid-template-columns:minmax(0,2fr) repeat(5,minmax(0,1fr))");
    expect(css).toContain("width:100%;min-width:0}");
    expect(css).toContain(
      ".pt-activity-filters input,.pt-activity-filters select{width:100%;min-width:0;max-width:100%");
    // Narrower widths wrap to 3 then 2 columns, search on its own row.
    expect(css).toContain("@media(max-width:1100px)");
    expect(css).toContain(".pt-activity-filters{grid-template-columns:repeat(3,minmax(0,1fr))}");
    expect(css).toContain(".pt-activity-filters{grid-template-columns:repeat(2,minmax(0,1fr))}");
    expect(css).toContain(".pt-activity-filters input{grid-column:1/-1}");
    // The old overflow-prone fixed-fraction row is gone.
    expect(css).not.toContain("grid-template-columns:2fr 1fr 1fr 1fr 1fr 1fr");
    // View tabs sit together on the left instead of floating apart.
    expect(css).toContain(".pt-activity-tabs{justify-content:flex-start}");
    expect(read("src/nexus/App.tsx")).toContain('className="pt-flex pt-activity-tabs"');
  });
});
