/**
 * Stale-chunk recovery (30 Dec 2026 crash).
 *
 * After a deploy, a tab that was already open (or a service-worker cache
 * from the previous build) can ask for a hashed JS/CSS chunk that no
 * longer exists. The SPA fallback answers with index.html (200, text/html),
 * the dynamic import dies on the MIME type, and the error boundary showed
 * a dead "hit a problem" card that Reload could not always clear because
 * the bad HTML had been cached under the chunk URL.
 *
 * Recovery: recognise chunk-load failures, drop the service-worker caches
 * (cookies/localStorage — i.e. the account — are untouched), and reload
 * once so the browser fetches the current index + current chunks. A
 * sessionStorage timestamp stops any reload loop if the new build is
 * genuinely broken.
 */
export function isChunkLoadError(error: unknown): boolean {
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : String(error ?? "");
  return name === "ChunkLoadError" ||
    /failed to fetch dynamically imported module/i.test(message) ||
    /error loading dynamically imported module/i.test(message) ||
    /importing a module script failed/i.test(message) ||
    /failed to load module script/i.test(message) ||
    (/mime type/i.test(message) && /text\/html/i.test(message)) ||
    /loading chunk [\w-]+ failed/i.test(message) ||
    /loading css chunk/i.test(message);
}

const RECOVERY_KEY = "sg-chunk-recovery-at";
const RECOVERY_COOLDOWN_MS = 60_000;

/** True (and records the attempt) when an automatic recovery reload is
 *  allowed now; false when one already happened within the cooldown. */
export function claimChunkRecovery(now = Date.now()): boolean {
  try {
    const last = Number(sessionStorage.getItem(RECOVERY_KEY) ?? 0);
    if (Number.isFinite(last) && now - last < RECOVERY_COOLDOWN_MS) return false;
    sessionStorage.setItem(RECOVERY_KEY, String(now));
    return true;
  } catch {
    return true;
  }
}

/** Drop service-worker caches, then reload onto the current build. */
export async function clearCachesAndReload(): Promise<void> {
  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch { /* reload anyway */ }
  window.location.reload();
}

/** Auto-recover a chunk-load failure once; returns whether it will reload. */
export function recoverFromChunkError(error: unknown): boolean {
  if (!isChunkLoadError(error) || !claimChunkRecovery()) return false;
  void clearCachesAndReload();
  return true;
}
