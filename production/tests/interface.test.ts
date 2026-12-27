import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  RADIUS_PRESETS_MI, convertRadius, presetLabel, effectiveRadius,
  switchRadiusUnit, parseStoredNearbyRadius, serializeNearbyRadius, planRails,
} from "../src/shared/interface";

describe("Nearby radius unit conversion + selection persistence", () => {
  it("presets are 1/3/5/10/25 miles with converted km labels", () => {
    expect([...RADIUS_PRESETS_MI]).toEqual([1, 3, 5, 10, 25]);
    expect(presetLabel(1, "mi")).toBe("3 mi");
    expect(presetLabel(1, "km")).toBe("4.8 km");
    expect(presetLabel(4, "km")).toBe("40.2 km");
  });

  it("switching mi→km keeps the same preset selected and same physical radius", () => {
    const mi = { unit: "mi" as const, presetIdx: 1, custom: "" }; // 3 mi
    const km = switchRadiusUnit(mi);
    expect(km.unit).toBe("km");
    expect(km.presetIdx).toBe(1); // selection not lost (was: 4.8 matched no chip)
    expect(effectiveRadius(km)).toEqual({ value: 4.8, unit: "km" });
    const back = switchRadiusUnit(km);
    expect(back).toEqual(mi);
    expect(effectiveRadius(back)).toEqual({ value: 3, unit: "mi" });
  });

  it("custom radius converts with the unit and wins over the preset", () => {
    const s = { unit: "mi" as const, presetIdx: 2, custom: "10" };
    expect(effectiveRadius(s)).toEqual({ value: 10, unit: "mi" });
    const km = switchRadiusUnit(s);
    expect(km.custom).toBe("16.1");
    expect(effectiveRadius(km)).toEqual({ value: 16.1, unit: "km" });
    expect(convertRadius(25, "mi", "km")).toBe(40.2); // not left as 25 km
  });

  it("persisted selection round-trips; malformed storage falls back safely", () => {
    const s = { unit: "km" as const, presetIdx: 3, custom: "" };
    expect(parseStoredNearbyRadius(serializeNearbyRadius(s))).toEqual(s);
    expect(parseStoredNearbyRadius(null)).toEqual({ unit: "mi", presetIdx: 2, custom: "" });
    expect(parseStoredNearbyRadius("not json")).toEqual({ unit: "mi", presetIdx: 2, custom: "" });
    expect(parseStoredNearbyRadius(JSON.stringify({ unit: "km", presetIdx: 99, custom: "x" })))
      .toEqual({ unit: "km", presetIdx: 2, custom: "" });
  });
});

describe("Homepage rails: no contradiction, no repetition", () => {
  const d = (id: string) => ({ id });
  const base = {
    filtersActive: false, sortIsDefault: true, totalLive: 20,
    biggest: [d("a"), d("b")], flash: [d("b"), d("c")], recommended: [d("a"), d("c"), d("e")],
  };

  it("dedupes across rails: a deal appears in at most one rail", () => {
    const rails = planRails(base);
    expect(rails.biggest.map((x) => x.id)).toEqual(["a", "b"]);
    expect(rails.flash.map((x) => x.id)).toEqual(["c"]);
    expect(rails.recommended.map((x) => x.id)).toEqual(["e"]);
  });

  it("hidden while search/filters active (never shows an excluded deal)", () => {
    expect(planRails({ ...base, filtersActive: true }))
      .toEqual({ biggest: [], flash: [], recommended: [] });
  });

  it("hidden at low inventory and under a non-default sort", () => {
    expect(planRails({ ...base, totalLive: 1 }).biggest).toEqual([]);
    expect(planRails({ ...base, totalLive: 3 }).recommended).toEqual([]);
    expect(planRails({ ...base, sortIsDefault: false }).flash).toEqual([]);
    expect(planRails({ ...base, totalLive: 4 }).biggest.length).toBe(2);
  });
});

describe("Interface source guards (landing fixes)", () => {
  const app = readFileSync(join(process.cwd(), "src/customer/App.tsx"), "utf8");
  const upgrade = readFileSync(join(process.cwd(), "src/customer/Upgrade.tsx"), "utf8");
  const css = readFileSync(join(process.cwd(), "src/customer/app.css"), "utf8");

  it("Home/logo reset filters and scroll to top everywhere they appear", () => {
    expect(app).toContain("const goHome = () => {");
    expect(app).toContain('setCategory("all");');
    expect(app).toContain('setSearch("");');
    expect(app).toContain('window.scrollTo({ top: 0, behavior: "smooth" });');
    // header logo, footer logo, main nav Home, bottom nav Home
    expect(app.match(/onClick=\{goHome\}/g)?.length).toBe(2);
    expect(app.match(/id === "home" \? goHome\(\)/g)?.length).toBe(2);
  });

  it("horizontal rails have scroll arrows; nav active state is instant", () => {
    expect(app).toContain("sg-rail-arrow");
    expect(app).toContain('ariaLabel="Quick filters"');
    expect(app).toContain('ariaLabel="Categories"');
    expect(css).toContain(".sg-rail-arrow");
    const mainNav = css.slice(css.indexOf(".sg-main-nav button {"), css.indexOf(".sg-main-nav button:hover"));
    expect(mainNav).not.toContain("transition:");
  });

  it("Nearby disabled states look disabled and controls are pill-sized", () => {
    expect(upgrade).toContain("sg-nearby-select");
    expect(upgrade).toContain("sg-nearby-custom");
    expect(upgrade).toContain("aria-busy={busy}");
    expect(css).toContain(".sg-btn-primary:disabled");
    expect(css).toContain(".sg-btn-ghost:disabled");
    expect(css).toContain("min-height: 48px");
  });

  it("footer reserves clearance so Ask SaveGara cannot overlap content", () => {
    expect(css).toContain("padding: 52px 20px 176px");
    expect(css).toContain(".sg-footer-inner { padding-bottom: 104px; }");
  });
});
