import { createContext, useContext, type ReactNode } from "react";
import { SITE_TEXT_DEFAULTS, fillTemplate } from "./site-text";

/** Admin-editable copy: Nexus → Settings → Site text overrides the
 *  defaults in shared/site-text.ts. Apps fetch merged texts from
 *  /api/v1/site-status and provide them here; useText("hero.title")
 *  falls back to the built-in default before the fetch lands. */
const SiteTextContext = createContext<Record<string, string>>(SITE_TEXT_DEFAULTS);

export function SiteTextProvider({ texts, children }: {
  texts?: Record<string, string> | null; children: ReactNode;
}) {
  return (
    <SiteTextContext.Provider value={texts ?? SITE_TEXT_DEFAULTS}>
      {children}
    </SiteTextContext.Provider>
  );
}

export function useSiteTexts(): Record<string, string> {
  return useContext(SiteTextContext);
}

/** t("home.seeAll", { count: 12 }) — template placeholders filled. */
export function useText() {
  const texts = useContext(SiteTextContext);
  return (key: string, vars?: Record<string, string | number>) => {
    const raw = texts[key] ?? SITE_TEXT_DEFAULTS[key] ?? key;
    return vars ? fillTemplate(raw, vars) : raw;
  };
}
