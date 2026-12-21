import { useCallback, useMemo } from "react";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { computeLatencyBaseline } from "@/utils/metricTone";
import { CanvasStrip, fillRoundedRect, safeCanvasColor } from "./CanvasStrip";
import {
  getBarGeometry,
  getBarSlot,
  healthBarInteractionModel,
  healthBarSlotModel,
} from "./nodeCardShared";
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
  /** 默认按方案 D 相对基线着色（spectrum 模式下走绝对阈值）；设置页预览传 "absolute"。 */
  colorMode?: "relative" | "absolute";
}

export function LatencyBars({
  buckets,
  redrawKey,
  height = 16,
  onHoverIndex,
  latencyThresholds,
  latencyColors,
  colorMode,
}: LatencyBarsProps) {
  const themeSettings = useThemeSettings();
  const effectiveThresholds = latencyThresholds ?? themeSettings.pingLatencyThresholds;
  const effectiveColors = latencyColors ?? themeSettings.pingLatencyColors;
  const useAbsoluteColor =
    colorMode === "absolute" ||
    (colorMode !== "relative" && themeSettings.trafficSpectrumMode === "spectrum");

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
          absoluteColor: useAbsoluteColor,
        });
        return { ...slot, tone: safeCanvasColor(slot.color) };
      });
    },
    [buckets, redrawKey, effectiveThresholds, effectiveColors, useAbsoluteColor],
  );

  const getHoverIndex = useCallback(
    (offsetX: number, width: number) => getBarSlot(offsetX, width, bars.length),
    [bars],
  );

  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number, interaction: { hoverIndex: number | null; hoverProgress: number }) => {
      const { gap, barWidth } = getBarGeometry(width, bars.length);

      bars.forEach(({ heightFraction, alpha, tone }, index) => {
        const visual = healthBarInteractionModel(
          { active: true, heightFraction, color: tone, alpha },
          interaction.hoverIndex === index,
          interaction.hoverProgress,
        );
        const barHeight = height * visual.heightFraction;
        const x = index * (barWidth + gap);
        const y = height - barHeight;

        ctx.globalAlpha = visual.alpha;
        ctx.fillStyle = tone;
        fillRoundedRect(ctx, x, y, barWidth, barHeight, 2);
      });

      ctx.globalAlpha = 1;
    },
    [bars],
  );

  return (
    <CanvasStrip
      className="health-bar-row"
      height={height}
      redrawKey={redrawKey}
      getHoverIndex={getHoverIndex}
      onHoverIndex={onHoverIndex}
      draw={draw}
    />
  );
}
