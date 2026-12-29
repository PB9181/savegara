import { useEffect, useRef, useState } from "react";

/** Optional Cloudflare Turnstile human check for signup forms.
 *  Renders nothing until Nexus/Cloudflare provides a site key via
 *  /site-status (signupProtection.turnstileSiteKey). Honeypot + rate
 *  limits + email verification protect signup with or without it. */
export function useTurnstileSiteKey(): string | null {
  const [key, setKey] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/v1/site-status").then((r) => r.json())
      .then((d: any) => setKey(d?.signupProtection?.turnstileSiteKey ?? null))
      .catch(() => {});
  }, []);
  return key;
}

declare global { interface Window { turnstile?: any } }

export function Turnstile({ siteKey, onToken }: {
  siteKey: string | null; onToken: (token: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!siteKey || !ref.current) return;
    let widgetId: string | undefined;
    const render = () => {
      if (!ref.current || !window.turnstile) return;
      widgetId = window.turnstile.render(ref.current, {
        sitekey: siteKey,
        callback: (token: string) => onToken(token),
        "expired-callback": () => onToken(""),
        "error-callback": () => onToken(""),
      });
    };
    if (window.turnstile) render();
    else {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true; script.defer = true; script.onload = render;
      document.head.appendChild(script);
    }
    return () => { if (widgetId && window.turnstile) window.turnstile.remove(widgetId); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey]);
  if (!siteKey) return null;
  return <div ref={ref} aria-label="Human check" />;
}

/** Honeypot: hidden from people, filled by bots. Keep empty. */
export function Honeypot({ value, onChange }: {
  value: string; onChange: (v: string) => void;
}) {
  return (
    <label aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1, overflow: "hidden" }}>
      Website
      <input value={value} onChange={(e) => onChange(e.target.value)}
        tabIndex={-1} autoComplete="off" name="website" />
    </label>
  );
}
