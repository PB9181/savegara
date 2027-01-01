/**
 * Voucher / claim-code scanning helpers (vendor counter).
 *
 * Customer Wallet QR payload is `SAVEGARA:SG-123456`. Scanners and humans
 * also produce variants: raw code, lowercase, missing dash, spaces, or a URL
 * carrying the code. Everything normalises to `SG-123456` here so the vendor
 * UI and the server agree exactly.
 */
export function parseVoucherCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().toUpperCase();
  if (!text) return null;
  // SG-123456, SG123456, SG 123456 — anywhere in the payload (prefix, URL…).
  const m = text.match(/SG[-\s]?(\d{6})(?!\d)/);
  return m ? `SG-${m[1]}` : null;
}

/** Server-side normalisation: parsed code, else the cleaned input (so the
 *  lookup simply misses and returns the usual "not found"). */
export function normaliseClaimCode(raw: string): string {
  return parseVoucherCode(raw) ?? raw.trim().toUpperCase().replace(/^SAVEGARA:/, "").trim();
}

/** Plain-words camera failure, by DOMException name. Never blame permission
 *  for every failure (the old code did, which sent vendors in circles). */
export function cameraErrorMessage(err: unknown): string {
  const name = (err as { name?: string } | null)?.name ?? "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Camera permission was blocked. Allow camera for app.savegara.com in your browser settings, then tap Scan again — or type the SG code below.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No camera found on this device — type the SG code below instead.";
    case "NotReadableError":
    case "AbortError":
      return "Camera is busy in another app. Close it there, then tap Scan again — or type the SG code below.";
    default:
      return "Camera could not start — type the SG code below instead.";
  }
}

export type QrDecoderKind = "barcode-detector" | "jsqr";
/** BarcodeDetector is missing on Samsung Internet, Firefox and iOS Safari;
 *  those get the bundled jsQR decoder instead of a dead end. */
export function chooseQrDecoder(hasBarcodeDetector: boolean): QrDecoderKind {
  return hasBarcodeDetector ? "barcode-detector" : "jsqr";
}
