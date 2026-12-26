/**
 * SaveGara design tokens — always-light, trustworthy, Groupon-style.
 * White/soft-grey base, navy text, SaveGara green primary,
 * orange/gold only for discounts, urgency and the Grab action.
 * Forced light on every device, including phone dark mode:
 * deals are money, and money needs trust.
 */
export const tokens = {
  color: {
    bg: "#ffffff",
    bgSoft: "#f6f7f8",
    surface: "#ffffff",
    border: "#e3e7ea",
    text: "#14213d", // navy
    textMuted: "#5b6b7a",
    primary: "#0a7a4b", // SaveGara green
    primaryDark: "#075e39",
    primarySoft: "#e6f4ec",
    accent: "#f26a1b", // orange: % OFF, ending soon, Grab only
    accentGold: "#e8a317",
    accentSoft: "#fdf0e6",
    danger: "#c0392b",
    warningBg: "#fff8e6",
    warningBorder: "#f0d48a",
    successBg: "#e6f4ec",
  },
  radius: { sm: "8px", md: "12px", lg: "16px", pill: "999px" },
  space: { xs: "4px", sm: "8px", md: "16px", lg: "24px", xl: "32px" },
  font: {
    family:
      "system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', sans-serif",
    sizeBody: "15px",
    sizeSmall: "13px",
    sizeTitle: "20px",
    sizeHero: "28px",
    weightBody: 400,
    weightStrong: 600,
    weightBold: 700,
  },
  shadow: {
    card: "0 1px 3px rgba(20, 33, 61, 0.08)",
    raised: "0 4px 16px rgba(20, 33, 61, 0.12)",
  },
} as const;

export type DesignTokens = typeof tokens;
