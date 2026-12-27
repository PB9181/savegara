import { z } from "zod";

export interface Env {
  DB: D1Database;
  MEDIA?: R2Bucket;
  APP_ENV?: string;
  APP_BASE_URL?: string;
  /** One-time Nexus owner bootstrap secret. Cloudflare secret only, never committed. */
  SETUP_TOKEN?: string;
  /** Resend API key (sending access). Cloudflare secret only, never committed. */
  RESEND_API_KEY?: string;
  /** Verified sender, e.g. "SaveGara <no-reply@savegara.com>". Plain var. */
  EMAIL_FROM?: string;
  /** Encrypts vendor payout details at rest (AES-GCM). Cloudflare secret only, 32+ chars. */
  PAYOUT_ENCRYPTION_KEY?: string;
  /** Optional later: Google Maps Platform key. Free-pin works without it. */
  GOOGLE_MAPS_API_KEY?: string;
}

export type SessionKind = "customer" | "vendor" | "nexus";
export interface SessionUser {
  sessionId: string;
  kind: SessionKind;
  userId?: string;
  vendorStaffId?: string;
  vendorId?: string;
  vendorRole?: string;
  nexusUserId?: string;
  nexusRole?: string;
}

export const nowIso = () => new Date().toISOString();
export const newId = (prefix: string) =>
  `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;

const enc = new TextEncoder();
const toHex = (buf: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(buf as ArrayBuffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/.{2}/g) ?? [], (h) => parseInt(h, 16));

export async function sha256Hex(value: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(value)));
}

export function randomToken(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return toHex(buf);
}

export function randomDigits(length = 6): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(buf[0] % 10 ** length).padStart(length, "0");
}

export function claimCode(): string {
  return `SG-${randomDigits(6)}`;
}

/** PBKDF2-HMAC-SHA256, format pbkdf2$iterations$saltHex$hashHex */
export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const iterations = 100_000;
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return `pbkdf2$${iterations}$${toHex(salt)}$${toHex(bits)}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  const [scheme, iter, saltHex, hashHex] = stored.split("$");
  if (scheme !== "pbkdf2" || !iter || !saltHex || !hashHex) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: fromHex(saltHex), iterations: Number(iter) },
    key,
    256,
  );
  return timingSafeEqual(toHex(bits), hashHex);
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ------------------------------------------------------------ validation
export const mobileSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .refine((v) => /^98\d{8}$/.test(v) || /^\+\d{8,15}$/.test(v), {
    message: "Mobile must be Nepal 98xxxxxxxx or international +countrycode",
  });

export const emailSchema = z.string().trim().toLowerCase().email();
export const passwordSchema = z.string().min(8).max(128);
export const idSchema = z.string().min(1).max(128);

// ------------------------------------------------------------ D1 helpers
export async function first<T = Record<string, unknown>>(
  db: D1Database,
  sql: string,
  ...params: unknown[]
): Promise<T | null> {
  return (await db.prepare(sql).bind(...params).first<T>()) ?? null;
}

export async function all<T = Record<string, unknown>>(
  db: D1Database,
  sql: string,
  ...params: unknown[]
): Promise<T[]> {
  const res = await db.prepare(sql).bind(...params).all<T>();
  return res.results ?? [];
}

export async function run(db: D1Database, sql: string, ...params: unknown[]) {
  return db.prepare(sql).bind(...params).run();
}

export async function notify(
  db: D1Database,
  recipientKind: "customer" | "vendor" | "nexus",
  recipientId: string,
  kind: string,
  title: string,
  body?: string,
  entityKind?: string,
  entityId?: string,
) {
  await run(
    db,
    `INSERT INTO notifications (id, recipient_kind, recipient_id, kind, title, body, entity_kind, entity_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId("ntf"), recipientKind, recipientId, kind, title, body ?? null,
    entityKind ?? null, entityId ?? null, nowIso(),
  );
}

export async function activity(
  db: D1Database,
  actorKind: string,
  actorId: string | null,
  eventKind: string,
  entityKind: string | null,
  entityId: string | null,
  summary: string,
) {
  await run(
    db,
    `INSERT INTO activity_events (id, actor_kind, actor_id, event_kind, entity_kind, entity_id, summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    newId("act"), actorKind, actorId, eventKind, entityKind, entityId, summary, nowIso(),
  );
}

export function slugify(value: string): string {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

export const DEFAULT_CATEGORIES = [
  ["cat_dental", "Dental", "dental", 1, 1],
  ["cat_health", "Health", "health", 2, 1],
  ["cat_food", "Food & Drink", "food", 3, 0],
  ["cat_spa", "Spa & Wellness", "spa", 4, 0],
  ["cat_stays", "Stays", "stays", 5, 0],
  ["cat_education", "Education", "education", 6, 1],
  ["cat_schools", "Schools", "schools", 7, 1],
  ["cat_recreation", "Recreation", "recreation", 8, 0],
  ["cat_groceries", "Groceries", "groceries", 9, 0],
  ["cat_salon", "Salon", "salon", 10, 0],
  ["cat_fitness", "Fitness", "fitness", 11, 0],
  ["cat_transport", "Bus & Airlines", "transport", 12, 0],
  ["cat_lifestyle", "Lifestyle", "lifestyle", 13, 0],
  ["cat_fashion", "Fashion", "fashion", 14, 0],
  ["cat_beauty", "Beauty", "beauty", 15, 0],
  ["cat_electronics", "Electronics", "electronics", 16, 0],
  ["cat_entertainment", "Entertainment", "entertainment", 17, 0],
  ["cat_travel", "Travel", "travel", 18, 0],
] as const;
