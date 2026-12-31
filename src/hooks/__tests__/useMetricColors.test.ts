// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  DEFAULT_METRIC_COLORS,
  getAppliedMetricColorOverrides,
  isMetricColorOverridden,
  pickPaletteOverrides,
  pickPaletteSettings,
  resolvePalette,
  syncMetricColorsForTest,
} from "@/hooks/useMetricColors";
import { resolveMetricPaint } from "@/utils/metricTone";

describe("Apple Developer default metric colors & darkDepth retirement", () => {
  it("matches tokens.css iOS 4-color soft track defaults in light and dark modes", () => {
    expect(DEFAULT_METRIC_COLORS.light).toMatchObject({
      cpu: "#2b7de9",
      memory: "#5856d6",
      disk: "#00a2d4",
      load: "#9b51e0",
      swap: "#5856d6",
      trafficUp: "#0071e3",
      trafficDown: "#0071e3",
    });
    expect(DEFAULT_METRIC_COLORS.dark).toMatchObject({
      cpu: "#539bf5",
      memory: "#7d7aff",
      disk: "#5ac8fa",
      load: "#b975f0",
      swap: "#7d7aff",
      trafficUp: "#2997ff",
      trafficDown: "#2997ff",
    });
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

  it("preserves threshold bypass only for overridden keys and restores thresholds after UNSET_COLOR", () => {
    const overridden = resolvePalette({ metricColors: { cpu: "#123456" } }, {});
    syncMetricColorsForTest(overridden.colors);
    const active = getAppliedMetricColorOverrides();
    expect(active.has("cpu")).toBe(true);
    expect(active.has("memory")).toBe(false);
    expect(resolveMetricPaint("--progress-cpu", 0.95, active.has("cpu"))).toBe("var(--progress-cpu)");
    expect(resolveMetricPaint("--progress-memory", 0.95, active.has("memory"))).toBe("var(--status-error)");

    // Local UNSET_COLOR ("") clears site override and restores threshold shifting.
    const cleared = resolvePalette({ metricColors: { cpu: "#123456" } }, { metricColors: { cpu: "" } });
    syncMetricColorsForTest(cleared.colors);
    const afterClear = getAppliedMetricColorOverrides();
    expect(afterClear.has("cpu")).toBe(false);
    expect(resolveMetricPaint("--progress-cpu", 0.95, afterClear.has("cpu"))).toBe("var(--status-error)");
  });
});
