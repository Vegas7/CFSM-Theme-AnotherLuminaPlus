/**
 * 上半部分是 CF-Server-Monitor 后端的原始响应结构（轻量纯 TS 宽松解析，容忍字段缺失/类型漂移），
 * 下半部分是主题内部的展示模型。两者之间由 `@/services/cfsm/mappers` 转换。
 */

export type ParseResult<T> =
  | { success: true; data: T }
  | { success: false; error: { issues: Array<{ message: string }> } };

export interface ResponseSchema<T> {
  safeParse(input: unknown): ParseResult<T>;
  parse(input: unknown): T;
}

function createSchema<T>(safeParse: (input: unknown) => ParseResult<T>): ResponseSchema<T> {
  return {
    safeParse,
    parse(input: unknown): T {
      const result = safeParse(input);
      if (!result.success) {
        throw new Error(result.error.issues[0]?.message ?? "Invalid payload");
      }
      return result.data;
    },
  };
}

function fail<T>(message: string): ParseResult<T> {
  return { success: false, error: { issues: [{ message }] } };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}

function asOptionalString(value: unknown): string | undefined {
  if (value == null) return undefined;
  return asString(value, "");
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function asOptionalNumber(value: unknown): number | undefined {
  if (value == null) return undefined;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function asNullableNumber(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asRecord(value: unknown): Record<string, unknown> {
  return isPlainRecord(value) ? value : {};
}

/**
 * 官方 ping/loss 字段三态规范：
 * - false（或未返回/未配置）：不显示
 * - null：本轮探测超时（Timeout）
 * - number（含 0）：有效数据（0% 丢包必须正常显示）
 */
export type ProbeMetric = number | null | false;

export function coerceProbeMetric(value: unknown): ProbeMetric {
  if (value === false || value === undefined) return false;
  if (value === null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return false;
}

export const probeMetricValue: ResponseSchema<ProbeMetric> = createSchema((input) => ({
  success: true,
  data: coerceProbeMetric(input),
}));

/** 磁盘 IO；旧探针或全零时后端不会下发该对象。 */
export interface DiskIo extends Record<string, unknown> {
  read_bps: number;
  write_bps: number;
  read_iops: number;
  write_iops: number;
  await_ms: number;
  util: number;
}

function parseDiskIo(raw: unknown): DiskIo | undefined {
  if (!isPlainRecord(raw)) return undefined;
  return {
    ...raw,
    read_bps: asNumber(raw.read_bps, 0),
    write_bps: asNumber(raw.write_bps, 0),
    read_iops: asNumber(raw.read_iops, 0),
    write_iops: asNumber(raw.write_iops, 0),
    await_ms: asNumber(raw.await_ms, 0),
    util: asNumber(raw.util, 0),
  };
}

export const DiskIoSchema: ResponseSchema<DiskIo> = createSchema((input) => {
  const data = parseDiskIo(input);
  return data ? { success: true, data } : fail("Expected disk IO object");
});

export interface GpuEntry extends Record<string, unknown> {
  id: string;
  name: string;
  info: number | null;
}

export const GpuEntrySchema: ResponseSchema<GpuEntry> = createSchema((input) => {
  if (!isPlainRecord(input)) return fail("Expected GPU entry object");
  return {
    success: true,
    data: {
      ...input,
      id: asString(input.id, ""),
      name: asString(input.name, ""),
      info: asNullableNumber(input.info),
    },
  };
});

/**
 * `/api/servers` 下发的一小时探测窗口中的一个点。
 *
 * 固定 30 个槽位、每 2 分钟一个，`ping` 与 `loss` 各一个数组。
 * 线路值三态：false=未配置/未取样；null=超时；number=正常值。
 */
export interface LatencyPoint extends Record<string, unknown> {
  ts: number;
  ct: ProbeMetric;
  cu: ProbeMetric;
  cm: ProbeMetric;
  bd: ProbeMetric;
  // 后端 2.8.5 Beta4 起多出来的四个自定义槽位。老后端不下发，读出来是 undefined → false。
  node_1: ProbeMetric;
  node_2: ProbeMetric;
  node_3: ProbeMetric;
  node_4: ProbeMetric;
}

function parseLatencyPoint(raw: unknown): LatencyPoint | null {
  if (!isPlainRecord(raw)) return null;
  return {
    ...raw,
    ts: asNumber(raw.ts, 0),
    ct: coerceProbeMetric(raw.ct),
    cu: coerceProbeMetric(raw.cu),
    cm: coerceProbeMetric(raw.cm),
    bd: coerceProbeMetric(raw.bd),
    node_1: coerceProbeMetric(raw.node_1),
    node_2: coerceProbeMetric(raw.node_2),
    node_3: coerceProbeMetric(raw.node_3),
    node_4: coerceProbeMetric(raw.node_4),
  };
}

export const LatencyPointSchema: ResponseSchema<LatencyPoint> = createSchema((input) => {
  const data = parseLatencyPoint(input);
  return data ? { success: true, data } : fail("Expected latency point object");
});

function parseLatencyArray(raw: unknown): LatencyPoint[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: LatencyPoint[] = [];
  for (const item of raw) {
    const parsed = parseLatencyPoint(item);
    if (parsed) out.push(parsed);
  }
  return out;
}

/**
 * `/api/servers` 与 `/api/server` 的服务器对象。
 *
 * 单位约定（与后端一致）：`ram_*` / `swap_*` / `disk_*` 为 MiB，网络速率与累计量为字节，
 * `traffic_limit` 为 GB，`boot_time` / `last_updated` 为毫秒时间戳。
 */
export interface CfsmServer extends Record<string, unknown> {
  id: string;
  name: string;
  server_group: string;
  tags: string;
  price: string;
  billing_cycle: string;
  auto_renewal: string;
  currency: string;
  expire_date: string;
  traffic_limit: string;
  traffic_calc_type: string;
  reset_day: number;
  report_interval: number;
  is_hidden: string;
  sort_order: number;

  cpu: number;
  load_avg: string;
  net_in_speed: number;
  net_out_speed: number;
  net_rx: number;
  net_tx: number;
  net_rx_monthly: number;
  net_tx_monthly: number;
  processes: number;
  tcp_conn: number;
  udp_conn: number;

  ping_ct: ProbeMetric;
  ping_cu: ProbeMetric;
  ping_cm: ProbeMetric;
  ping_bd: ProbeMetric;
  ping_node_1: ProbeMetric;
  ping_node_2: ProbeMetric;
  ping_node_3: ProbeMetric;
  ping_node_4: ProbeMetric;
  loss_ct: ProbeMetric;
  loss_cu: ProbeMetric;
  loss_cm: ProbeMetric;
  loss_bd: ProbeMetric;
  loss_node_1: ProbeMetric;
  loss_node_2: ProbeMetric;
  loss_node_3: ProbeMetric;
  loss_node_4: ProbeMetric;
  // Workers 2.8.3 Beta2 起下发的一小时探测窗口；旧版本没有这两个字段。
  ping?: LatencyPoint[];
  loss?: LatencyPoint[];

  ram_total: number;
  ram_used: number;
  swap_total: number;
  swap_used: number;
  disk_total: number;
  disk_used: number;
  disk?: DiskIo;

  cpu_cores: number;
  cpu_info: string;
  gpu_info?: unknown;
  arch: string;
  os: string;
  kernel_version: string;
  region: string;
  ip_v4: string;
  ip_v6: string;
  boot_time: string;
  agent_version: string;
  last_updated: number;
  timestamp: number;
  is_online?: boolean;
}

function parseCfsmServer(raw: unknown): ParseResult<CfsmServer> {
  if (!isPlainRecord(raw)) return fail("Expected server object");
  if (typeof raw.id !== "string" && typeof raw.id !== "number") {
    return fail("Expected server id");
  }
  return {
    success: true,
    data: {
      ...raw,
      id: String(raw.id),
      name: asString(raw.name, ""),
      server_group: asString(raw.server_group, ""),
      tags: asString(raw.tags, ""),
      price: asString(raw.price, ""),
      billing_cycle: asString(raw.billing_cycle, ""),
      auto_renewal: asString(raw.auto_renewal, ""),
      currency: asString(raw.currency, ""),
      expire_date: asString(raw.expire_date, ""),
      traffic_limit: asString(raw.traffic_limit, ""),
      traffic_calc_type: asString(raw.traffic_calc_type, ""),
      reset_day: asNumber(raw.reset_day, 0),
      report_interval: asNumber(raw.report_interval, 0),
      is_hidden: asString(raw.is_hidden, "0"),
      sort_order: asNumber(raw.sort_order, 0),

      cpu: asNumber(raw.cpu, 0),
      load_avg: asString(raw.load_avg, ""),
      net_in_speed: asNumber(raw.net_in_speed, 0),
      net_out_speed: asNumber(raw.net_out_speed, 0),
      net_rx: asNumber(raw.net_rx, 0),
      net_tx: asNumber(raw.net_tx, 0),
      net_rx_monthly: asNumber(raw.net_rx_monthly, 0),
      net_tx_monthly: asNumber(raw.net_tx_monthly, 0),
      processes: asNumber(raw.processes, 0),
      tcp_conn: asNumber(raw.tcp_conn, 0),
      udp_conn: asNumber(raw.udp_conn, 0),

      ping_ct: coerceProbeMetric(raw.ping_ct),
      ping_cu: coerceProbeMetric(raw.ping_cu),
      ping_cm: coerceProbeMetric(raw.ping_cm),
      ping_bd: coerceProbeMetric(raw.ping_bd),
      ping_node_1: coerceProbeMetric(raw.ping_node_1),
      ping_node_2: coerceProbeMetric(raw.ping_node_2),
      ping_node_3: coerceProbeMetric(raw.ping_node_3),
      ping_node_4: coerceProbeMetric(raw.ping_node_4),
      loss_ct: coerceProbeMetric(raw.loss_ct),
      loss_cu: coerceProbeMetric(raw.loss_cu),
      loss_cm: coerceProbeMetric(raw.loss_cm),
      loss_bd: coerceProbeMetric(raw.loss_bd),
      loss_node_1: coerceProbeMetric(raw.loss_node_1),
      loss_node_2: coerceProbeMetric(raw.loss_node_2),
      loss_node_3: coerceProbeMetric(raw.loss_node_3),
      loss_node_4: coerceProbeMetric(raw.loss_node_4),
      ping: parseLatencyArray(raw.ping),
      loss: parseLatencyArray(raw.loss),

      ram_total: asNumber(raw.ram_total, 0),
      ram_used: asNumber(raw.ram_used, 0),
      swap_total: asNumber(raw.swap_total, 0),
      swap_used: asNumber(raw.swap_used, 0),
      disk_total: asNumber(raw.disk_total, 0),
      disk_used: asNumber(raw.disk_used, 0),
      disk: parseDiskIo(raw.disk),

      cpu_cores: asNumber(raw.cpu_cores, 0),
      cpu_info: asString(raw.cpu_info, ""),
      gpu_info: raw.gpu_info,
      arch: asString(raw.arch, ""),
      os: asString(raw.os, ""),
      kernel_version: asString(raw.kernel_version, ""),
      region: asString(raw.region, ""),
      ip_v4: asString(raw.ip_v4, "0"),
      ip_v6: asString(raw.ip_v6, "0"),
      boot_time: asString(raw.boot_time, ""),
      agent_version: asString(raw.agent_version, ""),
      last_updated: asNumber(raw.last_updated, 0),
      timestamp: asNumber(raw.timestamp, 0),
      is_online: typeof raw.is_online === "boolean" ? raw.is_online : undefined,
    },
  };
}

export const CfsmServerSchema: ResponseSchema<CfsmServer> = createSchema(parseCfsmServer);

export type CfsmServerPatch = Partial<CfsmServer> & Record<string, unknown>;

export interface LatestReportUpdateSample extends Record<string, unknown> {
  ts?: number;
  data?: Record<string, unknown>;
  payload?: Record<string, unknown>;
  metrics?: Record<string, unknown>;
}

export interface LatestReportUpdate extends Record<string, unknown> {
  serverId: string;
  reportTs?: number;
  reportAgeMs?: number;
  samples: LatestReportUpdateSample[];
}

function parseLatestReportUpdate(raw: unknown): ParseResult<LatestReportUpdate> {
  if (!isPlainRecord(raw)) return fail("Expected latest report update object");
  if (typeof raw.serverId !== "string" && typeof raw.serverId !== "number") {
    return fail("Expected serverId");
  }
  const samples: LatestReportUpdateSample[] = [];
  if (Array.isArray(raw.samples)) {
    for (const item of raw.samples) {
      if (!isPlainRecord(item)) continue;
      samples.push({
        ...item,
        ts: asOptionalNumber(item.ts),
        data: isPlainRecord(item.data) ? item.data : undefined,
        payload: isPlainRecord(item.payload) ? item.payload : undefined,
        metrics: isPlainRecord(item.metrics) ? item.metrics : undefined,
      });
    }
  }
  return {
    success: true,
    data: {
      ...raw,
      serverId: String(raw.serverId),
      reportTs: asOptionalNumber(raw.reportTs),
      reportAgeMs: asOptionalNumber(raw.reportAgeMs),
      samples,
    },
  };
}

export const LatestReportUpdateSchema: ResponseSchema<LatestReportUpdate> =
  createSchema(parseLatestReportUpdate);

export interface SysConfig extends Record<string, unknown> {
  show_price: boolean;
  show_expire: boolean;
  show_tf: boolean;
  show_time: boolean;
  /**
   * 后端是否输出首页的**详细** ping/loss（`servers[].ping[]` / `loss[]` 那一小时窗口）。
   * 默认 true：老版本后端没有这个字段，而它们是一直输出详细数据的。
   */
  show_three_net_details: boolean;
  long_history_points?: number;
  display_mode?: string;
}

function parseSysConfig(raw: unknown): SysConfig {
  const src = asRecord(raw);
  return {
    ...src,
    show_price: asBool(src.show_price, true),
    show_expire: asBool(src.show_expire, true),
    show_tf: asBool(src.show_tf, true),
    show_time: asBool(src.show_time, true),
    show_three_net_details: asBool(src.show_three_net_details, true),
    long_history_points: asOptionalNumber(src.long_history_points),
    display_mode: asOptionalString(src.display_mode),
  };
}

export const SysConfigSchema: ResponseSchema<SysConfig> = createSchema((input) => {
  if (!isPlainRecord(input)) return fail("Expected sysConfig object");
  return { success: true, data: parseSysConfig(input) };
});

export interface ServersResponse extends Record<string, unknown> {
  servers: CfsmServer[];
  latestReportUpdates: LatestReportUpdate[];
  stats: Partial<{
    total: number;
    online: number;
    offline: number;
    globalSpeedIn: number;
    globalSpeedOut: number;
    globalNetTx: number;
    globalNetRx: number;
  }> &
    Record<string, unknown>;
  regionStats: Record<string, number>;
  sysConfig: SysConfig;
}

export const ServersResponseSchema: ResponseSchema<ServersResponse> = createSchema((input) => {
  if (!isPlainRecord(input)) return fail("Expected servers response object");
  const servers: CfsmServer[] = [];
  if (Array.isArray(input.servers)) {
    for (const item of input.servers) {
      const parsed = parseCfsmServer(item);
      if (!parsed.success) return parsed;
      servers.push(parsed.data);
    }
  }
  const latestReportUpdates: LatestReportUpdate[] = [];
  if (Array.isArray(input.latestReportUpdates)) {
    for (const item of input.latestReportUpdates) {
      const parsed = parseLatestReportUpdate(item);
      if (parsed.success) latestReportUpdates.push(parsed.data);
    }
  }
  const rawStats = asRecord(input.stats);
  const stats: ServersResponse["stats"] = { ...rawStats };
  for (const key of [
    "total",
    "online",
    "offline",
    "globalSpeedIn",
    "globalSpeedOut",
    "globalNetTx",
    "globalNetRx",
  ] as const) {
    if (key in rawStats) stats[key] = asNumber(rawStats[key], 0);
  }
  const regionStats: Record<string, number> = {};
  if (isPlainRecord(input.regionStats)) {
    for (const [k, v] of Object.entries(input.regionStats)) {
      regionStats[k] = asNumber(v, 0);
    }
  }
  return {
    success: true,
    data: {
      ...input,
      servers,
      latestReportUpdates,
      stats,
      regionStats,
      sysConfig: parseSysConfig(input.sysConfig),
    },
  };
});

export interface SiteConfig extends Record<string, unknown> {
  version: string;
  last_workers_version: string;
  last_agent_version: string;
  is_public: boolean;
  authorization: boolean;
  turnstile_enabled: boolean;
  turnstile_login_enabled: boolean;
  turnstile_site_key: string;
  site_title: string;
  background_image: string;
  custom_head: string;
  custom_body: string;
  default_language: string;
  display_mode: string;
  preferred_theme: string;
  theme_options: Record<string, unknown>;
  verified: boolean;
  turnstile_verified: string;
  long_history_points: number;
  frontend_ws_timeout_minutes: number;
  custom_ct_name: string;
  custom_cu_name: string;
  custom_cm_name: string;
  custom_bd_name: string;
  node_1_name: string;
  node_2_name: string;
  node_3_name: string;
  node_4_name: string;
  latency_window?: {
    points?: number;
    hours?: number;
  } & Record<string, unknown>;
}

export const SiteConfigSchema: ResponseSchema<SiteConfig> = createSchema((input) => {
  if (!isPlainRecord(input)) return fail("Expected site config object");
  const rawWindow = isPlainRecord(input.latency_window) ? input.latency_window : undefined;
  return {
    success: true,
    data: {
      ...input,
      version: asString(input.version, ""),
      last_workers_version: asString(input.last_workers_version, ""),
      last_agent_version: asString(input.last_agent_version, ""),
      is_public: asBool(input.is_public, true),
      authorization: asBool(input.authorization, false),
      turnstile_enabled: asBool(input.turnstile_enabled, false),
      turnstile_login_enabled: asBool(input.turnstile_login_enabled, false),
      turnstile_site_key: asString(input.turnstile_site_key, ""),
      site_title: asString(input.site_title, ""),
      background_image: asString(input.background_image, ""),
      custom_head: asString(input.custom_head, ""),
      custom_body: asString(input.custom_body, ""),
      default_language: asString(input.default_language, ""),
      display_mode: asString(input.display_mode, ""),
      preferred_theme: asString(input.preferred_theme, ""),
      theme_options: asRecord(input.theme_options),
      verified: asBool(input.verified, false),
      turnstile_verified: asString(input.turnstile_verified, ""),
      long_history_points: asNumber(input.long_history_points, 120),
      frontend_ws_timeout_minutes: asNumber(input.frontend_ws_timeout_minutes, 0),
      custom_ct_name: asString(input.custom_ct_name, ""),
      custom_cu_name: asString(input.custom_cu_name, ""),
      custom_cm_name: asString(input.custom_cm_name, ""),
      custom_bd_name: asString(input.custom_bd_name, ""),
      node_1_name: asString(input.node_1_name, ""),
      node_2_name: asString(input.node_2_name, ""),
      node_3_name: asString(input.node_3_name, ""),
      node_4_name: asString(input.node_4_name, ""),
      latency_window: rawWindow
        ? {
            ...rawWindow,
            points: asOptionalNumber(rawWindow.points),
            hours: asOptionalNumber(rawWindow.hours),
          }
        : undefined,
    },
  };
});

/** `/api/history/all` 的一行；字段随后端列定义，缺失时按 0 处理。 */
export interface HistoryRow extends Record<string, unknown> {
  timestamp: number;
  cpu: number;
  gpu_info?: unknown;
  ram_total: number;
  ram_used: number;
  swap_total: number;
  swap_used: number;
  disk_total: number;
  disk_used: number;
  disk?: DiskIo;
  disk_read_bps?: number;
  disk_write_bps?: number;
  disk_read_iops?: number;
  disk_write_iops?: number;
  disk_await_ms?: number;
  disk_util?: number;
  processes: number;
  net_in_speed: number;
  net_out_speed: number;
  tcp_conn: number;
  udp_conn: number;
  ping_ct: ProbeMetric;
  ping_cu: ProbeMetric;
  ping_cm: ProbeMetric;
  ping_bd: ProbeMetric;
  ping_node_1: ProbeMetric;
  ping_node_2: ProbeMetric;
  ping_node_3: ProbeMetric;
  ping_node_4: ProbeMetric;
  loss_ct: ProbeMetric;
  loss_cu: ProbeMetric;
  loss_cm: ProbeMetric;
  loss_bd: ProbeMetric;
  loss_node_1: ProbeMetric;
  loss_node_2: ProbeMetric;
  loss_node_3: ProbeMetric;
  loss_node_4: ProbeMetric;
  load_avg: string;
  kernel_version: string;
}

function parseHistoryRow(raw: unknown): HistoryRow | null {
  if (!isPlainRecord(raw)) return null;
  return {
    ...raw,
    timestamp: asNumber(raw.timestamp, 0),
    cpu: asNumber(raw.cpu, 0),
    gpu_info: raw.gpu_info,
    ram_total: asNumber(raw.ram_total, 0),
    ram_used: asNumber(raw.ram_used, 0),
    swap_total: asNumber(raw.swap_total, 0),
    swap_used: asNumber(raw.swap_used, 0),
    disk_total: asNumber(raw.disk_total, 0),
    disk_used: asNumber(raw.disk_used, 0),
    disk: parseDiskIo(raw.disk),
    disk_read_bps: asOptionalNumber(raw.disk_read_bps),
    disk_write_bps: asOptionalNumber(raw.disk_write_bps),
    disk_read_iops: asOptionalNumber(raw.disk_read_iops),
    disk_write_iops: asOptionalNumber(raw.disk_write_iops),
    disk_await_ms: asOptionalNumber(raw.disk_await_ms),
    disk_util: asOptionalNumber(raw.disk_util),
    processes: asNumber(raw.processes, 0),
    net_in_speed: asNumber(raw.net_in_speed, 0),
    net_out_speed: asNumber(raw.net_out_speed, 0),
    tcp_conn: asNumber(raw.tcp_conn, 0),
    udp_conn: asNumber(raw.udp_conn, 0),
    ping_ct: coerceProbeMetric(raw.ping_ct),
    ping_cu: coerceProbeMetric(raw.ping_cu),
    ping_cm: coerceProbeMetric(raw.ping_cm),
    ping_bd: coerceProbeMetric(raw.ping_bd),
    ping_node_1: coerceProbeMetric(raw.ping_node_1),
    ping_node_2: coerceProbeMetric(raw.ping_node_2),
    ping_node_3: coerceProbeMetric(raw.ping_node_3),
    ping_node_4: coerceProbeMetric(raw.ping_node_4),
    loss_ct: coerceProbeMetric(raw.loss_ct),
    loss_cu: coerceProbeMetric(raw.loss_cu),
    loss_cm: coerceProbeMetric(raw.loss_cm),
    loss_bd: coerceProbeMetric(raw.loss_bd),
    loss_node_1: coerceProbeMetric(raw.loss_node_1),
    loss_node_2: coerceProbeMetric(raw.loss_node_2),
    loss_node_3: coerceProbeMetric(raw.loss_node_3),
    loss_node_4: coerceProbeMetric(raw.loss_node_4),
    load_avg: asString(raw.load_avg, ""),
    kernel_version: asString(raw.kernel_version, ""),
  };
}

export const HistoryRowSchema: ResponseSchema<HistoryRow> = createSchema((input) => {
  const data = parseHistoryRow(input);
  return data ? { success: true, data } : fail("Expected history row object");
});

export const HistoryResponseSchema: ResponseSchema<HistoryRow[]> = createSchema((input) => {
  if (!Array.isArray(input)) return { success: true, data: [] };
  const rows: HistoryRow[] = [];
  for (const item of input) {
    const parsed = parseHistoryRow(item);
    if (parsed) rows.push(parsed);
  }
  return { success: true, data: rows };
});

/* ------------------------------------------------------------------ *
 * 展示模型
 * ------------------------------------------------------------------ */

/** 节点静态信息。字节口径已在 mapper 中统一换算，UI 层不再关心后端单位。 */
export interface NodeInfo {
  uuid: string;
  name: string;
  group: string;
  region: string;
  hidden: boolean;
  cpu_name: string;
  cpu_cores: number;
  arch: string;
  os: string;
  kernel_version: string;
  gpu_name: string;
  mem_total: number;
  swap_total: number;
  disk_total: number;
  weight: number;
  price: number | null;
  billing_cycle: string;
  auto_renewal: boolean;
  currency: string;
  expired_at: string;
  tags: string;
  public_remark: string;
  /** 流量配额，字节；0 表示不限。 */
  traffic_limit: number;
  /** 归一化后的配额口径：sum / up / down / max。 */
  traffic_limit_type: string;
  /** 每月流量重置日（1–31），0 表示未设置。 */
  traffic_reset_day: number;
  /** 探针上报间隔，秒。 */
  report_interval: number;
  agent_version: string;
  /** CF-Server-Monitor 只下发可达性，不下发具体地址。 */
  ipv4: string;
  ipv6: string;
  created_at: string;
  updated_at: string;
}

/** 节点实时指标。所有容量字段为字节，速率为字节/秒。 */
export interface NodeMetrics {
  online: boolean | null;
  cpuPct: number;
  ramUsed: number;
  ramTotal: number;
  ramPct: number;
  swapUsed: number;
  swapTotal: number;
  diskUsed: number;
  diskTotal: number;
  diskPct: number;
  netUp: number;
  netDown: number;
  /** 累计上/下行（探针生命周期）。 */
  trafficUp: number;
  trafficDown: number;
  /** 本计费周期内的上/下行，配额进度以此为准。 */
  trafficUpMonthly: number;
  trafficDownMonthly: number;
  uptime: number;
  load1: number;
  load5: number;
  load15: number;
  process: number;
  connectionsTcp: number;
  connectionsUdp: number;
  gpuPct: number;
  gpuName: string;
  diskIo: DiskIo | null;
  /** 各线路实时延迟/丢包（见 CARRIER_KEYS），缺测为 null。 */
  ping: CarrierPingSnapshot;
  updatedAt: number;
}

/**
 * 后端探测线路的 key，**顺序即线路顺序**（对应 task id 1..N）。
 *
 * 后端 2.8.5 Beta4 起从四条加到八条：原来的电信/联通/移动/BGP 之外多了四个自定义槽位
 * （`/api/servers` 的 `ping_node_1..4`、窗口点里的 `node_1..4`、名字在 `/api/config` 的
 * `node_1_name..node_4_name`）。**以后再加线路只改这张表**——线路名、快照类型、窗口解析、
 * 紧凑存储、设置页的选项和上限全部由它推导（上限那条有 `pingTasks.test.ts` 的断言钉着）。
 */
export const CARRIER_KEYS = [
  "ct",
  "cu",
  "cm",
  "bd",
  "node_1",
  "node_2",
  "node_3",
  "node_4",
] as const;

export type CarrierKey = (typeof CARRIER_KEYS)[number];

/**
 * 快照里丢包字段的名字。原来四条是手写的 camelCase（`lossCt`…），新加的沿用同一风格；
 * 单独一张表而不是模板字面量，是为了不动既有字段名（改名会波及一大片消费端与测试）。
 */
export const CARRIER_LOSS_KEYS = {
  ct: "lossCt",
  cu: "lossCu",
  cm: "lossCm",
  bd: "lossBd",
  node_1: "lossNode1",
  node_2: "lossNode2",
  node_3: "lossNode3",
  node_4: "lossNode4",
} as const satisfies Record<CarrierKey, string>;

export type CarrierLossKey = (typeof CARRIER_LOSS_KEYS)[CarrierKey];

/**
 * 线路的显示名。id / key 由后端固定，只有名字可由站长改（`/api/config` 的
 * `custom_*_name` 与 `node_N_name`），默认名与归一化逻辑在 `services/cfsm/mappers` 的
 * `DEFAULT_CARRIER_NAMES` / `resolveCarrierNames`。
 */
export type CarrierNames = Record<CarrierKey, string>;

export type CarrierPingSnapshot = Record<CarrierKey, number | null> &
  Record<CarrierLossKey, number | null>;

export const EMPTY_CARRIER_PING: CarrierPingSnapshot = Object.freeze(
  Object.fromEntries([
    ...CARRIER_KEYS.map((key) => [key, null]),
    ...CARRIER_KEYS.map((key) => [CARRIER_LOSS_KEYS[key], null]),
  ]),
) as CarrierPingSnapshot;

/** 方格矩阵开屏动效形式：laser-scan (激光横扫)、digital-rain (数码流雨) */
export type MatrixBootEffect =
  | "laser-scan"
  | "digital-rain";

export type TrafficSpectrumMode = "apple" | "spectrum";
export type PingLatencyColorMode = "smart" | "fixed";

/** 用户自定义点阵预设（云端存储） */

export interface PingLatencyThresholds {
  excellent: number;
  good: number;
  moderate: number;
  elevated: number;
}

export interface PingLatencyColors {
  excellent: string;
  good: string;
  moderate: string;
  elevated: string;
  critical: string;
}

export interface PingLossThresholds {
  low: number;
  medium: number;
}

export interface PingLossColors {
  zero: string;
  low: string;
  medium: string;
  high: string;
}

export interface TrafficSpectrumColors {
  start: string;
  mid: string;
  high: string;
  end: string;
}

export interface UserMatrixPreset {
  id: string;
  name: string;
  indices: number[];
  createdAt: number;
}

export interface ThemeSettings {
  defaultAppearance?: "system" | "light" | "dark";
  desktopNodeViewMode?: "large" | "compact" | "mini" | "list";
  mobileNodeViewMode?: "large" | "compact" | "mini" | "list";
  enableAdminButton?: boolean;
  showPingChart?: boolean;
  homepagePingBindings?: Record<string, string[]>;
  homepageDefaultPingTaskId?: number;
  enableHomepageMultiPing?: boolean;
  homepageMultiPingTaskIds?: number[];
  /** 首页延迟的图形：点阵（bars，默认）或曲线（line）。 */
  homepagePingStyle?: HomepagePingStyle;
  /** 站长在卡片上换好、「保存到后端」写上来的逐节点换线：`{ uuid: { 行号: 线路 id } }`。 */
  homepagePingLineOverrides?: Record<string, Record<string, number>>;
  pingLatencyColorMode?: PingLatencyColorMode;
  pingLatencySmartCeiling?: number;
  pingLatencyThresholds?: Partial<PingLatencyThresholds>;
  pingLatencyColors?: Partial<PingLatencyColors>;
  pingLossThresholds?: Partial<PingLossThresholds>;
  pingLossColors?: Partial<PingLossColors>;
  trafficSpectrumMode?: TrafficSpectrumMode;
  trafficSpectrumColors?: Partial<TrafficSpectrumColors>;
  showHomeOverview?: boolean;
  /** 顶部总览里各张指标卡的开关（未写 = 显示）。 */
  showAssetOverview?: boolean;
  showConnectionsOverview?: boolean;
  showCpuOverview?: boolean;
  showRamOverview?: boolean;
  showDiskOverview?: boolean;
  showUptimeOverview?: boolean;
  showGroupTabs?: boolean;
  showRegionBar?: boolean;
  showCardGroup?: boolean;
  /** 首页右侧集群状态卡片的展示模式：经典上下双层（classic）、机架方格矩阵（nodes）。 */
  clusterOverviewMode?: "classic" | "nodes";
  /** 模拟数据填充空闲机位插槽。 */
  matrixMockFill?: boolean;
  /** 是否启用方格矩阵开场动画（默认开启）。 */
  matrixBootAnimation?: boolean;
  /** 开屏动效形式：laser-scan (扫描光束)、digital-rain (数码流雨)。 */
  matrixBootEffect?: MatrixBootEffect;
  /** 自定义方格矩阵开场点阵图案（0~99的像素序号数组），为 null 时回退默认几何点阵。 */
  matrixCustomPattern?: number[] | null;
  /** 云端保存的用户自定义点阵预设列表（跨设备漫游）。 */
  matrixUserPresets?: UserMatrixPreset[];
  homeGroupOrder?: string[];
  /** 首页地区栏的顺序（地区代码），在首页直接拖动得到；没列进去的按默认规则排在后面。 */
  homeRegionOrder?: string[];
  enableHomeSort?: boolean;
  homeSortField?: "default" | "name" | "speed" | "traffic" | "price";
  homeSortDirection?: "asc" | "desc";
  showCostSummary?: boolean;
  showCostSummaryFloatingButton?: boolean;
  showOverviewRatings?: boolean;
  showBandwidthRating?: boolean;
  showAssetRating?: boolean;
  bandwidthRatingLabels?: string;
  assetRatingLabels?: string;
  compactShowTrafficTotal?: boolean;
  compactShowBilling?: boolean;
  compactShowUptime?: boolean;
  showConnections?: boolean;
  hiddenNodes?: string[];
  costIgnoredNodes?: string[];
  // 值支持旧版纯数字(自动升格)或 { amount, paidCny?, acquiredAt? } 条目,见 normalizeCostPremiums。
  costPremiums?: Record<
    string,
    number | { amount?: number; paidCny?: number; acquiredAt?: string }
  >;
  costRateApiUrl?: string;
  showPriceForGuests?: boolean;
}

/** 图表用的一行历史负载记录，单位与 NodeMetrics 一致。 */
export interface LoadRecord {
  cpu: number;
  gpu: number;
  ram: number;
  ram_total: number;
  swap: number;
  swap_total: number;
  load: number;
  temp: number;
  disk: number;
  disk_total: number;
  /** 磁盘 IO 速率（字节/秒）。旧探针/旧后端不下发时为 null —— 0 表示真的没有读写。 */
  disk_read: number | null;
  disk_write: number | null;
  net_in: number;
  net_out: number;
  /** CF-Server-Monitor 历史不保存累计流量，恒为 0。 */
  net_total_up: number;
  net_total_down: number;
  process: number;
  connections: number;
  connections_udp: number;
  time: number;
  client: string;
}

export interface LoadRecordsResponse {
  count: number;
  records: LoadRecord[];
  rangeStartMs?: number;
  rangeEndMs?: number;
  intervalSeconds?: number;
}

export interface PingRecord {
  task_id: number;
  time: number;
  value: number;
  client: string;
  count?: number;
  loss?: number | null;
}

export interface PingTask {
  id: number;
  interval: number;
  name: string;
  loss: number;
  clients: string[];
  type: string;
  target: string;
  weight: number;
}

export interface PingRecordsResponse {
  count: number;
  records: PingRecord[];
  tasks: PingTask[];
  intervalSeconds?: number;
  /** 后端返回的全部历史行时间（毫秒），含没带 Ping 的行；图表据此区分「没测」和「断线」。 */
  rowTimes?: number[];
  rangeStartMs?: number;
  rangeEndMs?: number;
  stats?: PingTaskStats[];
}

export interface PingTaskStats {
  client: string;
  taskId: number;
  name: string;
  type: string;
  interval: number;
  total: number;
  valid: number;
  loss: number;
  min: number | null;
  max: number | null;
  avg: number | null;
  latest: number | null;
  p50: number | null;
  p99: number | null;
  stddev: number | null;
  p99P50Ratio: number;
}

export type PingOverviewTaskLoadState = "pending" | "ready" | "error";

export interface PingOverviewItem {
  client: string;
  isAssigned: boolean;
  /** 当前任务本轮请求状态；模拟 Ping 不设置此字段。 */
  loadState?: PingOverviewTaskLoadState;
  lastValue: number | null;
  /** 聚合桶的真实宽度。 */
  metricIntervalMs?: number;
  samples: Array<{
    time: number;
    value: number;
    count?: number;
    loss?: number | null;
  }>;
  /**
   * 明确「测过但没有值」的时间点。
   *
   * 后端一小时窗口会为没测到的槽位下发 null，这些点必须和「后端压根没给点」区分开：
   * 前者是真的空档，要留空；后者（例如窗口最新一格不在 2 分钟网格上）应该由上一个
   * 样本延续过去，否则图表会凭空缺一格。
   */
  emptyTimes?: number[];
  max: number;
  loss: number | null;
}

export interface HomepagePingLine extends PingOverviewItem {
  taskId: number;
  taskName: string;
}

export interface HomepagePingDisplayLine extends HomepagePingLine {
  buckets: PingOverviewBucket[];
}

export interface TrafficTrendSample {
  value: number;
  level: number;
  opacity: number;
}

/** 首页延迟的图形：点阵（按格涂色的柱子）或曲线（平滑折线，颜色随当前延迟变化）。 */
export type HomepagePingStyle = "bars" | "line";

export interface PingOverviewBucket {
  index: number;
  value: number | null;
  loss: number | null;
  total: number;
  lost: number;
  startAt: number | null;
  endAt: number | null;
  /** 整格都落在节点掉线之后：柱子涂红，而不是当成「没采到」的空格。 */
  offline?: boolean;
}

/** 登录态。CF-Server-Monitor 没有 /api/me，由 /api/config 的 authorization 推导。 */
export interface Me {
  logged_in: boolean;
  username: string;
  uuid: string;
}

/** 站点配置的展示模型，字段名沿用主题内既有约定。 */
export interface PublicConfig {
  sitename: string;
  description: string;
  version: string;
  latestVersion: string;
  private_site: boolean;
  turnstile_enabled: boolean;
  turnstile_site_key: string;
  verified: boolean;
  backgroundImage?: string;
  customHead?: string;
  customBody?: string;
  theme_settings: Record<string, unknown>;
  sys: SysConfig;
  /** 后端下发的首页延迟窗口口径；缺席时前端从数据自推跨度。见 `SiteConfigSchema.latency_window`。 */
  latencyWindow?: { points?: number; hours?: number };
  /** 单次实时连接的时长上限（分钟，0 = 不限）。见 `SiteConfigSchema.frontend_ws_timeout_minutes`。 */
  frontendWsTimeoutMinutes?: number;
  /** 后台「默认外观」换算成主题的外观值；老后端不下发时缺席。见 `resolvePreferredAppearance`。 */
  preferredAppearance?: "system" | "light" | "dark";
  /**
   * 各条线路的显示名：后端 `custom_*_name` / `node_N_name` 逐条覆盖，缺的沿用主题默认名。
   * 后端没下发任何一条时是 `DEFAULT_CARRIER_NAMES` 那个常量本身（引用稳定）。
   */
  carrierNames: CarrierNames;
}
