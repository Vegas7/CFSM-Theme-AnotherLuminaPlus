import type { QueryClient } from "@tanstack/react-query";
import { getLoadRecords, getPingRecords } from "@/services/api";

type InstancePageModule = typeof import("@/pages/Instance");

/** 详情页负载实时档打底（10 分钟）以及默认首屏负载/Ping 图（1 天）的查询时长。 */
export const DEFAULT_INSTANCE_LOAD_QUERY_HOURS = 0.167;
export const DEFAULT_INSTANCE_LOAD_HOURS = 24;
export const DEFAULT_INSTANCE_PING_HOURS = 24;

const PREFETCH_STALE_TIME_MS = 20_000;

let instancePageModule: InstancePageModule | null = null;
let instancePagePromise: Promise<InstancePageModule> | null = null;

/** 若详情页模块已预加载完成则同步返回，路由切换时跳过 Suspense 与转圈闪烁。 */
export function getLoadedInstancePage(): InstancePageModule | null {
  return instancePageModule;
}

/** 路由加载与首页预取共用同一个 Promise；失败后允许下一次重新加载。 */
export function loadInstancePage(): Promise<InstancePageModule> {
  if (instancePageModule) return Promise.resolve(instancePageModule);
  instancePagePromise ??= import("@/pages/Instance")
    .then((mod) => {
      instancePageModule = mod;
      return mod;
    })
    .catch((error) => {
      instancePagePromise = null;
      throw error;
    });
  return instancePagePromise;
}

/** 仅预取详情页静态代码包与样式（纯 CDN/静态资源，不触发后端 D1 查询）。 */
export function preloadInstancePage() {
  void loadInstancePage().catch(() => {
    // 预取失败不影响当前页面；真正进入路由时 loadInstancePage 会重新尝试。
  });
}

/**
 * 仅在用户明确点击进入某台节点详情（pointerdown）时提前发起历史查询，
 * 与路由切换及 chunk 加载并行执行；复用 api.ts 的在途去重与 20 秒缓存，不产生额外 D1 读行。
 */
export function prefetchInstanceHistory(
  queryClient: QueryClient,
  uuid: string,
  includePing: boolean,
) {
  if (!uuid) return;

  void queryClient
    .prefetchQuery({
      queryKey: ["records", "load", uuid, DEFAULT_INSTANCE_LOAD_HOURS],
      queryFn: ({ signal }) => getLoadRecords(uuid, DEFAULT_INSTANCE_LOAD_HOURS, { signal }),
      staleTime: PREFETCH_STALE_TIME_MS,
    })
    .catch(() => {
      // 预取失败不影响详情页自身正常查询与错误重试。
    });

  if (includePing) {
    void queryClient
      .prefetchQuery({
        queryKey: ["records", "ping", uuid, DEFAULT_INSTANCE_PING_HOURS],
        queryFn: ({ signal }) => getPingRecords(uuid, DEFAULT_INSTANCE_PING_HOURS, { signal }),
        staleTime: PREFETCH_STALE_TIME_MS,
      })
      .catch(() => {
        // 同上
      });
  }
}

/** 测试用：重置模块缓存状态。 */
export function resetInstancePageLoaderForTest() {
  instancePageModule = null;
  instancePagePromise = null;
}
