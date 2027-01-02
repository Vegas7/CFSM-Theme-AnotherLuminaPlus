import { RotateCcw, ZoomIn } from "lucide-react";
import { formatZoomRangeLabel, type ChartTooltipState } from "./chartShared";
import { t } from "@/i18n";

export function ChartTooltip({ tooltip }: { tooltip: ChartTooltipState }) {
  if (!tooltip.show) return null;
  return (
    <div
      aria-hidden="true"
      className="instance-chart-tooltip"
      style={{ left: tooltip.left, top: tooltip.top }}
    >
      <div className="instance-chart-tooltip-time">{tooltip.time}</div>
      {tooltip.rows.map((row, index) => (
        <div key={`${index}-${row.label}`} className="instance-chart-tooltip-row">
          <span
            aria-hidden="true"
            className="instance-chart-tooltip-dot"
            style={{ background: row.color }}
          />
          <span>{row.label}</span>
          <strong>{row.value}</strong>
        </div>
      ))}
    </div>
  );
}

/** 样式 Z1：图表框选放大后在标题栏右侧呈现柔和蓝底胶囊，单击一键返回完整视图。 */
export function ZoomResetButton({
  range,
  onReset,
}: {
  range: readonly [number, number];
  onReset: () => void;
}) {
  const label = formatZoomRangeLabel(range);
  return (
    <button
      type="button"
      className="instance-zoom-reset"
      onClick={onReset}
      title={t("点击返回完整视图（或双击图表）")}
    >
      <RotateCcw size={12} aria-hidden />
      <span className="instance-zoom-reset-range tabular">{label}</span>
      <span className="instance-zoom-reset-sep" aria-hidden>·</span>
      <span>{t("返回完整视图")}</span>
    </button>
  );
}

/** 未缩放且支持框选放大时，在标题栏右侧与刷新按钮之间给出一句克制提示，缩放后原地切换为重置胶囊。 */
export function ZoomHint() {
  return (
    <span
      className="instance-zoom-hint"
      title={t("在图表上按住左右拖动即可放大区间，双击还原")}
    >
      <ZoomIn size={12} aria-hidden />
      <span>{t("拖选放大")}</span>
    </span>
  );
}

export function SwitchToggle({
  label,
  active,
  onToggle,
  title,
}: {
  label: string;
  active: boolean;
  onToggle: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      className="instance-toggle-button instance-switch-button"
      data-active={active ? "true" : "false"}
      onClick={onToggle}
      aria-pressed={active}
      title={title}
    >
      {/* 开关本身就表示开 / 关，不再另写「开启 / 关闭」，标题行右侧一组控件才排得进一行；读屏靠 aria-pressed。 */}
      <span className="instance-switch-copy">{label}</span>
      <span className="instance-switch-track" aria-hidden>
        <span className="instance-switch-thumb" />
      </span>
    </button>
  );
}
