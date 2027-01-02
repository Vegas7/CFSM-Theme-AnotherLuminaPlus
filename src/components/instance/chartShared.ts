import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type uPlot from "uplot";
import { t } from "@/i18n";

/** 将 oklch / hsl / #rrggbb 颜色安全调整到指定透明度，用于 Canvas 渐变填充。 */
export function withColorAlpha(color: string, alpha: number): string {
  const clamped = Math.max(0, Math.min(1, alpha));
  if (color.startsWith("oklch(")) {
    return color.includes("/")
      ? color.replace(/\/\s*[\d.]+\s*\)$/, `/ ${clamped})`)
      : color.replace(/\)$/, ` / ${clamped})`);
  }
  if (color.startsWith("hsl(")) {
    return color.replace(/^hsl\((.+)\)$/, `hsla($1, ${clamped})`);
  }
  if (color.startsWith("#") && color.length === 7) {
    const hex = Math.round(clamped * 255).toString(16).padStart(2, "0");
    return `${color}${hex}`;
  }
  return color;
}

/** 创建适配全部色彩格式的垂直渐变填充（供 LoadChart 面积与 PingChart 柔和丢包面积共用）。 */
export function createVerticalGradientFill(
  color: string,
  topOpacity: number,
  bottomOpacity = 0,
): uPlot.Series.Fill {
  return (u) => {
    const { top, height } = u.bbox;
    if (!Number.isFinite(top) || !Number.isFinite(height) || height <= 0) {
      return withColorAlpha(color, topOpacity * 0.6);
    }
    const grad = u.ctx.createLinearGradient(0, top, 0, top + height);
    grad.addColorStop(0, withColorAlpha(color, topOpacity));
    grad.addColorStop(1, withColorAlpha(color, bottomOpacity));
    return grad;
  };
}

export function getChartPalette(isDark: boolean) {
  return isDark
    ? {
        cpu: "#2997ff",
        memory: "#6e6cf0",
        disk: "#64d2ff",
        success: "#6e6cf0",
        warning: "#ff9f0a",
      }
    : {
        cpu: "#0071e3",
        memory: "#5856d6",
        disk: "#00a2d4",
        success: "#5856d6",
        warning: "#f56300",
      };
}

// 备用定性色板（仅缺少总数时用）；正常走下面的 360° OKLCH 均分色环以保证多线路高区分度。
const CHART_SERIES_COLORS = [
  "#4878d0", // 蓝
  "#ee854a", // 橙
  "#6acc64", // 绿
  "#d65f5f", // 红
  "#956cb4", // 紫
  "#8c613c", // 棕
  "#dc7ec0", // 粉
  "#4aa7a0", // 青
  "#c7b446", // 芥黄
  "#82c6e2", // 浅蓝
] as const;

let oklchSupported: boolean | null = null;
function supportsOklch(): boolean {
  if (oklchSupported === null) {
    oklchSupported =
      typeof window !== "undefined" &&
      typeof window.CSS !== "undefined" &&
      typeof window.CSS.supports === "function" &&
      window.CSS.supports("color", "oklch(0.7 0.2 120 / 0.85)");
  }
  return oklchSupported;
}

export function colorForSeries(index: number, total?: number): string {
  // 没有总数时（防御性调用）退回精选板。
  if (typeof total !== "number" || total <= 0) {
    return CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length];
  }
  // 色相按总数均分，用 OKLCH 渲染：固定明度让每条线一样亮、中等彩度区分鲜明，不支持则降级 HSL。
  const hue = Math.round((index * 360) / total);
  return supportsOklch()
    ? `oklch(0.7 0.2 ${hue} / 0.95)`
    : `hsl(${hue}, 50%, 60%)`;
}

// uPlot 图表的坐标轴网格/文字颜色。单一来源，避免 LoadChart 和 PingChart 在 dark/light 字面量上漂移。
export function getAxisColors(isDark: boolean): { grid: string; text: string } {
  return {
    grid: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)",
    text: isDark ? "#86868b" : "#6e6e73",
  };
}

export const CHART_AXIS_FONT =
  '10.5px -apple-system, BlinkMacSystemFont, "Inter Variable", "Inter", system-ui, sans-serif';

/**
 * 按当前刻度文案实际像素宽度自适应 Y 轴占位（按 6px 步进向上量化避免实时档抖动），
 * 消除短刻度（如 "50" / "25%"）左侧空出大片留白、同时避免长刻度（如 "9.77 KB/s" / "1400 ms"）被裁断。
 */
export function createAutoAxisSize(minSize = 24, pad = 8): uPlot.Axis.Size {
  return (self, values) => {
    if (!values || values.length === 0) return minSize;
    const ctx = self.ctx;
    if (!ctx || typeof ctx.measureText !== "function") return minSize;
    ctx.save();
    ctx.font = CHART_AXIS_FONT;
    let maxW = 0;
    for (const value of values) {
      if (value) {
        const w = ctx.measureText(String(value)).width;
        if (w > maxW) maxW = w;
      }
    }
    ctx.restore();
    if (maxW <= 0) return minSize;
    return Math.max(minSize, Math.ceil((maxW + pad) / 6) * 6);
  };
}

// uPlot 图表 (LoadChart / PingChart) 共享的悬停 tooltip 状态结构。
export interface ChartTooltipState {
  show: boolean;
  left: number;
  top: number;
  rows: Array<{ label: string; value: string; color: string }>;
  time: string;
}

interface TimeRangeOption {
  label: string;
  value: number;
}

// load 和 ping 共用同一套历史区间预设；负载另在前面加「实时」选项。
// 移除了 1/6/12 小时短档，改为默认 1 天并在图表上直接框选任意短区间放大查看；
// 3 天（72h）由前端向后端查 96h 后精准裁剪最近 72h 呈现。
const TIME_RANGE_OPTIONS: TimeRangeOption[] = [
  { label: "1 天", value: 24 },
  { label: "2 天", value: 48 },
  { label: "3 天", value: 72 },
  { label: "7 天", value: 168 },
];

function formatRangeLabel(hours: number) {
  if (hours % 24 === 0) {
    const days = hours / 24;
    return t("{n} 天", { n: days });
  }

  return t("{n} 小时", { n: hours });
}

function buildHistoryRangeOptions(
  presets: TimeRangeOption[],
  maxHours: number | null | undefined,
  includeRealtime: boolean,
) {
  const options = includeRealtime ? [{ label: "实时", value: 0 }] : [];
  if (!Number.isFinite(maxHours) || !maxHours || maxHours <= 0) {
    return [...options, ...presets];
  }

  const safeMaxHours = Math.floor(maxHours);
  const resolved = presets.filter((option) => option.value <= safeMaxHours);
  const hasExactMatch = resolved.some((option) => option.value === safeMaxHours);
  const largestPreset = presets[presets.length - 1]?.value ?? 0;

  // 保留时间大于前端最长快捷档时，不再把它动态追加成 90 天等超长按钮。
  // 小于最长档的非标准保留时间仍会显示，避免让用户选到后端已清理的数据范围。
  if (safeMaxHours > 0 && safeMaxHours < largestPreset && !hasExactMatch) {
    resolved.push({
      label: formatRangeLabel(safeMaxHours),
      value: safeMaxHours,
    });
  }

  return [...options, ...resolved];
}

export function buildLoadTimeRangeOptions(maxHours: number | null | undefined) {
  return buildHistoryRangeOptions(TIME_RANGE_OPTIONS, maxHours, true);
}

export function buildPingTimeRangeOptions(maxHours: number | null | undefined) {
  if (!Number.isFinite(maxHours) || !maxHours || maxHours <= 0) {
    return [...TIME_RANGE_OPTIONS];
  }
  const safeMaxHours = Math.floor(maxHours);
  return TIME_RANGE_OPTIONS.filter((option) => option.value <= safeMaxHours);
}

const GRID_CHART_DEFAULT = { w: 320, h: 104 };
const GRID_CHART_HEIGHT = 128;
const GRID_CHART_COMPACT_HEIGHT = 104;
const WIDE_CHART_GUTTER = 96;
const WIDE_CHART_HEIGHT = 240;
const WIDE_CHART_DESKTOP_MIN_HEIGHT = 224;
const WIDE_CHART_DESKTOP_MAX_HEIGHT = 304;
const WIDE_CHART_TABLET_MIN_HEIGHT = 184;
const WIDE_CHART_TABLET_MAX_HEIGHT = 280;
const WIDE_CHART_MOBILE_HEIGHT = 196;
const WIDE_CHART_SHORT_MOBILE_HEIGHT = 168;
const GRID_CHART_MOBILE_FOCUS_HEIGHT = 144;
const GRID_CHART_TABLET_MIN_HEIGHT = 152;
const GRID_CHART_TABLET_MAX_HEIGHT = 224;
const INSTANCE_SPLIT_MIN_WIDTH = 1180;
const CHART_WIDTH_STEP = 8;

export function toChartSeconds(value: string | number): number {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return 0;
    return value > 1_000_000_000_000 ? value / 1000 : value;
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed / 1000;
}

function pad2(value: number) {
  return value.toString().padStart(2, "0");
}

function getDateParts(timestampSeconds: number) {
  const date = new Date(timestampSeconds * 1000);
  return {
    year: date.getFullYear(),
    month: pad2(date.getMonth() + 1),
    day: pad2(date.getDate()),
    hour: pad2(date.getHours()),
    minute: pad2(date.getMinutes()),
    second: pad2(date.getSeconds()),
  };
}

function formatAxisTime(timestampSeconds: number, visibleSpanHours: number) {
  const parts = getDateParts(timestampSeconds);
  if (visibleSpanHours >= 60) return `${parts.month}/${parts.day}`;
  return `${parts.hour}:${parts.minute}`;
}

export function createTimeAxisFormatter(rangeHours: number) {
  return (self: uPlot, splits: number[]): string[] => {
    const min = self.scales.x.min;
    const max = self.scales.x.max;
    // 放大到较短区间时，即使当前档位是 3 天 / 7 天，横轴也自动切回 HH:mm 精准刻度。
    const visibleSpanHours =
      typeof min === "number" && typeof max === "number" && max > min
        ? (max - min) / 3600
        : rangeHours;
    return splits.map((value) => formatAxisTime(value, visibleSpanHours));
  };
}

/** 格式化框选放大后的时间段胶囊标签（同日显示 HH:mm–HH:mm，跨日补月/日）。 */
export function formatZoomRangeLabel(range: readonly [number, number]): string {
  const start = getDateParts(range[0]);
  const end = getDateParts(range[1]);
  const sameDay =
    start.year === end.year && start.month === end.month && start.day === end.day;
  if (sameDay) {
    return `${start.hour}:${start.minute} – ${end.hour}:${end.minute}`;
  }
  return `${start.month}/${start.day} ${start.hour}:${start.minute} – ${end.month}/${end.day} ${end.hour}:${end.minute}`;
}

const MIN_ZOOM_POINTS = 6;
const MIN_ZOOM_FLOOR_SECONDS = 5 * 60;

/**
 * 收紧历史图表的 X 轴左右边界：后端按桶采样（1d 约 12m/点、3d 约 48m/点、7d 约 84m/点）时，
 * 首末点通常比 `[now - hours, now]` 晚/早几个采样间隔，若直接按请求窗定标，两侧会留出空白
 * （放大到边缘附近时尤其刺眼）。当首末差值属于正常采样偏移（<= 2.5 个步长）时自动贴齐真实首末点，
 * 真正的数小时断线/新上线空白仍如实保留。
 */
export function tightenHistoryXRange(
  requestedRange: readonly [number, number] | null,
  times: readonly number[],
): [number, number] | null {
  if (times.length < 2) {
    return requestedRange ? [requestedRange[0], requestedRange[1]] : null;
  }
  const first = times[0];
  const last = times[times.length - 1];
  if (!(last > first)) {
    return requestedRange ? [requestedRange[0], requestedRange[1]] : null;
  }
  if (!requestedRange) return [first, last];

  const deltas: number[] = [];
  for (let i = 1; i < times.length; i += 1) {
    const dt = times[i] - times[i - 1];
    if (Number.isFinite(dt) && dt > 0) deltas.push(dt);
  }
  deltas.sort((a, b) => a - b);
  const step =
    deltas.length > 0
      ? deltas[Math.floor(deltas.length / 2)]
      : (last - first) / Math.max(1, times.length - 1);
  const snapThreshold = Math.max(step * 2.5, 180);

  const min =
    requestedRange[0] < first && first - requestedRange[0] <= snapThreshold
      ? first
      : requestedRange[0];
  const max =
    requestedRange[1] > last && requestedRange[1] - last <= snapThreshold
      ? last
      : requestedRange[1];
  return max > min ? [min, max] : [first, last];
}

/** 根据当前图表实际采样点间距计算合理的最小缩放跨度（至少保留约 6 个真实采样点，不低于 5 分钟）。 */
export function computeMinZoomSpanSeconds(
  times: readonly number[],
  fullRange?: readonly [number, number] | null,
): number {
  const deltas: number[] = [];
  for (let i = 1; i < times.length; i += 1) {
    const dt = times[i] - times[i - 1];
    if (Number.isFinite(dt) && dt > 0) deltas.push(dt);
  }
  let step = 0;
  if (deltas.length > 0) {
    deltas.sort((a, b) => a - b);
    step = deltas[Math.floor(deltas.length / 2)];
  } else if (fullRange && fullRange[1] > fullRange[0]) {
    step = (fullRange[1] - fullRange[0]) / Math.max(1, times.length - 1);
  }
  const minSpan = Math.max(MIN_ZOOM_FLOOR_SECONDS, Math.round(step * MIN_ZOOM_POINTS));
  if (fullRange && fullRange[1] > fullRange[0]) {
    return Math.min(minSpan, fullRange[1] - fullRange[0]);
  }
  return minSpan;
}

/**
 * 将拖选区间约束到合理的数据点最小跨度：
 * - 选区过窄时以选区中点自动撑开到 minSpanSeconds，并夹紧在完整数据范围内；
 * - 若当前视角已达到最小缩放精度，返回 null 避免继续无意义放大。
 */
export function clampZoomSelection(
  selected: readonly [number, number],
  fullRange: readonly [number, number],
  minSpanSeconds: number,
  currentRange?: readonly [number, number] | null,
): [number, number] | null {
  const fullSpan = fullRange[1] - fullRange[0];
  if (!Number.isFinite(fullSpan) || fullSpan <= 0) return null;
  const effectiveMin = Math.min(Math.max(1, minSpanSeconds), fullSpan);
  if (currentRange && currentRange[1] - currentRange[0] <= effectiveMin * 1.05) {
    return null;
  }

  let start = Math.min(selected[0], selected[1]);
  let end = Math.max(selected[0], selected[1]);
  const span = end - start;
  const targetSpan = Math.max(span, effectiveMin);
  if (span < effectiveMin) {
    const center = (start + end) / 2;
    start = center - effectiveMin / 2;
    end = center + effectiveMin / 2;
  }
  if (start < fullRange[0]) {
    start = fullRange[0];
    end = Math.min(fullRange[1], start + targetSpan);
  }
  if (end > fullRange[1]) {
    end = fullRange[1];
    start = Math.max(fullRange[0], end - targetSpan);
  }
  if (end - start >= fullSpan * 0.98) return null;
  return [start, end];
}

/**
 * 曲线框选放大 + 双击还原钩子。
 * 配合 `cursor: { drag: { x: true, y: false, setScale: false, dist: 10 } }` 使用：
 * 缩放状态统一交由外层 React state 管理，既能让负载 6 张小图同步联动放大，也能防止
 * 实时样本追加把用户放大好的视角重置回全量。
 */
export function buildChartZoomHooks({
  onZoom,
  onReset,
  minSelectPx = 8,
}: {
  onZoom: (range: [number, number]) => void;
  onReset: () => void;
  minSelectPx?: number;
}): {
  onInit: (u: uPlot) => void;
  onDestroy: (u: uPlot) => void;
  onSetSelect: (u: uPlot) => void;
} {
  let unbindDblClick: (() => void) | null = null;
  return {
    onInit: (u) => {
      const handler = () => onReset();
      u.over.addEventListener("dblclick", handler);
      unbindDblClick = () => u.over.removeEventListener("dblclick", handler);
    },
    onDestroy: () => {
      unbindDblClick?.();
      unbindDblClick = null;
    },
    onSetSelect: (u) => {
      const { left, width } = u.select;
      if (width < minSelectPx) return;
      const min = u.posToVal(left, "x");
      const max = u.posToVal(left + width, "x");
      u.setSelect({ left: 0, width: 0, top: 0, height: 0 }, false);
      if (Number.isFinite(min) && Number.isFinite(max) && max > min) {
        onZoom([min, max]);
      }
    },
  };
}

function formatTooltipTime(timestampSeconds: number, rangeHours = 0): string {
  const parts = getDateParts(timestampSeconds);
  if (rangeHours >= 24) {
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
  }
  return `${parts.hour}:${parts.minute}:${parts.second}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function getChartTooltipPosition({
  containerWidth,
  containerHeight,
  anchorX,
  anchorY,
  rowCount,
  estimatedWidth = 188,
}: {
  containerWidth: number;
  containerHeight: number;
  anchorX: number;
  anchorY: number;
  rowCount: number;
  estimatedWidth?: number;
}) {
  const margin = 10;
  const offsetX = 18;
  const offsetY = 16;
  const estimatedHeight = 34 + rowCount * 22;
  const maxLeft = Math.max(margin, containerWidth - estimatedWidth - margin);
  const maxTop = Math.max(margin, containerHeight - estimatedHeight - margin);

  let left =
    anchorX + estimatedWidth + offsetX <= containerWidth - margin
      ? anchorX + offsetX
      : anchorX - estimatedWidth - offsetX;
  left = clamp(left, margin, maxLeft);

  let top =
    anchorY > containerHeight * 0.55
      ? anchorY - estimatedHeight - offsetY
      : anchorY + offsetY;
  if (top < margin) top = anchorY + offsetY;
  if (top > maxTop) top = anchorY - estimatedHeight - offsetY;
  top = clamp(top, margin, maxTop);

  return { left, top };
}

/**
 * 触屏上的游标拖动。
 *
 * uPlot 只绑鼠标事件，手指划过画布不会触发 mousemove（浏览器只在点按抬起后补一次
 * 合成事件），所以移动端的辅助线是钉死的、拖不动。这里把 touch 事件直接翻成
 * `setCursor`。配套的 `.u-over { touch-action: pan-y }` 让纵向滑动照常滚页面，
 * 横向拖动才归我们；接管期间 `preventDefault` 防止浏览器再把它当成滚动。
 *
 * 抬手不清游标：手指一离开就把数值收走，等于没法读。停在原处直到下一次触摸。
 */
function bindTouchCursor(u: uPlot): () => void {
  const over = u.over;
  const apply = (touch: Touch) => {
    const rect = over.getBoundingClientRect();
    u.setCursor({
      left: clamp(touch.clientX - rect.left, 0, rect.width),
      top: clamp(touch.clientY - rect.top, 0, rect.height),
    });
  };
  const onStart = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (touch) apply(touch);
  };
  const onMove = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (!touch) return;
    if (event.cancelable) event.preventDefault();
    apply(touch);
  };
  over.addEventListener("touchstart", onStart, { passive: true });
  over.addEventListener("touchmove", onMove, { passive: false });
  return () => {
    over.removeEventListener("touchstart", onStart);
    over.removeEventListener("touchmove", onMove);
  };
}

export function buildChartTooltipHooks({
  dataRef,
  rangeHours,
  estimatedWidth,
  setTooltip,
  buildRows,
}: {
  dataRef: { readonly current: uPlot.AlignedData };
  rangeHours: number;
  estimatedWidth: number;
  setTooltip: Dispatch<SetStateAction<ChartTooltipState>>;
  buildRows: (idx: number) => ChartTooltipState["rows"];
}): {
  onInit: (u: uPlot) => void;
  onDestroy: (u: uPlot) => void;
  onSetCursor: (u: uPlot) => void;
} {
  let frame: number | null = null;
  let view: Window | null = null;
  let unbindTouch: (() => void) | null = null;
  const cancelScheduled = () => {
    if (frame != null) view?.cancelAnimationFrame(frame);
    frame = null;
  };
  const hide = () => {
    cancelScheduled();
    setTooltip((prev) => (prev.show ? { ...prev, show: false } : prev));
  };
  const update = (u: uPlot) => {
    frame = null;
    const idx = u.cursor.idx;
    if (idx == null || idx < 0) {
      hide();
      return;
    }
    const timestamp = dataRef.current[0]?.[idx];
    if (typeof timestamp !== "number") {
      hide();
      return;
    }
    const bbox = u.root.getBoundingClientRect();
    const anchorX = u.over.offsetLeft + u.valToPos(timestamp, "x");
    const anchorY =
      u.over.offsetTop +
      (typeof u.cursor.top === "number" ? u.cursor.top : u.over.clientHeight * 0.5);
    const rows = buildRows(idx);
    const position = getChartTooltipPosition({
      containerWidth: bbox.width,
      containerHeight: bbox.height,
      anchorX,
      anchorY,
      rowCount: rows.length,
      estimatedWidth,
    });
    setTooltip({
      show: true,
      left: position.left,
      top: position.top,
      rows,
      time: formatTooltipTime(timestamp, rangeHours),
    });
  };
  return {
    onInit: (u) => {
      view = u.root.ownerDocument.defaultView;
      u.root.addEventListener("mouseleave", hide);
      unbindTouch = bindTouchCursor(u);
    },
    onDestroy: (u) => {
      cancelScheduled();
      u.root.removeEventListener("mouseleave", hide);
      unbindTouch?.();
      unbindTouch = null;
      view = null;
    },
    onSetCursor: (u) => {
      if (!view) view = u.root.ownerDocument.defaultView;
      if (frame != null) return;
      frame = view?.requestAnimationFrame(() => update(u)) ?? null;
      if (frame == null) update(u);
    },
  };
}

export function computeChartSize(
  mode: "grid" | "wide",
  viewportWidth: number,
  viewportHeight: number,
  containerWidth?: number,
  compact = false,
): { w: number; h: number } {
  const quantize = (value: number) =>
    Math.max(1, Math.floor(value / CHART_WIDTH_STEP) * CHART_WIDTH_STEP);
  const measuredWidth =
    typeof containerWidth === "number" && containerWidth > 0
      ? containerWidth
      : mode === "wide"
        ? viewportWidth - WIDE_CHART_GUTTER
        : GRID_CHART_DEFAULT.w;

  if (mode === "wide") {
    let height: number;
    if (viewportWidth <= 720) {
      // iPhone Duo 外屏横放（678×466）等极矮横屏适当收低高度，保证可读与单屏体验
      height = viewportHeight <= 520 ? WIDE_CHART_SHORT_MOBILE_HEIGHT : WIDE_CHART_MOBILE_HEIGHT;
    } else if (viewportWidth < INSTANCE_SPLIT_MIN_WIDTH) {
      // iPhone Duo 内屏横放（951×669 / 867×669）与平板双栏：按视口高度自适应，669px 一屏齐平
      const adaptive = clamp(
        viewportHeight - 390,
        WIDE_CHART_TABLET_MIN_HEIGHT,
        WIDE_CHART_TABLET_MAX_HEIGHT,
      );
      height = quantize(adaptive);
    } else {
      // 宽屏左右双栏（方案 A）：按视口高度自适应，1080p（~920px）下压缩至 ~240px 保证整页一屏显示，
      // 1440p/4K 等高屏则顺势舒展至最高 304px；按 8px 步进量化避免微调高度时频繁重绘。
      const adaptive = clamp(
        viewportHeight - 664,
        WIDE_CHART_DESKTOP_MIN_HEIGHT,
        WIDE_CHART_DESKTOP_MAX_HEIGHT,
      );
      height = quantize(adaptive);
    }
    return {
      w: Math.max(1, Math.floor(measuredWidth)),
      h: height,
    };
  }

  let gridHeight: number;
  if (viewportWidth <= 720) {
    gridHeight = GRID_CHART_MOBILE_FOCUS_HEIGHT;
  } else if (viewportWidth < INSTANCE_SPLIT_MIN_WIDTH) {
    // iPhone Duo 内屏横放 / 平板左栏焦点大图：随视口高度与右栏 Ping 图对齐
    gridHeight = quantize(
      clamp(viewportHeight - 480, GRID_CHART_TABLET_MIN_HEIGHT, GRID_CHART_TABLET_MAX_HEIGHT),
    );
  } else {
    gridHeight = compact ? GRID_CHART_COMPACT_HEIGHT : GRID_CHART_HEIGHT;
  }

  return {
    w: quantize(measuredWidth),
    h: gridHeight,
  };
}

// 详情页 7 张负载图 + Ping 图共用 1 个 ResizeObserver 与 1 个 window.resize 监听，避免 8 份重复实例。
let sharedChartResizeObserver: ResizeObserver | null = null;
const chartResizeCallbacks = new WeakMap<Element, () => void>();
const windowResizeListeners = new Set<() => void>();

function handleSharedWindowResize() {
  for (const listener of windowResizeListeners) listener();
}

function subscribeChartWindowResize(listener: () => void): () => void {
  if (windowResizeListeners.size === 0 && typeof window !== "undefined") {
    window.addEventListener("resize", handleSharedWindowResize, { passive: true });
  }
  windowResizeListeners.add(listener);
  return () => {
    windowResizeListeners.delete(listener);
    if (windowResizeListeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("resize", handleSharedWindowResize);
    }
  };
}

function observeChartNode(node: Element, onResize: () => void): () => void {
  if (typeof ResizeObserver === "undefined") return () => {};
  if (!sharedChartResizeObserver) {
    sharedChartResizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        chartResizeCallbacks.get(entry.target)?.();
      }
    });
  }
  chartResizeCallbacks.set(node, onResize);
  sharedChartResizeObserver.observe(node);
  return () => {
    chartResizeCallbacks.delete(node);
    sharedChartResizeObserver?.unobserve(node);
  };
}

export function useResponsiveChartSize(mode: "grid" | "wide", compact = false) {
  const [size, setSize] = useState(
    mode === "grid"
      ? { w: GRID_CHART_DEFAULT.w, h: compact ? GRID_CHART_COMPACT_HEIGHT : GRID_CHART_HEIGHT }
      : { w: 1080, h: WIDE_CHART_HEIGHT },
  );
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<number | null>(null);
  const unobserveRef = useRef<(() => void) | null>(null);

  const apply = useCallback(() => {
    const next = computeChartSize(
      mode,
      window.innerWidth,
      window.innerHeight,
      nodeRef.current?.clientWidth,
      compact,
    );
    setSize((prev) => (prev.w === next.w && prev.h === next.h ? prev : next));
  }, [compact, mode]);

  const scheduleApply = useCallback(() => {
    if (frameRef.current != null) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      apply();
    });
  }, [apply]);

  const attachObserver = useCallback(
    (node: HTMLDivElement | null) => {
      unobserveRef.current?.();
      unobserveRef.current = node ? observeChartNode(node, scheduleApply) : null;
    },
    [scheduleApply],
  );

  const ref = useCallback(
    (node: HTMLDivElement | null) => {
      nodeRef.current = node;
      attachObserver(node);
      if (node) {
        apply();
      }
    },
    [apply, attachObserver],
  );

  useEffect(() => {
    attachObserver(nodeRef.current);
    apply();
    const unsubResize = subscribeChartWindowResize(scheduleApply);
    return () => {
      unsubResize();
      unobserveRef.current?.();
      unobserveRef.current = null;
      if (frameRef.current != null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };
  }, [apply, attachObserver, scheduleApply]);

  return { ...size, ref };
}

/**
 * 记住图表面板已加载内容区的真实像素高度：切换服务器进入首次加载或空态时沿用该高度，
 * 避免右栏先缩再撑、连带左侧规格栏一起上下抖动。仅在布局模式或基准高度（scopeKey）变化时重置。
 */
export function usePreservedElementHeight(fallbackHeight: number, scopeKey: string) {
  const [measured, setMeasured] = useState<{ key: string; height: number } | null>(null);
  const unobserveRef = useRef<(() => void) | null>(null);
  const scopeKeyRef = useRef(scopeKey);
  useEffect(() => {
    scopeKeyRef.current = scopeKey;
  }, [scopeKey]);

  const ref = useCallback((node: HTMLDivElement | null) => {
    unobserveRef.current?.();
    unobserveRef.current = null;
    if (!node) return;
    const measure = () => {
      const next = Math.round(node.getBoundingClientRect().height);
      if (next <= 0) return;
      const key = scopeKeyRef.current;
      setMeasured((prev) =>
        prev && prev.key === key && Math.abs(prev.height - next) < 2
          ? prev
          : { key, height: next },
      );
    };
    measure();
    unobserveRef.current = observeChartNode(node, measure);
  }, []);

  useEffect(() => {
    return () => {
      unobserveRef.current?.();
      unobserveRef.current = null;
    };
  }, []);

  return {
    ref,
    minHeight: measured?.key === scopeKey ? measured.height : fallbackHeight,
  };
}
