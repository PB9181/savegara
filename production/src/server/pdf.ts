/**
 * Minimal dependency-free PDF report generator (Workers-safe).
 * Plain text tables with the built-in Helvetica font — no embedded fonts,
 * no external service. Non-Latin-1 characters are transliterated/stripped
 * honestly (report data is names/titles/amounts; CSV keeps full fidelity).
 */

function latin1(text: string): string {
  return text.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7e]/g, "?");
}
function esc(text: string): string {
  return latin1(text).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}
function wrap(text: string, width: number): string[] {
  const words = latin1(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (next.length > width && line) { lines.push(line); line = w; } else line = next;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

export interface PdfReport {
  title: string;
  subtitle?: string;
  headers: string[];
  rows: (string | number | null | undefined)[][];
  widths?: number[];
  footerNote?: string;
}

interface Line { text: string; x: number; y: number; bold?: boolean; size: number; color?: string }
interface Shape { kind: "rect" | "line"; x: number; y: number; w: number; h?: number; fill?: string; stroke?: string }
type PageItem = Line | Shape;

/** Build a valid multi-page A4 PDF. Returns bytes. */
export function buildPdfReport(report: PdfReport): Uint8Array {
  const pageW = 595, pageH = 842, margin = 36;
  const usable = pageW - margin * 2;
  const cols = report.headers.length;
  const rel = report.widths?.length === cols ? report.widths : report.headers.map(() => 1);
  const totalRel = rel.reduce((a, b) => a + b, 0);
  const colW = rel.map((r) => (usable * r) / totalRel);
  const fontSize = cols > 6 ? 7.5 : 8.5;
  const charW = fontSize * 0.52;
  const lineH = fontSize + 3.5;
  const maxChars = (i: number) => Math.max(4, Math.floor(colW[i] / charW));

  const pages: PageItem[][] = [];
  let page: PageItem[] = [];
  let y = pageH - margin;
  const put = (text: string, x: number, size: number, bold = false, color?: string) =>
    page.push({ text, x, y, size, bold, color });
  const headerRow = () => {
    let x = margin;
    const wrapped = report.headers.map((h, i) => wrap(h, maxChars(i)));
    const depth = Math.max(...wrapped.map((c) => c.length));
    wrapped.forEach((cell, i) => {
      cell.forEach((part, j) => page.push({
        text: part, x, y: y - j * lineH, size: fontSize, bold: true, color: "0.04 0.48 0.29",
      }));
      x += colW[i];
    });
    y -= depth * lineH + 5;
  };
  const newPage = () => { pages.push(page); page = []; y = pageH - margin; headerRow(); };

  put(report.title, margin, 16, true, "0.08 0.13 0.24"); y -= 22;
  if (report.subtitle) { put(report.subtitle, margin, 9.5, false, "0.35 0.4 0.45"); y -= 16; }
  put(`Generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC - SaveGara`,
    margin, 8.5, false, "0.35 0.4 0.45");
  y -= 20;
  headerRow();

  for (const row of report.rows) {
    const cells = report.headers.map((_, i) =>
      wrap(row[i] == null ? "" : String(row[i]), maxChars(i)));
    const height = Math.max(...cells.map((c) => c.length)) * lineH + 3;
    if (y - height < margin + 18) newPage();
    let x = margin;
    cells.forEach((cell, i) => {
      cell.forEach((part, j) => page.push({ text: part, x, y: y - j * lineH, size: fontSize }));
      x += colW[i];
    });
    y -= height;
  }
  if (!report.rows.length) { put("No rows yet.", margin, 9.5); y -= lineH; }
  if (report.footerNote) {
    y -= 8;
    for (const part of wrap(report.footerNote, 105)) {
      if (y < margin + 18) newPage();
      put(part, margin, 8, false, "0.35 0.4 0.45");
      y -= lineH;
    }
  }
  pages.push(page);

  return serializePdf(pages, pageW, pageH);
}

/** Serialize text/shape pages to a valid PDF with correct xref offsets. */
function serializePdf(pages: PageItem[][], pageW = 595, pageH = 842): Uint8Array {
  const objects: string[] = [];
  const add = (body: string) => { objects.push(body); return objects.length; }; // 1-based
  const fontRegular = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const fontBold = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const pageIds: number[] = [];
  const contentIds: number[] = [];
  for (const items of pages) {
    const stream = items.map((l) => "kind" in l
      ? (l.kind === "rect"
          ? `${l.fill ?? "1 1 1"} rg ${l.x.toFixed(1)} ${l.y.toFixed(1)} ${l.w.toFixed(1)} ${(l.h ?? 0).toFixed(1)} re f`
          : `${l.stroke ?? "0.8 0.8 0.85"} RG 0.7 w ${l.x.toFixed(1)} ${l.y.toFixed(1)} m ${(l.x + l.w).toFixed(1)} ${l.y.toFixed(1)} l S`)
      : `BT /${l.bold ? "F2" : "F1"} ${l.size} Tf ${l.color ? `${l.color} rg ` : "0 0 0 rg "}` +
        `${l.x.toFixed(1)} ${l.y.toFixed(1)} Td (${esc(l.text)}) Tj ET`).join("\n");
    contentIds.push(add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`));
    pageIds.push(0);
  }
  const pagesId = objects.length + pageIds.length + 1;
  pages.forEach((_, i) => {
    pageIds[i] = add(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
      `/Contents ${contentIds[i]} 0 R /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> >>`);
  });
  const pagesObj = add(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`);
  const catalogId = add(`<< /Type /Catalog /Pages ${pagesObj} 0 R >>`);
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets[i] = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefAt = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

export function pdfResponse(filename: string, report: PdfReport): Response {
  return new Response(buildPdfReport(report) as BodyInit, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "private, no-store",
    },
  });
}

export interface InvoicePdfData {
  documentTitle: string; number: string; issueDate: string; supplyDate?: string | null;
  dueDate?: string; vendorNumber?: string | null; vendorName: string; vendorEmail?: string | null;
  vendorAddress?: string | null; vendorPan?: string | null; reference?: string | null;
  customerReference?: string | null; seller: Record<string, any>;
  lines: { description: string; quantity: number; unit: string; unitPrice: string; discount: string; vatRate: string; taxable: string; vat: string; total: string }[];
  subtotal: string; discount: string; taxable: string; vat: string; total: string;
  paid?: string; credited?: string; balance?: string; notes?: string | null;
  paymentInstructions?: string | null; originalInvoice?: string;
}
/** Instant A4 invoice/credit-note PDF (no external service), light
 *  SaveGara design: indigo #443B78, lavender-white panels, charcoal text.
 *  Seller legal details are snapshotted on the invoice, so reprints stay
 *  identical. */
export function buildInvoicePdf(d: InvoicePdfData): Uint8Array {
  const seller = d.seller ?? {};
  const INK = "0.16 0.15 0.23", BRAND = "0.267 0.231 0.471",
    MUTED = "0.42 0.41 0.52", PANEL = "0.961 0.953 0.980",
    LAV = "0.722 0.682 0.847", WHITE = "1 1 1";
  const W = 595, H = 842, M = 42, R = W - M;
  const pages: PageItem[][] = [];
  let page: PageItem[] = [];
  let y = H - 48;
  const text = (t: string, x: number, size = 9.5, bold = false, color = INK) =>
    page.push({ text: t, x, y, size, bold, color });
  const textR = (t: string, right: number, size = 9.5, bold = false, color = INK) =>
    text(t, right - latin1(t).length * size * 0.52, size, bold, color);
  const rect = (x: number, top: number, w: number, h: number, fill: string) =>
    page.push({ kind: "rect", x, y: top - h, w, h, fill });
  const rule = (x: number, w: number, stroke = LAV) =>
    page.push({ kind: "line", x, y, w, stroke });
  const wrapped = (t: string, x: number, chars: number, size = 9.5, bold = false, color = INK, lh = 13) => {
    for (const part of wrap(t, chars)) { text(part, x, size, bold, color); y -= lh; }
  };

  // Header: logo mark + SaveGara left, document title right
  rect(M, y + 8, 30, 30, BRAND);
  page.push({ text: "S", x: M + 10, y: y - 12, size: 17, bold: true, color: WHITE });
  text("SaveGara", M + 40, 19, true, BRAND);
  page.push({ text: seller.legalName || "SaveGara [legal name to confirm]",
    x: M + 40, y: y - 15, size: 9, color: MUTED });
  textR(d.documentTitle.toUpperCase(), R, 19, true, BRAND);
  const savedY = y; y -= 15;
  textR(d.number, R, 11, true, INK);
  y = savedY - 34; rule(M, R - M); y -= 18;
  text(seller.vatRegistered
    ? "Tax Invoice - Nepal VAT shown separately"
    : "Invoice - VAT only if seller is VAT-registered; confirm PAN/VAT before issuing",
    M, 9, false, MUTED);
  y -= 22;

  // Seller / Bill to panels
  const colW = (R - M - 14) / 2, panelTop = y + 12;
  rect(M, panelTop, colW, 86, PANEL);
  rect(M + colW + 14, panelTop, colW, 86, PANEL);
  const panel = (x: number, label: string, lines: string[]) => {
    const startY = y;
    text(label, x + 12, 8, true, BRAND); y -= 15;
    lines.forEach((l, i) => wrapped(l, x + 12, 44, i === 0 ? 10.5 : 9, i === 0, i === 0 ? INK : MUTED, 12.5));
    y = startY;
  };
  panel(M, "SELLER", [
    seller.legalName || "SaveGara [legal name to confirm]",
    seller.address || "[Registered address to confirm]",
    `PAN/VAT: ${seller.panVat || "[PAN/VAT to confirm]"}${seller.registration ? ` - Reg: ${seller.registration}` : ""}`,
    [seller.email, seller.phone].filter(Boolean).join(" - "),
  ].filter(Boolean));
  panel(M + colW + 14, "BILL TO", [
    `${d.vendorNumber ? `${d.vendorNumber} - ` : ""}${d.vendorName}`,
    d.vendorAddress || "[Vendor address not recorded]",
    `PAN/VAT: ${d.vendorPan || "[not recorded]"}`,
    d.vendorEmail || "",
  ].filter(Boolean));
  y = panelTop - 86 - 16;

  // Meta row: dates + references, aligned label/value pairs
  const meta: [string, string][] = [
    ["Invoice date", d.issueDate], ["Supply date", d.supplyDate || d.issueDate],
    ...(d.dueDate ? [["Due date", d.dueDate] as [string, string]] : []),
    ...(d.originalInvoice ? [["Original invoice", d.originalInvoice] as [string, string]] : []),
    ...(d.reference ? [["Our reference", d.reference] as [string, string]] : []),
    ...(d.customerReference ? [["Vendor ref / PO", d.customerReference] as [string, string]] : []),
  ];
  meta.forEach(([k, v], i) => {
    const x = M + (i % 3) * ((R - M) / 3);
    if (i % 3 === 0 && i > 0) y -= 26;
    text(k.toUpperCase(), x, 7.5, true, MUTED);
    page.push({ text: v, x, y: y - 12, size: 9.5, bold: true, color: INK });
  });
  y -= 44;

  // Lines table
  const cols: [string, number, boolean][] = [ // label, width, right-aligned
    ["Description", 176, false], ["Qty", 50, true], ["Unit price", 68, true],
    ["Discount", 62, true], ["VAT", 80, true], ["Total", 75, true],
  ];
  const tableHead = () => {
    rect(M, y + 10, R - M, 24, BRAND);
    let x = M;
    for (const [label, w, right] of cols) {
      if (right) textR(label, x + w - 8, 8.5, true, WHITE);
      else text(label, x + 8, 8.5, true, WHITE);
      x += w;
    }
    y -= 24;
  };
  tableHead();
  d.lines.forEach((l, i) => {
    const desc = wrap(l.description, 34);
    const rowH = Math.max(desc.length, 1) * 12 + 10;
    if (y - rowH < 190) { pages.push(page); page = []; y = H - 48; tableHead(); }
    if (i % 2 === 1) rect(M, y + 8, R - M, rowH, PANEL);
    const rowY = y;
    desc.forEach((part, j) => page.push({ text: part, x: M + 8, y: rowY - j * 12, size: 9.5, color: INK }));
    const bare = (v: string) => v.replace(/^NPR\s*/i, "");
    const cells = [`${l.quantity} ${l.unit}`, bare(l.unitPrice), `-${bare(l.discount)}`,
      `${l.vatRate} (${bare(l.vat)})`, l.total];
    let x = M + cols[0][1];
    cells.forEach((c, j) => {
      textR(c, x + cols[j + 1][1] - 8, 9.5, j === cells.length - 1, INK);
      x += cols[j + 1][1];
    });
    y -= rowH;
    rule(M, R - M, "0.88 0.86 0.93");
  });
  y -= 14;

  // Totals box right, payment/notes left
  const totals: [string, string, boolean][] = [
    ["Subtotal (before discount)", d.subtotal, false],
    ["Discount", `-${d.discount}`, false],
    ["Taxable amount", d.taxable, false],
    ["VAT", d.vat, false],
    ["TOTAL NPR", d.total, true],
    ...(d.paid ? [["Paid / received", d.paid, false] as [string, string, boolean]] : []),
    ...(d.credited ? [["Credit notes", `-${d.credited}`, false] as [string, string, boolean]] : []),
    ...(d.balance ? [["BALANCE DUE NPR", d.balance, true] as [string, string, boolean]] : []),
  ];
  const boxW = 248, boxX = R - boxW, boxH = totals.length * 17 + 18;
  rect(boxX, y + 12, boxW, boxH, PANEL);
  const totalsTop = y;
  totals.forEach(([k, v, strong], i) => {
    if (strong && i > 0) { y += 5; rule(boxX + 12, boxW - 24); y -= 13; }
    text(k, boxX + 12, strong ? 10.5 : 9.5, strong, strong ? BRAND : MUTED);
    textR(v, R - 12, strong ? 11 : 9.5, strong, strong ? BRAND : INK);
    y -= 17;
  });
  // Left column: payment + notes + issued by
  let ly = totalsTop;
  const leftBlock = (label: string, body?: string | null) => {
    if (!body) return;
    y = ly; text(label, M, 8, true, BRAND); y -= 14;
    wrapped(body, M, 52, 9, false, MUTED, 12.5);
    ly = y - 8;
  };
  leftBlock("PAYMENT", d.paymentInstructions);
  leftBlock("NOTES", d.notes);
  y = ly; text("ISSUED BY", M, 8, true, BRAND); y -= 14;
  text(seller.issuedBy || "SaveGara Nexus Admin", M, 9.5, false, INK);
  y = Math.min(y, totalsTop - boxH) - 26;

  rule(M, R - M);
  y -= 16;
  wrapped("Keep with accounting records. Corrections are made by credit note, not by editing an issued invoice.",
    M, 108, 8.5, false, MUTED, 12);
  text("SaveGara - real deals, verified redemption", M, 8.5, true, BRAND);
  pages.push(page);
  return serializePdf(pages, W, H);
}
export function invoicePdfResponse(filename: string, data: InvoicePdfData): Response {
  return new Response(buildInvoicePdf(data) as BodyInit, { headers: {
    "content-type": "application/pdf",
    "content-disposition": `attachment; filename="${filename}"`,
    "cache-control": "private, no-store",
  }});
}

export interface SignedContractPdfData {
  vendorNumber?: string | null; businessName: string; ownerName?: string | null;
  email?: string | null; mobile?: string | null; category?: string | null;
  vendorStatus: string; signerName: string; acceptedAt: string; version: string;
  contentHash: string; acknowledgedAt?: string | null; acknowledgedByName?: string | null;
  acknowledgementNote?: string | null; clauses: readonly (readonly [string, string])[];
  summaryNp?: string;
}
/** The parked signed copy: partner record + acceptance proof + full clauses.
 *  Generated from the stored acceptance, so Nexus and the vendor download
 *  exactly the same record. Draft status is stated, never hidden. */
export function buildSignedContractPdf(d: SignedContractPdfData): Uint8Array {
  const INK = "0.16 0.15 0.23", BRAND = "0.267 0.231 0.471",
    MUTED = "0.42 0.41 0.52", PANEL = "0.961 0.953 0.980", WHITE = "1 1 1";
  const W = 595, H = 842, M = 42, R = W - M;
  const pages: PageItem[][] = [];
  let page: PageItem[] = [];
  let y = H - 48;
  const text = (t: string, x: number, size = 9.5, bold = false, color = INK) =>
    page.push({ text: t, x, y, size, bold, color });
  const wrapped = (t: string, size = 9.5, bold = false, color = INK, lh = 13, x = M, chars = 104) => {
    for (const part of wrap(t, chars)) {
      if (y < M + 24) { pages.push(page); page = []; y = H - 48; }
      text(part, x, size, bold, color); y -= lh;
    }
  };
  page.push({ kind: "rect", x: M, y: y - 22, w: 30, h: 30, fill: BRAND });
  page.push({ text: "S", x: M + 10, y: y - 12, size: 17, bold: true, color: WHITE });
  text("SaveGara", M + 40, 19, true, BRAND);
  text("Business Partner Agreement - signed copy", M + 40, 9, false, MUTED);
  y -= 44;
  page.push({ kind: "line", x: M, y, w: R - M, stroke: "0.722 0.682 0.847" });
  y -= 24;
  const record: [string, string][] = [
    ["Partner", `${d.vendorNumber ? `${d.vendorNumber} - ` : ""}${d.businessName}`],
    ["Owner / contact", [d.ownerName, d.email, d.mobile].filter(Boolean).join(" - ") || "-"],
    ["Category / status", `${d.category ?? "-"} / ${d.vendorStatus.replaceAll("_", " ")}`],
    ["Signed by", d.signerName],
    ["Signed at", d.acceptedAt.replace("T", " ").slice(0, 19) + " UTC"],
    ["Agreement version", d.version],
    ["Text hash (SHA-256)", d.contentHash],
    ["SaveGara acknowledgement", d.acknowledgedAt
      ? `Checked and parked ${d.acknowledgedAt.replace("T", " ").slice(0, 19)} UTC` +
        `${d.acknowledgedByName ? ` by ${d.acknowledgedByName}` : ""}` +
        `${d.acknowledgementNote ? ` - ${d.acknowledgementNote}` : ""}`
      : "Waiting for Nexus acknowledgement"],
  ];
  const panelH = record.length * 17 + 18;
  page.push({ kind: "rect", x: M, y: y + 12 - panelH, w: R - M, h: panelH, fill: PANEL });
  record.forEach(([k, v]) => {
    text(k.toUpperCase(), M + 12, 7.5, true, BRAND);
    const lines = wrap(v, 72);
    lines.forEach((line, i) => page.push({
      text: line, x: M + 170, y: y - i * 11, size: 9, bold: i === 0, color: INK }));
    y -= Math.max(17, lines.length * 11 + 6);
  });
  y -= 18;
  wrapped("Growth-first draft for Nepal lawyer review: no joining/listing/monthly fee, " +
    "no binding period, no exclusivity, no sales target. Pay-at-venue deals carry no " +
    "commission; commission applies only to token/prepay money through SaveGara at the " +
    "rate shown before publishing.", 9, false, MUTED, 12.5);
  y -= 8;
  for (const [title, body] of d.clauses) {
    if (y < M + 70) { pages.push(page); page = []; y = H - 48; }
    wrapped(title, 11, true, BRAND, 15);
    wrapped(body, 9.5, false, INK, 13);
    y -= 7;
  }
  if (d.summaryNp) {
    wrapped("Saral bhasama (Roman Nepali)", 11, true, BRAND, 15);
    wrapped(d.summaryNp, 9.5, false, MUTED, 13);
    y -= 7;
  }
  page.push({ kind: "line", x: M, y, w: R - M, stroke: "0.722 0.682 0.847" });
  y -= 16;
  wrapped("Electronic acceptance record generated by SaveGara from the stored signer, " +
    "version, hash and timestamp above. Keep with the partner file in Nexus -> Vendors.", 8.5, false, MUTED, 12);
  pages.push(page);
  return serializePdf(pages, W, H);
}
export function signedContractPdfResponse(filename: string, data: SignedContractPdfData): Response {
  return new Response(buildSignedContractPdf(data) as BodyInit, { headers: {
    "content-type": "application/pdf",
    "content-disposition": `attachment; filename="${filename}"`,
    "cache-control": "private, no-store",
  }});
}
