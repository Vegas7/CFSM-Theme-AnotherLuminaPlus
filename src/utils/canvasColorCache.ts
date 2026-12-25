// 缓存 CSS 变量，避免每张卡片每次 Canvas 重绘都触发样式计算。
// 独立于 CanvasStrip，避免 useMetricColors 仅因失效缓存而引入整个 Canvas 组件。
const cssColorCache = new Map<string, string>();
let cssColorCacheKey: string | null = null;

export function clearCssColorCache() {
  cssColorCache.clear();
  cssColorCacheKey = null;
}

export function resolveCachedCssVar(varName: string, fallback: string): string {
  const appearance = document.documentElement.dataset.appearance ?? "";
  if (appearance !== cssColorCacheKey) {
    cssColorCacheKey = appearance;
    cssColorCache.clear();
  }

  const cached = cssColorCache.get(varName);
  if (cached !== undefined) return cached || fallback;

  const resolved = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  // 首帧空值不缓存，样式就绪后可重新解析。
  if (resolved) cssColorCache.set(varName, resolved);
  return resolved || fallback;
}
