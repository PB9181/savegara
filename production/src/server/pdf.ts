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

  const pages: Line[][] = [];
  let page: Line[] = [];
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

  // ---- serialize PDF objects with correct xref offsets ----
  const objects: string[] = [];
  const add = (body: string) => { objects.push(body); return objects.length; }; // 1-based
  const fontRegular = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const fontBold = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const pageIds: number[] = [];
  const contentIds: number[] = [];
  for (const lines of pages) {
    const stream = lines.map((l) =>
      `BT /${l.bold ? "F2" : "F1"} ${l.size} Tf ${l.color ? `${l.color} rg ` : "0 0 0 rg "}` +
      `${l.x.toFixed(1)} ${l.y.toFixed(1)} Td (${esc(l.text)}) Tj ET`).join("\n");
    contentIds.push(add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`));
    pageIds.push(0); // placeholder, filled after Pages object exists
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
/** Instant A4 invoice/credit-note PDF (no external service). Seller legal
 * details are snapshotted on the invoice, so reprints stay identical. */
export function buildInvoicePdf(d: InvoicePdfData): Uint8Array {
  const seller = d.seller ?? {};
  const sellerLines = [
    seller.legalName || "SaveGara [legal name to confirm]",
    seller.address || "[Registered address to confirm]",
    `PAN/VAT: ${seller.panVat || "[PAN/VAT to confirm]"}${seller.registration ? ` · Reg: ${seller.registration}` : ""}`,
    [seller.email, seller.phone].filter(Boolean).join(" · "),
  ].filter(Boolean).join(" | ");
  const buyer = [
    `${d.vendorNumber ? `${d.vendorNumber} · ` : ""}${d.vendorName}`,
    d.vendorAddress || "[Vendor address not recorded]",
    `PAN/VAT: ${d.vendorPan || "[not recorded]"}${d.vendorEmail ? ` · ${d.vendorEmail}` : ""}`,
  ].join(" | ");
  const rows: string[][] = [
    ["Seller", sellerLines], ["Bill to", buyer],
    ["Invoice date", d.issueDate], ["Supply date", d.supplyDate || d.issueDate],
    ...(d.dueDate ? [["Due date", d.dueDate]] : []),
    ...(d.originalInvoice ? [["Original invoice", d.originalInvoice]] : []),
    ...(d.reference ? [["Our reference", d.reference]] : []),
    ...(d.customerReference ? [["Vendor reference / PO", d.customerReference]] : []),
    ["", ""], ["Description", "Qty · Unit price · Discount · VAT · Taxable · VAT amount · Total"],
    ...d.lines.map((l) => [l.description,
      `${l.quantity} ${l.unit} · ${l.unitPrice} · -${l.discount} · ${l.vatRate} · ${l.taxable} · ${l.vat} · ${l.total}`]),
    ["", ""], ["Subtotal (before discount)", d.subtotal], ["Discount", `-${d.discount}`],
    ["Taxable amount", d.taxable], ["VAT", d.vat], ["TOTAL NPR", d.total],
    ...(d.paid ? [["Paid / received", d.paid]] : []),
    ...(d.credited ? [["Credit notes", `-${d.credited}`]] : []),
    ...(d.balance ? [["BALANCE DUE NPR", d.balance]] : []),
    ...(d.paymentInstructions ? [["Payment", d.paymentInstructions]] : []),
    ...(d.notes ? [["Notes", d.notes]] : []),
    ["Issued by", seller.issuedBy || "SaveGara Nexus Admin"],
  ];
  return buildPdfReport({
    title: `${d.documentTitle} ${d.number}`,
    subtitle: seller.vatRegistered ? "Tax Invoice — Nepal VAT shown separately" :
      "Invoice — VAT only charged if seller profile is marked VAT-registered; confirm PAN/VAT status before issuing",
    headers: ["", ""], rows, widths: [1, 3.2],
    footerNote: "Keep with accounting records. Corrections are made by credit note, not by editing an issued invoice.",
  });
}
export function invoicePdfResponse(filename: string, data: InvoicePdfData): Response {
  return new Response(buildInvoicePdf(data) as BodyInit, { headers: {
    "content-type": "application/pdf",
    "content-disposition": `attachment; filename="${filename}"`,
    "cache-control": "private, no-store",
  }});
}
