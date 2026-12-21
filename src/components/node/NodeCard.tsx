import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router-dom";
import {
  Cpu,
  Gauge,
  MemoryStick,
  HardDrive,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpFromLine,
  Clock3,
  Unplug,
  Calendar,
  CircleDollarSign,
  Database,
  Network,
} from "lucide-react";
import { useNodeCardModel } from "@/hooks/useNodeCardModel";
import { usePreferences } from "@/hooks/usePreferences";
import { useMetricColorsVersion, useOverriddenMetricColors, type MetricColorKey } from "@/hooks/useMetricColors";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { formatBytes, formatBytesParts } from "@/utils/format";
import {
  resolveMetricPaint,
  resolveThresholdColor,
  resolveTrafficQuotaColor,
  speedRateColor,
  speedRateValueColor,
  trafficQuotaSegmentColor,
} from "@/utils/metricTone";
import { Flag } from "@/components/ui/Flag";
import { OsLogo } from "@/components/ui/OsLogo";
import { MetricBar } from "./MetricBar";
import { LatencyBars } from "./LatencyBars";
import { PingSparkline } from "./PingSparkline";
import { QualityBars } from "./QualityBars";
import { CanvasStrip, mixSrgbTowardWhite, safeCanvasColor } from "./CanvasStrip";
import {
  formatCompactUptimeParts,
  joinTagTitle,
  nodeDetailLinkLabels,
  pingEmptyLabels,
  shortOsPillLabel,
  TRAFFIC_SLIVER_RATIO,
} from "./nodeCardShared";
import { IpStackBadges } from "./IpStackBadges";
import { nodeDetailPath, useNodeDetailClick } from "./useNodeDetailClick";
import { HealthBucketTooltip } from "./HealthBucketTooltip";
import { MultiPingStatus } from "./MultiPingStatus";
import { clsx } from "clsx";
import type { NodeInfo, NodeMetrics, PingOverviewBucket, PingOverviewItem, TrafficTrendSample } from "@/types/cfsm";
import type { ByteRateDisplay } from "@/utils/format";
import { t, useLang } from "@/i18n";

type NodeCardNode = NodeInfo & NodeMetrics;
type DisplayStat = { value: string; unit: string };
type DisplayTag = { label: string; color: string };

export const NodeCard = memo(function NodeCard({
  uuid,
}: {
  uuid: string;
}) {
  useLang();
  const { resolvedAppearance } = usePreferences();
  // 自定义配色改动时 version 自增，拼进 redrawKey 让 canvas 进度条即时重画（含离线静态卡）。
  const colorsVersion = useMetricColorsVersion();
  const overriddenColors = useOverriddenMetricColors();
  const redrawKey = `${resolvedAppearance}:${colorsVersion}`;
  const themeSettings = useThemeSettings();
  const model = useNodeCardModel(uuid, { includeMultiPing: true });

  const trafficFraction = model.node ? model.traffic.fraction : 0;
  // 按阈值档位分桶：apple 模式下同档位内的微幅波动不重建 quotaColor 对象，保持 memo(NodeTrafficQuota) 生效。
  const trafficBandFraction =
    themeSettings.trafficSpectrumMode === "apple"
      ? trafficFraction >= 0.9
        ? 0.95
        : trafficFraction >= 0.8
          ? 0.85
          : 0.5
      : 0;
  const quotaColor = useMemo(
    () =>
      resolveTrafficQuotaColor(
        trafficBandFraction,
        themeSettings.trafficSpectrumMode,
        themeSettings.trafficSpectrumColors,
      ),
    [trafficBandFraction, themeSettings.trafficSpectrumMode, themeSettings.trafficSpectrumColors],
  );

  const detailClick = useNodeDetailClick(uuid);

  if (!model.node) {
    return (
      <div
        className="server-card animate-pulse"
        style={{ minHeight: 438 }}
        aria-busy
      />
    );
  }

  const {
    node,
    traffic,
    trafficTrend,
    ping,
    pingBuckets,
    homepagePingLines,
    footerTags,
    subtitle,
    expire,
    expireColor,
    renewalPrice: metaRenewalPrice,
    showCardPrice,
    isPriceVisible,
    latencyColor,
    lossColor,
    loadFraction,
    upRate,
    downRate,
    hasRealHomepagePingBinding,
    shouldRenderPingBars,
    pingLoading,
    pingError,
    isOnline,
    isOffline,
    osName,
  } = model;
  const renewalPrice = showCardPrice && Boolean(isPriceVisible) ? metaRenewalPrice : null;
  const showConnections = themeSettings.isReady && themeSettings.showConnections;
  const headerUptime = !isOffline ? formatCompactUptimeParts(node.uptime) : null;

  return (
    <article
      id={`node-card-${uuid}`}
      className={clsx("server-card is-detail-clickable", isOffline && "is-offline")}
      {...detailClick}
    >
      <div className="server-card-content">
        <NodeCardHeader
          node={node}
          subtitle={subtitle}
          osName={osName}
          uptime={headerUptime}
        />

        <div className="server-card-stack">
          <NodeMetricSection
            node={node}
            loadFraction={loadFraction}
            redrawKey={redrawKey}
            overriddenColors={overriddenColors}
          />

          <NodeTrafficSection
            node={node}
            upRate={upRate}
            downRate={downRate}
            trafficTrend={trafficTrend}
            isOnline={isOnline}
            redrawKey={redrawKey}
          />

          <NodeTrafficQuota
            litCount={trafficQuotaLitCount(traffic.fraction)}
            remainingLabel={traffic.remainingLabel}
            usedValue={traffic.usedValue}
            usedUnit={traffic.usedUnit}
            limitLabel={traffic.limitLabel}
            usedAlertColor={traffic.fraction >= 0.8 ? resolveThresholdColor(traffic.fraction) : undefined}
            typeLabel={traffic.typeLabel}
            quotaColor={quotaColor}
          />

          {showConnections && (
            <div className="card-metric-section server-card-meta-grid">
              <FooterStat
                icon={<Network size={13} strokeWidth={2} />}
                label={t("TCP 连接")}
                value={node.connectionsTcp.toLocaleString()}
                color="var(--text-primary)"
              />
              <FooterStat
                icon={<Network size={13} strokeWidth={2} />}
                label={t("UDP 连接")}
                value={node.connectionsUdp.toLocaleString()}
                color="var(--text-primary)"
              />
            </div>
          )}

          {homepagePingLines.length > 0 ? (
            <MultiPingStatus
              uuid={uuid}
              lines={homepagePingLines}
              density="large"
              className="card-metric-section"
            />
          ) : (
            <NodeHealthSection
              ping={ping}
              pingBuckets={pingBuckets}
              redrawKey={redrawKey}
              hasRealHomepagePingBinding={hasRealHomepagePingBinding}
              shouldRenderPingBars={shouldRenderPingBars}
              pingLoading={pingLoading}
              pingError={pingError}
              latencyColor={latencyColor}
              lossColor={lossColor}
            />
          )}
        </div>

        <NodeCardFooter
          expire={expire}
          expireColor={expireColor}
          footerTags={footerTags}
          renewalPrice={renewalPrice}
        />
      </div>
    </article>
  );
});

function NodeCardHeader({
  node,
  subtitle,
  osName,
  uptime,
}: {
  node: NodeCardNode;
  subtitle: string;
  osName: string;
  uptime?: { label: string; value: string; unit: string; full: string } | null;
}) {
  const detailLabels = nodeDetailLinkLabels(node.name, osName);
  const osPillLabel = shortOsPillLabel(osName);
  return (
    <header className="server-card-header">
      <div className="server-card-title-block">
        <div className="server-card-title-row">
          <Flag region={node.region} size={15} />
          <Link
            to={nodeDetailPath(node.uuid)}
            className="server-card-title-link"
            title={node.name}
          >
            {node.name}
          </Link>
        </div>
        {(subtitle || node.ipv4 || node.ipv6) && (
          <div className="server-card-subtitle-row">
            {subtitle && (
              <span className="server-card-subtitle" title={subtitle}>
                {subtitle}
              </span>
            )}
            <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} />
          </div>
        )}
      </div>
      <div className="server-card-actions">
        {uptime && (
          <span className="server-card-uptime-pill tabular" title={uptime.full}>
            {uptime.value}
            {uptime.unit}
          </span>
        )}
        {/* 方案 C：22px 圆角胶囊徽标，无独立方形悬停框（整张卡片可点进详情）。 */}
        <span
          className={clsx("server-card-os-pill", !osPillLabel && "is-icon-only")}
          title={detailLabels.title}
          role="img"
          aria-label={detailLabels.ariaLabel}
        >
          <OsLogo value={node.os} size={13} />
          {osPillLabel && <span className="server-card-os-name">{osPillLabel}</span>}
        </span>
      </div>
    </header>
  );
}

function NodeMetricSection({
  node,
  loadFraction,
  redrawKey,
  overriddenColors,
}: {
  node: NodeCardNode;
  loadFraction: number;
  redrawKey: string;
  overriddenColors: ReadonlySet<MetricColorKey>;
}) {
  const cpuFrac = node.cpuPct / 100;
  const ramFrac = node.ramPct / 100;
  const diskFrac = node.diskPct / 100;
  const cpuHasOverride = overriddenColors.has("cpu");
  const ramHasOverride = overriddenColors.has("memory");
  const diskHasOverride = overriddenColors.has("disk");
  const loadHasOverride = overriddenColors.has("load");
  const cpuPaint = resolveMetricPaint("--progress-cpu", cpuFrac, cpuHasOverride);
  const ramPaint = resolveMetricPaint("--progress-memory", ramFrac, ramHasOverride);
  const diskPaint = resolveMetricPaint("--progress-disk", diskFrac, diskHasOverride);
  const loadPaint = resolveMetricPaint("--progress-load", loadFraction, loadHasOverride);

  return (
    <div className="card-metric-section server-metric-grid">
      <MetricBar
        icon={<Cpu size={13} strokeWidth={2} />}
        label="CPU"
        valueText={node.cpuPct.toFixed(2)}
        unit="%"
        detailText={t("{n} 核", { n: node.cpu_cores || 0 })}
        fraction={cpuFrac}
        redrawKey={redrawKey}
        paint={cpuPaint}
        alertValueColor={!cpuHasOverride && cpuFrac >= 0.8 ? cpuPaint : undefined}
      />
      <MetricBar
        icon={<MemoryStick size={13} strokeWidth={2} />}
        label={t("内存")}
        valueText={node.ramPct.toFixed(2)}
        unit="%"
        detailText={`${formatBytes(node.ramUsed)} / ${formatBytes(node.ramTotal)}`}
        fraction={ramFrac}
        redrawKey={redrawKey}
        paint={ramPaint}
        alertValueColor={!ramHasOverride && ramFrac >= 0.8 ? ramPaint : undefined}
      />
      <MetricBar
        icon={<HardDrive size={13} strokeWidth={2} />}
        label={t("磁盘")}
        valueText={node.diskPct.toFixed(1)}
        unit="%"
        detailText={`${formatBytes(node.diskUsed)} / ${formatBytes(node.diskTotal)}`}
        fraction={diskFrac}
        redrawKey={redrawKey}
        paint={diskPaint}
        alertValueColor={!diskHasOverride && diskFrac >= 0.8 ? diskPaint : undefined}
      />
      <MetricBar
        icon={<Gauge size={13} strokeWidth={2} />}
        label={t("负载")}
        valueText={node.load1.toFixed(2)}
        // 1 / 5 / 15 分钟负载，和小卡 / 迷你卡气泡里同一个写法；原来这一行空着，和左边磁盘的「已用 / 总量」对不齐。
        detailText={`${node.load1.toFixed(2)} / ${node.load5.toFixed(2)} / ${node.load15.toFixed(2)}`}
        fraction={loadFraction}
        redrawKey={redrawKey}
        paint={loadPaint}
        alertValueColor={!loadHasOverride && loadFraction >= 0.8 ? loadPaint : undefined}
      />
    </div>
  );
}

function NodeTrafficSection({
  node,
  upRate,
  downRate,
  trafficTrend,
  isOnline,
  redrawKey,
}: {
  node: NodeCardNode;
  upRate: ByteRateDisplay;
  downRate: ByteRateDisplay;
  trafficTrend: { up: TrafficTrendSample[]; down: TrafficTrendSample[] };
  isOnline: boolean;
  redrawKey: string;
}) {
  const upTotal = formatBytesParts(node.trafficUpMonthly);
  const downTotal = formatBytesParts(node.trafficDownMonthly);
  const combinedSamples = useMemo<TrafficTrendSample[]>(() => {
    const count = Math.max(trafficTrend.up.length, trafficTrend.down.length);
    return Array.from({ length: count }, (_, idx) => {
      const upSample = trafficTrend.up[idx];
      const downSample = trafficTrend.down[idx];
      const value = Math.max(upSample?.value ?? 0, downSample?.value ?? 0);
      const level = Math.max(upSample?.level ?? 0, downSample?.level ?? 0);
      const opacity = Math.max(upSample?.opacity ?? 0, downSample?.opacity ?? 0);
      return { value, level, opacity };
    });
  }, [trafficTrend.down, trafficTrend.up]);
  const dominantRateUnit = node.netDown >= node.netUp ? downRate.unit : upRate.unit;
  const pulseColor = speedRateColor(dominantRateUnit);
  const active = node.netUp > 0 || node.netDown > 0;

  return (
    <div className="card-metric-section server-traffic-section">
      {/* 左列：实时上下行速率 + 脉搏点阵 */}
      <div className="server-traffic-col" aria-label={t("实时速率")}>
        <div className="server-traffic-col-head">
          <span className="server-traffic-eyebrow">
            <span className="server-traffic-live-dot" data-live={isOnline ? "true" : "false"} />
            <span>{t("实时速率")}</span>
          </span>
          <span className="server-traffic-state" data-live={isOnline ? "true" : "false"}>
            {isOnline ? (active ? t("实时") : t("空闲")) : t("离线")}
          </span>
        </div>
        <div className="server-traffic-rows">
          <div className="server-traffic-row">
            <span className="server-traffic-row-label">
              <ArrowUp size={12} strokeWidth={2.3} />
              <span>{t("上行")}</span>
            </span>
            <strong
              className="server-traffic-row-value tabular"
              style={{ color: speedRateValueColor(upRate.unit, node.netUp) }}
            >
              {upRate.value}
              <small className="traffic-stat-unit">{upRate.unit}</small>
            </strong>
          </div>
          <div className="server-traffic-row">
            <span className="server-traffic-row-label">
              <ArrowDown size={12} strokeWidth={2.3} />
              <span>{t("下行")}</span>
            </span>
            <strong
              className="server-traffic-row-value tabular"
              style={{ color: speedRateValueColor(downRate.unit, node.netDown) }}
            >
              {downRate.value}
              <small className="traffic-stat-unit">{downRate.unit}</small>
            </strong>
          </div>
        </div>
        <div className="traffic-stat-trend">
          <TrafficDotStrip samples={combinedSamples} color={pulseColor} redrawKey={redrawKey} />
        </div>
      </div>

      {/* 右列：本期上下行总流量（与实时速率分列独立展示） */}
      <div
        className="server-traffic-col"
        aria-label={t("本期流量")}
        title={t("本期流量（按重置日清零）")}
      >
        <div className="server-traffic-col-head">
          <span className="server-traffic-eyebrow">
            <span>{t("本期流量")}</span>
          </span>
        </div>
        <div className="server-traffic-rows">
          <div className="server-traffic-row">
            <span className="server-traffic-row-label">
              <ArrowUpFromLine size={12} strokeWidth={2.2} />
              <span>{t("上行")}</span>
            </span>
            <strong className="server-traffic-row-value tabular">
              {upTotal.value}
              <small className="traffic-stat-total-unit">{upTotal.unit}</small>
            </strong>
          </div>
          <div className="server-traffic-row">
            <span className="server-traffic-row-label">
              <ArrowDownToLine size={12} strokeWidth={2.2} />
              <span>{t("下行")}</span>
            </span>
            <strong className="server-traffic-row-value tabular">
              {downTotal.value}
              <small className="traffic-stat-total-unit">{downTotal.unit}</small>
            </strong>
          </div>
        </div>
      </div>
    </div>
  );
}

const TRAFFIC_QUOTA_SEGMENTS = 18;

// 每段的位置色是纯常量(trafficQuotaSegmentColor 只依赖位置、与主题无关),预计算一次,避免每
// ~1s metrics tick 为每个点亮段重跑 OKLCH 插值 + 字符串构造。
const TRAFFIC_QUOTA_SEGMENT_COLORS = Array.from(
  { length: TRAFFIC_QUOTA_SEGMENTS },
  (_, i) => trafficQuotaSegmentColor((i + 0.5) / TRAFFIC_QUOTA_SEGMENTS),
);

// 点亮段数:段 i 亮 ⇔ (i+0.5)/N <= fraction。抽成整数后传给 memo 化的 NodeTrafficQuota ——
// fraction 每 tick 微动,但 litCount 只在跨越 1/N 边界时才变,于是稳态下整棵配额条子树能跳过重渲染。
//
// 用量非零但连半段(0.5/18≈2.8%)都点不亮时,返回哨兵值 -1,而不是直接借用 1(点亮整段)——
// 借整段会把 0.01% 的用量夸张成 2.8%。NodeTrafficQuota 看到 -1 会把第 0 段画成"段内一道细边"
// (TRAFFIC_SLIVER_RATIO,与小卡共用同一比例语义),既提示"用过一点"又不失真。这仍是一个离散
// 哨兵值而非连续量,不会破坏上面说的"稳态跳过重渲染"。
function trafficQuotaLitCount(fraction: number) {
  let count = 0;
  for (let i = 0; i < TRAFFIC_QUOTA_SEGMENTS; i++) {
    if ((i + 0.5) / TRAFFIC_QUOTA_SEGMENTS <= fraction) count += 1;
    else break;
  }
  if (count === 0 && fraction > 0) return -1;
  return count;
}

// 流量阈值行:label + 剩余量(剩余量用中性色,不抢眼)、同行的 used / limit(弱化),
// 下面是 18 个独立 segment。每个 segment 按它的绝对位置上色(绿→黄→红,见 trafficQuotaSegmentColor
// / 上面预算好的色数组),只要 used fraction 到达就点亮,否则用中性轨道色 —— 于是点亮区段呈现整条
// 渐变,前沿就能看出离用满还有多远。memo + litCount:父卡片每 tick 重渲染,但只要点亮段数与文案没变
// 就整棵跳过。
const NodeTrafficQuota = memo(function NodeTrafficQuota({
  litCount,
  remainingLabel,
  usedValue,
  usedUnit,
  limitLabel,
  usedAlertColor,
  typeLabel,
  quotaColor,
}: {
  litCount: number;
  remainingLabel: string;
  usedValue: string;
  usedUnit: string;
  limitLabel: string;
  usedAlertColor?: string;
  typeLabel: string;
  quotaColor: ReturnType<typeof resolveTrafficQuotaColor>;
}) {
  useLang();
  const colors =
    quotaColor.kind === "spectrum"
      ? quotaColor.colors
      : Array.from({ length: TRAFFIC_QUOTA_SEGMENTS }, () => quotaColor.color);
  return (
    <div
      className="card-metric-section traffic-quota"
      title={t("流量阈值 · {type}", { type: typeLabel })}
    >
      <div className="traffic-quota-head">
        <span className="traffic-quota-label">
          <Database
            size={13}
            strokeWidth={2}
            style={{ color: "var(--text-tertiary)" }}
          />
          <span>{t("剩余流量")}</span>
          <strong className="traffic-quota-remain">{remainingLabel}</strong>
        </span>
        <span className="traffic-quota-usage">
          <strong
            className="traffic-quota-used"
            style={usedAlertColor ? { color: usedAlertColor } : undefined}
          >
            {usedValue}
          </strong>
          {` ${usedUnit} / ${limitLabel}`}
        </span>
      </div>
      <div className="traffic-quota-track" aria-hidden>
        {(colors.length ? colors : TRAFFIC_QUOTA_SEGMENT_COLORS).map((color, i) => {
          // litCount === -1:哨兵值,第 0 段画成段内一道细边(细边宽度 = TRAFFIC_SLIVER_RATIO),
          // 而不是点亮/熄灭一整段。见 trafficQuotaLitCount 顶部注释。
          const background =
            litCount === -1 && i === 0
              ? `linear-gradient(to right, ${color} 0, ${color} ${TRAFFIC_SLIVER_RATIO * 100}%, var(--progress-bg) ${TRAFFIC_SLIVER_RATIO * 100}%, var(--progress-bg) 100%)`
              : i < litCount
                ? color
                : "var(--progress-bg)";
          return <span key={i} className="traffic-quota-segment" style={{ background }} />;
        })}
      </div>
    </div>
  );
});

// memo:父卡片每 ~1s 指标 tick 重渲染时,这里每个 prop 都是引用稳定的 —— ping 数据
// ~60s 才刷新一次 —— 所以 latency/loss 柱子这棵子树能跳过每个 tick 的工作。
// hover 状态收在本段内(两图互斥),悬停时不再重渲整张卡。
const NodeHealthSection = memo(function NodeHealthSection({
  ping,
  pingBuckets,
  redrawKey,
  hasRealHomepagePingBinding,
  shouldRenderPingBars,
  pingLoading,
  pingError,
  latencyColor,
  lossColor,
}: {
  ping: PingOverviewItem;
  pingBuckets: PingOverviewBucket[];
  redrawKey: string;
  hasRealHomepagePingBinding: boolean;
  shouldRenderPingBars: boolean;
  pingLoading: boolean;
  pingError: boolean;
  latencyColor: string;
  lossColor: string;
}) {
  useLang();
  const pingStyle = useThemeSettings().homepagePingStyle;
  const [hoveredLatencyIndex, setHoveredLatencyIndex] = useState<number | null>(null);
  const [hoveredLossIndex, setHoveredLossIndex] = useState<number | null>(null);
  const onLatencyHover = useCallback((index: number | null) => {
    setHoveredLatencyIndex(index);
    if (index != null) setHoveredLossIndex(null);
  }, []);
  const onLossHover = useCallback((index: number | null) => {
    setHoveredLossIndex(index);
    if (index != null) setHoveredLatencyIndex(null);
  }, []);
  const { title: emptyTitle, text: emptyText } = pingEmptyLabels(
    hasRealHomepagePingBinding,
    pingLoading,
    pingError,
  );
  const hoveredLatencyBucket =
    hoveredLatencyIndex == null ? null : (pingBuckets[hoveredLatencyIndex] ?? null);
  const hoveredLossBucket =
    hoveredLossIndex == null ? null : (pingBuckets[hoveredLossIndex] ?? null);

  return (
    <div className="card-metric-section server-health-grid" data-detail-click="off">
      <div className="server-health-block">
        <div className="server-health-head">
          <div className="server-health-label">
            <Clock3 size={13} strokeWidth={2} />
            <span>{t("延迟")}</span>
          </div>
          <span
            className="server-health-value tabular"
            style={{ color: latencyColor }}
            title={
              pingError && ping.lastValue != null
                ? t("首页 Ping 刷新失败，显示上次数据")
                : undefined
            }
          >
            {ping.lastValue != null ? (
              <>
                {Math.round(ping.lastValue)}
                <span className="server-health-unit">ms</span>
              </>
            ) : (
              <span className="server-health-empty" title={emptyTitle}>
                {emptyText}
              </span>
            )}
          </span>
        </div>
        <div className="server-health-chart-wrap">
          {shouldRenderPingBars ? (
            pingStyle === "line" ? (
              <PingSparkline
                buckets={pingBuckets}
                value={ping.lastValue}
                height={22}
                onHoverIndex={onLatencyHover}
              />
            ) : (
              <LatencyBars
                buckets={pingBuckets}
                redrawKey={redrawKey}
                onHoverIndex={onLatencyHover}
              />
            )
          ) : (
            <div className="server-health-placeholder">{t("未配置首页 Ping")}</div>
          )}
          <HealthBucketTooltip
            bucket={hoveredLatencyBucket}
            kind="latency"
            color={latencyColor}
            index={hoveredLatencyIndex}
            count={pingBuckets.length}
          />
        </div>
      </div>
      <div className="server-health-block">
        <div className="server-health-head">
          <div className="server-health-label">
            <Unplug size={13} strokeWidth={2} />
            <span>{t("丢包率")}</span>
          </div>
          <span
            className="server-health-value tabular"
            style={{ color: lossColor }}
            title={
              pingError && ping.loss != null
                ? t("首页 Ping 刷新失败，显示上次数据")
                : undefined
            }
          >
            {ping.loss != null ? (
              <>
                {ping.loss.toFixed(1)}
                <span className="server-health-unit">%</span>
              </>
            ) : (
              <span className="server-health-empty" title={emptyTitle}>
                {emptyText}
              </span>
            )}
          </span>
        </div>
        <div className="server-health-chart-wrap">
          {shouldRenderPingBars ? (
            pingStyle === "line" ? (
              <PingSparkline
                buckets={pingBuckets}
                metric="loss"
                value={ping.loss}
                height={22}
                onHoverIndex={onLossHover}
              />
            ) : (
              <QualityBars
                buckets={pingBuckets}
                redrawKey={redrawKey}
                onHoverIndex={onLossHover}
              />
            )
          ) : (
            <div className="server-health-placeholder">{t("未配置首页 Ping")}</div>
          )}
          <HealthBucketTooltip
            bucket={hoveredLossBucket}
            kind="loss"
            color={lossColor}
            index={hoveredLossIndex}
            count={pingBuckets.length}
          />
        </div>
      </div>
    </div>
  );
});

// 可见 footer 行和屏外测量行共用,免得改样式时两边走样。本身不带 title:可见行的
// title 已经挂了完整 tag 列表,chip 不带 title 时 hover 会穿透到那一行,于是 hover
// 任意 chip 都能看到全部 tag(包括 fit 阶段被丢掉的),而不只是这个 chip 的 label。
function FooterTagChip({ tag }: { tag: DisplayTag }) {
  return (
    <span
      data-tag={tag.color}
      className="dstatus-tag-chip"
      style={{ background: "var(--tag-bg)", color: "var(--tag-fg)" }}
    >
      {tag.label}
    </span>
  );
}

function FooterPriceChip({ renewalPrice, titled }: { renewalPrice: string; titled?: boolean }) {
  return (
    <span
      className="dstatus-price-chip"
      title={titled ? t("续费价格 {price}", { price: renewalPrice }) : undefined}
    >
      <CircleDollarSign size={12} strokeWidth={2.2} />
      {renewalPrice}
    </span>
  );
}

/**
 * 页脚标签行「能放下几个标签」的测量，所有大卡共用一个 ResizeObserver。
 *
 * 以前每张卡在 useLayoutEffect 里同步读 offsetWidth：卡片设了 content-visibility:auto，屏幕外的
 * 卡片本来不排版，这一读就逼浏览器把它们全排一遍 —— 首屏几十张卡时这是加载最慢的一步。
 * ResizeObserver 对被跳过渲染的元素不回调，等卡片滚到可见附近、真正排版之后才来；回调发生在排版
 * 之后、绘制之前，读尺寸不会再触发重排。同一批回调里先把所有卡都量完，再用一次 flushSync 统一提交，
 * 首帧画出来的就是排好的标签，也不会每提交一张卡、下一张读尺寸时又重排一次。
 */
type FooterFit = () => void;
const footerFits = new Map<Element, FooterFit>();
let footerObserver: ResizeObserver | null = null;
let footerFontsHooked = false;

function observeFooterRow(row: Element, fit: FooterFit) {
  if (typeof ResizeObserver === "undefined") {
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }
  footerObserver ??= new ResizeObserver((entries) => {
    const fits = entries
      .map((entry) => footerFits.get(entry.target))
      .filter((item): item is FooterFit => Boolean(item));
    if (fits.length > 0) flushSync(() => fits.forEach((item) => item()));
  });
  if (!footerFontsHooked) {
    footerFontsHooked = true;
    // 字体换上后标签变宽，行宽却没变、观察器不会回调：重新观察一遍，已渲染的卡会立刻再量一次。
    void document.fonts?.ready.then(() => {
      for (const element of footerFits.keys()) {
        footerObserver?.unobserve(element);
        footerObserver?.observe(element);
      }
    });
  }
  footerFits.set(row, fit);
  footerObserver.observe(row);
  return () => {
    footerFits.delete(row);
    footerObserver?.unobserve(row);
  };
}

function NodeCardFooter({
  expire,
  expireColor,
  footerTags,
  renewalPrice,
}: {
  expire: DisplayStat;
  expireColor: string;
  footerTags: DisplayTag[];
  renewalPrice: string | null;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [visibleTagCount, setVisibleTagCount] = useState(footerTags.length);
  const visibleTags = footerTags.slice(0, visibleTagCount);
  // 完整 tag 列表挂在这一行的 tooltip 上;chip 不带自己的 title,hover 会穿透到行上 ——
  // fit 阶段丢掉的 tag 就靠这个保持可见,不用显示"+N"角标。
  const tagTitle = joinTagTitle(footerTags);

  useLayoutEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure) return;

    // chip 间距是个固定的 CSS token，第一次量的时候读一次就够（读计算样式同样会触发排版，不在这里读）。
    let gap: number | null = null;

    const updateVisibleTags = () => {
      if (gap === null) {
        const styles = window.getComputedStyle(measure);
        gap = Number.parseFloat(styles.columnGap || styles.gap || "0") || 0;
      }
      const availableWidth = row.clientWidth;
      const children = Array.from(measure.children) as HTMLElement[];
      const tagWidths = children.slice(0, footerTags.length).map((child) => child.offsetWidth);
      const priceWidth = renewalPrice ? (children[footerTags.length]?.offsetWidth ?? 0) : 0;

      let usedWidth = renewalPrice ? priceWidth : 0;
      let nextVisibleCount = 0;

      for (const width of tagWidths) {
        const nextWidth = usedWidth + (usedWidth > 0 ? gap : 0) + width;
        if (nextWidth > availableWidth) break;
        usedWidth = nextWidth;
        nextVisibleCount += 1;
      }

      // 绝不塌成空行:就算第一个 tag 比价格 chip 之后剩的空间还宽,也照样显示,交给 CSS 省略号截断。
      if (nextVisibleCount === 0 && tagWidths.length > 0) nextVisibleCount = 1;

      setVisibleTagCount((current) =>
        current === nextVisibleCount ? current : nextVisibleCount,
      );
    };

    return observeFooterRow(row, updateVisibleTags);
  }, [footerTags, renewalPrice]);

  return (
    <div className="server-card-footer">
      <div className="server-card-meta-single">
        <FooterStat
          icon={<Calendar size={13} strokeWidth={2} />}
          label={t("到期")}
          value={expire.value}
          unit={expire.unit}
          color={expireColor}
        />
      </div>
      {(footerTags.length > 0 || renewalPrice) && (
        <>
          <div className="dstatus-tags-row" ref={rowRef} title={footerTags.length > 0 ? tagTitle : undefined}>
            {visibleTags.map((tag, index) => (
              <FooterTagChip key={`${tag.label}-${index}`} tag={tag} />
            ))}
            {renewalPrice && <FooterPriceChip renewalPrice={renewalPrice} titled />}
          </div>
          <div className="dstatus-tags-row dstatus-tags-measure" ref={measureRef} aria-hidden>
            {footerTags.map((tag, index) => (
              <FooterTagChip key={`${tag.label}-${index}`} tag={tag} />
            ))}
            {renewalPrice && <FooterPriceChip renewalPrice={renewalPrice} />}
          </div>
        </>
      )}
    </div>
  );
}

function TrafficDotStrip({
  samples,
  color,
  redrawKey,
}: {
  samples: TrafficTrendSample[];
  color: string;
  redrawKey: string;
}) {
  // 除非 traffic samples(缓存的 store 快照)或 color 变了,否则保持稳定,
  // 这样 canvas 只在趋势真的变动时才重绘。
  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      if (samples.length === 0) return;
      const slotWidth = width / samples.length;
      // 一次性归一化:safeCanvasColor 解析 var() 并把 hsl() 转成 rgb(),所以
      // baseColor/inactiveColor 对 canvas 安全,mixSrgbTowardWhite 的 hex 输出也是 ——
      // 下面循环里不需要再逐点归一化颜色。
      const baseColor = safeCanvasColor(color);
      const inactiveColor = safeCanvasColor("var(--progress-bg)");

      samples.forEach((sample, index) => {
        const hasTraffic = sample.value > 0;
        const scale = hasTraffic ? 0.72 + sample.level * 0.82 : 0.46;
        const radius = 2 * scale;
        // 用 JS 做 sRGB 混色(不用 canvas 的 color-mix() 字符串,老 WebKit 不认)。
        const tone = hasTraffic
          ? mixSrgbTowardWhite(baseColor, (68 + sample.level * 20) / 100)
          : inactiveColor;
        const x = index * slotWidth + slotWidth / 2;
        const y = height / 2;

        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = tone;
        ctx.globalAlpha = hasTraffic ? Math.min(1, sample.opacity + 0.05) : 0.46;
        ctx.fill();
      });

      ctx.globalAlpha = 1;
    },
    [samples, color],
  );

  return (
    <CanvasStrip
      className="traffic-dot-strip"
      height={10}
      redrawKey={redrawKey}
      draw={draw}
    />
  );
}

function FooterStat({
  icon,
  label,
  value,
  unit,
  color,
}: {
  label: string;
  value: string;
  unit?: string;
  color: string;
  icon: ReactNode;
}) {
  return (
    <div className="server-card-meta">
      <div className="server-card-meta-label">
        {icon}
        <span>{label}</span>
      </div>
      <span className="server-card-meta-value tabular" style={{ color }}>
        {value}
        {unit && <span className="server-card-meta-unit">{unit}</span>}
      </span>
    </div>
  );
}
