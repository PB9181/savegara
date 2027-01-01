import { useEffect, useState } from "react";
import {
  DEAL_PAGE_SIZE, DEAL_SMALL_SCREEN_MAX_WIDTH, clampDealPage, dealPageCount,
  dealPageSizeForWidth, paginationItems,
} from "../shared/layout";

/** Responsive deal page size: 6 on smaller screens (<= 760px), 12 on
 *  desktop. Updates live when the window crosses the breakpoint, so
 *  rotation/resizing re-pages instead of showing a desktop-sized list
 *  on a phone (or vice versa). */
export function useDealPageSize(): number {
  const [pageSize, setPageSize] = useState(() => typeof window === "undefined"
    ? DEAL_PAGE_SIZE : dealPageSizeForWidth(window.innerWidth));
  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${DEAL_SMALL_SCREEN_MAX_WIDTH}px)`);
    const update = () => setPageSize(dealPageSizeForWidth(window.innerWidth));
    update();
    query.addEventListener?.("change", update);
    window.addEventListener("resize", update);
    return () => {
      query.removeEventListener?.("change", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return pageSize;
}

/** True on small screens (<= 760px), live across rotation/resize.
 *  Used to not render the Nearby map at all on mobile (Silver,
 *  1 Jan 2027: no map in the mobile version) instead of hiding a
 *  loaded iframe with CSS. */
export function useSmallScreen(): boolean {
  const [small, setSmall] = useState(() => typeof window !== "undefined"
    && window.innerWidth <= DEAL_SMALL_SCREEN_MAX_WIDTH);
  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${DEAL_SMALL_SCREEN_MAX_WIDTH}px)`);
    const update = () => setSmall(query.matches);
    update();
    query.addEventListener?.("change", update);
    window.addEventListener("resize", update);
    return () => {
      query.removeEventListener?.("change", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return small;
}

/** Numbered pagination for every deal list: max 6 deals/page on smaller
 *  screens, max 12 on desktop. Previous / page numbers / Next.
 *  No Load more, no infinite append. */
export function DealPagination({ page, total, onPage, pageSize = DEAL_PAGE_SIZE,
  label = "Deal pages", busy = false }: {
  page: number;
  total: number;
  onPage: (page: number) => void;
  pageSize?: number;
  label?: string;
  busy?: boolean;
}) {
  const size = Math.max(1, Math.trunc(pageSize) || DEAL_PAGE_SIZE);
  const totalPages = dealPageCount(total, size);
  if (total <= size) return null;
  const current = clampDealPage(page, total, size);
  const start = (current - 1) * size + 1;
  const end = Math.min(total, current * size);
  return (
    <nav className="sg-pagination" aria-label={label}>
      <p className="sg-pagination-count" role="status">
        Showing {start}–{end} of {total} deals · Page {current} of {totalPages}
      </p>
      <div className="sg-pagination-controls">
        <button type="button" className="sg-pagination-btn sg-pagination-prev"
          disabled={busy || current <= 1} aria-label="Previous page"
          onClick={() => onPage(current - 1)}>‹ Previous</button>
        {paginationItems(current, totalPages).map((item, i) => item === "ellipsis" ? (
          <span key={`ellipsis-${i}`} className="sg-pagination-ellipsis" aria-hidden>…</span>
        ) : (
          <button key={item} type="button" disabled={busy}
            className={"sg-pagination-btn" + (item === current ? " active" : "")}
            aria-label={`Page ${item}`} aria-current={item === current ? "page" : undefined}
            onClick={() => onPage(item)}>{item}</button>
        ))}
        <button type="button" className="sg-pagination-btn sg-pagination-next"
          disabled={busy || current >= totalPages} aria-label="Next page"
          onClick={() => onPage(current + 1)}>Next ›</button>
      </div>
    </nav>
  );
}
