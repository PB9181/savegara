import type { Context, Next } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import {
  first, run, newId, nowIso, randomToken, sha256Hex,
  type Env, type SessionUser,
} from "./lib";

export type AppContext = Context<{ Bindings: Env; Variables: { session?: SessionUser } }>;

const COOKIE = "sg_session";
const SESSION_DAYS = 30;

export async function createSession(
  c: AppContext,
  fields: { userId?: string; vendorStaffId?: string; nexusUserId?: string },
): Promise<string> {
  const token = randomToken(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
  await run(
    c.env.DB,
    `INSERT INTO sessions (id, user_id, vendor_staff_id, nexus_user_id, token_hash, device_info, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    newId("ses"), fields.userId ?? null, fields.vendorStaffId ?? null,
    fields.nexusUserId ?? null, await sha256Hex(token),
    c.req.header("user-agent") ?? null, expires, nowIso(),
  );
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: c.env.APP_ENV === "production",
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
  return token;
}

async function loadSession(c: AppContext): Promise<SessionUser | null> {
  const bearer = c.req.header("authorization")?.replace(/^Bearer\s+/i, "");
  const token = bearer || getCookie(c, COOKIE);
  if (!token) return null;
  const row = await first<any>(
    c.env.DB,
    `SELECT s.id, s.user_id, s.vendor_staff_id, s.nexus_user_id,
            vs.vendor_id, vs.role AS vendor_role, nu.role AS nexus_role
     FROM sessions s
     LEFT JOIN vendor_staff vs ON vs.id = s.vendor_staff_id
     LEFT JOIN nexus_users nu ON nu.id = s.nexus_user_id
     WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?`,
    await sha256Hex(token), nowIso(),
  );
  if (!row) return null;
  if (row.nexus_user_id)
    return { sessionId: row.id, kind: "nexus", nexusUserId: row.nexus_user_id, nexusRole: row.nexus_role };
  if (row.vendor_staff_id)
    return {
      sessionId: row.id, kind: "vendor", vendorStaffId: row.vendor_staff_id,
      vendorId: row.vendor_id, vendorRole: row.vendor_role,
    };
  if (row.user_id) return { sessionId: row.id, kind: "customer", userId: row.user_id };
  return null;
}

export async function optionalSession(c: AppContext, next: Next) {
  const session = await loadSession(c);
  if (session) c.set("session", session);
  await next();
}

export function requireKind(kind: SessionUser["kind"]) {
  return async (c: AppContext, next: Next) => {
    const session = c.get("session");
    if (!session) return c.json({ error: "unauthorized", message: "Sign in required" }, 401);
    if (session.kind !== kind)
      return c.json({ error: "forbidden", message: `Requires ${kind} account` }, 403);
    await next();
  };
}

export async function logout(c: AppContext) {
  const session = c.get("session");
  if (session) await run(c.env.DB, "UPDATE sessions SET revoked_at = ? WHERE id = ?", nowIso(), session.sessionId);
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ ok: true });
}
