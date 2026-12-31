import { lazy, type ComponentType } from "react";

export const CHUNK_RELOAD_KEY = "cfsm_chunk_reload_ts";
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes("dynamically imported module") ||
    message.includes("Failed to load module script") ||
    message.includes("error loading dynamically imported module") ||
    message.includes("Importing a module script failed")
  );
}

/**
 * 统一的动态分块加载失败刷新守卫（safeLazy 与 ErrorBoundary 共用同一把冷却锁），
 * 15 秒内最多自动刷新一次；若浏览器禁用了 sessionStorage 则跳过自动刷新，绝不陷入死循环。
 */
export function tryGuardedChunkReload(
  options: { now?: () => number; reload?: () => void } = {},
): boolean {
  if (typeof window === "undefined") return false;
  const now = options.now ?? (() => Date.now());
  const reload = options.reload ?? (() => window.location.reload());
  try {
    const ts = now();
    const lastReload = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || "0");
    if (Number.isFinite(lastReload) && ts - lastReload < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(ts));
  } catch {
    return false;
  }
  reload();
  return true;
}

/**
 * 包装 React.lazy，当遭遇产物发布后旧 chunk 被删导致的动态导入失败时，
 * 自动刷新页面获取最新的 index.html 与 bundle，避免用户卡死在报错页。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function safeLazy<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    try {
      return await importer();
    } catch (error) {
      if (isChunkLoadError(error) && tryGuardedChunkReload()) {
        return new Promise<{ default: T }>(() => {});
      }
      throw error;
    }
  });
}
