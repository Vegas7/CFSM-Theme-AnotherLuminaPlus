import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import UplotReact from "uplot-react";
import uPlot from "uplot";
import { ArrowDown, ArrowUp, Cpu, Gauge, HardDrive, MemoryStick, Network, RefreshCw, Workflow } from "lucide-react";
import { useDetailLayoutMode } from "@/hooks/useIsMobileViewport";
import { useLoadRecords } from "@/hooks/useRecords";
import { useNodeMeta, useNodeMetrics } from "@/hooks/useNode";
import { DEFAULT_INSTANCE_LOAD_QUERY_HOURS } from "@/services/instancePageLoader";
import { InstancePanel, InstanceChartLoadingBody } from "./InstancePanel";
import {
  buildChartTooltipHooks,
  buildChartZoomHooks,
  CHART_AXIS_FONT,
  clampZoomSelection,
  computeMinZoomSpanSeconds,
  createAutoAxisSize,
  createTimeAxisFormatter,
  createVerticalGradientFill,
  getAxisColors,
  getChartPalette,
  tightenHistoryXRange,
  toChartSeconds,
  usePreservedElementHeight,
  useResponsiveChartSize,
  type ChartTooltipState,
} from "./chartShared";
import { ChartTooltip, ZoomHint, ZoomResetButton } from "./ChartParts";
import {
  downsampleAligned,
  appendLiveChartPoint,
  fillMissingMetricPoints,
  interpolateMetricGaps,
  mergeHistoryWithLivePoints,
} from "./chartData";
import { formatByteRateLabel, formatBytes, formatTrafficRateLabel } from "@/utils/format";
import { historyChartRangeSeconds } from "@/utils/historyRange";
import { resolveLoadRecordTotals } from "@/utils/loadMetrics";
import { usePreferences } from "@/hooks/usePreferences";
import type { LoadRecord, NodeMetrics } from "@/types/cfsm";
import { t, useLang } from "@/i18n";

const LOAD_HISTORY_SAMPLE_LIMIT = 360;
const LOAD_HISTORY_RENDER_LIMIT = 720;
/**
 * 「实时」档查 10 分钟档历史打底（后端认的最短档位），不再查整整一小时。
 *
 * 每个档位都会把实时样本接在历史后面之后（v1.2.18），「实时」要是还拿一小时打底，
 * 它和「1 小时」画出来就是同一张图（站长 2026-09-21：「这个实时和 1 小时都是 1 小时的数据」）。
 */
const REALTIME_QUERY_HOURS = DEFAULT_INSTANCE_LOAD_QUERY_HOURS;
/** 打底的行数上限：10 分钟按 30 秒一行约 20 行，留点余量给上报更密的探针。 */
const REALTIME_HISTORY_SEED_LIMIT = 60;
/**
 * 「实时」档最多显示这么长的一段。按**时间**卡而不是只按条数：探针 60 秒才报一次时，
 * 600 条就是 10 小时，那又变回「长区间」了。
 */
const REALTIME_WINDOW_SECONDS = 15 * 60;
const REALTIME_SAMPLE_LIMIT = 600;
/**
 * 回到前台、且离开超过这么久就把历史重拉一次。
 *
 * 页面在后台满 30 秒会断开实时推送（见 wsStore 的后台暂停），这段时间的数据只在后端的历史里，
 * 不补就是图上一个洞 —— 站长 2026-09-21 把面板切到后台去跑测速，回来后那一段峰值不在图上。
 */
const RESUME_REFETCH_HIDDEN_MS = 30_000;
/** 兜底：在前台但这么久没收到实时样本（WS 掉了、实时连接到时限），同样重拉一次补上。 */
const STALE_TAIL_REFETCH_MS = 5 * 60_000;
/**
 * 历史档多久把新到的实时样本画上去一次。
 *
 * 实时档每个样本都画（约 2 秒一帧）；历史档横轴动辄几小时到几天，两秒挪一次右端肉眼根本看不出，
 * 只是白白重画 8 张图。按区间宽度走：1 小时 10 秒、6 小时 30 秒、12 小时及以上 60 秒 ——
 * 大致是「右端往前挪一两个像素」的时间。样本照常每个都收（存在 ref 里），只是攒着一起画，
 * 所以这期间的尖峰（比如跑一次测速）不会漏。
 */
function liveCommitIntervalMs(hours: number): number {
  return Math.min(60, Math.max(10, hours * 5)) * 1000;
}

const CPU_KEYS = ["cpu"];
const MEMORY_KEYS = ["ram", "swap"];
const DISK_KEYS = ["disk"];
const DISK_IO_KEYS = ["diskRead", "diskWrite"];
const NETWORK_KEYS = ["netIn", "netOut"];
const CONNECTION_KEYS = ["connections", "udp"];
const PROCESS_KEYS = ["process"];

const SERIES_LABELS: Record<string, string> = {
  cpu: "CPU",
  ram: "内存",
  swap: "Swap",
  disk: "磁盘",
  diskRead: "读取",
  diskWrite: "写入",
  netIn: "下行",
  netOut: "上行",
  connections: "TCP",
  udp: "UDP",
  process: "进程",
};
const LOAD_METRIC_KEYS: string[] = [
  "cpu",
  "ram",
  "swap",
  "disk",
  "diskRead",
  "diskWrite",
  "netIn",
  "netOut",
  "connections",
  "udp",
  "process",
];

interface ChartPoint {
  time: number;
  [key: string]: number | null;
}

function metricData(points: ChartPoint[], keys: string[]): uPlot.AlignedData {
  const times = points.map((point) => point.time);
  return [times, ...keys.map((key) => points.map((point) => point[key] ?? null))] as uPlot.AlignedData;
}

function getHistoryRenderLimit(hours: number) {
  if (hours <= 4) return LOAD_HISTORY_SAMPLE_LIMIT;
  return LOAD_HISTORY_RENDER_LIMIT;
}

// 走与 Ping 图同一套时间分桶保峰降采样:抽点式降采样会随机丢掉桶内尖峰,
// 而负载/网速的瞬时突刺正是最需要保留的信息。
function downsamplePoints(points: ChartPoint[], limit: number) {
  if (points.length <= limit || limit < 2) return points;

  const times = points.map((point) => point.time);
  const perKey = LOAD_METRIC_KEYS.map((key) => points.map((point) => point[key]));
  const reduced = downsampleAligned(times, perKey, limit, true);
  return reduced.times.map((time, index) => {
    const point: ChartPoint = { time };
    LOAD_METRIC_KEYS.forEach((key, keyIndex) => {
      point[key] = reduced.perTask[keyIndex][index] ?? null;
    });
    return point;
  });
}

function getSeriesLabel(key: string) {
  return t(SERIES_LABELS[key] ?? key);
}

function pointFromNode(node: NodeMetrics): ChartPoint {
  return {
    time: node.updatedAt > 0 ? node.updatedAt / 1000 : Date.now() / 1000,
    cpu: node.cpuPct,
    // total 为 0 表示该指标不存在(如无 Swap),填 null 让 uPlot 不画线,而不是画一条假的 0%。
    ram: node.ramTotal > 0 ? (node.ramUsed / node.ramTotal) * 100 : null,
    swap: node.swapTotal > 0 ? (node.swapUsed / node.swapTotal) * 100 : null,
    disk: node.diskTotal > 0 ? (node.diskUsed / node.diskTotal) * 100 : null,
    diskRead: node.diskIo?.read_bps ?? null,
    diskWrite: node.diskIo?.write_bps ?? null,
    netIn: node.netDown,
    netOut: node.netUp,
    connections: node.connectionsTcp,
    udp: node.connectionsUdp,
    process: node.process,
  };
}

function formatTooltipValue(key: string, value: number | null | undefined, unit: string) {
  if (value == null || !Number.isFinite(value)) return "—";
  if (key === "netIn" || key === "netOut") return formatTrafficRateLabel(value);
  // 磁盘 IO 按字节算(MB/s)，网络按比特算(Mbps)——各自领域的习惯单位。
  if (key === "diskRead" || key === "diskWrite") return formatByteRateLabel(value);
  if (unit === "%") return `${value.toFixed(2)}%`;
  if (key === "process" || key === "connections" || key === "udp") return `${Math.round(value)}`;
  return value.toFixed(2);
}

function formatPercentAxisValue(value: number, min: number, max: number) {
  const span = Math.abs(max - min);
  if (span < 0.5) return `${value.toFixed(2)}%`;
  if (span < 5) return `${value.toFixed(1)}%`;
  return `${Math.round(value)}%`;
}

function formatNetworkAxisValue(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "";
  return formatTrafficRateLabel(value);
}

function formatByteRateAxisValue(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "";
  return formatByteRateLabel(value);
}

function formatCountAxisValue(value: number, min: number, max: number) {
  const span = Math.abs(max - min);
  if (span < 10) return value.toFixed(1);
  return `${Math.round(value)}`;
}

const SPLINE_PATHS = uPlot.paths.spline?.();

// 不含尺寸的配置。width/height 由调用方在另一个 memo 里加上，resize 时只改这两个 key，
// uplot-react 就会调 setSize() 而不是重建整个 chart。(用普通函数而非 hook——它不调任何
// hook；之前的 `use` 前缀会触发 rules-of-hooks lint。)
function buildBaseOptions({
  title,
  keys,
  colors,
  resolvedAppearance,
  rangeHours,
  spanGaps,
  axisKind,
  axisSize,
  xRangeRef,
  fillAllSeries,
  zoomable = false,
}: {
  title: string;
  keys: string[];
  colors: string[];
  resolvedAppearance: "light" | "dark";
  rangeHours: number;
  spanGaps?: boolean;
  axisKind: "percent" | "network" | "byteRate" | "count";
  axisSize?: number;
  /**
   * 历史档的横轴区间。传的是 ref 而不是值：区间右端会跟着实时样本往前推，值要是进了 options，
   * 每来一个样本 options 就换一份，uplot-react 会把整张图销毁重建，入场的「从左往右扫出」动画
   * 跟着重播一遍 —— 历史档每两秒刷一下就是这么来的。放进 ref 后 options 不变，只走 setData。
   */
  xRangeRef?: { readonly current: [number, number] | null };
  fillAllSeries?: boolean;
  /** 历史档支持鼠标框选放大；实时档彻底禁用拖拽缩放，避免残留。 */
  zoomable?: boolean;
}): Omit<uPlot.Options, "width" | "height"> {
  const isDark = resolvedAppearance === "dark";
  const { grid, text } = getAxisColors(isDark);
  const yAxisMinSize =
    axisSize ??
    (axisKind === "count" ? 24 : axisKind === "percent" ? 30 : 48);

  return {
    padding: [6, 4, 0, 0],
    cursor: {
      drag: zoomable
        ? { x: true, y: false, setScale: false, dist: 10 }
        : { x: false, y: false },
      points: { size: 7 },
    },
    legend: { show: false },
    scales: {
      x: xRangeRef
        ? {
            time: true,
            auto: false,
            range: (_u, min, max) => xRangeRef.current ?? [min, max],
          }
        : { time: true },
      y: { auto: true },
    },
    axes: [
      {
        stroke: text,
        font: CHART_AXIS_FONT,
        grid: { stroke: grid, width: 1 },
        ticks: { show: false },
        gap: 5,
        size: 18,
        values: createTimeAxisFormatter(rangeHours),
      },
      {
        stroke: text,
        font: CHART_AXIS_FONT,
        grid: { stroke: grid, width: 1 },
        ticks: { show: false },
        gap: 6,
        size: createAutoAxisSize(yAxisMinSize, 8),
        values: (self, splits) => {
          const min = Number(self.scales.y.min ?? 0);
          const max = Number(self.scales.y.max ?? 0);
          return splits.map((value) => {
            if (value === 0 && axisKind !== "percent") return "";
            if (axisKind === "network") return formatNetworkAxisValue(value);
            if (axisKind === "byteRate") return formatByteRateAxisValue(value);
            if (axisKind === "percent") return formatPercentAxisValue(value, min, max);
            return formatCountAxisValue(value, min, max);
          });
        },
      },
    ],
    series: [
      { label: "time" },
      ...keys.map((key, index) => {
        const strokeColor = colors[index] ?? colors[0];
        return {
          label: key,
          stroke: strokeColor,
          // Apple Stocks 风格柔光垂直渐变填充；双线对等（磁盘读/写）全填。
          fill:
            fillAllSeries || index === 0
              ? createVerticalGradientFill(strokeColor, isDark ? 0.24 : 0.18)
              : undefined,
          width: 1.7,
          paths: SPLINE_PATHS,
          spanGaps: spanGaps ?? false,
          points: { show: false },
        };
      }),
    ],
    hooks: {
      init: [
        (u) => {
          u.root.setAttribute("role", "img");
          u.root.setAttribute("aria-label", title);
        },
      ],
    },
  };
}

const ChartCard = memo(function ChartCard({
  icon,
  title,
  value,
  note,
  uuid,
  points,
  keys,
  colors,
  resolvedAppearance,
  rangeHours,
  unit = "",
  spanGaps,
  axisKind,
  axisSize,
  xRange,
  fillAllSeries,
  accent,
  compact = false,
  zoomable = false,
  canZoomFurther = false,
  onZoomRange,
  onResetZoom,
}: {
  icon: ReactNode;
  title: string;
  value: ReactNode;
  note?: ReactNode;
  uuid: string;
  points: ChartPoint[];
  keys: string[];
  colors: string[];
  resolvedAppearance: "light" | "dark";
  rangeHours: number;
  unit?: string;
  spanGaps?: boolean;
  axisKind: "percent" | "network" | "byteRate" | "count";
  axisSize?: number;
  xRange?: [number, number] | null;
  fillAllSeries?: boolean;
  /** 卡片边框/图标的主色。默认跟随第一条线，指标本身有固定色时用它覆盖。 */
  accent?: string;
  /** 双图同屏（方案 A）下启用更紧凑的图表高度，确保 1080p 单屏完整显示。 */
  compact?: boolean;
  zoomable?: boolean;
  canZoomFurther?: boolean;
  onZoomRange?: (range: [number, number]) => void;
  onResetZoom?: () => void;
}) {
  useLang();
  const { w, h, ref: chartSizeRef } = useResponsiveChartSize("grid", compact);
  const dataRef = useRef<uPlot.AlignedData>([[]]);
  const onZoomRef = useRef(onZoomRange);
  const onResetRef = useRef(onResetZoom);
  const [tooltip, setTooltip] = useState<ChartTooltipState>({
    show: false,
    left: 0,
    top: 0,
    rows: [],
    time: "",
  });
  const data = useMemo(() => metricData(points, keys), [points, keys]);
  const xRangeRef = useRef<[number, number] | null>(xRange ?? null);
  // 实时档不固定横轴（跟着数据走），历史档固定到查询区间；只有「固不固定」进 options，区间本身走 ref。
  const hasFixedXRange = rangeHours !== 0;
  const chartRef = useRef<uPlot | null>(null);
  useLayoutEffect(() => {
    dataRef.current = data;
    onZoomRef.current = onZoomRange;
    onResetRef.current = onResetZoom;
  }, [data, onResetZoom, onZoomRange]);
  useLayoutEffect(() => {
    xRangeRef.current = xRange ?? null;
    // 区间变了（含框选缩放 / 返回完整视图）而数据没变时，直接 setScale 1 帧更新，不重建图表。
    if (xRange) chartRef.current?.setScale("x", { min: xRange[0], max: xRange[1] });
  }, [xRange]);
  const baseOptions = useMemo(
    () =>
      buildBaseOptions({
        title,
        keys,
        colors,
        resolvedAppearance,
        rangeHours,
        spanGaps,
        axisKind,
        axisSize,
        xRangeRef: hasFixedXRange ? xRangeRef : undefined,
        fillAllSeries,
        zoomable,
      }),
    [
      axisKind,
      axisSize,
      colors,
      fillAllSeries,
      hasFixedXRange,
      keys,
      rangeHours,
      resolvedAppearance,
      spanGaps,
      title,
      zoomable,
    ],
  );

  const enhancedOptions = useMemo<Omit<uPlot.Options, "width" | "height">>(() => {
    const tooltip = buildChartTooltipHooks({
      dataRef,
      rangeHours,
      estimatedWidth: 176,
      setTooltip,
      buildRows: (idx) =>
        keys.map((key, keyIndex) => ({
          label: getSeriesLabel(key),
          value: formatTooltipValue(
            key,
            dataRef.current[keyIndex + 1]?.[idx] as number | null | undefined,
            unit,
          ),
          color: colors[keyIndex] ?? colors[0],
        })),
    });
    const zoom = zoomable
      ? buildChartZoomHooks({
          onZoom: (range) => onZoomRef.current?.(range),
          onReset: () => onResetRef.current?.(),
        })
      : null;
    return {
      ...baseOptions,
      hooks: {
        ...baseOptions.hooks,
        init: [...(baseOptions.hooks?.init ?? []), tooltip.onInit, ...(zoom ? [zoom.onInit] : [])],
        destroy: [
          ...(baseOptions.hooks?.destroy ?? []),
          tooltip.onDestroy,
          ...(zoom ? [zoom.onDestroy] : []),
        ],
        setCursor: [tooltip.onSetCursor],
        ...(zoom ? { setSelect: [zoom.onSetSelect] } : {}),
      },
    };
  }, [colors, keys, baseOptions, rangeHours, unit, zoomable]);

  const chartOptions = useMemo<uPlot.Options>(
    () => ({ ...enhancedOptions, width: w, height: h }) as uPlot.Options,
    [enhancedOptions, w, h],
  );

  return (
    <div
      className="instance-chart-card"
      style={{ "--chart-accent": accent ?? colors[0] } as CSSProperties}
    >
      <header className="instance-chart-card-head">
        <div className="instance-panel-subhead">
          {icon}
          <span>{title}</span>
        </div>
        <div className="instance-series-stats">
          <span className="tabular">{value}</span>
          {note != null && <span className="tabular text-(--text-tertiary)">{note}</span>}
        </div>
      </header>
      {/* 最小高度 = 图表高度：换时间段 / 开关丢包叠加时图表会按新 key 整个重建，旧图先卸掉、新图要等
          effect 才画上，中间有一帧这块是空的。不撑住的话整页瞬间矮几百像素，浏览器把滚动位置往上拽，
          看着就是「一点时间段按钮页面就跳回顶上」。 */}
      <div
        ref={chartSizeRef}
        className={zoomable && canZoomFurther ? "instance-uplot-wrap is-zoomable" : "instance-uplot-wrap"}
        style={{ minHeight: h }}
      >
        <UplotReact
          key={`${uuid}-${rangeHours}`}
          options={chartOptions}
          data={data}
          // 历史档也要重算：横轴右端跟着实时样本往前推（区间由 xRangeRef 给），纵轴跟着新数据伸缩。
          resetScales
          onCreate={(chart) => {
            chartRef.current = chart;
          }}
          onDelete={() => {
            chartRef.current = null;
          }}
        />
        <ChartTooltip tooltip={tooltip} />
      </div>
    </div>
  );
});

export function LoadChart({
  uuid,
  hours,
  active = true,
  compact = false,
  controls,
}: {
  uuid: string;
  hours: number;
  active?: boolean;
  /** 与 Ping 图表同屏展示时启用紧凑图高。 */
  compact?: boolean;
  /** 放在面板标题区中间的时间段选择条（由详情页传进来）；加载中、出错、没数据时也照样显示。 */
  controls?: ReactNode;
}) {
  const queryHours = hours === 0 ? REALTIME_QUERY_HOURS : hours;
  const { data, isError, isFetching, isLoading, isPlaceholderData, refetch } = useLoadRecords(
    uuid,
    queryHours,
    active,
  );
  const isRealtime = hours === 0;
  // 历史档也要实时值：历史只有打开时那一份，不接实时样本的话，页面开着的这段时间里
  // 发生的事（比如跑一次测速）在图上根本不会出现（站长 2026-09-21 反馈，内置主题是接着画的）。
  const node = useNodeMetrics(uuid, active);
  const meta = useNodeMeta(uuid);
  const layoutMode = useDetailLayoutMode();
  const useFocusSelector = layoutMode !== "desktop";
  const fallbackBodyHeight = useFocusSelector ? 248 : compact ? 322 : 374;
  const { ref: bodyHeightRef, minHeight: preservedBodyHeight } = usePreservedElementHeight(
    fallbackBodyHeight,
    `${layoutMode}:${compact ? "compact" : "full"}`,
  );
  const [activeMetricId, setActiveMetricId] = useState<
    "cpu" | "memory" | "disk" | "network" | "connections" | "process"
  >("cpu");
  const zoomScopeKey = `${uuid}:${hours}`;
  const [zoomState, setZoomState] = useState<{ key: string; range: [number, number] } | null>(null);
  const zoomRange = !isRealtime && zoomState?.key === zoomScopeKey ? zoomState.range : null;
  const handleResetZoom = useCallback(() => {
    setZoomState(null);
  }, []);
  const { resolvedAppearance } = usePreferences();
  const chartColors = useMemo(() => {
    const p = getChartPalette(resolvedAppearance === "dark");
    return {
      cpu: [p.cpu],
      memory: [p.memory, p.warning],
      disk: [p.disk],
      diskIo: [p.disk, p.memory],
      network: [p.success, p.cpu],
      connections: [p.cpu, p.memory],
      process: [p.disk],
      diskAccent: p.disk,
    };
  }, [resolvedAppearance]);
  const [realtimePoints, setRealtimePoints] = useState<ChartPoint[]>([]);
  /** 收到的全部实时样本。实时档每来一个就提交画上去；历史档按 {@link liveCommitIntervalMs} 攒着提交。 */
  const livePointsRef = useRef<ChartPoint[]>([]);
  /** 上一条实时样本的到达时刻，用来发现「断了一段」。 */
  const lastSampleAtRef = useRef(0);
  const totalFallbacks = useMemo(
    () => ({
      ramTotal: meta?.mem_total,
      swapTotal: meta?.swap_total,
      diskTotal: meta?.disk_total,
    }),
    [meta?.disk_total, meta?.mem_total, meta?.swap_total],
  );

  useEffect(() => {
    if (!active || !node) return;
    const now = Date.now();
    const sinceLast = lastSampleAtRef.current > 0 ? now - lastSampleAtRef.current : 0;
    lastSampleAtRef.current = now;
    // 断了很久才又收到样本：中间那段只有后端的历史里有，重拉一次把洞补上。
    if (sinceLast >= STALE_TAIL_REFETCH_MS) void refetch();
    const point = pointFromNode(node);
    // 实时档只看最近一段，超上限砍最老的；历史档要一直接到历史末尾，超上限改为抽稀（见 appendLiveChartPoint）。
    livePointsRef.current = appendLiveChartPoint(livePointsRef.current, point, {
      dense: isRealtime,
      limit: isRealtime ? REALTIME_SAMPLE_LIMIT : undefined,
    });
    if (isRealtime) setRealtimePoints(livePointsRef.current);
  }, [active, isRealtime, node, refetch]);

  // 历史档定时把攒下的实时样本画上去；没有新样本时引用不变，不会触发重画。
  useEffect(() => {
    if (!active || isRealtime) return;
    const timer = window.setInterval(() => {
      setRealtimePoints(livePointsRef.current);
    }, liveCommitIntervalMs(hours));
    return () => window.clearInterval(timer);
  }, [active, hours, isRealtime]);

  // 回到前台补历史：后台那段时间实时推送是断的，只靠实时样本接不回来。
  useEffect(() => {
    if (!active) return;
    let hiddenSince = document.hidden ? Date.now() : 0;
    const onVisibilityChange = () => {
      if (document.hidden) {
        hiddenSince = Date.now();
        return;
      }
      const awayMs = hiddenSince > 0 ? Date.now() - hiddenSince : 0;
      hiddenSince = 0;
      if (awayMs >= RESUME_REFETCH_HIDDEN_MS) void refetch();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [active, refetch]);

  useEffect(() => {
    livePointsRef.current = [];
    setRealtimePoints([]);
    lastSampleAtRef.current = 0;
  }, [hours, uuid]);

  const historyRecords = useMemo<Array<{ record: LoadRecord; time: number }>>(
    () =>
      (data?.records ?? [])
        .map((record) => ({ record, time: toChartSeconds(record.time) }))
        .filter(({ time }) => time > 0)
        .sort((left, right) => left.time - right.time),
    [data],
  );

  const historyPoints = useMemo<ChartPoint[]>(() => {
    const rawPoints = historyRecords.map(({ record, time }) => {
      const totals = resolveLoadRecordTotals(record, totalFallbacks);
      return {
        time,
        cpu: record.cpu,
        ram: totals.ramTotal > 0 ? (record.ram / totals.ramTotal) * 100 : null,
        swap: totals.swapTotal > 0 ? (record.swap / totals.swapTotal) * 100 : null,
        disk: totals.diskTotal > 0 ? (record.disk / totals.diskTotal) * 100 : null,
        diskRead: record.disk_read,
        diskWrite: record.disk_write,
        netIn: record.net_in,
        netOut: record.net_out,
        connections: record.connections,
        udp: record.connections_udp,
        process: record.process,
      };
    });
    const sampled = downsamplePoints(rawPoints, getHistoryRenderLimit(hours));
    const filled = fillMissingMetricPoints(sampled);
    return interpolateMetricGaps(filled, LOAD_METRIC_KEYS) as ChartPoint[];
  }, [historyRecords, hours, totalFallbacks]);

  const points = useMemo<ChartPoint[]>(() => {
    if (isRealtime) {
      const seeded = mergeHistoryWithLivePoints(
        historyPoints.slice(-REALTIME_HISTORY_SEED_LIMIT),
        realtimePoints,
      );
      const newest = seeded[seeded.length - 1]?.time;
      const windowed =
        newest == null
          ? seeded
          : seeded.filter((point) => point.time >= newest - REALTIME_WINDOW_SECONDS);
      return windowed.slice(-REALTIME_SAMPLE_LIMIT);
    }
    // 历史档：历史那段以历史为准，实时样本只接在它后面。
    return mergeHistoryWithLivePoints(historyPoints, realtimePoints);
  }, [historyPoints, isRealtime, realtimePoints]);

  // API 各回退路径不保证返回顺序,最新值必须取自按时间排好序的 historyRecords。
  const latestHistoryRecord = historyRecords[historyRecords.length - 1]?.record;
  const latestHistoryTotals = latestHistoryRecord
    ? resolveLoadRecordTotals(latestHistoryRecord, totalFallbacks)
    : null;
  // 磁盘 IO：有实时值就用实时值，否则看这段区间里有没有采到过。旧探针/旧后端不下发时
  // 整段都是 null，此时磁盘卡片退回原来的已用空间图。
  const latestDiskIo = useMemo(() => {
    if (node?.diskIo) {
      return { read: node.diskIo.read_bps, write: node.diskIo.write_bps };
    }
    if (latestHistoryRecord?.disk_read != null || latestHistoryRecord?.disk_write != null) {
      return {
        read: latestHistoryRecord.disk_read ?? 0,
        write: latestHistoryRecord.disk_write ?? 0,
      };
    }
    return null;
  }, [latestHistoryRecord, node?.diskIo]);
  const hasDiskIo = useMemo(
    () => points.some((point) => point.diskRead != null || point.diskWrite != null),
    [points],
  );
  const diskUsageLabel =
    node
      ? `${formatBytes(node.diskUsed)} / ${formatBytes(node.diskTotal)}`
      : latestHistoryRecord && latestHistoryTotals
        ? `${formatBytes(latestHistoryRecord.disk)} / ${formatBytes(latestHistoryTotals.diskTotal)}`
        : "—";
  const pointTimes = useMemo(() => points.map((point) => point.time), [points]);
  const lastPointTime = pointTimes[pointTimes.length - 1];
  const requestedXRange = useMemo(() => {
    if (isRealtime) return null;
    const range = historyChartRangeSeconds(data);
    // 后端给的区间截止到取数那一刻；实时样本接上来之后要把右端跟着推，否则新的点画在坐标轴外面。
    if (!range) return null;
    const extended: [number, number] =
      lastPointTime != null && lastPointTime > range[1]
        ? [range[0], lastPointTime]
        : range;
    return tightenHistoryXRange(extended, pointTimes);
  }, [data, isRealtime, lastPointTime, pointTimes]);
  const fullDataRange = useMemo<[number, number] | null>(() => {
    if (pointTimes.length >= 2 && pointTimes[pointTimes.length - 1] > pointTimes[0]) {
      return [pointTimes[0], pointTimes[pointTimes.length - 1]];
    }
    return requestedXRange;
  }, [pointTimes, requestedXRange]);
  const minZoomSpanSeconds = useMemo(
    () => computeMinZoomSpanSeconds(pointTimes, fullDataRange),
    [fullDataRange, pointTimes],
  );
  const canZoomFurther =
    !isRealtime &&
    fullDataRange != null &&
    fullDataRange[1] - fullDataRange[0] > minZoomSpanSeconds * 1.05 &&
    (!zoomRange || zoomRange[1] - zoomRange[0] > minZoomSpanSeconds * 1.05);
  const handleZoomRange = useCallback(
    (range: [number, number]) => {
      if (hours === 0 || !fullDataRange) return;
      const clamped = clampZoomSelection(range, fullDataRange, minZoomSpanSeconds, zoomRange);
      if (clamped) {
        setZoomState({ key: `${uuid}:${hours}`, range: clamped });
      }
    },
    [fullDataRange, hours, minZoomSpanSeconds, uuid, zoomRange],
  );
  const effectiveXRange = zoomRange ?? requestedXRange;

  if (isLoading) {
    return (
      <InstancePanel title={t("负载图表")} controls={controls} className="instance-chart-panel">
        <InstanceChartLoadingBody minHeight={preservedBodyHeight} />
      </InstancePanel>
    );
  }

  if (isError && !points.length) {
    return (
      <InstancePanel title={t("负载图表")} controls={controls} className="instance-chart-panel">
        <div className="instance-empty" style={{ minHeight: preservedBodyHeight }}>
          <span>{t("负载历史加载失败")}</span>
          <button
            type="button"
            className="instance-toggle-button"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-busy={isFetching}
          >
            {isFetching ? t("重试中") : t("重试")}
          </button>
        </div>
      </InstancePanel>
    );
  }

  if (!points.length) {
    return (
      <InstancePanel title={t("负载图表")} controls={controls} className="instance-chart-panel">
        <div className="instance-empty" style={{ minHeight: preservedBodyHeight }}>
          {t("暂无负载历史数据")}
        </div>
      </InstancePanel>
    );
  }

  const cpuPct = node ? node.cpuPct : (points[points.length - 1]?.cpu ?? 0);
  const ramPct =
    node && node.ramTotal > 0
      ? (node.ramUsed / node.ramTotal) * 100
      : latestHistoryRecord && latestHistoryTotals && latestHistoryTotals.ramTotal > 0
        ? (latestHistoryRecord.ram / latestHistoryTotals.ramTotal) * 100
        : null;
  const diskPct =
    node && node.diskTotal > 0
      ? (node.diskUsed / node.diskTotal) * 100
      : latestHistoryRecord && latestHistoryTotals && latestHistoryTotals.diskTotal > 0
        ? (latestHistoryRecord.disk / latestHistoryTotals.diskTotal) * 100
        : null;
  const netDownNow = node ? node.netDown : (latestHistoryRecord?.net_in ?? null);
  const netUpNow = node ? node.netUp : (latestHistoryRecord?.net_out ?? null);
  const tcpNow = node ? node.connectionsTcp : (latestHistoryRecord ? Math.round(latestHistoryRecord.connections ?? 0) : null);
  const udpNow = node ? node.connectionsUdp : (latestHistoryRecord ? Math.round(latestHistoryRecord.connections_udp ?? 0) : null);
  const procNow = node ? node.process : (latestHistoryRecord ? Math.round(latestHistoryRecord.process ?? 0) : null);

  const metricSpecs = [
    {
      id: "cpu" as const,
      icon: <Cpu size={13} />,
      title: "CPU",
      tileValue: `${cpuPct.toFixed(cpuPct >= 10 ? 1 : 2)}%`,
      value: `${cpuPct.toFixed(2)}%`,
      note: t("使用率") as ReactNode,
      keys: CPU_KEYS,
      colors: chartColors.cpu,
      unit: "%",
      axisKind: "percent" as const,
      axisSize: undefined as number | undefined,
      fillAllSeries: undefined as boolean | undefined,
      accent: chartColors.cpu[0],
    },
    {
      id: "memory" as const,
      icon: <MemoryStick size={13} />,
      title: t("内存"),
      tileValue: ramPct != null ? `${ramPct.toFixed(0)}%` : "—",
      value: node
        ? `${formatBytes(node.ramUsed)} / ${formatBytes(node.ramTotal)}`
        : latestHistoryRecord && latestHistoryTotals
          ? `${formatBytes(latestHistoryRecord.ram)} / ${formatBytes(latestHistoryTotals.ramTotal)}`
          : "—",
      note: (node
        ? node.swapTotal
          ? `Swap ${formatBytes(node.swapUsed)} / ${formatBytes(node.swapTotal)}`
          : t("Swap 无")
        : latestHistoryRecord && latestHistoryTotals && latestHistoryTotals.swapTotal > 0
          ? `Swap ${formatBytes(latestHistoryRecord.swap)} / ${formatBytes(latestHistoryTotals.swapTotal)}`
          : t("Swap 无")) as ReactNode,
      keys: MEMORY_KEYS,
      colors: chartColors.memory,
      unit: "%",
      axisKind: "percent" as const,
      axisSize: undefined as number | undefined,
      fillAllSeries: undefined as boolean | undefined,
      accent: chartColors.memory[0],
    },
    // 磁盘卡片画 IO 速率，已用空间挪到副标题；探针没上报 IO 时整卡退回原来的空间占用图。
    hasDiskIo
      ? {
          id: "disk" as const,
          icon: <HardDrive size={13} />,
          title: t("磁盘 IO"),
          tileValue: latestDiskIo ? formatByteRateLabel(latestDiskIo.read + latestDiskIo.write) : "—",
          value: latestDiskIo
            ? t("读 {read} · 写 {write}", {
                read: formatByteRateLabel(latestDiskIo.read),
                write: formatByteRateLabel(latestDiskIo.write),
              })
            : "—",
          note: (diskUsageLabel === "—" ? t("已用空间 —") : t("已用 {value}", { value: diskUsageLabel })) as ReactNode,
          keys: DISK_IO_KEYS,
          colors: chartColors.diskIo,
          unit: "",
          axisKind: "byteRate" as const,
          axisSize: undefined as number | undefined,
          fillAllSeries: true,
          accent: chartColors.diskAccent,
        }
      : {
          id: "disk" as const,
          icon: <HardDrive size={13} />,
          title: t("磁盘"),
          tileValue: diskPct != null ? `${diskPct.toFixed(0)}%` : "—",
          value: diskUsageLabel,
          note: t("已用空间") as ReactNode,
          keys: DISK_KEYS,
          colors: chartColors.disk,
          unit: "%",
          axisKind: "percent" as const,
          axisSize: undefined as number | undefined,
          fillAllSeries: undefined as boolean | undefined,
          accent: chartColors.disk[0],
        },
    {
      id: "network" as const,
      icon: <Network size={13} />,
      title: t("网络"),
      tileValue: netDownNow != null && netUpNow != null ? formatTrafficRateLabel(netDownNow + netUpNow) : "—",
      value:
        netDownNow != null && netUpNow != null
          ? `${formatTrafficRateLabel(netDownNow)} / ${formatTrafficRateLabel(netUpNow)}`
          : "—",
      // 本计费周期的上下行（按重置日清零），和信息面板、首页卡片同一口径。
      note: (
        <span className="instance-overview-multi" title={t("本期流量（按重置日清零）")}>
          <span className="inline-flex items-center gap-1"><ArrowDown size={11} />{node ? formatBytes(node.trafficDownMonthly) : "—"}</span>
          <span className="inline-flex items-center gap-1"><ArrowUp size={11} />{node ? formatBytes(node.trafficUpMonthly) : "—"}</span>
        </span>
      ),
      keys: NETWORK_KEYS,
      colors: chartColors.network,
      unit: "",
      axisKind: "network" as const,
      axisSize: undefined as number | undefined,
      fillAllSeries: undefined as boolean | undefined,
      accent: chartColors.network[0],
    },
    {
      id: "connections" as const,
      icon: <Workflow size={13} />,
      title: t("连接数"),
      tileValue: tcpNow != null && udpNow != null ? String(tcpNow + udpNow) : "—",
      value: tcpNow != null && udpNow != null ? `TCP ${tcpNow} / UDP ${udpNow}` : "—",
      note: t("连接") as ReactNode,
      keys: CONNECTION_KEYS,
      colors: chartColors.connections,
      unit: "",
      axisKind: "count" as const,
      axisSize: undefined as number | undefined,
      fillAllSeries: undefined as boolean | undefined,
      accent: chartColors.connections[0],
    },
    {
      id: "process" as const,
      icon: <Gauge size={13} />,
      title: t("进程"),
      tileValue: procNow != null ? String(procNow) : "—",
      value: procNow != null ? String(procNow) : "—",
      note: (node
        ? t("负载 {value}", { value: `${node.load1.toFixed(2)} | ${node.load5.toFixed(2)} | ${node.load15.toFixed(2)}` })
        : latestHistoryRecord
          ? t("负载 {value}", { value: (latestHistoryRecord.load ?? 0).toFixed(2) })
          : "—") as ReactNode,
      keys: PROCESS_KEYS,
      colors: chartColors.process,
      unit: "",
      axisKind: "count" as const,
      axisSize: undefined as number | undefined,
      fillAllSeries: undefined as boolean | undefined,
      accent: chartColors.process[0],
    },
  ];

  const activeMetric = metricSpecs.find((spec) => spec.id === activeMetricId) ?? metricSpecs[0];

  return (
    <InstancePanel
      title={t("负载图表")}
      controls={controls}
      aside={
        <div className="instance-chart-headmeta">
          {zoomRange ? (
            <ZoomResetButton range={zoomRange} onReset={handleResetZoom} />
          ) : (
            canZoomFurther && <ZoomHint />
          )}
          <button
            type="button"
            className="instance-toggle-button"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-busy={isFetching}
          >
            <RefreshCw size={14} aria-hidden />
            {isFetching ? t("刷新中") : t("刷新")}
          </button>
        </div>
      }
      // 换档后新数据回来之前显示的是上一档的图（见 keepPreviousRangeData），压暗一点表示正在换。
      className={isPlaceholderData ? "instance-chart-panel is-switching" : "instance-chart-panel"}
    >
      {useFocusSelector ? (
        <div ref={bodyHeightRef} className="instance-load-mobile">
          <div className="instance-load-mobile-selector" role="tablist" aria-label={t("切换负载指标")}>
            {metricSpecs.map((spec) => {
              const selected = spec.id === activeMetric.id;
              return (
                <button
                  key={spec.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className="instance-load-mobile-tile"
                  data-active={selected ? "true" : "false"}
                  style={{ "--tile-accent": spec.accent } as CSSProperties}
                  onClick={() => setActiveMetricId(spec.id)}
                >
                  <span className="instance-load-mobile-tile-head">
                    <span className="instance-load-mobile-tile-dot" aria-hidden />
                    <span className="instance-load-mobile-tile-label">{spec.title}</span>
                  </span>
                  <span className="instance-load-mobile-tile-value tabular">{spec.tileValue}</span>
                </button>
              );
            })}
          </div>
          <ChartCard
            key={`${activeMetric.id}-${activeMetric.keys.join("-")}`}
            icon={activeMetric.icon}
            title={activeMetric.title}
            uuid={`${uuid}-${activeMetric.id}`}
            compact={compact}
            value={activeMetric.value}
            note={activeMetric.note}
            points={points}
            keys={activeMetric.keys}
            colors={activeMetric.colors}
            resolvedAppearance={resolvedAppearance}
            rangeHours={hours}
            unit={activeMetric.unit}
            axisKind={activeMetric.axisKind}
            axisSize={activeMetric.axisSize}
            xRange={effectiveXRange}
            fillAllSeries={activeMetric.fillAllSeries}
            accent={activeMetric.accent}
            zoomable={!isRealtime}
            canZoomFurther={canZoomFurther}
            onZoomRange={handleZoomRange}
            onResetZoom={handleResetZoom}
          />
        </div>
      ) : (
        <div ref={bodyHeightRef} className="instance-chart-grid">
          {metricSpecs.map((spec) => (
            <ChartCard
              key={spec.id}
              icon={spec.icon}
              title={spec.title}
              uuid={uuid}
              compact={compact}
              value={spec.value}
              note={spec.note}
              points={points}
              keys={spec.keys}
              colors={spec.colors}
              resolvedAppearance={resolvedAppearance}
              rangeHours={hours}
              unit={spec.unit}
              axisKind={spec.axisKind}
              axisSize={spec.axisSize}
              xRange={effectiveXRange}
              fillAllSeries={spec.fillAllSeries}
              accent={spec.accent}
              zoomable={!isRealtime}
              canZoomFurther={canZoomFurther}
              onZoomRange={handleZoomRange}
              onResetZoom={handleResetZoom}
            />
          ))}
        </div>
      )}
    </InstancePanel>
  );
}
