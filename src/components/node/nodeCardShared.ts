// 大卡与紧凑卡共享的格式化和命中逻辑。

import { formatUptimeDays, trimFixed } from "@/utils/format";
import { latencyHeatColor, lossHeatColor, resolveMetricPaint } from "@/utils/metricTone";
import type { MetricColorKey } from "@/hooks/useMetricColors";
import type { PingOverviewBucket } from "@/types/cfsm";
import { t } from "@/i18n";

export interface NodeVitalPaint {
  fraction: number;
  paint: string;
  alertValueColor?: string;
}

export interface NodeVitalsPaint {
  cpu: NodeVitalPaint;
  memory: NodeVitalPaint;
  disk: NodeVitalPaint;
  load: NodeVitalPaint;
}

function buildVitalPaint(
  token: string,
  fraction: number,
  hasOverride: boolean,
): NodeVitalPaint {
  const paint = resolveMetricPaint(token, fraction, hasOverride);
  return {
    fraction,
    paint,
    alertValueColor: !hasOverride && fraction >= 0.8 ? paint : undefined,
  };
}

/**
 * 四项核心资源（CPU / 内存 / 磁盘 / 负载）的进度比例、条色与高占用告警字色。
 * 大卡、紧凑卡、迷你卡、列表视图共用同一口径，避免各视图颜色漂移。
 */
export function buildNodeVitals(
  node: { cpuPct: number; ramPct: number; diskPct: number },
  loadFraction: number,
  overriddenColors: ReadonlySet<MetricColorKey>,
): NodeVitalsPaint {
  return {
    cpu: buildVitalPaint("--progress-cpu", node.cpuPct / 100, overriddenColors.has("cpu")),
    memory: buildVitalPaint("--progress-memory", node.ramPct / 100, overriddenColors.has("memory")),
    disk: buildVitalPaint("--progress-disk", node.diskPct / 100, overriddenColors.has("disk")),
    load: buildVitalPaint("--progress-load", loadFraction, overriddenColors.has("load")),
  };
}

/** 卡片标签行的完整 tag 列表 tooltip(几种卡片布局共用同一文案)。 */
export function joinTagTitle(tags: { label: string }[]) {
  return tags.map((tag) => tag.label).join(" / ");
}

/** ≥10% 取整，否则保留一位小数。 */
export function formatCompactPercent(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "0%";
  if (value >= 10) return `${Math.round(value)}%`;
  return `${trimFixed(value, 1)}%`;
}

const COMPACT_EXPIRE_MARKER = "\0";

/** 把到期文案拆分成前缀/主数值/单位后缀（中文 "余 " + "27" + "天"，英文 "27" + "d left"）。 */
export function formatCompactExpireParts({
  value,
  unit,
}: {
  value: string;
  unit: string;
}): { prefix?: string; value: string; unit?: string } {
  if (value === "—") return { value: t("永久") };
  if (!unit) return { value };
  const template = t("余 {value}", { value: COMPACT_EXPIRE_MARKER });
  const [rawPrefix = "", rawSuffix = ""] = template.split(COMPACT_EXPIRE_MARKER);
  return {
    prefix: rawPrefix || undefined,
    value,
    unit: `${unit}${rawSuffix}`,
  };
}

import { normalizeBillingCycle } from "@/utils/billing";

/** 格式化紧凑卡片隐藏价格时的精简账单周期（如 年付 / 月付，2~3个字符避免超宽截断）。 */
export function formatCompactBillingCycle(
  billingCycle: string | number | null | undefined,
  price?: number | null,
): string {
  if (price === -1 || price === 0) return t("免费");
  const cycle = normalizeBillingCycle(billingCycle);
  switch (cycle.kind) {
    case "lifetime":
      return t("永久");
    case "month":
      return t("月付");
    case "quarter":
      return t("季付");
    case "halfYear":
      return t("半年付");
    case "year":
      return (cycle.years ?? 1) === 1 ? t("年付") : t("{n}年付", { n: cycle.years ?? 1 });
    case "days":
      return t("{n}天", { n: cycle.days ?? 0 });
    default:
      return t("年付");
  }
}

/** 拆分成前缀标签 + 数值 + 单位，方便标签与单位用中性灰、数值用高对比主色。 */
export function formatCompactUptimeParts(
  seconds: number,
): { label: string; value: string; unit: string; full: string } | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const uptime = formatUptimeDays(seconds);
  const combined = `${uptime.value}${uptime.unit}`;
  const label = t("在线：");
  return {
    label,
    value: uptime.value,
    unit: uptime.unit,
    full: t("在线：{value}", { value: combined }),
  };
}

/** 区分已绑定但无样本与未配置 Ping。 */
export function pingEmptyLabels(
  hasHomepagePingBinding: boolean,
  pingLoading = false,
  pingError = false,
): { title: string; text: string } {
  if (hasHomepagePingBinding && pingLoading) {
    return { title: t("正在加载首页 Ping"), text: t("加载中") };
  }
  if (hasHomepagePingBinding && pingError) {
    return { title: t("首页 Ping 加载失败"), text: t("加载失败") };
  }
  return hasHomepagePingBinding
    ? { title: t("暂无有效样本"), text: t("无样本") }
    : { title: t("未配置首页 Ping"), text: t("未配置") };
}

/** 生成“Debian 12”这类简短系统标签。 */
export function formatOsLabel(osName: string, rawOs?: string | null): string {
  if (!rawOs) return osName;
  const match = rawOs.match(/\d+(?:\.\d+)?/);
  return match ? `${osName} ${match[0]}` : osName;
}

/** 卡片右上角 OS 药丸简短名：将 "Alpine Linux" / "Arch Linux" 收敛为 "Alpine" / "Arch"，"Linux" 保持不变。 */
export function shortOsPillLabel(osName: string): string {
  const trimmed = osName.trim();
  if (!trimmed || /^unknown$/i.test(trimmed)) return "";
  const stripped = trimmed.replace(/\s+linux$/i, "").trim();
  return stripped || trimmed;
}

/**
 * 节点卡片头部系统图标的 title 和 aria-label。
 *
 * 图标本身不再是链接（整块头部都能点进详情），但悬停提示照旧写「点击查看详情」，
 * 点它确实会跳 —— 点击冒泡到头部。列表视图整行是链接，同样适用。
 */
export function nodeDetailLinkLabels(name: string, osName: string) {
  return {
    title: t("{os} · 点击查看详情", { os: osName }),
    ariaLabel: t("{name}，系统 {os}", { name, os: osName }),
  };
}

/** 极小但非零流量只显示一段内的细提示，避免夸大用量。 */
export const TRAFFIC_SLIVER_RATIO = 0.1;

// LatencyBars(延迟)和 QualityBars(丢包)共享的柱状条几何/命中检测。两者都渲染
// 定数量的 canvas 柱子行,所以 slot 计算和柱宽/间距必须保持一致。

/** 指针 offset 落在哪个 slot(0..count-1),没有柱子时返回 null。 */
export function getBarSlot(offsetX: number, width: number, count: number): number | null {
  if (count === 0 || width <= 0) return null;
  const slotWidth = width / count;
  return Math.max(0, Math.min(count - 1, Math.floor(offsetX / slotWidth)));
}

/** 跨 `width` px、含 `count` 根柱子的条形,每根柱宽和柱间间距。 */
export function getBarGeometry(width: number, count: number): { gap: number; barWidth: number } {
  const gap = count > 48 ? 1 : 2;
  const barWidth = Math.max(1, (width - gap * (count - 1)) / Math.max(1, count));
  return { gap, barWidth };
}

// 延迟/丢包柱的统一取值模型:激活判定/柱高/颜色/透明度只在这一处定义,canvas(大卡/列表)、
// DOM(紧凑卡)、SVG(迷你卡)三种渲染层各自消费,避免规则漂移。基准取大卡规则:
// 延迟与丢包都使用固定高度，严重度只由绝对值颜色表达，便于跨节点比较。
export interface HealthBarSlotModel {
  active: boolean;
  /** 柱高占比(0-1)。 */
  heightFraction: number;
  /** CSS 颜色;canvas 侧需再经 safeCanvasColor 解析。 */
  color: string;
  alpha: number;
}

/** DOM、SVG 与 Canvas 统一采用 1.55 倍抬高和 54% 背景透明度。 */
export function healthBarInteractionModel(
  slot: HealthBarSlotModel,
  isHovered: boolean,
  hoverProgress: number,
) {
  const progress = Math.max(0, Math.min(1, hoverProgress));
  if (isHovered) {
    return {
      heightFraction: Math.min(1, slot.heightFraction * (1 + 0.55 * progress)),
      alpha: slot.alpha + (1 - slot.alpha) * progress,
    };
  }
  return {
    heightFraction: slot.heightFraction,
    alpha: slot.alpha * (1 - 0.46 * progress),
  };
}


import type {
  PingLatencyColors,
  PingLatencyThresholds,
  PingLossColors,
  PingLossThresholds,
} from "@/types/cfsm";
import {
  classifyRelativeLatency,
  resolveCustomLatencyColor,
  resolveCustomLossColor,
  resolveRelativeLatencyColor,
} from "@/utils/metricTone";

export interface HealthBarOptions {
  latencyThresholds?: PingLatencyThresholds;
  latencyColors?: PingLatencyColors;
  lossThresholds?: PingLossThresholds;
  lossColors?: PingLossColors;
  /** 方案 D 相对基线中位数（ms）；未提供且未强制 absoluteColor 时按单值兜底上限判断。 */
  baselineLatencyMs?: number | null;
  /** 方案 D 严重告警兜底上限（ms），默认 225ms。 */
  smartCeilingMs?: number;
  /** 设置页色阶预览或固定毫秒模式使用绝对阈值配色。 */
  absoluteColor?: boolean;
}

const HEALTH_OFFLINE_BAR_HEIGHT = 0.96;
const HEALTH_LOSS_ZERO_BAR_HEIGHT = 0.26;
const HEALTH_INACTIVE_BAR_HEIGHT = 0.2;

/** 方案 3（iOS 电池风格起伏柱）：延迟越高柱子越高，常态低矮轻盈、突刺一目了然。 */
function latencyWaveHeight(ms: number, thresholds?: PingLatencyThresholds): number {
  const ceiling = Math.max(120, thresholds?.elevated ?? 200);
  const ratio = Math.max(0, Math.min(1, ms / ceiling));
  return 0.28 + Math.pow(ratio, 0.72) * 0.68;
}

/** 方案 3 丢包起伏柱：0% 贴底平静（26%），任意丢包立即拔高并按严重度上升。 */
function lossWaveHeight(pct: number, thresholds?: PingLossThresholds): number {
  if (pct <= 0) return HEALTH_LOSS_ZERO_BAR_HEIGHT;
  const ceiling = Math.max(5, thresholds?.medium ?? 10);
  const ratio = Math.max(0, Math.min(1, pct / ceiling));
  return 0.44 + Math.pow(ratio, 0.7) * 0.52;
}

export function healthBarSlotModel(
  bucket: PingOverviewBucket,
  kind: "latency" | "loss",
  options?: HealthBarOptions,
): HealthBarSlotModel {
  // 掉线段不是「没采到」，是节点没了：延迟和丢包都涂满红，两排颜色一致。
  if (bucket.offline) {
    return {
      active: true,
      heightFraction: HEALTH_OFFLINE_BAR_HEIGHT,
      color: options?.lossColors?.high || (options?.lossThresholds || options?.lossColors ? resolveCustomLossColor(100, options?.lossThresholds, options?.lossColors) : lossHeatColor(100)),
      alpha: 0.94,
    };
  }
  if (kind === "latency") {
    const value = bucket.value;
    if (value != null && Number.isFinite(value) && value >= 0) {
      const heightFraction = latencyWaveHeight(value, options?.latencyThresholds);
      if (options?.absoluteColor) {
        return {
          active: true,
          heightFraction,
          color:
            options.latencyThresholds || options.latencyColors
              ? resolveCustomLatencyColor(value, options.latencyThresholds, options.latencyColors)
              : latencyHeatColor(value),
          alpha: 0.92,
        };
      }
      const severity = classifyRelativeLatency(
        value,
        options?.baselineLatencyMs,
        options?.latencyThresholds,
        options?.smartCeilingMs,
      );
      return {
        active: true,
        heightFraction,
        color: resolveRelativeLatencyColor(
          value,
          options?.baselineLatencyMs,
          options?.latencyThresholds,
          options?.latencyColors,
          options?.smartCeilingMs,
        ),
        alpha: severity === "steady" ? 0.56 + heightFraction * 0.36 : 0.95,
      };
    }
    return {
      active: false,
      heightFraction: HEALTH_INACTIVE_BAR_HEIGHT,
      color: "var(--progress-bg)",
      alpha: 0.55,
    };
  }
  const loss = bucket.loss;
  if (loss != null && Number.isFinite(loss) && bucket.total > 0) {
    return {
      active: true,
      heightFraction: lossWaveHeight(loss, options?.lossThresholds),
      color: options?.lossThresholds || options?.lossColors ? resolveCustomLossColor(loss, options?.lossThresholds, options?.lossColors) : lossHeatColor(loss),
      alpha: loss === 0 ? 0.46 : 0.95,
    };
  }
  return {
    active: false,
    heightFraction: HEALTH_INACTIVE_BAR_HEIGHT,
    color: "var(--progress-bg)",
    alpha: 0.42,
  };
}
