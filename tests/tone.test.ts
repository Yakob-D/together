import { describe, expect, it } from "vitest";
import { applyTone, sharedTone, toneStats } from "@/lib/tone";

/** RGBA grey pixels. */
const grey = (...values: number[]) => new Uint8ClampedArray(values.flatMap((v) => [v, v, v, 255]));

describe("matching the two halves of a row", () => {
  it("measures brightness and contrast", () => {
    expect(toneStats(grey(100, 100))).toEqual({ mean: 100, std: 0 });
    const s = toneStats(grey(50, 150));
    expect(s.mean).toBeCloseTo(100);
    expect(s.std).toBeCloseTo(50);
  });

  it("brings a dark photo and a bright photo to the same tone", () => {
    const dark = grey(20, 60);
    const bright = grey(180, 220);
    const target = sharedTone(toneStats(dark), toneStats(bright));
    applyTone(dark, toneStats(dark), target);
    applyTone(bright, toneStats(bright), target);
    expect(toneStats(dark).mean).toBeCloseTo(120, 0);
    expect(toneStats(bright).mean).toBeCloseTo(120, 0);
    expect(Array.from(dark)).toEqual(Array.from(bright));
  });

  it("caps the contrast change and keeps flat photos flat", () => {
    const flat = grey(90, 90);
    applyTone(flat, toneStats(flat), { mean: 128, std: 60 });
    expect(Array.from(flat)).toEqual(Array.from(grey(128, 128)));
    const soft = grey(110, 130); // std 10
    applyTone(soft, toneStats(soft), { mean: 120, std: 80 });
    expect(toneStats(soft).std).toBeCloseTo(15, 0); // gain capped at 1.5
  });

  it("keeps values in range", () => {
    const d = grey(0, 255);
    applyTone(d, toneStats(d), { mean: 250, std: 200 });
    expect(Math.max(...d)).toBeLessThanOrEqual(255);
    expect(Math.min(...d)).toBeGreaterThanOrEqual(0);
  });
});
