import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseVoucherCode, normaliseClaimCode, cameraErrorMessage, chooseQrDecoder } from "../src/shared/voucher-scan";

const vendor = readFileSync("src/vendor/App.tsx", "utf8");
const css = readFileSync("src/shared/portal.css", "utf8");
const server = readFileSync("src/server/app.ts", "utf8");

describe("voucher scanning fix (1 Jan 2027, Silver: scanning doesn't work)", () => {
  it("parses every QR payload variant to SG-123456", () => {
    for (const raw of [
      "SAVEGARA:SG-123456", "SG-123456", "sg-123456", "  SG-123456  ",
      "SG123456", "SG 123456", "savegara:sg123456",
      "https://app.savegara.com/?code=SG-123456",
      "https://app.savegara.com/redeem/SG-123456",
    ]) expect(parseVoucherCode(raw), raw).toBe("SG-123456");
  });
  it("rejects non-voucher QRs and junk", () => {
    for (const raw of ["", "hello", "https://example.com", "SG-12345", "SG-1234567", null, undefined, 42])
      expect(parseVoucherCode(raw as any)).toBeNull();
  });
  it("server normalisation matches the scanner", () => {
    expect(normaliseClaimCode("SAVEGARA:SG-123456")).toBe("SG-123456");
    expect(normaliseClaimCode(" sg123456 ")).toBe("SG-123456");
    expect(server).toContain('from "../shared/voucher-scan"');
    expect(server).toContain("max(200)"); // URL payloads not rejected by schema
  });
  it("browsers without BarcodeDetector get jsQR, not a dead end", () => {
    expect(chooseQrDecoder(true)).toBe("barcode-detector");
    expect(chooseQrDecoder(false)).toBe("jsqr");
    expect(vendor).toContain('await import("jsqr")');
    expect(vendor).not.toContain("not supported in this browser");
  });
  it("camera is shown in a visible viewfinder (old bug: detached video)", () => {
    expect(vendor).toContain("pt-scan-video");
    expect(vendor).toContain("videoRef");
    expect(vendor).not.toContain('document.createElement("video")');
    expect(css).toContain(".pt-scan-video");
    expect(vendor).toContain("Cancel scan");
    expect(vendor).toContain("getTracks().forEach"); // tracks stopped
  });
  it("scanned code auto-fills with a confirm step; manual entry always visible", () => {
    expect(vendor).toContain("setScannedCode(parsed)");
    expect(vendor).toContain("Redeem now");
    expect(vendor).toContain("Or type the code");
    expect(vendor).toContain("📷 Scan customer QR");
  });
  it("camera errors are plain and specific, not always 'permission denied'", () => {
    expect(cameraErrorMessage({ name: "NotAllowedError" })).toContain("Allow camera");
    expect(cameraErrorMessage({ name: "NotFoundError" })).toContain("No camera found");
    expect(cameraErrorMessage({ name: "NotReadableError" })).toContain("busy in another app");
    expect(cameraErrorMessage(new Error("x"))).toContain("type the SG code");
  });
});
