/**
 * Landing banner mosaic (1 Jan 2027, Silver): LetsDeal-style layout —
 * one big main banner plus four smaller tiles — SaveGara look/words.
 *
 * Every banner is built from real data only — a real deal (its photo,
 * title, % off and price), a real category with its live count, Plus
 * early access, or Deals near you. No invented discounts, prices,
 * clients or results. With no deals loaded, only the Plus/Nearby
 * banners show, so the landing never advertises offers that do not
 * exist.
 */
import { CATEGORIES, discountPct, formatNpr, type Deal } from "./api";

export type LandingBannerKind = "deal" | "category" | "plus" | "nearby";

export interface LandingBanner {
  id: string;
  kind: LandingBannerKind;
  kicker: string;
  title: string;
  text: string;
  cta: string;
  icon: string;
  imageUrl?: string;
  dealId?: string;
  categorySlug?: string;
  tone: "indigo" | "violet" | "deep" | "lavender";
}

export interface BannerLabels {
  biggestKicker: string;
  endingKicker: string;
  categoryKicker: string;
  plusKicker: string;
  plusTitle: string;
  plusText: string;
  plusCta: string;
  nearbyKicker: string;
  nearbyTitle: string;
  nearbyText: string;
  nearbyCta: string;
  grabCta: string;
  browseCta: string;
}

export const DEFAULT_BANNER_LABELS: BannerLabels = {
  biggestKicker: "Biggest saving",
  endingKicker: "Ending soon",
  categoryKicker: "Popular right now",
  plusKicker: "Members first",
  plusTitle: "Plus early access",
  plusText: "Members claim early. Normal deals never need a subscription.",
  plusCta: "See Plus",
  nearbyKicker: "Deals near you",
  nearbyTitle: "What's close today?",
  nearbyText: "Pick your area or use GPS — only deals inside your distance.",
  nearbyCta: "Find nearby deals",
  grabCta: "Grab deal",
  browseCta: "Browse deals",
};

export interface BannerCategoryCount {
  slug: string;
  label: string;
  icon?: string;
  dealCount: number;
}

const photoOf = (deal: Deal) => deal.photoUrl || deal.imageUrl || deal.photoUrls?.[0];
const live = (deal: Deal) => deal.quantityLeft > 0;

function dealBanner(
  deal: Deal, id: string, kicker: string, cta: string,
  tone: LandingBanner["tone"],
): LandingBanner {
  const pct = discountPct(deal);
  return {
    id, kind: "deal", kicker, cta, tone,
    title: deal.title,
    text: [
      pct > 0 ? `${pct}% off` : null,
      formatNpr(deal.dealPricePaisa),
      deal.vendorName || null,
    ].filter(Boolean).join(" · "),
    icon: CATEGORIES.find((c) => c.slug === deal.category)?.icon ?? "🎟️",
    imageUrl: photoOf(deal),
    dealId: deal.id,
  };
}

export function buildLandingBanners(
  deals: Deal[],
  categories: BannerCategoryCount[] = [],
  labels: BannerLabels = DEFAULT_BANNER_LABELS,
  now: number = Date.now(),
): LandingBanner[] {
  const banners: LandingBanner[] = [];
  const pool = deals.filter(live);

  // 1. Biggest real saving (photo first on ties, for a strong banner).
  const biggest = [...pool].sort((a, b) =>
    discountPct(b) - discountPct(a)
    || Number(Boolean(photoOf(b))) - Number(Boolean(photoOf(a))))[0];
  if (biggest && discountPct(biggest) > 0) {
    banners.push(dealBanner(biggest, "banner-biggest",
      labels.biggestKicker, labels.grabCta, "indigo"));
  }

  // 2. Top four categories by live deals become the 2x2 tiles, each
  // with a real photo from a deal in that category (biggest saving
  // first) and its real live count.
  const tones: LandingBanner["tone"][] = ["violet", "deep", "indigo", "lavender"];
  const topCategories = [...categories]
    .filter((c) => c.slug !== "all" && c.dealCount > 0)
    .sort((a, b) => b.dealCount - a.dealCount)
    .slice(0, 4);
  topCategories.forEach((category, index) => {
    const inCategory = pool
      .filter((d) => d.category === category.slug
        || d.categories?.includes(category.slug))
      .sort((a, b) => Number(Boolean(photoOf(b))) - Number(Boolean(photoOf(a)))
        || discountPct(b) - discountPct(a));
    banners.push({
      id: `banner-category-${category.slug}`, kind: "category",
      tone: tones[index % tones.length],
      kicker: labels.categoryKicker,
      title: category.label,
      text: `${category.dealCount} live deal${category.dealCount === 1 ? "" : "s"} right now`,
      cta: labels.browseCta,
      icon: category.icon
        ?? CATEGORIES.find((c) => c.slug === category.slug)?.icon ?? "🎟️",
      imageUrl: inCategory[0] ? photoOf(inCategory[0]) : undefined,
      categorySlug: category.slug,
    });
  });

  // 3. Fill empty mosaic slots only: soonest-ending real deal, then
  // the always-true Plus and Deals near you banners. With a main
  // deal + four categories the mosaic is full and these do not show.
  if (banners.length < 5) {
    const ending = pool
      .filter((d) => d.id !== biggest?.id && d.expiresAt
        && new Date(d.expiresAt).getTime() > now)
      .sort((a, b) =>
        new Date(a.expiresAt!).getTime() - new Date(b.expiresAt!).getTime())[0];
    if (ending) {
      banners.push(dealBanner(ending, "banner-ending",
        labels.endingKicker, labels.grabCta, "deep"));
    }
  }
  if (banners.length < 5) {
    banners.push({
      id: "banner-plus", kind: "plus", tone: "lavender",
      kicker: labels.plusKicker, title: labels.plusTitle,
      text: labels.plusText, cta: labels.plusCta, icon: "⭐",
    });
  }
  if (banners.length < 5) {
    banners.push({
      id: "banner-nearby", kind: "nearby", tone: "indigo",
      kicker: labels.nearbyKicker, title: labels.nearbyTitle,
      text: labels.nearbyText, cta: labels.nearbyCta, icon: "📍",
    });
  }

  return banners.slice(0, 5);
}
