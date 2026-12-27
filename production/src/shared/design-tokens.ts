/**
 * SaveGara design tokens — premium identity: deep navy #173B57 dominant +
 * warm ivory #F7F5EF, white #FFFFFF cards, charcoal #253342, secondary
 * #52616D, deep teal #11766F savings only, champagne gold #D6B878 sparingly
 * for dividers/selected accents/hover detail (never gold text/backgrounds).
 * Coral #B94F32 only for the high-contrast discount badge (70/20/10).
 * Forced light on every device, including phone dark mode:
 * deals are money, and money needs trust.
 */
export const tokens = {
  color: {
    bg: "#F7F5EF",
    bgSoft: "#FFFFFF",
    surface: "#FFFFFF",
    border: "#E5E8EB",
    text: "#253342",
    textMuted: "#52616D",
    navy: "#173B57",
    navyDeep: "#102E45",
    blue: "#173B57",
    blueSoft: "#E9EEF1",
    sky: "#11766F",
    primary: "#11766F", // teal: savings/positive
    primaryDark: "#0D5F59",
    primarySoft: "#E3F0EE",
    accent: "#B94F32", // coral: % OFF / promo only, sparingly
    gold: "#D6B878", // champagne: decorative accents only
    accentGold: "#D6B878",
    accentSoft: "#F8E8E2",
    danger: "#9C3F27",
    warningBg: "#FBF3EC",
    warningBorder: "#E8CDBD",
    successBg: "#E3F0EE",
  },
  radius: { sm: "10px", md: "14px", lg: "20px", pill: "999px" },
  space: { xs: "4px", sm: "8px", md: "16px", lg: "24px", xl: "32px" },
  font: {
    family:
      "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', sans-serif",
    sizeBody: "15px",
    sizeSmall: "13px",
    sizeTitle: "20px",
    sizeHero: "28px",
    weightBody: 400,
    weightStrong: 600,
    weightBold: 700,
  },
  shadow: {
    card: "0 1px 2px rgba(23,59,87,.05), 0 6px 18px rgba(23,59,87,.06)",
    raised: "0 4px 10px rgba(23,59,87,.08), 0 18px 38px rgba(23,59,87,.13)",
  },
} as const;

export type DesignTokens = typeof tokens;
