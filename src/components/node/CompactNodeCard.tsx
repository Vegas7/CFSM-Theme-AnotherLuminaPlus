import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpFromLine,
  Calendar,
  CircleDollarSign,
  Clock3,
  Cpu,
  Database,
  Gauge,
  HardDrive,
  MemoryStick,
  RefreshCw,
  Unplug,
} from "lucide-react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { OsLogo } from "@/components/ui/OsLogo";
import { useNodeCardModel } from "@/hooks/useNodeCardModel";
import { useOverriddenMetricColors, type MetricColorKey } from "@/hooks/useMetricColors";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { formatBytes, formatBytesParts } from "@/utils/format";
import { AnimatedRateText } from "./AnimatedRateText";
import { splitRenewalPriceParts } from "@/utils/billing";
import {
  buildTrafficHeatSpectrum,
  computeLatencyBaseline,
  resolveMetricPaint,
  resolveThresholdColor,
  resolveTrafficQuotaColor,
  speedRateColorFromBytes,
  speedRateValueColor,
} from "@/utils/metricTone";
import { supportsFineHover } from "@/utils/mediaQuery";
import { formatHealthBucketTooltip } from "./pingBucketText";
import { HealthBucketTooltip } from "./HealthBucketTooltip";
import { PingSparklineChart } from "./PingSparkline";
import { resolveTouchBucketIndex, TOUCH_BUCKET_HOLD_MS } from "./touchBucketPick";
import { MultiPingStatus } from "./MultiPingStatus";
import {
  formatCompactBillingCycle,
  formatCompactExpireParts,
  formatCompactPercent,
  formatCompactUptimeParts,
  healthBarSlotModel,
  joinTagTitle,
  nodeDetailLinkLabels,
  pingEmptyLabels,
  shortOsPillLabel,
  TRAFFIC_SLIVER_RATIO,
} from "./nodeCardShared";
import { IpStackBadges } from "./IpStackBadges";
import { nodeDetailPath, useNodeDetailClick } from "./useNodeDetailClick";
import { MetricDetailTip, useMetricDetailTip } from "./MetricDetailTip";
import type {
  NodeInfo,
  NodeMetrics,
  PingOverviewBucket,
  PingOverviewItem,
  TrafficTrendSample,
} from "@/types/cfsm";
import type { ByteRateDisplay } from "@/utils/format";
import type { TrafficDisplay } from "@/utils/traffic";
import { t, useLang } from "@/i18n";

const TRAFFIC_DOT_COUNT = 16;
const HEALTH_BAR_COUNT = 18;

type CompactNode = NodeInfo & NodeMetrics;
type CompactTag = { label: string; color: string };
type CompactExpire = { value: string; unit: string };

function clamp01(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function CompactGauge({
  icon,
  label,
  value,
  detail,
  color,
  fraction,
  alertValueColor,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail?: string;
  color: string;
  fraction: number;
  alertValueColor?: string;
}) {
  // 单元素分段条:填充用一个 hard-stop 渐变到 fraction 处,再叠一个重复 mask 打出
  // 18 个段间空隙。替代了 18 个逐段 <span>(每卡 ×4 个 gauge)—— 那些 span 在每个
  // 屏外卡片上每 tick 的 reconcile + 样式重算曾是渲染开销大头。
  const style = {
    "--compact-gauge-color": color,
    "--compact-gauge-fill": `${clamp01(fraction) * 100}%`,
  } as CSSProperties;
  const tip = useMetricDetailTip();

  return (
    <div
      className="compact-node-gauge"
      style={style}
      data-tip-open={detail && tip.open ? "true" : undefined}
      {...(detail ? tip.handlers : undefined)}
    >
      {detail && tip.open && <MetricDetailTip text={detail} />}
      <div className="compact-node-gauge-head">
        <span className="compact-node-gauge-label">
          {icon}
          <span>{label}</span>
        </span>
        <strong className="tabular" style={alertValueColor ? { color: alertValueColor } : undefined}>{value}</strong>
      </div>
      <div className="compact-node-gauge-track" aria-hidden />
    </div>
  );
}

function CompactInfoTile({
  label,
  eyebrow,
  liveDot = false,
  color,
  children,
}: {
  label: string;
  eyebrow?: string;
  liveDot?: boolean;
  color: string;
  children: ReactNode;
}) {
  const style = { "--compact-info-color": color } as CSSProperties;

  return (
    <div
      className="compact-node-info-tile"
      style={style}
      aria-label={label}
    >
      {eyebrow && (
        <span className="compact-node-info-eyebrow" aria-hidden="true">
          {liveDot && <span className="compact-node-live-dot" />}
          <span>{eyebrow}</span>
        </span>
      )}
      <span className="compact-node-info-content">{children}</span>
    </div>
  );
}

function CompactTrafficPulse({
  up,
  down,
}: {
  up: TrafficTrendSample[];
  down: TrafficTrendSample[];
}) {
  const upSelected = up.slice(-TRAFFIC_DOT_COUNT);
  const downSelected = down.slice(-TRAFFIC_DOT_COUNT);
  const upPadding = Math.max(0, TRAFFIC_DOT_COUNT - upSelected.length);
  const downPadding = Math.max(0, TRAFFIC_DOT_COUNT - downSelected.length);

  return (
    <span className="compact-node-traffic-pulse" aria-hidden>
      {Array.from({ length: TRAFFIC_DOT_COUNT }, (_, index) => {
        const upSample = index < upPadding ? null : upSelected[index - upPadding];
        const downSample = index < downPadding ? null : downSelected[index - downPadding];
        const upValue = upSample?.value ?? 0;
        const downValue = downSample?.value ?? 0;
        const active = upValue > 0 || downValue > 0;
        const level = Math.max(upSample?.level ?? 0, downSample?.level ?? 0);
        // 每点按其主方向(上/下取大)速率的单位档上色,与大卡的速度档色一致;大小/透明度仍按 level。
        // 仅活跃点计算颜色,空闲点直接用中性色,省掉无谓的 formatByteRate。
        const style = {
          "--compact-traffic-dot-color": active
            ? speedRateColorFromBytes(Math.max(upValue, downValue))
            : "var(--progress-bg)",
          "--compact-traffic-dot-scale": active ? `${0.68 + level * 0.62}` : "0.48",
          opacity: active ? 0.5 + level * 0.42 : 0.38,
        } as CSSProperties;

        return (
          <span
            key={index}
            data-active={active ? "true" : "false"}
            style={style}
          />
        );
      })}
    </span>
  );
}

function CompactInfoRow({
  icon,
  label,
  prefix,
  value,
  unit,
  tightUnit,
  iconColor,
  valueColor,
  animatedBytes,
}: {
  icon?: ReactNode;
  label?: string;
  prefix?: string;
  value: string;
  unit?: string;
  tightUnit?: boolean;
  iconColor?: string;
  valueColor?: string;
  animatedBytes?: number;
}) {
  const style =
    iconColor || valueColor
      ? ({
          ...(iconColor ? { "--compact-info-icon-color": iconColor } : {}),
          ...(valueColor ? { "--compact-info-value-color": valueColor } : {}),
        } as CSSProperties)
      : undefined;

  return (
    <span className="compact-node-info-row" style={style}>
      <span className="compact-node-info-row-label">
        {icon}
        {label && <span>{label}</span>}
      </span>
      <strong className="compact-node-info-row-value tabular">
        {prefix && <small className="compact-node-info-row-prefix">{prefix}</small>}
        {animatedBytes != null ? (
          <AnimatedRateText bytes={animatedBytes} unitAs="small" tightUnit={tightUnit} />
        ) : (
          <>
            {value}
            {unit && <small data-tight={tightUnit ? "true" : undefined}>{unit}</small>}
          </>
        )}
      </strong>
    </span>
  );
}

function HealthBars({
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
  const bars = buckets.slice(-HEALTH_BAR_COUNT);
  const useAbsoluteColor = pingLatencyColorMode === "fixed";
  const baselineLatencyMs = useMemo(
    () =>
      kind === "latency" && !useAbsoluteColor
        ? computeLatencyBaseline(bars.map((bucket) => bucket.value))
        : null,
    [bars, kind, useAbsoluteColor],
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const touchHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const activeIndex = hoveredIndex ?? selectedIndex;
  const activeBucket = activeIndex == null ? null : bars[activeIndex] ?? null;
  const activeTooltip = activeBucket ? formatHealthBucketTooltip(activeBucket, kind) : null;
  const activeSlotColor = activeBucket
    ? healthBarSlotModel(activeBucket, kind, {
        latencyThresholds: pingLatencyThresholds,
        latencyColors: pingLatencyColors,
        lossThresholds: pingLossThresholds,
        lossColors: pingLossColors,
        baselineLatencyMs,
        smartCeilingMs: pingLatencySmartCeiling,
        absoluteColor: useAbsoluteColor,
      }).color
    : undefined;

  const selectIndex = (next: number) => {
    if (bars.length === 0) return;
    setSelectedIndex(Math.max(0, Math.min(bars.length - 1, next)));
  };

  useEffect(
    () => () => {
      if (touchHoldTimerRef.current != null) clearTimeout(touchHoldTimerRef.current);
    },
    [],
  );

  /** 触屏：按在哪儿就选哪根柱子，命中判定挂在容器上（口径见 `touchBucketPick`）。 */
  const handleTouchPick = (clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const next = resolveTouchBucketIndex(clientX, rect, bars.length);
    if (next == null) return;
    selectIndex(next);
    if (touchHoldTimerRef.current != null) clearTimeout(touchHoldTimerRef.current);
    touchHoldTimerRef.current = setTimeout(() => {
      touchHoldTimerRef.current = null;
      setSelectedIndex(null);
    }, TOUCH_BUCKET_HOLD_MS);
  };

  return (
    <div
      ref={containerRef}
      className="compact-node-health-bars"
      data-kind={kind}
      tabIndex={0}
      role="group"
      aria-label={t(kind === "latency" ? "延迟历史{tip}，使用左右方向键查看" : "丢包历史{tip}，使用左右方向键查看", { tip: activeTooltip ? `${t("，")}${activeTooltip}` : "" })}
      onFocus={() => {
        if (!supportsFineHover()) return;
        if (selectedIndex == null) selectIndex(bars.length - 1);
      }}
      onBlur={() => {
        setHoveredIndex(null);
        setSelectedIndex(null);
      }}
      onPointerDown={(event) => {
        // 精细指针照旧走 hover / 点选那一套（下面每根柱子自己的 onClick）。
        if (supportsFineHover(event.pointerType)) return;
        handleTouchPick(event.clientX);
      }}
      onPointerMove={(event) => {
        // 手指按着横向划过去时跟随；没按着不动它（触屏没有悬停）。
        if (supportsFineHover(event.pointerType) || event.buttons === 0) return;
        handleTouchPick(event.clientX);
      }}
      onKeyDown={(event) => {
        const current = selectedIndex ?? bars.length - 1;
        if (event.key === "ArrowLeft") selectIndex(current - 1);
        else if (event.key === "ArrowRight") selectIndex(current + 1);
        else if (event.key === "Home") selectIndex(0);
        else if (event.key === "End") selectIndex(bars.length - 1);
        else return;
        event.preventDefault();
      }}
    >
      <HealthBucketTooltip
        bucket={activeBucket}
        kind={kind}
        color={activeSlotColor}
        index={activeIndex}
        count={bars.length}
      />
      {bars.map((bucket, index) => {
        const slot = healthBarSlotModel(bucket, kind, {
          latencyThresholds: pingLatencyThresholds,
          latencyColors: pingLatencyColors,
          lossThresholds: pingLossThresholds,
          lossColors: pingLossColors,
          baselineLatencyMs,
          smartCeilingMs: pingLatencySmartCeiling,
          absoluteColor: useAbsoluteColor,
        });
        const style = {
          "--compact-health-height": `${slot.heightFraction * 100}%`,
          "--compact-health-color": slot.color,
          opacity: slot.alpha,
        } as CSSProperties;

        return (
          <span
            key={`${bucket.index}-${index}`}
            className="compact-node-health-bar"
            style={style}
            data-selected={selectedIndex === index ? "true" : "false"}
            aria-hidden="true"
            onPointerEnter={(event) => {
              if (supportsFineHover(event.pointerType)) setHoveredIndex(index);
            }}
            onPointerLeave={() => setHoveredIndex(null)}
            onClick={() => {
              if (!supportsFineHover()) return;
              containerRef.current?.focus({ preventScroll: true });
              setSelectedIndex(index);
            }}
          />
        );
      })}
    </div>
  );
}

function CompactHealthItem({
  icon,
  label,
  value,
  unit,
  color,
  children,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  unit?: string;
  color: string;
  children: ReactNode;
}) {
  return (
    <div className="compact-node-health-item">
      <div className="compact-node-health-head">
        <span className="compact-node-health-label">
          {icon}
          {label}
        </span>
        <strong className="compact-node-health-value tabular" style={{ color }}>
          {value}
          {unit && <small>{unit}</small>}
        </strong>
      </div>
      {children}
    </div>
  );
}

function CompactNodeHeader({
  node,
  osName,
  uptime,
}: {
  node: CompactNode;
  osName: string;
  uptime?: { label: string; value: string; unit: string; full: string } | null;
}) {
  const detailLabels = nodeDetailLinkLabels(node.name, osName);
  const osPillLabel = shortOsPillLabel(osName);
  return (
    <header className="compact-node-header">
      <div className="compact-node-title-wrap">
        <div className="compact-node-title-row">
          <Flag region={node.region} size={15} />
          <Link
            to={nodeDetailPath(node.uuid)}
            className="compact-node-title"
            title={node.name}
          >
            {node.name}
          </Link>
        </div>
      </div>
      <div className="compact-node-actions">
        {uptime && (
          <span className="compact-node-uptime-pill tabular" title={uptime.full}>
            {uptime.value}
            {uptime.unit}
          </span>
        )}
        {/* 方案 C：与在线天数同高同圆角的 22px 胶囊徽标，无独立方形悬停框（整张卡片可点进详情）。 */}
        <span
          className={clsx("compact-node-os-pill", !osPillLabel && "is-icon-only")}
          title={detailLabels.title}
          role="img"
          aria-label={detailLabels.ariaLabel}
        >
          <OsLogo value={node.os} size={13} />
          {osPillLabel && <span className="compact-node-os-name">{osPillLabel}</span>}
        </span>
      </div>
    </header>
  );
}

function CompactNodeChips({
  subtitle,
  tags,
  ipv4,
  ipv6,
}: {
  subtitle: string;
  tags: CompactTag[];
  ipv4?: string | null;
  ipv6?: string | null;
}) {
  // 完整 tag 列表挂在 lane 的 tooltip 上;chip 不带自己的 title,hover 会穿透到 lane 上 ——
  // 被裁剪 lane 折行挤出去的 tag 就靠这个保持可见,不用显示"+N"角标。
  const tagTitle = joinTagTitle(tags);

  return (
    <div className="compact-node-chip-row">
      {subtitle && (
        <span className="compact-node-subtitle" title={subtitle}>
          {subtitle}
        </span>
      )}
      <IpStackBadges ipv4={ipv4} ipv6={ipv6} />
      {tags.length > 0 && (
        <div className="compact-node-tag-lane" title={tagTitle}>
          {tags.map((tag, index) => (
            <span
              key={`${tag.label}-${index}`}
              className="compact-node-tag"
              data-tag={tag.color}
            >
              {tag.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function CompactNodeVitals({
  node,
  loadFraction,
  overriddenColors,
}: {
  node: CompactNode;
  loadFraction: number;
  overriddenColors: ReadonlySet<MetricColorKey>;
}) {
  const cpuFrac = node.cpuPct / 100;
  const ramFrac = node.ramPct / 100;
  const diskFrac = node.diskPct / 100;
  const cpuPaint = resolveMetricPaint("--progress-cpu", cpuFrac, overriddenColors.has("cpu"));
  const ramPaint = resolveMetricPaint("--progress-memory", ramFrac, overriddenColors.has("memory"));
  const diskPaint = resolveMetricPaint("--progress-disk", diskFrac, overriddenColors.has("disk"));
  const loadPaint = resolveMetricPaint("--progress-load", loadFraction, overriddenColors.has("load"));
  return (
    <div className="compact-node-vitals">
      <CompactGauge
        icon={<Cpu size={12} />}
        label="CPU"
        value={formatCompactPercent(node.cpuPct)}
        detail={`${node.cpuPct.toFixed(2)}% · ${t("{n} 核", { n: node.cpu_cores || 0 })}`}
        fraction={cpuFrac}
        color={cpuPaint}
        alertValueColor={!overriddenColors.has("cpu") && cpuFrac >= 0.8 ? cpuPaint : undefined}
      />
      <CompactGauge
        icon={<MemoryStick size={12} />}
        label={t("内存")}
        value={formatCompactPercent(node.ramPct)}
        detail={`${formatBytes(node.ramUsed)} / ${formatBytes(node.ramTotal)}`}
        fraction={ramFrac}
        color={ramPaint}
        alertValueColor={!overriddenColors.has("memory") && ramFrac >= 0.8 ? ramPaint : undefined}
      />
      <CompactGauge
        icon={<HardDrive size={12} />}
        label={t("磁盘")}
        value={formatCompactPercent(node.diskPct)}
        detail={`${formatBytes(node.diskUsed)} / ${formatBytes(node.diskTotal)}`}
        fraction={diskFrac}
        color={diskPaint}
        alertValueColor={!overriddenColors.has("disk") && diskFrac >= 0.8 ? diskPaint : undefined}
      />
      <CompactGauge
        icon={<Gauge size={12} />}
        label={t("负载")}
        value={node.load1.toFixed(2)}
        detail={`${node.load1.toFixed(2)} / ${node.load5.toFixed(2)} / ${node.load15.toFixed(2)}`}
        fraction={loadFraction}
        color={loadPaint}
        alertValueColor={!overriddenColors.has("load") && loadFraction >= 0.8 ? loadPaint : undefined}
      />
    </div>
  );
}

function CompactNodeInfoStrip({
  node,
  trafficTrend,
  upRate,
  downRate,
  showTrafficTotal,
  showBilling,
  showConnections,
  expire,
  expireColor,
  renewalPrice,
  isPriceVisible = true,
}: {
  node: CompactNode;
  trafficTrend: { up: TrafficTrendSample[]; down: TrafficTrendSample[] };
  upRate: ByteRateDisplay;
  downRate: ByteRateDisplay;
  showTrafficTotal: boolean;
  showBilling: boolean;
  showConnections: boolean;
  expire: CompactExpire;
  expireColor: string;
  renewalPrice: string | null;
  isPriceVisible?: boolean;
}) {
  const infoTileCount =
    1 + (showTrafficTotal ? 1 : 0) + (showBilling ? 1 : 0) + (showConnections ? 1 : 0);
  const upTotal = formatBytesParts(node.trafficUpMonthly);
  const downTotal = formatBytesParts(node.trafficDownMonthly);
  const expireParts = formatCompactExpireParts(expire);
  const priceText = renewalPrice || (node.price === 0 || node.price === -1 ? t("免费") : "—");
  const priceParts = splitRenewalPriceParts(priceText);

  return (
    <div
      className="compact-node-info-strip"
      style={{ "--compact-info-columns": infoTileCount } as CSSProperties}
    >
      <CompactInfoTile
        label={t("实时速率")}
        eyebrow={t("实时")}
        liveDot
        color="var(--text-tertiary)"
      >
        <CompactInfoRow
          icon={<ArrowUp size={11} strokeWidth={2.3} />}
          value={upRate.value}
          unit={upRate.unit}
          animatedBytes={node.netUp}
          valueColor={speedRateValueColor(upRate.unit, node.netUp)}
        />
        <CompactInfoRow
          icon={<ArrowDown size={11} strokeWidth={2.3} />}
          value={downRate.value}
          unit={downRate.unit}
          animatedBytes={node.netDown}
          valueColor={speedRateValueColor(downRate.unit, node.netDown)}
        />
        <CompactTrafficPulse up={trafficTrend.up} down={trafficTrend.down} />
      </CompactInfoTile>
      {showTrafficTotal && (
        <CompactInfoTile
          // 本计费周期的用量（按重置日清零），和下面流量进度条同一口径，不是开机以来的累计。
          label={t("本期流量")}
          eyebrow={t("本期")}
          color="var(--text-tertiary)"
        >
          <CompactInfoRow
            icon={(
              <ArrowUpFromLine
                size={11}
                strokeWidth={2.2}
                aria-label={t("上行")}
              />
            )}
            value={upTotal.value}
            unit={upTotal.unit}
          />
          <CompactInfoRow
            icon={(
              <ArrowDownToLine
                size={11}
                strokeWidth={2.2}
                aria-label={t("下行")}
              />
            )}
            value={downTotal.value}
            unit={downTotal.unit}
          />
        </CompactInfoTile>
      )}
      {showBilling && (
        <CompactInfoTile
          label={t("费用到期")}
          eyebrow={t("账单")}
          color="var(--text-tertiary)"
        >
          <CompactInfoRow
            icon={<Calendar size={11} strokeWidth={2.1} />}
            prefix={expireParts.prefix}
            value={expireParts.value}
            unit={expireParts.unit}
            tightUnit
            valueColor={expireColor}
          />
          {isPriceVisible ? (
            <CompactInfoRow
              icon={<CircleDollarSign size={11} strokeWidth={2.2} />}
              // 官方数据规范：0 或 -1 为免费，空白表示未设置（未设置时显示破折号或留空）。
              value={priceParts.value}
              unit={priceParts.unit}
              tightUnit
              valueColor={renewalPrice || node.price === 0 || node.price === -1 ? undefined : "var(--text-tertiary)"}
            />
          ) : (
            <CompactInfoRow
              icon={<RefreshCw size={11} strokeWidth={2.2} />}
              // 当价格不可见时（未向访客公开或管理员临时隐藏），第二行显示极简付费周期（如 年付/月付）
              value={formatCompactBillingCycle(node.billing_cycle, node.price)}
              valueColor="var(--text-tertiary)"
            />
          )}
        </CompactInfoTile>
      )}
      {showConnections && (
        <CompactInfoTile
          label={t("连接数")}
          eyebrow={t("连接", undefined, "compact")}
          color="var(--text-tertiary)"
        >
          <CompactInfoRow
            label="TCP"
            value={node.connectionsTcp.toLocaleString()}
          />
          <CompactInfoRow
            label="UDP"
            value={node.connectionsUdp.toLocaleString()}
          />
        </CompactInfoTile>
      )}
    </div>
  );
}

// 流量阈值条:label + used / limit 同一行(紧凑卡片很挤,这里省掉剩余量),
// 用单元素热力填充(无 canvas、无逐段 span)复用 gauge 轨道,保持每 tick 低开销。
function CompactTrafficBar({
  traffic,
  uptime,
  trafficHeatSpectrum,
  trafficIconColor,
}: {
  traffic: TrafficDisplay;
  uptime: { label: string; value: string; unit: string; full: string } | null;
  trafficHeatSpectrum?: string;
  trafficIconColor?: string;
}) {
  // 用量非零但极小时,下限填充"一段的 TRAFFIC_SLIVER_RATIO"(段内一道细边),而不是整段——
  // 否则低用量节点(如 0.01%)会被夸张成快 5.6%。fraction 为 0 时保持全灭。
  const fillFraction =
    traffic.fraction > 0
      ? Math.max(clamp01(traffic.fraction), TRAFFIC_SLIVER_RATIO / 18)
      : 0;
  const usedAlertColor =
    traffic.fraction >= 0.8 ? resolveThresholdColor(traffic.fraction) : undefined;
  const style = {
    "--compact-gauge-color": trafficIconColor ?? traffic.color,
    "--compact-gauge-fill": `${fillFraction * 100}%`,
    ...(trafficHeatSpectrum ? { "--traffic-heat-spectrum": trafficHeatSpectrum } : {}),
  } as CSSProperties;
  const usageNode = (
    <span className="compact-node-traffic-value">
      <strong
        className="compact-node-traffic-used"
        style={usedAlertColor ? { color: usedAlertColor } : undefined}
      >
        {traffic.usedValue}
      </strong>
      {` ${traffic.usedUnit} / ${traffic.limitLabel}`}
    </span>
  );

  return (
    <div
      className="compact-node-traffic"
      style={style}
      title={`${t("流量")} · ${traffic.typeLabel} · ${traffic.detail}${uptime ? ` · ${uptime.full}` : ""}`}
    >
      <div className={clsx("compact-node-traffic-body", uptime && "has-uptime")}>
        {uptime ? (
          <>
            <span className="compact-node-traffic-label">
              <Database size={12} strokeWidth={2.1} />
              <span>{t("流量")}</span>
            </span>
            <div className="compact-node-gauge-track" aria-hidden />
            <span className="compact-node-traffic-uptime">
              <span className="compact-node-traffic-uptime-label">{uptime.label}</span>
              <span>{uptime.value}</span>
              {uptime.unit && <small className="compact-node-traffic-uptime-unit">{uptime.unit}</small>}
            </span>
            {usageNode}
          </>
        ) : (
          <>
            <div className="compact-node-traffic-head">
              <span className="compact-node-traffic-label">
                <Database size={12} strokeWidth={2.1} />
                <span>{t("流量")}</span>
              </span>
              {usageNode}
            </div>
            <div className="compact-node-gauge-track" aria-hidden />
          </>
        )}
      </div>
    </div>
  );
}

// memo:每个 prop 都源自 ping,在父卡片每 ~1s 指标 tick 重渲染时引用稳定(ping 数据
// ~60s 才刷新一次),所以在 ping 数据真正变化前,跳过重渲染 latency/loss HealthBars
// 这棵子树 —— 它是每 tick DOM 开销的大头。
const CompactNodeHealth = memo(function CompactNodeHealth({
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
  // 已绑定但无样本时显示"无样本",未绑定时显示"未配置" —— 见 pingEmptyLabels。
  const { text: emptyText } = pingEmptyLabels(
    hasRealHomepagePingBinding,
    pingLoading,
    pingError,
  );
  return (
    <div
      className="compact-node-bottom"
      data-detail-click="off"
      data-ping-state={ping.loadState ?? "ready"}
      title={
        pingError && (ping.lastValue != null || ping.loss != null)
          ? t("首页 Ping 刷新失败，显示上次数据")
          : undefined
      }
    >
      <CompactHealthItem
        icon={<Clock3 size={12} />}
        label={t("延迟")}
        value={ping.lastValue != null ? Math.round(ping.lastValue).toString() : emptyText}
        unit={ping.lastValue != null ? "ms" : undefined}
        color={latencyColor}
      >
        {pingStyle === "line" ? (
          <PingSparklineChart buckets={pingBuckets} value={ping.lastValue} height={16} />
        ) : (
          <HealthBars buckets={pingBuckets} kind="latency" />
        )}
      </CompactHealthItem>
      <CompactHealthItem
        icon={<Unplug size={12} />}
        label={t("丢包")}
        value={ping.loss != null ? ping.loss.toFixed(1) : emptyText}
        unit={ping.loss != null ? "%" : undefined}
        color={lossColor}
      >
        {pingStyle === "line" ? (
          <PingSparklineChart buckets={pingBuckets} metric="loss" value={ping.loss} height={16} />
        ) : (
          <HealthBars buckets={pingBuckets} kind="loss" />
        )}
      </CompactHealthItem>
    </div>
  );
});

export const CompactNodeCard = memo(function CompactNodeCard({
  uuid,
}: {
  uuid: string;
}) {
  useLang();
  const overriddenColors = useOverriddenMetricColors();
  const model = useNodeCardModel(uuid, {
    pingBucketCount: HEALTH_BAR_COUNT,
    includeMultiPing: true,
  });
  const themeSettings = useThemeSettings();
  const detailClick = useNodeDetailClick(uuid);
  const trafficFraction = model.node ? model.traffic.fraction : 0;
  const trafficQuota = useMemo(
    () =>
      resolveTrafficQuotaColor(
        trafficFraction,
        themeSettings.trafficSpectrumMode,
        themeSettings.trafficSpectrumColors,
      ),
    [trafficFraction, themeSettings.trafficSpectrumColors, themeSettings.trafficSpectrumMode],
  );
  const trafficHeatSpectrum = useMemo(() => {
    if (trafficQuota.kind === "spectrum") {
      return buildTrafficHeatSpectrum(themeSettings.trafficSpectrumColors);
    }
    return `linear-gradient(to right, ${trafficQuota.color}, ${trafficQuota.color})`;
  }, [trafficQuota, themeSettings.trafficSpectrumColors]);
  const trafficIconColor =
    trafficQuota.kind === "solid" ? trafficQuota.color : undefined;

  if (!model.node) {
    return <div className="compact-node-card animate-pulse" aria-busy />;
  }

  const {
    node,
    traffic,
    trafficTrend,
    ping,
    pingBuckets,
    homepagePingLines,
    compactFooterTags: footerTags,
    subtitle,
    renewalPrice,
    isPriceVisible,
    expire,
    expireColor,
    upRate,
    downRate,
    isOffline,
    latencyColor,
    lossColor,
    loadFraction,
    hasRealHomepagePingBinding,
    pingLoading,
    pingError,
    osName,
  } = model;
  const showTrafficTotal = themeSettings.isReady && themeSettings.compactShowTrafficTotal;
  const showBilling = themeSettings.isReady && themeSettings.compactShowBilling;
  const showUptime = themeSettings.isReady && themeSettings.compactShowUptime;
  const showConnections = themeSettings.isReady && themeSettings.showConnections;
  // 开关关闭或节点离线时,完全跳过格式化工作。
  const uptimeParts = showUptime && !isOffline ? formatCompactUptimeParts(node.uptime) : null;


  return (
    <article
      id={`node-card-${uuid}`}
      className={clsx("compact-node-card is-detail-clickable", isOffline && "is-offline")}
      {...detailClick}
    >
      <div className="node-card-head-stack">
        <CompactNodeHeader
          node={node}
          osName={osName}
          uptime={uptimeParts}
        />
        <CompactNodeChips subtitle={subtitle} tags={footerTags} ipv4={node.ipv4} ipv6={node.ipv6} />
      </div>
      <CompactNodeVitals node={node} loadFraction={loadFraction} overriddenColors={overriddenColors} />
      <CompactNodeInfoStrip
        node={node}
        trafficTrend={trafficTrend}
        upRate={upRate}
        downRate={downRate}
        showTrafficTotal={showTrafficTotal}
        showBilling={showBilling}
        showConnections={showConnections}
        expire={expire}
        expireColor={expireColor}
        renewalPrice={renewalPrice}
        isPriceVisible={isPriceVisible}
      />
      <CompactTrafficBar
        traffic={traffic}
        uptime={null}
        trafficHeatSpectrum={trafficHeatSpectrum}
        trafficIconColor={trafficIconColor}
      />
      {homepagePingLines.length > 0 ? (
        <MultiPingStatus
          uuid={uuid}
          lines={homepagePingLines}
          density="compact"
          className="compact-node-bottom"
        />
      ) : (
        <CompactNodeHealth
          ping={ping}
          pingBuckets={pingBuckets}
          latencyColor={latencyColor}
          lossColor={lossColor}
          hasRealHomepagePingBinding={hasRealHomepagePingBinding}
          pingLoading={pingLoading}
          pingError={pingError}
        />
      )}
    </article>
  );
});
