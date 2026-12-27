/** Pure layout helpers for the landing + deal-detail journey.
 *  Kept framework-free so the rules are unit-testable. */

export interface LayoutDeal {
  id: string;
  category?: string;
  categories?: string[];
}

/** Home grid: featured deal is shown wide above, so exclude it here and
 *  cap the first screenful at two compact rows (8). View All shows rest. */
export function homeGridDeals<T extends LayoutDeal>(
  deals: T[], featuredId: string | null, cap = 8,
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
