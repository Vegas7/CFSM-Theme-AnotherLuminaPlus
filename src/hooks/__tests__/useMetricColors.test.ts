import { describe, expect, it } from "vitest";
import {
  DEFAULT_METRIC_COLORS,
  isMetricColorOverridden,
  pickPaletteOverrides,
  pickPaletteSettings,
} from "@/hooks/useMetricColors";

describe("Apple Developer default metric colors & darkDepth retirement", () => {
  it("unifies standard resource progress bar defaults to Apple Blue in light and dark modes", () => {
    for (const key of ["cpu", "memory", "disk", "load", "swap"] as const) {
      expect(DEFAULT_METRIC_COLORS.light[key]).toBe("#0071e3");
      expect(DEFAULT_METRIC_COLORS.dark[key]).toBe("#2997ff");
    }
    expect(DEFAULT_METRIC_COLORS.light.trafficUp).toBe("#0071e3");
    expect(DEFAULT_METRIC_COLORS.dark.trafficUp).toBe("#2997ff");
    expect(DEFAULT_METRIC_COLORS.light.trafficDown).toBe("#6e6e73");
    expect(DEFAULT_METRIC_COLORS.dark.trafficDown).toBe("#a1a1a6");
  });

  it("silently ignores legacy darkDepth and never exports it", () => {
    expect(pickPaletteSettings({ darkDepth: 60 }, {})).toEqual({});
    expect(pickPaletteSettings({ darkDepth: 60 }, { darkDepth: 80 })).toEqual({});
    expect(
      pickPaletteOverrides(
        { colors: {}, darkDepth: 80 },
        { colors: {}, darkDepth: 0 },
      ),
    ).toEqual({});
  });

  it("detects whether a specific metric key has an explicit custom color override", () => {
    expect(isMetricColorOverridden({}, "cpu")).toBe(false);
    expect(isMetricColorOverridden({ cpu: "#ff0000" }, "cpu")).toBe(true);
    expect(isMetricColorOverridden({ cpu: "#ff0000" }, "memory")).toBe(false);
  });
});
