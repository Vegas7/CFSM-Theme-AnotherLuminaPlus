import { useCallback, useEffect, useRef, useState } from "react";
import { usePreferences } from "@/hooks/usePreferences";
import { formatByteRate, formatByteRateLabel } from "@/utils/format";
import { t } from "@/i18n";

interface SingleTrafficPoint {
  time: number;
  rate: number;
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

function computeMonotoneTangents(coords: { x: number; y: number }[]): {
  dx: number[];
  tangents: number[];
} {
  const n = coords.length;
  const dx: number[] = new Array(Math.max(0, n - 1));
  const slopes: number[] = new Array(Math.max(0, n - 1));
  for (let i = 0; i < n - 1; i++) {
    const h = Math.max(1e-6, coords[i + 1].x - coords[i].x);
    dx[i] = h;
    slopes[i] = (coords[i + 1].y - coords[i].y) / h;
  }

  const tangents: number[] = new Array(n);
  if (n === 0) return { dx, tangents };
  if (n === 1) {
    tangents[0] = 0;
    return { dx, tangents };
  }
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
  return { dx, tangents };
}

/** 单调三次插值（Fritsch–Carlson），与首页延迟曲线保持一致：平滑且绝不冲过极值或跌破 0 B/s 基线。 */
function traceMonotoneCurve(
  ctx: CanvasRenderingContext2D,
  coords: { x: number; y: number }[],
  dx: number[],
  tangents: number[],
) {
  const n = coords.length;
  if (n === 0) return;
  ctx.moveTo(coords[0].x, coords[0].y);
  if (n === 1) return;
  if (n === 2) {
    ctx.lineTo(coords[1].x, coords[1].y);
    return;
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

/** 在指定 X 处精确求解同一条 Fritsch–Carlson 三次曲线上的 Y、速率与时间，让悬停探针紧贴流动波形。 */
function evaluateMonotoneAtX(
  targetX: number,
  coords: { x: number; y: number }[],
  points: SingleTrafficPoint[],
  dx: number[],
  tangents: number[],
  baselineY: number,
  plotHeight: number,
  maxVal: number,
): { x: number; y: number; time: number; rate: number } | null {
  const n = coords.length;
  if (n < 2) return null;

  let seg = n - 2;
  if (targetX <= coords[0].x) {
    seg = 0;
  } else {
    for (let i = 0; i < n - 1; i++) {
      if (targetX <= coords[i + 1].x) {
        seg = i;
        break;
      }
    }
  }

  const p0 = coords[seg];
  const p1 = coords[seg + 1];
  const h = dx[seg] || Math.max(1e-6, p1.x - p0.x);
  const u = Math.max(0, Math.min(1, (targetX - p0.x) / h));
  const u2 = u * u;
  const u3 = u2 * u;

  const y =
    n === 2
      ? p0.y + (p1.y - p0.y) * u
      : (2 * u3 - 3 * u2 + 1) * p0.y +
        (u3 - 2 * u2 + u) * h * tangents[seg] +
        (-2 * u3 + 3 * u2) * p1.y +
        (u3 - u2) * h * tangents[seg + 1];

  const time = points[seg].time + (points[seg + 1].time - points[seg].time) * u;
  const rate = Math.max(0, ((baselineY - y) / Math.max(1, plotHeight)) * maxVal);
  return { x: p0.x + u * h, y, time, rate };
}

/** 秒表式高速滚动数字插值：纯 ref 驱动 DOM textContent，动画期间零 React 重渲染，到位即停。 */
function useAnimatedByteRate(
  targetRate: number,
  onRender: (value: number) => void,
  durationMs = 680,
) {
  const currentRef = useRef<number>(targetRate);
  const onRenderRef = useRef(onRender);
  onRenderRef.current = onRender;

  useEffect(() => {
    const startVal = currentRef.current;
    if (
      !Number.isFinite(targetRate) ||
      Math.abs(targetRate - startVal) < 0.5 ||
      prefersReducedMotion() ||
      (typeof document !== "undefined" && document.hidden)
    ) {
      currentRef.current = targetRate;
      onRenderRef.current(targetRate);
      return;
    }

    let rafId: number | null = null;
    const startTime = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      // ease-out cubic：起跳快如秒表跳动，末段顺滑落位
      const eased = 1 - Math.pow(1 - progress, 3);
      const val = startVal + (targetRate - startVal) * eased;
      currentRef.current = val;
      onRenderRef.current(val);

      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        currentRef.current = targetRate;
        onRenderRef.current(targetRate);
        rafId = null;
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [durationMs, targetRate]);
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
  const rateTextRef = useRef<HTMLSpanElement | null>(null);
  const initialRateLabelRef = useRef<string>(formatByteRateLabel(rate));
  const tooltipElRef = useRef<HTMLDivElement | null>(null);
  const tooltipTimeRef = useRef<HTMLDivElement | null>(null);
  const tooltipRateRef = useRef<HTMLElement | null>(null);
  const historyRef = useRef<SingleTrafficPoint[]>([]);
  const latestRateRef = useRef<number>(rate);
  const smoothedLiveRateRef = useRef<number>(rate);
  const displayMaxValRef = useRef<number>(getNiceRateCeiling(rate));
  const hoverPointerXRef = useRef<number | null>(null);
  const sizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 0,
    height: 0,
    dpr: 1,
  });
  const guideColorRef = useRef<string>(
    isDark ? "rgba(255, 255, 255, 0.28)" : "rgba(0, 0, 0, 0.22)",
  );
  const inViewRef = useRef<boolean>(true);
  const [hoverActive, setHoverActive] = useState(false);

  latestRateRef.current = rate;

  // 右上角上/下行实时速率秒表式快速滚动
  useAnimatedByteRate(rate, (animatedVal) => {
    if (rateTextRef.current) {
      rateTextRef.current.textContent = formatByteRateLabel(animatedVal);
    }
  });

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

      const now = Date.now();
      const history = historyRef.current;

      // 若速率长时间不变（如持续 0 B/s），补一个心跳采样点，保证波形继续平稳流淌
      if (history.length > 0) {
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
        const { dx, tangents } = computeMonotoneTangents(coords);

        const rawPointerX = hoverPointerXRef.current;
        const clampedPointerX =
          rawPointerX === null
            ? null
            : Math.max(paddingLeft, Math.min(paddingLeft + plotWidth, rawPointerX));
        const probe =
          clampedPointerX === null
            ? null
            : evaluateMonotoneAtX(
                clampedPointerX,
                coords,
                points,
                dx,
                tangents,
                baselineY,
                plotHeight,
                maxVal,
              );

        // 裁剪绘图区，让进出左右边缘的曲线平滑滑入滑出而不溢出到 Y 轴标签区
        ctx.save();
        ctx.beginPath();
        ctx.rect(paddingLeft, paddingTop - 6, plotWidth, plotHeight + 12);
        ctx.clip();

        // 全站统一悬停垂直引导虚线（1px，3px 实 / 3px 空，固定在光标 X 位置随波形实时读数）
        if (probe) {
          ctx.strokeStyle = guideColorRef.current;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(probe.x, paddingTop);
          ctx.lineTo(probe.x, baselineY);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // 区域渐变填充（Fritsch–Carlson 单调三次曲线）
        const gradient = ctx.createLinearGradient(0, paddingTop, 0, baselineY);
        gradient.addColorStop(0, gradientTop);
        gradient.addColorStop(1, gradientBottom);

        ctx.beginPath();
        traceMonotoneCurve(ctx, coords, dx, tangents);
        ctx.lineTo(coords[coords.length - 1].x, baselineY);
        ctx.lineTo(coords[0].x, baselineY);
        ctx.closePath();
        ctx.fillStyle = gradient;
        ctx.fill();

        // 平滑无点曲线描边
        ctx.beginPath();
        traceMonotoneCurve(ctx, coords, dx, tangents);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.75;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();

        ctx.restore();

        // 常态不画节点圆点，仅在悬停时绘制紧贴流动曲线的 7px 描边定位点，并实时刷新磨砂浮窗
        if (probe) {
          ctx.beginPath();
          ctx.arc(probe.x, probe.y, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = isDark ? "#1e1e21" : "#ffffff";
          ctx.fill();

          ctx.beginPath();
          ctx.arc(probe.x, probe.y, 3.5, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();

          const tipEl = tooltipElRef.current;
          if (tipEl) {
            const tipWidth = 128;
            const tipHeight = 46;
            const pad = 6;
            const gap = 12;
            const maxLeft = Math.max(pad, width - tipWidth - pad);
            const preferRight = probe.x + gap + tipWidth <= width - pad;
            const left = Math.max(
              pad,
              Math.min(maxLeft, preferRight ? probe.x + gap : probe.x - gap - tipWidth),
            );
            const maxTop = Math.max(pad, height - tipHeight - pad);
            const top = Math.max(pad, Math.min(maxTop, probe.y > height * 0.52 ? pad : maxTop));
            tipEl.style.left = `${left}px`;
            tipEl.style.top = `${top}px`;
          }
          if (tooltipTimeRef.current) {
            tooltipTimeRef.current.textContent = formatPointTime(probe.time);
          }
          if (tooltipRateRef.current) {
            tooltipRateRef.current.textContent = formatByteRateLabel(probe.rate);
          }
        }
      }
    },
    [color, gradientBottom, gradientTop, isDark, measureCanvas],
  );

  // 数据或悬停开关变化时立即重绘（零延迟显示/隐藏定位点）
  useEffect(() => {
    const animId = requestAnimationFrame(() => draw(FRAME_INTERVAL_MS));
    return () => cancelAnimationFrame(animId);
  }, [draw, hoverActive]);

  // 减少动态效果模式下关闭连续滚动循环，仅在新速率到达时重绘一帧
  useEffect(() => {
    if (!prefersReducedMotion()) return;
    const animId = requestAnimationFrame(() => draw(FRAME_INTERVAL_MS));
    return () => cancelAnimationFrame(animId);
  }, [draw, rate]);

  // 持续匀速滚动循环：30fps 节流，不可见 / 切后台 / 减少动态效果时自动停转（悬停不冻结）
  useEffect(() => {
    if (prefersReducedMotion()) return;

    let rafId: number | null = null;
    let lastDrawTime = 0;

    const tick = (ts: number) => {
      rafId = null;
      if (!inViewRef.current || document.hidden) {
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
      if (!inViewRef.current || document.hidden) return;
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
  }, [draw]);

  // 监听容器与视口尺寸变化，自适应重绘，杜绝任何桌面端与移动端切换时的拉伸形变
  useEffect(() => {
    const target = wrapRef.current || canvasRef.current;
    if (!target) return;

    measureCanvas();

    let resizeRafId: number | null = null;
    const handleResize = () => {
      hoverPointerXRef.current = null;
      setHoverActive(false);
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

  // 处理鼠标悬浮与触屏滑动（不冻结滚动，探针与浮窗跟随流动曲线实时读数）
  const handlePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    hoverPointerXRef.current = e.clientX - rect.left;
    if (!hoverActive) {
      setHoverActive(true);
    }
    draw(0);
  };

  const handlePointerLeave = () => {
    hoverPointerXRef.current = null;
    setHoverActive(false);
  };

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
        <span className="mao-realtime-chart-rates tabular" style={{ color: textColor }}>
          {direction === "up" ? "↑" : "↓"}{" "}
          <span ref={rateTextRef}>{initialRateLabelRef.current}</span>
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
        {hoverActive && (
          <div ref={tooltipElRef} className="mao-chart-tooltip">
            <div ref={tooltipTimeRef} className="mao-chart-tooltip-time" />
            <div className="mao-chart-tooltip-row">
              <span className="mao-chart-tooltip-dot" style={{ background: color }} />
              <span>{direction === "up" ? t("上传") : t("下载")}</span>
              <strong ref={tooltipRateRef} className="tabular" />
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
  const totalBytes = netUp + netDown;
  const initialTotalRef = useRef(formatByteRate(totalBytes));
  const totalValueRef = useRef<HTMLSpanElement | null>(null);
  const totalUnitRef = useRef<HTMLSpanElement | null>(null);

  useAnimatedByteRate(totalBytes, (animatedVal) => {
    const formatted = formatByteRate(animatedVal);
    if (totalValueRef.current) {
      totalValueRef.current.textContent = formatted.value;
    }
    if (totalUnitRef.current) {
      totalUnitRef.current.textContent = formatted.unit;
    }
  });

  return (
    <div className="mao-progress-section mao-network-section">
      <div className="mao-progress-section-header">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span ref={totalValueRef} className="mao-progress-big-num">
            {initialTotalRef.current.value}
          </span>
          <span className="mao-progress-unit-label">
            <span ref={totalUnitRef}>{initialTotalRef.current.unit}</span> {t("实时总带宽")}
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
