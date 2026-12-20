import { describe, expect, it } from "vitest";
import {
  DEFAULT_PATTERN,
  DEFAULT_PATTERN_SET,
  PATTERN_PRESETS,
  TOTAL_PIXELS,
  getPatternPixelSet,
} from "@/utils/matrixPatterns";

describe("matrixPatterns Apple cleanup", () => {
  it("removes legacy SAO and EVA presets and provides a clean neutral geometric default", () => {
    expect(PATTERN_PRESETS).not.toHaveProperty("sao");
    expect(PATTERN_PRESETS).not.toHaveProperty("eva");
    expect(DEFAULT_PATTERN.length).toBeGreaterThan(0);
    for (const idx of DEFAULT_PATTERN) {
      expect(Number.isInteger(idx)).toBe(true);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(TOTAL_PIXELS);
    }
    expect(getPatternPixelSet(null)).toBe(DEFAULT_PATTERN_SET);
    expect(getPatternPixelSet([1, 2, 3])).toEqual(new Set([1, 2, 3]));
  });
});
