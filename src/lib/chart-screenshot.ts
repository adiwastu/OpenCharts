/**
 * Chart snapshot helpers.
 *
 * The chart is a stack of lightweight-charts canvases plus a React legend and
 * toolbars. A "clean" screenshot means the canvases only: the plot, scales,
 * indicators, drawings and watermark, with none of the surrounding UI. The
 * legend is redrawn into the image so it still says what the chart is.
 */

export interface ChartScreenshotLegend {
  o: number;
  h: number;
  l: number;
  c: number;
  change: number;
}

export interface ChartScreenshotHeader {
  symbol: string;
  timeframe: string;
  legend: ChartScreenshotLegend | null;
  pipDigits: number;
  showOhlc: boolean;
  textColor: string;
  mutedColor: string;
  upColor: string;
  downColor: string;
}

export interface CaptureChartScreenshotOptions {
  container: HTMLElement;
  background: string;
  /** Output multiplier. 2 gives a crisp image on normal displays. */
  scale?: number;
  header?: ChartScreenshotHeader;
}

const MONO = "'Source Sans 3', sans-serif";

function drawHeader(
  ctx: CanvasRenderingContext2D,
  header: ChartScreenshotHeader,
  background: string,
  maxWidth: number,
): void {
  const symbolFont = `600 13px ${MONO}`;
  const timeframeFont = `500 11px ${MONO}`;
  const valueFont = `500 10px ${MONO}`;

  ctx.textBaseline = "top";
  ctx.font = symbolFont;
  const symbolWidth = ctx.measureText(header.symbol).width;
  ctx.font = timeframeFont;
  const timeframeWidth = ctx.measureText(header.timeframe).width;
  const firstLineWidth = symbolWidth + 8 + timeframeWidth;

  const legend = header.legend;
  const showSecond = Boolean(header.showOhlc && legend);
  const values: Array<[string, string]> = [];
  let change = "";
  let secondLineWidth = 0;
  if (showSecond && legend) {
    const value = (n: number) => n.toFixed(header.pipDigits);
    values.push(
      ["O", value(legend.o)],
      ["H", value(legend.h)],
      ["L", value(legend.l)],
      ["C", value(legend.c)],
    );
    change = `${legend.change >= 0 ? "+" : ""}${legend.change.toFixed(2)}%`;
    ctx.font = valueFont;
    for (const [label, text] of values) {
      secondLineWidth += ctx.measureText(label).width + 3 + ctx.measureText(text).width + 9;
    }
    secondLineWidth += ctx.measureText(change).width;
  }

  const panelWidth = Math.min(
    Math.max(firstLineWidth, secondLineWidth) + 16,
    Math.max(40, maxWidth - 12),
  );
  const panelHeight = showSecond ? 38 : 24;

  ctx.save();
  ctx.globalAlpha = 0.82;
  ctx.fillStyle = background;
  ctx.beginPath();
  ctx.roundRect(6, 5, panelWidth, panelHeight, 6);
  ctx.fill();
  ctx.restore();

  const x0 = 6 + 8;
  const y0 = 5 + 6;
  ctx.font = symbolFont;
  ctx.fillStyle = header.textColor;
  ctx.fillText(header.symbol, x0, y0);
  ctx.font = timeframeFont;
  ctx.fillStyle = header.mutedColor;
  ctx.fillText(header.timeframe, x0 + symbolWidth + 8, y0 + 1);

  if (showSecond && legend) {
    const valueColor = legend.c >= legend.o ? header.upColor : header.downColor;
    let x = x0;
    const y = y0 + 16;
    ctx.font = valueFont;
    for (const [label, text] of values) {
      ctx.fillStyle = header.mutedColor;
      ctx.fillText(label, x, y);
      x += ctx.measureText(label).width + 3;
      ctx.fillStyle = valueColor;
      ctx.fillText(text, x, y);
      x += ctx.measureText(text).width + 9;
    }
    ctx.fillStyle = valueColor;
    ctx.fillText(change, x, y);
  }
}

/**
 * Compose every canvas inside `container` into one PNG.
 *
 * The container is the lightweight-charts host, not the ChartPanel root, so
 * the drawing toolbar, right-click menu, news popup and other React overlays
 * are naturally excluded.
 */
export async function captureChartScreenshot({
  container,
  background,
  scale = 2,
  header,
}: CaptureChartScreenshotOptions): Promise<Blob> {
  const rect = container.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));

  const output = document.createElement("canvas");
  output.width = Math.round(width * scale);
  output.height = Math.round(height * scale);
  const ctx = output.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");

  ctx.scale(scale, scale);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  for (const source of Array.from(container.querySelectorAll("canvas"))) {
    const style = getComputedStyle(source);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      Number(style.opacity) === 0
    ) {
      continue;
    }
    const sourceRect = source.getBoundingClientRect();
    if (sourceRect.width <= 0 || sourceRect.height <= 0) continue;
    const x = sourceRect.left - rect.left;
    const y = sourceRect.top - rect.top;
    try {
      ctx.drawImage(source, x, y, sourceRect.width, sourceRect.height);
    } catch {
      // A tainted canvas would poison the whole image; skip it and keep the
      // rest of the chart rather than failing the snapshot.
    }
  }

  if (header) drawHeader(ctx, header, background, width);

  const blob = await new Promise<Blob | null>((resolve) => output.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not encode the chart screenshot.");
  return blob;
}

/** Put a PNG on the clipboard. Throws when the browser cannot do it. */
export async function copyPngToClipboard(blob: Blob): Promise<void> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    throw new Error("This browser cannot copy images to the clipboard.");
  }
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}

/** Fallback when clipboard images are blocked (permissions, older browser). */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
