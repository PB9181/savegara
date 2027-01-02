import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";
import { parseChatDealQuery } from "../src/shared/chat-query";
import {
  SITE_TEXT_DEFS, SITE_TEXT_DEFAULTS, cleanSiteTextOverrides, mergeSiteTexts,
} from "../src/shared/site-text";

/** Silver, 28 Dec 2026: "show me a deal that cost less than 3500, more
 *  than 4000 but no filter shows all" + admin-editable app texts +
 *  aligned mobile deal cards. */

describe("chat deal-query parser — exact filters", () => {
  it("less than / under is a strict ceiling", () => {
    const q = parseChatDealQuery("show me a deal that cost less than 3500");
    expect(q.priceMaxPaisa).toBe(350_000);
    expect(q.priceMaxStrict).toBe(true);
    expect(q.labels).toContain("under NPR 3,500");
    expect(parseChatDealQuery("spa under Rs 3,500").priceMaxPaisa).toBe(350_000);
    expect(parseChatDealQuery("deal up to 3500").priceMaxStrict).toBe(false);
  });
  it("more than / over is a strict floor", () => {
    const q = parseChatDealQuery("deals more than 4000");
    expect(q.priceMinPaisa).toBe(400_000);
    expect(q.priceMinStrict).toBe(true);
    expect(parseChatDealQuery("at least 4000 ko deal").priceMinStrict).toBe(false);
  });
  it("less than 3500 AND more than 4000 is called out, not ignored", () => {
    const q = parseChatDealQuery("deal less than 3500, more than 4000");
    expect(q.contradiction).toContain("No deal can be both");
  });
  it("between / range / hajar / k amounts", () => {
    const q = parseChatDealQuery("food deals between 1000 and 2500");
    expect(q.priceMinPaisa).toBe(100_000);
    expect(q.priceMaxPaisa).toBe(250_000);
    expect(q.categorySlugs).toContain("food");
    expect(parseChatDealQuery("spa 3.5 hajar bhanda kam").priceMaxPaisa).toBe(350_000);
    expect(parseChatDealQuery("deals under 3.5k").priceMaxPaisa).toBe(350_000);
    expect(parseChatDealQuery("३५०० bhanda kam deal").priceMaxPaisa).toBe(350_000);
  });
  it("discount %, category, area, slots, payment, people", () => {
    const q = parseChatDealQuery(
      "spa deals in Thamel at least 30% off, bookable slot tomorrow evening, pay at venue, for 2 people");
    expect(q.discountMinPct).toBe(30);
    expect(q.categorySlugs).toContain("spa");
    expect(q.areas).toContain("thamel");
    expect(q.bookableOnly).toBe(true);
    expect(q.slotDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(q.slotFromTime).toBe("16:00");
    expect(q.paymentMode).toBe("pay_at_venue");
    expect(q.minQuantityLeft).toBe(2);
    expect(parseChatDealQuery("more than 40 percent discount dental").discountMinStrict).toBe(true);
    expect(parseChatDealQuery("top rated deals").sort).toBe("rating");
    expect(parseChatDealQuery("cheapest deals").sort).toBe("price_low");
  });
});

function makeD1() {
  const db = new DatabaseSync(":memory:");
  const root = join(process.cwd(), "database");
  db.exec(readFileSync(join(root, "schema.sql"), "utf8"));
  db.exec(readFileSync(join(root, "seed-demo.sql"), "utf8"));
  // Extra live deals so filters must actually discriminate:
  // demo_deal = spa Thamel NPR 1,499 (50% off, token, bookable)
  db.exec(`
    INSERT INTO vendor_branches (id, vendor_id, name, area, city, is_primary, created_at, updated_at)
    VALUES ('branch_patan','demo_vendor','Patan branch','Patan','Lalitpur',0,
      '2026-12-26T00:00:00Z','2026-12-26T00:00:00Z');
    INSERT INTO deals (id, vendor_id, category_id, title, description, status,
      normal_price_paisa, deal_price_paisa, quantity_total, quantity_claimed,
      payment_mode, bookable, branch_ids_json, expires_at, created_at, updated_at) VALUES
    ('deal_food_expensive','demo_vendor','cat_food','Family dinner Patan','Dinner','live',
      500000,450000,10,0,'pay_at_venue',0,'["branch_patan"]','2099-01-01T00:00:00Z',
      '2026-12-26T00:00:00Z','2026-12-26T00:00:00Z'),
    ('deal_dental_cheap','demo_vendor','cat_dental','Dental checkup','Checkup','live',
      200000,90000,5,0,'pay_at_venue',1,NULL,'2099-01-01T00:00:00Z',
      '2026-12-26T00:00:00Z','2026-12-26T00:00:00Z');
  `);
  const prepare = (sql: string) => {
    let params: unknown[] = [];
    const stmt = {
      bind(...p: unknown[]) { params = p; return stmt; },
      async first() { return db.prepare(sql).get(...(params as any[])) ?? null; },
      async all() { return { results: db.prepare(sql).all(...(params as any[])) }; },
      async run() { const r = db.prepare(sql).run(...(params as any[]));
        return { meta: { changes: Number(r.changes) } }; },
    };
    return stmt;
  };
  return { prepare, batch: async (s: any[]) => Promise.all(s.map((x) => x.run())), raw: db } as any;
}

let DB: any;
beforeAll(() => { DB = makeD1(); });
async function req(path: string, opts: any = {}) {
  const res = await app.request(path, {
    method: opts.method ?? "GET",
    headers: { "content-type": "application/json",
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB, APP_ENV: "test" });
  return { status: res.status, json: await res.json() as any };
}
const chat = (message: string) => req("/api/v1/chat", { method: "POST", body: { message } });

describe("Ask SaveGara exact search (API)", () => {
  it("under 3500 returns only deals under 3500", async () => {
    const r = await chat("show me a deal that cost less than 3500");
    expect(r.json.exact).toBe(true);
    expect(r.json.deals.length).toBeGreaterThan(0);
    expect(r.json.deals.every((d: any) => d.dealPricePaisa < 350_000)).toBe(true);
    expect(r.json.deals.map((d: any) => d.id)).not.toContain("deal_food_expensive");
  });
  it("more than 4000 returns only deals over 4000", async () => {
    const r = await chat("deals more than 4000");
    expect(r.json.deals.map((d: any) => d.id)).toEqual(["deal_food_expensive"]);
    expect(r.json.totalMatches).toBe(1);
  });
  it("contradictory price asks for one side, shows nothing", async () => {
    const r = await chat("deal less than 3500, more than 4000");
    expect(r.json.deals).toEqual([]);
    expect(r.json.reply).toContain("No deal can be both");
  });
  it("category + area + discount combine exactly", async () => {
    const r = await chat("spa deals in Thamel at least 30% off");
    expect(r.json.deals.map((d: any) => d.id).sort()).toEqual(["demo_deal"]);
    const none = await chat("dental deals in Patan under 500");
    expect(none.json.deals).toEqual([]);
    expect(none.json.reply).toContain("No live deal matches");
  });
  it("between, bookable, payment and keyword no-match stay exact", async () => {
    const between = await chat("deals between 1000 and 2000");
    expect(between.json.deals.map((d: any) => d.id).sort()).toEqual(["demo_deal"]);
    const bookable = await chat("bookable deals under 1000");
    expect(bookable.json.deals.map((d: any) => d.id)).toEqual(["deal_dental_cheap"]);
    const pay = await chat("pay at venue deals more than 4000");
    expect(pay.json.deals.map((d: any) => d.id)).toEqual(["deal_food_expensive"]);
    const keyword = await chat("helicopter ride deal");
    expect(keyword.json.deals).toEqual([]);
  });
});

describe("site-text CMS", () => {
  it("registry covers the app and merge/clean behave", () => {
    expect(SITE_TEXT_DEFS.length).toBeGreaterThan(100);
    const groups = new Set(SITE_TEXT_DEFS.map((d) => d.group));
    for (const g of ["Header & navigation", "Homepage hero", "Footer",
      "Ask SaveGara", "Vendor portal", "Rewards & Plus"])
      expect(groups.has(g)).toBe(true);
    expect(mergeSiteTexts({ "hero.title": "Mero headline", bogus: "x" })["hero.title"])
      .toBe("Mero headline");
    expect(cleanSiteTextOverrides({
      "hero.title": SITE_TEXT_DEFAULTS["hero.title"], "nav.deals": "  Deals haru  ",
      nope: "x" })).toEqual({ "nav.deals": "Deals haru" });
  });
  it("admin saves, app reads, reset restores defaults", async () => {
    const login = await req("/api/v1/nexus/auth/login", { method: "POST",
      body: { email: "demo-nexus@savegara.local", password: "demo-nexus-password" } });
    const token = login.json.token;
    expect(token).toBeTruthy();
    const before = await req("/api/v1/site-status");
    expect(before.json.texts["hero.title"]).toBe(SITE_TEXT_DEFAULTS["hero.title"]);

    const saved = await req("/api/v1/nexus/site-texts", { method: "PUT", token,
      body: { texts: { "hero.title": "Silver ko headline",
        "nearby.help": "Mero nearby line", "nav.deals": SITE_TEXT_DEFAULTS["nav.deals"] } } });
    expect(saved.status).toBe(200);
    expect(saved.json.overrides).toEqual({
      "hero.title": "Silver ko headline", "nearby.help": "Mero nearby line" });

    const after = await req("/api/v1/site-status");
    expect(after.json.texts["hero.title"]).toBe("Silver ko headline");
    expect(after.json.nearbyHelpText).toBe("Mero nearby line");

    const bad = await req("/api/v1/nexus/site-texts", { method: "PUT", token,
      body: { texts: { "no.such.key": "x" } } });
    expect(bad.status).toBe(422);

    const resetOne = await req("/api/v1/nexus/site-texts/reset",
      { method: "POST", token, body: { key: "hero.title" } });
    expect(resetOne.json.texts["hero.title"]).toBe(SITE_TEXT_DEFAULTS["hero.title"]);
    expect(resetOne.json.overrides["nearby.help"]).toBe("Mero nearby line");

    const resetAll = await req("/api/v1/nexus/site-texts/reset",
      { method: "POST", token, body: {} });
    expect(resetAll.json.overrides).toEqual({});
    const guest = await req("/api/v1/nexus/site-texts");
    expect(guest.status).toBe(401);
  });
  it("customer/vendor/nexus actually consume the registry", () => {
    const root = join(process.cwd(), "src");
    const customer = readFileSync(join(root, "customer/App.tsx"), "utf8");
    const upgrade = readFileSync(join(root, "customer/Upgrade.tsx"), "utf8");
    const card = readFileSync(join(root, "customer/DealCard.tsx"), "utf8");
    const vendor = readFileSync(join(root, "vendor/App.tsx"), "utf8");
    const nexus = readFileSync(join(root, "nexus/App.tsx"), "utf8");
    const editor = readFileSync(join(root, "nexus/SiteTextEditor.tsx"), "utf8");
    expect(customer).toContain('t("hero.title")');
    expect(customer).toContain('t("footer.slogan")');
    expect(customer).toContain('t("chat.greeting")');
    expect(upgrade).toContain('t("nearby.help")');
    expect(card).toContain('t("deal.grab")');
    expect(vendor).toContain('t("vendor.portalTitle")');
    expect(nexus).toContain("SiteTextEditor");
    expect(editor).toContain("Reset all to defaults");
    expect(editor).toContain("Preview (unsaved edits included)");
  });
});

describe("mobile deal cards aligned", () => {
  it("equal height, fixed rows, Grab pinned to bottom", () => {
    const css = readFileSync(join(process.cwd(), "src/customer/app.css"), "utf8");
    const card = readFileSync(join(process.cwd(), "src/customer/DealCard.tsx"), "utf8");
    expect(css).toContain(".sg-deal-grid .sg-deal-card, .sg-deal-rail .sg-deal-card { height: 100%; }");
    expect(css).toContain(".sg-deal-body .sg-btn-grab { margin-top: auto; }");
    expect(css).toContain(".sg-deal-distance { margin: 0; min-height: 1.35em;");
    expect(css).toContain(".sg-deal-meta { min-height: 2.8em;");
    expect(css).toContain(".sg-deal-vendor { min-height: 1.35em;");
    // Distance row always rendered (reserved on desktop so rows line
    // up; marked is-empty so mobile one-per-row cards hide the blank).
    expect(card).toContain('"sg-deal-distance is-empty"');
    expect(card).not.toContain("{distanceLabel &&");
  });
});
