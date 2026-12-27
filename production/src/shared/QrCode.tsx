import { useEffect, useState } from "react";
import QRCode from "qrcode";

/** Local QR generation only — claim codes never leave the device. */
export function QrCode({ value, size = 180, label }: { value: string; size?: number; label?: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { width: size * 2, margin: 2, errorCorrectionLevel: "M" })
      .then((url) => { if (live) setSrc(url); })
      .catch(() => { if (live) setSrc(""); });
    return () => { live = false; };
  }, [value, size]);
  if (!src) return <p aria-label={label ?? value}>{value}</p>;
  return <img src={src} width={size} height={size} alt={label ?? `QR code for ${value}`}
    style={{ background: "#fff", borderRadius: 12, border: "1px solid #E3DEF0" }} />;
}

export async function downloadPoster(opts: {
  title: string; businessName: string; priceText: string; url: string;
}) {
  const qr = await QRCode.toDataURL(opts.url, { width: 720, margin: 2, errorCorrectionLevel: "M" });
  const canvas = document.createElement("canvas");
  canvas.width = 1080; canvas.height = 1527; // A4 ratio
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#443B78"; ctx.fillRect(0, 0, canvas.width, 190);
  ctx.fillStyle = "#ffffff"; ctx.font = "900 82px Arial"; ctx.textAlign = "center";
  ctx.fillText("SaveGara", 540, 122);
  ctx.fillStyle = "#443B78"; ctx.font = "800 58px Arial";
  wrap(ctx, opts.title, 540, 300, 920, 68, 3);
  ctx.font = "600 42px Arial"; ctx.fillStyle = "#5F5B73";
  ctx.fillText(opts.businessName, 540, 560);
  ctx.fillStyle = "#7A6FB0"; ctx.font = "900 72px Arial";
  ctx.fillText(opts.priceText, 540, 660);
  const img = new Image();
  await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error("QR failed")); img.src = qr; });
  ctx.drawImage(img, 180, 720, 720, 720);
  ctx.fillStyle = "#443B78"; ctx.font = "700 44px Arial";
  ctx.fillText("Scan to grab this deal", 540, 1490 - 40);
  const a = document.createElement("a");
  a.download = `savegara-poster-${opts.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
  a.href = canvas.toDataURL("image/png");
  a.click();
}
function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number, maxLines: number) {
  const words = text.split(/\s+/); const lines: string[] = []; let line = "";
  for (const w of words) {
    if (ctx.measureText(`${line} ${w}`).width > max && line) { lines.push(line); line = w; }
    else line = line ? `${line} ${w}` : w;
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  lines.forEach((l, i) => ctx.fillText(l, x, y + i * lh));
}
