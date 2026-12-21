import { clamp, toHsl, toOklch } from "@/utils/hsl";
import { formatByteRate } from "@/utils/format";
import type {
  PingLatencyColorMode,
  PingLatencyColors,
  PingLatencyThresholds,
  PingLossColors,
  PingLossThresholds,
  TrafficSpectrumColors,
  TrafficSpectrumMode,
} from "@/types/cfsm";
import {
  DEFAULT_PING_LATENCY_COLORS,
  DEFAULT_PING_LATENCY_SMART_CEILING,
  DEFAULT_PING_LATENCY_THRESHOLDS,
  DEFAULT_PING_LOSS_COLORS,
  DEFAULT_PING_LOSS_THRESHOLDS,
  DEFAULT_TRAFFIC_SPECTRUM_COLORS,
} from "@/utils/themeSettings";

// 丢包使用连续 HSL 热力渐变；延迟使用下方独立的离散监控状态阶梯。
const HEAT_RAMP_SEGMENTS = [
  (t: number) => toHsl(145 - 18 * t, 62 + 8 * t, 48 + 3 * t),
  (t: number) => toHsl(127 - 47 * t, 70 + 6 * t, 51 + 1 * t),
  (t: number) => toHsl(80 - 30 * t, 76 + 6 * t, 52 + 1 * t),
  (t: number) => toHsl(50 - 20 * t, 82 + 4 * t, 53 - 1 * t),
  (t: number) => toHsl(30 - 24 * t, 86 - 2 * t, 52 - 8 * t),
];

// `bounds` 为前 4 段的上界(升序),`tailSpan` 是末段(最后上界往上)的归一化跨度。
function heatRamp(
  value: number,
  bounds: [number, number, number, number],
  tailSpan: number,
): string {
  const [b0, b1, b2, b3] = bounds;
  if (value <= b0) return HEAT_RAMP_SEGMENTS[0](clamp(value / b0, 0, 1));
  if (value <= b1) return HEAT_RAMP_SEGMENTS[1](clamp((value - b0) / (b1 - b0), 0, 1));
  if (value <= b2) return HEAT_RAMP_SEGMENTS[2](clamp((value - b1) / (b2 - b1), 0, 1));
  if (value <= b3) return HEAT_RAMP_SEGMENTS[3](clamp((value - b2) / (b3 - b2), 0, 1));
  return HEAT_RAMP_SEGMENTS[4](clamp((value - b3) / tailSpan, 0, 1));
}

export function resolveCustomLatencyColor(
  ms: number | null | undefined,
  thresholds?: PingLatencyThresholds,
  colors?: PingLatencyColors,
): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) {
    return "var(--text-tertiary)";
  }
  const t = thresholds ?? DEFAULT_PING_LATENCY_THRESHOLDS;
  const c = colors ?? DEFAULT_PING_LATENCY_COLORS;
  if (ms <= t.excellent) return c.excellent;
  if (ms <= t.good) return c.good;
  if (ms <= t.moderate) return c.moderate;
  if (ms <= t.elevated) return c.elevated;
  return c.critical;
}

/** 计算一组延迟样本的中位数作为节点自身常态基线（抗 1–3 根偶发毛刺干扰）。 */
export function computeLatencyBaseline(
  values: ReadonlyArray<number | null | undefined>,
): number | null {
  const valid: number[] = [];
  for (const v of values) {
    if (v != null && Number.isFinite(v) && v >= 0) valid.push(v);
  }
  if (valid.length === 0) return null;
  valid.sort((a, b) => a - b);
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
}

/** 方案 D 相对基线偏移分级：稳态节点（含美西/欧洲常态 140–190ms）保持平静，仅相对自身突发飙升或超过兜底上限标告警。 */
export function classifyRelativeLatency(
  ms: number,
  baselineMs: number | null | undefined,
  thresholds?: PingLatencyThresholds,
  smartCeilingMs?: number,
): "steady" | "warning" | "critical" {
  const t = thresholds ?? DEFAULT_PING_LATENCY_THRESHOLDS;
  const criticalCeiling =
    smartCeilingMs != null && Number.isFinite(smartCeilingMs) && smartCeilingMs > 0
      ? smartCeilingMs
      : Math.max(DEFAULT_PING_LATENCY_SMART_CEILING, t.elevated * 1.125);
  const base =
    baselineMs != null && Number.isFinite(baselineMs) && baselineMs > 0 ? baselineMs : ms;
  const ratio = ms / Math.max(20, base);
  const delta = ms - base;
  if (ms > criticalCeiling || (ratio > 2.4 && delta > 120)) return "critical";
  if (ratio > 1.55 && delta > 35) return "warning";
  return "steady";
}

/** 方案 D 延迟图形着色：稳态纯 Apple 蓝，仅突发偏移或超过兜底上限局部标琥珀/红。 */
export function resolveRelativeLatencyColor(
  ms: number | null | undefined,
  baselineMs: number | null | undefined,
  thresholds?: PingLatencyThresholds,
  colors?: PingLatencyColors,
  smartCeilingMs?: number,
): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) {
    return "var(--text-tertiary)";
  }
  const c = colors ?? DEFAULT_PING_LATENCY_COLORS;
  const severity = classifyRelativeLatency(ms, baselineMs, thresholds, smartCeilingMs);
  if (severity === "critical") return c.critical;
  if (severity === "warning") return c.moderate;
  return c.excellent;
}

/** 延迟数值读数色：智能模式稳态保持主色白/黑，仅相对突刺或超兜底上限告警；固定模式按毫秒阈值着色。 */
export function resolveLatencyValueColor(
  ms: number | null | undefined,
  thresholds?: PingLatencyThresholds,
  colors?: PingLatencyColors,
  baselineMs?: number | null,
  options?: { colorMode?: PingLatencyColorMode; smartCeilingMs?: number },
): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) {
    return "var(--text-tertiary)";
  }
  const c = colors ?? DEFAULT_PING_LATENCY_COLORS;
  if (options?.colorMode === "fixed") {
    const t = thresholds ?? DEFAULT_PING_LATENCY_THRESHOLDS;
    if (ms <= t.good) return "var(--text-primary)";
    if (ms <= t.moderate) return c.moderate;
    if (ms <= t.elevated) return c.elevated;
    return c.critical;
  }
  const severity = classifyRelativeLatency(ms, baselineMs, thresholds, options?.smartCeilingMs);
  if (severity === "critical") return c.critical;
  if (severity === "warning") return c.moderate;
  return "var(--text-primary)";
}

export function latencyHeatColor(ms: number | null | undefined): string {
  // 0ms 表示亚毫秒成功探测；仅无样本和负值回退中性色。
  if (ms == null || !Number.isFinite(ms) || ms < 0) {
    return "var(--text-tertiary)";
  }
  // 首页是状态巡检而非精密曲线：离散色阶保证 53ms 与 91ms 一眼可分，精确值由数字和 tooltip 承担。
  if (ms <= 60) return "var(--latency-excellent)";
  if (ms <= 100) return "var(--latency-good)";
  if (ms <= 160) return "var(--latency-moderate)";
  if (ms <= 200) return "var(--latency-elevated)";
  return "var(--latency-critical)";
}

// 流量使用率：0–50% 保持绿色，之后随配额耗尽转为琥珀和红色。
export function trafficUsageColor(fraction: number | null | undefined): string {
  if (fraction == null || !Number.isFinite(fraction) || fraction <= 0) {
    return "var(--status-success)";
  }

  const f = clamp(fraction, 0, 1);

  if (f <= 0.5) {
    const t = clamp(f / 0.5, 0, 1);
    return toHsl(150 - 6 * t, 58 + 4 * t, 46 + 2 * t);
  }

  if (f <= 0.78) {
    const t = clamp((f - 0.5) / 0.28, 0, 1);
    return toHsl(144 - 104 * t, 62 + 20 * t, 48 + 4 * t);
  }

  const t = clamp((f - 0.78) / 0.22, 0, 1);
  return toHsl(40 - 34 * t, 82 + 4 * t, 52 - 6 * t);
}

// 按条上绝对位置在 OKLCH 中插值；紧凑卡的 CSS 光谱镜像同一组色标。
const TRAFFIC_QUOTA_STOPS = [
  { pos: 0, l: 0.72, c: 0.16, h: 150 }, // 绿
  { pos: 0.1, l: 0.72, c: 0.16, h: 150 }, // 保持绿(短)
  { pos: 0.28, l: 0.8, c: 0.18, h: 128 }, // 黄绿
  { pos: 0.44, l: 0.86, c: 0.18, h: 110 }, // 黄(亮度峰值)
  { pos: 0.58, l: 0.8, c: 0.18, h: 85 }, // 琥珀黄
  { pos: 0.72, l: 0.72, c: 0.19, h: 62 }, // 橙
  { pos: 0.86, l: 0.65, c: 0.21, h: 40 }, // 红橙
  { pos: 1, l: 0.6, c: 0.22, h: 27 }, // 红
];

export function trafficQuotaSegmentColor(pos: number): string {
  const p = clamp(pos, 0, 1);
  for (let i = 0; i < TRAFFIC_QUOTA_STOPS.length - 1; i++) {
    const a = TRAFFIC_QUOTA_STOPS[i];
    const b = TRAFFIC_QUOTA_STOPS[i + 1];
    if (p >= a.pos && p <= b.pos) {
      const t = b.pos === a.pos ? 0 : (p - a.pos) / (b.pos - a.pos);
      return toOklch(a.l + (b.l - a.l) * t, a.c + (b.c - a.c) * t, a.h + (b.h - a.h) * t);
    }
  }
  return toOklch(0.6, 0.22, 27);
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return [0, 0, 0];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function interpolateHex(hexA: string, hexB: string, t: number): string {
  const factor = clamp(t, 0, 1);
  const [r1, g1, b1] = parseHexColor(hexA);
  const [r2, g2, b2] = parseHexColor(hexB);
  const r = Math.round(r1 + (r2 - r1) * factor);
  const g = Math.round(g1 + (g2 - g1) * factor);
  const b = Math.round(b1 + (b2 - b1) * factor);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

export function resolveTrafficSegmentColor(
  pos: number,
  colors?: TrafficSpectrumColors,
): string {
  const p = clamp(pos, 0, 1);
  if (!colors) {
    return trafficQuotaSegmentColor(p);
  }
  const { start, mid, high, end } = colors;
  if (p <= 0.15) return start;
  if (p <= 0.50) {
    const t = (p - 0.15) / 0.35;
    return interpolateHex(start, mid, t);
  }
  if (p <= 0.80) {
    const t = (p - 0.50) / 0.30;
    return interpolateHex(mid, high, t);
  }
  const t = (p - 0.80) / 0.20;
  return interpolateHex(high, end, t);
}

export function buildTrafficHeatSpectrum(colors?: TrafficSpectrumColors): string {
  const c = colors ?? DEFAULT_TRAFFIC_SPECTRUM_COLORS;
  return `linear-gradient(to right, ${c.start} 0%, ${c.start} 15%, ${c.mid} 50%, ${c.high} 80%, ${c.end} 100%)`;
}

export const TRAFFIC_QUOTA_SEGMENTS = 18;

export function buildTrafficQuotaSegmentColors(colors?: TrafficSpectrumColors): string[] {
  return Array.from({ length: TRAFFIC_QUOTA_SEGMENTS }, (_, i) =>
    resolveTrafficSegmentColor((i + 0.5) / TRAFFIC_QUOTA_SEGMENTS, colors),
  );
}

export function trafficQuotaLitCount(
  fraction: number,
  segments: number = TRAFFIC_QUOTA_SEGMENTS,
): number {
  let count = 0;
  for (let i = 0; i < segments; i++) {
    if ((i + 0.5) / segments <= fraction) count += 1;
    else break;
  }
  if (count === 0 && fraction > 0) return -1;
  return count;
}

// 速率按 B/KB/MB/GB 四档着色，TB/PB 沿用最高档。
const SPEED_RATE_COLOR: Record<string, string> = {
  "B/s": "var(--speed-idle)",
  "KB/s": "var(--speed-low)",
  "MB/s": "var(--speed-high)",
  "GB/s": "var(--speed-max)",
  "TB/s": "var(--speed-max)",
  "PB/s": "var(--speed-max)",
};

export function speedRateColor(unit: string): string {
  return SPEED_RATE_COLOR[unit] ?? "var(--text-tertiary)";
}

export function speedRateColorFromBytes(bytesPerSec: number): string {
  return speedRateColor(formatByteRate(bytesPerSec).unit);
}

/**
 * 方案 B 实时速率数字色：空闲（0 B/s）淡灰、常规活跃纯白/纯黑主色，仅 MB/s 以上突发亮暖橙/红。
 */
export function speedRateValueColor(unit: string, bytesPerSec?: number): string {
  if (bytesPerSec != null && (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0)) {
    return "var(--text-tertiary)";
  }
  switch (unit) {
    case "MB/s":
      return "var(--speed-high)";
    case "GB/s":
    case "TB/s":
    case "PB/s":
      return "var(--speed-max)";
    case "B/s":
      return bytesPerSec != null && bytesPerSec > 0 ? "var(--text-primary)" : "var(--text-tertiary)";
    case "KB/s":
      return "var(--text-primary)";
    default:
      return "var(--text-tertiary)";
  }
}

export function resolveCustomLossColor(
  pct: number | null | undefined,
  thresholds?: PingLossThresholds,
  colors?: PingLossColors,
): string {
  if (pct == null || !Number.isFinite(pct) || pct < 0) {
    return "var(--text-tertiary)";
  }
  const t = thresholds ?? DEFAULT_PING_LOSS_THRESHOLDS;
  const c = colors ?? DEFAULT_PING_LOSS_COLORS;
  if (pct === 0) return c.zero;
  if (pct <= t.low) return c.low;
  if (pct <= t.medium) return c.medium;
  return c.high;
}

/** 方案 3 丢包数值读数色：0% 常态保持主色白/黑，出现丢包时立即跳出语义橙/红。 */
export function resolveLossValueColor(
  pct: number | null | undefined,
  thresholds?: PingLossThresholds,
  colors?: PingLossColors,
): string {
  if (pct == null || !Number.isFinite(pct) || pct < 0) {
    return "var(--text-tertiary)";
  }
  if (pct === 0) return "var(--text-primary)";
  return resolveCustomLossColor(pct, thresholds, colors);
}

export function lossHeatColor(pct: number | null | undefined): string {
  if (pct == null || !Number.isFinite(pct) || pct < 0) {
    return "var(--text-tertiary)";
  }
  return heatRamp(pct, [1, 3, 5, 10], 20);
}

/** 档位 1 阈值着色：<80% 保持指标常规色（默认柔蓝）、80–89% Apple 橙、>=90% Apple 红。 */
export function resolveThresholdColor(
  fraction: number,
  normalColor: string = "var(--progress-cpu)",
): string {
  const f = Number.isFinite(fraction) ? fraction : 0;
  if (f >= 0.9) return "var(--status-error)";
  if (f >= 0.8) return "var(--status-warning)";
  return normalColor;
}

/** 指标进度条着色：站长显式覆盖过则尊重自定义色，否则常态使用 iOS 柔四色，高载按 80%/90% 阈值转橙/红。 */
export function resolveMetricPaint(
  cssVar: string,
  fraction: number,
  hasOverride: boolean,
): string {
  if (hasOverride) return `var(${cssVar})`;
  return resolveThresholdColor(fraction, `var(${cssVar})`);
}

/** 月流量配额条着色：apple 模式按已用占比单色阈值填充，spectrum 模式走 18 段色谱。 */
export function resolveTrafficQuotaColor(
  fraction: number,
  mode: TrafficSpectrumMode,
  spectrumColors?: TrafficSpectrumColors,
): { kind: "solid"; color: string } | { kind: "spectrum"; colors: string[] } {
  if (mode === "spectrum") {
    return {
      kind: "spectrum",
      colors: buildTrafficQuotaSegmentColors(spectrumColors),
    };
  }
  return {
    kind: "solid",
    color: resolveThresholdColor(fraction),
  };
}
