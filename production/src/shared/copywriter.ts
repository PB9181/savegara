/**
 * Offer copywriter — honest scope: this is a rule/template assistant, NOT an
 * AI model. It only rearranges facts the vendor typed (title, area, prices,
 * inclusions) into clean deal copy. It invents no claims, reviews, ratings
 * or discounts; the vendor must check every line before publishing, and the
 * normal price still needs the price-proof attestation. A real AI provider
 * can replace generateCopy() later behind the same API shape.
 */
export interface CopyInput {
  businessName: string;
  title: string;
  category?: string;
  area?: string;
  normalPricePaisa?: number;
  dealPricePaisa?: number;
  inclusions?: string;
  tone?: "friendly" | "premium" | "urgent";
  language?: "en" | "roman_np";
}
export interface CopyVariant {
  label: string;
  title: string;
  description: string;
  terms: string;
  redemption: string;
}

const npr = (p?: number) => (p ? `NPR ${Math.round(p / 100).toLocaleString("en-IN")}` : "");
const clean = (s?: string) => (s ?? "").replace(/\s+/g, " ").trim().replace(/\.+$/, "");

export function generateCopy(input: CopyInput): { variants: CopyVariant[]; honestNote: string; discountPct: number | null } {
  const biz = clean(input.businessName) || "our venue";
  const item = clean(input.title) || "Special offer";
  const area = clean(input.area);
  const incl = clean(input.inclusions);
  const normal = input.normalPricePaisa ?? 0;
  const deal = input.dealPricePaisa ?? 0;
  const pct = normal > 0 && deal > 0 && deal < normal ? Math.round((1 - deal / normal) * 100) : null;
  const priceLine = pct
    ? `${npr(deal)} instead of ${npr(normal)} (${pct}% off)`
    : deal ? npr(deal) : "at the deal price shown";
  const where = area ? ` in ${area}` : "";
  const np = input.language === "roman_np";

  const variants: CopyVariant[] = np ? [
    {
      label: "Saral (Roman Nepali)",
      title: `${item}${where} — ${biz}`,
      description: `${biz}${where} ma ${item} ${priceLine} ma paunuhos.${incl ? ` Samabesh: ${incl}.` : ""} Quantity simit chha, SaveGara ma claim garera code dekhaunuhos.`,
      terms: `${incl ? `${incl}. ` : ""}Ek customer lai ek claim. Deal ko samaya bhitra matra lagu huncha.`,
      redemption: "SaveGara Wallet ko code counter ma dekhaunuhos; hami verify garera redeem garchhau.",
    },
    {
      label: "Chhoto ra mitho",
      title: `${pct ? `${pct}% off ` : ""}${item} — ${biz}${where}`,
      description: `Aja ko deal: ${item} ${priceLine}.${incl ? ` ${incl}.` : ""} Pahile claim garne le pahile paunchha.`,
      terms: "Claim garepachhi deal tapai ko lagi pakka huncha. Samaya sakiyepachhi code chaldaina.",
      redemption: "Wallet code dekhaunuhos, deal linuhos — sajilo chha.",
    },
  ] : [
    {
      label: "Friendly",
      title: `${item}${where} at ${biz}`,
      description: `Enjoy ${item.toLowerCase()} at ${biz}${where} for ${priceLine}.${incl ? ` Includes: ${incl}.` : ""} Claim on SaveGara, show your Wallet code, and you're entitled — quantity is limited, so grab it before it ends.`,
      terms: `${incl ? `${incl}. ` : ""}One active claim per customer. Valid only within the deal's dates, slots and branch shown.`,
      redemption: "Show your SaveGara Wallet code at the counter — we verify and redeem it on the spot.",
    },
    {
      label: input.tone === "premium" ? "Premium" : "Direct",
      title: `${pct ? `${pct}% off: ` : ""}${item} — ${biz}`,
      description: `${biz}${where} offers ${item.toLowerCase()} at ${priceLine}.${incl ? ` ${incl}.` : ""} No hidden charges: the price you see is the price for what's included above.`,
      terms: "Accepted claims are honoured at the terms shown when you claimed. Extra items are charged at normal menu/price-list rates.",
      redemption: "Present your Wallet code (or QR) on arrival. Pay any balance shown in your Wallet at the venue.",
    },
    {
      label: "Last-minute",
      title: `Last-minute: ${item}${where} — ${priceLine}`,
      description: `Limited quantity at ${biz}${where}: ${item.toLowerCase()} for ${priceLine}.${incl ? ` Includes ${incl.toLowerCase()}.` : ""} When the quantity or timer runs out, this price is gone.`,
      terms: `${incl ? `${incl}. ` : ""}First claimed, first served within published quantity/slot capacity.`,
      redemption: "Claim first, then show your Wallet code at the venue to redeem.",
    },
  ];
  return {
    variants,
    discountPct: pct,
    honestNote: "Template assistant, not an AI model: it only rewrites facts you typed and invents no claims. Check every line, keep prices truthful, and complete price proof before publishing.",
  };
}
