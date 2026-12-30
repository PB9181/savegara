import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { isChunkLoadError } from "../src/shared/chunkRecovery";
import { formatNepalAddress, shortAreaLabel } from "../src/shared/address";
import { fetchAsset } from "../src/server/index";
import type { Env } from "../src/server/lib";

// 30 Dec 2026: after the short-area/mobile-CSS deploy, Silver's desktop
// hit the error boundary ("SaveGara hit a problem loading this page").
// Live API data rendered fine fresh; the failure was the stale-chunk
// chain: old hashed chunk gone -> SPA fallback served index.html
// (200 text/html, immutable) -> SW cached HTML under the chunk URL ->
// dynamic import MIME failure on every load, Reload included.
describe("stale chunk crash after deploy", () => {
  it("recognises chunk-load failures, not ordinary errors", () => {
    expect(isChunkLoadError(new Error(
      "Failed to fetch dynamically imported module: https://app.savegara.com/assets/App-x.js"))).toBe(true);
    expect(isChunkLoadError(new Error(
      "Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of \"text/html\""))).toBe(true);
    expect(isChunkLoadError(Object.assign(new Error("Loading chunk 3 failed"), { name: "ChunkLoadError" }))).toBe(true);
    expect(isChunkLoadError(new Error("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it("error boundary auto-recovers and Reload clears caches", () => {
    const main = readFileSync(new URL("../src/main.tsx", import.meta.url), "utf8");
    expect(main).toContain("recoverFromChunkError(error)");
    expect(main).toContain("vite:preloadError");
    expect(main).toContain("clearCachesAndReload");
  });

  it("missing hashed asset is a real 404, never SPA HTML", async () => {
    const spaHtml = new Response("<!doctype html><title>SaveGara</title>", {
      status: 200, headers: { "content-type": "text/html" },
    });
    const env = { ASSETS: { fetch: async () => spaHtml.clone() } } as unknown as Env;
    const res = await fetchAsset(new Request("https://app.savegara.com/assets/App-gone123.js"), env);
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).not.toContain("<!doctype html>");
  });

  it("existing hashed asset passes through untouched", async () => {
    const js = new Response("export {}", {
      status: 200, headers: { "content-type": "text/javascript" },
    });
    const env = { ASSETS: { fetch: async () => js.clone() } } as unknown as Env;
    const res = await fetchAsset(new Request("https://app.savegara.com/assets/App-ok123.js"), env);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("export {}");
  });

  it("wrangler routes /assets/* through the worker with ASSETS binding", () => {
    for (const f of ["../wrangler.toml", "../wrangler.example.toml"]) {
      const toml = readFileSync(new URL(f, import.meta.url), "utf8");
      expect(toml).toContain('binding = "ASSETS"');
      expect(toml).toMatch(/run_worker_first = \[[^\]]*"\/assets\/\*"/);
    }
  });

  it("service worker never caches/serves HTML under a chunk URL and purges old caches", async () => {
    const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
    expect(sw).toContain("savegara-v20261230-chunk-recovery");
    expect(sw).not.toContain("savegara-v20261227-silent-update");

    // Run the worker with mocks: poisoned cache entry + SPA-HTML network.
    const handlers: Record<string, (e: any) => void> = {};
    const store = new Map<string, Response>();
    const chunkUrl = "https://app.savegara.com/assets/App-old123.js";
    store.set(chunkUrl, new Response("<!doctype html>", {
      status: 200, headers: { "content-type": "text/html" },
    }));
    const cache = {
      match: async (req: any) => store.get(typeof req === "string" ? req : req.url)?.clone(),
      put: async (req: any, res: Response) => { store.set(req.url, res); },
      delete: async (req: any) => store.delete(req.url),
      addAll: async () => {},
    };
    const sandbox: any = {
      URL, Response, Promise, console,
      fetch: async () => new Response("<!doctype html>", {
        status: 200, headers: { "content-type": "text/html" },
      }),
      caches: {
        open: async () => cache,
        match: async (req: any) => cache.match(req),
        keys: async () => [...store.keys()],
        delete: async () => true,
      },
      self: {
        location: { origin: "https://app.savegara.com" },
        addEventListener: (name: string, fn: any) => { handlers[name] = fn; },
        skipWaiting: async () => {},
        clients: { claim: async () => {} },
      },
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(sw, sandbox);

    let responded: Promise<Response> | undefined;
    handlers.fetch({
      request: { method: "GET", url: chunkUrl, mode: "cors" },
      respondWith: (p: Promise<Response>) => { responded = p; },
    });
    const res = await responded!;
    expect(res.status).toBe(404); // clean failure -> page recovers
    expect(store.has(chunkUrl)).toBe(false); // poison dropped, not re-cached
  });

  it("address labels never crash on non-string API data", () => {
    const bad = { area: 42, tole: { x: 1 }, city: null, landmark: 7, plusCode: 9 } as any;
    expect(shortAreaLabel(bad)).toBe("");
    expect(() => formatNepalAddress(bad)).not.toThrow();
    expect(shortAreaLabel({ area: "Kumaripati" })).toBe("Kumaripati");
  });
});
