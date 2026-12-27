/**
 * SaveGara design tokens — premium identity: indigo #443B78 dominant +
 * lavender-white #F5F3FA, white #FFFFFF cards, charcoal #29283A, secondary
 * #5F5B73, indigo savings/positive, lavender #B8AED8 sparingly for dividers/
 * selected accents/hover detail and the discount badge (charcoal on lavender).
 * Forced light on every device, including phone dark mode:
 * deals are money, and money needs trust.
 */
export const tokens = {
  color: {
    bg: "#F5F3FA",
    bgSoft: "#FFFFFF",
    surface: "#FFFFFF",
    border: "#E3DEF0",
    text: "#29283A",
    textMuted: "#5F5B73",
    brand: "#443B78",
    brandDeep: "#332C5C",
    blue: "#443B78",
    blueSoft: "#EFECF8",
    sky: "#5A4E96",
    primary: "#5A4E96", // indigo: savings/positive
    primaryDark: "#443B78",
    primarySoft: "#ECE8F6",
    accent: "#B8AED8", // lavender: promo accent / discount badge
    lavender: "#B8AED8", // lavender: decorative accents only
    accentLavender: "#B8AED8",
    accentDark: "#443B78", // indigo under white text (AA)
    accentSoft: "#ECE8F6",
    danger: "#B42318",
    warningBg: "#F3F0FA",
    warningBorder: "#D8D0EA",
    successBg: "#ECE8F6",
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
    card: "0 1px 2px rgba(68,59,120,.05), 0 6px 18px rgba(68,59,120,.06)",
    raised: "0 4px 10px rgba(68,59,120,.08), 0 18px 38px rgba(68,59,120,.13)",
  },
} as const;

export type DesignTokens = typeof tokens;
