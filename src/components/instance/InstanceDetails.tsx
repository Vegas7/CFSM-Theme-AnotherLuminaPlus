import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useHourlyClock } from "@/hooks/useClock";
import { useDetailLayoutMode } from "@/hooks/useIsMobileViewport";
import { useNodeMeta, useNodeMetrics } from "@/hooks/useNode";
import { usePriceVisibility } from "@/hooks/usePriceVisibility";
import { useSideColumn } from "@/hooks/useSideColumn";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { Flag } from "@/components/ui/Flag";
import {
  formatCompactBillingCycle,
  formatCompactExpireParts,
} from "@/components/node/nodeCardShared";
import { InstanceSwitcher } from "./InstanceSwitcher";
import { formatRenewalPrice } from "@/utils/billing";
import { getExpireTextColor } from "@/utils/expireStatus";
import {
  formatByteRate,
  formatBytes,
  formatExpireDays,
  formatUptimeDays,
  parseTags,
} from "@/utils/format";
import { useOverriddenMetricColors } from "@/hooks/useMetricColors";
import { resolveMetricPaint, resolveThresholdColor } from "@/utils/metricTone";
import { resolveTrafficUsage, trafficTypeLabel } from "@/utils/traffic";
import { t } from "@/i18n";

// Intl.DateTimeFormat 构造开销大，复用一个实例，别每次 metrics 更新都重建
const TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function InstanceDetails({
  uuid,
  backSlot,
}: {
  uuid: string;
  /** 返回按钮插槽（融入左侧规格栏顶部，省掉独立一行留白；iPhone Duo 侧栏模式下仍保留挂载供 portal 使用）。 */
  backSlot?: ReactNode;
}) {
  const meta = useNodeMeta(uuid);
  const metrics = useNodeMetrics(uuid);
  const overriddenColors = useOverriddenMetricColors();
  const { isPriceVisible } = usePriceVisibility();
  const { renewalReminderDays } = useThemeSettings();
  const now = useHourlyClock();
  const inSideColumn = useSideColumn() !== null;
  const layoutMode = useDetailLayoutMode();
  const isCompactTop = layoutMode !== "desktop";
  // 记录展开抽屉所属的节点 UUID：切到别的节点时自动回归收起，无需 effect setState。
  const [expandedUuid, setExpandedUuid] = useState<string | null>(null);
  const specsDrawerId = useId();

  if (!meta || !metrics) return null;

  const specsOpen = expandedUuid === uuid;
  const isOnline = metrics.online;
  const uptime = formatUptimeDays(metrics.uptime);
  const ramFraction = metrics.ramTotal > 0 ? Math.min(1, Math.max(0, metrics.ramUsed / metrics.ramTotal)) : 0;
  const diskFraction = metrics.diskTotal > 0 ? Math.min(1, Math.max(0, metrics.diskUsed / metrics.diskTotal)) : 0;
  // 按 traffic_limit_type (max/sum/up/down/min) 归并上下行，和卡片、后端保持一致——
  // 对非 "sum" 节点直接把上下行相加是错的。配额用按周期重置的月度累计值。
  const trafficUsage = resolveTrafficUsage(
    meta.traffic_limit_type,
    metrics.trafficUpMonthly,
    metrics.trafficDownMonthly,
    meta.traffic_limit,
  );
  const lastUpdated =
    metrics.updatedAt > 0 ? TIME_FORMATTER.format(metrics.updatedAt) : "—";
  const upRate = formatByteRate(metrics.netUp);
  const downRate = formatByteRate(metrics.netDown);
  const resetDay =
    Number.isInteger(meta.traffic_reset_day) &&
    meta.traffic_reset_day >= 1 &&
    meta.traffic_reset_day <= 31
      ? meta.traffic_reset_day
      : null;
  const trafficTypeText = trafficTypeLabel(meta.traffic_limit_type);
  const groupName = meta.group?.trim() ?? "";
  const tags = parseTags(meta.tags);
  const ipStackLabel =
    meta.ipv4 && meta.ipv6
      ? "IPv4 · IPv6"
      : meta.ipv4
        ? "IPv4"
        : meta.ipv6
          ? "IPv6"
          : "";

  const hasPrice = meta.price !== null && Number.isFinite(meta.price);
  const hasCycle = Boolean(meta.billing_cycle?.trim());
  const rawBilling = isPriceVisible
    ? formatRenewalPrice(meta) ??
      (hasCycle ? formatCompactBillingCycle(meta.billing_cycle, meta.price) : null)
    : hasPrice || hasCycle
      ? formatCompactBillingCycle(meta.billing_cycle, meta.price)
      : null;
  const billingLabel = rawBilling
    ? meta.auto_renewal
      ? `${rawBilling} · ${t("自动续费")}`
      : rawBilling
    : null;

  const expire = formatExpireDays(meta.expired_at, now);
  const expireParts = expire.value !== "—" ? formatCompactExpireParts(expire) : null;
  const expireLabel = expireParts
    ? `${expireParts.prefix ?? ""}${expireParts.value}${expireParts.unit ?? ""}`
    : null;
  const expireColor = getExpireTextColor(meta.expired_at, now, renewalReminderDays);
  const hasPlanGroup = Boolean(billingLabel || expireLabel);

  // 下方未展示「方案与信息」卡时，把分组名收入标题下轻胶囊（避免和标签重名或卡片重复展示）。
  const showGroupChip =
    !hasPlanGroup &&
    Boolean(groupName) &&
    !tags.some((tag) => tag.label.trim().toLowerCase() === groupName.toLowerCase());
  const hasHeaderChips = Boolean(ipStackLabel || tags.length > 0 || showGroupChip);

  const trimmedName = meta.name?.trim();
  const panelTitle = trimmedName || t("实例信息");
  const uptimeLabel = uptime.unit ? `${uptime.value} ${uptime.unit}` : uptime.value;
  const ramPaint = resolveMetricPaint("--progress-memory", ramFraction, overriddenColors.has("memory"));
  const diskPaint = resolveMetricPaint("--progress-disk", diskFraction, overriddenColors.has("disk"));
  const loadFraction = meta.cpu_cores > 0 ? Math.min(1, Math.max(0, metrics.load1 / meta.cpu_cores)) : 0;
  const loadPaint = resolveMetricPaint("--progress-load", loadFraction, overriddenColors.has("load"));

  const statusPill = (
    <span className={`instance-status-pill ${isOnline ? "is-online" : "is-offline"}`}>
      <span className="instance-status-pill-dot" aria-hidden />
      {isOnline ? t("在线") : t("离线")}
    </span>
  );

  const specSummaryParts = [
    meta.cpu_name
      ? `${meta.cpu_name}${meta.cpu_cores > 0 ? ` ×${meta.cpu_cores}` : ""}`
      : meta.cpu_cores > 0
        ? t("{n} 核", { n: meta.cpu_cores })
        : "",
    meta.os || "",
    uptimeLabel && uptimeLabel !== "—" ? uptimeLabel : "",
  ].filter(Boolean);

  const fullInfoGroups = (
    <div className={hasPlanGroup ? "instance-info-groups has-plan" : "instance-info-groups"}>
      <div className="instance-info-group">
        <div className="instance-info-group-title">
          <span>{t("系统")}</span>
        </div>
        <div className="instance-info-group-body">
          <InfoRow
            label="CPU"
            value={`${meta.cpu_name || "—"}${meta.cpu_cores > 0 ? ` (x${meta.cpu_cores})` : ""}`}
          />
          <InfoRow label={t("架构")} value={meta.arch || "—"} />
          <InfoRow label={t("显卡")} value={meta.gpu_name || "—"} />
          <InfoRow label={t("操作系统")} value={meta.os || "—"} />
          {/* 原来这里是「虚拟化」，但 CF-Server-Monitor 不上报该字段(见 toNodeInfo)，
              永远显示「—」。换成后端确实下发、之前一直没用上的内核版本。 */}
          <InfoRow label={t("内核版本")} value={meta.kernel_version || "—"} />
        </div>
      </div>

      <div className="instance-info-group">
        <div className="instance-info-group-title">
          <span>{t("资源")}</span>
        </div>
        <div className="instance-info-group-body">
          <div className="instance-info-item is-meter">
            <div className="instance-info-meter-head">
              <span className="instance-info-label">{t("内存")}</span>
              <span className="instance-info-value tabular">
                {`${formatBytes(metrics.ramUsed)} / ${formatBytes(metrics.ramTotal)}`}
              </span>
            </div>
            <div className="instance-progress-track" aria-hidden>
              <span
                className="instance-progress-fill"
                style={{
                  width: `${ramFraction * 100}%`,
                  background: ramPaint,
                }}
              />
            </div>
          </div>
          <InfoRow
            label="Swap"
            value={
              metrics.swapTotal > 0
                ? `${formatBytes(metrics.swapUsed)} / ${formatBytes(metrics.swapTotal)}`
                : t("无")
            }
            valueClassName={metrics.swapTotal > 0 ? "tabular" : undefined}
          />
          <div className="instance-info-item is-meter">
            <div className="instance-info-meter-head">
              <span className="instance-info-label">{t("磁盘")}</span>
              <span className="instance-info-value tabular">
                {`${formatBytes(metrics.diskUsed)} / ${formatBytes(metrics.diskTotal)}`}
              </span>
            </div>
            <div className="instance-progress-track" aria-hidden>
              <span
                className="instance-progress-fill"
                style={{
                  width: `${diskFraction * 100}%`,
                  background: diskPaint,
                }}
              />
            </div>
          </div>
          <InfoRow
            label={t("负载")}
            value={`${metrics.load1.toFixed(2)} | ${metrics.load5.toFixed(2)} | ${metrics.load15.toFixed(2)}`}
            valueClassName="tabular"
          />
          <InfoRow label={t("运行时长")} value={uptimeLabel} valueClassName="tabular" />
        </div>
      </div>

      <div className="instance-info-group is-network">
        <div className="instance-info-group-title">
          <span>{t("网络")}</span>
          <span
            className="instance-info-group-sub tabular"
            title={isOnline ? t("最近更新") : t("最后上报")}
          >
            {lastUpdated}
          </span>
        </div>
        <div className="instance-info-group-body">
          <div
            className="instance-net-speed-grid"
            aria-label={isOnline ? t("实时网络") : t("缓存网络")}
          >
            <div className="instance-net-tile">
              <span className="instance-net-tile-label">
                <span className="instance-net-arrow is-up" aria-hidden>↑</span>
                <span>{t("上传")}</span>
              </span>
              <span className="instance-net-tile-value tabular">
                {upRate.value}
                <span className="instance-net-tile-unit">{upRate.unit}</span>
              </span>
            </div>
            <div className="instance-net-tile">
              <span className="instance-net-tile-label">
                <span className="instance-net-arrow is-down" aria-hidden>↓</span>
                <span>{t("下载")}</span>
              </span>
              <span className="instance-net-tile-value tabular">
                {downRate.value}
                <span className="instance-net-tile-unit">{downRate.unit}</span>
              </span>
            </div>
          </div>
          <InfoRow
            label={t("连接数")}
            value={`TCP ${metrics.connectionsTcp} · UDP ${metrics.connectionsUdp}`}
            valueClassName="tabular"
          />
          {/* 「今日流量」「峰值速度」已移除：后端没有今日累计字节字段，两者只能由历史瞬时速率
              积分/取极值得出，而历史接口每次固定只返回约 120 个点（区间越长采样越粗），
              数值会随返回的采样点大幅漂移，误导性大于参考价值。 */}
          <div className="instance-info-item is-stack">
            {/* 本计费周期的上下行（按重置日清零），和下面的进度条、首页卡片同一口径，不是开机以来的累计。 */}
            <div className="instance-info-traffic-head">
              <span className="instance-info-label">{t("本期流量", undefined, "compact")}</span>
              <span className="instance-info-value tabular">
                {`↑ ${formatBytes(metrics.trafficUpMonthly)} · ↓ ${formatBytes(metrics.trafficDownMonthly)}`}
              </span>
            </div>
            <div className="instance-info-traffic">
              {meta.traffic_limit > 0 ? (
                <>
                  <div className="instance-progress-track" aria-hidden>
                    <span
                      className="instance-progress-fill"
                      style={{
                        width: `${trafficUsage.fraction * 100}%`,
                        background: resolveThresholdColor(trafficUsage.fraction),
                      }}
                    />
                  </div>
                  <div className="instance-info-note-row tabular">
                    <span title={trafficTypeText}>
                      {`${formatBytes(trafficUsage.used)} / ${formatBytes(meta.traffic_limit)}`}
                    </span>
                    <span title={resetDay ? trafficTypeText : undefined}>
                      {resetDay
                        ? t("每月 {day} 日重置", { day: resetDay })
                        : trafficTypeText}
                    </span>
                  </div>
                </>
              ) : (
                <div className="instance-info-note-row">
                  <span>{t("不限流量")}</span>
                  {resetDay ? (
                    <span className="tabular">{t("每月 {day} 日重置", { day: resetDay })}</span>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {hasPlanGroup && (
        <div className="instance-info-group is-plan">
          <div className="instance-info-group-title">
            <span>{t("方案与信息")}</span>
            {groupName ? (
              <span className="instance-info-group-sub" title={groupName}>
                {groupName}
              </span>
            ) : null}
          </div>
          <div className="instance-info-group-body">
            {billingLabel ? (
              <InfoRow
                label={t("账单")}
                value={billingLabel}
                valueClassName="tabular"
              />
            ) : null}
            {expireLabel ? (
              <InfoRow
                label={t("到期")}
                value={expireLabel}
                valueClassName="tabular"
                valueStyle={{ color: expireColor }}
              />
            ) : null}
          </div>
        </div>
      )}
    </div>
  );

  if (isCompactTop) {
    return (
      <aside
        className={
          layoutMode === "tablet"
            ? "instance-panel instance-details-panel is-mobile-compact is-tablet-compact"
            : "instance-panel instance-details-panel is-mobile-compact"
        }
      >
        {inSideColumn ? backSlot : null}
        <header className="instance-mobile-head">
          <div className="instance-mobile-head-left">
            {!inSideColumn ? backSlot : null}
            <InstanceSwitcher
              currentUuid={uuid}
              title={panelTitle}
              titleIcon={<Flag region={meta.region} size={15} />}
            />
          </div>
          {layoutMode === "tablet" && (
            <div className="instance-tablet-inline-meta">
              <span
                className="instance-mobile-summary"
                title={specSummaryParts.join(" · ") || undefined}
              >
                {specSummaryParts.join(" · ") || t("实例信息")}
              </span>
              <button
                type="button"
                className="instance-mobile-spec-toggle"
                aria-expanded={specsOpen}
                aria-controls={specsDrawerId}
                onClick={() => setExpandedUuid((prev) => (prev === uuid ? null : uuid))}
              >
                <span>{specsOpen ? t("收起规格") : t("完整规格")}</span>
                {specsOpen ? <ChevronUp size={12} aria-hidden /> : <ChevronDown size={12} aria-hidden />}
              </button>
            </div>
          )}
          {statusPill}
        </header>

        {!isOnline && (
          <p className="instance-panel-description">
            {t("节点当前离线，以下展示最近一次上报的缓存数据。")}
          </p>
        )}

        {layoutMode === "mobile" && (
          <div className="instance-mobile-subbar">
            <span
              className="instance-mobile-summary"
              title={specSummaryParts.join(" · ") || undefined}
            >
              {specSummaryParts.join(" · ") || t("实例信息")}
            </span>
            <button
              type="button"
              className="instance-mobile-spec-toggle"
              aria-expanded={specsOpen}
              aria-controls={specsDrawerId}
              onClick={() => setExpandedUuid((prev) => (prev === uuid ? null : uuid))}
            >
              <span>{specsOpen ? t("收起规格") : t("完整规格")}</span>
              {specsOpen ? <ChevronUp size={12} aria-hidden /> : <ChevronDown size={12} aria-hidden />}
            </button>
          </div>
        )}

        <div className="instance-mobile-kpi-grid">
          <div className="instance-mobile-kpi">
            <div className="instance-mobile-kpi-head">
              <span className="instance-mobile-kpi-label">{t("内存")}</span>
              <span className="instance-mobile-kpi-value tabular">
                {`${formatBytes(metrics.ramUsed)} / ${formatBytes(metrics.ramTotal)}`}
              </span>
            </div>
            <div className="instance-progress-track" aria-hidden>
              <span
                className="instance-progress-fill"
                style={{ width: `${ramFraction * 100}%`, background: ramPaint }}
              />
            </div>
          </div>

          <div className="instance-mobile-kpi">
            <div className="instance-mobile-kpi-head">
              <span className="instance-mobile-kpi-label">{t("磁盘")}</span>
              <span className="instance-mobile-kpi-value tabular">
                {`${formatBytes(metrics.diskUsed)} / ${formatBytes(metrics.diskTotal)}`}
              </span>
            </div>
            <div className="instance-progress-track" aria-hidden>
              <span
                className="instance-progress-fill"
                style={{ width: `${diskFraction * 100}%`, background: diskPaint }}
              />
            </div>
          </div>

          <div className="instance-mobile-kpi">
            <div className="instance-mobile-kpi-head">
              <span className="instance-mobile-kpi-label">{t("本期流量")}</span>
              <span className="instance-mobile-kpi-value tabular">
                {meta.traffic_limit > 0
                  ? `${formatBytes(trafficUsage.used)} / ${formatBytes(meta.traffic_limit)}`
                  : `↑${formatBytes(metrics.trafficUpMonthly)} ↓${formatBytes(metrics.trafficDownMonthly)}`}
              </span>
            </div>
            <div className="instance-progress-track" aria-hidden>
              <span
                className="instance-progress-fill"
                style={{
                  width: `${meta.traffic_limit > 0 ? trafficUsage.fraction * 100 : 100}%`,
                  background:
                    meta.traffic_limit > 0
                      ? resolveThresholdColor(trafficUsage.fraction)
                      : "var(--progress-network)",
                  opacity: meta.traffic_limit > 0 ? 1 : 0.35,
                }}
              />
            </div>
          </div>

          <div className="instance-mobile-kpi">
            <div className="instance-mobile-kpi-head">
              <span className="instance-mobile-kpi-label">{t("负载")}</span>
              <span className="instance-mobile-kpi-value tabular">
                {`${metrics.load1.toFixed(2)} · ↑${formatBytes(metrics.netUp)}/s`}
              </span>
            </div>
            <div className="instance-progress-track" aria-hidden>
              <span
                className="instance-progress-fill"
                style={{ width: `${loadFraction * 100}%`, background: loadPaint }}
              />
            </div>
          </div>
        </div>

        {specsOpen && (
          <div id={specsDrawerId} className="instance-mobile-spec-drawer">
            {fullInfoGroups}
          </div>
        )}
      </aside>
    );
  }

  return (
    <aside className="instance-panel instance-details-panel">
      {/* iPhone Duo 侧栏模式下 PageBack 通过 portal 挂到 body，原位不占位，故把状态胶囊并回标题同行 */}
      {inSideColumn ? backSlot : null}
      {!inSideColumn && backSlot != null && (
        <div className="instance-details-topbar">
          {backSlot}
          {statusPill}
        </div>
      )}

      <header className="instance-details-head">
        <div className="instance-details-title-row">
          <InstanceSwitcher
            currentUuid={uuid}
            title={panelTitle}
            titleIcon={<Flag region={meta.region} size={16} />}
          />
          {(inSideColumn || backSlot == null) && statusPill}
        </div>
        {hasHeaderChips && (
          <div className="instance-meta-chips">
            {ipStackLabel ? (
              <span className="instance-meta-chip is-stack">{ipStackLabel}</span>
            ) : null}
            {tags.map((tag, index) => (
              <span key={`${tag.label}-${index}`} className="instance-meta-chip">
                {tag.label}
              </span>
            ))}
            {showGroupChip ? (
              <span className="instance-meta-chip">{groupName}</span>
            ) : null}
          </div>
        )}
        {!isOnline && (
          <p className="instance-panel-description">
            {t("节点当前离线，以下展示最近一次上报的缓存数据。")}
          </p>
        )}
      </header>

      {fullInfoGroups}
    </aside>
  );
}

function InfoRow({
  label,
  value,
  valueClassName,
  valueStyle,
}: {
  label: ReactNode;
  value: ReactNode;
  valueClassName?: string;
  valueStyle?: CSSProperties;
}) {
  return (
    <div className="instance-info-item">
      <span className="instance-info-label">{label}</span>
      <div
        className={valueClassName ? `instance-info-value ${valueClassName}` : "instance-info-value"}
        style={valueStyle}
        title={typeof value === "string" && value !== "—" ? value : undefined}
      >
        {value}
      </div>
    </div>
  );
}
