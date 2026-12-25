import { useMemo } from "react";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { safeCanvasColor } from "./CanvasStrip";
import { HealthCanvasBars } from "./HealthCanvasBars";
import { healthBarSlotModel } from "./nodeCardShared";
import type {
  PingLossColors,
  PingLossThresholds,
  PingOverviewBucket,
} from "@/types/cfsm";

interface QualityBarsProps {
  buckets: PingOverviewBucket[];
  redrawKey?: string;
  height?: number;
  onHoverIndex?: (index: number | null) => void;
  lossThresholds?: PingLossThresholds;
  lossColors?: PingLossColors;
}

export function QualityBars({
  buckets,
  redrawKey,
  height = 16,
  onHoverIndex,
  lossThresholds,
  lossColors,
}: QualityBarsProps) {
  const themeSettings = useThemeSettings();
  const effectiveThresholds = lossThresholds ?? themeSettings.pingLossThresholds;
  const effectiveColors = lossColors ?? themeSettings.pingLossColors;

  const bars = useMemo(
    () => {
      // CSS 色或配置变化时需要重新解析预计算的 canvas 色值。
      void redrawKey;
      return buckets.map((bucket) => {
        const slot = healthBarSlotModel(bucket, "loss", {
          lossThresholds: effectiveThresholds,
          lossColors: effectiveColors,
        });
        return { ...slot, tone: safeCanvasColor(slot.color) };
      });
    },
    [buckets, redrawKey, effectiveThresholds, effectiveColors],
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
