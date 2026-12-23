import { memo, useCallback, useState, type Ref } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpFromLine, CircleDollarSign } from "lucide-react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { OsLogo } from "@/components/ui/OsLogo";
import { getLeavingItemStyle, type FlipRenderItem } from "@/hooks/useFlipGrid";
import type { FlipItemRect } from "@/utils/flipLayout";
import { useNodeCardModel } from "@/hooks/useNodeCardModel";
import { usePreferences } from "@/hooks/usePreferences";
import { useMetricColorsVersion, useOverriddenMetricColors } from "@/hooks/useMetricColors";
import { formatBytesParts } from "@/utils/format";
import { AnimatedRateText } from "./AnimatedRateText";
import { resolveMetricPaint, resolveThresholdColor, speedRateValueColor } from "@/utils/metricTone";
import { CanvasStrip, fillRoundedRect, safeCanvasColor } from "./CanvasStrip";
import { LatencyBars } from "./LatencyBars";
import { HealthBucketTooltip } from "./HealthBucketTooltip";
import { PingSparkline } from "./PingSparkline";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { formatOsLabel, joinTagTitle, nodeDetailLinkLabels, shortOsPillLabel } from "./nodeCardShared";
import { useNodeDetailPrefetch } from "./useNodeDetailClick";
import type { PingOverviewTaskLoadState } from "@/types/cfsm";
import { HOMEPAGE_PING_BUCKET_COUNT } from "@/hooks/usePingOverview";
import { t, useLang } from "@/i18n";

function clamp01(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

function pctText(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "0";
  return value >= 10 ? Math.round(value).toString() : value.toFixed(1);
}

type ListPingState = PingOverviewTaskLoadState | "unconfigured";

export function resolveListPingState(
  loadState: PingOverviewTaskLoadState | undefined,
  hasRealHomepagePingBinding: boolean,
  pingIsAssigned: boolean,
): ListPingState {
  if (!hasRealHomepagePingBinding && !pingIsAssigned) return "unconfigured";
  return loadState ?? (pingIsAssigned ? "ready" : "pending");
}

export function formatListPingStatus(
  latency: number | null,
  state: ListPingState,
) {
  const roundedLatency = latency == null ? null : Math.round(latency);
  const value = roundedLatency == null ? null : t("{n} 毫秒", { n: roundedLatency });
  if (value != null) {
    if (state === "error") {
      return {
        visibleText: `${roundedLatency}`,
        title: t("首页 Ping 刷新失败，显示上次数据"),
        ariaText: t("{value}，首页 Ping 刷新失败，显示上次数据", { value }),
      };
    }
    if (state === "pending") {
      return {
        visibleText: `${roundedLatency}`,
        title: t("首页 Ping 正在刷新，显示上次数据"),
        ariaText: t("{value}，首页 Ping 正在刷新，显示上次数据", { value }),
      };
    }
    return {
      visibleText: `${roundedLatency}`,
      title: `${value}`,
      ariaText: value,
    };
  }

  switch (state) {
    case "unconfigured":
      return {
        visibleText: t("未配置"),
        title: t("未配置首页 Ping"),
        ariaText: t("未配置首页 Ping"),
      };
    case "pending":
      return {
        visibleText: t("加载中"),
        title: t("正在加载首页 Ping"),
        ariaText: t("首页 Ping 加载中"),
      };
    case "error":
      return {
        visibleText: t("加载失败"),
        title: t("首页 Ping 加载失败"),
        ariaText: t("首页 Ping 加载失败"),
      };
    default:
      return {
        visibleText: t("无样本"),
        title: t("暂无有效 Ping 样本"),
        ariaText: t("无样本"),
      };
  }
}

// 细 canvas 连续圆角胶囊条 + 百分比，与卡片统一 iOS / macOS 视觉语言。
function ListGauge({
  value,
  fraction,
  paint,
  redrawKey,
  unit = "%",
  alertValueColor,
}: {
  value: string;
  fraction: number;
  paint: string;
  redrawKey: string;
  unit?: string;
  alertValueColor?: string;
}) {
  const clamped = clamp01(fraction);
  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const inactive = safeCanvasColor("var(--progress-bg)");
      const active = safeCanvasColor(paint);
      const radius = height / 2;
      ctx.globalAlpha = 1;
      ctx.fillStyle = inactive;
      fillRoundedRect(ctx, 0, 0, width, height, radius);
      if (clamped > 0) {
        const fillWidth = Math.max(height, width * clamped);
        ctx.fillStyle = active;
        fillRoundedRect(ctx, 0, 0, Math.min(width, fillWidth), height, radius);
      }
    },
    [clamped, paint],
  );
  return (
    <div className="node-list-gauge">
      <span
        className="node-list-gauge-value tabular"
        style={alertValueColor ? { color: alertValueColor } : undefined}
      >
        {value}
        {unit && <small>{unit}</small>}
      </span>
      <CanvasStrip className="node-list-gauge-track" height={5} redrawKey={redrawKey} draw={draw} />
    </div>
  );
}

// 一格两行的小堆叠(实时速率/在线到期共用):图标统一 Apple 蓝,数值默认主色或按语义着色。
function StackLine({
  icon,
  value,
  unit,
  color,
  animatedBytes,
}: {
  icon?: React.ReactNode;
  value: string;
  unit?: string;
  color?: string;
  animatedBytes?: number;
}) {
  return (
    <span className="node-list-line">
      {icon && <span className="node-list-line-icon">{icon}</span>}
      <span className="node-list-line-value tabular" style={color ? { color } : undefined}>
        {animatedBytes != null ? (
          <AnimatedRateText bytes={animatedBytes} unitAs="small" />
        ) : (
          <>
            {value}
            {unit && <small>{unit}</small>}
          </>
        )}
      </span>
    </span>
  );
}

// 网络列:当前延迟在上,聚合延迟柱状图在下(热力着色,与大卡同一视觉语言)。
function ListLatency({
  latency,
  loadState,
  hasRealHomepagePingBinding,
  pingIsAssigned,
  latencyColor,
  buckets,
  redrawKey,
}: {
  latency: number | null;
  loadState: PingOverviewTaskLoadState | undefined;
  hasRealHomepagePingBinding: boolean;
  pingIsAssigned: boolean;
  latencyColor: string;
  buckets: Parameters<typeof LatencyBars>[0]["buckets"];
  redrawKey: string;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const pingStyle = useThemeSettings().homepagePingStyle;
  const state = resolveListPingState(
    loadState,
    hasRealHomepagePingBinding,
    pingIsAssigned,
  );
  const status = formatListPingStatus(latency, state);
  const hoveredBucket = hoveredIndex == null ? null : (buckets[hoveredIndex] ?? null);

  return (
    <div
      className="node-list-latency"
      data-ping-state={state}
      aria-label={t("网络延迟 {value}", { value: status.ariaText })}
    >
      <span
        className="node-list-latency-value tabular"
        style={{ color: latencyColor }}
        title={status.title}
      >
        {status.visibleText}
        {latency != null && <small>ms</small>}
      </span>
      <span className="node-list-latency-bars">
        {pingStyle === "line" ? (
          <PingSparkline
            buckets={buckets}
            value={latency}
            height={16}
            onHoverIndex={setHoveredIndex}
          />
        ) : (
          <LatencyBars
            buckets={buckets}
            redrawKey={redrawKey}
            height={14}
            onHoverIndex={setHoveredIndex}
          />
        )}
        <HealthBucketTooltip
          bucket={hoveredBucket}
          kind="latency"
          color={latencyColor}
          index={hoveredIndex}
          count={buckets.length}
        />
      </span>
    </div>
  );
}

const NodeRow = memo(function NodeRow({
  uuid,
  leaving = null,
}: {
  uuid: string;
  leaving?: FlipItemRect | null;
}) {
  useLang();
  const { resolvedAppearance } = usePreferences();
  const colorsVersion = useMetricColorsVersion();
  const overriddenColors = useOverriddenMetricColors();
  const themeSettings = useThemeSettings();
  const redrawKey = `${resolvedAppearance}:${colorsVersion}`;
  const model = useNodeCardModel(uuid, {
    pingBucketCount: HOMEPAGE_PING_BUCKET_COUNT,
  });
  const detailPrefetch = useNodeDetailPrefetch(uuid);
  const leavingStyle = getLeavingItemStyle(leaving);

  if (!model.node) {
    return (
      <div
        data-flip-id={uuid}
        className={clsx("node-list-row is-loading", leaving && "is-flip-leaving")}
        style={leavingStyle}
        aria-busy
        aria-hidden={leaving ? true : undefined}
      />
    );
  }

  const {
    node,
    traffic,
    ping,
    pingBuckets,
    footerTags,
    expire,
    expireColor,
    uptime,
    renewalPrice,
    isPriceVisible,
    latencyColor,
    hasRealHomepagePingBinding,
    loadFraction,
    upRate,
    downRate,
    isOffline,
    osName,
  } = model;
  const listPingState = resolveListPingState(
    ping.loadState,
    hasRealHomepagePingBinding,
    ping.isAssigned,
  );
  const listPingStatus = formatListPingStatus(ping.lastValue, listPingState);
  const detailLabels = nodeDetailLinkLabels(node.name, osName);
  const usedPct = `${Math.round(clamp01(traffic.fraction) * 100)}%`;
  const rowLabel = [
    node.name,
    t("系统 {value}", { value: formatOsLabel(osName, node.os) }),
    `CPU ${pctText(node.cpuPct)}`,
    t("内存 {value}", { value: pctText(node.ramPct) }),
    t("磁盘 {value}", { value: pctText(node.diskPct) }),
    t("负载 {value}", { value: node.load1.toFixed(2) }),
    t("上行 {value}", { value: `${upRate.value}${upRate.unit}` }),
    t("下行 {value}", { value: `${downRate.value}${downRate.unit}` }),
    t("流量使用 {value}", { value: usedPct }),
    t("网络延迟 {value}", { value: listPingStatus.ariaText }),
    node.online === true ? t("在线") : node.online === false ? t("离线") : t("状态未知"),
    t("运行 {value}", { value: `${uptime.value}${uptime.unit}` }),
    t("到期 {value}", { value: `${expire.value}${expire.unit}` }),
    t("查看详情"),
  ].join(t("，"));

  return (
    <Link
      id={leaving ? undefined : `node-card-${uuid}`}
      data-flip-id={uuid}
      to={`/server/${encodeURIComponent(uuid)}`}
      className={clsx("node-list-row", isOffline && "is-offline", leaving && "is-flip-leaving")}
      style={leavingStyle}
      tabIndex={leaving ? -1 : undefined}
      aria-hidden={leaving ? true : undefined}
      title={detailLabels.title}
      aria-label={rowLabel}
      {...(leaving ? undefined : detailPrefetch)}
    >
      <div className="node-list-cell node-list-node">
        <div className="node-list-node-text">
          <div className="node-list-node-head">
            <Flag region={node.region} size={14} />
            <span className="node-list-name" title={node.name}>
              {node.name}
            </span>
          </div>
          {((isPriceVisible && renewalPrice) || footerTags.length > 0) && (
            <div className="node-list-chips" title={footerTags.length > 0 ? joinTagTitle(footerTags) : undefined}>
              {isPriceVisible && renewalPrice && (
                <span className="dstatus-price-chip">
                  <CircleDollarSign size={12} strokeWidth={2.2} />
                  {renewalPrice}
                </span>
              )}
              {footerTags.map((tag, index) => (
                <span
                  key={`${tag.label}-${index}`}
                  className="dstatus-tag-chip"
                  data-tag={tag.color}
                  style={{ background: "var(--tag-bg)", color: "var(--tag-fg)" }}
                >
                  {tag.label}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="node-list-cell col-os">
        <span className="node-list-os-pill" title={node.os || osName}>
          <OsLogo value={node.os} size={13} />
          <span className="node-list-os-name">
            {formatOsLabel(shortOsPillLabel(osName) || osName, node.os)}
          </span>
        </span>
      </div>

      {(() => {
        const cpuFrac = node.cpuPct / 100;
        const ramFrac = node.ramPct / 100;
        const diskFrac = node.diskPct / 100;
        const cpuPaint = resolveMetricPaint("--progress-cpu", cpuFrac, overriddenColors.has("cpu"));
        const ramPaint = resolveMetricPaint("--progress-memory", ramFrac, overriddenColors.has("memory"));
        const diskPaint = resolveMetricPaint("--progress-disk", diskFrac, overriddenColors.has("disk"));
        const loadPaint = resolveMetricPaint("--progress-load", loadFraction, overriddenColors.has("load"));
        return (
          <>
            <div className="node-list-cell col-metric">
              <ListGauge
                value={pctText(node.cpuPct)}
                fraction={cpuFrac}
                paint={cpuPaint}
                alertValueColor={!overriddenColors.has("cpu") && cpuFrac >= 0.8 ? cpuPaint : undefined}
                redrawKey={redrawKey}
              />
            </div>
            <div className="node-list-cell col-metric">
              <ListGauge
                value={pctText(node.ramPct)}
                fraction={ramFrac}
                paint={ramPaint}
                alertValueColor={!overriddenColors.has("memory") && ramFrac >= 0.8 ? ramPaint : undefined}
                redrawKey={redrawKey}
              />
            </div>
            <div className="node-list-cell col-metric">
              <ListGauge
                value={pctText(node.diskPct)}
                fraction={diskFrac}
                paint={diskPaint}
                alertValueColor={!overriddenColors.has("disk") && diskFrac >= 0.8 ? diskPaint : undefined}
                redrawKey={redrawKey}
              />
            </div>

            <div className="node-list-cell col-load">
              <ListGauge
                value={node.load1.toFixed(2)}
                unit=""
                fraction={loadFraction}
                paint={loadPaint}
                alertValueColor={!overriddenColors.has("load") && loadFraction >= 0.8 ? loadPaint : undefined}
                redrawKey={redrawKey}
              />
            </div>
          </>
        );
      })()}

      <div className="node-list-cell col-live node-list-stack">
        <StackLine
          icon={<ArrowUp size={11} strokeWidth={2.4} />}
          value={upRate.value}
          unit={upRate.unit}
          animatedBytes={node.netUp}
          color={speedRateValueColor(upRate.unit, node.netUp)}
        />
        <StackLine
          icon={<ArrowDown size={11} strokeWidth={2.4} />}
          value={downRate.value}
          unit={downRate.unit}
          animatedBytes={node.netDown}
          color={speedRateValueColor(downRate.unit, node.netDown)}
        />
      </div>

      <div
        className="node-list-cell col-traffic"
        title={t("本期流量 · 剩余 {remaining} · {detail}", { remaining: traffic.remainingLabel, detail: traffic.detail })}
      >
        {/* 本计费周期的上下行（按重置日清零），和右边的用量百分比同一口径。 */}
        <div className="node-list-traffic-rows">
          {(() => {
            const upTotal = formatBytesParts(node.trafficUpMonthly);
            const downTotal = formatBytesParts(node.trafficDownMonthly);
            return (
              <>
                <StackLine
                  icon={<ArrowUpFromLine size={11} strokeWidth={2.1} />}
                  value={upTotal.value}
                  unit={upTotal.unit}
                />
                <StackLine
                  icon={<ArrowDownToLine size={11} strokeWidth={2.1} />}
                  value={downTotal.value}
                  unit={downTotal.unit}
                />
              </>
            );
          })()}
        </div>
        <span
          className="node-list-traffic-quota"
          style={{
            color:
              themeSettings.trafficSpectrumMode === "apple"
                ? resolveThresholdColor(traffic.fraction)
                : traffic.color,
          }}
        >
          {usedPct}
        </span>
      </div>

      <div className="node-list-cell col-net">
        <ListLatency
          latency={ping.lastValue}
          loadState={ping.loadState}
          hasRealHomepagePingBinding={hasRealHomepagePingBinding}
          pingIsAssigned={ping.isAssigned}
          latencyColor={latencyColor}
          buckets={pingBuckets}
          redrawKey={redrawKey}
        />
      </div>

      <div className="node-list-cell col-life node-list-stack">
        {!isOffline && uptime.value !== "—" ? (
          <span className="node-list-uptime-pill tabular">
            {uptime.value}
            {uptime.unit}
          </span>
        ) : (
          <StackLine value={uptime.value} unit={uptime.unit} color="var(--text-secondary)" />
        )}
        <StackLine value={expire.value} unit={expire.unit} color={expireColor} />
      </div>
    </Link>
  );
});

export function NodeListView({
  items,
  listRef,
}: {
  items: readonly FlipRenderItem[];
  listRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div className="node-list-scroll">
      <div ref={listRef} className="node-list">
        <div className="node-list-row node-list-head" aria-hidden>
          <div className="node-list-cell node-list-node">{t("节点")}</div>
          <div className="node-list-cell col-os">{t("系统")}</div>
          <div className="node-list-cell col-metric">CPU</div>
          <div className="node-list-cell col-metric">{t("内存")}</div>
          <div className="node-list-cell col-metric">{t("磁盘")}</div>
          <div className="node-list-cell col-load">{t("负载")}</div>
          <div className="node-list-cell col-live">{t("实时")}</div>
          <div className="node-list-cell col-traffic">{t("流量")}</div>
          <div className="node-list-cell col-net">{t("网络")}</div>
          <div className="node-list-cell col-life">{t("在线 / 到期")}</div>
        </div>
        {items.map(({ uuid, leaving }) => (
          <NodeRow key={uuid} uuid={uuid} leaving={leaving} />
        ))}
      </div>
    </div>
  );
}
