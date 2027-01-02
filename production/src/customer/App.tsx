import "./app.css";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ApiError,
  CATEGORIES,
  createClaim,
  deliveryQuote,
  customerLogin,
  customerLogout,
  redeemPasswordReset,
  requestPasswordReset,
  customerSignup,
  resendEmailVerification,
  customerPricePaisa,
  discountPct,
  fetchClaims,
  fetchDealDetail,
  fetchDeals,
  fetchMe,
  fetchPasswordResetStatus,
  formatNpr,
  sendOtp,
  verifyOtp,
  askSaveGara,
  enterDraw,
  escalateChat,
  fetchPlusMe,
  fetchPlusPlans,
  fetchRewardsMe,
  fetchSiteStatus,
  playScratch,
  subscribePlus,
  type ChatDeal,
  type PlusMe,
  type PlusPlans,
  type RewardsMe,
  type SiteStatus,
  type Claim,
  type Customer,
  type Deal,
  type DealsResult,
} from "../shared/api";
import { DealReviews, MyExtras, ReviewClaim } from "./Extras";
import { ReceiptsSection, ReceiptViewer, WalletReceiptLine } from "./Receipts";
import { LandingInfo, LuckyWheel, ScratchCard } from "./RewardsFx";
import { apiDelete, apiGet, apiPost } from "../shared/api";
import { QrCode } from "../shared/QrCode";
import { ClaimMessages } from "../shared/ClaimMessages";
import { Nearby, CategoriesPage, ReferralCard } from "./Upgrade";
import { encodePlusCode, isOutsideNepalPin, shortAreaLabel } from "../shared/address";
import { signupErrorMessage } from "../shared/signup-errors";
import { Countdown, DealCard } from "./DealCard";
import { cancelClaim, fetchAddresses, fetchCategories, fetchDeals as fetchDealsApi, fetchRecommendations, type ApiCategory, type SavedAddress } from "../shared/api";
import { planRails, railProgress, railTargetOffset, stableCategoryOrder } from "../shared/interface";
import { buildLandingBanners, type LandingBanner } from "../shared/banners";
import { buildDealFaqs, clampDealPage, groupCategoryRails, paginateDeals, parseInclusions, remapDealPage } from "../shared/layout";
import { DealPagination, useBestStealsCap, useDealPageSize } from "./Pagination";
import { OsmMap } from "../shared/OsmMap";
import { SiteTextProvider, useText } from "../shared/SiteText";
import { Honeypot, Turnstile, useTurnstileSiteKey } from "../shared/Turnstile";
import { getSpeechRecognitionCtor, pickTranscript, recognitionLangFor, speakText,
  speechRecognitionSupported, speechSynthesisSupported, stopSpeaking,
  type SpeechRecognitionLike, type VoiceLanguageMode } from "./voice";

type Tab = "home" | "deals" | "categories" | "rewards" | "wallet" | "profile";

const QUICK_FILTERS = [
  { id: "trending", label: "Trending" },
  { id: "discount", label: "Biggest steals" },
  { id: "ending", label: "Ending soon" },
  { id: "newest", label: "Newest" },
  { id: "price_low", label: "Price low → high" },
  { id: "rating", label: "Top rated" },
  { id: "savings", label: "Biggest saving NPR" },
  { id: "popularity", label: "Most popular" },
] as const;

/** Horizontal rail: arrows live in reserved gutters (never over content),
 *  clicks land exactly on item boundaries, edge fades + a progress thumb
 *  show how much more there is and where you are. */
function ScrollRail({ className, ariaLabel, children }: {
  className: string; ariaLabel: string; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ canLeft: false, canRight: false,
    thumbWidthPct: 100, thumbLeftPct: 0, scrollable: false });
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const progress = railProgress(el.scrollLeft, el.clientWidth, el.scrollWidth);
    const next = {
      canLeft: el.scrollLeft > 4,
      canRight: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
      ...progress,
    };
    setPos((prev) => prev.canLeft === next.canLeft && prev.canRight === next.canRight &&
      prev.thumbWidthPct === next.thumbWidthPct && prev.thumbLeftPct === next.thumbLeftPct &&
      prev.scrollable === next.scrollable ? prev : next);
  }, []);
  useEffect(() => {
    update();
    const el = ref.current;
    const ro = typeof ResizeObserver !== "undefined" && el
      ? new ResizeObserver(update) : null;
    if (el && ro) { ro.observe(el); [...el.children].forEach((c) => ro.observe(c)); }
    window.addEventListener("resize", update);
    return () => { ro?.disconnect(); window.removeEventListener("resize", update); };
  }, [update, children]);
  const nudge = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    const padLeft = parseFloat(getComputedStyle(el).paddingLeft || "0") || 0;
    const elRect = el.getBoundingClientRect();
    const itemOffsets = [...el.children].map((child) =>
      (child as HTMLElement).getBoundingClientRect().left - elRect.left
      + el.scrollLeft - padLeft);
    el.scrollTo({
      left: railTargetOffset({
        itemOffsets, current: el.scrollLeft, viewport: el.clientWidth,
        maxScroll: el.scrollWidth - el.clientWidth, direction: dir,
      }),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };
  const wrapClass = "sg-rail-wrap"
    + (pos.canLeft ? " can-left" : "") + (pos.canRight ? " can-right" : "");
  return (
    <div className={wrapClass}>
      <button type="button" className="sg-rail-arrow left" disabled={!pos.canLeft}
        aria-label={`Scroll ${ariaLabel} left`} onClick={() => nudge(-1)}>‹</button>
      <div ref={ref} className={`${className} sg-rail-track`} aria-label={ariaLabel}
        onScroll={update}>
        {children}
      </div>
      <button type="button" className="sg-rail-arrow right" disabled={!pos.canRight}
        aria-label={`Scroll ${ariaLabel} right`} onClick={() => nudge(1)}>›</button>
      {pos.scrollable && (
        <div className="sg-rail-progress" aria-hidden>
          <span style={{ width: `${pos.thumbWidthPct}%`, left: `${pos.thumbLeftPct}%` }} />
        </div>
      )}
    </div>
  );
}

/** Tasteful fade-in when a section enters the viewport. Falls back to
 *  visible immediately without IntersectionObserver / reduced motion. */
function Reveal({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined" ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => { if (entries.some((e) => e.isIntersecting)) { setVisible(true); io.disconnect(); } },
      { threshold: 0.08, rootMargin: "0px 0px -40px 0px" },
    );
    io.observe(el);
    const fallback = window.setTimeout(() => setVisible(true), 1200);
    return () => { io.disconnect(); window.clearTimeout(fallback); };
  }, []);
  return <div ref={ref} className={visible ? "sg-reveal is-visible" : "sg-reveal"}>{children}</div>;
}

/** Landing banner mosaic (Silver, 1 Jan 2027): LetsDeal-style
 *  layout — one big main banner left, four smaller tiles right in a
 *  2x2 grid (mobile: big banner full width, 2x2 tiles below).
 *  Content is real only (see shared/banners.ts): biggest-saving deal
 *  as the main banner, top categories as tiles, ending/Plus/Nearby
 *  only filling empty slots. */
function LandingBanners({ banners, onBanner }: {
  banners: LandingBanner[];
  onBanner: (banner: LandingBanner) => void;
}) {
  if (!banners.length) return null;
  return (
    <section className="sg-banners-wrap" aria-label="Featured on SaveGara">
      <div className={`sg-banners sg-banners-count-${banners.length}`}>
        {banners.map((banner, index) => (
          <button key={banner.id} type="button"
            className={`sg-landing-banner tone-${banner.tone} ${index === 0 ? "is-main" : "is-tile"}`}
            aria-label={`${banner.kicker}: ${banner.title}. ${banner.cta}`}
            onClick={() => onBanner(banner)}>
            {banner.imageUrl
              ? <img src={banner.imageUrl} alt="" loading="lazy"
                  width={960} height={720} decoding="async" />
              : <span className="sg-banner-icon" aria-hidden>{banner.icon}</span>}
            <span className="sg-banner-shade" aria-hidden />
            <span className="sg-banner-body">
              <small>{banner.kicker}</small>
              <strong>{banner.title}</strong>
              <span className="sg-banner-text">{banner.text}</span>
              <span className="sg-banner-cta">{banner.cta} →</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export default function App() {
  const [site, setSite] = useState<SiteStatus | null>(null);
  useEffect(() => { fetchSiteStatus().then(setSite).catch(() => setSite(null)); }, []);
  return (
    <SiteTextProvider texts={site?.texts}>
      <AppInner site={site} />
    </SiteTextProvider>
  );
}

function AppInner({ site }: { site: SiteStatus | null }) {
  const t = useText();
  const goVendor = () => { window.location.href = "/vendor"; };
  const goNexus = () => { window.location.href = "/nexus"; };
  const [tab, setTab] = useState<Tab>(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    // Nearby is a homepage section now, not a page: old ?tab=nearby links
    // land on Home and scroll to it (effect below).
    return (["home","deals","categories","rewards","wallet","profile"] as Tab[])
      .includes(t as Tab) ? t as Tab : "home";
  });
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "nearby") goNearby();
  }, []);
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get("search") ?? "");
  // Live search: input updates instantly, API/URL follow after a short
  // pause (250 ms) so results filter while typing without a request per
  // keystroke or needing Enter/Search.
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(t);
  }, [search]);
  const [category, setCategory] = useState(() => {
    const slug = new URLSearchParams(window.location.search).get("category") ?? "all";
    const parts = slug.split(",").map((x) => x.trim().toLowerCase())
      .filter((x) => /^[a-z0-9][a-z0-9-]{0,60}$/.test(x));
    return parts.length ? parts.join(",") : "all";
  });
  const [sort, setSort] = useState<(typeof QUICK_FILTERS)[number]["id"]>(() => {
    const q = new URLSearchParams(window.location.search).get("sort");
    return QUICK_FILTERS.some((f) => f.id === q)
      ? q as (typeof QUICK_FILTERS)[number]["id"] : "trending";
  });
  const [minRating, setMinRating] = useState("");
  const [deliveryOnly, setDeliveryOnly] = useState(false);
  const [plusOnly, setPlusOnly] = useState(false);
  const [area, setArea] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [minDiscount, setMinDiscount] = useState("");
  const [paymentMode, setPaymentMode] = useState("");
  const [bookableOnly, setBookableOnly] = useState(false);
  const [endingHours, setEndingHours] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [dealPage, setDealPage] = useState(() => {
    const page = parseInt(new URLSearchParams(window.location.search).get("page") ?? "1", 10);
    return Number.isFinite(page) && page > 0 ? page : 1;
  });
  // 6 deals/page on smaller screens, 12 on desktop; crossing the
  // breakpoint keeps the first visible deal in view.
  const dealPageSize = useDealPageSize();
  const bestStealsCap = useBestStealsCap();
  const prevDealPageSize = useRef(dealPageSize);
  useEffect(() => {
    const from = prevDealPageSize.current;
    if (from === dealPageSize) return;
    prevDealPageSize.current = dealPageSize;
    setDealPage((page) => remapDealPage(page, from, dealPageSize));
    setWalletPage((page) => remapDealPage(page, from, dealPageSize));
  }, [dealPageSize]);
  const [debouncedArea, setDebouncedArea] = useState("");
  const [debouncedMaxPrice, setDebouncedMaxPrice] = useState("");
  const [debouncedMinDiscount, setDebouncedMinDiscount] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedArea(area); setDebouncedMaxPrice(maxPrice); setDebouncedMinDiscount(minDiscount);
    }, 350);
    return () => window.clearTimeout(t);
  }, [area, maxPrice, minDiscount]);
  // Any search/category/filter/sort change starts again at page 1.
  // (Signature ref avoids resetting a ?page= deep link on first load.)
  const filterSignature = JSON.stringify([debouncedSearch, category, sort, deliveryOnly,
    plusOnly, debouncedArea, debouncedMaxPrice, debouncedMinDiscount, paymentMode,
    bookableOnly, endingHours, minRating]);
  const prevFilterSignature = useRef(filterSignature);
  useEffect(() => {
    if (prevFilterSignature.current !== filterSignature) {
      prevFilterSignature.current = filterSignature;
      setDealPage(1);
    }
  }, [filterSignature]);
  const [result, setResult] = useState<DealsResult | null>(null);
  const [selected, setSelected] = useState<Deal | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const pendingSaveRef = useRef<string | null>(null);
  const [user, setUser] = useState<Customer | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [showVerify, setShowVerify] = useState(false);
  const [claims, setClaims] = useState<Claim[] | null>(null);
  const [walletPage, setWalletPage] = useState(1);
  const [claimsError, setClaimsError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [openReceipt, setOpenReceipt] = useState<string | null>(null);
  const [ownerPreview, setOwnerPreview] = useState(false);
  // Footer/old-link Nearby must always land on the visible homepage
  // section: clear filters first (Nearby is hidden while filtering),
  // then scroll with retries while Home renders.
  const goNearby = () => {
    setSearch(""); setDebouncedSearch(""); setCategory("all"); setSort("trending");
    setDeliveryOnly(false); setPlusOnly(false); setArea(""); setMaxPrice("");
    setMinDiscount(""); setPaymentMode(""); setBookableOnly(false);
    setEndingHours(""); setMinRating(""); setDealPage(1); setSelected(null); setTab("home");
    [120, 400, 800].forEach((ms) => window.setTimeout(() =>
      document.getElementById("sg-nearby")?.scrollIntoView({ behavior: "smooth", block: "start" }), ms));
  };
  // Owner bypass for Coming Soon: a signed-in Nexus session previews the
  // real site; visitors see the gate. No secret in the URL.
  useEffect(() => {
    if (!site?.comingSoon) return;
    fetch("/api/v1/nexus/overview", { credentials: "include" })
      .then((r) => setOwnerPreview(r.ok)).catch(() => setOwnerPreview(false));
  }, [site?.comingSoon]);
  // Tab change starts at the top (Rewards/Wallet kept home scroll before).
  useEffect(() => { window.scrollTo({ top: 0 }); }, [tab]);
  // Deep links: tab/category/search/sort/deal live in the URL; Back works.
  const urlSyncSkip = useRef(true);
  const selectedId = selected?.id ?? null;
  useEffect(() => {
    const q = new URLSearchParams();
    if (tab !== "home") q.set("tab", tab);
    if (category !== "all") q.set("category", category);
    if (debouncedSearch) q.set("search", debouncedSearch);
    if (sort !== "trending") q.set("sort", sort);
    if (dealPage > 1) q.set("page", String(dealPage));
    if (selectedId) q.set("deal", selectedId);
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (ref) q.set("ref", ref);
    const url = q.toString() ? `/?${q.toString()}` : "/";
    if (urlSyncSkip.current) { urlSyncSkip.current = false; return; }
    if (url === window.location.pathname + window.location.search) return;
    // Push on view changes (Back returns), replace while typing search.
    if (debouncedSearch && document.activeElement?.getAttribute("aria-label") === "Search deals")
      window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
  }, [tab, category, debouncedSearch, sort, dealPage, selectedId]);
  useEffect(() => {
    const onPop = () => {
      const q = new URLSearchParams(window.location.search);
      const t = q.get("tab");
      setTab((["home","deals","categories","rewards","wallet","profile"] as Tab[])
        .includes(t as Tab) ? t as Tab : "home");
      if (t === "nearby") { goNearby(); return; }
      setCategory((q.get("category") ?? "all").split(",").map((x) => x.trim().toLowerCase())
        .filter((x) => /^[a-z0-9][a-z0-9-]{0,60}$/.test(x)).join(",") || "all");
      setSearch(q.get("search") ?? ""); setDebouncedSearch(q.get("search") ?? "");
      const sq = q.get("sort");
      setSort(QUICK_FILTERS.some((f) => f.id === sq)
        ? sq as (typeof QUICK_FILTERS)[number]["id"] : "trending");
      const page = parseInt(q.get("page") ?? "1", 10);
      setDealPage(Number.isFinite(page) && page > 0 ? page : 1);
      const dealId = q.get("deal");
      if (dealId) fetchDealDetail(dealId).then(setSelected).catch(() => setSelected(null));
      else setSelected(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const comingSoonGate = site?.comingSoon && !ownerPreview;

  const filtersActive = Boolean(debouncedSearch) || category !== "all" || deliveryOnly || plusOnly ||
    sort !== "trending" || Boolean(minRating) ||
    Boolean(area) || Boolean(maxPrice) || Boolean(minDiscount) || Boolean(paymentMode) ||
    bookableOnly || Boolean(endingHours);

  useEffect(() => {
    let live = true;
    setSearching(true);
    fetchDeals({ search: debouncedSearch, category, sort, deliveryOnly, plusOnly, area: debouncedArea || undefined,
      maxPricePaisa: debouncedMaxPrice ? Math.round(parseFloat(debouncedMaxPrice) * 100) : undefined,
      minDiscountPct: debouncedMinDiscount ? parseFloat(debouncedMinDiscount) : undefined,
      limit: tab === "home" && !filtersActive ? bestStealsCap + 1 : dealPageSize,
      offset: tab === "home" && !filtersActive ? 0 : (dealPage - 1) * dealPageSize,
      paymentMode: paymentMode || undefined, bookableOnly,
      minRating: minRating ? parseFloat(minRating) : undefined,
      endingWithinHours: endingHours ? parseInt(endingHours) : undefined }).then((r) => {
      if (live) { setResult(r); setSearching(false); }
    });
    return () => { live = false; };
  }, [debouncedSearch, category, sort, deliveryOnly, plusOnly, debouncedArea, debouncedMaxPrice, debouncedMinDiscount, paymentMode, bookableOnly, endingHours, minRating, refreshKey, dealPage, dealPageSize, tab, filtersActive, bestStealsCap]);
  // If deals expired/were removed while on a later page, step back to the
  // last real page instead of showing an empty grid.
  useEffect(() => {
    if (!result || result.totalMatching === undefined) return;
    const last = clampDealPage(dealPage, result.totalMatching, dealPageSize);
    if (result.page === dealPage && last !== dealPage) setDealPage(last);
  }, [result, dealPage, dealPageSize]);

  useEffect(() => {
    fetchMe()
      .then((u) => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setAuthChecked(true));
  }, []);

  const loadClaims = useCallback(async () => {
    setClaimsError("");
    try {
      setClaims(await fetchClaims());
    } catch (e) {
      setClaims([]);
      setClaimsError(e instanceof Error ? e.message : "Could not load your wallet.");
    }
  }, []);

  useEffect(() => {
    if (user && tab === "wallet") void loadClaims();
  }, [user, tab, loadClaims, refreshKey]);
  useEffect(() => {
    if (!user) { setSaved(new Set()); return; }
    let live = true;
    apiGet<any>("/saved").then(async (d) => {
      const ids = new Set<string>((d.saved ?? []).map((x: any) => x.id));
      const pending = pendingSaveRef.current;
      if (pending && !ids.has(pending)) {
        try { await apiPost(`/saved/${pending}`, {}); ids.add(pending); } catch { /* honest rollback below */ }
      }
      pendingSaveRef.current = null;
      if (live) setSaved(ids);
    }).catch(() => { if (live) setSaved(new Set()); });
    return () => { live = false; };
  }, [user?.id]);

  const deals = useMemo(() => result?.deals ?? [], [result]);
  const [apiCats, setApiCats] = useState<ApiCategory[]>([]);
  const [biggest, setBiggest] = useState<Deal[]>([]);
  const [flash, setFlash] = useState<Deal[]>([]);
  const [recommended, setRecommended] = useState<{ deals: Deal[]; personalised: boolean }>({ deals: [], personalised: false });
  const [railSource, setRailSource] = useState<Deal[]>([]);
  useEffect(() => { fetchCategories().then((r) => setApiCats(r.categories)).catch(() => {}); }, [refreshKey]);
  useEffect(() => {
    if (tab !== "home") return;
    fetchDealsApi({ sort: "discount", limit: 6 }).then((r) => setBiggest(r.deals.slice(0, 6))).catch(() => {});
    fetchDealsApi({ flashOnly: true, sort: "ending", limit: 6 }).then((r) => setFlash(r.deals.slice(0, 6))).catch(() => {});
    // Category rails group a wider sample; each rail still displays max 8.
    fetchDealsApi({ limit: 50 }).then((r) => setRailSource(r.deals)).catch(() => {});
    fetchRecommendations().then(setRecommended).catch(() => {});
  }, [tab, refreshKey, user]);

  const openDealSeq = useRef(0);
  const openDeal = async (deal: Deal) => {
    const seq = ++openDealSeq.current;
    setSelected(deal);
    try {
      const detail = await fetchDealDetail(deal.id);
      if (openDealSeq.current === seq) setSelected(detail);
    } catch {
      /* keep list version; claim errors will surface honestly */
    }
  };

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("deal");
    if (id) fetchDealDetail(id).then(setSelected).catch(() => {});
  }, []);
  const toggleSave = (deal: Deal) => {
    if (!user) { pendingSaveRef.current = deal.id; setTab("profile"); return; }
    const was = saved.has(deal.id);
    setSaved((prev) => { const next = new Set(prev); was ? next.delete(deal.id) : next.add(deal.id); return next; });
    void (was ? apiDelete(`/saved/${deal.id}`) : apiPost(`/saved/${deal.id}`, {})).catch(() => {
      setSaved((prev) => { const next = new Set(prev); was ? next.add(deal.id) : next.delete(deal.id); return next; });
    });
  };
  const onClaimed = () => {
    setRefreshKey((k) => k + 1);
    void loadClaims();
  };
  // Home/logo = fresh start: clear every filter/search/sort, close any open
  // deal, back to top. (Previously it only set the tab, so a category or
  // search stayed applied and the page stayed scrolled down.)
  const goHome = () => {
    setTab("home");
    setCategory("all");
    setSearch(""); setDebouncedSearch("");
    setSort("trending");
    setDeliveryOnly(false);
    setPlusOnly(false);
    setArea("");
    setMaxPrice("");
    setMinDiscount("");
    setPaymentMode("");
    setBookableOnly(false);
    setEndingHours("");
    setMinRating("");
    setDealPage(1);
    setSelected(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const clearAllFilters = () => {
    setSearch(""); setDebouncedSearch(""); setCategory("all"); setSort("trending");
    setDeliveryOnly(false); setPlusOnly(false); setArea(""); setMaxPrice("");
    setMinDiscount(""); setPaymentMode(""); setBookableOnly(false);
    setEndingHours(""); setMinRating(""); setDealPage(1);
  };
  const homeBestSteals = tab === "home" && !filtersActive;
  const featured = homeBestSteals && dealPage === 1 && deals.length >= 4
    ? (biggest[0] ?? deals[0]) : null;
  // Landing mosaic from real data only: biggest deal main banner,
  // top categories as tiles; Plus/Nearby only fill empty slots.
  const landingBanners = useMemo(() => buildLandingBanners(
    [...biggest, ...flash, ...railSource, ...deals]
      .filter((deal, index, all) => all.findIndex((d) => d.id === deal.id) === index),
    apiCats.filter((c) => !c.parentId).map((c) => ({
      slug: c.slug, label: c.name, icon: c.icon ?? undefined,
      dealCount: c.dealCount ?? 0,
    })),
    {
      biggestKicker: t("banner.biggestKicker"),
      endingKicker: t("banner.endingKicker"),
      categoryKicker: t("banner.categoryKicker"),
      plusKicker: t("banner.plusKicker"),
      plusTitle: t("banner.plusTitle"),
      plusText: t("banner.plusText"),
      plusCta: t("banner.plusCta"),
      nearbyKicker: t("banner.nearbyKicker"),
      nearbyTitle: t("banner.nearbyTitle"),
      nearbyText: t("banner.nearbyText"),
      nearbyCta: t("banner.nearbyCta"),
      grabCta: t("banner.grabCta"),
      browseCta: t("banner.browseCta"),
    },
  ), [biggest, flash, railSource, deals, apiCats, t]);
  const onLandingBanner = (banner: LandingBanner) => {
    if (banner.kind === "deal" && banner.dealId) {
      const deal = [...biggest, ...flash, ...railSource, ...deals]
        .find((d) => d.id === banner.dealId);
      if (deal) void openDeal(deal);
    } else if (banner.kind === "category" && banner.categorySlug) {
      setCategory(banner.categorySlug);
      document.getElementById("sg-deals")
        ?.scrollIntoView({ behavior: "smooth" });
    } else if (banner.kind === "plus") {
      setTab("rewards");
    } else if (banner.kind === "nearby") {
      goNearby();
    }
  };
  const categoryRails = tab === "home" && !filtersActive
    ? groupCategoryRails(railSource) : [];
  const rails = planRails({
    filtersActive,
    sortIsDefault: sort === "trending",
    totalLive: result?.totalLive ?? deals.length,
    biggest, flash, recommended: recommended.deals,
  });

  const commitSearch = () => {
    setDebouncedSearch(search.trim());
    window.setTimeout(() => document.getElementById("sg-deals")
      ?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
  const searchPending = searching || search.trim() !== debouncedSearch;

  return (
    <main className="sg-shell">
      <header className="sg-header">
        <div className="sg-utility-bar">
          <div>
            <span>{t("header.utilityLeft")}</span>
            <span className="sg-utility-right">{t("header.utilityRight")}</span>
          </div>
        </div>
        <div className="sg-header-inner">
          <button className="sg-logo" onClick={goHome} aria-label="SaveGara home">
            <span className="sg-logo-mark">S</span>
            <span>Save<em>Gara</em><small>{t("header.tagline")}</small></span>
          </button>
          <nav className="sg-main-nav" aria-label="Main">
            {([["home", t("nav.home")], ["categories", t("nav.categories")], ["deals", t("nav.deals")], ["rewards", t("nav.rewards")], ["wallet", t("nav.myDeals")]] as [Tab, string][]).map(([id, label]) => (
              <button key={id} className={tab === id ? "active" : ""} onClick={() => (id === "home" ? goHome() : setTab(id))}
                aria-current={tab === id ? "page" : undefined}>{label}</button>
            ))}
          </nav>
          <nav className="sg-header-links">
            <button className="sg-vendor-cta" onClick={goVendor}>{t("nav.sell")}</button>
            <a className="sg-admin-link" href="/nexus">🔐 Admin</a>
            <button className="sg-signin-cta" onClick={() => setTab("profile")}>{user ? user.name.split(" ")[0] : t("nav.signIn")}</button>
          </nav>
        </div>
      </header>
      <nav className="sg-mobile-links" aria-label="More">
          <button className={tab === "deals" ? "active" : ""} onClick={() => setTab("deals")}>🎟️ {t("nav.deals")}</button>
          <button className={tab === "rewards" ? "active" : ""} onClick={() => setTab("rewards")}>⭐ {t("nav.rewards")}</button>
          <button onClick={goVendor}>🏪 {t("nav.sell")}</button>
          <a className="sg-mobile-admin" href="/nexus">🔐 Admin</a>
      </nav>

      {comingSoonGate ? (
        <section className="sg-panel" style={{ textAlign: "center", padding: 40 }}>
          <p style={{ fontSize: 44, margin: 0 }}>🎉</p>
          <h1>{t("comingSoon.title")}</h1>
          <p className="sg-muted">
            Nepal's last-minute deals — empty chairs, quiet tables and unsold
            slots, filled today for less. Kathmandu Valley first.
          </p>
          <p className="sg-muted">{t("comingSoon.text")}</p>
          <div className="sg-row" style={{ justifyContent: "center" }}>
            <button className="sg-btn-primary" onClick={goVendor}>{t("comingSoon.vendorButton")}</button>
            <button className="sg-btn-ghost" onClick={goNexus}>{t("comingSoon.ownerButton")}</button>
          </div>
        </section>
      ) : (<>
      {site?.comingSoon && ownerPreview && (
        <p className="sg-banner" role="status">👁 Owner preview — Coming Soon is ON for visitors. Turn it off in Nexus → Dev/QA to open claims.</p>
      )}
      {result?.source === "error" && (
        <p className="sg-banner" role="alert">
          Could not load live deals — check your connection.{" "}
          <button type="button" className="sg-btn-ghost" onClick={() => setRefreshKey((k) => k + 1)}>Retry</button>
        </p>
      )}

      {(tab === "home" || tab === "deals") && (
        <>
          {tab === "deals" && (
            <section className="sg-deals-head" aria-label="All deals">
              <div>
                <h1 className="sg-page-title">{category !== "all"
                  ? `${category.split(",").map((x) => CATEGORIES.find((c) => c.slug === x)?.label ?? x).join(" & ")} deals`
                  : "All deals"}</h1>
                <p>{result === null ? "Loading live deals…"
                  : `${result.totalLive ?? deals.length} live deal${(result.totalLive ?? deals.length) === 1 ? "" : "s"} in Kathmandu Valley — real vendor offers, prices shown before you grab.`}</p>
              </div>
              <label className="sg-search sg-search-light">
                <span aria-hidden>🔍</span>
                <input value={search} onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") commitSearch(); }}
                  placeholder={t("hero.searchPlaceholder")} aria-label="Search deals" />
                {search && <button type="button" onClick={() => { setSearch(""); setDebouncedSearch(""); }}>Clear</button>}
              </label>
              {search.trim() && <p className="sg-search-live" role="status" aria-live="polite">
                {searchPending ? "Searching live…" : `${result?.totalMatching ?? deals.length} matching deal${(result?.totalMatching ?? deals.length) === 1 ? "" : "s"} for “${debouncedSearch}”`}
              </p>}
            </section>
          )}
          {tab === "home" && (<>
          <section className="sg-hero">
            <div className="sg-hero-inner">
              <div>
                <p className="sg-eyebrow"><i aria-hidden /> Live in Kathmandu Valley</p>
                <h1>{t("hero.title")}</h1>
                <p className="sg-hero-sub">{t("hero.punch")}</p>
                <label className="sg-search">
                  <span aria-hidden>🔍</span>
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") commitSearch(); }}
                    placeholder={t("hero.searchPlaceholder")}
                    aria-label="Search deals"
                  />
                  <button type="button" onClick={commitSearch}>
                    Search
                  </button>
                </label>
                {search.trim() && <p className="sg-search-live" role="status" aria-live="polite">
                  <span>{searchPending ? "Searching live…"
                    : `${result?.totalMatching ?? deals.length} matching deal${(result?.totalMatching ?? deals.length) === 1 ? "" : "s"} for “${debouncedSearch}”`}</span>
                  <button type="button" onClick={commitSearch}>{t("search.viewResults")}</button>
                  <button type="button" onClick={() => { setSearch(""); setDebouncedSearch(""); }}>Clear</button>
                </p>}
                <div className="sg-trust-chips">
                  <span>✓ Verified redemption</span>
                  <span>✓ Purchase Guarantee</span>
                  <span>✓ Bookable slots</span>
                  <span>✓ Pay at venue</span>
                </div>
              </div>
              <div className="sg-hero-visual" aria-hidden>
                <div className="sg-hero-card">
                  <small>{t("hero.todayLabel")}</small>
                  <strong>{result === null ? "Loading live deals…" : (result.totalLive ?? deals.length) > 0 ? `${result.totalLive ?? deals.length} live deal${(result.totalLive ?? deals.length) === 1 ? "" : "s"}` : "New deals landing"}</strong>
                  <p>{(result?.totalLive ?? 0) > 3 ? "Real vendor offers — quantity and slots update as people grab." : "Early days: new vendors are listing now, so check back often."}</p>
                </div>
                <div className="sg-hero-card">
                  <small>{t("hero.howLabel")}</small>
                  <strong className="sg-hero-save">{t("hero.howTitle")}</strong>
                  <p>{t("hero.howText")}</p>
                </div>
                <div className="sg-hero-card">
                  <small>{t("hero.plusLabel")}</small>
                  <strong>{t("hero.plusTitle")}</strong>
                  <p>{t("hero.plusText")}</p>
                </div>
              </div>
            </div>
          </section>

          {!filtersActive && (
            <LandingBanners banners={landingBanners} onBanner={onLandingBanner} />
          )}

          <ScrollRail className="sg-chip-rail" ariaLabel="Quick filters">
            {QUICK_FILTERS.map((f) => (
              <button
                key={f.id} aria-pressed={sort === f.id}
                className={sort === f.id ? "sg-chip active" : "sg-chip"}
                onClick={() => setSort(f.id)}
              >
                {f.label}
              </button>
            ))}
            <button aria-pressed={deliveryOnly}
              className={deliveryOnly ? "sg-chip active" : "sg-chip"}
              onClick={() => setDeliveryOnly((v) => !v)}
            >
              Delivered
            </button>
            <button aria-pressed={plusOnly}
              className={plusOnly ? "sg-chip active" : "sg-chip"}
              onClick={() => setPlusOnly((v) => !v)}
            >
              Plus
            </button>
          </ScrollRail>
          {sort === "rating" && (
            <p className="sg-muted" role="status">★ Top rated = average stars from
              <strong> verified customers only</strong> — you can rate a deal only
              after claiming and redeeming it, once per claim. Deals with no
              verified reviews yet go last.</p>
          )}

          <div className="sg-section-head">
            <div>
              <h2 className="sg-section-title">{t("home.categoriesTitle")}</h2>
              <p className="sg-section-sub">{t("home.categoriesSub")}</p>
            </div>
            <button type="button" className="sg-view-all" onClick={() => setTab("categories")}>
              View All Categories →
            </button>
          </div>
          <ScrollRail className="sg-cat-tiles" ariaLabel="Categories">
            {(apiCats.length
              ? [{ slug: "all", label: "All", icon: "🎟️", dealCount: result?.totalLive ?? 0 },
                 ...stableCategoryOrder(apiCats.filter((c) => !c.parentId), CATEGORIES.map((c) => c.slug))
                   .map((c) => ({ slug: c.slug, label: c.name, icon: c.icon ?? "🎟️",
                     dealCount: c.dealCount ?? 0 }))]
              : CATEGORIES.map((c) => ({ ...c, dealCount: -1 }))).map((c) => (
              <button
                key={c.slug}
                className={"sg-cat-tile" + (category === c.slug ? " active" : "")
                  + (c.dealCount === 0 ? " is-empty" : "")}
                onClick={() => setCategory(c.slug)}
                aria-pressed={category === c.slug}
                aria-label={c.dealCount === 0 ? `${c.label} — coming soon` : c.label}
              >
                <span className="sg-cat-icon" aria-hidden>{c.icon}</span>
                {c.label}
                {c.dealCount === 0 && <small className="sg-cat-soon">{t("home.comingSoonCategory")}</small>}
              </button>
            ))}
          </ScrollRail>

          {tab === "home" && !filtersActive && (
            <Reveal><Nearby embedded onOpen={(d) => void openDeal(d)} /></Reveal>
          )}

          {tab === "home" && (
            <Reveal><section aria-label="Curated collections">
              <div className="sg-section-head">
                <div>
                  <h2 className="sg-section-title">{t("home.collectionsTitle")}</h2>
                  <p className="sg-section-sub">{t("home.collectionsSub")}</p>
                </div>
              </div>
              <div className="sg-collections">
                <button className="sg-collection c1" data-icon="⏳"
                  onClick={() => { setSort("ending"); setCategory("all"); document.getElementById("sg-deals")?.scrollIntoView({ behavior: "smooth" }); }}>
                  <small>{t("collection.endingKicker")}</small><strong>{t("collection.endingTitle")}</strong>
                  <span>{t("collection.endingText")}</span>
                </button>
                <button className="sg-collection c2" data-icon="🦷"
                  onClick={() => { setCategory("dental,health"); document.getElementById("sg-deals")?.scrollIntoView({ behavior: "smooth" }); }}>
                  <small>{t("collection.dentalKicker")}</small><strong>{t("collection.dentalTitle")}</strong>
                  <span>{t("collection.dentalText")}</span>
                </button>
                <button className="sg-collection c3" data-icon="🍽️"
                  onClick={() => { setCategory("food"); document.getElementById("sg-deals")?.scrollIntoView({ behavior: "smooth" }); }}>
                  <small>{t("collection.foodKicker")}</small><strong>{t("collection.foodTitle")}</strong>
                  <span>{t("collection.foodText")}</span>
                </button>
                <button className="sg-collection c4" data-icon="⭐"
                  onClick={() => setTab("rewards")}>
                  <small>{t("collection.plusKicker")}</small><strong>{t("collection.plusTitle")}</strong>
                  <span>{t("collection.plusText")}</span>
                </button>
              </div>
            </section></Reveal>
          )}

          </>)}
          <button type="button" className="sg-filter-toggle" aria-expanded={filtersOpen} aria-controls="sg-filters"
            onClick={() => setFiltersOpen((v) => !v)}>
            <span>⚙ {filtersOpen ? "Hide filters" : "Show filters"}{(area || maxPrice || minDiscount || paymentMode || bookableOnly || endingHours || minRating) ? " · active" : ""}</span>
            <span className="sg-filter-chevron" aria-hidden>{filtersOpen ? "▴" : "▾"}</span>
          </button>
          <div id="sg-filters" className={filtersOpen ? "sg-filter-grid is-open" : "sg-filter-grid"} aria-label="More filters">
            <label className="sg-filter-area">{t("filters.area")}<input value={area} onChange={(e) => setArea(e.target.value)} placeholder={t("filters.areaPlaceholder")} /></label>
            <label className="sg-filter-price">{t("filters.maxPrice")}<input type="number" inputMode="numeric" min="0" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} placeholder="Any" /></label>
            <label className="sg-filter-discount">{t("filters.minDiscount")}<input type="number" inputMode="numeric" min="0" max="99" value={minDiscount} onChange={(e) => setMinDiscount(e.target.value)} placeholder="Any" /></label>
            <label className="sg-filter-payment">{t("filters.payment")}<select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
              <option value="">Any payment</option><option value="pay_at_venue">{t("deal.payAtVenue")}</option>
              <option value="token">{t("deal.token")}</option><option value="full_prepay">{t("deal.fullPrepay")}</option></select></label>
            <label className="sg-filter-ending">{t("filters.ending")}<select value={endingHours} onChange={(e) => setEndingHours(e.target.value)}>
              <option value="">Any time</option><option value="24">Next 24 hours</option>
              <option value="72">Next 3 days</option><option value="168">Next 7 days</option></select></label>
            <label className="sg-filter-rating">{t("filters.rating")}<select value={minRating} onChange={(e) => setMinRating(e.target.value)}>
              <option value="">Any rating</option><option value="3">★ 3 &amp; up</option>
              <option value="4">★ 4 &amp; up</option><option value="4.5">★ 4.5 &amp; up</option></select></label>
            <label className="sg-check sg-filter-bookable"><input type="checkbox" checked={bookableOnly} onChange={(e) => setBookableOnly(e.target.checked)} /> {t("filters.bookable")}</label>
            {filtersActive &&
              <button className="sg-btn-ghost sg-filter-clear" aria-label="Clear all filters" onClick={clearAllFilters}>{t("filters.clear")}</button>}
          </div>

          {featured && (
            <Reveal><section aria-label="Featured deal">
              <div className="sg-section-head"><div>
                <h2 className="sg-section-title">{t("home.featuredTitle")}</h2>
                <p className="sg-section-sub">{t("home.featuredSub")}</p>
              </div></div>
              <article className="sg-featured">
                <div className="sg-featured-media">
                  <button type="button" className="sg-deal-media-open" onClick={() => void openDeal(featured)}
                    aria-label={`Open deal: ${featured.title}`}>
                    {(featured.photoUrl || featured.imageUrl)
                      ? <img src={featured.photoUrl || featured.imageUrl} alt="" width={800} height={600} decoding="async" fetchPriority="high" />
                      : <span className="sg-deal-media-fallback" aria-hidden>🎟️</span>}
                  </button>
                  {discountPct(featured) > 0 && <span className="sg-off-badge">{discountPct(featured)}% OFF</span>}
                </div>
                <div className="sg-featured-body">
                  <p className="sg-deal-vendor">{featured.vendorName}{shortAreaLabel({ area: featured.area || featured.address?.area, tole: featured.address?.tole, city: featured.city || featured.address?.city }) ? ` · 📍 ${shortAreaLabel({ area: featured.area || featured.address?.area, tole: featured.address?.tole, city: featured.city || featured.address?.city })}` : ""}
                    {featured.rating ? <> · <span className="sg-rating">★ {featured.rating}</span> ({featured.reviewCount ?? 0} verified)</> : ""}</p>
                  <h3><button type="button" className="sg-deal-title" onClick={() => void openDeal(featured)}>{featured.title}</button></h3>
                  {featured.description && <p className="sg-featured-desc">{featured.description}</p>}
                  <p className="sg-price-row"><s>{formatNpr(featured.normalPricePaisa)}</s>{" "}
                    <strong>{formatNpr(customerPricePaisa(featured))}</strong></p>
                  <p className="sg-deal-meta"><span className={featured.quantityLeft <= 5 ? "sg-urgent" : undefined}>{featured.quantityLeft} left</span>
                    {featured.expiresAt ? <> · <Countdown expiresAt={featured.expiresAt} /></> : ""}</p>
                  <button className="sg-btn-grab" onClick={() => void openDeal(featured)}>{t("deal.grabThis")}</button>
                </div>
              </article>
            </section></Reveal>
          )}
          <section aria-label="Deals" id="sg-deals">
            <div className="sg-section-head">
              <div>
                <h2 className="sg-section-title">{tab === "deals"
                  ? "Live offers"
                  : category !== "all"
                    ? `${category.split(",").map((x) => CATEGORIES.find((c) => c.slug === x)?.label ?? x).join(" & ")} deals`
                    : t("home.todaysBestTitle")}</h2>
                <p className="sg-section-sub sg-deals-sub"><span>{result === null ? "Loading live deals…"
                  : `${result.totalMatching ?? deals.length} live offer${(result.totalMatching ?? deals.length) === 1 ? "" : "s"} · prices include the saving, shown before you grab`}</span>
                  {category !== "all" && <button className="sg-btn-ghost" onClick={() => setCategory("all")}>Clear category</button>}</p>
              </div>
              {tab === "home" && (
              <button type="button" className="sg-view-all"
                onClick={() => { setCategory("all"); setSearch(""); setDebouncedSearch(""); setDealPage(1); setTab("deals"); }}>
                {t("home.viewAll")}
              </button>)}
            </div>
            {result === null ? (
              <div className="sg-deal-grid" aria-label="Loading deals">
                {[0,1,2].map((i) => <div key={i} className="sg-skeleton" />)}
              </div>
            ) : deals.length === 0 && (result.totalMatching ?? 0) === 0 ? (
              <div className="sg-empty">
                {(result.totalLive ?? 0) > 0 ? (<>
                  <p><strong>No {category !== "all"
                    ? category.split(",").map((x) => CATEGORIES.find((c) => c.slug === x)?.label ?? x).join(" & ")
                    : search ? `“${search}”` : "matching"} deals yet.</strong></p>
                  <p>{result.totalLive} other live deal{(result.totalLive ?? 0) === 1 ? " is" : "s are"} on SaveGara right now.</p>
                  <button className="sg-btn-primary" onClick={clearAllFilters}>
                    Show all live deals</button>
                </>) : (<>
                  <p><strong>0 deals live yet.</strong></p>
                  <p>Real vendors are onboarding now. Check back soon — or join as
                    a vendor and list the first offer.</p>
                  <button className="sg-btn-primary" onClick={goVendor}>Join as Vendor</button>
                </>)}
              </div>
            ) : (
              <>
              <div className="sg-deal-grid">
                {deals.filter((deal) => deal.id !== featured?.id)
                  .slice(0, homeBestSteals ? bestStealsCap : dealPageSize).map((deal) => (
                  <DealCard
                    key={deal.id}
                    deal={deal}
                    saved={saved.has(deal.id)}
                    onToggleSave={() => toggleSave(deal)}
                    onOpen={() => void openDeal(deal)}
                  />
                ))}
              </div>
              {!homeBestSteals && <DealPagination page={dealPage} total={result.totalMatching ?? deals.length}
                pageSize={dealPageSize} busy={searching} label="Deal list pages"
                onPage={(page) => { setDealPage(page);
                  window.setTimeout(() => document.getElementById("sg-deals")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); }} />}
              </>
            )}
          </section>

          {tab === "home" && rails.biggest.length > 0 && (
            <Reveal><section aria-label="Biggest discounts">
              <div className="sg-section-head"><div>
                <h2 className="sg-section-title">{t("home.biggestTitle")}</h2>
                <p className="sg-section-sub">{t("home.biggestSub")}</p>
              </div>
              <button type="button" className="sg-view-all"
                onClick={() => { setSort("discount"); setCategory("all"); setDealPage(1); setTab("deals"); }}>
                {t("home.viewAll")}
              </button></div>
              <ScrollRail className="sg-deal-rail" ariaLabel="Biggest discounts">{rails.biggest.slice(0, 6).map((deal) => (
                <DealCard key={deal.id} deal={deal} saved={saved.has(deal.id)}
                  onToggleSave={() => toggleSave(deal)} onOpen={() => void openDeal(deal)} />))}
              </ScrollRail>
            </section></Reveal>
          )}
          {tab === "home" && rails.flash.length > 0 && (
            <Reveal><section aria-label="Flash deals">
              <div className="sg-section-head"><div>
                <h2 className="sg-section-title">{t("home.flashTitle")}</h2>
                <p className="sg-section-sub">{t("home.flashSub")}</p>
              </div>
              <button type="button" className="sg-view-all"
                onClick={() => { setSort("ending"); setCategory("all"); setDealPage(1); setTab("deals"); }}>
                {t("home.viewAll")}
              </button></div>
              <ScrollRail className="sg-deal-rail" ariaLabel="Flash deals">{rails.flash.slice(0, 6).map((deal) => (
                <DealCard key={deal.id} deal={deal} saved={saved.has(deal.id)}
                  onToggleSave={() => toggleSave(deal)} onOpen={() => void openDeal(deal)} />))}
              </ScrollRail>
            </section></Reveal>
          )}
          {tab === "home" && rails.recommended.length > 0 && (
            <Reveal><section aria-label="Recommended for you">
              <div className="sg-section-head"><div>
                <h2 className="sg-section-title">{recommended.personalised ? t("home.recommendedTitle") : "✨ You may like"}</h2>
                <p className="sg-section-sub">{recommended.personalised
                  ? "From categories you saved or claimed." : "Biggest discounts and popular deals."}</p>
              </div>
              <button type="button" className="sg-view-all"
                onClick={() => { setCategory("all"); setDealPage(1); setTab("deals"); }}>
                {t("home.viewAll")}
              </button></div>
              <ScrollRail className="sg-deal-rail" ariaLabel="Recommended deals">{rails.recommended.slice(0, 6).map((deal) => (
                <div key={deal.id} className="sg-recommended-item">
                  {deal.reason && <p className="sg-deal-reason">{deal.reason}</p>}
                  <DealCard deal={deal} saved={saved.has(deal.id)}
                    onToggleSave={() => toggleSave(deal)} onOpen={() => void openDeal(deal)} />
                </div>))}
              </ScrollRail>
            </section></Reveal>
          )}
          {categoryRails.map((rail) => (
            <Reveal key={rail.slug}><section aria-label={`${CATEGORIES.find((c) => c.slug === rail.slug)?.label ?? rail.slug} deals`}>
              <div className="sg-section-head"><div>
                <h2 className="sg-section-title">{CATEGORIES.find((c) => c.slug === rail.slug)?.icon ?? "🎟️"}{" "}
                  {CATEGORIES.find((c) => c.slug === rail.slug)?.label ?? rail.slug}</h2>
                <p className="sg-section-sub">{t("home.categoryRailSub")}</p>
              </div>
              <button type="button" className="sg-view-all"
                onClick={() => { setCategory(rail.slug); setDealPage(1); setTab("deals"); }}>
                {t("home.viewAll")}
              </button></div>
              <ScrollRail className="sg-deal-rail" ariaLabel={`${rail.slug} deals`}>{rail.deals.slice(0, Math.min(8, dealPageSize)).map((deal) => (
                <DealCard key={deal.id} deal={deal} saved={saved.has(deal.id)}
                  onToggleSave={() => toggleSave(deal)} onOpen={() => void openDeal(deal)} />))}
              </ScrollRail>
            </section></Reveal>
          ))}
          {tab === "home" && (<>
          <Reveal><section className="sg-panel">
            <h2>{t("home.howTitle")}</h2>
            <ol className="sg-steps">
              <li>{t("home.how1")}</li>
              <li>{t("home.how2")}</li>
              <li>{t("home.how3")}</li>
              <li>{t("home.how4")}</li>
            </ol>
          </section></Reveal>

          <Reveal><section className="sg-plus-band">
            <h2>⭐ {t("plus.title")}</h2>
            <p>{t("plus.bandText")}</p>
            <button className="sg-btn-primary" onClick={() => setTab("rewards")}>
              {t("plus.bandButton")}
            </button>
          </section></Reveal>
          <LandingInfo onVendor={goVendor} onPlus={() => setTab("rewards")}
            onCategory={(slug) => { setCategory(slug); setDealPage(1); setTab("deals"); }} />
          </>)}
        </>
      )}

      {tab === "categories" && (
        <CategoriesPage onPick={(slug) => { setCategory(slug); setDealPage(1); setTab("deals"); }} />
      )}
      {tab === "rewards" && (
        <Rewards user={user} onNeedAuth={() => setTab("profile")} />
      )}

      {tab === "wallet" && (
        <section className="sg-panel">
          <h1>{t("wallet.title")}</h1>
          {!authChecked ? (
            <p className="sg-muted">Loading…</p>
          ) : !user ? (
            <>
              <p>{t("wallet.signIn")}</p>
              <button className="sg-btn-primary" onClick={() => setTab("profile")}>
                Sign in / create account
              </button>
            </>
          ) : claims === null ? (
            <p className="sg-muted">Loading your claims…</p>
          ) : (
            <>
              {claimsError && <p className="sg-error" role="alert">{claimsError}</p>}
              {claims.length === 0 ? (
                <p className="sg-muted">{t("wallet.empty")}</p>
              ) : (<>
                {paginateDeals(claims, walletPage, dealPageSize).visible.map((cl) => (
                  <article key={cl.id} className="sg-claim-card">
                    <h3>{cl.dealTitle}</h3>
                    <p className="sg-muted">
                      {cl.vendorName ? `${cl.vendorName} · ` : ""}
                      {cl.stageLabel ?? (cl.status === "issued" ? "Accepted — you're entitled ✓" : cl.status === "pending_acceptance" ? "Waiting vendor acceptance" : cl.status.replaceAll("_", " "))}
                      {cl.slot ? ` · ${cl.slot.date} ${cl.slot.startsAt}` : ""}
                      {cl.expiresAt ? <> · <Countdown expiresAt={cl.expiresAt} /></> : ""}
                    </p>
                    {cl.feeStatus && !["none", "paid"].includes(cl.feeStatus) && ["issued", "pending_acceptance"].includes(cl.status) && (
                      <BookingFeePay claimId={cl.id} onPaid={() => { setRefreshKey((k) => k + 1); void loadClaims(); }} onOpenReceipt={setOpenReceipt} />
                    )}
                    {["issued", "pending_acceptance", "checked_in"].includes(cl.status) && cl.claimCode && <>
                      <QrCode value={`SAVEGARA:${cl.claimCode}`} label={`Show QR or code ${cl.claimCode} at venue`} />
                      <p className="sg-claim-code">{cl.claimCode}</p>
                    </>}
                    <WalletReceiptLine claim={cl} onOpen={setOpenReceipt} />
                    <p>
                      {cl.paymentMode === "pay_at_venue"
                        ? `Pay ${formatNpr(cl.balanceDuePaisa)} at the venue`
                        : `Balance due ${formatNpr(cl.balanceDuePaisa)}`}
                    </p>
                    {cl.delivery && <p className="sg-muted">🛵 Delivery {cl.delivery.status} · {cl.delivery.partner.replaceAll("_", " ")} · fee {formatNpr(cl.delivery.feePaisa)}</p>}
                    {((cl.status === "issued" && !cl.checkedInAt) || cl.status === "pending_acceptance") && (
                      <button className="sg-btn-ghost" onClick={async () => {
                        if (!window.confirm("Cancel this order? Quantity/slot and any points return; prepaid money queues for refund.")) return;
                        try {
                          const r = await cancelClaim(cl.id);
                          window.alert(r.refund.note); setRefreshKey((k) => k + 1); void loadClaims();
                        } catch (e) { window.alert(e instanceof Error ? e.message : "Cancel failed"); }
                      }}>Cancel order / request refund</button>
                    )}
                    <ClaimMessages claimId={cl.id} />
                    <ReviewClaim claim={cl} />
                  </article>
                ))}
                <DealPagination page={paginateDeals(claims, walletPage, dealPageSize).page}
                  total={claims.length} pageSize={dealPageSize}
                  onPage={setWalletPage} label="My Deals pages" />
              </>)}
            </>
          )}
        </section>
      )}

      {tab === "profile" && (
        <>
          <section className="sg-panel sg-profile-hero">
            {!authChecked ? <p className="sg-muted">Loading…</p> : user ? (
              <>
                <div className="sg-profile-id">
                  <span className="sg-profile-avatar" aria-hidden>{user.name.trim().charAt(0).toUpperCase()}</span>
                  <div><h1>{user.name}</h1>
                    <p>{user.mobile}{user.email ? ` · ${user.email}` : ""}</p></div>
                  <strong className="sg-profile-points">⭐ {user.pointsBalance ?? 0}<small>points</small></strong>
                </div>
                <div className="sg-profile-actions">
                  <button className="sg-btn-grab" onClick={() => setTab("wallet")}>🎟️ {t("nav.myDeals")}</button>
                  <button className="sg-btn-primary" onClick={() => setTab("rewards")}>🎁 Rewards</button>
                  {!user.mobileVerified && (
                    <button className="sg-btn-ghost" aria-expanded={showVerify}
                      onClick={() => setShowVerify((v) => !v)}>📱 {t("profile.verifyMobile")}</button>)}
                  <button className="sg-btn-ghost"
                    onClick={async () => { await customerLogout(); setUser(null); setClaims(null); setSaved(new Set()); pendingSaveRef.current = null; }}>
                    {t("profile.signOut")}</button>
                </div>
                {user.email && !user.emailVerified &&
                  <EmailVerifyBanner email={user.email} />}
                {showVerify && !user.mobileVerified &&
                  <OtpVerify user={user} onVerified={(u) => { setUser(u); setShowVerify(false); }} />}
              </>
            ) : (
              <>
                <h1>{t("profile.title")}</h1>
                <AuthForm onDone={(u) => setUser(u)} />
              </>
            )}
          </section>
          {user && <><ReceiptsSection onOpen={setOpenReceipt} /><ReferralCard /><MyExtras /></>}
        </>
      )}

      </>)}
      <footer className="sg-footer">
        <div className="sg-footer-inner">
          <div className="sg-footer-grid">
            <div>
              <button className="sg-logo" onClick={goHome} aria-label="SaveGara home">
                <span className="sg-logo-mark">S</span>
                <span>Save<em>Gara</em></span>
              </button>
<p>{t("footer.about")}</p>
              <div className="sg-footer-trust">
                <span>✓ Verified redemption</span>
                <span>✓ Purchase Guarantee</span>
                <span>✓ Bookable slots</span>
              </div>
              {site?.company && (site.company.legalName || site.company.address ||
                site.company.supportEmail || site.company.supportPhone) && (
                <address className="sg-footer-company">
                  {site.company.legalName && <span>{site.company.legalName}
                    {site.company.registration ? ` · Reg. ${site.company.registration}` : ""}
                    {site.company.panVat ? ` · PAN/VAT ${site.company.panVat}` : ""}</span>}
                  {site.company.address && <span>{site.company.address}</span>}
                  {site.company.supportEmail && <a href={`mailto:${site.company.supportEmail}`}>
                    {site.company.supportEmail}</a>}
                  {site.company.supportPhone && <a href={`tel:${site.company.supportPhone}`}>
                    {site.company.supportPhone}</a>}
                  {site.company.whatsapp && <span>WhatsApp {site.company.whatsapp}</span>}
                  {site.company.supportHours && <span>{site.company.supportHours}</span>}
                  {site.company.grievanceEmail && <span>Grievance:{" "}
                    <a href={`mailto:${site.company.grievanceEmail}`}>{site.company.grievanceEmail}</a></span>}
                  {site.company.owner && <span>{site.company.owner.name}
                    {site.company.owner.title ? ` · ${site.company.owner.title}` : ""}</span>}
                </address>)}
            </div>
            <div>
              <h3>{t("footer.discover")}</h3>
              <nav>
                <button onClick={() => setTab("deals")}>All deals</button>
                <button onClick={() => { setCategory("dental"); setTab("deals"); }}>Dental</button>
                <button onClick={() => { setCategory("food"); setTab("deals"); }}>Food &amp; Drink</button>
                <button onClick={() => { setCategory("spa"); setTab("deals"); }}>Spa &amp; Wellness</button>
                <button onClick={() => setTab("rewards")}>{t("nav.rewards")}</button>
              </nav>
            </div>
            <div>
              <h3>{t("footer.business")}</h3>
              <nav>
                <button onClick={goVendor}>{t("nav.sell")}</button>
                <button onClick={goVendor}>Vendor Portal</button>
                <button onClick={goNearby}>{t("nearby.title").replace(/^📍\s*/, "")}</button>
                <a className="sg-footer-admin" href="/nexus">🔐 Admin (Nexus)</a>
                <button onClick={() => setTab("categories")}>{t("nav.categories")}</button>
              </nav>
            </div>
            <div className="sg-footer-alerts-col">
              <h3>{t("footer.alertsTitle")}</h3>
<p>{t("footer.alertsText")}</p>
              <div className="sg-footer-alerts">
                <button onClick={() => setTab("profile")}>{t("footer.alertsButton")}</button>
              </div>
            </div>
          </div>
          <div className="sg-footer-base">
            <span>{t("footer.base", { year: new Date().getFullYear() })}</span>
            <span>{t("footer.slogan")}</span>
          </div>
        </div>
      </footer>

      {selected && !comingSoonGate && (
        <DealDetail key={selected.id}
          deal={selected}
          user={user}
          smsVerification={site?.signupProtection?.smsVerificationAvailable === true}
          onUser={setUser}
          onClose={() => setSelected(null)}
          onClaimed={onClaimed}
          onGoWallet={() => { setSelected(null); setTab("wallet"); }}
          saved={saved}
          onToggleSave={toggleSave}
          onOpenDeal={(d) => void openDeal(d)}
          onOpenReceipt={setOpenReceipt}
        />
      )}

      {openReceipt && <ReceiptViewer receiptNumber={openReceipt} onClose={() => setOpenReceipt(null)} />}

      {!comingSoonGate && !selected && <AskSaveGara user={user} company={site?.company}
        onSignIn={() => setTab("profile")}
        onOpenDeal={(d) => void openDeal(d as Deal)} />}

      <nav className="sg-bottom-nav" aria-label="Main">
        {(
          [
            ["home", "🏠", t("nav.home")],
            ["deals", "🎟️", t("nav.deals")],
            ["categories", "🧭", t("nav.categories")],
            ["wallet", "👛", t("nav.myDeals")],
            ["profile", "👤", t("nav.profile")],
          ] as [Tab, string, string][]
        ).map(([id, icon, label]) => (
          <button
            key={id}
            className={tab === id ? "active" : ""}
            onClick={() => (id === "home" ? goHome() : setTab(id))}
            aria-current={tab === id ? "page" : undefined}
          >
            <span aria-hidden>{icon}</span>
            {label}
          </button>
        ))}
      </nav>
    </main>
  );
}

function EmailVerifyBanner({ email }: { email: string }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <p className="sg-ok" role="status">
      ✉️ Verify {email} — open the link we emailed (24 hours).
      Rewards, Plus and support unlock after.{" "}
      <button type="button" className="sg-btn-ghost" disabled={busy}
        onClick={async () => {
          setBusy(true);
          try { setMsg((await resendEmailVerification()).message); }
          catch (e) { setMsg(e instanceof Error ? e.message : "Could not resend."); }
          finally { setBusy(false); }
        }}>{busy ? "Sending…" : "Resend verification email"}</button>
      {msg && <span> {msg}</span>}
    </p>
  );
}

function AuthForm({ onDone }: { onDone: (u: Customer) => void }) {
  const t = useText();
  // Sign-in is the default: "Sign in" must open sign-in, not signup.
  const [mode, setMode] = useState<"signup" | "login" | "forgot">("login");
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [contactNote, setContactNote] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [address, setAddress] = useState({ label: "Home", area: "", municipality: "",
    ward: "", tole: "", landmark: "", directionsNote: "", city: "Kathmandu Valley",
    lat: "", lng: "" });
  const [pinMsg, setPinMsg] = useState("");
  const [website, setWebsite] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileSiteKey = useTurnstileSiteKey();

  const submit = async () => {
    setError("");
    if (mode === "signup" && !consent) {
      setError("Please tick the terms/privacy consent to create your account.");
      return;
    }
    setBusy(true);
    try {
      const u = mode === "signup"
        ? await customerSignup({ name, mobile, email, password,
            website: website || undefined,
            turnstileToken: turnstileToken || undefined,
            referralCode: new URLSearchParams(window.location.search).get("ref") ?? undefined,
            interestCategorySlugs: interests,
            address: { label: address.label, area: address.area || undefined,
              municipality: address.municipality || undefined, ward: address.ward || undefined,
              tole: address.tole || undefined, landmark: address.landmark || undefined,
              directionsNote: address.directionsNote || undefined, city: address.city,
              lat: address.lat ? parseFloat(address.lat) : undefined,
              lng: address.lng ? parseFloat(address.lng) : undefined } })
        : await customerLogin(mobile, password);
      onDone(u);
    } catch (e) {
      setError(mode === "signup" && e instanceof ApiError && e.code === "validation"
        ? signupErrorMessage(e.issues, e.message)
        : e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="sg-form" onSubmit={(e) => { e.preventDefault(); if (mode !== "forgot") void submit(); }}>
      <div className="sg-row" role="group" aria-label="Account">
        <button type="button" aria-pressed={mode === "login"} className={mode === "login" ? "sg-chip active" : "sg-chip"} onClick={() => setMode("login")}>
          {t("auth.signInTitle")}
        </button>
        <button type="button" aria-pressed={mode === "signup"} className={mode === "signup" ? "sg-chip active" : "sg-chip"} onClick={() => setMode("signup")}>
          {t("auth.createTitle")}
        </button>
        <button type="button" aria-pressed={mode === "forgot"} className={mode === "forgot" ? "sg-chip active" : "sg-chip"} onClick={() => setMode("forgot")}>
          {t("auth.forgot")}
        </button>
      </div>
      {notice && <p className="sg-ok" role="status">{notice}</p>}
      {mode === "forgot" ? (
        <ForgotPassword
          identifier={mobile} setIdentifier={setMobile}
          contactNote={contactNote} setContactNote={setContactNote}
          resetToken={resetToken} setResetToken={setResetToken}
          newPassword={password} setNewPassword={setPassword}
          confirmPassword={confirmPassword} setConfirmPassword={setConfirmPassword}
          onReset={() => {
            setResetToken(""); setPassword(""); setConfirmPassword("");
            setMode("login");
            setNotice("Password reset ✓ Sign in with your new password.");
          }}
        />
      ) : (<>
      {mode === "signup" && (
        <label>Your name
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="e.g. Prakash" />
        </label>
      )}
      <label>{mode === "signup" ? "Mobile (10 digits, e.g. 9841234567)" : "Mobile or email"}
        <input value={mobile} onChange={(e) => setMobile(e.target.value)} autoComplete="username" placeholder={mode === "signup" ? "98XXXXXXXX" : "98XXXXXXXX or you@example.com"} inputMode="tel" />
      </label>
      {mode === "signup" && (
        <label>Email — we email a verification link
          <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com" inputMode="email" />
        </label>
      )}
      <label>Password{mode === "signup" ? " (8+ characters)" : ""}
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "signup" ? "new-password" : "current-password"} />
      </label>
      {mode === "signup" && (<>
        <fieldset className="sg-signup-box">
          <legend>{t("auth.interestsTitle")}</legend>
          <div className="sg-interest-grid">
            {CATEGORIES.filter((c) => c.slug !== "all").map((c) => {
              const on = interests.includes(c.slug);
              return <button key={c.slug} type="button" aria-pressed={on}
                className={on ? "sg-interest on" : "sg-interest"}
                onClick={() => setInterests(on ? interests.filter((x) => x !== c.slug)
                  : [...interests, c.slug])}>
                <span aria-hidden>{c.icon}</span>{c.label}<b aria-hidden>{on ? "✓" : "+"}</b>
              </button>;
            })}
          </div>
        </fieldset>
        <details className="sg-signup-box">
          <summary>📍 {t("auth.addressTitle")} <small>(optional)</small></summary>
          <div className="sg-filter-grid sg-signup-address">
            <label>Label<input value={address.label}
              onChange={(e) => setAddress({ ...address, label: e.target.value })} placeholder="Home" /></label>
            <label>Area<input value={address.area}
              onChange={(e) => setAddress({ ...address, area: e.target.value })} placeholder="Thamel" /></label>
            <label>Municipality<input value={address.municipality}
              onChange={(e) => setAddress({ ...address, municipality: e.target.value })}
              placeholder="Kathmandu Metropolitan" /></label>
            <label>Ward<input value={address.ward}
              onChange={(e) => setAddress({ ...address, ward: e.target.value })} placeholder="26" /></label>
            <label>Tole<input value={address.tole}
              onChange={(e) => setAddress({ ...address, tole: e.target.value })} placeholder="Jyatha Tole" /></label>
            <label>City<input value={address.city}
              onChange={(e) => setAddress({ ...address, city: e.target.value })} /></label>
            <label>Landmark<input value={address.landmark}
              onChange={(e) => setAddress({ ...address, landmark: e.target.value })}
              placeholder="Near Garden of Dreams" /></label>
            <label>Directions<input value={address.directionsNote}
              onChange={(e) => setAddress({ ...address, directionsNote: e.target.value })}
              placeholder="Blue gate, 2nd floor" /></label>
          </div>
          <div className="sg-row">
            <button type="button" className="sg-btn-ghost" onClick={() => {
              if (!navigator.geolocation) { setPinMsg("GPS not available here."); return; }
              setPinMsg("Getting pin…");
              navigator.geolocation.getCurrentPosition(
                (pos) => { setAddress((a) => ({ ...a, lat: String(pos.coords.latitude),
                  lng: String(pos.coords.longitude) })); setPinMsg("Pin added ✓"); },
                () => setPinMsg("Location denied — address still works."), { timeout: 10000 });
            }}>📍 Add GPS pin</button>
            {address.lat && address.lng &&
              <span>Plus Code <strong>{encodePlusCode(parseFloat(address.lat), parseFloat(address.lng))}</strong></span>}
            {pinMsg && <span className="sg-muted" role="status">{pinMsg}</span>}
          </div>
        </details>
      </>)}
      {mode === "signup" && (
        <label className="sg-check">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>{t("auth.agree")}</span>
        </label>
      )}
      {mode === "signup" && <>
        <Honeypot value={website} onChange={setWebsite} />
        <Turnstile siteKey={turnstileSiteKey} onToken={setTurnstileToken} />
        <p className="sg-muted">Both mobile + email are required. We email a
          verification link (24 hours). Verify your email to book a deal and
          pay its deposit; rewards, Plus and support unlock then too.</p>
      </>}
      {error && <p className="sg-error" role="alert">{error}</p>}
      <button type="submit" className="sg-btn-grab" disabled={busy}>
        {busy ? "Please wait…" : mode === "signup" ? "Create account & continue" : "Sign in & continue"}
      </button>
      </>)}
    </form>
  );
}

function ForgotPassword(props: {
  identifier: string; setIdentifier: (v: string) => void;
  contactNote: string; setContactNote: (v: string) => void;
  resetToken: string; setResetToken: (v: string) => void;
  newPassword: string; setNewPassword: (v: string) => void;
  confirmPassword: string; setConfirmPassword: (v: string) => void;
  onReset: () => void;
}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [emailAvailable, setEmailAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    fetchPasswordResetStatus()
      .then((r) => setEmailAvailable(!!r.emailResetAvailable))
      .catch(() => setEmailAvailable(false));
  }, []);
  async function request() {
    setError(""); setMsg(""); setBusy("request");
    try {
      const r = await requestPasswordReset(props.identifier.trim(), props.contactNote.trim() || undefined);
      setMsg(r.message);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not send the request."); }
    finally { setBusy(""); }
  }
  async function redeem() {
    setError(""); setMsg("");
    if (props.newPassword !== props.confirmPassword) { setError("New passwords do not match."); return; }
    setBusy("redeem");
    try {
      await redeemPasswordReset(props.identifier.trim(), props.resetToken.trim(), props.newPassword);
      props.onReset();
    } catch (e) { setError(e instanceof Error ? e.message : "Reset token is invalid or expired."); }
    finally { setBusy(""); }
  }
  return (
    <>
      {emailAvailable === false ? (
        <p className="sg-muted">
          Reset-link email is not switched on yet, so no email can be sent.
          Request help below, Nexus verifies your identity, then gives you a
          one-time token (valid 30 minutes). Never tell anyone your current password.
        </p>
      ) : (
        <p className="sg-muted">
          Enter your email (or mobile, if your account has an email on file)
          and we will email you a reset link. It works once, expires in
          30 minutes, and you set the new password yourself.
          Never tell anyone your current password.
        </p>
      )}
      {msg && <p className="sg-ok" role="status">{msg}</p>}
      {error && <p className="sg-error" role="alert">{error}</p>}
      <label>Mobile or email
        <input value={props.identifier} onChange={(e) => props.setIdentifier(e.target.value)}
          autoComplete="username" placeholder="98XXXXXXXX or you@example.com" />
      </label>
      <label>How can Nexus reach / verify you? (phone or WhatsApp)
        <input value={props.contactNote} maxLength={500}
          onChange={(e) => props.setContactNote(e.target.value)} placeholder="e.g. Call +977 98…" />
      </label>
      <button className="sg-btn-ghost" disabled={!!busy || props.identifier.trim().length < 3}
        onClick={() => void request()}>
        {busy === "request" ? "Sending…" : emailAvailable === false ? "Request reset help from Nexus" : "Email me a reset link"}
      </button>
      <h3>I have a one-time token from Nexus</h3>
      <label>One-time reset token
        <input value={props.resetToken} onChange={(e) => props.setResetToken(e.target.value)}
          autoComplete="off" autoCapitalize="characters" placeholder="SGPR-XXXXX-XXXXX-XXXXX-XXXXX" />
      </label>
      <label>New password (8+ characters)
        <input type="password" value={props.newPassword} autoComplete="new-password"
          onChange={(e) => props.setNewPassword(e.target.value)} />
      </label>
      <label>Confirm new password
        <input type="password" value={props.confirmPassword} autoComplete="new-password"
          onChange={(e) => props.setConfirmPassword(e.target.value)} />
      </label>
      <button className="sg-btn-grab" disabled={!!busy} onClick={() => void redeem()}>
        {busy === "redeem" ? "Resetting…" : "Reset password"}
      </button>
    </>
  );
}

function BookingFeePay({ claimId, onPaid, onOpenReceipt }: { claimId: string; onPaid: (claim: Claim) => void; onOpenReceipt?: (receiptNumber: string) => void }) {
  const [info, setInfo] = useState<any>(null);
  const [provider, setProvider] = useState("esewa");
  const [txn, setTxn] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setInfo(await apiGet<any>(`/claims/${claimId}/booking-fee`)); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load the booking fee."); }
  }, [claimId]);
  useEffect(() => { void load(); }, [load]);
  const claim = info?.claim;
  const details = info?.payment?.details ?? {};
  if (claim?.feeStatus === "paid" && claim.claimCode) {
    return <div className="sg-form">
      <p><strong>Deposit confirmed.</strong> Receipt {claim.receiptNumber}.</p>
      {claim.receiptNumber && onOpenReceipt && (
        <button className="sg-btn-ghost" onClick={() => onOpenReceipt(claim.receiptNumber!)}>Open receipt</button>
      )}
      <p className="sg-muted">Show this code at the venue. Pay {formatNpr(claim.balanceDuePaisa)} to the vendor.</p>
      <p className="sg-claim-code">{claim.claimCode}</p>
    </div>;
  }
  return <div className="sg-form">
    <p><strong>Pay the deposit to secure this booking</strong></p>
    <p>Deposit {formatNpr(claim?.bookingFeePaisa ?? 0)} to SaveGara. Pay {formatNpr(claim?.balanceDuePaisa ?? 0)} at the venue. Your code appears only after this deposit is confirmed.</p>
    <p className="sg-muted">{info?.payment?.note}</p>
    <p className="sg-muted">eSewa {details.esewa ?? "—"} · Khalti {details.khalti ?? "—"} · Fonepay/QR {details.fonepay ?? "—"} · Bank {details.bankName ?? "—"} {details.accountNumber ?? ""}</p>
    {details.instructions && <p className="sg-muted">{details.instructions}</p>}
    {claim?.feeStatus === "pending_verification" && <p className="sg-banner">Payment submitted. Waiting for confirmation. No code is issued yet.</p>}
    {error && <p className="sg-error" role="alert">{error}</p>}
    {msg && <p className="sg-banner">{msg}</p>}
    {claim?.feeStatus !== "pending_verification" && <>
      <label>Payment method
        <select value={provider} onChange={(e) => setProvider(e.target.value)}>
          <option value="esewa">eSewa</option>
          <option value="khalti">Khalti</option>
          <option value="fonepay">Fonepay / NepalQR</option>
          <option value="bank">Bank transfer</option>
        </select>
      </label>
      <label>Transaction ID<input value={txn} onChange={(e) => setTxn(e.target.value)} placeholder="Wallet or bank reference" /></label>
      <button className="sg-btn-grab" disabled={busy || txn.trim().length < 4} onClick={async () => {
        setBusy(true); setError(""); setMsg("");
        try {
          const r = await apiPost<any>(`/claims/${claimId}/booking-fee/pay`, { provider, transactionRef: txn.trim() });
          setMsg(r.message);
          await load();
        } catch (e) { setError(e instanceof Error ? e.message : "Payment could not be submitted."); }
        finally { setBusy(false); }
      }}>Submit booking-fee payment</button>
    </>}
    <button className="sg-btn-ghost" onClick={async () => {
      await load();
      const latest = await apiGet<any>(`/claims/${claimId}/booking-fee`).catch(() => null);
      if (latest?.claim?.feeStatus === "paid") onPaid({ id: claimId, claimCode: latest.claim.claimCode, status: "issued", dealId: "", dealTitle: "", partySize: 1, paymentMode: "pay_at_venue", balanceDuePaisa: latest.claim.balanceDuePaisa, feeStatus: "paid", receiptNumber: latest.claim.receiptNumber, bookingFeePaisa: latest.claim.bookingFeePaisa });
    }}>Check payment status</button>
  </div>;
}

/** Buy-box step while the customer's email is unverified: resend the
 *  link, then carry on by itself once the email is verified. */
function EmailVerifyStep({ user, onVerified }: { user: Customer; onVerified: (u: Customer) => void }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const onVerifiedRef = useRef(onVerified);
  onVerifiedRef.current = onVerified;
  const settled = useRef(false);

  const check = useCallback(async (quiet: boolean) => {
    if (settled.current) return;
    if (!quiet) { setBusy(true); setError(""); }
    try {
      const fresh = await fetchMe();
      if (fresh?.emailVerified) {
        if (settled.current) return;
        settled.current = true;
        onVerifiedRef.current(fresh);
      } else if (!quiet) {
        setError("Your email is not verified yet. Open the email from SaveGara, tap the link, then tap Verify my email. Check spam or promotions too.");
      }
    } catch {
      if (!quiet) setError("Could not check right now. Try again.");
    } finally {
      if (!quiet) setBusy(false);
    }
  }, []);

  // Coming back from the email app or the verification tab: check by itself.
  useEffect(() => {
    const onReturn = () => { if (document.visibilityState === "visible") void check(true); };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [check]);

  if (!user.email)
    return <p className="sg-error" role="alert">This account has no email address, so it cannot be verified here. Message SaveGara support to add one.</p>;

  return (
    <div className="sg-form">
      <p><strong>✉️ Verify {user.email}</strong></p>
      <p className="sg-muted">
        We emailed you a link when you signed up. Open it and tap Verify my email, then come back here.
        The link works for 24 hours. Check spam or promotions if you cannot see it.
      </p>
      <button className="sg-btn-grab" disabled={busy} onClick={() => void check(false)}>
        {busy ? "Checking…" : "I have verified — continue"}
      </button>
      <button className="sg-btn-ghost" disabled={busy} onClick={async () => {
        setBusy(true); setError(""); setNotice("");
        try {
          const r = await resendEmailVerification();
          if (r.alreadyVerified) { setBusy(false); await check(false); return; }
          setNotice(r.message);
        } catch (e) { setError(e instanceof Error ? e.message : "Could not resend the email."); }
        finally { setBusy(false); }
      }}>Resend verification email</button>
      {notice && <p className="sg-muted" role="status">{notice}</p>}
      {error && <p className="sg-error" role="alert">{error}</p>}
    </div>
  );
}

function OtpVerify({
  user, onVerified, actionLabel,
}: {
  user: Customer;
  onVerified: (u: Customer) => void;
  actionLabel?: string;
}) {
  const [code, setCode] = useState("");
  const [testCode, setTestCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const send = async () => {
    setError(""); setNotice(""); setBusy(true);
    try {
      const r = await sendOtp(user.mobile);
      setSent(true);
      if (r.testMode && r.testCode) {
        setTestCode(r.testCode);
        setNotice("Test mode — no SMS sent yet. Your test code is shown below.");
      } else {
        setNotice(`Code sent to ${user.mobile}. It expires in 5 minutes.`);
      }
    } catch (e) {
      // Production: provider not connected (501) — say so plainly, never fake a code.
      setError(e instanceof Error ? e.message : "Could not send a code.");
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setError(""); setBusy(true);
    try {
      await verifyOtp(user.mobile, code.trim());
      onVerified({ ...user, mobileVerified: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Wrong code. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sg-form">
      <p><strong>📱 Verify {user.mobile}</strong></p>
      {!sent ? (
        <button className="sg-btn-grab" disabled={busy} onClick={() => void send()}>
          {busy ? "Sending…" : "Send code"}
        </button>
      ) : (
        <>
          {testCode && <p className="sg-banner">Test mode code: <strong>{testCode}</strong></p>}
          <label>6-digit code
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="123456" />
          </label>
          <button className="sg-btn-grab" disabled={busy || code.length !== 6} onClick={() => void verify()}>
            {busy ? "Verifying…" : actionLabel ?? "Verify mobile"}
          </button>
          <button className="sg-btn-ghost" disabled={busy} onClick={() => void send()}>
            Resend code
          </button>
        </>
      )}
      {notice && <p className="sg-muted" role="status">{notice}</p>}
      {error && <p className="sg-error" role="alert">{error}</p>}
    </div>
  );
}

function DealMedia({ deal }: { deal: Deal }) {
  const photos = deal.photoUrls?.length ? deal.photoUrls : [deal.photoUrl || deal.imageUrl].filter(Boolean) as string[];
  const [active, setActive] = useState(0);
  const video = deal.videoUrl;
  const yt = video?.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/)?.[1];
  const vimeo = video?.match(/vimeo\.com\/(\d+)/)?.[1];
  useEffect(() => {
    // Share/SEO: title + description follow the open deal.
    const prevTitle = document.title;
    document.title = `${deal.title} — ${formatNpr(customerPricePaisa(deal))} at ${deal.vendorName} | SaveGara`;
    const meta = document.querySelector('meta[name="description"]');
    const prevDesc = meta?.getAttribute("content") ?? "";
    meta?.setAttribute("content", `${deal.title} at ${deal.vendorName}${deal.area ? `, ${deal.area}` : ""}: ${formatNpr(customerPricePaisa(deal))} instead of ${formatNpr(deal.normalPricePaisa)} on SaveGara.`);
    return () => { document.title = prevTitle; meta?.setAttribute("content", prevDesc); };
  }, [deal.id]);
  return <>
    {photos[active] && <img src={photos[active]} alt={deal.title} width={960} height={640} decoding="async" style={{ width: "100%", maxHeight: 280, objectFit: "cover", borderRadius: 16, marginBottom: 8 }} />}
    {photos.length > 1 && <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
      {photos.map((u, i) => <button key={u} onClick={() => setActive(i)} aria-label={`Photo ${i + 1}`}
        style={{ padding: 0, border: i === active ? "2px solid #443B78" : "1px solid #E3DEF0", borderRadius: 10, background: "none", cursor: "pointer" }}>
        <img src={u} alt="" width={56} height={56} loading="lazy" decoding="async" style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 8, display: "block" }} /></button>)}
    </div>}
    {yt && <iframe title={`${deal.title} video`} src={`https://www.youtube-nocookie.com/embed/${yt}`}
      style={{ width: "100%", aspectRatio: "16/9", border: 0, borderRadius: 16, marginBottom: 12 }}
      allow="accelerometer; encrypted-media; picture-in-picture" allowFullScreen loading="lazy" />}
    {vimeo && <iframe title={`${deal.title} video`} src={`https://player.vimeo.com/video/${vimeo}`}
      style={{ width: "100%", aspectRatio: "16/9", border: 0, borderRadius: 16, marginBottom: 12 }}
      allow="fullscreen; picture-in-picture" allowFullScreen loading="lazy" />}
    {video && !yt && !vimeo && <video src={video} controls playsInline preload="metadata"
      style={{ width: "100%", maxHeight: 300, borderRadius: 16, marginBottom: 12, background: "#000" }} />}
    <p><button className="sg-btn-ghost" onClick={async () => {
      const url = `${window.location.origin}/?deal=${deal.id}`;
      const text = `${deal.title} — ${formatNpr(customerPricePaisa(deal))} at ${deal.vendorName} on SaveGara`;
      if (navigator.share) { try { await navigator.share({ title: deal.title, text, url }); } catch { /* user cancelled */ } }
      else { await navigator.clipboard?.writeText(`${text} ${url}`).catch(() => {}); window.alert("Deal link copied — share it anywhere."); }
    }}>Share this deal</button></p>
  </>;
}

function OpeningHours({ deal }: { deal: Deal }) {
  const hours = deal.openingHours;
  if (!hours || !Object.keys(hours).length) return null;
  const days: [string, string][] = [["mon","Mon"],["tue","Tue"],["wed","Wed"],["thu","Thu"],["fri","Fri"],["sat","Sat"],["sun","Sun"]];
  const today = ["sun","mon","tue","wed","thu","fri","sat"][new Date().getDay()];
  const t = hours[today];
  return <p className="sg-muted">🕐 {t ? (t.closed ? "Closed today" : `Open today ${t.open}–${t.close}`) : "Hours vary"} ·{" "}
    {days.map(([k, label]) => `${label} ${hours[k] ? (hours[k].closed ? "closed" : `${hours[k].open}–${hours[k].close}`) : "—"}`).join(" · ")}
    {deal.holidays?.length ? <><br />Holidays: {deal.holidays.join("; ")}</> : null}</p>;
}

/** "Where to redeem" — real map with the shop pin, like Groupon's
 *  (Silver, 28 Dec 2026). OSM tiles, no API key/billing; pin is fixed
 *  to the shop coordinate while the map pans/zooms (1 Jan 2027).
 *  No pin saved yet = no fake map: address + directions search only. */
function WhereToRedeem({ deal }: { deal: Deal }) {
  const t = useText();
  const branches = deal.branches ?? [];
  const [branchId, setBranchId] = useState<string | null>(null);
  const branch = branches.find((b) => b.id === branchId) ?? branches[0];
  // Selected branch drives map/address/directions; with no branch rows
  // the deal's own address does. A pin outside Nepal (e.g. an old GPS
  // pin saved abroad) is not a shop pin: show the honest no-pin state
  // instead of a clamped empty map with the pin off-screen.
  const rawLat = branch?.latitude ?? deal.address?.latitude ?? deal.latitude;
  const rawLng = branch?.longitude ?? deal.address?.longitude ?? deal.longitude;
  const hasPin = rawLat != null && rawLng != null && !isOutsideNepalPin(rawLat, rawLng);
  const lat = hasPin ? rawLat! : undefined;
  const lng = hasPin ? rawLng! : undefined;
  const addressText = branch?.formatted || deal.address?.formatted || deal.branchAddress
    || `${deal.area}, ${deal.city}`;
  const landmark = branch?.landmark ?? deal.address?.landmark;
  const directionsNote = branch?.directionsNote ?? deal.address?.directionsNote;
  const plusCode = branch?.plusCode ?? deal.address?.plusCode;
  const directions = hasPin
    ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
    : branch?.directionsUrl || deal.address?.directionsUrl;
  return (
    <section className="sg-redeem" aria-label={t("deal.whereRedeem")}>
      <h3>{t("deal.whereRedeem")}</h3>
      {branches.length > 1 && (
        <div className="sg-chip-rail sg-redeem-branch-picker" role="group" aria-label="Choose a branch">
          {branches.map((b) => (
            <button key={b.id} type="button" aria-pressed={branch?.id === b.id}
              className={branch?.id === b.id ? "sg-chip active" : "sg-chip"}
              onClick={() => setBranchId(b.id)}>{b.name}</button>
          ))}
        </div>
      )}
      {hasPin ? (
        <div className="sg-redeem-map">
          <OsmMap key={`${deal.id}-${branch?.id ?? "main"}-${lat},${lng}`}
            initialView={{ lat: lat!, lng: lng!, zoom: 16 }}
            ariaLabel={`Map — ${deal.vendorName}, ${addressText}. Drag to move, scroll or pinch to zoom; the pin stays on the shop.`}
            markers={[{ id: "shop", lat: lat!, lng: lng!, label: deal.vendorName ?? "Shop",
              className: "sg-redeem-pin", content: "📍" }]} />
        </div>
      ) : (
        <p className="sg-muted">📍 Map pin not set by the vendor yet — use the address and directions below.</p>
      )}
      <p className="sg-redeem-where">
        <strong>{deal.vendorName}{branches.length > 1 && branch ? ` — ${branch.name}` : ""}</strong><br />
        {addressText}
        {landmark ? <><br />Near {landmark}</> : null}
        {directionsNote ? <><br />{directionsNote}</> : null}
        {plusCode ? <><br />Plus Code {plusCode}</> : null}
      </p>
      {directions && (
        <p><a className="sg-btn-ghost sg-redeem-directions" href={directions}
          target="_blank" rel="noreferrer">{t("deal.getDirections")}</a></p>
      )}
      <OpeningHours deal={deal} />
    </section>
  );
}

function DealDetail({
  deal, user, smsVerification, onUser, onClose, onClaimed, onGoWallet, saved, onToggleSave, onOpenDeal, onOpenReceipt,
}: {
  deal: Deal;
  user: Customer | null;
  /** True once the server reports an SMS provider; until then a verified
   *  email is what a deposit booking needs. */
  smsVerification: boolean;
  onUser: (u: Customer) => void;
  onClose: () => void;
  onClaimed: () => void;
  onGoWallet: () => void;
  saved: Set<string>;
  onToggleSave: (d: Deal) => void;
  onOpenDeal: (d: Deal) => void;
  onOpenReceipt: (receiptNumber: string) => void;
}) {
  const t = useText();
  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    sheetRef.current?.querySelector<HTMLElement>(".sg-sheet-close")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { onClose(); return; }
      if (e.key !== "Tab" || !sheetRef.current) return;
      const focusable = [...sheetRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])')]
        .filter((el) => el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow; previous?.focus?.(); };
  }, [onClose]);
  const [slotId, setSlotId] = useState<string | null>(null);
  const [step, setStep] = useState<"detail" | "auth" | "otp" | "email" | "done">("detail");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [claim, setClaim] = useState<Claim | null>(null);
  const [fulfillment, setFulfillment] = useState<"visit" | "delivery">(deal.deliveryMode === "delivery" ? "delivery" : "visit");
  const [dPartner, setDPartner] = useState("cheapest");
  const [dKm, setDKm] = useState("3");
  const [dAddress, setDAddress] = useState("");
  const [savedAddrs, setSavedAddrs] = useState<SavedAddress[]>([]);
  const [dAddressId, setDAddressId] = useState("");
  useEffect(() => { if (user) fetchAddresses().then((r) => setSavedAddrs(r.addresses)).catch(() => {}); }, [user]);
  const [dSpeed, setDSpeed] = useState("standard");
  const [quote, setQuote] = useState<any>(null);
  const [usePoints, setUsePoints] = useState(false);
  const [related, setRelated] = useState<Deal[]>([]);
  const dealPageSize = useDealPageSize();
  useEffect(() => {
    setStep("detail"); setSlotId(null); setClaim(null); setError("");
    const slug = deal.categories?.[0] ?? deal.category;
    if (!slug || slug === "all") { setRelated([]); return; }
    const cap = Math.min(8, dealPageSize);
    fetchDealsApi({ category: slug, sort: "discount", limit: cap + 1 })
      .then((r) => setRelated(r.deals.filter((d) => d.id !== deal.id).slice(0, cap)))
      .catch(() => setRelated([]));
  }, [deal.id, dealPageSize]);
  useEffect(() => {
    if (!user || deal.feeModel !== "booking_fee") return;
    fetchClaims().then((rows) => {
      const open = rows.find((cl) => cl.dealId === deal.id && ["pending_acceptance", "issued"].includes(cl.status));
      if (!open) return;
      setClaim(open);
      setStep("done");
    }).catch(() => {});
  }, [user, deal.id, deal.feeModel]);
  const pointsBalance = user?.pointsBalance ?? 0;
  const maxPointsDiscount = Math.floor(deal.dealPricePaisa * 0.2 / 1000) * 1000;
  const pointsDiscount = usePoints
    ? Math.min(maxPointsDiscount, Math.floor(pointsBalance / 100) * 1000) : 0;

  const slots = deal.bookableSlots ?? [];
  const needsSlot = slots.length > 0;
  const bookingFeeDeal = deal.feeModel === "booking_fee";
  const needsVerified = bookingFeeDeal || deal.paymentMode !== "pay_at_venue";
  // Which verification this customer still owes before claiming, if any.
  // The server decides in the end; this only picks the right screen first.
  const verifyStep = (u: Customer): "otp" | "email" | null => {
    if (!needsVerified || u.mobileVerified) return null;
    if (bookingFeeDeal && !smsVerification) return u.emailVerified ? null : "email";
    return "otp";
  };
  const inclusions = parseInclusions(deal.terms);
  const faqs = buildDealFaqs({
    paymentMode: deal.paymentMode,
    priceText: formatNpr(customerPricePaisa(deal)),
    normalPriceText: formatNpr(deal.normalPricePaisa),
    quantityLeft: deal.quantityLeft,
    expiresText: deal.expiresAt ? `ends ${new Date(deal.expiresAt).toLocaleDateString()}` : undefined,
    hasSlots: needsSlot,
    acceptRequired: deal.acceptRequired,
    deliveryAvailable: deal.deliveryAvailable,
    cancellationPolicy: deal.cancellationPolicy,
    vendorName: deal.vendorName,
  });
  const moreFromVendor = related.filter((d) => d.vendorName === deal.vendorName);
  const similar = related.filter((d) => d.vendorName !== deal.vendorName);

  const doClaim = async () => {
    setError(""); setBusy(true);
    try {
      const cl = await createClaim(deal.id, slotId ?? undefined,
        fulfillment === "delivery" ? { fulfillment, deliveryPartner: dPartner, deliveryDistanceKm: parseFloat(dKm) || undefined, deliveryAddress: dAddress || undefined, deliveryAddressId: dAddressId || undefined, deliverySpeed: dSpeed } : { fulfillment },
        usePoints && !bookingFeeDeal ? pointsBalance : undefined);
      setClaim(cl);
      setStep("done");
      onClaimed();
    } catch (e) {
      if (e instanceof ApiError && e.code === "verification_required") {
        setStep("otp");
      } else if (e instanceof ApiError && e.code === "email_verification_required") {
        setStep("email");
      } else if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        setStep("auth");
        setError("Sign in first, then your claim continues.");
      } else {
        setError(e instanceof Error ? e.message : "Could not claim this deal.");
        setStep("detail");
      }
    } finally {
      setBusy(false);
    }
  };

  const grab = (u: Customer | null) => {
    setError("");
    if (needsSlot && !slotId) {
      setError("Pick a time slot first — tap one of the times in the buy box.");
      document.getElementById("sg-buy-box")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (!u) { setStep("auth"); return; }
    const verify = verifyStep(u);
    if (verify) { setStep(verify); return; }
    void doClaim();
  };

  const ended = deal.quantityLeft <= 0 || (!!deal.expiresAt && Date.parse(deal.expiresAt) <= Date.now());
  const grabLabel = ended ? (deal.quantityLeft <= 0 ? "Sold out" : "This deal has ended") : busy
    ? "Claiming…"
    : !user
      ? "Grab deal — create free account"
      : verifyStep(user) === "email"
        ? "Book — verify email and pay the deposit"
        : verifyStep(user) === "otp"
        ? "Grab deal — verify mobile to claim"
        : bookingFeeDeal
          ? "Book — pay the deposit to get your code"
          : "Grab deal — get my code";

  return (
    <div className="sg-sheet-backdrop" role="dialog" aria-modal="true" aria-label={deal.title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sg-sheet sg-sheet-wide" ref={sheetRef}>
        <button className="sg-sheet-close" onClick={onClose} aria-label="Close">✕</button>
        <p className="sg-breadcrumb">
          <button onClick={onClose}>Deals</button> ›{" "}
          {CATEGORIES.find((c) => c.slug === (deal.categories?.[0] ?? deal.category))?.label ?? "Deal"} ›{" "}
          <span>{deal.vendorName}</span>
        </p>
        <div className="sg-detail-layout">
          <div className="sg-detail-main">
            <DealMedia deal={deal} />
            <h2>{deal.title}</h2>
            <p className="sg-muted">{deal.vendorName} · {deal.address?.formatted || `${deal.area}, ${deal.city}`}
              {deal.address?.landmark ? ` · near ${deal.address.landmark}` : ""}
              {deal.address?.directionsUrl && <> · <a href={deal.address.directionsUrl} target="_blank" rel="noreferrer">Directions ↗</a></>}
              {deal.rating ? <> · <span className="sg-rating">★ {deal.rating}</span> ({deal.reviewCount ?? 0} verified review{(deal.reviewCount ?? 0) === 1 ? "" : "s"})</>
                : <> · No verified reviews yet — rating opens after a customer redeems</>}</p>
            {deal.description && (<details className="sg-about" open><summary>{t("deal.about")}</summary><p>{deal.description}</p></details>)}
            {(inclusions.included.length > 0 || inclusions.excluded.length > 0) && (
              <div className="sg-inclusions">
                {inclusions.included.length > 0 && (
                  <div><h3>{t("deal.included")}</h3>
                    <ul>{inclusions.included.map((x) => <li key={x}>✓ {x}</li>)}</ul></div>
                )}
                {inclusions.excluded.length > 0 && (
                  <div><h3>{t("deal.notIncluded")}</h3>
                    <ul>{inclusions.excluded.map((x) => <li key={x}>✕ {x}</li>)}</ul></div>
                )}
              </div>
            )}
            {deal.redemptionMethod && (<><h3>{t("deal.howRedeem")}</h3><p>{deal.redemptionMethod}</p></>)}
            <WhereToRedeem deal={deal} />
            <DealReviews dealId={deal.id} />
            <h3>{t("deal.questions")}</h3>
            <div className="sg-faqs">
              {faqs.map((f) => (
                <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>
              ))}
            </div>
            {moreFromVendor.length > 0 && (
              <section aria-label="More from this vendor">
                <h3>More from {deal.vendorName}</h3>
                <ScrollRail className="sg-deal-rail" ariaLabel="More from this vendor">
                  {moreFromVendor.map((d) => (
                    <DealCard key={d.id} deal={d} saved={saved.has(d.id)}
                      onToggleSave={() => onToggleSave(d)} onOpen={() => onOpenDeal(d)} />))}
                </ScrollRail>
              </section>
            )}
            {similar.length > 0 && (
              <section aria-label="Similar deals">
                <h3>{t("deal.similar")}</h3>
                <ScrollRail className="sg-deal-rail" ariaLabel="Similar deals">
                  {similar.map((d) => (
                    <DealCard key={d.id} deal={d} saved={saved.has(d.id)}
                      onToggleSave={() => onToggleSave(d)} onOpen={() => onOpenDeal(d)} />))}
                </ScrollRail>
              </section>
            )}
          </div>

          <aside className="sg-buy-box" id="sg-buy-box" aria-label="Buy this deal">
            <p className="sg-price-row">
              <s>{formatNpr(deal.normalPricePaisa)}</s>{" "}
              <strong>{formatNpr(customerPricePaisa(deal))}</strong>{" "}
              {discountPct(deal) > 0 && <span className="sg-off-badge inline">{discountPct(deal)}% OFF</span>}
            </p>
            {deal.memberPricePaisa ? <p className="sg-member-price">⭐ Plus member price {formatNpr(deal.memberPricePaisa)}</p> : null}
            {deal.earlyAccess ? <p className="sg-member-price">⭐ Plus early access</p> : null}
            {deal.priceProof?.status === "verified" && <p><span className="sg-off-badge inline">✓ Price proof verified by SaveGara</span></p>}
            {deal.priceProof?.status === "attested" && <p className="sg-muted">Normal price attested by vendor{deal.priceProof.source ? ` (${deal.priceProof.source.replace("_", " ")})` : ""} — SaveGara verification pending.</p>}
            <p className="sg-deal-meta">
              <span className={deal.quantityLeft <= 5 ? "sg-urgent" : undefined}>{deal.quantityLeft} of {deal.quantityTotal} left</span>
              {deal.expiresAt ? <> · <Countdown expiresAt={deal.expiresAt} /></> : ""}
            </p>
            <p className="sg-muted">
              {bookingFeeDeal
                ? `Total ${formatNpr(customerPricePaisa(deal))}, ${deal.customerDiscountPct ?? discountPct(deal)}% off ${formatNpr(deal.normalPricePaisa)}. Pay a ${formatNpr(deal.bookingFeePaisa ?? 0)} deposit to SaveGara to secure the booking. Pay ${formatNpr(deal.dealPricePaisa)} at the venue.`
                : deal.paymentMode === "pay_at_venue"
                ? "Pay at venue — claim with your free account, no subscription needed"
                : "Money passes through SaveGara first; vendor is paid after redemption"}
            </p>

            {step === "done" && claim && claim.feeStatus && claim.feeStatus !== "none" && claim.feeStatus !== "paid" ? (
              <BookingFeePay claimId={claim.id} onPaid={(paid) => setClaim(paid)} onOpenReceipt={onOpenReceipt} />
            ) : step === "done" && claim ? (
              <div className="sg-form">
                <p><strong>🎉 Offer accepted — you're entitled.</strong></p>
                {claim.receiptNumber && <p className="sg-muted">Receipt {claim.receiptNumber}. Pay {formatNpr(claim.balanceDuePaisa)} at the venue.{" "}
                  <button className="sg-btn-ghost" onClick={() => onOpenReceipt(claim.receiptNumber!)}>Open receipt</button></p>}
                <p className="sg-muted">Show this code at {deal.vendorName}:</p>
                <p className="sg-claim-code">{claim.claimCode}</p>
                <p>
                  {claim.paymentMode === "pay_at_venue"
                    ? `Pay ${formatNpr(claim.balanceDuePaisa)} at the venue.`
                    : `Balance due ${formatNpr(claim.balanceDuePaisa)}.`}
                  {claim.pointsRedeemed ? ` ${claim.pointsRedeemed} points redeemed (-${formatNpr(claim.pointsDiscountPaisa ?? 0)}).` : ""}
                  {claim.quantityLeft != null ? ` ${claim.quantityLeft} left after your claim.` : ""}
                </p>
                <button className="sg-btn-grab" onClick={onGoWallet}>View in Wallet</button>
                <button className="sg-btn-ghost" onClick={onClose}>Keep browsing</button>
              </div>
            ) : step === "auth" ? (
              <>
                <h3>One quick account, then your code</h3>
                <p className="sg-muted">
                  Free account keeps limited deals fair — one active claim per deal.
                  No subscription needed for this deal.
                </p>
                {error && <p className="sg-error" role="alert">{error}</p>}
                <AuthForm
                  onDone={(u) => {
                    onUser(u);
                    const verify = verifyStep(u);
                    if (verify) setStep(verify);
                    else void doClaim();
                  }}
                />
                <button className="sg-btn-ghost" onClick={() => setStep("detail")}>Back to deal</button>
              </>
            ) : step === "email" && user ? (
              <>
                <h3>Verify your email to book</h3>
                <EmailVerifyStep
                  user={user}
                  onVerified={(u) => { onUser(u); void doClaim(); }}
                />
                <button className="sg-btn-ghost" onClick={() => setStep("detail")}>Back to deal</button>
              </>
            ) : step === "otp" && user ? (
              <>
                <h3>Verify mobile to claim</h3>
                {error && <p className="sg-error" role="alert">{error}</p>}
                <OtpVerify
                  user={user}
                  actionLabel="Verify & claim deal"
                  onVerified={(u) => { onUser(u); void doClaim(); }}
                />
                <button className="sg-btn-ghost" onClick={() => setStep("detail")}>Back to deal</button>
              </>
            ) : (
              <>
                {needsSlot && (
                  <>
                    <h3>{t("deal.pickSlot")}</h3>
                    <div className="sg-slot-grid">
                      {slots.map((s) => (
                        <button
                          key={s.id}
                          disabled={s.capacityLeft <= 0}
                          className={slotId === s.id ? "sg-chip active" : "sg-chip"}
                          aria-pressed={slotId === s.id}
                          onClick={() => setSlotId(s.id)}
                        >
                          {s.label}{s.capacityLeft <= 0 ? " · FULL" : ` · ${s.capacityLeft} left`}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {deal.deliveryAvailable && (
                  <div className="sg-form">
                    <h3>Visit or delivery?</h3>
                    <div className="sg-row">
                      {deal.deliveryMode !== "delivery" && <button className={fulfillment === "visit" ? "sg-chip active" : "sg-chip"} onClick={() => setFulfillment("visit")}>Visit venue</button>}
                      <button className={fulfillment === "delivery" ? "sg-chip active" : "sg-chip"} onClick={() => setFulfillment("delivery")}>🛵 Delivery</button>
                    </div>
                    {fulfillment === "delivery" && <>
                      {savedAddrs.length > 0 && <label>Saved address (pin + landmark)<select value={dAddressId}
                        onChange={(e) => { setDAddressId(e.target.value);
                          const a = savedAddrs.find((x) => x.id === e.target.value);
                          if (a) setDAddress(a.formatted); }}>
                        <option value="">Type address instead…</option>
                        {savedAddrs.map((a) => <option key={a.id} value={a.id}>{a.label} — {a.formatted}</option>)}
                      </select></label>}
                      <label>Delivery address<input value={dAddress} onChange={(e) => { setDAddress(e.target.value); setDAddressId(""); }} placeholder="Tole, area, ward, landmark (no postcode needed)" /></label>
                      <div className="sg-row">
                        <label>Distance (km)<input type="number" min="0.5" step="0.5" value={dKm} onChange={(e) => setDKm(e.target.value)} /></label>
                        <label>Rider<select value={dPartner} onChange={(e) => setDPartner(e.target.value)}>
                          <option value="cheapest">Cheapest</option><option value="pathao">Pathao</option>
                          <option value="indrive">inDrive</option><option value="business_rider">Business rider</option></select></label>
                        <label>Speed<select value={dSpeed} onChange={(e) => setDSpeed(e.target.value)}>
                          <option value="standard">Standard</option><option value="express">Express</option></select></label>
                      </div>
                      <button className="sg-btn-primary" onClick={async () => {
                        try { setQuote((await deliveryQuote(deal.id, parseFloat(dKm) || 1, dPartner, dSpeed)).quote); }
                        catch (e) { setError(e instanceof Error ? e.message : "Quote failed"); }
                      }}>Estimate delivery fee</button>
                      {quote && <p className="sg-banner">{quote.partner.replaceAll("_", " ")} · {quote.feePaisa === 0 ? "FREE delivery" : formatNpr(quote.feePaisa)} · ~{quote.etaMinutes} min{quote.peak ? " · peak hour" : ""}<br /><span className="sg-muted">{quote.note}</span></p>}
                    </>}
                  </div>
                )}
                {user && !bookingFeeDeal && pointsBalance >= 100 && maxPointsDiscount > 0 && (
                  <label className="sg-check" style={{ display: "flex", gap: 8, alignItems: "center", margin: "10px 0" }}>
                    <input type="checkbox" checked={usePoints} onChange={(e) => setUsePoints(e.target.checked)} />
                    <span>Use points: {pointsBalance} pts available
                      {usePoints && pointsDiscount > 0
                        ? ` — ${pointsDiscount / 10} pts = ${formatNpr(pointsDiscount)} off (max 20%, vendor paid in full)`
                        : " (100 pts = NPR 10 off, max 20%)"}</span>
                  </label>
                )}
                {error && <p className="sg-error" role="alert">{error}</p>}
                <button className="sg-btn-grab sg-buy-cta" disabled={busy || ended} onClick={() => grab(user)}>
                  {grabLabel}
                </button>
                <button className="sg-btn-ghost" onClick={() => onToggleSave(deal)}>
                  {saved.has(deal.id) ? "♥ Saved" : "♡ Save for later"}
                </button>
              </>
            )}
<p className="sg-muted sg-guarantee">{t("deal.guarantee")}</p>
          </aside>
        </div>
        {step === "detail" && (
          <div className="sg-mobile-buybar">
            <div><strong>{formatNpr(customerPricePaisa(deal))}</strong>{" "}
              <s>{formatNpr(deal.normalPricePaisa)}</s>
              <small>{discountPct(deal) > 0 ? `${discountPct(deal)}% off · ` : ""}{deal.quantityLeft} left</small></div>
            <button className="sg-btn-grab" disabled={busy || ended} onClick={() => grab(user)}>{ended ? "Sold out" : t("deal.grab")}</button>
          </div>
        )}
      </div>
    </div>
  );
}


function Rewards({ user, onNeedAuth }: { user: Customer | null; onNeedAuth: () => void }) {
  const t = useText();
  const [plans, setPlans] = useState<PlusPlans | null>(null);
  const [me, setMe] = useState<PlusMe | null>(null);
  const [rewards, setRewards] = useState<RewardsMe | null>(null);
  const [plan, setPlan] = useState("monthly");
  const [provider, setProvider] = useState("esewa");
  const [txn, setTxn] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [scratched, setScratched] = useState(false);
  const [scratchPrize, setScratchPrize] = useState<string | null>(null);
  const [spinningDraw, setSpinningDraw] = useState("");
  const [doneDraw, setDoneDraw] = useState("");
  const [promo, setPromo] = useState("");

  const load = useCallback(async () => {
    try { setPlans(await fetchPlusPlans()); } catch { /* empty state below */ }
    if (user) {
      try { setMe(await fetchPlusMe()); } catch { setMe(null); }
      try { setRewards(await fetchRewardsMe()); } catch { setRewards(null); }
    }
  }, [user]);
  useEffect(() => { void load(); }, [load]);

  const act = async (key: string, fn: () => Promise<string>) => {
    setBusy(key); setError(""); setMsg("");
    try { setMsg(await fn()); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(""); }
  };

  const dropCard = (cadence: "weekly" | "monthly") => {
    const drop = rewards?.drops?.[cadence];
    const draw = drop?.draw ?? (rewards?.draw?.cadence === cadence ? rewards.draw : null);
    const icon = cadence === "weekly" ? "🗓️" : "🏆";
    const label = cadence === "weekly" ? t("rewards.weeklyTitle") : t("rewards.monthlyTitle");
    if (drop && !drop.enabled) return (
      <article className="sg-fun-card is-paused" key={cadence}>
        <span className="sg-fun-icon" aria-hidden>{icon}</span><small>{label}</small>
        <h2>Paused</h2><p>Back soon.</p>
      </article>);
    return (
      <article className={`sg-fun-card sg-drop-${cadence}`} key={cadence}>
        <span className="sg-fun-icon" aria-hidden>{icon}</span><small>{label}</small>
        <h2>{draw?.title ?? drop?.title ?? label}</h2>
        <p className="sg-fun-prize">{draw?.prizeDescription || drop?.prizeDescription ||
          "Prize dropping soon 🎁"}</p>
        {draw ? <>
          <div className="sg-fun-meta">
            {draw.endsAt && <span>Ends {draw.endsAt.slice(0, 10)}</span>}
            {draw.myEntries != null && <span>Your entries {draw.myEntries}</span>}
            {draw.sponsorName && <span>By {draw.sponsorName}</span>}
          </div>
          {rewards?.wheel && !rewards.wheel.enabled
            ? <p className="sg-muted">Entries paused.</p>
            : user ? <button className="sg-btn-grab" disabled={busy === draw.id || spinningDraw === draw.id}
                onClick={() => void act(draw.id, async () => {
                  const r = await enterDraw(draw.id);
                  setSpinningDraw(draw.id);
                  setTimeout(() => { setSpinningDraw(""); setDoneDraw(draw.id); }, 3700);
                  return r.message;
                })}>{busy === draw.id || spinningDraw === draw.id ? "Spinning…" : "🎡 Enter free"}</button>
            : <button className="sg-btn-grab" onClick={onNeedAuth}>Sign in to enter</button>}
          {draw.terms && <details className="sg-fun-terms"><summary>Terms</summary><p>{draw.terms}</p></details>}
        </> : <p className="sg-fun-soon">No live prize yet — scratch daily, entries open here.</p>}
      </article>
    );
  };

  const wheelDraw = rewards?.draw ?? rewards?.drops?.weekly.draw ??
    rewards?.drops?.monthly.draw ?? null;
  const wheelCard = (
    <article className="sg-fun-card sg-wheel-card">
      <span className="sg-fun-icon" aria-hidden>🎡</span><small>{t("rewards.wheelKicker")}</small>
      <h2>{t("rewards.wheelTitle")}</h2>
      <p className="sg-fun-prize">{wheelDraw
        ? wheelDraw.prizeDescription || wheelDraw.title
        : "Prize dropping soon 🎁"}</p>
      <LuckyWheel spinning={!!wheelDraw && spinningDraw === wheelDraw.id}
        done={!!wheelDraw && (doneDraw === wheelDraw.id || (wheelDraw.myEntries ?? 0) > 0)} />
      {rewards?.wheel && !rewards.wheel.enabled
        ? <p className="sg-muted">Wheel entries paused by SaveGara.</p>
        : !wheelDraw ? <p className="sg-fun-soon">Wheel is here — entries open when Nexus publishes a real prize. Scratch daily meanwhile.</p>
        : !user ? <button className="sg-btn-grab" onClick={onNeedAuth}>Sign in to spin</button>
        : (wheelDraw.myEntries ?? 0) > 0 && doneDraw !== wheelDraw.id
          ? <p className="sg-fun-result">✅ You're in — {wheelDraw.myEntries} entr{wheelDraw.myEntries === 1 ? "y" : "ies"}</p>
          : <button className="sg-btn-grab"
              disabled={busy === wheelDraw.id || spinningDraw === wheelDraw.id}
              onClick={() => void act(wheelDraw.id, async () => {
                const r = await enterDraw(wheelDraw.id);
                setSpinningDraw(wheelDraw.id);
                setTimeout(() => { setSpinningDraw(""); setDoneDraw(wheelDraw.id); }, 3700);
                return r.message;
              })}>{spinningDraw === wheelDraw.id ? "Spinning…" : "🎡 Spin / Enter free"}</button>}
      {rewards?.wheel?.terms && <details className="sg-fun-terms"><summary>Terms</summary>
        <p>{rewards.wheel.terms}</p></details>}
    </article>
  );

  return (
    <>
      <section className="sg-rewards-hero">
        <div><small>{t("rewards.kicker")}</small><h1>{t("rewards.title")}</h1></div>
        <div className="sg-rewards-balance">
          <b>{user && rewards ? rewards.pointsBalance : "—"}</b><span>points</span>
          {me?.isMember && <em>⭐ Plus member</em>}
        </div>
      </section>
      {msg && <p className="sg-banner" role="status">{msg}</p>}
      {error && <p className="sg-error" role="alert">{error}</p>}

      <div className="sg-fun-grid">
        <article className="sg-fun-card sg-scratch-card">
          <span className="sg-fun-icon" aria-hidden>🎟️</span><small>{t("rewards.scratchKicker")}</small>
          <h2>{t("rewards.scratchTitle")}</h2>
          {rewards?.scratch.enabled === false ? <p>Paused right now.</p>
            : !user ? <button className="sg-btn-grab" onClick={onNeedAuth}>Sign in to scratch</button>
            : scratchPrize ? <ScratchCard prizeLabel={scratchPrize} onRevealed={() => { void load(); }} />
            : rewards?.scratch.playedToday || scratched ? <>
                <p className="sg-fun-result">✅ Done today
                  {rewards?.scratch.today ? ` — ${rewards.scratch.today.prizeKind === "points"
                    ? `+${rewards.scratch.today.pointsAwarded} points`
                    : rewards.scratch.today.prizeKind === "draw_entry" ? "draw entry 🍀"
                    : "better luck tomorrow"}` : ""}</p>
                <p className="sg-muted">New card tomorrow.</p></>
            : <button className="sg-btn-grab" disabled={busy === "scratch"}
                onClick={() => void act("scratch", async () => {
                  const r: any = await playScratch(); setScratched(true);
                  setScratchPrize(r.prizeKind === "points" ? `+${r.pointsAwarded} points`
                    : r.prizeKind === "draw_entry" ? "Lucky draw entry 🍀" : "Better luck tomorrow");
                  return "Rub the card 👆";
                })}>{busy === "scratch" ? "Preparing…" : "🎟️ Get today’s card"}</button>}
          {(rewards?.scratch.odds || rewards?.scratch.terms) &&
            <details className="sg-fun-terms"><summary>Odds &amp; terms</summary>
              {rewards.scratch.odds && <p>{rewards.scratch.odds.filter((o) => o.pct > 0)
                .map((o) => `${o.prize} ${o.pct}%`).join(" · ")}</p>}
              {rewards.scratch.terms && <p>{rewards.scratch.terms}</p>}
            </details>}
        </article>
        {wheelCard}
        {dropCard("weekly")}
        {dropCard("monthly")}
      </div>

      <section className="sg-points-strip">
        <strong>⭐ 100 points = NPR 10 off</strong>
        <span>{rewards && rewards.pointsBalance >= 100
          ? `${formatNpr(rewards.pointsCatalogue?.redeemableNowPaisa ?? 0)} ready to use`
          : "Scratch, invite friends, redeem deals."}</span>
      </section>

      <section className="sg-panel sg-points-panel">
        <div className="sg-profile-head"><h2>⭐ Your points</h2>
          <span>{rewards ? `${rewards.pointsBalance} pts · ${formatNpr(rewards.pointsSummary?.redeemableNowPaisa ?? rewards.pointsCatalogue?.redeemableNowPaisa ?? 0)} ready` : "Sign in to see points"}</span></div>
        <div className="sg-points-how">
          <div><strong>Earn</strong><p>{t("rewards.pointsEarn")}</p></div>
          <div><strong>Redeem</strong><p>{t("rewards.pointsRedeem")}</p></div>
          <div><strong>Returned</strong><p>{t("rewards.pointsReturned")}</p></div>
        </div>
        {user && rewards?.pointsSummary && <div className="sg-points-totals">
          <span>Earned <b>{rewards.pointsSummary.earned}</b></span>
          <span>Redeemed <b>{rewards.pointsSummary.redeemed}</b></span>
          <span>Returned <b>{rewards.pointsSummary.returned}</b></span>
          <span>Balance <b>{rewards.pointsSummary.balance}</b></span>
        </div>}
        {user ? rewards?.pointsLedger?.length ? <div className="sg-points-ledger">
          {rewards.pointsLedger.map((entry) => <div className="sg-points-row" key={entry.id}>
            <div><strong>{entry.label}</strong>
              <small>{new Date(entry.createdAt).toLocaleString()}
                {entry.note ? ` · ${entry.note}` : ""}</small></div>
            <div className={entry.delta >= 0 ? "sg-points-plus" : "sg-points-minus"}>
              <strong>{entry.delta >= 0 ? "+" : ""}{entry.delta} pts</strong>
              {entry.balanceAfter != null && <small>balance {entry.balanceAfter}</small>}
            </div>
          </div>)}
        </div> : <p className="sg-muted">No points yet — scratch today or invite a friend.</p>
        : <button className="sg-btn-primary" onClick={onNeedAuth}>Sign in to see point history</button>}
      </section>

      <section className="sg-panel sg-plus-card">
        <div className="sg-profile-head"><h2>⭐ SaveGara Plus</h2>
          {me?.isMember && <span>Member{me.plus?.expiresAt ? ` · until ${me.plus.expiresAt.slice(0, 10)}` : ""}</span>}</div>
        {plans ? <>
          <div className="sg-row">{plans.plans.map((pl) => (
            <button key={pl.plan} className={plan === pl.plan ? "sg-chip active" : "sg-chip"}
              onClick={() => setPlan(pl.plan)}>{pl.label} · {formatNpr(pl.pricePaisa)}</button>))}
          </div>
          <div className="sg-plus-perks">{plans.perks.map((perk) => <span key={perk}>✓ {perk}</span>)}</div>
        </> : <p className="sg-muted">Loading Plus…</p>}

        {me?.isMember ? <>
          <p className="sg-muted">Show-&amp;-save card</p>
          <p className="sg-claim-code">{me.cardCode}</p>
        </> : me?.plus?.status === "pending_payment"
          ? <p className="sg-banner">⏳ Payment checking — we’ll notify you.</p>
          : !user ? <button className="sg-btn-grab" onClick={onNeedAuth}>Sign in to join Plus</button>
          : <details className="sg-plus-pay"><summary>{t("plus.join")}</summary>
              <div className="sg-form">
                {plans?.payment.note && <p className="sg-muted">{plans.payment.note}</p>}
                {plans?.payment.detailsPublished && plans.payment.details ? (() => {
                  const d = plans.payment.details as Record<string, string | undefined>;
                  const rows = [["eSewa", d.esewa], ["Khalti", d.khalti], ["FonePay", d.fonepay],
                    ["Bank", [d.bankName, d.accountName, d.accountNumber].filter(Boolean).join(" · ")]]
                    .filter(([, v]) => v);
                  return <div className="sg-banner">{rows.map(([k, v]) =>
                    <p key={k} style={{ margin: "4px 0" }}><strong>{k}:</strong> {v}</p>)}
                    {d.instructions && <p style={{ margin: "4px 0" }}>{d.instructions}</p>}</div>;
                })() : <p className="sg-banner">Payment details are not published yet — do not pay anyone yet.</p>}
                <label>Paid with<select value={provider} onChange={(e) => setProvider(e.target.value)}>
                  <option value="esewa">eSewa</option><option value="khalti">Khalti</option>
                  <option value="fonepay">FonePay QR</option><option value="bank">Bank transfer</option>
                </select></label>
                <label>Transaction ID<input value={txn} onChange={(e) => setTxn(e.target.value)}
                  placeholder="e.g. 000ABC123" /></label>
                <button className="sg-btn-grab" disabled={busy === "plus" || txn.trim().length < 4 || !plans?.payment.detailsPublished}
                  onClick={() => void act("plus", async () =>
                    (await subscribePlus(plan, provider, txn.trim())).message)}>
                  {busy === "plus" ? "Submitting…" : "Submit payment"}</button>
                <div className="sg-row">
                  <input value={promo} onChange={(e) => setPromo(e.target.value.toUpperCase())}
                    placeholder="Promo code" style={{ flex: 1 }} />
                  <button className="sg-btn-primary" disabled={promo.trim().length < 3}
                    onClick={() => void act("promo", async () =>
                      (await apiPost<any>("/plus/promo/redeem", { code: promo.trim() })).message)}>
                    Redeem</button>
                </div>
              </div>
            </details>}
      </section>
    </>
  );
}

interface ChatMsg { from: "user" | "bot"; text: string; deals?: ChatDeal[] }

function AskSaveGara({ user, company, onSignIn, onOpenDeal }: {
  user: Customer | null;
  company?: SiteStatus["company"];
  onSignIn: () => void;
  onOpenDeal: (d: ChatDeal) => void;
}) {
  const t = useText();
  const dealPageSize = useDealPageSize();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState<ChatMsg[]>([
    { from: "bot", text: t("chat.greeting") },
  ]);
  const greeting = t("chat.greeting");
  useEffect(() => {
    setMsgs((m) => m.length === 1 && m[0].from === "bot" ? [{ from: "bot", text: greeting }] : m);
  }, [greeting]);
  const [quick, setQuick] = useState<string[]>(["Cheapest deals", "Sasto deal chha?", "How do I claim?", "SaveGara Plus kati?"]);
  const [lastIssue, setLastIssue] = useState("");
  // Only shown when Ask genuinely cannot solve it: email / call / ticket.
  const [needsHelp, setNeedsHelp] = useState(false);
  const [claimCode, setClaimCode] = useState("");
  const [voiceOn, setVoiceOn] = useState(false);
  const [voiceLang, setVoiceLang] = useState<VoiceLanguageMode>("auto");
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState("");
  const [showLatest, setShowLatest] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const voiceFallbackUsed = useRef(false);
  const logRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const canListen = speechRecognitionSupported();
  const canSpeak = speechSynthesisSupported();

  const scrollToLatest = useCallback((smooth = true) => {
    const log = logRef.current;
    if (!log) return;
    log.scrollTo({ top: log.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    nearBottomRef.current = true;
    setShowLatest(false);
  }, []);

  // Follow new messages only while the reader is at the latest end, so
  // scrolling back through the conversation is never fought. After
  // speaking, the answer lands in view and 🎤/typing stay reachable.
  useEffect(() => {
    if (!open) return;
    if (nearBottomRef.current) {
      const id = window.requestAnimationFrame(() => scrollToLatest(false));
      return () => window.cancelAnimationFrame(id);
    }
    setShowLatest(true);
  }, [msgs, busy, needsHelp, open, scrollToLatest]);

  useEffect(() => () => {
    recognitionRef.current?.abort?.();
    stopSpeaking();
  }, []);

  const addBot = (text: string, deals?: ChatDeal[]) => {
    setMsgs((m) => [...m, { from: "bot", text, deals }]);
    if (voiceOn) speakText(text, voiceLang);
  };

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || busy) return;
    nearBottomRef.current = true;
    setInput(""); setVoiceNote("");
    setMsgs((m) => [...m, { from: "user", text: message }]);
    if (/^(talk to a person|human|manche chahiyo|मान्छे चाहियो)$/i.test(message)) {
      setNeedsHelp(false);
      addBot("Tell me exactly what happened — deal/vendor, claim code if you have one, and what went wrong. I will try to solve it here first.");
      return;
    }
    setBusy(true); setLastIssue(message); setNeedsHelp(false);
    try {
      const r = await askSaveGara(message);
      setQuick(r.quickPrompts);
      addBot(r.reply, r.deals);
      setNeedsHelp(!!r.needsHuman);
    } catch (e) {
      addBot(e instanceof Error ? e.message : "Could not reach SaveGara.");
      setNeedsHelp(true);
    } finally { setBusy(false); }
  };

  const escalate = async () => {
    const problem = input.trim() || lastIssue;
    if (!problem || busy || !user) return;
    setBusy(true);
    try {
      const transcript = msgs.map((m) => `${m.from}: ${m.text}`).join("\n");
      const r = await escalateChat({
        message: problem, transcript,
        attemptedResolution: true, stillNeedsHuman: true,
        claimCode: claimCode.trim() || undefined,
        contactConsent: true,
      });
      setInput(""); setNeedsHelp(false);
      addBot(r.message);
    } catch (e) {
      addBot(e instanceof Error ? e.message :
        "No ticket created yet — add what happened, deal/vendor and claim code if you have one.");
      setNeedsHelp(true);
    } finally { setBusy(false); }
  };

  const startListening = (lang: string) => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceNote("Voice input is not supported in this browser — type instead, or try Chrome/Android Chrome.");
      return;
    }
    recognitionRef.current?.abort?.();
    const recognition = new Ctor();
    recognitionRef.current = recognition;
    recognition.lang = lang;
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 3;
    let sent = false;
    recognition.onresult = (event: any) => {
      const alternatives: string[] = [];
      let final = false;
      for (const result of Array.from(event.results ?? []) as any[]) {
        for (const alt of Array.from(result ?? []) as any[])
          if (alt?.transcript) alternatives.push(alt.transcript);
        if (result.isFinal) final = true;
      }
      const transcript = pickTranscript(alternatives);
      if (transcript) setInput(transcript);
      if (final && transcript && !sent) {
        sent = true;
        setListening(false);
        setVoiceNote("");
        void send(transcript);
      }
    };
    recognition.onerror = (event: any) => {
      setListening(false);
      // Auto mode: if the Nepali recogniser is unavailable on this phone,
      // retry once in English instead of dead-ending the conversation.
      if (voiceLang === "auto" && lang === "ne-NP" && !voiceFallbackUsed.current &&
          ["language-not-supported", "service-not-allowed"].includes(event?.error)) {
        voiceFallbackUsed.current = true;
        setVoiceNote("Nepali voice is not available here — listening in English. Speak now.");
        startListening("en-NP");
        return;
      }
      setVoiceNote(event?.error === "not-allowed"
        ? "Microphone permission was blocked — allow mic access or type your question."
        : "Could not hear that clearly — tap 🎤 and try again, or type.");
    };
    recognition.onend = () => {
      setListening(false);
      if (recognitionRef.current === recognition) recognitionRef.current = null;
    };
    try {
      recognition.start();
      setListening(true);
      setVoiceNote(voiceLang === "en-NP"
        ? "Listening… speak now."
        : "Listening… Nepali or English — बोल्नुहोस् / speak now.");
    } catch {
      setListening(false);
      setVoiceNote("Voice input could not start in this browser — type instead.");
    }
  };

  const toggleListening = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      setVoiceNote("");
      return;
    }
    voiceFallbackUsed.current = false;
    startListening(recognitionLangFor(voiceLang));
  };

  const toggleVoice = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    if (!next) stopSpeaking();
    else if (!canSpeak) setVoiceNote("Spoken answers are not supported in this browser.");
    else speakText("Voice answers on. Ask me anything.", voiceLang);
  };

  const closeChat = () => {
    recognitionRef.current?.abort?.();
    recognitionRef.current = null;
    setListening(false);
    stopSpeaking();
    setOpen(false);
  };

  if (!open)
    return (
      <button className="sg-chat-fab" onClick={() => setOpen(true)} aria-label={t("chat.title")}>
        <span aria-hidden>💬</span><span className="sg-chat-label">{t("chat.title")}</span>
      </button>
    );
  return (
    <section className="sg-chat" aria-label={t("chat.title")}>
      <header>
        <strong>{t("chat.title")}</strong>
        <span className="sg-muted"> Solves first · real deals only</span>
        <button className="sg-sheet-close" onClick={closeChat}
          aria-label="Close chat">✕</button>
      </header>
      <div className="sg-chat-voicebar">
        <button className="sg-chip" onClick={toggleListening} disabled={busy}
          aria-pressed={listening} title={canListen ? "Speak Nepali or English" : "Voice input not supported here"}>
          {listening ? "⏹ Stop listening" : "🎤 Speak"}
        </button>
        <button className={`sg-chip ${voiceOn ? "active" : ""}`} onClick={toggleVoice}
          aria-pressed={voiceOn} title={canSpeak ? "Hear answers aloud" : "Spoken answers not supported here"}>
          {voiceOn ? "🔊 Voice on" : "🔇 Voice off"}
        </button>
        <select aria-label="Voice language" value={voiceLang}
          onChange={(e) => setVoiceLang(e.target.value as VoiceLanguageMode)}>
          <option value="auto">Auto · नेपाली + English</option>
          <option value="ne-NP">नेपाली</option>
          <option value="en-NP">English</option>
        </select>
      </div>
      {voiceNote && <p className="sg-muted sg-chat-voicenote" role="status">{voiceNote}</p>}
      <div className="sg-chat-log" ref={logRef} tabIndex={0} aria-label="Chat history"
        onScroll={(e) => {
          const log = e.currentTarget;
          nearBottomRef.current =
            log.scrollHeight - log.scrollTop - log.clientHeight < 80;
          setShowLatest(!nearBottomRef.current);
        }}>
        {msgs.map((m, i) => (
          <div key={i} className={m.from === "user" ? "sg-chat-msg user" : "sg-chat-msg"}>
            <p style={{ whiteSpace: "pre-wrap" }}>{m.text}</p>
            {m.deals?.slice(0, dealPageSize).map((d) => (
              <button key={d.id} className="sg-chat-deal" onClick={() => onOpenDeal(d)}>
                <strong>{d.title}</strong> · {d.vendorName} · {formatNpr(customerPricePaisa(d))}{" "}
                <s>{formatNpr(d.normalPricePaisa)}</s> · {d.quantityLeft} left — View &amp; claim
              </button>
            ))}
          </div>
        ))}
        {busy && <p className="sg-muted">{t("chat.checking")}</p>}
      </div>
      {showLatest && <button className="sg-chip sg-chat-latest"
        onClick={() => scrollToLatest()}>↓ Latest</button>}
      {needsHelp && <div className="sg-chat-escalation">
        <strong>{t("chat.humanTitle")}</strong>
        <div className="sg-chat-contact">
          {company?.supportEmail && <a className="sg-btn-ghost"
            href={`mailto:${company.supportEmail}?subject=${encodeURIComponent("SaveGara help")}&body=${encodeURIComponent(lastIssue)}`}>
            ✉️ Email us</a>}
          {(company?.supportPhone || company?.whatsapp) && <a className="sg-btn-ghost"
            href={`tel:${company.supportPhone || company.whatsapp}`}>
            📞 Call {company.supportPhone || company.whatsapp}</a>}
          {!company?.supportEmail && !company?.supportPhone && !company?.whatsapp &&
            <p className="sg-muted">Email/call details are being set up in Nexus → Settings → Company profile.</p>}
        </div>
        {user ? <>
          <input value={claimCode} onChange={(e) => setClaimCode(e.target.value)}
            placeholder="Claim code (if about a deal)" aria-label="Claim code" />
          <button className="sg-btn-grab" disabled={busy || !(input.trim() || lastIssue)}
            onClick={() => void escalate()}>
            {busy ? "Checking…" : "Open a ticket"}
          </button>
        </> : <>
          <p className="sg-muted">Tickets are for registered customers — sign in and I will attach this chat.</p>
          <button className="sg-btn-grab" onClick={() => { closeChat(); onSignIn(); }}>
            Sign in to open a ticket
          </button>
        </>}
      </div>}
      <div className="sg-chip-rail">
        {quick.map((q) => (
          <button key={q} className="sg-chip" disabled={busy} onClick={() => void send(q)}>{q}</button>
        ))}
      </div>
      <div className="sg-row sg-chat-compose">
        <input value={input} onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void send(input); }}
          placeholder={t("chat.placeholder")}
          aria-label="Ask SaveGara" style={{ flex: 1 }} />
        <button className="sg-btn-primary" disabled={busy || !input.trim()}
          onClick={() => void send(input)}>Send</button>
      </div>
      <p className="sg-muted sg-chat-privacy">🎤 Voice uses your browser speech service;
        SaveGara receives only the text question, never your audio recording.</p>
    </section>
  );
}
