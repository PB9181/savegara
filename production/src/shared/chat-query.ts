/** Exact deal-search understanding for Ask SaveGara.
 *
 * Silver's complaint (28 Dec 2026): "show me a deal that cost less than
 * 3500, more than 4000 but no filter shows all" — numbers in the question
 * were ignored and every live deal came back. This parser turns the words
 * into hard filters. The server applies ALL of them in SQL and, when
 * nothing matches, says so instead of showing unrelated deals.
 *
 * English + Roman Nepali + Devanagari (server transliterates Devanagari
 * words first; Devanagari digits are handled here). Amounts understand
 * 3,500 / Rs 3500 / NPR 3.5k / 3.5 hajar / 1 lakh.
 */
export interface ChatDealQuery {
  /** True when the message is a deal search (any filter or deal intent). */
  isDealSearch: boolean;
  priceMinPaisa?: number; priceMinStrict?: boolean;
  priceMaxPaisa?: number; priceMaxStrict?: boolean;
  discountMinPct?: number; discountMinStrict?: boolean;
  discountMaxPct?: number;
  ratingMin?: number;
  categorySlugs: string[];
  areas: string[];
  keywords: string[];
  bookableOnly?: boolean;
  slotDate?: string;        // YYYY-MM-DD (Nepal)
  slotFromTime?: string;    // HH:MM
  slotToTime?: string;      // HH:MM
  minQuantityLeft?: number;
  paymentMode?: "pay_at_venue" | "token" | "full_prepay";
  deliveryOnly?: boolean;
  plusOnly?: boolean;
  flashOnly?: boolean;
  endingWithinHours?: number;
  sort: "price_low" | "price_high" | "discount" | "ending" | "rating" | "trending";
  /** Human-readable filter chips, e.g. ["under NPR 3,500", "Spa & Wellness"]. */
  labels: string[];
  /** Set when filters contradict each other (e.g. under 3,500 AND over 4,000). */
  contradiction?: string;
}

const DEV_DIGITS = "०१२३४५६७८९";
export function normalizeChatText(raw: string): string {
  let s = raw.toLowerCase();
  s = s.replace(/[०-९]/g, (d) => String(DEV_DIGITS.indexOf(d)));
  s = s.replace(/(\d),(?=\d{3}\b)/g, "$1"); // 3,500 -> 3500 (repeat below)
  s = s.replace(/(\d),(?=\d{3}\b)/g, "$1");
  return s.replace(/\s+/g, " ").trim();
}

/** "3500", "3.5k", "3.5 hajar", "1 lakh", "rs 500" -> NPR number. */
function amountValue(num: string, unit?: string): number {
  let v = parseFloat(num);
  if (!Number.isFinite(v)) return NaN;
  const u = (unit ?? "").toLowerCase();
  if (u === "k" || u.startsWith("hajar") || u.startsWith("hajaar") || u === "thousand") v *= 1_000;
  else if (u.startsWith("lakh") || u.startsWith("lac")) v *= 100_000;
  return v;
}
const AMT = String.raw`(?:rs\.?|npr|rupaiya|rupees?)?\s*(\d+(?:\.\d+)?)\s*(k|hajar|hajaar|thousand|lakh|lac)?\b`;
const nprLabel = (n: number) => `NPR ${Math.round(n).toLocaleString("en-IN")}`;

/** Category synonyms -> slug. Checked as whole words/phrases. */
export const CHAT_CATEGORY_SYNONYMS: Record<string, string[]> = {
  dental: ["dental", "dentist", "teeth", "tooth", "daat", "dant"],
  health: ["health", "clinic", "doctor", "hospital", "checkup", "check-up", "lab test", "pharmacy"],
  food: ["food", "restaurant", "cafe", "coffee", "pizza", "burger", "momo", "khana", "dining", "bakery", "lunch", "dinner", "breakfast"],
  spa: ["spa", "massage", "sauna", "wellness"],
  stays: ["hotel", "stay", "stays", "resort", "room", "lodge", "homestay"],
  education: ["education", "course", "class", "training", "tuition", "language"],
  schools: ["school", "schools", "admission"],
  recreation: ["recreation", "park", "fun", "adventure", "rafting", "bungee"],
  groceries: ["grocery", "groceries", "supermarket", "kirana", "vegetable", "fruits"],
  salon: ["salon", "haircut", "hair", "barber", "facial"],
  fitness: ["fitness", "gym", "yoga", "zumba", "workout"],
  transport: ["bus", "flight", "airline", "airlines", "ticket to pokhara"],
  lifestyle: ["lifestyle"],
  fashion: ["fashion", "clothes", "clothing", "shoes", "kurta", "saree"],
  beauty: ["beauty", "makeup", "nails", "manicure", "pedicure"],
  electronics: ["electronics", "mobile", "phone", "laptop", "tv", "gadget"],
  entertainment: ["entertainment", "movie", "cinema", "concert", "game", "bowling"],
  travel: ["travel", "tour", "trek", "trekking", "package tour", "holiday"],
};
export const CHAT_CATEGORY_LABELS: Record<string, string> = {
  dental: "Dental", health: "Health", food: "Food & Drink", spa: "Spa & Wellness",
  stays: "Stays", education: "Education", schools: "Schools", recreation: "Recreation",
  groceries: "Groceries", salon: "Salon", fitness: "Fitness", transport: "Bus & Airlines",
  lifestyle: "Lifestyle", fashion: "Fashion", beauty: "Beauty",
  electronics: "Electronics", entertainment: "Entertainment", travel: "Travel",
};

/** Known Kathmandu Valley / Nepal areas customers type. Server also matches
 *  live branch area/tole/municipality text, so new areas work without code. */
export const CHAT_KNOWN_AREAS = [
  "thamel", "new road", "baneshwor", "boudha", "patan", "lalitpur", "bhaktapur",
  "kirtipur", "balaju", "kalanki", "gongabu", "maharajgunj", "lazimpat", "durbarmarg",
  "durbar marg", "tripureshwor", "koteshwor", "chabahil", "gaushala", "sundhara",
  "asone", "indrachowk", "jhamsikhel", "pulchowk", "jawalakhel", "sanepa", "balkhu",
  "pokhara", "chitwan", "butwal", "dharan", "biratnagar", "hetauda", "nepalgunj",
  "kathmandu",
];

function nepalDatePlus(days: number, now = new Date()): string {
  const npt = new Date(now.getTime() + (5 * 60 + 45) * 60_000);
  npt.setUTCDate(npt.getUTCDate() + days);
  return npt.toISOString().slice(0, 10);
}

export function parseChatDealQuery(rawInput: string, opts: {
  knownAreas?: string[]; now?: Date;
} = {}): ChatDealQuery {
  const msg = normalizeChatText(rawInput);
  const q: ChatDealQuery = { isDealSearch: false, categorySlugs: [], areas: [],
    keywords: [], sort: "trending", labels: [] };
  const has = (...ws: string[]) => ws.some((w) => msg.includes(w));
  const word = (w: string) =>
    new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(msg);

  // ---- discount % first, so "30% off" is never read as a price ----
  let rest = msg;
  const discountPatterns: [RegExp, "min" | "minStrict" | "max"][] = [
    [new RegExp(String.raw`(?:at least|minimum|min\.?|kamti ma|kam se kam)\s*(\d+(?:\.\d+)?)\s*(?:%|percent|pratishat)\s*(?:off|discount|chhut)?`), "min"],
    [new RegExp(String.raw`(?:more than|over|above|bhanda (?:badi|mathi|dherai)|>)\s*(\d+(?:\.\d+)?)\s*(?:%|percent|pratishat)\s*(?:off|discount|chhut)?`), "minStrict"],
    [new RegExp(String.raw`(\d+(?:\.\d+)?)\s*(?:%|percent|pratishat)\s*(?:off|discount|chhut)\s*(?:or more|bhanda badi|plus|\+)`), "min"],
    [new RegExp(String.raw`(\d+(?:\.\d+)?)\s*(?:%|percent|pratishat)\s*(?:bhanda badi|bhanda mathi)`), "minStrict"],
    [new RegExp(String.raw`(?:up to|at most|maximum|max\.?)\s*(\d+(?:\.\d+)?)\s*(?:%|percent|pratishat)\s*(?:off|discount|chhut)?`), "max"],
    [new RegExp(String.raw`(\d+(?:\.\d+)?)\s*(?:%|percent|pratishat)\s*(?:off|discount|chhut)\b`), "min"],
  ];
  for (const [re, kind] of discountPatterns) {
    const m = rest.match(re);
    if (!m) continue;
    const pct = parseFloat(m[1]);
    if (pct > 0 && pct < 100) {
      if (kind === "max") q.discountMaxPct = pct;
      else { q.discountMinPct = pct; q.discountMinStrict = kind === "minStrict"; }
      rest = rest.replace(m[0], " ");
      break;
    }
  }
  if (q.discountMinPct != null)
    q.labels.push(`${q.discountMinStrict ? "more than " : "at least "}${q.discountMinPct}% off`);
  if (q.discountMaxPct != null) q.labels.push(`up to ${q.discountMaxPct}% off`);

  // ---- rating ----
  const rating = rest.match(/(?:at least|minimum|more than|over|above)?\s*(\d(?:\.\d)?)\s*(?:star|stars|rating)\b/)
    ?? rest.match(/rating\s*(?:at least|minimum|more than|over|above)?\s*(\d(?:\.\d)?)/);
  if (rating && parseFloat(rating[1]) >= 1 && parseFloat(rating[1]) <= 5) {
    q.ratingMin = parseFloat(rating[1]);
    q.labels.push(`rated ${q.ratingMin}★ and up`);
    rest = rest.replace(rating[0], " ");
  }

  // ---- price: between first, then less/more, then exact ----
  const setMax = (n: number, strict: boolean) => {
    const paisa = Math.round(n * 100);
    if (q.priceMaxPaisa == null || paisa < q.priceMaxPaisa ||
        (paisa === q.priceMaxPaisa && strict)) {
      q.priceMaxPaisa = paisa; q.priceMaxStrict = strict;
    }
  };
  const setMin = (n: number, strict: boolean) => {
    const paisa = Math.round(n * 100);
    if (q.priceMinPaisa == null || paisa > q.priceMinPaisa ||
        (paisa === q.priceMinPaisa && strict)) {
      q.priceMinPaisa = paisa; q.priceMinStrict = strict;
    }
  };
  const between = rest.match(new RegExp(
    String.raw`(?:between|from)?\s*${AMT}\s*(?:and|to|-|–|dekhi)\s*${AMT}\s*(?:samma|bhitra|range)?`));
  // Only treat "X-Y / X to Y" as a range when the message hints at price or
  // a range word — otherwise "2 people" style numbers could misfire.
  const betweenIsPrice = between && (/(between|dekhi|samma|range|price|budget|rs|npr|rupee|rupaiya)/.test(msg)
    || /\d\s*-\s*\d/.test(msg));
  if (between && betweenIsPrice) {
    const a = amountValue(between[1], between[2]);
    const b = amountValue(between[3], between[4]);
    if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0) {
      setMin(Math.min(a, b), false); setMax(Math.max(a, b), false);
      rest = rest.replace(between[0], " ");
    }
  }
  const priceRules: [RegExp, "maxStrict" | "max" | "minStrict" | "min" | "exact"][] = [
    [new RegExp(String.raw`(?:less than|under|below|cheaper than|kamti|bhanda (?:kam|sasto|tala)|<)\s*${AMT}`), "maxStrict"],
    [new RegExp(String.raw`${AMT}\s*(?:bhanda (?:kam|sasto|tala)|bhanda muni)`), "maxStrict"],
    [new RegExp(String.raw`(?:up to|at most|maximum|max\.?|budget(?: is| of)?|within|samma)\s*${AMT}`), "max"],
    [new RegExp(String.raw`(?:more than|over|above|greater than|bhanda (?:badi|mathi|mahango)|>)\s*${AMT}`), "minStrict"],
    [new RegExp(String.raw`${AMT}\s*(?:bhanda (?:badi|mathi|mahango))`), "minStrict"],
    [new RegExp(String.raw`(?:at least|minimum|min\.?|starting (?:at|from)|from)\s*${AMT}`), "min"],
    [new RegExp(String.raw`(?:exactly|price (?:is|of)?|=)\s*${AMT}`), "exact"],
  ];
  for (const [re, kind] of priceRules) {
    let m: RegExpMatchArray | null;
    // A message can carry both a floor and a ceiling; apply every match.
    while ((m = rest.match(re)) !== null) {
      const n = amountValue(m[1], m[2]);
      if (!Number.isFinite(n) || n <= 0) { rest = rest.replace(m[0], " "); continue; }
      if (kind === "maxStrict") setMax(n, true);
      else if (kind === "max") setMax(n, false);
      else if (kind === "minStrict") setMin(n, true);
      else if (kind === "min") setMin(n, false);
      else { setMin(n, false); setMax(n, false); }
      rest = rest.replace(m[0], " ");
    }
  }
  // Bare amount with price words: "deal 3500 ko", "3500 rupees deal".
  if (q.priceMinPaisa == null && q.priceMaxPaisa == null &&
      /(rs\.?|npr|rupee|rupaiya|price|budget|ko deal|ma deal)/.test(rest)) {
    const m = rest.match(new RegExp(AMT));
    if (m) {
      const n = amountValue(m[1], m[2]);
      if (Number.isFinite(n) && n >= 50) { setMax(n, false); rest = rest.replace(m[0], " "); }
    }
  }
  if (q.priceMinPaisa != null && q.priceMaxPaisa != null) {
    const lo = q.priceMinPaisa / 100, hi = q.priceMaxPaisa / 100;
    if (lo > hi || (lo === hi && (q.priceMinStrict || q.priceMaxStrict))) {
      q.contradiction =
        `No deal can be both ${q.priceMaxStrict ? "under" : "up to"} ${nprLabel(hi)} ` +
        `and ${q.priceMinStrict ? "over" : "at least"} ${nprLabel(lo)} at the same time. ` +
        `Tell me one side — for example “under ${nprLabel(hi)}” or “over ${nprLabel(lo)}” — ` +
        `or a range like “${nprLabel(Math.min(lo, hi))} to ${nprLabel(Math.max(lo, hi))}”.`;
    } else if (lo === hi) q.labels.push(`exactly ${nprLabel(lo)}`);
    else q.labels.push(`${nprLabel(lo)} – ${nprLabel(hi)}`);
  } else if (q.priceMaxPaisa != null) {
    q.labels.push(`${q.priceMaxStrict ? "under" : "up to"} ${nprLabel(q.priceMaxPaisa / 100)}`);
  } else if (q.priceMinPaisa != null) {
    q.labels.push(`${q.priceMinStrict ? "over" : "at least"} ${nprLabel(q.priceMinPaisa / 100)}`);
  }

  // ---- category / area / keywords ----
  for (const [slug, synonyms] of Object.entries(CHAT_CATEGORY_SYNONYMS)) {
    if (synonyms.some((s) => s.includes(" ") ? msg.includes(s) : word(s))) {
      q.categorySlugs.push(slug);
      q.labels.push(CHAT_CATEGORY_LABELS[slug] ?? slug);
    }
  }
  const areas = [...new Set([...(opts.knownAreas ?? []), ...CHAT_KNOWN_AREAS]
    .map((a) => a.toLowerCase().trim()).filter((a) => a.length >= 3))]
    .sort((a, b) => b.length - a.length);
  for (const area of areas) {
    if (area.includes(" ") ? msg.includes(area) : word(area)) {
      if (!q.areas.includes(area)) {
        q.areas.push(area);
        q.labels.push(`in ${area.replace(/\b\w/g, (ch) => ch.toUpperCase())}`);
      }
    }
  }
  // "kathmandu" alone is the whole launch city — only an area filter when
  // paired with a neighbourhood or "in kathmandu" phrasing is still fine to
  // keep: branch city text matches it. Keep it; SQL matches city too.

  // ---- slots / bookable / date / time ----
  const now = opts.now ?? new Date();
  if (has("bookable", "time slot", "slots", "slot chha", "slot cha", "appointment", "booking slot"))
    q.bookableOnly = true;
  if (word("today") || word("aaja") || has("tonight", "aaja beluka")) {
    q.slotDate = nepalDatePlus(0, now); q.bookableOnly = q.bookableOnly ?? undefined;
    q.labels.push("today");
  } else if (word("tomorrow") || word("bholi")) {
    q.slotDate = nepalDatePlus(1, now); q.labels.push("tomorrow");
  } else {
    const inDays = msg.match(/in (\d+) days?/);
    if (inDays) {
      q.slotDate = nepalDatePlus(Math.min(60, parseInt(inDays[1])), now);
      q.labels.push(`in ${inDays[1]} days`);
    }
  }
  const timeMatch = msg.match(/(?:after|from|baje pachhi|pachhi)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje)?/)
    ?? msg.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*(?:slot|booking|pachhi|after)/);
  if (timeMatch && q.bookableOnly) {
    let h = parseInt(timeMatch[1]);
    const mins = timeMatch[2] ?? "00";
    const ap = timeMatch[3];
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    if (!ap && h <= 8) h += 12; // "5 baje pachhi" = evening in practice
    if (h >= 0 && h <= 23) {
      q.slotFromTime = `${String(h).padStart(2, "0")}:${mins}`;
      q.labels.push(`slot from ${q.slotFromTime}`);
    }
  }
  if (has("morning", "bihana")) { q.slotToTime = "12:00"; q.bookableOnly = true; q.labels.push("morning slot"); }
  if (has("evening", "beluka")) { q.slotFromTime = q.slotFromTime ?? "16:00"; q.bookableOnly = true; q.labels.push("evening slot"); }
  if (q.slotDate && has("slot", "book", "appointment")) q.bookableOnly = true;
  if (q.bookableOnly && !q.labels.some((l) => l.includes("slot")))
    q.labels.push("bookable slots");

  // ---- quantity / people ----
  const people = msg.match(/(?:for|group of|party of)\s*(\d+)\s*(?:people|person|persons|jana|pax)/)
    ?? msg.match(/(\d+)\s*(?:people|jana)\b/);
  if (people) {
    q.minQuantityLeft = Math.min(100, parseInt(people[1]));
    q.labels.push(`for ${q.minQuantityLeft} people`);
  }
  const left = msg.match(/(?:at least|minimum)\s*(\d+)\s*(?:left|remaining|quantity)/);
  if (left) q.minQuantityLeft = Math.max(q.minQuantityLeft ?? 0, parseInt(left[1]));

  // ---- payment / delivery / plus / flash / ending ----
  if (has("pay at venue", "pay-at-venue", "venue ma tirne", "cash at venue")) {
    q.paymentMode = "pay_at_venue"; q.labels.push("pay at venue");
  } else if (has("token deal", "token payment", "token tirera")) {
    q.paymentMode = "token"; q.labels.push("token via SaveGara");
  } else if (has("full prepay", "prepay", "full payment", "purai tirera")) {
    q.paymentMode = "full_prepay"; q.labels.push("full prepay");
  }
  if (has("delivery", "home delivery", "ghar ma", "pathao", "indrive")) {
    q.deliveryOnly = true; q.labels.push("delivery");
  }
  if (has("plus only", "member only", "members only", "plus member deal")) {
    q.plusOnly = true; q.labels.push("Plus members");
  }
  if (has("flash deal", "flash sale", "flash")) { q.flashOnly = true; q.labels.push("flash deals"); }
  const ending = msg.match(/ending (?:in|within) (\d+)\s*(hours?|days?)/);
  if (ending) {
    q.endingWithinHours = parseInt(ending[1]) * (ending[2].startsWith("day") ? 24 : 1);
    q.labels.push(`ending within ${ending[1]} ${ending[2]}`);
  } else if (has("ending soon", "last minute", "last-minute", "sakina lagyo")) {
    q.sort = "ending"; q.labels.push("ending soon");
  }

  // ---- sort intent ----
  if (has("cheapest", "sasto", "lowest price", "sabai bhanda sasto")) { q.sort = "price_low"; q.labels.push("cheapest (sasto) first"); }
  else if (has("most expensive", "mahango", "highest price", "premium deal")) q.sort = "price_high";
  else if (has("biggest discount", "highest discount", "most discount", "dherai chhut")) { q.sort = "discount"; q.labels.push("biggest discount first"); }
  else if (has("top rated", "best rated", "highest rated", "ramro rating")) { q.sort = "rating"; q.labels.push("top rated first"); }
  else if (has("newest", "latest deal", "naya deal")) q.sort = "trending";

  // ---- leftover keywords (title/vendor search), minus filter words ----
  const stop = new Set(["deal", "deals", "offer", "offers", "show", "me", "please", "want",
    "need", "any", "the", "for", "near", "chha", "cha", "kati", "price", "under", "over",
    "less", "more", "than", "between", "and", "with", "without", "today", "tomorrow",
    "aaja", "bholi", "sasto", "cheapest", "discount", "off", "percent", "slot", "slots",
    "bookable", "booking", "book", "people", "person", "rating", "rated", "star", "stars",
    "ending", "soon", "last", "minute", "flash", "delivery", "plus", "member", "members",
    "only", "pay", "venue", "token", "prepay", "full", "at", "least", "most", "up", "to",
    "from", "in", "on", "of", "a", "an", "is", "are", "there", "give", "find", "search",
    "list", "all", "some", "good", "best", "top", "biggest", "highest", "lowest", "newest",
    "latest", "morning", "evening", "bihana", "beluka", "baje", "pachhi", "bhanda", "kam",
    "badi", "mathi", "tala", "samma", "dekhi", "rupaiya", "rupees", "rupee", "npr", "rs",
    "hajar", "lakh", "thousand", "exactly", "budget", "within", "above", "below", "cheaper",
    "mahango", "chhut", "pratishat", "jana", "left", "remaining", "quantity", "minimum",
    "maximum", "max", "min", "after", "hours", "hour", "days", "day", "ko", "ma", "ra",
    "malai", "chahiyo", "dinus", "herne", "khojne", "available", "availability",
    "sabai", "cost", "costs", "priced", "buy", "get", "looking", "look", "which", "where",
    "when", "how", "much", "many", "got", "have", "has", "can", "could", "would",
    "you", "your", "our", "this", "that", "these", "those", "one", "ones", "thing",
    "things", "something", "anything", "everything", "around", "nearby", "close"]);
  const synonymWords = new Set(Object.values(CHAT_CATEGORY_SYNONYMS).flat()
    .flatMap((s) => s.split(" ")));
  const areaWords = new Set(q.areas.flatMap((a) => a.split(" ")));
  q.keywords = rest.replace(/[^a-z0-9\s]/g, " ").split(/\s+/)
    .filter((t) => t.length >= 3 && !stop.has(t) && !synonymWords.has(t) &&
      !areaWords.has(t) && !/^\d+$/.test(t))
    .slice(0, 4);

  q.isDealSearch = Boolean(
    q.priceMinPaisa != null || q.priceMaxPaisa != null ||
    q.discountMinPct != null || q.discountMaxPct != null || q.ratingMin != null ||
    q.categorySlugs.length || q.areas.length || q.bookableOnly || q.slotDate ||
    q.minQuantityLeft || q.paymentMode || q.deliveryOnly || q.plusOnly ||
    q.flashOnly || q.endingWithinHours ||
    has("deal", "offer", "cheapest", "sasto", "ending", "last minute", "discount"));
  return q;
}
