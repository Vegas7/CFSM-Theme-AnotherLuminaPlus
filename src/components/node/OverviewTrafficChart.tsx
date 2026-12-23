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

const WINDOW_MS = 24_000;
const HISTORY_RETENTION_MS = WINDOW_MS + 6_000;
const SCROLL_LAG_MS = 1_100;
const HEARTBEAT_SAMPLE_MS = 1_500;
const FRAME_INTERVAL_MS = 32; // ~30fps：在 24s 视窗下约 0.44px/帧，兼顾丝滑与低功耗（避免 120Hz 屏空转）

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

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
  isDark,
}: {
  title: string;
  direction: "up" | "down";
  rate: number;
  color: string;
  textColor?: string;
  gradientTop: string;
  gradientBottom: string;
  isDark: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const historyRef = useRef<SingleTrafficPoint[]>([]);
  const latestRateRef = useRef<number>(rate);
  const smoothedLiveRateRef = useRef<number>(rate);
  const displayMaxValRef = useRef<number>(getNiceRateCeiling(rate));
  const hoverIndexRef = useRef<number | null>(null);
  const frozenNowRef = useRef<number | null>(null);
  const visiblePointsRef = useRef<SingleTrafficPoint[]>([]);
  const lastCoordsRef = useRef<{ x: number; y: number }[]>([]);
  const sizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 0,
    height: 0,
    dpr: 1,
  });
  const guideColorRef = useRef<string>(
    isDark ? "rgba(255, 255, 255, 0.28)" : "rgba(0, 0, 0, 0.22)",
  );
  const inViewRef = useRef<boolean>(true);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const hoverIndex = hoverInfo?.index ?? null;

  hoverIndexRef.current = hoverIndex;
  latestRateRef.current = rate;

  // 主题变化时缓存引导线颜色，避免在动画帧里反复触发 getComputedStyle
  useEffect(() => {
    const token =
      typeof document !== "undefined"
        ? getComputedStyle(document.documentElement).getPropertyValue("--chart-guide-color").trim()
        : "";
    guideColorRef.current =
      token || (isDark ? "rgba(255, 255, 255, 0.28)" : "rgba(0, 0, 0, 0.22)");
  }, [isDark]);

  // 记录真实采样点，并按时间窗裁剪历史缓存
  useEffect(() => {
    const now = Date.now();
    const history = historyRef.current;
    if (history.length === 0) {
      const seedCount = Math.ceil(WINDOW_MS / HEARTBEAT_SAMPLE_MS) + 2;
      for (let i = seedCount; i >= 1; i--) {
        history.push({
          time: now - i * HEARTBEAT_SAMPLE_MS,
          rate: Math.max(0, rate * (0.88 + Math.random() * 0.24)),
        });
      }
      smoothedLiveRateRef.current = rate;
      displayMaxValRef.current = getNiceRateCeiling(rate);
    }
    const last = history[history.length - 1];
    if (!last || now - last.time >= 120) {
      history.push({ time: now, rate });
    } else {
      last.rate = rate;
    }
    const cutoff = now - HISTORY_RETENTION_MS;
    while (history.length > 2 && history[1].time < cutoff) {
      history.shift();
    }
  }, [rate]);

  const measureCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    sizeRef.current = { width: rect.width, height: rect.height, dpr };
  }, []);

  // Canvas 连续平滑滚动绘制（纯 ref 驱动，零 React 重渲染与零布局回流）
  const draw = useCallback(
    (dtMs = FRAME_INTERVAL_MS) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      if (sizeRef.current.width === 0 || sizeRef.current.height === 0) {
        measureCanvas();
      }
      const { width, height, dpr } = sizeRef.current;
      if (width === 0 || height === 0) return;

      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const now = frozenNowRef.current ?? Date.now();
      const history = historyRef.current;

      // 若速率长时间不变（如持续 0 B/s），补一个心跳采样点，保证波形继续平稳流淌
      if (frozenNowRef.current === null && history.length > 0) {
        const last = history[history.length - 1];
        if (now - last.time >= HEARTBEAT_SAMPLE_MS) {
          history.push({ time: now, rate: latestRateRef.current });
          const cutoff = now - HISTORY_RETENTION_MS;
          while (history.length > 2 && history[1].time < cutoff) {
            history.shift();
          }
        }
      }

      // 实时末端速率轻微指数平滑，避免新采样到达瞬间右缘跳变
      const alphaRate = 1 - Math.exp(-Math.max(1, dtMs) / 220);
      smoothedLiveRateRef.current +=
        (latestRateRef.current - smoothedLiveRateRef.current) * alphaRate;

      const windowEnd = now - SCROLL_LAG_MS;
      const windowStart = windowEnd - WINDOW_MS;

      const points: SingleTrafficPoint[] =
        history.length > 1
          ? history.slice()
          : [
              { time: windowStart, rate: 0 },
              { time: windowEnd, rate: latestRateRef.current },
            ];

      // 若最新采样时间还未超过视窗右缘，追加一个跟随时间推进的实时端点，确保右侧无缝衔接
      const tail = points[points.length - 1];
      if (tail && tail.time < windowEnd) {
        points.push({ time: windowEnd, rate: smoothedLiveRateRef.current });
      }

      // 仅基于当前可见时间窗计算 Y 轴整值天花板，并对缩放比例做柔和阻尼过渡
      let peakRate = 0;
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        if (p.time >= windowStart - HEARTBEAT_SAMPLE_MS && p.time <= windowEnd + HEARTBEAT_SAMPLE_MS) {
          if (p.rate > peakRate) peakRate = p.rate;
        }
      }
      const targetMaxVal = getNiceRateCeiling(peakRate);
      if (prefersReducedMotion()) {
        displayMaxValRef.current = targetMaxVal;
      } else {
        const alphaScale = 1 - Math.exp(-Math.max(1, dtMs) / 180);
        const nextMax =
          displayMaxValRef.current + (targetMaxVal - displayMaxValRef.current) * alphaScale;
        displayMaxValRef.current =
          Math.abs(targetMaxVal - nextMax) / Math.max(1, targetMaxVal) < 0.002
            ? targetMaxVal
            : nextMax;
      }
      const maxVal = Math.max(1, displayMaxValRef.current);

      const paddingLeft = 50;
      const paddingBottom = 18;
      const paddingTop = 6;
      const paddingRight = 14;
      const plotWidth = width - paddingLeft - paddingRight;
      const plotHeight = height - paddingTop - paddingBottom;
      if (plotWidth <= 0 || plotHeight <= 0) return;

      // 背景参考网格线（刻度标签始终显示整洁目标值）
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
        const val = targetMaxVal * (1 - i / gridSteps);

        ctx.beginPath();
        ctx.moveTo(paddingLeft, y);
        ctx.lineTo(width - paddingRight, y);
        ctx.stroke();

        ctx.fillText(formatByteRateLabel(val), paddingLeft - 5, y);
      }

      ctx.setLineDash([]);

      // X 轴时间刻度（随窗口平滑推进）
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const timeSteps = plotWidth < 200 ? 1 : 2;
      for (let i = 0; i <= timeSteps; i++) {
        const x = paddingLeft + (plotWidth / timeSteps) * i;
        const t = new Date(windowStart + (WINDOW_MS / timeSteps) * i);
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
        const baselineY = paddingTop + plotHeight;
        const coords = points.map((p) => ({
          x: paddingLeft + ((p.time - windowStart) / WINDOW_MS) * plotWidth,
          y: baselineY - Math.min(1, Math.max(0, p.rate / maxVal)) * plotHeight,
        }));

        // 记录当前视窗内的有效点供悬停吸附使用
        const visiblePts: SingleTrafficPoint[] = [];
        const visibleCoords: { x: number; y: number }[] = [];
        for (let i = 0; i < points.length; i++) {
          const cx = coords[i].x;
          if (cx >= paddingLeft - 2 && cx <= paddingLeft + plotWidth + 2) {
            visiblePts.push(points[i]);
            visibleCoords.push(coords[i]);
          }
        }
        visiblePointsRef.current = visiblePts;
        lastCoordsRef.current = visibleCoords;

        const hoverIdx = hoverIndexRef.current;

        // 裁剪绘图区，让进出左右边缘的曲线平滑滑入滑出而不溢出到 Y 轴标签区
        ctx.save();
        ctx.beginPath();
        ctx.rect(paddingLeft, paddingTop - 6, plotWidth, plotHeight + 12);
        ctx.clip();

        // 全站统一悬停垂直引导虚线（1px，3px 实 / 3px 空，与卡片延迟曲线及详情页 uPlot 一致）
        if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < visibleCoords.length) {
          const hoverX = visibleCoords[hoverIdx].x;
          ctx.strokeStyle = guideColorRef.current;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(hoverX, paddingTop);
          ctx.lineTo(hoverX, baselineY);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // 区域渐变填充（Fritsch–Carlson 单调三次曲线）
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

        ctx.restore();

        // 常态不画节点圆点，仅在悬停时绘制与卡片延迟曲线统一的 7px 描边定位点
        if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < visibleCoords.length) {
          const pt = visibleCoords[hoverIdx];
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
    },
    [color, gradientBottom, gradientTop, isDark, measureCanvas],
  );

  // 数据或悬停位置变化时立即重绘（兼容减少动态效果与悬停冻结态的即时响应）
  useEffect(() => {
    const animId = requestAnimationFrame(() => draw(FRAME_INTERVAL_MS));
    return () => cancelAnimationFrame(animId);
  }, [draw, hoverIndex]);

  // 减少动态效果模式下关闭连续滚动循环，仅在新速率到达时重绘一帧
  useEffect(() => {
    if (!prefersReducedMotion()) return;
    const animId = requestAnimationFrame(() => draw(FRAME_INTERVAL_MS));
    return () => cancelAnimationFrame(animId);
  }, [draw, rate]);

  // 持续匀速滚动循环：30fps 节流，不可见 / 切后台 / 悬停 / 减少动态效果时自动停转零耗电
  useEffect(() => {
    if (prefersReducedMotion()) return;

    let rafId: number | null = null;
    let lastDrawTime = 0;

    const tick = (ts: number) => {
      rafId = null;
      if (!inViewRef.current || document.hidden || frozenNowRef.current !== null) {
        return;
      }
      const elapsed = lastDrawTime === 0 ? FRAME_INTERVAL_MS : ts - lastDrawTime;
      if (elapsed >= FRAME_INTERVAL_MS) {
        lastDrawTime = ts;
        draw(Math.min(elapsed, 200));
      }
      rafId = requestAnimationFrame(tick);
    };

    const start = () => {
      if (rafId !== null) return;
      if (!inViewRef.current || document.hidden || frozenNowRef.current !== null) return;
      lastDrawTime = 0;
      rafId = requestAnimationFrame(tick);
    };

    const stop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        start();
      }
    };

    let io: IntersectionObserver | null = null;
    const target = wrapRef.current || canvasRef.current;
    if (target && typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          inViewRef.current = entries.some((entry) => entry.isIntersecting);
          if (inViewRef.current) {
            start();
          } else {
            stop();
          }
        },
        { threshold: 0.01 },
      );
      io.observe(target);
    }

    document.addEventListener("visibilitychange", handleVisibility);
    start();

    return () => {
      stop();
      document.removeEventListener("visibilitychange", handleVisibility);
      io?.disconnect();
    };
  }, [draw, hoverIndex]);

  // 监听容器与视口尺寸变化，自适应重绘，杜绝任何桌面端与移动端切换时的拉伸形变
  useEffect(() => {
    const target = wrapRef.current || canvasRef.current;
    if (!target) return;

    measureCanvas();

    let resizeRafId: number | null = null;
    const handleResize = () => {
      frozenNowRef.current = null;
      setHoverInfo(null);
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = null;
        measureCanvas();
        draw(FRAME_INTERVAL_MS);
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
  }, [draw, measureCanvas]);

  // 处理鼠标悬浮与触屏滑动（悬停时冻结滚动，方便稳定读数；离开即无缝恢复）
  const handlePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (frozenNowRef.current === null) {
      frozenNowRef.current = Date.now();
    }
    const rect = canvas.getBoundingClientRect();
    const paddingLeft = 50;
    const paddingRight = 14;
    const plotWidth = rect.width - paddingLeft - paddingRight;
    if (plotWidth <= 0) return;

    const points = visiblePointsRef.current;
    const coords = lastCoordsRef.current;
    if (points.length === 0 || coords.length === 0) return;

    const x = e.clientX - rect.left;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < coords.length; i++) {
      const dist = Math.abs(coords[i].x - x);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }

    const point = points[bestIdx];
    const coord = coords[bestIdx];
    if (!point || !coord) return;

    setHoverInfo({
      index: bestIdx,
      time: point.time,
      rate: point.rate,
      x: coord.x,
      y: coord.y,
      width: rect.width,
      height: rect.height,
    });
  };

  const handlePointerLeave = () => {
    frozenNowRef.current = null;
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
          isDark={isDark}
        />
        <SingleTrafficCard
          title={t("下行网络")}
          direction="down"
          rate={netDown}
          color={isDark ? "#6e6cf0" : "#5856d6"}
          textColor={isDark ? "#8381ff" : "#5856d6"}
          gradientTop={isDark ? "rgba(110, 108, 240, 0.22)" : "rgba(88, 86, 214, 0.18)"}
          gradientBottom={isDark ? "rgba(110, 108, 240, 0.01)" : "rgba(88, 86, 214, 0.01)"}
          isDark={isDark}
        />
      </div>
    </div>
  );
}
