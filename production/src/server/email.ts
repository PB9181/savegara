/**
 * Transactional email via the Resend HTTPS API (https://api.resend.com/emails).
 *
 * Deliberately NOT Gmail SMTP: no mailbox password/app-password in the
 * Worker, no consumer sending limits, and the sending domain is
 * authenticated with SPF/DKIM/DMARC (see docs/EMAIL_PASSWORD_RESET.md).
 *
 * Config (Cloudflare bindings, never committed):
 *   RESEND_API_KEY  secret, "sending access" key scoped to the domain
 *   EMAIL_FROM      var, e.g. "SaveGara <no-reply@savegara.com>"
 *                   (domain must be verified in Resend first)
 *
 * Until both are set, emailResetConfigured() is false and password reset
 * honestly falls back to the Nexus-issued one-time token flow — nothing
 * here ever pretends an email was sent.
 */
import type { Env } from "./lib";

export function emailResetConfigured(env: Env): boolean {
  return typeof env.RESEND_API_KEY === "string" && env.RESEND_API_KEY.trim().length >= 10
    && typeof env.EMAIL_FROM === "string" && /[^\s@]+@[^\s@]+\.[^\s@]+/.test(env.EMAIL_FROM);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]!));
}

const KIND_LABEL: Record<string, string> = {
  customer: "customer",
  vendor: "Vendor Portal",
  nexus: "Nexus Admin",
};

export interface ResetEmailResult {
  ok: boolean;
  /** Resend message id when accepted (safe to store/log; not a secret). */
  providerId?: string;
  /** HTTP status from Resend, or 0 for a network/timeout failure. */
  status?: number;
}

/**
 * Send one password-reset link email. Never throws and never logs the
 * reset URL/token, the API key, or the recipient address.
 * `idempotencyKey` (the reset-token row id) makes a retried send safe:
 * Resend returns the original result instead of emailing twice.
 */
export async function sendPasswordResetEmail(
  env: Env,
  input: {
    to: string;
    name: string;
    kind: "customer" | "vendor" | "nexus";
    resetUrl: string;
    expiresInMinutes: number;
    idempotencyKey: string;
  },
): Promise<ResetEmailResult> {
  if (!emailResetConfigured(env)) return { ok: false, status: 0 };
  const label = KIND_LABEL[input.kind] ?? "SaveGara";
  const subject = "Reset your SaveGara password";
  const text = [
    `Hi ${input.name},`,
    "",
    `Someone asked to reset the password for your SaveGara ${label} account.`,
    `Open this link within ${input.expiresInMinutes} minutes to choose a new password:`,
    "",
    input.resetUrl,
    "",
    "The link works once and then expires. If you did not ask for this,",
    "ignore this email — your password stays unchanged.",
    "",
    "SaveGara will never ask for your current password by email, chat or phone.",
    "",
    "— SaveGara (savegara.com)",
  ].join("\n");
  const html = [
    `<p>Hi ${escapeHtml(input.name)},</p>`,
    `<p>Someone asked to reset the password for your SaveGara ${escapeHtml(label)} account.</p>`,
    `<p><a href="${escapeHtml(input.resetUrl)}" style="display:inline-block;background:#443B78;color:#ffffff;` +
      `padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Reset my password</a></p>`,
    `<p>This link works <strong>once</strong> and expires in ${input.expiresInMinutes} minutes. ` +
      `If the button does not work, copy this address into your browser:</p>`,
    `<p style="word-break:break-all">${escapeHtml(input.resetUrl)}</p>`,
    `<p>If you did not ask for this, ignore this email — your password stays unchanged.</p>`,
    `<p>SaveGara will never ask for your current password by email, chat or phone.</p>`,
    `<p>— SaveGara (savegara.com)</p>`,
  ].join("\n");
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY!.trim()}`,
        "content-type": "application/json",
        "idempotency-key": `password-reset/${input.idempotencyKey}`,
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM!.trim(),
        to: [input.to],
        subject,
        text,
        html,
        tags: [{ name: "kind", value: "password_reset" }],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      // Status only: the response body can echo addresses; the URL/token
      // must never reach logs.
      console.error(`Resend password-reset email failed: HTTP ${res.status}`);
      return { ok: false, status: res.status };
    }
    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { ok: true, providerId: data.id, status: res.status };
  } catch {
    console.error("Resend password-reset email failed: network/timeout");
    return { ok: false, status: 0 };
  }
}

/** Generic transactional email (claim alerts etc.). Same honesty rules:
 *  returns ok:false when Resend is not configured, never throws, never
 *  logs recipient/body/key. Idempotency key prevents duplicate sends. */
export async function sendEmail(
  env: Env,
  input: { to: string; subject: string; text: string; idempotencyKey: string; tag: string; attachments?: { filename: string; content: string }[] },
): Promise<ResetEmailResult> {
  if (!emailResetConfigured(env)) return { ok: false, status: 0 };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.to)) return { ok: false, status: 0 };
  const html = input.text.split("\n").map((line) =>
    line.trim() ? `<p>${escapeHtml(line)}</p>` : "").join("\n");
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY!.trim()}`,
        "content-type": "application/json",
        "idempotency-key": input.idempotencyKey,
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM!.trim(), to: [input.to],
        subject: input.subject.slice(0, 180), text: input.text, html,
        tags: [{ name: "kind", value: input.tag }],
        ...(input.attachments?.length ? { attachments: input.attachments } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(`Resend email failed (${input.tag}): HTTP ${res.status}`);
      return { ok: false, status: res.status };
    }
    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { ok: true, providerId: data.id, status: res.status };
  } catch {
    console.error(`Resend email failed (${input.tag}): network/timeout`);
    return { ok: false, status: 0 };
  }
}

/** Send one email-verification link. Same honesty rules as reset email:
 *  never throws, never logs the link/token/recipient/key. */
export async function sendEmailVerificationEmail(
  env: Env,
  input: { to: string; name: string; kind: "customer" | "vendor";
    verifyUrl: string; expiresInHours: number; idempotencyKey: string },
): Promise<ResetEmailResult> {
  if (!emailResetConfigured(env)) return { ok: false, status: 0 };
  const label = input.kind === "vendor" ? "Vendor Portal" : "customer";
  const subject = "Verify your SaveGara email";
  const text = [
    `Hi ${input.name},`, "",
    `Confirm this email for your SaveGara ${label} account:`, "",
    input.verifyUrl, "",
    `The link works once and expires in ${input.expiresInHours} hours.`,
    "Until your email is verified, some SaveGara features stay limited",
    "(vendors cannot publish offers; customers have claim/rewards limits).",
    "", "If you did not create a SaveGara account, ignore this email.",
    "SaveGara will never ask for your password by email, chat or phone.",
    "", "— SaveGara (savegara.com)",
  ].join("\n");
  const html = [
    `<p>Hi ${escapeHtml(input.name)},</p>`,
    `<p>Confirm this email for your SaveGara ${escapeHtml(label)} account:</p>`,
    `<p><a href="${escapeHtml(input.verifyUrl)}" style="display:inline-block;background:#443B78;color:#ffffff;` +
      `padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Verify my email</a></p>`,
    `<p>This link works <strong>once</strong> and expires in ${input.expiresInHours} hours. ` +
      `If the button does not work, copy this address into your browser:</p>`,
    `<p style="word-break:break-all">${escapeHtml(input.verifyUrl)}</p>`,
    `<p>Until your email is verified, some SaveGara features stay limited.</p>`,
    `<p>If you did not create a SaveGara account, ignore this email.</p>`,
    `<p>— SaveGara (savegara.com)</p>`,
  ].join("\n");
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY!.trim()}`,
        "content-type": "application/json",
        "idempotency-key": `email-verification/${input.idempotencyKey}`,
      },
      body: JSON.stringify({ from: env.EMAIL_FROM!.trim(), to: [input.to],
        subject, text, html, tags: [{ name: "kind", value: "email_verification" }] }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(`Resend verification email failed: HTTP ${res.status}`);
      return { ok: false, status: res.status };
    }
    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { ok: true, providerId: data.id, status: res.status };
  } catch {
    console.error("Resend verification email failed: network/timeout");
    return { ok: false, status: 0 };
  }
}
