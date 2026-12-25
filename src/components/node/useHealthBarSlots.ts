import { useMemo } from "react";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { computeLatencyBaseline } from "@/utils/metricTone";
import { healthBarSlotModel, type HealthBarSlotModel } from "./nodeCardShared";
import type { PingOverviewBucket } from "@/types/cfsm";

/**
 * 计算并缓存延迟/丢包柱的槽位视觉模型，供紧凑卡 DOM 柱条与迷你卡 SVG 柱条共用，
 * 避免悬停或高频渲染时对每个桶重复执行阈值与基线计算。
 */
export function useHealthBarSlots(
  buckets: readonly PingOverviewBucket[],
  kind: "latency" | "loss",
): HealthBarSlotModel[] {
  const {
    pingLatencyColorMode,
    pingLatencySmartCeiling,
    pingLatencyThresholds,
    pingLatencyColors,
    pingLossThresholds,
    pingLossColors,
  } = useThemeSettings();
  const useAbsoluteColor = pingLatencyColorMode === "fixed";

  return useMemo(() => {
    const baselineLatencyMs =
      kind === "latency" && !useAbsoluteColor
        ? computeLatencyBaseline(buckets.map((bucket) => bucket.value))
        : null;
    const options = {
      latencyThresholds: pingLatencyThresholds,
      latencyColors: pingLatencyColors,
      lossThresholds: pingLossThresholds,
      lossColors: pingLossColors,
      baselineLatencyMs,
      smartCeilingMs: pingLatencySmartCeiling,
      absoluteColor: useAbsoluteColor,
    };
    return buckets.map((bucket) => healthBarSlotModel(bucket, kind, options));
  }, [
    buckets,
    kind,
    pingLatencyColors,
    pingLatencySmartCeiling,
    pingLatencyThresholds,
    pingLossColors,
    pingLossThresholds,
    useAbsoluteColor,
  ]);
}
