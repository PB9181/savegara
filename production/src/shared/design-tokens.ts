/**
 * SaveGara design tokens — premium identity: deep green #14532D dominant +
 * cream #F7F3E8, white #FFFFFF cards, charcoal #292E2B, secondary
 * #5A665E, green savings/positive, coral #D95D39 promo accents (darker
 * #B94A2A under white text for WCAG AA), champagne gold #D5B982 sparingly
 * for dividers/selected accents/hover detail (never gold text/backgrounds).
 * Forced light on every device, including phone dark mode:
 * deals are money, and money needs trust.
 */
export const tokens = {
  color: {
    bg: "#F7F3E8",
    bgSoft: "#FFFFFF",
    surface: "#FFFFFF",
    border: "#E7E0D2",
    text: "#292E2B",
    textMuted: "#5A665E",
    brand: "#14532D",
    brandDeep: "#0E3B20",
    blue: "#14532D",
    blueSoft: "#EAF0E6",
    sky: "#17663A",
    primary: "#17663A", // green: savings/positive
    primaryDark: "#14532D",
    primarySoft: "#E6EFE3",
    accent: "#D95D39", // coral: promo accents; accentDark under white text (AA)
    gold: "#D5B982", // champagne: decorative accents only
    accentGold: "#D5B982",
    accentDark: "#B94A2A",
    accentSoft: "#FBE9E0",
    danger: "#B94A2A",
    warningBg: "#FBF3EC",
    warningBorder: "#E8CDBD",
    successBg: "#E6EFE3",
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
    card: "0 1px 2px rgba(20,83,45,.05), 0 6px 18px rgba(20,83,45,.06)",
    raised: "0 4px 10px rgba(20,83,45,.08), 0 18px 38px rgba(20,83,45,.13)",
  },
} as const;

export type DesignTokens = typeof tokens;
