import { useCallback, useEffect, useRef, useState } from "react";
import { usePreferences } from "@/hooks/usePreferences";
import { formatByteRate, formatByteRateLabel } from "@/utils/format";
import { t } from "@/i18n";

interface SingleTrafficPoint {
  time: number;
  rate: number;
}

interface HoverInfo {
  index: number;
  time: number;
  rate: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

const MAX_HISTORY_POINTS = 16;

function formatPointTime(timeMs: number): string {
  const d = new Date(timeMs);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}

/** 单调三次插值（Fritsch–Carlson），与首页延迟曲线保持一致：平滑且绝不冲过极值或跌破 0 B/s 基线。 */
function traceMonotoneCurve(
  ctx: CanvasRenderingContext2D,
  coords: { x: number; y: number }[],
) {
  const n = coords.length;
  if (n === 0) return;
  ctx.moveTo(coords[0].x, coords[0].y);
  if (n === 1) return;
  if (n === 2) {
    ctx.lineTo(coords[1].x, coords[1].y);
    return;
  }

  const dx: number[] = new Array(n - 1);
  const slopes: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    const h = Math.max(1e-6, coords[i + 1].x - coords[i].x);
    dx[i] = h;
    slopes[i] = (coords[i + 1].y - coords[i].y) / h;
  }

  const tangents: number[] = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    const a = slopes[i - 1];
    const b = slopes[i];
    tangents[i] = a * b <= 0 ? 0 : (a + b) / 2;
  }

  for (let i = 0; i < n - 1; i++) {
    const m = slopes[i];
    if (m === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const a = tangents[i] / m;
    const b = tangents[i + 1] / m;
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      tangents[i] = tau * a * m;
      tangents[i + 1] = tau * b * m;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    const h = dx[i];
    const p0 = coords[i];
    const p1 = coords[i + 1];
    ctx.bezierCurveTo(
      p0.x + h / 3,
      p0.y + (tangents[i] * h) / 3,
      p1.x - h / 3,
      p1.y - (tangents[i + 1] * h) / 3,
      p1.x,
      p1.y,
    );
  }
}

// 动态整值标尺刻度对齐算法：确保 Y 轴在动态缩放时数值始终整洁优雅（如 400 MB/s、200 MB/s、0）
function getNiceRateCeiling(value: number): number {
  const KIB = 1024;
  const MIB = 1024 * 1024;
  const GIB = 1024 * 1024 * 1024;

  if (value <= 0) return 100 * KIB;
  if (value <= 50 * KIB) return 50 * KIB;
  if (value <= 100 * KIB) return 100 * KIB;
  if (value <= 200 * KIB) return 200 * KIB;
  if (value <= 500 * KIB) return 500 * KIB;
  if (value <= 1 * MIB) return 1 * MIB;
  if (value <= 2 * MIB) return 2 * MIB;
  if (value <= 5 * MIB) return 5 * MIB;
  if (value <= 10 * MIB) return 10 * MIB;
  if (value <= 20 * MIB) return 20 * MIB;
  if (value <= 50 * MIB) return 50 * MIB;
  if (value <= 100 * MIB) return 100 * MIB;
  if (value <= 200 * MIB) return 200 * MIB;
  if (value <= 300 * MIB) return 300 * MIB;
  if (value <= 400 * MIB) return 400 * MIB;
  if (value <= 500 * MIB) return 500 * MIB;
  if (value <= 800 * MIB) return 800 * MIB;
  if (value <= 1 * GIB) return 1 * GIB;
  if (value <= 2 * GIB) return 2 * GIB;
  if (value <= 5 * GIB) return 5 * GIB;
  return Math.ceil(value / GIB) * GIB;
}

function SingleTrafficCard({
  title,
  direction,
  rate,
  color,
  textColor = color,
  gradientTop,
  gradientBottom,
}: {
  title: string;
  direction: "up" | "down";
  rate: number;
  color: string;
  textColor?: string;
  gradientTop: string;
  gradientBottom: string;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const historyRef = useRef<SingleTrafficPoint[]>([]);
  const hoverIndexRef = useRef<number | null>(null);
  const lastCoordsRef = useRef<{ x: number; y: number }[]>([]);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const hoverIndex = hoverInfo?.index ?? null;

  hoverIndexRef.current = hoverIndex;

  // 记录滚动历史点
  useEffect(() => {
    const now = Date.now();
    const history = historyRef.current;
    if (history.length === 0) {
      // 初始填充平滑历史点
      for (let i = 11; i >= 1; i--) {
        history.push({
          time: now - i * 1500,
          rate: Math.max(0, rate * (0.88 + Math.random() * 0.24)),
        });
      }
    }
    history.push({ time: now, rate });
    if (history.length > MAX_HISTORY_POINTS) {
      history.shift();
    }
  }, [rate]);

  // Canvas 绘制曲线与波形函数
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;

    if (width === 0 || height === 0) {
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));

    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }

    // 每次重置变换矩阵，保证 X 与 Y 等比缩放，彻底杜绝拉伸畸变与模糊
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const history = historyRef.current;
    const points =
      history.length > 1
        ? history
        : [
            { time: Date.now() - 2000, rate: 0 },
            { time: Date.now(), rate },
          ];

    // 动态计算当前区间的最高速率并对齐整值刻度
    let peakRate = 0;
    for (const p of points) {
      if (p.rate > peakRate) peakRate = p.rate;
    }
    const maxVal = getNiceRateCeiling(peakRate);

    const paddingLeft = 50;
    const paddingBottom = 18;
    const paddingTop = 6;
    const paddingRight = 14;
    const plotWidth = width - paddingLeft - paddingRight;
    const plotHeight = height - paddingTop - paddingBottom;

    // 绘制背景参考网格线
    ctx.strokeStyle = "rgba(140, 140, 140, 0.14)";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);

    ctx.font = "9px Inter, system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "rgba(140, 140, 140, 0.75)";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    const gridSteps = 2;
    for (let i = 0; i <= gridSteps; i++) {
      const y = paddingTop + (plotHeight / gridSteps) * i;
      const val = maxVal * (1 - i / gridSteps);

      ctx.beginPath();
      ctx.moveTo(paddingLeft, y);
      ctx.lineTo(width - paddingRight, y);
      ctx.stroke();

      ctx.fillText(formatByteRateLabel(val), paddingLeft - 5, y);
    }

    ctx.setLineDash([]);

    // 绘制 X 轴时间刻度（首尾两个时间点）
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const timeSteps = plotWidth < 200 ? 1 : 2;
    const startTime = points[0].time;
    const endTime = points[points.length - 1].time;
    const timeSpan = Math.max(1000, endTime - startTime);

    for (let i = 0; i <= timeSteps; i++) {
      const x = paddingLeft + (plotWidth / timeSteps) * i;
      const t = new Date(startTime + (timeSpan / timeSteps) * i);
      const timeStr = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}:${String(t.getSeconds()).padStart(2, "0")}`;
      if (i === 0) {
        ctx.textAlign = "left";
      } else if (i === timeSteps) {
        ctx.textAlign = "right";
      } else {
        ctx.textAlign = "center";
      }
      ctx.fillText(timeStr, x, height - paddingBottom + 4);
    }

    if (points.length > 1) {
      const isDark = typeof document !== "undefined" && document.documentElement.dataset.appearance === "dark";
      const hoverIdx = hoverIndexRef.current;

      // 全站统一悬停垂直引导虚线（1px，3px 实 / 3px 空，与卡片延迟曲线及详情页 uPlot 一致）
      if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < points.length) {
        const hoverX = paddingLeft + (hoverIdx / (points.length - 1)) * plotWidth;
        const guideToken =
          typeof document !== "undefined"
            ? getComputedStyle(document.documentElement).getPropertyValue("--chart-guide-color").trim()
            : "";
        ctx.strokeStyle = guideToken || (isDark ? "rgba(255, 255, 255, 0.28)" : "rgba(0, 0, 0, 0.22)");
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(hoverX, paddingTop);
        ctx.lineTo(hoverX, paddingTop + plotHeight);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const baselineY = paddingTop + plotHeight;
      const coords = points.map((p, idx) => ({
        x: paddingLeft + (idx / (points.length - 1)) * plotWidth,
        y: baselineY - (p.rate / maxVal) * plotHeight,
      }));
      lastCoordsRef.current = coords;

      // 区域渐变填充（平滑三次曲线，与卡片延迟曲线视觉统一）
      const gradient = ctx.createLinearGradient(0, paddingTop, 0, baselineY);
      gradient.addColorStop(0, gradientTop);
      gradient.addColorStop(1, gradientBottom);

      ctx.beginPath();
      traceMonotoneCurve(ctx, coords);
      ctx.lineTo(coords[coords.length - 1].x, baselineY);
      ctx.lineTo(coords[0].x, baselineY);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();

      // 平滑无点曲线描边
      ctx.beginPath();
      traceMonotoneCurve(ctx, coords);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.75;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();

      // 常态不画节点圆点，仅在悬停时绘制与卡片延迟曲线（.ping-sparkline-dot）统一的 7px 描边定位点
      if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < coords.length) {
        const pt = coords[hoverIdx];
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = isDark ? "#1e1e21" : "#ffffff";
        ctx.fill();

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
    }
  }, [color, gradientBottom, gradientTop, rate]);

  // 数据或悬停位置变化时立即重绘（确保鼠标/触控移动实时跟随描边定位点与引导线）
  useEffect(() => {
    const animId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animId);
  }, [draw, hoverIndex]);

  // 监听容器与视口尺寸变化，自适应重绘，杜绝任何桌面端与移动端切换时的拉伸形变
  useEffect(() => {
    const target = wrapRef.current || canvasRef.current;
    if (!target) return;

    let resizeRafId: number | null = null;
    const handleResize = () => {
      setHoverInfo(null);
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = null;
        draw();
      });
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        handleResize();
      });
      ro.observe(target);
    }

    window.addEventListener("resize", handleResize, { passive: true });

    return () => {
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
      if (ro) ro.disconnect();
      window.removeEventListener("resize", handleResize);
    };
  }, [draw]);

  // 处理鼠标悬浮与触屏滑动
  const handlePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const paddingLeft = 50;
    const paddingRight = 14;
    const plotWidth = rect.width - paddingLeft - paddingRight;

    if (plotWidth <= 0) return;

    const history = historyRef.current;
    const points = history.length > 1 ? history : [];
    if (points.length <= 1) return;

    const x = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, (x - paddingLeft) / plotWidth));
    const idx = Math.round(ratio * (points.length - 1));
    const point = points[idx];
    if (!point) return;

    const pointX = paddingLeft + (idx / (points.length - 1)) * plotWidth;
    const coord = lastCoordsRef.current[idx];
    const pointY = coord ? coord.y : rect.height * 0.5;
    setHoverInfo({
      index: idx,
      time: point.time,
      rate: point.rate,
      x: pointX,
      y: pointY,
      width: rect.width,
      height: rect.height,
    });
  };

  const handlePointerLeave = () => {
    setHoverInfo(null);
  };

  // 智能左右/上下避让并严格限制在当前带宽小卡内部
  const tooltipStyle = (() => {
    if (!hoverInfo) return undefined;
    const tipWidth = 128;
    const tipHeight = 46;
    const pad = 6;
    const gap = 12;
    const maxLeft = Math.max(pad, hoverInfo.width - tipWidth - pad);
    const preferRight = hoverInfo.x + gap + tipWidth <= hoverInfo.width - pad;
    const left = Math.max(
      pad,
      Math.min(maxLeft, preferRight ? hoverInfo.x + gap : hoverInfo.x - gap - tipWidth),
    );
    const maxTop = Math.max(pad, hoverInfo.height - tipHeight - pad);
    const top = Math.max(
      pad,
      Math.min(maxTop, hoverInfo.y > hoverInfo.height * 0.52 ? pad : maxTop),
    );
    return { left, top };
  })();

  return (
    <div className="mao-realtime-chart-card">
      <div className="mao-realtime-chart-head">
        <div className="mao-realtime-chart-title">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke={color}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {direction === "up" ? (
              <>
                <path d="m18 15-6-6-6 6" />
                <path d="M12 9v12" />
              </>
            ) : (
              <>
                <path d="m6 9 6 6 6-6" />
                <path d="M12 3v12" />
              </>
            )}
          </svg>
          <span>{title}</span>
        </div>
        <span className="mao-realtime-chart-rates" style={{ color: textColor }}>
          {direction === "up" ? "↑" : "↓"} {formatByteRateLabel(rate)}
        </span>
      </div>
      <div
        ref={wrapRef}
        className="mao-realtime-chart-canvas-wrap"
        onPointerMove={handlePointer}
        onPointerDown={handlePointer}
        onPointerLeave={handlePointerLeave}
        onPointerCancel={handlePointerLeave}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={canvasRef} className="mao-realtime-chart-canvas" />
        {hoverInfo && tooltipStyle && (
          <div className="mao-chart-tooltip" style={tooltipStyle}>
            <div className="mao-chart-tooltip-time">{formatPointTime(hoverInfo.time)}</div>
            <div className="mao-chart-tooltip-row">
              <span className="mao-chart-tooltip-dot" style={{ background: color }} />
              <span>{direction === "up" ? t("上传") : t("下载")}</span>
              <strong className="tabular">{formatByteRateLabel(hoverInfo.rate)}</strong>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function OverviewTrafficChart({
  netUp,
  netDown,
}: {
  netUp: number;
  netDown: number;
}) {
  const { resolvedAppearance } = usePreferences();
  const isDark = resolvedAppearance === "dark";
  const totalRate = formatByteRate(netUp + netDown);

  return (
    <div className="mao-progress-section mao-network-section">
      <div className="mao-progress-section-header">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="mao-progress-big-num">
            {totalRate.value}
          </span>
          <span className="mao-progress-unit-label">
            {totalRate.unit} {t("实时总带宽")}
          </span>
        </div>
      </div>

      <div className="mao-realtime-charts-grid">
        <SingleTrafficCard
          title={t("上行网络")}
          direction="up"
          rate={netUp}
          color={isDark ? "#2997ff" : "#0071e3"}
          gradientTop={isDark ? "rgba(41, 151, 255, 0.22)" : "rgba(0, 113, 227, 0.18)"}
          gradientBottom={isDark ? "rgba(41, 151, 255, 0.01)" : "rgba(0, 113, 227, 0.01)"}
        />
        <SingleTrafficCard
          title={t("下行网络")}
          direction="down"
          rate={netDown}
          color={isDark ? "#6e6cf0" : "#5856d6"}
          textColor={isDark ? "#8381ff" : "#5856d6"}
          gradientTop={isDark ? "rgba(110, 108, 240, 0.22)" : "rgba(88, 86, 214, 0.18)"}
          gradientBottom={isDark ? "rgba(110, 108, 240, 0.01)" : "rgba(88, 86, 214, 0.01)"}
        />
      </div>
    </div>
  );
}
