/**
 * Brightness/contrast matching for the two halves of a strip row, so two photos
 * taken in different rooms read as one exposure from the same booth.
 * Pure functions on RGBA pixel data (works in the browser and in tests).
 */

export type ToneStats = { mean: number; std: number };

const luma = (d: ArrayLike<number>, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

export function toneStats(data: ArrayLike<number>): ToneStats {
  const n = data.length / 4;
  if (n === 0) return { mean: 128, std: 0 };
  let sum = 0;
  let sq = 0;
  for (let i = 0; i < data.length; i += 4) {
    const y = luma(data, i);
    sum += y;
    sq += y * y;
  }
  const mean = sum / n;
  return { mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)) };
}

/** The tone both halves are moved to: halfway between the two. */
export function sharedTone(a: ToneStats, b: ToneStats): ToneStats {
  return { mean: (a.mean + b.mean) / 2, std: (a.std + b.std) / 2 };
}

/**
 * Remaps grey levels in place from `from` to `to`. The contrast change is
 * capped so a nearly flat photo isn't blown out.
 */
export function applyTone(data: Uint8ClampedArray, from: ToneStats, to: ToneStats): void {
  const gain = from.std < 1 ? 1 : Math.min(1.5, Math.max(0.67, to.std / from.std));
  for (let i = 0; i < data.length; i += 4) {
    const y = luma(data, i);
    const v = (y - from.mean) * gain + to.mean;
    data[i] = data[i + 1] = data[i + 2] = v; // Uint8ClampedArray clamps and rounds
  }
}
