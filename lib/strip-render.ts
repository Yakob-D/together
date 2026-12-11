/** Draws the finished photo strip onto a canvas. Runs in the browser only. */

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
const CELL = 330;
const GAP = 14;
const HEAD = 76;
const W = SIDE * 2 + CELL * 2 + GAP;
const FILM = "#0d0d0d";
const PAPER = "#f4efe6";

/** Width/height of a strip with this many rows and no note, for the loading placeholder. */
export function stripAspectRatio(rows: number): string {
  return `${W}/${HEAD + CELL * rows + GAP * (rows - 1) + 52 + 26 + 64}`;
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
  const photosH = CELL * rows + GAP * (rows - 1);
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
  ctx.fillText(input.leftName.toUpperCase().slice(0, 18), SIDE + CELL / 2, 50);
  ctx.fillText(input.rightName.toUpperCase().slice(0, 18), SIDE + CELL + GAP + CELL / 2, 50);

  // Photos, already black and white.
  for (let row = 0; row < rows; row++) {
    const y = HEAD + row * (CELL + GAP);
    [left[row], right[row]].forEach((img, col) => {
      const x = SIDE + col * (CELL + GAP);
      if (img) {
        ctx.filter = "grayscale(1)";
        ctx.drawImage(img, x, y, CELL, CELL);
        ctx.filter = "none";
      } else {
        ctx.fillStyle = "#1f1f1f";
        ctx.fillRect(x, y, CELL, CELL);
        ctx.fillStyle = "rgba(244,239,230,0.35)";
        ctx.font = `500 18px ${mono}`;
        ctx.fillText("WAITING", x + CELL / 2, y + CELL / 2 + 4);
      }
    });
  }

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
  ctx.fillText("HALFWAY", W / 2, H - 26);
  setSpacing(ctx, 0);
}
