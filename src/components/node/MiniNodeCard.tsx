import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpFromLine,
  CircleDollarSign,
  Clock3,
  Cpu,
  Gauge,
  HardDrive,
  MemoryStick,
  Unplug,
} from "lucide-react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { OsLogo } from "@/components/ui/OsLogo";
import { IpStackBadges } from "./IpStackBadges";
import { nodeDetailPath, useNodeDetailClick } from "./useNodeDetailClick";
import { HealthBucketTooltip } from "./HealthBucketTooltip";
import { PingSparklineChart } from "./PingSparkline";
import { AnimatedRateText } from "./AnimatedRateText";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { MetricDetailTip, useMetricDetailTip } from "./MetricDetailTip";
import { resolveTouchBucketIndex, TOUCH_BUCKET_HOLD_MS } from "./touchBucketPick";
import { useNodeCardModel } from "@/hooks/useNodeCardModel";
import { useOverriddenMetricColors } from "@/hooks/useMetricColors";
import { HOMEPAGE_PING_BUCKET_COUNT } from "@/hooks/usePingOverview";
import { computeLatencyBaseline, resolveMetricPaint, speedRateValueColor } from "@/utils/metricTone";
import { supportsFineHover } from "@/utils/mediaQuery";
import {
  formatCompactUptimeParts,
  healthBarSlotModel,
  joinTagTitle,
  nodeDetailLinkLabels,
  pingEmptyLabels,
} from "./nodeCardShared";
import { formatBytes, formatBytesParts, type ByteRateDisplay } from "@/utils/format";
import type { NodeInfo, NodeMetrics, PingOverviewItem, PingOverviewBucket } from "@/types/cfsm";
import { t, useLang } from "@/i18n";

// 迷你卡固定为巡检布局，不跟随紧凑卡的可选指标开关；数据仍走共享模型。


type MiniNode = NodeInfo & NodeMetrics;
type MiniTag = { label: string; color: string };

function MiniHeader({
  node,
  osName,
  uptime,
}: {
  node: MiniNode;
  osName: string;
  uptime?: { label: string; value: string; unit: string; full: string } | null;
}) {
  const detailLabels = nodeDetailLinkLabels(node.name, osName);
  const detailHref = nodeDetailPath(node.uuid);
  return (
    <header className="mini-node-header">
      <Flag region={node.region} size={14} />
      <Link to={detailHref} className="mini-node-title" title={node.name}>
        {node.name}
      </Link>
      <div className="mini-node-actions">
        {uptime && (
          <span className="mini-node-uptime-pill tabular" title={uptime.full}>
            {uptime.value}
            {uptime.unit}
          </span>
        )}
        {/* 22px 圆形胶囊徽标：整张卡片可点进详情（见 useNodeDetailClick），无独立方形悬停框。 */}
        <span
          className="mini-node-os"
          title={detailLabels.title}
          role="img"
          aria-label={detailLabels.ariaLabel}
        >
          <OsLogo value={node.os} size={13} />
        </span>
      </div>
    </header>
  );
}

// 价格保底 chip 排最前；标签放不下时整枚隐藏，完整列表保留在 tooltip。
function MiniChips({
  tags,
  renewalPrice,
  ipv4,
  ipv6,
}: {
  tags: MiniTag[];
  renewalPrice: string | null;
  ipv4?: string | null;
  ipv6?: string | null;
}) {
  if (!renewalPrice && tags.length === 0 && !ipv4 && !ipv6) return null;
  const tagTitle = joinTagTitle(tags);
  return (
    <div className="mini-node-chip-row">
      {renewalPrice && (
        <span className="mini-node-price-tag" title={t("续费价格 {price}", { price: renewalPrice })}>
          <CircleDollarSign size={11} strokeWidth={2.2} />
          {renewalPrice}
        </span>
      )}
      <IpStackBadges ipv4={ipv4} ipv6={ipv6} />
      {tags.length > 0 && (
        <div className="mini-node-tag-lane" title={tagTitle}>
          {tags.map((tag, index) => (
            <span key={`${tag.label}-${index}`} className="mini-node-tag" data-tag={tag.color}>
              {tag.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

type MiniMetricStyle = CSSProperties & {
  "--mini-metric-fill": string;
  "--mini-metric-color": string;
};

function MiniMetricBar({
  icon,
  label,
  valueText,
  unit,
  detail,
  fraction,
  paint,
  alertValueColor,
}: {
  icon: ReactNode;
  label: string;
  valueText: string;
  unit?: string;
  /** 悬停 / 点一下弹出的具体数值（已用 / 总量、核数、1/5/15 分钟负载）。 */
  detail: string;
  fraction: number;
  paint: string;
  alertValueColor?: string;
}) {
  const clamped = Math.max(0, Math.min(1, fraction));
  const fullValue = `${valueText}${unit ?? ""}`;
  const style: MiniMetricStyle = {
    "--mini-metric-fill": `${clamped * 100}%`,
    "--mini-metric-color": paint,
  };

  const tip = useMetricDetailTip();

  return (
    <div
      className="metric-item"
      style={style}
      data-tip-open={tip.open ? "true" : undefined}
      {...tip.handlers}
    >
      {tip.open && <MetricDetailTip text={detail} />}
      <div className="mini-metric-head">
        <span className="mini-metric-label">
          {icon}
          {label}
        </span>
        <span
          className="mini-metric-value tabular"
          aria-label={`${label} ${fullValue}`}
          style={alertValueColor ? { color: alertValueColor } : undefined}
        >
          <strong>{valueText}</strong>
          {unit && <small>{unit}</small>}
        </span>
      </div>
      <span className="mini-metric-track" aria-hidden />
    </div>
  );
}

function MiniVitals({
  node,
  loadFraction,
}: {
  node: MiniNode;
  loadFraction: number;
}) {
  const overriddenColors = useOverriddenMetricColors();
  const cpuFrac = node.cpuPct / 100;
  const ramFrac = node.ramPct / 100;
  const diskFrac = node.diskPct / 100;
  const cpuPaint = resolveMetricPaint("--progress-cpu", cpuFrac, overriddenColors.has("cpu"));
  const ramPaint = resolveMetricPaint("--progress-memory", ramFrac, overriddenColors.has("memory"));
  const diskPaint = resolveMetricPaint("--progress-disk", diskFrac, overriddenColors.has("disk"));
  const loadPaint = resolveMetricPaint("--progress-load", loadFraction, overriddenColors.has("load"));
  return (
    <div className="mini-node-vitals">
      <MiniMetricBar
        icon={<Cpu size={12} strokeWidth={2} />}
        label="CPU"
        valueText={node.cpuPct.toFixed(node.cpuPct >= 10 ? 0 : 1)}
        unit="%"
        detail={`${node.cpuPct.toFixed(2)}% · ${t("{n} 核", { n: node.cpu_cores || 0 })}`}
        fraction={cpuFrac}
        paint={cpuPaint}
        alertValueColor={!overriddenColors.has("cpu") && cpuFrac >= 0.8 ? cpuPaint : undefined}
      />
      <MiniMetricBar
        icon={<MemoryStick size={12} strokeWidth={2} />}
        label={t("内存")}
        valueText={node.ramPct.toFixed(node.ramPct >= 10 ? 0 : 1)}
        unit="%"
        detail={`${formatBytes(node.ramUsed)} / ${formatBytes(node.ramTotal)}`}
        fraction={ramFrac}
        paint={ramPaint}
        alertValueColor={!overriddenColors.has("memory") && ramFrac >= 0.8 ? ramPaint : undefined}
      />
      <MiniMetricBar
        icon={<HardDrive size={12} strokeWidth={2} />}
        label={t("磁盘")}
        valueText={node.diskPct.toFixed(node.diskPct >= 10 ? 0 : 1)}
        unit="%"
        detail={`${formatBytes(node.diskUsed)} / ${formatBytes(node.diskTotal)}`}
        fraction={diskFrac}
        paint={diskPaint}
        alertValueColor={!overriddenColors.has("disk") && diskFrac >= 0.8 ? diskPaint : undefined}
      />
      <MiniMetricBar
        icon={<Gauge size={12} strokeWidth={2} />}
        label={t("负载")}
        valueText={node.load1.toFixed(2)}
        detail={`${node.load1.toFixed(2)} / ${node.load5.toFixed(2)} / ${node.load15.toFixed(2)}`}
        fraction={loadFraction}
        paint={loadPaint}
        alertValueColor={!overriddenColors.has("load") && loadFraction >= 0.8 ? loadPaint : undefined}
      />
    </div>
  );
}

function MiniFlowRow({
  icon,
  value,
  unit,
  valueColor,
  title,
  animatedBytes,
}: {
  icon: ReactNode;
  value: string;
  unit?: string;
  valueColor?: string;
  title: string;
  animatedBytes?: number;
}) {
  return (
    <span
      className="mini-node-flow-row"
      style={valueColor ? ({ "--mini-flow-value-color": valueColor } as CSSProperties) : undefined}
      title={title}
      aria-label={`${title} ${value}${unit ?? ""}`}
    >
      <span className="mini-node-flow-arrow">{icon}</span>
      <strong className="tabular">
        {animatedBytes != null ? (
          <AnimatedRateText bytes={animatedBytes} unitAs="small" />
        ) : (
          <>
            {value}
            {unit && <small>{unit}</small>}
          </>
        )}
      </strong>
    </span>
  );
}

// 左栏集中显示实时速率，右栏集中显示本期流量（按重置日清零，和大卡/小卡的流量进度条同一口径）；
// 每栏均按上行、下行排列。
function MiniFlow({
  node,
  upRate,
  downRate,
  isOffline,
}: {
  node: MiniNode;
  upRate: ByteRateDisplay;
  downRate: ByteRateDisplay;
  isOffline: boolean;
}) {
  return (
    <div className="mini-node-flow">
      <div className="mini-node-flow-group" aria-label={t("实时网速")}>
        <span className="mini-node-flow-eyebrow" aria-hidden="true">
          <span className="mini-node-live-dot" data-live={isOffline ? "false" : "true"} />
          <span>{t("实时")}</span>
        </span>
        <MiniFlowRow
          icon={<ArrowUp size={11} strokeWidth={2.3} />}
          value={upRate.value}
          unit={upRate.unit}
          animatedBytes={node.netUp}
          valueColor={speedRateValueColor(upRate.unit, node.netUp)}
          title={t("实时上行")}
        />
        <MiniFlowRow
          icon={<ArrowDown size={11} strokeWidth={2.3} />}
          value={downRate.value}
          unit={downRate.unit}
          animatedBytes={node.netDown}
          valueColor={speedRateValueColor(downRate.unit, node.netDown)}
          title={t("实时下行")}
        />
      </div>
      <div className="mini-node-flow-group" aria-label={t("本期流量")}>
        <span className="mini-node-flow-eyebrow" aria-hidden="true">
          <span>{t("本期")}</span>
        </span>
        {(() => {
          const upTotal = formatBytesParts(node.trafficUpMonthly);
          const downTotal = formatBytesParts(node.trafficDownMonthly);
          return (
            <>
              <MiniFlowRow
                icon={<ArrowUpFromLine size={11} strokeWidth={2.2} />}
                value={upTotal.value}
                unit={upTotal.unit}
                title={t("本期上行")}
              />
              <MiniFlowRow
                icon={<ArrowDownToLine size={11} strokeWidth={2.2} />}
                value={downTotal.value}
                unit={downTotal.unit}
                title={t("本期下行")}
              />
            </>
          );
        })()}
      </div>
    </div>
  );
}

function MiniHealthBars({
  buckets,
  kind,
}: {
  buckets: PingOverviewBucket[];
  kind: "latency" | "loss";
}) {
  const {
    pingLatencyColorMode,
    pingLatencySmartCeiling,
    pingLatencyThresholds,
    pingLatencyColors,
    pingLossThresholds,
    pingLossColors,
  } = useThemeSettings();
  const useAbsoluteColor = pingLatencyColorMode === "fixed";
  const baselineLatencyMs = useMemo(
    () =>
      kind === "latency" && !useAbsoluteColor
        ? computeLatencyBaseline(buckets.map((bucket) => bucket.value))
        : null,
    [buckets, kind, useAbsoluteColor],
  );
  const width = Math.max(1, buckets.length * 4 - 1);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const touchHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoveredBucket = hoveredIndex == null ? null : (buckets[hoveredIndex] ?? null);
  const hoveredColor = hoveredBucket
    ? healthBarSlotModel(hoveredBucket, kind, {
        latencyThresholds: pingLatencyThresholds,
        latencyColors: pingLatencyColors,
        lossThresholds: pingLossThresholds,
        lossColors: pingLossColors,
        baselineLatencyMs,
        smartCeilingMs: pingLatencySmartCeiling,
        absoluteColor: useAbsoluteColor,
      }).color
    : undefined;

  useEffect(
    () => () => {
      if (touchHoldTimerRef.current != null) clearTimeout(touchHoldTimerRef.current);
    },
    [],
  );

  const pickIndex = (clientX: number, rect: DOMRect) =>
    setHoveredIndex(resolveTouchBucketIndex(clientX, rect, buckets.length));

  /** 触屏：按下就选中，抬手后再留一会儿（口径见 `touchBucketPick`）。 */
  const handleTouchPick = (clientX: number, rect: DOMRect) => {
    pickIndex(clientX, rect);
    if (touchHoldTimerRef.current != null) clearTimeout(touchHoldTimerRef.current);
    touchHoldTimerRef.current = setTimeout(() => {
      touchHoldTimerRef.current = null;
      setHoveredIndex(null);
    }, TOUCH_BUCKET_HOLD_MS);
  };

  return (
    <div className="mini-health-chart-wrap">
      <svg
        className="mini-health-bars"
        viewBox={`0 0 ${width} 16`}
        preserveAspectRatio="none"
        aria-hidden
        onPointerDown={(event) => {
          if (supportsFineHover(event.pointerType)) return;
          handleTouchPick(event.clientX, event.currentTarget.getBoundingClientRect());
        }}
        onPointerMove={(event) => {
          if (!supportsFineHover(event.pointerType)) {
            // 手指按着才跟随；触屏没有悬停，抬着手划过来不该动它。
            if (event.buttons !== 0) {
              handleTouchPick(event.clientX, event.currentTarget.getBoundingClientRect());
            }
            return;
          }
          pickIndex(event.clientX, event.currentTarget.getBoundingClientRect());
        }}
        onPointerLeave={() => {
          // 触屏那份有自己的收尾计时，别被这里抢先清掉。
          if (touchHoldTimerRef.current != null) return;
          setHoveredIndex(null);
        }}
      >
        {buckets.map((bucket, index) => {
          const slot = healthBarSlotModel(bucket, kind, {
            latencyThresholds: pingLatencyThresholds,
            latencyColors: pingLatencyColors,
            lossThresholds: pingLossThresholds,
            lossColors: pingLossColors,
            baselineLatencyMs,
            smartCeilingMs: pingLatencySmartCeiling,
            absoluteColor: useAbsoluteColor,
          });
          const barHeight = 16 * slot.heightFraction;

          return (
            <rect
              key={bucket.index}
              className="mini-health-bar"
              x={index * 4}
              y={16 - barHeight}
              width="3"
              height={barHeight}
              rx="1.25"
              fill={slot.color}
              opacity={slot.alpha}
            />
          );
        })}
      </svg>
      <HealthBucketTooltip
        bucket={hoveredBucket}
        kind={kind}
        color={hoveredColor}
        index={hoveredIndex}
        count={buckets.length}
      />
    </div>
  );
}

// 延迟/丢包必显；mini 使用内联 SVG，避免每张卡创建 Canvas 与观察器。
const MiniHealth = memo(function MiniHealth({
  ping,
  pingBuckets,
  latencyColor,
  lossColor,
  hasRealHomepagePingBinding,
  pingLoading,
  pingError,
}: {
  ping: PingOverviewItem;
  pingBuckets: PingOverviewBucket[];
  latencyColor: string;
  lossColor: string;
  hasRealHomepagePingBinding: boolean;
  pingLoading: boolean;
  pingError: boolean;
}) {
  useLang();
  const pingStyle = useThemeSettings().homepagePingStyle;
  const { text: emptyText } = pingEmptyLabels(
    hasRealHomepagePingBinding,
    pingLoading,
    pingError,
  );
  return (
    <div
      className="mini-node-health"
      data-detail-click="off"
      data-ping-state={ping.loadState ?? "ready"}
      title={
        pingError && (ping.lastValue != null || ping.loss != null)
          ? t("首页 Ping 刷新失败，显示上次数据")
          : undefined
      }
    >
      <div className="mini-node-health-item">
        <div className="mini-node-health-head">
          <span className="mini-node-health-label">
            <Clock3 size={12} strokeWidth={2} />
            {t("延迟")}
          </span>
          <strong className="mini-node-health-value tabular" style={{ color: latencyColor }}>
            {ping.lastValue != null ? (
              <>
                {Math.round(ping.lastValue)}
                <small>ms</small>
              </>
            ) : (
              <span className="mini-node-health-empty">{emptyText}</span>
            )}
          </strong>
        </div>
        {pingStyle === "line" ? (
          <PingSparklineChart
            className="mini-health-chart-wrap"
            buckets={pingBuckets}
            value={ping.lastValue}
            height={16}
          />
        ) : (
          <MiniHealthBars kind="latency" buckets={pingBuckets} />
        )}
      </div>
      <div className="mini-node-health-item">
        <div className="mini-node-health-head">
          <span className="mini-node-health-label">
            <Unplug size={12} strokeWidth={2} />
            {t("丢包")}
          </span>
          <strong className="mini-node-health-value tabular" style={{ color: lossColor }}>
            {ping.loss != null ? (
              <>
                {ping.loss.toFixed(1)}
                <small>%</small>
              </>
            ) : (
              <span className="mini-node-health-empty">{emptyText}</span>
            )}
          </strong>
        </div>
        {pingStyle === "line" ? (
          <PingSparklineChart
            className="mini-health-chart-wrap"
            buckets={pingBuckets}
            metric="loss"
            value={ping.loss}
            height={16}
          />
        ) : (
          <MiniHealthBars kind="loss" buckets={pingBuckets} />
        )}
      </div>
    </div>
  );
});

export const MiniNodeCard = memo(function MiniNodeCard({
  uuid,
}: {
  uuid: string;
}) {
  useLang();
  const detailClick = useNodeDetailClick(uuid);
  const model = useNodeCardModel(uuid, {
    pingBucketCount: HOMEPAGE_PING_BUCKET_COUNT,
  });

  if (!model.node) {
    return <article className="mini-node-card animate-pulse" aria-busy />;
  }

  const {
    node,
    ping,
    pingBuckets,
    footerTags,
    renewalPrice,
    isPriceVisible,
    latencyColor,
    lossColor,
    loadFraction,
    upRate,
    downRate,
    hasRealHomepagePingBinding,
    pingLoading,
    pingError,
    isOffline,
    osName,
  } = model;

  const uptimeParts = !isOffline ? formatCompactUptimeParts(node.uptime) : null;

  return (
    <article
      className={clsx("mini-node-card is-detail-clickable", isOffline && "is-offline")}
      {...detailClick}
    >
      <div className="node-card-head-stack">
        <MiniHeader
          node={node}
          osName={osName}
          uptime={uptimeParts}
        />
        <MiniChips
          tags={footerTags}
          renewalPrice={isPriceVisible ? renewalPrice : null}
          ipv4={node.ipv4}
          ipv6={node.ipv6}
        />
      </div>
      <MiniVitals node={node} loadFraction={loadFraction} />
      <MiniFlow node={node} upRate={upRate} downRate={downRate} isOffline={isOffline} />
      <MiniHealth
        ping={ping}
        pingBuckets={pingBuckets}
        latencyColor={latencyColor}
        lossColor={lossColor}
        hasRealHomepagePingBinding={hasRealHomepagePingBinding}
        pingLoading={pingLoading}
        pingError={pingError}
      />
    </article>
  );
});
