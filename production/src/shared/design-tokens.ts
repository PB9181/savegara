/**
 * SaveGara design tokens — premium identity: purple #51345F dominant +
 * ivory #F7F4F0, white #FFFFFF cards, charcoal #29252D, secondary
 * #655E6B, purple savings/positive, gold #CDB47E sparingly for dividers/
 * selected accents/hover detail and the discount badge (charcoal on gold).
 * Forced light on every device, including phone dark mode:
 * deals are money, and money needs trust.
 */
export const tokens = {
  color: {
    bg: "#F7F4F0",
    bgSoft: "#FFFFFF",
    surface: "#FFFFFF",
    border: "#E8E1D8",
    text: "#29252D",
    textMuted: "#655E6B",
    brand: "#51345F",
    brandDeep: "#3E2749",
    blue: "#51345F",
    blueSoft: "#F4EFF5",
    sky: "#6B4A7A",
    primary: "#6B4A7A", // purple: savings/positive
    primaryDark: "#51345F",
    primarySoft: "#F1EAF3",
    accent: "#CDB47E", // gold: promo accent / discount badge
    gold: "#CDB47E", // gold: decorative accents only
    accentGold: "#CDB47E",
    accentDark: "#51345F", // purple under white text (AA)
    accentSoft: "#F6EEDD",
    danger: "#B42318",
    warningBg: "#FBF6EC",
    warningBorder: "#E4D3AC",
    successBg: "#F1EAF3",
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
    card: "0 1px 2px rgba(81,52,95,.05), 0 6px 18px rgba(81,52,95,.06)",
    raised: "0 4px 10px rgba(81,52,95,.08), 0 18px 38px rgba(81,52,95,.13)",
  },
} as const;

export type DesignTokens = typeof tokens;
