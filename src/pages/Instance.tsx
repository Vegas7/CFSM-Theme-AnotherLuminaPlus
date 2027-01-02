import { startTransition, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import "uplot/dist/uPlot.min.css";
import { InstanceDetails } from "@/components/instance/InstanceDetails";
import { PingChart } from "@/components/instance/PingChart";
import { LoadChart } from "@/components/instance/LoadChart";
import { RangeSelector } from "@/components/instance/RangeSelector";
import { PageBack } from "@/components/shell/PageBack";
import { Spinner } from "@/components/ui/Spinner";
import {
  buildLoadTimeRangeOptions,
  buildPingTimeRangeOptions,
} from "@/components/instance/chartShared";
import { useAuth } from "@/hooks/useAuth";
import { useNodeMeta, useNodeStoreStatus, useRealtimeFocus } from "@/hooks/useNode";
import { useSideColumn } from "@/hooks/useSideColumn";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { ANONYMOUS_MAX_HISTORY_HOURS } from "@/services/api";
import {
  DEFAULT_INSTANCE_LOAD_HOURS,
  DEFAULT_INSTANCE_PING_HOURS,
} from "@/services/instancePageLoader";
import { markHomeReturnTransition } from "@/utils/routeTransition";
import { t, useLang } from "@/i18n";

// 默认均展示 1 天（可在图上直接拖选任意短时段放大），负载另保留「实时」档。
const DEFAULT_PING_HOURS = DEFAULT_INSTANCE_PING_HOURS;
const DEFAULT_LOAD_HOURS = DEFAULT_INSTANCE_LOAD_HOURS;
/** `/api/history/all` 的 hours 上限。 */
const MAX_HISTORY_HOURS = 168;

export function Instance() {
  const lang = useLang();
  const { uuid } = useParams<{ uuid: string }>();
  const { data: me } = useAuth();
  const themeSettings = useThemeSettings();
  const meta = useNodeMeta(uuid ?? "");
  const storeStatus = useNodeStoreStatus(Boolean(uuid));
  const inSideColumn = useSideColumn() !== null;
  // 详情页只订阅这一台的实时推送（后端文档：详情页不要订阅全量再在前端过滤）。
  useRealtimeFocus(uuid);
  const [loadHours, setLoadHours] = useState(DEFAULT_LOAD_HOURS);
  const [pingHours, setPingHours] = useState(DEFAULT_PING_HOURS);

  useEffect(() => {
    markHomeReturnTransition();
  }, []);

  // 后端最长支持 7 天；未登录访客查询超过 24 小时会被拒绝，所以直接不显示更长的档位。
  const maxHistoryHours = me?.logged_in
    ? MAX_HISTORY_HOURS
    : ANONYMOUS_MAX_HISTORY_HOURS;

  const loadRanges = useMemo(
    () => buildLoadTimeRangeOptions(maxHistoryHours),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 里面的文案按界面语言生成，切语言要重算
    [maxHistoryHours, lang],
  );
  const pingRanges = useMemo(
    () => buildPingTimeRangeOptions(maxHistoryHours),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 里面的文案按界面语言生成，切语言要重算
    [maxHistoryHours, lang],
  );
  const showPingChart = themeSettings.isReady && themeSettings.showPingChart;

  useEffect(() => {
    if (!loadRanges.some((range) => range.value === loadHours)) {
      setLoadHours(
        loadRanges.find((range) => range.value === DEFAULT_LOAD_HOURS)?.value ??
          loadRanges[0]?.value ??
          DEFAULT_LOAD_HOURS,
      );
    }
  }, [loadHours, loadRanges]);

  useEffect(() => {
    if (!pingRanges.some((range) => range.value === pingHours)) {
      setPingHours(
        pingRanges.find((range) => range.value === DEFAULT_PING_HOURS)?.value ??
          pingRanges[0]?.value ??
          DEFAULT_PING_HOURS,
      );
    }
  }, [pingHours, pingRanges]);

  if (!uuid) return null;

  if (!meta) {
    const message = storeStatus.hydrated
      ? t("找不到这个实例，它可能已被删除或链接无效。")
      : storeStatus.nodeInfoError
        ? t("节点列表加载失败，系统正在自动重试。")
        : null;
    return (
      <div className="instance-page-enter flex flex-col gap-5 py-2">
        <PageBack homeActions={false} />
        <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-center">
          {message ? (
            <>
              <div className="text-[15px] font-semibold text-(--text-primary)">
                {storeStatus.hydrated ? t("实例不存在") : t("暂时无法加载实例")}
              </div>
              <p className="text-[13px] text-(--text-secondary)">{message}</p>
            </>
          ) : (
            <Spinner size={24} label={t("正在加载实例")} />
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        showPingChart
          ? "instance-page-enter instance-workspace"
          : "instance-page-enter instance-workspace is-single-chart"
      }
    >
      {/* iPhone Duo 透明侧栏模式下 PageBack 通过 portal 渲染在侧栏中，直接挂在页面顶层确保
          即使 metrics 尚未就绪也不会丢失返回圆钮；其余模式融入规格卡顶行省去独立留白行。 */}
      {inSideColumn ? <PageBack homeActions={false} /> : null}
      <InstanceDetails
        uuid={uuid}
        backSlot={inSideColumn ? undefined : <PageBack homeActions={false} />}
      />
      <div className="instance-chart-stack">
        <LoadChart
          uuid={uuid}
          hours={loadHours}
          compact={showPingChart}
          controls={
            <RangeSelector
              label={t("负载图表时间段")}
              ranges={loadRanges}
              value={loadHours}
              onChange={(value) => startTransition(() => setLoadHours(value))}
            />
          }
        />
        {showPingChart && (
          <PingChart
            uuid={uuid}
            hours={pingHours}
            controls={
              <RangeSelector
                label={t("Ping 图表时间段")}
                ranges={pingRanges}
                value={pingHours}
                onChange={(value) => startTransition(() => setPingHours(value))}
              />
            }
          />
        )}
      </div>
    </div>
  );
}
