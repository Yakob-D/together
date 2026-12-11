/**
 * Draws the finished photo strip onto a canvas. Runs in the browser only.
 *
 * Each row is one frame, as if both people sat in the same booth: the two
 * photos touch with no gap, blend across a soft seam, are matched in
 * brightness and contrast, and share one vignette and film grain.
 */
import { applyTone, sharedTone, toneStats } from "./tone";

export type StripDrawInput = {
  leftName: string;
  rightName: string;
  leftUrls: (string | null)[];
  rightUrls: (string | null)[];
  date: number;
  note: string;
};

const SCALE = 2;
const SIDE = 48; // film edge with sprocket holes
const HALF = 337; // each person's half of a frame
const FRAME = HALF * 2; // one row: both people, no gap
const ROW_H = 337;
const SEAM = 44; // width of the blend between the two halves
const GAP = 14; // between rows, like a real booth strip
const HEAD = 76;
const W = SIDE * 2 + FRAME;
const FILM = "#0d0d0d";
const PAPER = "#f4efe6";

/** Width/height of a strip with this many rows and no note, for the loading placeholder. */
export function stripAspectRatio(rows: number): string {
  return `${W}/${HEAD + ROW_H * rows + GAP * (rows - 1) + 52 + 26 + 64}`;
}

/** One half of a frame: the photo cropped to w x h (like object-fit: cover). */
function half(img: HTMLImageElement, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale;
  const sh = h / scale;
  ctx.filter = "grayscale(1)";
  ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, w, h);
  return c;
}

function pixels(c: HTMLCanvasElement): ImageData {
  return c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
}

/** Draws one row as a single frame at (x, y). */
function drawFrame(ctx: CanvasRenderingContext2D, x: number, y: number, left: HTMLImageElement | null, right: HTMLImageElement | null, mono: string) {
  const w = HALF + SEAM / 2;
  const l = left && half(left, w, ROW_H);
  const r = right && half(right, w, ROW_H);

  // Same light for both: match tones when both halves are there.
  if (l && r) {
    const lp = pixels(l);
    const rp = pixels(r);
    const ls = toneStats(lp.data);
    const rs = toneStats(rp.data);
    const target = sharedTone(ls, rs);
    applyTone(lp.data, ls, target);
    applyTone(rp.data, rs, target);
    l.getContext("2d")!.putImageData(lp, 0, 0);
    r.getContext("2d")!.putImageData(rp, 0, 0);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, FRAME, ROW_H);
  ctx.clip();
  ctx.fillStyle = "#1f1f1f";
  ctx.fillRect(x, y, FRAME, ROW_H);

  if (l) ctx.drawImage(l, x, y);
  if (r) {
    // Fade the right photo in across the seam so there's no hard line.
    const ctxR = r.getContext("2d")!;
    ctxR.globalCompositeOperation = "destination-in";
    const g = ctxR.createLinearGradient(0, 0, SEAM, 0);
    g.addColorStop(0, l ? "rgba(0,0,0,0)" : "#000");
    g.addColorStop(1, "#000");
    ctxR.fillStyle = g;
    ctxR.fillRect(0, 0, r.width, r.height);
    ctx.drawImage(r, x + FRAME - w, y);
  } else {
    ctx.fillStyle = "rgba(244,239,230,0.35)";
    ctx.font = `500 18px ${mono}`;
    ctx.fillText("WAITING", x + HALF + HALF / 2, y + ROW_H / 2 + 4);
  }
  if (!l) {
    ctx.fillStyle = "rgba(244,239,230,0.35)";
    ctx.font = `500 18px ${mono}`;
    ctx.fillText("WAITING", x + HALF / 2, y + ROW_H / 2 + 4);
  }

  // One vignette over the whole frame, centred between the two people.
  const v = ctx.createRadialGradient(x + FRAME / 2, y + ROW_H / 2, ROW_H * 0.35, x + FRAME / 2, y + ROW_H / 2, FRAME * 0.62);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.38)");
  ctx.fillStyle = v;
  ctx.fillRect(x, y, FRAME, ROW_H);
  ctx.restore();
}

/** Fine film grain across the photos, the same on both halves. */
function grain(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 128;
  const t = tile.getContext("2d")!;
  const img = t.createImageData(128, 128);
  let seed = 7;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647; // small fixed PRNG so every download looks the same
    const v = seed % 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 18;
  }
  t.putImageData(img, 0, 0);
  ctx.save();
  ctx.fillStyle = ctx.createPattern(tile, "repeat")!;
  ctx.globalCompositeOperation = "overlay";
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

function cssFont(varName: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return v || fallback;
}

async function loadImage(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) return null;
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else line = test;
    }
    lines.push(line);
  }
  if (lines.length > maxLines) {
    const cut = lines.slice(0, maxLines);
    cut[maxLines - 1] = cut[maxLines - 1].replace(/\s*\S*$/, "") + "…";
    return cut;
  }
  return lines;
}

function setSpacing(ctx: CanvasRenderingContext2D, px: number) {
  if ("letterSpacing" in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`;
}

export async function drawStrip(canvas: HTMLCanvasElement, input: StripDrawInput): Promise<void> {
  await document.fonts?.ready;
  const display = cssFont("--font-bricolage", "system-ui, sans-serif");
  const mono = cssFont("--font-geist-mono", "ui-monospace, monospace");
  const [left, right] = await Promise.all([Promise.all(input.leftUrls.map(loadImage)), Promise.all(input.rightUrls.map(loadImage))]);

  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = `500 28px ${display}`;
  const noteLines = input.note.trim() ? wrap(measure, input.note.trim(), W - SIDE * 2 - 20, 4) : [];

  const rows = Math.max(left.length, right.length);
  const photosH = ROW_H * rows + GAP * (rows - 1);
  const footH = 52 + 26 + (noteLines.length ? 18 + noteLines.length * 38 : 0) + 64;
  const H = HEAD + photosH + footH;

  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.fillStyle = FILM;
  ctx.fillRect(0, 0, W, H);

  // Sprocket holes down both edges.
  ctx.fillStyle = PAPER;
  for (let y = 18; y < H - 24; y += 34) {
    for (const x of [16, W - 16 - 16]) {
      ctx.beginPath();
      ctx.roundRect(x, y, 16, 20, 4);
      ctx.fill();
    }
  }

  // Names over each column.
  ctx.fillStyle = "rgba(244,239,230,0.85)";
  ctx.font = `600 22px ${mono}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  setSpacing(ctx, 4);
  ctx.fillText(input.leftName.toUpperCase().slice(0, 18), SIDE + HALF / 2, 50);
  ctx.fillText(input.rightName.toUpperCase().slice(0, 18), SIDE + HALF + HALF / 2, 50);

  // Photos: one shared frame per row.
  for (let row = 0; row < rows; row++) {
    drawFrame(ctx, SIDE, HEAD + row * (ROW_H + GAP), left[row] ?? null, right[row] ?? null, mono);
  }
  grain(ctx, SIDE, HEAD, FRAME, photosH);

  // Footer: date, note, mark.
  let y = HEAD + photosH + 60;
  ctx.fillStyle = PAPER;
  ctx.font = `600 26px ${mono}`;
  setSpacing(ctx, 6);
  const date = new Date(input.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase();
  ctx.fillText(date, W / 2, y);
  if (noteLines.length) {
    y += 18;
    setSpacing(ctx, 0);
    ctx.font = `500 28px ${display}`;
    ctx.fillStyle = "rgba(244,239,230,0.9)";
    for (const line of noteLines) {
      y += 38;
      ctx.fillText(line, W / 2, y);
    }
  }
  ctx.font = `600 15px ${mono}`;
  setSpacing(ctx, 6);
  ctx.fillStyle = "rgba(244,239,230,0.4)";
  ctx.fillText("TOGETHER", W / 2, H - 26);
  setSpacing(ctx, 0);
}
