import { randomToken, sha256Hex, timingSafeEqual, type Env } from "./lib";

/** Nexus account security: RFC 6238 TOTP (authenticator apps) with the
 *  shared secret AES-GCM encrypted at rest. The encryption key is the
 *  dedicated ACCOUNT_ENCRYPTION_KEY secret when present, otherwise the
 *  existing PAYOUT_ENCRYPTION_KEY secret with domain-separated derivation
 *  (a different derived key, so payout and TOTP ciphertexts never share a
 *  key). Without a 32+ character secret, 2FA setup is honestly refused. */

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32Encode(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(text: string): Uint8Array {
  const clean = text.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, value = 0; const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Uint8Array.from(out);
}
export function newTotpSecret(): string {
  const bytes = new Uint8Array(20); // 160-bit secret, RFC 4226 recommendation
  crypto.getRandomValues(bytes);
  return base32Encode(bytes);
}
export const totpStep = (atMs = Date.now()) => Math.floor(atMs / 30_000);

export async function totpCode(secret: string, step = totpStep()): Promise<string> {
  const counter = new Uint8Array(8);
  new DataView(counter.buffer).setBigUint64(0, BigInt(step));
  const key = await crypto.subtle.importKey(
    "raw", base32Decode(secret) as BufferSource, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter as BufferSource));
  const offset = digest[digest.length - 1] & 15;
  const binary = ((digest[offset] & 127) << 24) | (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) | digest[offset + 3];
  return String(binary % 1_000_000).padStart(6, "0");
}

/** Verify a 6-digit code allowing one step of clock drift either way.
 *  Returns the matched step (for replay protection) or null. */
export async function verifyTotp(secret: string, code: string,
  atMs = Date.now()): Promise<number | null> {
  const clean = code.replace(/\D/g, "");
  if (clean.length !== 6) return null;
  const step = totpStep(atMs);
  for (const candidate of [step - 1, step, step + 1]) {
    if (timingSafeEqual(await totpCode(secret, candidate), clean)) return candidate;
  }
  return null;
}

async function accountKey(env: Env): Promise<CryptoKey | null> {
  const secret = env.ACCOUNT_ENCRYPTION_KEY || env.PAYOUT_ENCRYPTION_KEY;
  if (!secret || secret.length < 32) return null;
  const digest = await crypto.subtle.digest("SHA-256",
    new TextEncoder().encode(`savegara-nexus-totp-v1:${secret}`));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export const accountEncryptionConfigured = (env: Env) =>
  (env.ACCOUNT_ENCRYPTION_KEY || env.PAYOUT_ENCRYPTION_KEY || "").length >= 32;

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (v: string) => Uint8Array.from(atob(v), (ch) => ch.charCodeAt(0));

export async function encryptAccountSecret(env: Env, plaintext: string): Promise<string | null> {
  const key = await accountKey(env);
  if (!key) return null;
  const iv = new Uint8Array(12); crypto.getRandomValues(iv);
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext));
  return `aesgcm:${b64(iv)}:${b64(new Uint8Array(cipher))}`;
}
export async function decryptAccountSecret(env: Env, stored: string | null): Promise<string | null> {
  const key = await accountKey(env);
  if (!key || !stored?.startsWith("aesgcm:")) return null;
  const [, ivB64, cipherB64] = stored.split(":");
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unb64(ivB64) }, key, unb64(cipherB64));
    return new TextDecoder().decode(plain);
  } catch { return null; }
}

/** One-time recovery codes, shown once, stored only as SHA-256 hashes. */
export function newRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => {
    const raw = randomToken(5).toUpperCase(); // 10 hex chars
    return `SG2F-${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}
export const normaliseRecoveryCode = (code: string) =>
  code.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const recoveryCodeHash = (code: string) =>
  sha256Hex(`savegara-nexus-recovery-v1:${normaliseRecoveryCode(code)}`);
