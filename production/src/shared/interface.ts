/** Pure interface helpers (unit-tested): Nearby radius presets/units and
 *  homepage rail planning. No DOM, no storage access here — callers pass
 *  values in, so behaviour is identical in browser and tests. */

export type RadiusUnit = "mi" | "km";

/** Canonical presets are miles (1/3/5/10/25 mi per spec). Selection is by
 *  preset INDEX, never by converted value, so switching mi⇄km keeps the
 *  same physical radius highlighted instead of losing the selection. */
export const RADIUS_PRESETS_MI = [1, 3, 5, 10, 25] as const;
export const KM_PER_MILE = 1.609344;

export function convertRadius(value: number, from: RadiusUnit, to: RadiusUnit): number {
  if (from === to) return value;
  const converted = from === "mi" ? value * KM_PER_MILE : value / KM_PER_MILE;
  return Math.round(converted * 10) / 10;
}

/** Chip label for a preset in the active unit, e.g. idx 1 → "3 mi" / "4.8 km". */
export function presetLabel(presetIdx: number, unit: RadiusUnit): string {
  const miles = RADIUS_PRESETS_MI[presetIdx] ?? RADIUS_PRESETS_MI[2];
  return unit === "mi" ? `${miles} mi` : `${convertRadius(miles, "mi", "km")} km`;
}

export interface NearbyRadiusState {
  unit: RadiusUnit;
  /** Index into RADIUS_PRESETS_MI, or null when a custom radius is used. */
  presetIdx: number | null;
  /** Custom radius text, expressed in `unit`. Empty = use preset. */
  custom: string;
}

export const DEFAULT_NEARBY_RADIUS: NearbyRadiusState = { unit: "mi", presetIdx: 2, custom: "" };

/** Effective radius to send to the API, in the active unit. A valid custom
 *  value wins; otherwise the selected preset (converted if unit is km). */
export function effectiveRadius(state: NearbyRadiusState): { value: number; unit: RadiusUnit } {
  const custom = parseFloat(state.custom);
  if (state.custom.trim() !== "" && Number.isFinite(custom) && custom > 0)
    return { value: custom, unit: state.unit };
  const miles = RADIUS_PRESETS_MI[state.presetIdx ?? 2] ?? RADIUS_PRESETS_MI[2];
  return { value: convertRadius(miles, "mi", state.unit), unit: state.unit };
}

/** Switch unit: preset identity (and therefore physical radius) is kept;
 *  a custom value is converted so it means the same distance. */
export function switchRadiusUnit(state: NearbyRadiusState): NearbyRadiusState {
  const unit: RadiusUnit = state.unit === "mi" ? "km" : "mi";
  const customValue = parseFloat(state.custom);
  const custom = state.custom.trim() !== "" && Number.isFinite(customValue)
    ? String(convertRadius(customValue, state.unit, unit))
    : state.custom;
  return { ...state, unit, custom };
}

export const NEARBY_RADIUS_STORAGE_KEY = "savegara.nearbyRadius.v1";

/** Validate a persisted radius selection; anything malformed → default. */
export function parseStoredNearbyRadius(raw: string | null): NearbyRadiusState {
  if (!raw) return { ...DEFAULT_NEARBY_RADIUS };
  try {
    const v = JSON.parse(raw) as Partial<NearbyRadiusState>;
    const unit: RadiusUnit = v.unit === "km" ? "km" : "mi";
    const presetIdx = typeof v.presetIdx === "number" &&
      Number.isInteger(v.presetIdx) && v.presetIdx >= 0 && v.presetIdx < RADIUS_PRESETS_MI.length
      ? v.presetIdx : null;
    const custom = typeof v.custom === "string" && /^[\d.]*$/.test(v.custom) ? v.custom : "";
    if (presetIdx === null && !custom) return { ...DEFAULT_NEARBY_RADIUS, unit };
    return { unit, presetIdx, custom };
  } catch {
    return { ...DEFAULT_NEARBY_RADIUS };
  }
}

export function serializeNearbyRadius(state: NearbyRadiusState): string {
  return JSON.stringify(state);
}

/* ---------------- homepage rails ---------------- */

export interface RailPlan<T extends { id: string }> {
  biggest: T[];
  flash: T[];
  recommended: T[];
}

/** Decide which homepage rails render, without contradiction or repetition:
 *  - hidden entirely while search/category/extra filters are active (a rail
 *    must never show a deal the active filter just excluded), or while a
 *    non-default sort already orders the main list that way;
 *  - hidden at very low inventory (≤3 live deals), where the same deal
 *    would repeat across Trending/Biggest/Recommended;
 *  - otherwise deduped across rails: a deal appears in at most one rail. */
export function planRails<T extends { id: string }>(opts: {
  filtersActive: boolean;
  sortIsDefault: boolean;
  totalLive: number;
  biggest: T[];
  flash: T[];
  recommended: T[];
}): RailPlan<T> {
  if (opts.filtersActive || !opts.sortIsDefault || opts.totalLive <= 3)
    return { biggest: [], flash: [], recommended: [] };
  const seen = new Set<string>();
  const take = (deals: T[]) => deals.filter((d) => {
    if (seen.has(d.id)) return false;
    seen.add(d.id);
    return true;
  });
  return {
    biggest: take(opts.biggest),
    flash: take(opts.flash),
    recommended: take(opts.recommended),
  };
}

/** Deterministic category order: canonical slug order first (so the rail
 *  never reshuffles between loads whatever sort_order rows carry), then
 *  admin-added categories by sortOrder, then name. Input is not mutated. */
export function stableCategoryOrder<T extends { slug: string; sortOrder?: number; name?: string }>(
  cats: T[], canonicalSlugs: string[],
): T[] {
  const rank = new Map(canonicalSlugs.map((slug, i) => [slug, i]));
  return [...cats].sort((a, b) => {
    const ra = rank.get(a.slug), rb = rank.get(b.slug);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return (a.sortOrder ?? 999) - (b.sortOrder ?? 999) ||
      (a.name ?? a.slug).localeCompare(b.name ?? b.slug);
  });
}

/** Carousel arrow target: always an item boundary (or the true end), never
 *  an arbitrary pixel step that leaves a chip/card half-clipped at the left.
 *  Advances about 60% of the viewport, snapped to the nearest item start. */
export function railTargetOffset(opts: {
  itemOffsets: number[]; current: number; viewport: number;
  maxScroll: number; direction: 1 | -1;
}): number {
  const { itemOffsets, current, viewport, maxScroll, direction } = opts;
  const max = Math.max(0, maxScroll);
  if (max === 0) return 0;
  const desired = current + direction * Math.max(120, viewport * 0.6);
  const boundaries = [...new Set([0, ...itemOffsets.map((x) => Math.min(max, Math.max(0, x))), max])]
    .sort((a, b) => a - b);
  const candidates = direction > 0
    ? boundaries.filter((x) => x > current + 4)
    : boundaries.filter((x) => x < current - 4);
  if (!candidates.length) return direction > 0 ? max : 0;
  return candidates.reduce((best, x) =>
    Math.abs(x - desired) < Math.abs(best - desired) ? x : best, candidates[0]);
}

/** Rail position feedback: thumb width/left as percentages of the track. */
export function railProgress(scrollLeft: number, clientWidth: number, scrollWidth: number) {
  if (scrollWidth <= clientWidth || clientWidth <= 0)
    return { thumbWidthPct: 100, thumbLeftPct: 0, scrollable: false };
  const thumbWidthPct = Math.max(12, (clientWidth / scrollWidth) * 100);
  const maxScroll = scrollWidth - clientWidth;
  const ratio = Math.min(1, Math.max(0, scrollLeft / maxScroll));
  return { thumbWidthPct, thumbLeftPct: ratio * (100 - thumbWidthPct), scrollable: true };
}
