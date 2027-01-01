/** Admin-editable site text (Silver, 28 Dec 2026).
 *
 * Every customer/vendor-facing line that was written for the app lives
 * here with its default. Nexus → Settings → Site text edits overrides in
 * site_settings (key "site_texts"); the app reads the merged result from
 * /api/v1/site-status. Empty/reset = back to the default below. No Git
 * change is needed to change wording — this file only changes when a NEW
 * editable line is added.
 *
 * Templates may contain {placeholders}; the app fills them in.
 */
export interface SiteTextDef {
  key: string; label: string; group: string; default: string; multiline?: boolean;
}
const t = (key: string, label: string, group: string, def: string,
  multiline = false): SiteTextDef => ({ key, label, group, default: def, multiline });

export const SITE_TEXT_DEFS: SiteTextDef[] = [
  // ---- Header & navigation ----
  t("header.utilityLeft", "Top bar — left", "Header & navigation", "📍 Kathmandu Valley · Nepal's deals marketplace"),
  t("header.utilityRight", "Top bar — right", "Header & navigation", "✓ Verified redemption · ✓ Purchase Guarantee · No subscription for normal deals"),
  t("header.tagline", "Logo tagline", "Header & navigation", "Save gara · Nepal"),
  t("nav.home", "Nav — Home", "Header & navigation", "Home"),
  t("nav.categories", "Nav — Categories", "Header & navigation", "Categories"),
  t("nav.deals", "Nav — Deals", "Header & navigation", "Deals"),
  t("nav.rewards", "Nav — Rewards & Plus", "Header & navigation", "Rewards & Plus"),
  t("nav.myDeals", "Nav — My Deals", "Header & navigation", "My Deals"),
  t("nav.profile", "Nav — Profile", "Header & navigation", "Profile"),
  t("nav.sell", "Button — Sell on SaveGara", "Header & navigation", "Sell on SaveGara"),
  t("nav.signIn", "Button — Sign in", "Header & navigation", "Sign in"),

  // ---- Homepage hero ----
  t("hero.title", "Hero headline", "Homepage hero", "Great days out, for less. Save gara!"),
  t("hero.punch", "Hero punch line", "Homepage hero", "Real deals near you — grab, show your code, save."),
  t("hero.searchPlaceholder", "Search box placeholder", "Homepage hero", "Search spa, food, dental…"),
  t("hero.todayLabel", "Hero card — Today label", "Homepage hero", "Today on SaveGara"),
  t("hero.howLabel", "Hero card — How label", "Homepage hero", "How saving works"),
  t("hero.howTitle", "Hero card — How title", "Homepage hero", "Grab → Wallet code → Save"),
  t("hero.howText", "Hero card — How text", "Homepage hero", "Show your code or QR at the venue. Accepted means entitled.", true),
  t("hero.plusLabel", "Hero card — Plus label", "Homepage hero", "SaveGara Plus"),
  t("hero.plusTitle", "Hero card — Plus title", "Homepage hero", "Deals sabai bhanda agadi ⭐"),
  t("hero.plusText", "Hero card — Plus text", "Homepage hero", "Members claim early. Normal deals never need a subscription.", true),

  // ---- Landing banners (real deals/categories only) ----
  t("banner.biggestKicker", "Banner — Biggest saving kicker", "Landing banners", "Biggest saving"),
  t("banner.endingKicker", "Banner — Ending soon kicker", "Landing banners", "Ending soon"),
  t("banner.categoryKicker", "Banner — Popular category kicker", "Landing banners", "Popular right now"),
  t("banner.plusKicker", "Banner — Plus kicker", "Landing banners", "Members first"),
  t("banner.plusTitle", "Banner — Plus title", "Landing banners", "Plus early access"),
  t("banner.plusText", "Banner — Plus text", "Landing banners", "Members claim early. Normal deals never need a subscription.", true),
  t("banner.plusCta", "Banner — Plus button", "Landing banners", "See Plus"),
  t("banner.nearbyKicker", "Banner — Nearby kicker", "Landing banners", "Deals near you"),
  t("banner.nearbyTitle", "Banner — Nearby title", "Landing banners", "What's close today?"),
  t("banner.nearbyText", "Banner — Nearby text", "Landing banners", "Pick your area or use GPS — only deals inside your distance.", true),
  t("banner.nearbyCta", "Banner — Nearby button", "Landing banners", "Find nearby deals"),
  t("banner.grabCta", "Banner — Deal button", "Landing banners", "Grab deal"),
  t("banner.browseCta", "Banner — Category button", "Landing banners", "Browse deals"),

  // ---- Homepage sections ----
  t("home.categoriesTitle", "Categories heading", "Homepage sections", "Browse categories"),
  t("home.categoriesSub", "Categories sub-line", "Homepage sections", "Grocery, food, beauty, travel and more — tap to filter."),
  t("home.collectionsTitle", "Collections heading", "Homepage sections", "Collections for today"),
  t("home.collectionsSub", "Collections sub-line", "Homepage sections", "Curated ways in — tap one and the deals below follow."),
  t("home.featuredTitle", "Featured deal heading", "Homepage sections", "⭐ Featured deal"),
  t("home.featuredSub", "Featured deal sub-line", "Homepage sections", "Our pick right now — biggest saving, verified code."),
  t("home.todaysBestTitle", "Today's best deals heading", "Homepage sections", "Today's best steals"),
  t("home.biggestTitle", "Biggest discounts heading", "Homepage sections", "🔥 Biggest discounts"),
  t("home.biggestSub", "Biggest discounts sub-line", "Homepage sections", "Highest % off right now, calculated from real prices."),
  t("home.flashTitle", "Flash deals heading", "Homepage sections", "⚡ Flash deals"),
  t("home.flashSub", "Flash deals sub-line", "Homepage sections", "Short window, countdown running — when it's gone, it's gone."),
  t("home.recommendedTitle", "Recommended heading", "Homepage sections", "✨ Recommended for you"),
  t("home.categoryRailSub", "Category rail sub-line", "Homepage sections", "More in this category — swipe or use the arrows."),
  t("home.howTitle", "How it works heading", "Homepage sections", "How it works"),
  t("home.how1", "How it works — step 1", "Homepage sections", "Find a deal near you"),
  t("home.how2", "How it works — step 2", "Homepage sections", "Grab it — pick your time slot"),
  t("home.how3", "How it works — step 3", "Homepage sections", "Get your code in Wallet"),
  t("home.how4", "How it works — step 4", "Homepage sections", "Show code, save money"),
  t("home.emptyTitle", "No deals — heading", "Homepage sections", "No deals match those filters"),
  t("home.emptyText", "No deals — text", "Homepage sections", "Try a wider area, a higher max price, or clear the filters.", true),
  t("home.comingSoonCategory", "Category coming-soon label", "Homepage sections", "Coming soon"),
  t("home.seeAll", "See all deals link ({count})", "Homepage sections", "See all {count} deals →"),
  t("home.viewAll", "View all link", "Homepage sections", "View all →"),

  // ---- Collections ----
  t("collection.endingKicker", "Collection — Ending soon kicker", "Collections", "Last-minute"),
  t("collection.endingTitle", "Collection — Ending soon title", "Collections", "Ending soon"),
  t("collection.endingText", "Collection — Ending soon text", "Collections", "Offers nearest their end date first"),
  t("collection.dentalKicker", "Collection — Dental kicker", "Collections", "Big-ticket saving"),
  t("collection.dentalTitle", "Collection — Dental title", "Collections", "Dental & health"),
  t("collection.dentalText", "Collection — Dental text", "Collections", "Checkups and treatments for less"),
  t("collection.foodKicker", "Collection — Food kicker", "Collections", "Eat well"),
  t("collection.foodTitle", "Collection — Food title", "Collections", "Food & drink"),
  t("collection.foodText", "Collection — Food text", "Collections", "Food offers as vendors list them"),
  t("collection.plusKicker", "Collection — Plus kicker", "Collections", "Members first"),
  t("collection.plusTitle", "Collection — Plus title", "Collections", "Plus early access"),
  t("collection.plusText", "Collection — Plus text", "Collections", "Claim before everyone else"),

  // ---- Filters & search ----
  t("filters.area", "Filter — Area", "Filters & search", "Area"),
  t("filters.areaPlaceholder", "Filter — Area placeholder", "Filters & search", "Thamel, Patan…"),
  t("filters.maxPrice", "Filter — Max price", "Filters & search", "Max price"),
  t("filters.minDiscount", "Filter — Min discount", "Filters & search", "Min discount %"),
  t("filters.payment", "Filter — Payment", "Filters & search", "Payment"),
  t("filters.ending", "Filter — Ending", "Filters & search", "Ending"),
  t("filters.rating", "Filter — Verified rating", "Filters & search", "Verified rating"),
  t("filters.bookable", "Filter — Bookable slots", "Filters & search", "Bookable slots"),
  t("filters.clear", "Filter — Clear", "Filters & search", "Clear"),
  t("filters.any", "Filter — Any", "Filters & search", "Any"),
  t("search.liveCount", "Live search count ({count}, {term})", "Filters & search", "{count} matching deals for “{term}”"),
  t("search.viewResults", "Search — View results", "Filters & search", "View results ↓"),

  // ---- Nearby ----
  t("nearby.title", "Nearby heading", "Nearby", "📍 Deals near you"),
  t("nearby.help", "Nearby helper line", "Nearby",
    "Only deals inside your chosen distance are shown. Your location is never stored."),
  t("nearby.gpsButton", "Nearby — GPS button", "Nearby", "Use my GPS location"),
  t("nearby.searchArea", "Nearby — Search area button", "Nearby", "Search this area"),
  t("nearby.noPin", "Nearby — no map pin label", "Nearby", "No map pin yet"),

  // ---- Deal cards & detail ----
  t("deal.grab", "Button — Grab deal", "Deal cards & detail", "Grab deal"),
  t("deal.grabThis", "Button — Grab this deal", "Deal cards & detail", "Grab this deal"),
  t("deal.left", "Quantity left ({count})", "Deal cards & detail", "{count} left"),
  t("deal.about", "Deal page — About", "Deal cards & detail", "About this deal"),
  t("deal.included", "Deal page — What's included", "Deal cards & detail", "What's included"),
  t("deal.notIncluded", "Deal page — Not included", "Deal cards & detail", "Not included"),
  t("deal.howRedeem", "Deal page — How to redeem", "Deal cards & detail", "How to redeem"),
  t("deal.whereRedeem", "Deal page — Where to redeem", "Deal cards & detail", "Where to redeem"),
  t("deal.getDirections", "Deal page — Get directions", "Deal cards & detail", "Get directions ↗"),
  t("deal.questions", "Deal page — Questions", "Deal cards & detail", "Questions"),
  t("deal.moreVendor", "Deal page — More from vendor", "Deal cards & detail", "More from this vendor"),
  t("deal.similar", "Deal page — Similar deals", "Deal cards & detail", "Similar deals you may like"),
  t("deal.share", "Deal page — Share", "Deal cards & detail", "Share this deal"),
  t("deal.pickSlot", "Deal page — Pick a time slot", "Deal cards & detail", "Pick a time slot"),
  t("deal.guarantee", "Purchase Guarantee line", "Deal cards & detail",
    "🛡 Purchase Guarantee: if the vendor dishonours this deal, SaveGara refunds your token or rebooks you.", true),
  t("deal.payAtVenue", "Payment label — pay at venue", "Deal cards & detail", "Pay at venue"),
  t("deal.token", "Payment label — token", "Deal cards & detail", "Token via SaveGara"),
  t("deal.fullPrepay", "Payment label — full prepay", "Deal cards & detail", "Full prepay"),

  // ---- Wallet & profile ----
  t("wallet.title", "My Deals heading", "Wallet & profile", "My Deals"),
  t("wallet.empty", "My Deals — empty", "Wallet & profile", "No claims yet — grab a deal and your code appears here.", true),
  t("wallet.signIn", "My Deals — signed out", "Wallet & profile",
    "Sign in to see your claimed coupons, codes, slots and balances.", true),
  t("profile.title", "Profile greeting", "Wallet & profile", "Namaste 👋"),
  t("profile.verifyMobile", "Profile — Verify mobile", "Wallet & profile", "Verify mobile"),
  t("profile.signOut", "Profile — Sign out", "Wallet & profile", "Sign out"),

  // ---- Sign in & sign up ----
  t("auth.signInTitle", "Sign in heading", "Sign in & sign up", "Sign in"),
  t("auth.createTitle", "Create account heading", "Sign in & sign up", "Create account"),
  t("auth.forgot", "Forgot password link", "Sign in & sign up", "Forgot password?"),
  t("auth.addressTitle", "Signup address heading", "Sign in & sign up", "Enter your address"),
  t("auth.interestsTitle", "Signup interests heading", "Sign in & sign up", "🔔 What do you like?"),
  t("auth.agree", "Signup agreement line", "Sign in & sign up", "I agree to SaveGara terms & privacy policy."),

  // ---- Rewards & Plus ----
  t("rewards.kicker", "Rewards kicker", "Rewards & Plus", "🎁 Rewards"),
  t("rewards.title", "Rewards headline", "Rewards & Plus", "Play. Win. Save."),
  t("rewards.scratchTitle", "Scratch heading", "Rewards & Plus", "Scratch & Win"),
  t("rewards.scratchKicker", "Scratch kicker", "Rewards & Plus", "Every day"),
  t("rewards.wheelTitle", "Wheel heading", "Rewards & Plus", "Lucky Wheel"),
  t("rewards.wheelKicker", "Wheel kicker", "Rewards & Plus", "Free entry"),
  t("rewards.weeklyTitle", "Weekly Drop heading", "Rewards & Plus", "Weekly Drop"),
  t("rewards.monthlyTitle", "Monthly Drop heading", "Rewards & Plus", "Monthly Drop"),
  t("rewards.pointsEarn", "Points — Earn text", "Rewards & Plus",
    "Daily scratch · invite friends (+100 each after their first redemption) · approved spotted deal (+25) · guarantee credit.", true),
  t("rewards.pointsRedeem", "Points — Redeem text", "Rewards & Plus",
    "Grab a deal → tick Use points. 100 pts = NPR 10 off, blocks of 100, max 20% of the deal. Vendor is paid in full.", true),
  t("rewards.pointsReturned", "Points — Returned text", "Rewards & Plus",
    "Vendor declines or you cancel an eligible claim → redeemed points come back automatically.", true),
  t("plus.title", "Plus heading", "Rewards & Plus", "SaveGara Plus"),
  t("plus.bandText", "Plus band text (homepage)", "Rewards & Plus",
    "Deals sabai bhanda agadi — members get early access, member-only deals and a show-&-save QR card. Normal deals never need a subscription.", true),
  t("plus.bandButton", "Plus band button (homepage)", "Rewards & Plus", "⭐ SaveGara Plus — see benefits"),
  t("plus.join", "Plus — Join button", "Rewards & Plus", "Join Plus"),

  // ---- Invite & alerts ----
  t("invite.title", "Invite friends heading", "Invite & alerts", "🎁 Invite friends"),
  t("invite.text", "Invite friends text", "Invite & alerts",
    "Friend redeems first deal → you both get 100 points. We’ll notify you when they join and when points land.", true),
  t("alerts.title", "Deal alerts heading", "Invite & alerts", "🔔 Deal alerts"),

  // ---- Footer ----
  t("footer.about", "Footer — about text", "Footer",
    "Nepal's deals & coupons marketplace. Empty chairs, quiet tables and unsold slots — filled today, for less. Kathmandu Valley first.", true),
  t("footer.discover", "Footer — Discover", "Footer", "Discover"),
  t("footer.business", "Footer — For business", "Footer", "For business"),
  t("footer.alertsTitle", "Footer — alerts heading", "Footer", "Never miss a steal"),
  t("footer.alertsText", "Footer — alerts text", "Footer",
    "Set keyword & price alerts in your account and we will surface matching deals — no spam, normal deals never need a subscription.", true),
  t("footer.alertsButton", "Footer — alerts button", "Footer", "Set deal alerts"),
  t("footer.base", "Footer — base line ({year})", "Footer",
    "© {year} SaveGara · savegara.com · Kathmandu Valley first"),
  t("footer.slogan", "Footer — slogan", "Footer", "Save gara! 🇳🇵"),

  // ---- Ask SaveGara ----
  t("chat.title", "Chat title / button", "Ask SaveGara", "Ask SaveGara"),
  t("chat.greeting", "Chat first message", "Ask SaveGara",
    "Namaste! Ask me about live deals, claiming, Plus, points or Scratch & Win — type, or tap 🎤 and speak Nepali or English.", true),
  t("chat.placeholder", "Chat input placeholder", "Ask SaveGara", "Ask or speak… spa deal chha? / cheapest deals"),
  t("chat.checking", "Chat — checking line", "Ask SaveGara", "Checking live data…"),
  t("chat.humanTitle", "Chat — human help heading", "Ask SaveGara", "I can't fix this here — a person can."),
  t("chat.noMatch", "Chat — no exact match ({filters})", "Ask SaveGara",
    "No live deal matches {filters} right now. I only show exact matches — try widening the price or area.", true),
  t("chat.matchCount", "Chat — matches found ({count}, {filters})", "Ask SaveGara",
    "{count} live deal(s) match {filters}:", true),

  // ---- Coming soon ----
  t("comingSoon.title", "Coming soon heading", "Coming soon", "SaveGara is coming soon"),
  t("comingSoon.text", "Coming soon text", "Coming soon",
    "Vendors: list your first deal now, free, no binding period.", true),
  t("comingSoon.vendorButton", "Coming soon — vendor button", "Coming soon", "Join as Vendor"),
  t("comingSoon.ownerButton", "Coming soon — owner button", "Coming soon", "Owner sign in"),

  // ---- Vendor portal ----
  t("vendor.portalTitle", "Vendor portal title", "Vendor portal", "SaveGara Vendor Portal"),
  t("vendor.loginTitle", "Vendor login heading", "Vendor portal", "Vendor login"),
  t("vendor.apply", "Vendor — apply link", "Vendor portal", "New vendor? Join SaveGara"),
  t("vendor.bookings", "Vendor nav — Bookings", "Vendor portal", "Bookings"),
  t("vendor.offers", "Vendor nav — Offers", "Vendor portal", "Offers"),
  t("vendor.sales", "Vendor nav — Sales", "Vendor portal", "Sales"),
  t("vendor.business", "Vendor nav — Business", "Vendor portal", "Business"),
  t("vendor.whyTitle", "Vendor contract — Why heading", "Vendor portal", "Why SaveGara?"),
  // ---- Nexus Admin (Settings -> My account etc.) ----
  t("nexus.accountTitle", "Nexus account — heading (Your Nexus account)", "Nexus Admin", "Your Nexus account"),
  t("nexus.accountIntro", "Nexus account — text under heading", "Nexus Admin",
    "Current passwords can never be shown — only secure hashes are stored. Locked out? \"Forgot password?\" on the Nexus login emails a one-time reset link. Another Super Admin can issue a one-time token below as fallback.", true),
  t("nexus.changePasswordTitle", "Nexus account — Change password heading", "Nexus Admin", "Change password"),
  t("nexus.changePasswordHelp", "Nexus account — Change password help", "Nexus Admin",
    "You stay signed in here; every other session is signed out. Your current password cannot be shown — it is stored only as a secure hash.", true),
  t("nexus.sessionsTitle", "Nexus account — Sessions heading", "Nexus Admin", "Signed-in sessions & devices"),
  t("nexus.sessionsHelp", "Nexus account — Sessions help", "Nexus Admin",
    "Only open this if a device looks wrong. Revoking signs that device out immediately.", true),
  t("nexus.auditTitle", "Nexus — Audit log heading", "Nexus Admin", "Audit log — who did what"),
  t("nexus.auditHelp", "Nexus — Audit log help", "Nexus Admin",
    "Proof for money, contracts, takeover, password/2FA and vendor-status actions. Kept in the database (not Git), never auto-deleted; filters load one page at a time.", true),
  t("nexus.moneyTitle", "Nexus — Money heading", "Nexus Admin", "Money — accounting"),
  t("nexus.supportTitle", "Nexus — Support heading", "Nexus Admin", "Support"),
  t("nexus.customersTitle", "Nexus — Customers heading", "Nexus Admin", "Customers"),
  t("nexus.reviewTitle", "Nexus — Vendor review heading", "Nexus Admin", "Review: documents & price proof"),
];

export const SITE_TEXT_KEYS = new Set(SITE_TEXT_DEFS.map((d) => d.key));
export const SITE_TEXT_DEFAULTS: Record<string, string> =
  Object.fromEntries(SITE_TEXT_DEFS.map((d) => [d.key, d.default]));

/** Merge stored overrides over defaults; unknown keys and blanks ignored. */
export function mergeSiteTexts(overrides: unknown): Record<string, string> {
  const out = { ...SITE_TEXT_DEFAULTS };
  if (overrides && typeof overrides === "object") {
    for (const [k, v] of Object.entries(overrides as Record<string, unknown>)) {
      if (SITE_TEXT_KEYS.has(k) && typeof v === "string" && v.trim())
        out[k] = v.slice(0, 1000);
    }
  }
  return out;
}
/** Keep only real overrides (known key, non-empty, different from default). */
export function cleanSiteTextOverrides(input: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (input && typeof input === "object") {
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (!SITE_TEXT_KEYS.has(k) || typeof v !== "string") continue;
      const value = v.trim().slice(0, 1000);
      if (value && value !== SITE_TEXT_DEFAULTS[k]) out[k] = value;
    }
  }
  return out;
}
export function fillTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k) => k in vars ? String(vars[k]) : m);
}
