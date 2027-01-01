import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";
import {
  DEAL_PAGE_SIZE, DEAL_PAGE_SIZE_DESKTOP, DEAL_PAGE_SIZE_SMALL_SCREEN,
  DEAL_SMALL_SCREEN_MAX_WIDTH, clampDealPage, dealPageCount, dealPageSizeForWidth,
  paginateDeals, paginationItems, remapDealPage,
} from "../src/shared/layout";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
function seeded() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(read("database/schema.sql"));
  raw.exec(read("database/seed-demo.sql"));
  raw.exec(read("database/seed-placeholder-test.sql"));
  const prepare = (sql: string) => {
    let params: unknown[] = [];
    const stmt = {
      bind(...p: unknown[]) { params = p; return stmt; },
      async first() { return raw.prepare(sql).get(...(params as any[])) ?? null; },
      async all() { return { results: raw.prepare(sql).all(...(params as any[])) }; },
      async run() {
        const r = raw.prepare(sql).run(...(params as any[]));
        return { meta: { changes: Number(r.changes) } };
      },
    };
    return stmt;
  };
  return { prepare, batch: async (s: any[]) => Promise.all(s.map((x) => x.run())), raw } as any;
}
async function req(db: any, path: string, headers: Record<string, string> = {}) {
  const res = await app.request(path, { headers }, { DB: db, APP_ENV: "test" });
  return { status: res.status, json: await res.json() as any };
}

describe("deal pagination: max 6 small screen / 12 desktop, numbered pages, no Load more", () => {
  it("helpers page 36 deals as 12 + 12 + 12 and clamp safely", () => {
    expect(DEAL_PAGE_SIZE).toBe(12);
    const items = Array.from({ length: 36 }, (_, i) => i + 1);
    expect(paginateDeals(items, 1).visible).toHaveLength(12);
    expect(paginateDeals(items, 2)).toMatchObject({ page: 2, totalPages: 3, start: 13, end: 24 });
    expect(paginateDeals(items, 3).visible).toHaveLength(12);
    expect(paginateDeals(items, 99).page).toBe(3);
    expect(dealPageCount(0)).toBe(1);
    expect(clampDealPage(0, 36)).toBe(1);
    expect(paginationItems(10, 20)).toEqual([1, 2, "ellipsis", 9, 10, 11, "ellipsis", 19, 20]);
  });

  it("smaller screens page at 6, desktop at 12, breakpoint 760px", () => {
    expect(DEAL_PAGE_SIZE_DESKTOP).toBe(12);
    expect(DEAL_PAGE_SIZE_SMALL_SCREEN).toBe(6);
    expect(DEAL_SMALL_SCREEN_MAX_WIDTH).toBe(760);
    expect(dealPageSizeForWidth(360)).toBe(6);
    expect(dealPageSizeForWidth(760)).toBe(6);
    expect(dealPageSizeForWidth(761)).toBe(12);
    expect(dealPageSizeForWidth(1440)).toBe(12);
    const items = Array.from({ length: 36 }, (_, i) => i + 1);
    expect(paginateDeals(items, 1, 6).visible).toHaveLength(6);
    expect(paginateDeals(items, 2, 6)).toMatchObject({ page: 2, totalPages: 6, start: 7, end: 12 });
    expect(paginateDeals(items, 6, 6).visible).toHaveLength(6);
    expect(dealPageCount(13, 6)).toBe(3);
    expect(clampDealPage(99, 13, 6)).toBe(3);
    // Crossing the breakpoint keeps the first visible deal in view.
    expect(remapDealPage(3, 12, 6)).toBe(5);
    expect(remapDealPage(5, 6, 12)).toBe(3);
    expect(remapDealPage(1, 12, 6)).toBe(1);
    expect(remapDealPage(6, 6, 12, 36)).toBe(3);
  });

  it("main/search/filter API pages are disjoint 12s with metadata", async () => {
    const db = seeded();
    const pages = [];
    for (const offset of [0, 12, 24]) {
      const r = await req(db, `/api/v1/deals?search=%5BTEST%5D&limit=12&offset=${offset}`);
      expect(r.status).toBe(200);
      expect(r.json.deals).toHaveLength(12);
      expect(r.json).toMatchObject({ totalMatching: 36, pageSize: 12, totalPages: 3 });
      pages.push(r.json.deals.map((d: any) => d.id));
    }
    expect(new Set(pages.flat()).size).toBe(36);
    expect(pages[0]).not.toEqual(expect.arrayContaining(pages[1]));
    const category = await req(db, "/api/v1/deals?category=spa&limit=12&offset=0");
    expect(category.json.deals.length).toBeLessThanOrEqual(12);
    expect(category.json.page).toBe(1);
  });

  it("Nearby located and unlocated lists each page at 12", async () => {
    const db = seeded();
    const first = await req(db, "/api/v1/deals/nearby?preset=thamel&radius_miles=25&page=1");
    const second = await req(db, "/api/v1/deals/nearby?preset=thamel&radius_miles=25&page=2");
    expect(first.json.deals).toHaveLength(12);
    expect(second.json.deals).toHaveLength(12);
    expect(first.json.totalNearby).toBeGreaterThan(24);
    expect(first.json).toMatchObject({ page: 1, pageSize: 12 });
    expect(second.json.page).toBe(2);
    const firstIds = new Set(first.json.deals.map((d: any) => d.id));
    expect(second.json.deals.some((d: any) => firstIds.has(d.id))).toBe(false);

    db.raw.exec("UPDATE vendor_branches SET lat=NULL, lng=NULL WHERE id LIKE 'test_branch_%'");
    const unlocated = await req(db,
      "/api/v1/deals/nearby?preset=thamel&radius_miles=25&include_unlocated=1&unlocated_page=2");
    expect(unlocated.json.unlocatedDeals).toHaveLength(12);
    expect(unlocated.json.unlocatedLiveDeals).toBeGreaterThanOrEqual(36);
    expect(unlocated.json.unlocatedPage).toBe(2);
    expect(unlocated.json.unlocatedTotalPages).toBeGreaterThanOrEqual(3);
  });

  it("Saved deals page at 12; unpaged saved still returns all heart IDs", async () => {
    const db = seeded();
    const token = "pagination-test-token";
    const hash = createHash("sha256").update(token).digest("hex");
    db.raw.prepare(`INSERT INTO sessions (id,user_id,token_hash,expires_at,created_at)
      VALUES ('ses_page','demo_customer',?,datetime('now','+1 day'),datetime('now'))`).run(hash);
    const dealIds = db.raw.prepare(
      "SELECT id FROM deals WHERE id LIKE 'test_deal_%' ORDER BY id LIMIT 13").all() as any[];
    dealIds.forEach((d, i) => db.raw.prepare(
      "INSERT INTO saved_deals (user_id,deal_id,created_at) VALUES ('demo_customer',?,?)")
      .run(d.id, `2026-01-01T00:00:${String(i).padStart(2, "0")}Z`));
    const auth = { authorization: `Bearer ${token}` };
    const page1 = await req(db, "/api/v1/saved?limit=12&page=1", auth);
    const page2 = await req(db, "/api/v1/saved?limit=12&page=2", auth);
    expect(page1.json.saved).toHaveLength(12);
    expect(page2.json.saved).toHaveLength(1);
    expect(page1.json).toMatchObject({ total: 13, page: 1, pageSize: 12, totalPages: 2 });
    const all = await req(db, "/api/v1/saved", auth);
    expect(all.json.saved).toHaveLength(13);
  });

  it("small-screen limit=6 pages deals, Nearby and Saved in disjoint 6s", async () => {
    const db = seeded();
    const pages = [];
    for (const offset of [0, 6, 12]) {
      const r = await req(db, `/api/v1/deals?search=%5BTEST%5D&limit=6&offset=${offset}`);
      expect(r.json.deals).toHaveLength(6);
      expect(r.json).toMatchObject({ totalMatching: 36, pageSize: 6, totalPages: 6 });
      pages.push(r.json.deals.map((d: any) => d.id));
    }
    expect(new Set(pages.flat()).size).toBe(18);

    const nearby1 = await req(db, "/api/v1/deals/nearby?preset=thamel&radius_miles=25&limit=6&page=1");
    const nearby2 = await req(db, "/api/v1/deals/nearby?preset=thamel&radius_miles=25&limit=6&page=2");
    expect(nearby1.json.deals).toHaveLength(6);
    expect(nearby2.json.deals).toHaveLength(6);
    expect(nearby1.json).toMatchObject({ page: 1, pageSize: 6 });
    const nearbyIds = new Set(nearby1.json.deals.map((d: any) => d.id));
    expect(nearby2.json.deals.some((d: any) => nearbyIds.has(d.id))).toBe(false);
    db.raw.exec("UPDATE vendor_branches SET lat=NULL, lng=NULL WHERE id LIKE 'test_branch_%'");
    const unlocated = await req(db,
      "/api/v1/deals/nearby?preset=thamel&radius_miles=25&limit=6&include_unlocated=1&unlocated_page=2");
    expect(unlocated.json.unlocatedDeals).toHaveLength(6);
    expect(unlocated.json.unlocatedPage).toBe(2);

    const token = "pagination-small-token";
    const hash = createHash("sha256").update(token).digest("hex");
    db.raw.prepare(`INSERT INTO sessions (id,user_id,token_hash,expires_at,created_at)
      VALUES ('ses_page_small','demo_customer',?,datetime('now','+1 day'),datetime('now'))`).run(hash);
    const dealIds = db.raw.prepare(
      "SELECT id FROM deals WHERE id LIKE 'test_deal_%' ORDER BY id LIMIT 13").all() as any[];
    dealIds.forEach((d, i) => db.raw.prepare(
      "INSERT INTO saved_deals (user_id,deal_id,created_at) VALUES ('demo_customer',?,?)")
      .run(d.id, `2026-01-01T00:00:${String(i).padStart(2, "0")}Z`));
    const auth = { authorization: `Bearer ${token}` };
    const saved1 = await req(db, "/api/v1/saved?limit=6&page=1", auth);
    const saved3 = await req(db, "/api/v1/saved?limit=6&page=3", auth);
    expect(saved1.json.saved).toHaveLength(6);
    expect(saved3.json.saved).toHaveLength(1);
    expect(saved1.json).toMatchObject({ total: 13, page: 1, pageSize: 6, totalPages: 3 });
  });

  it("customer UI wires pagination everywhere and removes Load more", () => {
    const appSrc = read("src/customer/App.tsx");
    const nearby = read("src/customer/Upgrade.tsx");
    const extras = read("src/customer/Extras.tsx");
    const pagination = read("src/customer/Pagination.tsx");
    const css = read("src/customer/app.css");
    expect(appSrc).not.toContain("Load more");
    expect(appSrc).not.toContain("dealLimit");
    expect(appSrc).toContain("limit: tab === \"home\" && !filtersActive ? bestStealsCap + 1 : dealPageSize");
    expect(appSrc).toContain("offset: tab === \"home\" && !filtersActive ? 0 : (dealPage - 1) * dealPageSize");
    expect(appSrc).toContain("slice(0, homeBestSteals ? bestStealsCap : dealPageSize)");
    expect(appSrc).toContain("filterSignature");
    expect(appSrc).toContain('q.set("page", String(dealPage))');
    expect(appSrc).toContain("<DealPagination page={dealPage}");
    expect(appSrc).toContain('label="My Deals pages"');
    expect(nearby).toContain('label="Nearby deal pages"');
    expect(nearby).toContain('label="Deals without a map pin pages"');
    expect(extras).toContain('label="Saved deal pages"');
    expect(extras).toContain('label="Community spotted deal pages"');
    expect(pagination).toContain("Showing {start}–{end} of {total} deals");
    expect(pagination).toContain("export function useDealPageSize()");
    expect(pagination).toContain("max-width: ${DEAL_SMALL_SCREEN_MAX_WIDTH}px");
    expect(appSrc).toContain("pageSize={dealPageSize}");
    expect(appSrc).toContain("paginateDeals(claims, walletPage, dealPageSize)");
    expect(nearby).toContain("limit: dealPageSize");
    expect(nearby).toContain("pageSize={dealPageSize}");
    expect(extras).toContain("/saved?limit=${dealPageSize}&page=${savedPage}");
    expect(extras).toContain("pageSize={dealPageSize}");
    expect(pagination).toContain('aria-current={item === current ? "page" : undefined}');
    expect(css).toContain(".sg-pagination-btn.active");
  });
});
