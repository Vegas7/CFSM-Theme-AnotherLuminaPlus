import { useMemo } from "react";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { computeLatencyBaseline } from "@/utils/metricTone";
import { safeCanvasColor } from "./CanvasStrip";
import { HealthCanvasBars } from "./HealthCanvasBars";
import { healthBarSlotModel } from "./nodeCardShared";
import type {
  PingLatencyColors,
  PingLatencyThresholds,
  PingOverviewBucket,
} from "@/types/cfsm";

interface LatencyBarsProps {
  buckets: PingOverviewBucket[];
  redrawKey?: string;
  height?: number;
  onHoverIndex?: (index: number | null) => void;
  latencyThresholds?: PingLatencyThresholds;
  latencyColors?: PingLatencyColors;
  /** 方案 D 严重告警兜底上限（ms），不传则读取主题设置。 */
  smartCeilingMs?: number;
  /** 默认按主题设置的 pingLatencyColorMode（smart/fixed）着色；设置页预览可显式指定。 */
  colorMode?: "relative" | "absolute";
}

export function LatencyBars({
  buckets,
  redrawKey,
  height = 16,
  onHoverIndex,
  latencyThresholds,
  latencyColors,
  smartCeilingMs,
  colorMode,
}: LatencyBarsProps) {
  const themeSettings = useThemeSettings();
  const effectiveThresholds = latencyThresholds ?? themeSettings.pingLatencyThresholds;
  const effectiveColors = latencyColors ?? themeSettings.pingLatencyColors;
  const effectiveCeiling = smartCeilingMs ?? themeSettings.pingLatencySmartCeiling;
  const useAbsoluteColor =
    colorMode === "absolute" ||
    (colorMode !== "relative" && themeSettings.pingLatencyColorMode === "fixed");

  const bars = useMemo(
    () => {
      // CSS 色或配置变化时需要重新解析预计算的 canvas 色值。
      void redrawKey;
      const baselineLatencyMs = useAbsoluteColor
        ? null
        : computeLatencyBaseline(buckets.map((bucket) => bucket.value));
      return buckets.map((bucket) => {
        const slot = healthBarSlotModel(bucket, "latency", {
          latencyThresholds: effectiveThresholds,
          latencyColors: effectiveColors,
          baselineLatencyMs,
          smartCeilingMs: effectiveCeiling,
          absoluteColor: useAbsoluteColor,
        });
        return { ...slot, tone: safeCanvasColor(slot.color) };
      });
    },
    [buckets, redrawKey, effectiveThresholds, effectiveColors, effectiveCeiling, useAbsoluteColor],
  );

  return (
    <HealthCanvasBars
      bars={bars}
      height={height}
      redrawKey={redrawKey}
      onHoverIndex={onHoverIndex}
    />
  );
}
