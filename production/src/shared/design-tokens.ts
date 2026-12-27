/**
 * SaveGara design tokens — always-light premium marketplace (70% premium, 20% lifestyle, 10% playful).
 * Professional blue/white base, navy text, SaveGara green primary,
 * orange/gold only for discounts, urgency and the Grab action.
 * Forced light on every device, including phone dark mode:
 * deals are money, and money needs trust.
 */
export const tokens = {
  color: {
    bg: "#f4f7fb",
    bgSoft: "#eef3f9",
    surface: "#ffffff",
    border: "#dde5ee",
    text: "#0f1f3d", // navy
    textMuted: "#5a6b82",
    navy: "#0b2a5b",
    navyDeep: "#071c3f",
    blue: "#1463d8",
    blueSoft: "#e8f0fd",
    sky: "#38b6e8",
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
  radius: { sm: "10px", md: "14px", lg: "20px", pill: "999px" },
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
    card: "0 2px 10px rgba(11, 42, 91, 0.07)",
    raised: "0 14px 34px rgba(11, 42, 91, 0.16)",
  },
} as const;

export type DesignTokens = typeof tokens;
