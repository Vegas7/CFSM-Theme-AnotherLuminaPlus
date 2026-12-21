import type { PingOverviewBucket } from "@/types/cfsm";
import { formatHealthBucketTooltipParts } from "./pingBucketText";
import { t } from "@/i18n";

export function HealthBucketTooltip({
  text,
  bucket,
  kind,
  color,
  index,
  count,
}: {
  text?: string | null;
  bucket?: PingOverviewBucket | null;
  kind?: "latency" | "loss";
  color?: string;
  index: number | null;
  count: number;
}) {
  if (index == null || count <= 0) return null;
  const parts = bucket && kind ? formatHealthBucketTooltipParts(bucket, kind) : null;
  if (!parts && !text) return null;

  const ratio = (index + 0.5) / count;
  const side = ratio < 0.5 ? "right" : "left";
  const dotColor = color ?? "var(--status-success)";

  if (parts) {
    return (
      <span className="node-health-hover-tooltip" data-side={side} role="status">
        {parts.time && <span className="node-health-tooltip-time">{parts.time}</span>}
        <span className="node-health-tooltip-row">
          <span className="node-health-tooltip-dot" style={{ background: dotColor }} aria-hidden />
          <span className="node-health-tooltip-label">{parts.label}</span>
          <strong className="node-health-tooltip-value tabular">{parts.value}</strong>
        </span>
      </span>
    );
  }

  const fallbackParts = text ? text.split(" · ") : [];
  const hasTime = fallbackParts.length >= 2 && fallbackParts[0].includes(":");
  const fallbackTime = hasTime ? fallbackParts[0] : null;
  const fallbackVal = hasTime ? fallbackParts.slice(1).join(" · ") : (text ?? "");
  const fallbackLabel = kind === "loss" ? t("丢包") : kind === "latency" ? t("延迟") : null;

  return (
    <span className="node-health-hover-tooltip" data-side={side} role="status">
      {fallbackTime && <span className="node-health-tooltip-time">{fallbackTime}</span>}
      <span className="node-health-tooltip-row">
        <span className="node-health-tooltip-dot" style={{ background: dotColor }} aria-hidden />
        {fallbackLabel && <span className="node-health-tooltip-label">{fallbackLabel}</span>}
        <strong className="node-health-tooltip-value tabular">{fallbackVal}</strong>
      </span>
    </span>
  );
}
