import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import UplotReact from "uplot-react";
import uPlot from "uplot";
import { Eye, RefreshCw } from "lucide-react";
import { usePingRecords } from "@/hooks/useRecords";
import { useCarrierNames } from "@/hooks/usePublicConfig";
import { carrierTaskName } from "@/services/cfsm/mappers";
import { InstancePanel, InstanceChartLoadingBody } from "./InstancePanel";
import {
  buildChartTooltipHooks,
  buildChartZoomHooks,
  CHART_AXIS_FONT,
  clampZoomSelection,
  colorForSeries,
  computeMinZoomSpanSeconds,
  createAutoAxisSize,
  createTimeAxisFormatter,
  createVerticalGradientFill,
  getAxisColors,
  tightenHistoryXRange,
  toChartSeconds,
  usePreservedElementHeight,
  useResponsiveChartSize,
  withColorAlpha,
  type ChartTooltipState,
} from "./chartShared";

export { withColorAlpha };

const SPLINE_PATHS = uPlot.paths.spline?.();
import { ChartTooltip, SwitchToggle, ZoomHint, ZoomResetButton } from "./ChartParts";
import {
  cutPeakValues,
  detectTypicalIntervalSeconds,
  downsampleAligned,
  insertCoverageGapSentinels,
  insertMetricGapSentinels,
  smoothByCount,
} from "./chartData";
import { resolveCustomLatencyColor, resolveCustomLossColor } from "@/utils/metricTone";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { trimFixed } from "@/utils/format";
import { historyChartRangeSeconds } from "@/utils/historyRange";
import {
  bucketPingLoss,
  formatPingTooltipValue,
  resolvePingChartInterval,
  resolvePingSampleCounts,
  type PingLossSample,
} from "@/utils/pingMetrics";
import { usePreferences } from "@/hooks/usePreferences";
import type { PingRecord, PingTaskStats } from "@/types/cfsm";
import type { TimedMetricPoint } from "./chartData";
import { t, useLang } from "@/i18n";

interface WeightedLatency {
  value: number;
  weight: number;
}

function valueAtWeightedIndex(sorted: WeightedLatency[], index: number) {
  let offset = 0;
  for (const sample of sorted) {
    offset += sample.weight;
    if (index < offset) return sample.value;
  }
  return sorted[sorted.length - 1]?.value ?? null;
}

function percentileFromWeighted(sorted: WeightedLatency[], ratio: number) {
  const total = sorted.reduce((sum, sample) => sum + sample.weight, 0);
  if (total <= 0) return null;
  const index = (total - 1) * ratio;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const lowerValue = valueAtWeightedIndex(sorted, lower);
  const upperValue = valueAtWeightedIndex(sorted, upper);
  if (lowerValue == null || upperValue == null) return null;
  if (lower === upper) return lowerValue;
  const weight = index - lower;
  return lowerValue + (upperValue - lowerValue) * weight;
}

export function summarizePingRecords(records: PingRecord[]) {
  const samples = records.map((record) => ({
    record,
    ...resolvePingSampleCounts(record),
  }));
  const valid = samples
    .filter(({ record, valid: count }) => record.value >= 0 && count > 0)
    .map(({ record, valid: count }) => ({ value: record.value, weight: count }))
    .sort((a, b) => a.value - b.value);
  const total = samples.reduce((sum, sample) => sum + sample.total, 0);
  const lost = samples.reduce((sum, sample) => sum + sample.lost, 0);
  const validCount = valid.reduce((sum, sample) => sum + sample.weight, 0);

  let latest: number | null = null;
  for (let index = samples.length - 1; index >= 0; index -= 1) {
    const { record, valid: count } = samples[index];
    if (record.value >= 0 && count > 0) {
      latest = record.value;
      break;
    }
  }

  return {
    latest,
    avg:
      validCount > 0
        ? valid.reduce((sum, sample) => sum + sample.value * sample.weight, 0) / validCount
        : null,
    min: valid[0]?.value ?? null,
    max: valid[valid.length - 1]?.value ?? null,
    p50: percentileFromWeighted(valid, 0.5),
    p99: percentileFromWeighted(valid, 0.99),
    total,
    lost,
    loss: total > 0 ? (lost / total) * 100 : 0,
  };
}

const EMPTY_PING_STATS: PingTaskStats[] = [];
const EMPTY_TASK_IDS: ReadonlySet<number> = new Set();
const MAX_RENDER_POINTS = 160;
const Y_AXIS_MIN_SIZE = 42;
const CHART_PADDING_LEFT = 0;
const CHART_PADDING_RIGHT = 4;
/**
 * 丢包叠加（和哪吒探针一个画法）：每条线路的丢包率画成同色半透明面积，挂在右侧的百分比纵轴上，
 * 和延迟折线在同一张图里。原来图上方还有一条按线路分行的丢包色带，有了叠加之后重复，已去掉。
 */
const LOSS_AXIS_MIN_SIZE = 34;
const LOSS_AXIS_MIN_CEILING = 20;
// 1 即关闭平滑(smoothByCount 对 <=1 原样返回);保留常量便于调参,非削峰模式当前不平滑。
const SMOOTH_WINDOW_POINTS = 1;
const SMOOTH_WINDOW_POINTS_PEAK = 13;

/** 丢包右侧百分比轴范围：最低上限 20%，避免偶发 2%–4% 丢包冲满整张图遮挡延迟主曲线。 */
export function resolvePingLossAxisRange(maxLoss: number): [number, number] {
  const safeMax = Number.isFinite(maxLoss) && maxLoss > 0 ? maxLoss : 0;
  return [0, Math.min(100, Math.max(LOSS_AXIS_MIN_CEILING, Math.ceil(safeMax * 1.25)))];
}

export function PingChart({
  uuid,
  hours,
  active = true,
  controls,
}: {
  uuid: string;
  hours: number;
  active?: boolean;
  /** 放在面板标题区中间的时间段选择条（由详情页传进来）；加载中、出错、没数据时也照样显示。 */
  controls?: ReactNode;
}) {
  const {
    data,
    isError,
    isFetching,
    isLoading,
    isPlaceholderData,
    refetch: refetchRecords,
  } = usePingRecords(uuid, hours, active);
  // stats 随 records 同一次请求返回(getPingRecords includeStats),不再单独发起查询。
  const pingStats = data?.stats ?? EMPTY_PING_STATS;
  const { resolvedAppearance } = usePreferences();
  // 线路按钮上的延迟 / 丢包数字按主题设置里的「延迟光柱」「丢包光柱」门槛上色，和首页卡片同一套颜色。
  const { pingLatencyThresholds, pingLatencyColors, pingLossThresholds, pingLossColors } =
    useThemeSettings();
  const { w, h, ref: chartSizeRef } = useResponsiveChartSize("wide");
  const { ref: bodyHeightRef, minHeight: preservedBodyHeight } = usePreservedElementHeight(
    h + 40,
    `ping:${h}`,
  );
  /**
   * 选中的线路（和哪吒探针一个用法）：空 = 全部显示；点某条线路 = 只看它，再点别的线路是叠加上去，
   * 再点已选中的是去掉，全去掉又回到全部显示。「清除」一键回到全部。
   */
  const [selectedTasks, setSelectedTasks] = useState<ReadonlySet<number>>(EMPTY_TASK_IDS);
  const [cutPeak, setCutPeak] = useState(false);
  const [showLossArea, setShowLossArea] = useState(true);
  const zoomScopeKey = `${uuid}:${hours}`;
  const [zoomState, setZoomState] = useState<{ key: string; range: [number, number] } | null>(null);
  const zoomRange = zoomState?.key === zoomScopeKey ? zoomState.range : null;
  const handleResetZoom = useCallback(() => {
    setZoomState(null);
  }, []);
  const onZoomRef = useRef<(range: [number, number]) => void>(() => {});
  const onResetRef = useRef(handleResetZoom);
  const chartInstanceRef = useRef<uPlot | null>(null);
  const chartRef = useRef<uPlot.AlignedData>([[]]);
  // tooltip 的 buildRows 只拿得到点位下标，丢包值走 ref 与图表数据同步。
  const lossRef = useRef<Array<Array<number | null>>>([]);
  const [tooltip, setTooltip] = useState<ChartTooltipState>({
    show: false,
    left: 0,
    top: 0,
    rows: [],
    time: "",
  });
  const isDark = resolvedAppearance === "dark";
  // 线路名以 `/api/config` 的自定义名为准：历史查询是按 uuid+hours 缓存的，站长改名
  // （或 config 晚于历史返回）不会让那份缓存重算，所以在这里按当前名字重新贴一遍。
  const carrierNames = useCarrierNames();
  const lang = useLang();
  // API 顺序与后台任务权重一致，响应本身不一定包含可重排的权重。
  const tasks = useMemo(
    () =>
      (data?.tasks ?? []).map((task) => ({
        ...task,
        name: carrierTaskName(task.id, carrierNames),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 里面的文案按界面语言生成，切语言要重算
    [carrierNames, data, lang],
  );
  const taskLabels = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of tasks) {
      const label = task.name || t("任务 #{id}", { id: task.id });
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return new Map(
      tasks.map((task) => {
        const baseLabel = task.name || t("任务 #{id}", { id: task.id });
        const label = (counts.get(baseLabel) ?? 0) > 1 ? `${baseLabel} #${task.id}` : baseLabel;
        return [task.id, label] as const;
      }),
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 里面的文案按界面语言生成，切语言要重算
  }, [tasks, lang]);
  const taskColors = useMemo(
    () => new Map(tasks.map((task, index) => [task.id, colorForSeries(index, tasks.length)] as const)),
    [tasks],
  );
  const taskKeySet = useMemo(() => new Set(tasks.map((task) => String(task.id))), [tasks]);
  const taskKeys = useMemo(() => tasks.map((task) => String(task.id)), [tasks]);
  const taskIndexById = useMemo(
    () => new Map(tasks.map((task, index) => [task.id, index] as const)),
    [tasks],
  );
  const hiddenTasks = useMemo<ReadonlySet<number>>(
    () =>
      selectedTasks.size === 0
        ? EMPTY_TASK_IDS
        : new Set(tasks.filter((task) => !selectedTasks.has(task.id)).map((task) => task.id)),
    [selectedTasks, tasks],
  );
  const visibleTasks = useMemo(
    () => tasks.filter((task) => !hiddenTasks.has(task.id)),
    [hiddenTasks, tasks],
  );
  const visibleTaskIds = useMemo(
    () => new Set(visibleTasks.map((task) => task.id)),
    [visibleTasks],
  );

  useEffect(() => {
    setSelectedTasks(EMPTY_TASK_IDS);
  }, [uuid]);

  // 线路表变了（站长删了某条线路）：丢掉已不存在的选中项，全丢光就回到全部显示。
  useEffect(() => {
    setSelectedTasks((prev) => {
      if (prev.size === 0) return prev;
      const validTaskIds = new Set(tasks.map((task) => task.id));
      const next = new Set([...prev].filter((taskId) => validTaskIds.has(taskId)));
      if (next.size === prev.size) return prev;
      return next.size === 0 ? EMPTY_TASK_IDS : next;
    });
  }, [tasks]);

  // 只依赖 data:切换削峰等开关时不重跑解析/排序。
  const sortedRecords = useMemo(
    () =>
      (data?.records ?? [])
        .map((record) => ({
          record,
          time: toChartSeconds(record.time),
        }))
        .filter(({ time }) => time > 0)
        .sort((left, right) => left.time - right.time),
    [data],
  );

  const chartBundle = useMemo(() => {
    if (!data?.records.length || !tasks.length) return null;
    const pointMap = new Map<number, TimedMetricPoint>();
    // 丢包与延迟走各自的聚合口径：延迟保峰、丢包按样本数加权平均，所以在这里单独攒原始样本。
    const lossSamples = new Map<string, PingLossSample[]>(taskKeys.map((key) => [key, []]));
    const taskIntervals = tasks
      .map((task) => task.interval)
      .filter((value): value is number => typeof value === "number" && value > 0);
    const detectedInterval = detectTypicalIntervalSeconds(
      sortedRecords.map(({ time }) => time),
      60,
    );
    const fallbackInterval = resolvePingChartInterval(
      data.intervalSeconds,
      taskIntervals.length > 0 ? Math.min(...taskIntervals) : null,
      detectedInterval,
    );
    const tolerance = Math.min(6, Math.max(0.8, fallbackInterval * 0.25));

    // 升序游标把邻近任务采样合并到同一时间锚点，保持 O(n)。
    let lastAnchor = Number.NEGATIVE_INFINITY;
    for (const { record, time } of sortedRecords) {
      const taskKey = String(record.task_id);
      if (!taskKeySet.has(taskKey)) continue;
      const anchor = time - lastAnchor <= tolerance ? lastAnchor : time;
      if (anchor === time) lastAnchor = time;
      const current = pointMap.get(anchor) ?? { time: anchor };
      // 0 是亚毫秒成功，负值才表示丢包。
      current[taskKey] = record.value >= 0 ? record.value : null;
      pointMap.set(anchor, current);
      // 整点超时(value < 0)与部分丢包(loss 百分比)都由 resolvePingSampleCounts 归一。
      const counts = resolvePingSampleCounts(record);
      lossSamples.get(taskKey)?.push({ time: anchor, lost: counts.lost, total: counts.total });
    }

    let chartPoints = [...pointMap.values()].sort((a, b) => a.time - b.time);
    if (cutPeak && taskKeys.length > 0) {
      chartPoints = cutPeakValues(chartPoints, taskKeys);
    }
    // 有后端行时间就按「这段时间后端有没有行」判断断线：没带 Ping 的行只是没测，跨过去；
    // 拿不到行时间（旧数据形状）时退回按各线路自己的间隔判断。
    chartPoints = data.rowTimes?.length
      ? insertCoverageGapSentinels(
          chartPoints,
          taskKeys,
          data.rowTimes.map(toChartSeconds),
          fallbackInterval,
        )
      : insertMetricGapSentinels(chartPoints, {
          intervals: new Map(
            tasks.map((task) => [
              String(task.id),
              resolvePingChartInterval(data.intervalSeconds, task.interval, fallbackInterval),
            ] as const),
          ),
          defaultInterval: fallbackInterval,
          matchToleranceRatio: 0.25,
        });
    const times = chartPoints.map((point) => point.time);
    // undefined 表示错相采样，null 表示真实断点。
    const perTask = taskKeys.map((taskKey) =>
      chartPoints.map((point) => point[taskKey]),
    );

    const reduced = downsampleAligned(times, perTask, MAX_RENDER_POINTS, !cutPeak);
    const smoothed = smoothByCount(
      reduced.perTask,
      cutPeak ? SMOOTH_WINDOW_POINTS_PEAK : SMOOTH_WINDOW_POINTS,
    );

    return {
      data: [reduced.times, ...smoothed] as uPlot.AlignedData,
      // 归到与折线同一套时间格上，丢包面积才能和曲线逐点对齐。削峰/平滑只作用于延迟，
      // 丢包始终是真实值。
      loss: taskKeys.map((key) =>
        bucketPingLoss(lossSamples.get(key) ?? [], reduced.times),
      ),
    };
  }, [cutPeak, data, sortedRecords, taskKeySet, taskKeys, tasks]);

  const chart = chartBundle?.data ?? null;
  // 交给 uPlot 的数据：延迟在前（下标 1..n，提示框按这个取值），开了丢包叠加时各线路的丢包接在后面。
  const plotData = useMemo<uPlot.AlignedData | null>(() => {
    if (!chartBundle) return null;
    if (!showLossArea) return chartBundle.data;
    return [...chartBundle.data, ...chartBundle.loss] as uPlot.AlignedData;
  }, [chartBundle, showLossArea]);

  useEffect(() => {
    if (chartBundle && plotData) {
      chartRef.current = plotData;
      lossRef.current = chartBundle.loss;
    }
  }, [chartBundle, plotData]);

  const chartTimes = useMemo(
    () => (chart?.[0] as number[] | undefined) ?? [],
    [chart],
  );
  const requestedXRange = useMemo(
    () => tightenHistoryXRange(historyChartRangeSeconds(data), chartTimes),
    [chartTimes, data],
  );
  const actualDataRange = useMemo<[number, number] | null>(() => {
    if (chartTimes.length >= 2 && chartTimes[chartTimes.length - 1] > chartTimes[0]) {
      return [chartTimes[0], chartTimes[chartTimes.length - 1]];
    }
    return requestedXRange;
  }, [chartTimes, requestedXRange]);
  const fullDataRange = actualDataRange ?? requestedXRange;
  const minZoomSpanSeconds = useMemo(
    () => computeMinZoomSpanSeconds(chartTimes, fullDataRange),
    [chartTimes, fullDataRange],
  );
  const canZoomFurther =
    fullDataRange != null &&
    fullDataRange[1] - fullDataRange[0] > minZoomSpanSeconds * 1.05 &&
    (!zoomRange || zoomRange[1] - zoomRange[0] > minZoomSpanSeconds * 1.05);
  const handleZoomRange = useCallback(
    (range: [number, number]) => {
      if (!fullDataRange) return;
      const clamped = clampZoomSelection(range, fullDataRange, minZoomSpanSeconds, zoomRange);
      if (clamped) {
        setZoomState({ key: `${uuid}:${hours}`, range: clamped });
      }
    },
    [fullDataRange, hours, minZoomSpanSeconds, uuid, zoomRange],
  );
  const effectiveXRange = zoomRange ?? requestedXRange;
  // 纵轴恒定从 0 起：截取中间一段会把 210ms 和 240ms 画成天差地别；框选放大时仅按可见时间窗定标。
  const yRange = useMemo<[number | null, number | null]>(() => {
    if (!chart) return [null, null];
    const times = chart[0] as number[] | undefined;
    let max = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < tasks.length; index += 1) {
      if (!visibleTaskIds.has(tasks[index].id)) continue;
      const series = chart[index + 1] as Array<number | null | undefined> | undefined;
      if (!series) continue;
      for (let pt = 0; pt < series.length; pt += 1) {
        if (zoomRange && times) {
          const ts = times[pt];
          if (ts < zoomRange[0] || ts > zoomRange[1]) continue;
        }
        const value = series[pt];
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
          if (value > max) max = value;
        }
      }
    }
    if (max === Number.NEGATIVE_INFINITY || max <= 0) return [0, 100];
    return [0, max + Math.max(5, max * 0.12)];
  }, [chart, tasks, visibleTaskIds, zoomRange]);

  // 右侧丢包轴：最低上限 20% 并留 25% 头部余量，框选放大时同步聚焦当前时间窗。
  const lossRange = useMemo<[number, number]>(() => {
    let max = 0;
    if (chartBundle) {
      const times = chartBundle.data[0] as number[] | undefined;
      for (const task of visibleTasks) {
        const lossSeries = chartBundle.loss[taskIndexById.get(task.id) ?? -1] ?? [];
        for (let pt = 0; pt < lossSeries.length; pt += 1) {
          if (zoomRange && times) {
            const ts = times[pt];
            if (ts < zoomRange[0] || ts > zoomRange[1]) continue;
          }
          const value = lossSeries[pt];
          if (typeof value === "number" && value > max) max = value;
        }
      }
    }
    return resolvePingLossAxisRange(max);
  }, [chartBundle, taskIndexById, visibleTasks, zoomRange]);

  const xRangeRef = useRef<[number, number] | null>(effectiveXRange);
  const yRangeRef = useRef<[number | null, number | null]>(yRange);
  const lossRangeRef = useRef<[number, number]>(lossRange);
  useLayoutEffect(() => {
    onZoomRef.current = handleZoomRange;
    onResetRef.current = handleResetZoom;
    xRangeRef.current = effectiveXRange;
    yRangeRef.current = yRange;
    lossRangeRef.current = lossRange;
    const u = chartInstanceRef.current;
    if (!u) return;
    u.batch(() => {
      if (effectiveXRange) {
        u.setScale("x", { min: effectiveXRange[0], max: effectiveXRange[1] });
      }
      if (yRange[0] != null && yRange[1] != null) {
        u.setScale("y", { min: yRange[0], max: yRange[1] });
      }
      u.setScale("loss", { min: lossRange[0], max: lossRange[1] });
    });
  }, [effectiveXRange, handleResetZoom, handleZoomRange, lossRange, yRange]);

  const baseOptions = useMemo<Omit<uPlot.Options, "width" | "height"> | null>(() => {
    if (!chart) return null;
    const { grid, text } = getAxisColors(isDark);
    const tooltipHooks = buildChartTooltipHooks({
      dataRef: chartRef,
      rangeHours: hours,
      estimatedWidth: 196,
      setTooltip,
      buildRows: (idx) =>
        visibleTasks
          .map((task) => {
            const taskIndex = taskIndexById.get(task.id) ?? 0;
            const raw = chartRef.current[taskIndex + 1]?.[idx] as number | null | undefined;
            const loss = lossRef.current[taskIndex]?.[idx] ?? null;
            return {
              label: taskLabels.get(task.id) ?? t("任务 #{id}", { id: task.id }),
              raw: typeof raw === "number" && Number.isFinite(raw) ? raw : null,
              loss,
              color: taskColors.get(task.id) ?? colorForSeries(taskIndex, tasks.length),
            };
          })
          .sort((a, b) => {
            if (a.raw == null) return b.raw == null ? 0 : 1;
            if (b.raw == null) return -1;
            return b.raw - a.raw;
          })
          .map(({ label, raw, loss, color }) => ({
            label,
            value: formatPingTooltipValue(raw, loss),
            color,
          })),
    });
    const zoomHooks = buildChartZoomHooks({
      onZoom: (range) => onZoomRef.current(range),
      onReset: () => onResetRef.current(),
    });
    return {
      padding: [6, showLossArea ? 0 : CHART_PADDING_RIGHT, 0, CHART_PADDING_LEFT],
      cursor: { drag: { x: true, y: false, setScale: false, dist: 10 }, points: { size: 7 } },
      legend: { show: false },
      scales: {
        x: {
          time: true,
          auto: false,
          range: (_u, min, max) => xRangeRef.current ?? [min, max],
        },
        y: { auto: false, range: () => yRangeRef.current },
        loss: { auto: false, range: () => lossRangeRef.current },
      },
      axes: [
        {
          stroke: text,
          font: CHART_AXIS_FONT,
          grid: { stroke: grid, width: 1 },
          ticks: { show: false },
          gap: 6,
          size: 20,
          values: createTimeAxisFormatter(hours),
        },
        {
          stroke: text,
          font: CHART_AXIS_FONT,
          grid: { stroke: grid, width: 1 },
          ticks: { show: false },
          gap: 6,
          // 按真实刻度宽度自适应，常规两位数 ms 紧贴左侧、冲到四位数 "1400 ms" 时自动让位不裁字。
          size: createAutoAxisSize(Y_AXIS_MIN_SIZE, 8),
          values: (_self, splits) => splits.map((value) => (value === 0 ? "" : `${Math.round(value)} ms`)),
        },
        ...(showLossArea
          ? [
              {
                scale: "loss",
                side: 1,
                stroke: text,
                font: CHART_AXIS_FONT,
                grid: { show: false },
                ticks: { show: false },
                gap: 6,
                size: createAutoAxisSize(LOSS_AXIS_MIN_SIZE, 8),
                values: (_self: uPlot, splits: number[]) =>
                  splits.map((value) => (value === 0 ? "" : `${trimFixed(value, 1)}%`)),
              } satisfies uPlot.Axis,
            ]
          : []),
      ],
      series: [
        { label: "time" },
        ...tasks.map((task, index) => ({
          label: taskLabels.get(task.id) ?? t("任务 #{id}", { id: task.id }),
          stroke: taskColors.get(task.id) ?? colorForSeries(index, tasks.length),
          width: 1.75,
          // 使用 uPlot 原生单调三次样条（与负载图、首页曲线统一），消除生硬三角锯齿且不冲过极值。
          paths: SPLINE_PATHS,
          // 断点如实画出来（掉线、超时看得见）；后端有行、只是那行没带 Ping 的空缺按「没测」跨过去
          // （见 insertCoverageGapSentinels）。原来的「断点连线」开关已去掉。
          spanGaps: false,
          show: !hiddenTasks.has(task.id),
          points: { show: false },
        })),
        // 丢包面积（方案 2）：无描边柔和垂直渐变平滑面积，0% 丢包彻底隐身不画彩色底线；
        // 悬停圆点用 class 在 CSS 里藏掉，避免底边多出干扰点。
        ...(showLossArea
          ? tasks.map((task, index) => {
              const color = taskColors.get(task.id) ?? colorForSeries(index, tasks.length);
              return {
                label: t("{name} 丢包", { name: taskLabels.get(task.id) ?? t("任务 #{id}", { id: task.id }) }),
                scale: "loss",
                class: "ping-loss-area",
                stroke: "transparent",
                fill: createVerticalGradientFill(color, isDark ? 0.34 : 0.28, 0.02),
                width: 0,
                paths: SPLINE_PATHS,
                spanGaps: false,
                show: !hiddenTasks.has(task.id),
                points: { show: false },
              } satisfies uPlot.Series;
            })
          : []),
      ],
      hooks: {
        init: [
          (u) => {
            u.root.setAttribute("role", "img");
            u.root.setAttribute("aria-label", t("Ping 延迟历史图表，共 {n} 条线路", { n: tasks.length }));
          },
          tooltipHooks.onInit,
          zoomHooks.onInit,
        ],
        destroy: [tooltipHooks.onDestroy, zoomHooks.onDestroy],
        setCursor: [tooltipHooks.onSetCursor],
        setSelect: [zoomHooks.onSetSelect],
      },
    };
  }, [chart, hiddenTasks, hours, isDark, showLossArea, taskColors, taskIndexById, taskLabels, tasks, visibleTasks]);

  const options = useMemo<uPlot.Options | null>(
    () => (baseOptions ? { ...baseOptions, width: w, height: h } : null),
    [baseOptions, w, h],
  );

  const taskStats = useMemo(() => {
    const grouped = new Map<number, PingRecord[]>();
    // 复用已按时间升序的 sortedRecords,分组后桶内天然有序,免去逐桶重排序和重复 Date.parse。
    for (const { record } of sortedRecords) {
      const bucket = grouped.get(record.task_id);
      if (bucket) bucket.push(record);
      else grouped.set(record.task_id, [record]);
    }

    const serverStats = new Map(
      pingStats
        .filter((stat) => !stat.client || stat.client === uuid)
        .map((stat) => [stat.taskId, stat] as const),
    );

    return tasks.map((task, index) => {
      const records = grouped.get(task.id) ?? [];
      const server = serverStats.get(task.id);
      // server stats 命中时跳过本地全量统计(排序/分位数不便宜)。
      const fallback = server ? null : summarizePingRecords(records);
      const latest = server ? server.latest : fallback?.latest ?? null;
      const avg = server ? server.avg : fallback?.avg ?? null;
      const min = server ? server.min : fallback?.min ?? null;
      const max = server ? server.max : fallback?.max ?? null;
      const p50 = server ? server.p50 : fallback?.p50 ?? null;
      const p99 = server ? server.p99 : fallback?.p99 ?? null;
      const fallbackVolatility =
        p50 != null && p99 != null
          ? Math.max(0, p99 - p50) / Math.min(50, Math.max(10, p50))
          : null;
      const volatility =
        server && Number.isFinite(server.p99P50Ratio)
          ? server.p99P50Ratio
          : fallbackVolatility;
      const total = server?.total ?? fallback?.total ?? 0;
      const lost = server
        ? Math.max(0, server.total - server.valid)
        : fallback?.lost ?? 0;
      const loss = server?.loss ?? (total > 0 ? fallback?.loss ?? 0 : task.loss);
      return {
        ...task,
        latest,
        avg,
        min,
        max,
        p50,
        p99,
        volatility,
        total,
        lost,
        loss,
        color: taskColors.get(task.id) ?? colorForSeries(index, tasks.length),
      };
    });
  }, [pingStats, sortedRecords, taskColors, tasks, uuid]);

  const refetchAll = () => {
    void refetchRecords();
  };

  // 全部显示时点一条 = 只看这一条；之后点别的是叠加、点已选的是去掉（见 selectedTasks）。
  const toggleTask = (taskId: number) => {
    setSelectedTasks((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next.size === 0 ? EMPTY_TASK_IDS : next;
    });
  };

  const clearSelection = () => setSelectedTasks(EMPTY_TASK_IDS);

  if (isLoading) {
    return (
      <InstancePanel title={t("Ping 图表")} controls={controls} className="instance-chart-panel instance-ping-panel">
        <InstanceChartLoadingBody minHeight={preservedBodyHeight} />
      </InstancePanel>
    );
  }

  if (isError && !data?.records.length) {
    return (
      <InstancePanel title={t("Ping 图表")} controls={controls} className="instance-chart-panel instance-ping-panel">
        <div className="instance-empty" style={{ minHeight: preservedBodyHeight }}>
          <span>{t("延迟历史加载失败")}</span>
          <button
            type="button"
            className="instance-toggle-button"
            onClick={refetchAll}
            disabled={isFetching}
            aria-busy={isFetching}
          >
            {isFetching ? t("重试中") : t("重试")}
          </button>
        </div>
      </InstancePanel>
    );
  }

  if (!data?.records.length) {
    return (
      <InstancePanel title={t("Ping 图表")} controls={controls} className="instance-chart-panel instance-ping-panel">
        <div className="instance-empty" style={{ minHeight: preservedBodyHeight }}>
          {t("暂无延迟记录")}
        </div>
      </InstancePanel>
    );
  }

  return (
    <InstancePanel
      title={t("Ping 图表")}
      controls={controls}
      // 换档后新数据回来之前显示的是上一档的图（见 keepPreviousRangeData），压暗一点表示正在换。
      className={
        isPlaceholderData
          ? "instance-chart-panel instance-ping-panel is-switching"
          : "instance-chart-panel instance-ping-panel"
      }
      aside={
        // 顶行与负载图镜像统一（标题 + 时间段 + 刷新），线路筛选与显示开关下沉到下方工具行。
        <div className="instance-chart-headmeta">
          {zoomRange ? (
            <ZoomResetButton range={zoomRange} onReset={handleResetZoom} />
          ) : (
            canZoomFurther && <ZoomHint />
          )}
          <button
            type="button"
            className="instance-toggle-button"
            onClick={refetchAll}
            disabled={isFetching}
            aria-busy={isFetching}
          >
            <RefreshCw size={14} aria-hidden />
            {isFetching ? t("刷新中") : isError ? t("刷新失败，重试") : t("刷新")}
          </button>
        </div>
      }
    >
      <div ref={bodyHeightRef} className="instance-ping-body">
        <div className="instance-ping-toolbar">
        <div className="instance-ping-tasks">
          {taskStats.map((task) => {
            const visible = !hiddenTasks.has(task.id);
            return (
              <button
                key={task.id}
                type="button"
                className="instance-ping-task"
                data-visible={visible ? "true" : "false"}
                aria-pressed={selectedTasks.has(task.id)}
                onClick={() => toggleTask(task.id)}
                style={{ borderColor: visible ? task.color : "var(--border-subtle)" }}
                title={[
                  taskLabels.get(task.id) ?? t("任务 #{id}", { id: task.id }),
                  t("当前 {latest} | 均值 {avg} | 丢包 {loss}%", {
                    latest: task.latest != null ? `${task.latest.toFixed(1)} ms` : "—",
                    avg: task.avg != null ? `${task.avg.toFixed(1)} ms` : "—",
                    loss: task.loss.toFixed(1),
                  }),
                  t("p99 {p99} | 抖动 {jitter}", {
                    p99: task.p99 != null ? `${task.p99.toFixed(0)} ms` : "—",
                    jitter: task.volatility != null ? task.volatility.toFixed(2) : "—",
                  }),
                  t("min {min} | max {max} | 样本 {total} | 间隔 {interval}s", {
                    min: task.min != null ? `${task.min.toFixed(0)} ms` : "—",
                    max: task.max != null ? `${task.max.toFixed(0)} ms` : "—",
                    total: task.total ?? 0,
                    interval: task.interval,
                  }),
                  selectedTasks.size === 0
                    ? t("点击只看这条线路，再点其他线路可叠加")
                    : selectedTasks.has(task.id)
                      ? t("点击取消选择")
                      : t("点击叠加显示这条线路"),
                ].join("\n")}
              >
                <span className="instance-ping-task-dot" style={{ background: task.color }} aria-hidden />
                <span className="instance-ping-task-name">{taskLabels.get(task.id) ?? t("任务 #{id}", { id: task.id })}</span>
                <span
                  className="instance-ping-task-primary"
                  style={{
                    color:
                      task.latest != null
                        ? resolveCustomLatencyColor(task.latest, pingLatencyThresholds, pingLatencyColors)
                        : "var(--text-tertiary)",
                  }}
                >
                  {task.latest != null ? `${task.latest.toFixed(1)} ms` : "—"}
                </span>
                <span
                  className="instance-ping-task-loss"
                  style={{ color: resolveCustomLossColor(task.loss, pingLossThresholds, pingLossColors) }}
                >
                  {task.loss.toFixed(1)}%
                </span>
              </button>
            );
          })}
        </div>

        <div className="instance-ping-switches">
          {selectedTasks.size > 0 && (
            <button
              type="button"
              className="instance-toggle-button instance-ping-clear"
              onClick={clearSelection}
              title={t("取消选择，恢复显示全部线路")}
            >
              <Eye size={14} aria-hidden />
              {t("清除 ({n})", { n: selectedTasks.size })}
            </button>
          )}
          <SwitchToggle
            label={t("丢包叠加")}
            active={showLossArea}
            onToggle={() => setShowLossArea((value) => !value)}
            title={t("把各线路的丢包率画成同色半透明面积，叠在延迟图里，对应右侧的百分比纵轴（和哪吒探针一个画法）。不受削峰平滑影响。注意：查询超过 1 小时时，后端按后台设置的采样点数返回（可选 60/120/180/240），点数固定而区间不固定，所以区间越长采样越粗；持续一两分钟的短促丢包可能整段没被采到 —— 同一次丢包在 1 小时图里看得见、在 1 天图里消失就是这个原因，调大后台的采样点数可缓解。")}
          />
          <SwitchToggle
            label={t("削峰平滑")}
            active={cutPeak}
            onToggle={() => setCutPeak((value) => !value)}
            title={t("对尖峰值做轻度平滑，仅影响图线显示")}
          />
        </div>
      </div>

      {/* 最小高度 = 图表高度：换时间段 / 开关丢包叠加时图表会按新 key 整个重建，旧图先卸掉、新图要等
          effect 才画上，中间有一帧这块是空的。不撑住的话整页瞬间矮几百像素，浏览器把滚动位置往上拽，
          看着就是「一点时间段按钮页面就跳回顶上」。 */}
      <div
        ref={chartSizeRef}
        className={
          canZoomFurther
            ? "instance-uplot-wrap is-large is-zoomable"
            : "instance-uplot-wrap is-large"
        }
        style={{ minHeight: h }}
      >
        {plotData && options && visibleTasks.length > 0 ? (
          <>
            <UplotReact
              key={`${uuid}-${hours}-${cutPeak ? "smooth" : "raw"}-${showLossArea ? "loss" : "noloss"}`}
              options={options}
              data={plotData}
              onCreate={(u) => {
                chartInstanceRef.current = u;
              }}
              onDelete={() => {
                chartInstanceRef.current = null;
              }}
            />
            <ChartTooltip tooltip={tooltip} />
          </>
        ) : (
          <div className="instance-empty">{t("当前已隐藏全部线路，点击上方按钮可恢复显示")}</div>
        )}
        </div>
      </div>
    </InstancePanel>
  );
}
