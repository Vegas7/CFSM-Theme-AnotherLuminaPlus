import { useCallback, type ReactNode } from "react";
import { CanvasStrip, fillRoundedRect, safeCanvasColor } from "./CanvasStrip";

interface MetricBarProps {
  icon: ReactNode;
  label: string;
  valueText: string;
  unit?: string;
  detailText?: string;
  fraction: number; // 0..1
  redrawKey?: string;
  paint: string; // 填充色 (CSS color)
  /** 高负载 (>=80%) 时同步高亮数值文字 */
  alertValueColor?: string;
}

export function MetricBar({
  icon,
  label,
  valueText,
  unit,
  detailText,
  fraction,
  redrawKey,
  paint,
  alertValueColor,
}: MetricBarProps) {
  const clamped = Math.max(0, Math.min(1, fraction));

  // iOS / macOS 风格连续细胶囊进度条（5px 高，全圆角），保留单 canvas 轻量绘制。
  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const inactiveColor = safeCanvasColor("var(--progress-bg)");
      const activePaint = safeCanvasColor(paint);
      const radius = height / 2;

      ctx.globalAlpha = 1;
      ctx.fillStyle = inactiveColor;
      fillRoundedRect(ctx, 0, 0, width, height, radius);

      if (clamped > 0) {
        const fillWidth = Math.max(height, width * clamped);
        ctx.fillStyle = activePaint;
        fillRoundedRect(ctx, 0, 0, Math.min(width, fillWidth), height, radius);
      }
    },
    [clamped, paint],
  );

  return (
    <div className="metric-item">
      <div className="flex justify-between items-center gap-3 min-w-0">
        <div className="flex items-center gap-1.5 text-(--text-secondary) flex-shrink-0">
          <span className="inline-flex" style={{ color: paint }}>{icon}</span>
          <span className="text-[11px] font-medium tracking-[0.02em]">{label}</span>
        </div>
        <div
          className="tabular text-[14.5px] text-(--text-primary) whitespace-nowrap overflow-hidden text-ellipsis max-w-full text-right tracking-[-0.02em]"
          style={alertValueColor ? { color: alertValueColor } : undefined}
        >
          <span className="font-bold">{valueText}</span>
          {unit && (
            <span className="ml-[1.5px] text-[11px] font-medium text-(--text-tertiary)">{unit}</span>
          )}
        </div>
      </div>
      <div
        className="metric-detail"
        title={detailText}
        data-empty={detailText ? "false" : "true"}
      >
        {detailText ?? "\u00A0"}
      </div>
      <div className="metric-track">
        <CanvasStrip
          className="metric-track-canvas"
          height={5}
          redrawKey={redrawKey}
          draw={draw}
        />
      </div>
    </div>
  );
}
