/** Pure layout helpers for the landing + deal-detail journey.
 *  Kept framework-free so the rules are unit-testable. */

export interface LayoutDeal {
  id: string;
  category?: string;
  categories?: string[];
}

/** Customer deal lists use numbered pagination — never Load more /
 *  infinite append. Desktop shows max 12/page; smaller screens
 *  (<= 760px, the two-column mobile grid) show max 6/page
 *  (Silver, 29 Dec 2026). */
export const DEAL_PAGE_SIZE = 12;
export const DEAL_PAGE_SIZE_DESKTOP = 12;
export const DEAL_PAGE_SIZE_SMALL_SCREEN = 6;
export const DEAL_SMALL_SCREEN_MAX_WIDTH = 760;
/** Today's best steals on Home: 8 cards on a large screen, 4 on a
 *  smaller screen. The Deals tab keeps the normal page size. */
export const BEST_STEALS_DESKTOP = 8;
export const BEST_STEALS_SMALL_SCREEN = 4;

export function bestStealsCapForWidth(width: number): number {
  return Number.isFinite(width) && width <= DEAL_SMALL_SCREEN_MAX_WIDTH
    ? BEST_STEALS_SMALL_SCREEN : BEST_STEALS_DESKTOP;
}

export function dealPageSizeForWidth(width: number): number {
  return Number.isFinite(width) && width <= DEAL_SMALL_SCREEN_MAX_WIDTH
    ? DEAL_PAGE_SIZE_SMALL_SCREEN : DEAL_PAGE_SIZE_DESKTOP;
}

/** Keep the first visible deal in view when the screen crosses the
 *  breakpoint (e.g. desktop page 3 of 12 -> small-screen page 5 of 6). */
export function remapDealPage(page: number, fromPageSize: number,
  toPageSize: number, total?: number): number {
  const from = Math.max(1, Math.trunc(fromPageSize) || DEAL_PAGE_SIZE_DESKTOP);
  const to = Math.max(1, Math.trunc(toPageSize) || DEAL_PAGE_SIZE_DESKTOP);
  const firstIndex = (Math.max(1, Math.trunc(page) || 1) - 1) * from;
  const remapped = Math.floor(firstIndex / to) + 1;
  return total === undefined ? remapped : clampDealPage(remapped, total, to);
}

export function dealPageCount(total: number, pageSize = DEAL_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / Math.max(1, pageSize)));
}

export function clampDealPage(page: number, total: number, pageSize = DEAL_PAGE_SIZE): number {
  const wanted = Number.isFinite(page) ? Math.trunc(page) : 1;
  return Math.min(dealPageCount(total, pageSize), Math.max(1, wanted));
}

/** Slice one page out of an already-loaded list (Nearby/Saved/Community
 *  helpers and tests). Server-paged lists use the same page size/offset. */
export function paginateDeals<T>(items: T[], page: number, pageSize = DEAL_PAGE_SIZE): {
  visible: T[]; page: number; totalPages: number; total: number; start: number; end: number;
} {
  const total = items.length;
  const safePage = clampDealPage(page, total, pageSize);
  const start = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const visible = items.slice((safePage - 1) * pageSize, safePage * pageSize);
  return { visible, page: safePage, totalPages: dealPageCount(total, pageSize),
    total, start, end: total === 0 ? 0 : start + visible.length - 1 };
}

/** Compact numbered pagination: 1 … 4 5 6 … 20. Always keeps first,
 *  last and the current neighbourhood reachable without a long row. */
export function paginationItems(page: number, totalPages: number): (number | "ellipsis")[] {
  const total = Math.max(1, Math.trunc(totalPages) || 1);
  const current = Math.min(total, Math.max(1, Math.trunc(page) || 1));
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = [...new Set([1, 2, current - 1, current, current + 1, total - 1, total])]
    .filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const out: (number | "ellipsis")[] = [];
  for (const n of pages) {
    if (out.length && typeof out[out.length - 1] === "number" &&
        n - (out[out.length - 1] as number) > 1) out.push("ellipsis");
    out.push(n);
  }
  return out;
}

/** Home grid helper retained for curated subsets: cap one list and
 *  optionally exclude the wide featured deal shown above it. */
export function homeGridDeals<T extends LayoutDeal>(
  deals: T[], featuredId: string | null, cap = DEAL_PAGE_SIZE,
): { visible: T[]; hiddenCount: number } {
  const rest = featuredId ? deals.filter((d) => d.id !== featuredId) : deals;
  return { visible: rest.slice(0, cap), hiddenCount: Math.max(0, rest.length - cap) };
}

/** Category carousels: only categories with enough live deals to scroll
 *  (>= min), biggest first, at most maxRails rails of maxPerRail cards. */
export function groupCategoryRails<T extends LayoutDeal>(
  deals: T[], min = 4, maxRails = 3, maxPerRail = 8,
): { slug: string; deals: T[] }[] {
  const bySlug = new Map<string, T[]>();
  for (const deal of deals) {
    const slugs = deal.categories?.length ? deal.categories
      : deal.category && deal.category !== "all" ? [deal.category] : [];
    for (const slug of slugs) {
      const list = bySlug.get(slug) ?? [];
      if (!list.some((d) => d.id === deal.id)) list.push(deal);
      bySlug.set(slug, list);
    }
  }
  return [...bySlug.entries()]
    .filter(([, list]) => list.length >= min)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .slice(0, maxRails)
    .map(([slug, list]) => ({ slug, deals: list.slice(0, maxPerRail) }));
}

/** Split vendor terms/inclusions text into included vs not-included lines.
 *  Honest parsing only: a line is "excluded" when the vendor said so. */
export function parseInclusions(terms?: string): { included: string[]; excluded: string[] } {
  if (!terms?.trim()) return { included: [], excluded: [] };
  const included: string[] = [];
  const excluded: string[] = [];
  for (const raw of terms.split(/\n|;/)) {
    const line = raw.replace(/^[\s•\-*✓✔]+/, "").trim();
    if (!line) continue;
    if (/^(not included|excludes?|excluding|does not include)\b/i.test(line)) {
      const cleaned = line.replace(/^(not included|excludes?|excluding|does not include)\s*[:\-]?\s*/i, "").trim();
      if (cleaned) excluded.push(cleaned);
    } else if (/\bnot included\b/i.test(line)) {
      excluded.push(line.replace(/\s*\(?not included\)?\s*/i, "").trim());
    } else {
      included.push(line);
    }
  }
  return { included, excluded };
}

export interface FaqInput {
  paymentMode: string;
  priceText: string;
  normalPriceText: string;
  quantityLeft: number;
  expiresText?: string;
  hasSlots: boolean;
  acceptRequired?: boolean;
  deliveryAvailable?: boolean;
  cancellationPolicy?: string;
  vendorName: string;
}

/** FAQs generated from the deal's real fields — no invented promises. */
export function buildDealFaqs(d: FaqInput): { q: string; a: string }[] {
  const faqs = [
    {
      q: "How do I use this deal?",
      a: d.hasSlots
        ? "Pick a time slot, grab the deal, then show your Wallet code or QR at the venue at your slot time. Accepted means you are entitled."
        : "Grab the deal, then show your Wallet code or QR at the venue. Accepted means you are entitled.",
    },
    {
      q: "When do I pay?",
      a: d.paymentMode === "pay_at_venue"
        ? `You pay ${d.priceText} at the venue (normal price ${d.normalPriceText}). Claiming is free and needs no subscription.`
        : `Money passes through SaveGara first, so the vendor is paid after you redeem. Deal price ${d.priceText} (normal price ${d.normalPriceText}).`,
    },
  ];
  if (d.acceptRequired) faqs.push({
    q: "Does the vendor need to accept my booking?",
    a: `${d.vendorName} confirms bookings. You will see the status in My Deals and get notified when accepted; if declined, your quantity/slot (and any points) are restored.`,
  });
  if (d.deliveryAvailable) faqs.push({
    q: "Can this be delivered?",
    a: "Yes — choose delivery when you grab the deal and estimate the rider fee before claiming. The fee depends on distance, rider and speed.",
  });
  faqs.push({
    q: "What if the vendor does not honour the deal?",
    a: "SaveGara Purchase Guarantee: if the vendor dishonours this deal, SaveGara refunds your token or rebooks you.",
  });
  if (d.cancellationPolicy) faqs.push({
    q: "What is the cancellation policy?", a: d.cancellationPolicy,
  });
  faqs.push({
    q: "How long is this offer available?",
    a: `${d.quantityLeft} left${d.expiresText ? ` · ${d.expiresText}` : ""}. When quantity runs out, the deal closes.`,
  });
  return faqs;
}
