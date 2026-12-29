import { DEAL_PAGE_SIZE, clampDealPage, dealPageCount, paginationItems } from "../shared/layout";

/** Numbered pagination for every deal list: max 12 deals per page,
 *  Previous / page numbers / Next. No Load more, no infinite append. */
export function DealPagination({ page, total, onPage, label = "Deal pages", busy = false }: {
  page: number;
  total: number;
  onPage: (page: number) => void;
  label?: string;
  busy?: boolean;
}) {
  const totalPages = dealPageCount(total);
  if (total <= DEAL_PAGE_SIZE) return null;
  const current = clampDealPage(page, total);
  const start = (current - 1) * DEAL_PAGE_SIZE + 1;
  const end = Math.min(total, current * DEAL_PAGE_SIZE);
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
