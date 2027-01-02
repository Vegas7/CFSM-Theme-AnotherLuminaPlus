export const MOBILE_VIEWPORT_QUERY = "(max-width: 720px)";
export const TABLET_VIEWPORT_QUERY = "(max-width: 1179px)";
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
export const COARSE_POINTER_QUERY = "(hover: none) and (pointer: coarse)";

export type DetailLayoutMode = "mobile" | "tablet" | "desktop";

/**
 * 订阅 MediaQueryList 的 `change` 事件并返回取消订阅函数。Safari < 14 没在 MediaQueryList 上
 * 实现 addEventListener,故回退到已废弃的 addListener/removeListener。
 */
export function subscribeMediaQuery(mq: MediaQueryList, handler: () => void): () => void {
  if (typeof mq.addEventListener === "function") {
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }
  mq.addListener(handler);
  return () => mq.removeListener(handler);
}

let mobileViewportMediaQuery: MediaQueryList | null = null;
let tabletViewportMediaQuery: MediaQueryList | null = null;

export function getMobileViewportMediaQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  mobileViewportMediaQuery ??= window.matchMedia(MOBILE_VIEWPORT_QUERY);
  return mobileViewportMediaQuery;
}

function getTabletViewportMediaQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  tabletViewportMediaQuery ??= window.matchMedia(TABLET_VIEWPORT_QUERY);
  return tabletViewportMediaQuery;
}

export function subscribeDetailLayoutMode(listener: () => void): () => void {
  const mobileMq = getMobileViewportMediaQuery();
  const tabletMq = getTabletViewportMediaQuery();
  const unsubMobile = mobileMq ? subscribeMediaQuery(mobileMq, listener) : () => {};
  const unsubTablet = tabletMq ? subscribeMediaQuery(tabletMq, listener) : () => {};
  return () => {
    unsubMobile();
    unsubTablet();
  };
}

export function getDetailLayoutModeSnapshot(): DetailLayoutMode {
  if (getMobileViewportMediaQuery()?.matches) return "mobile";
  if (getTabletViewportMediaQuery()?.matches) return "tablet";
  return "desktop";
}

const FINE_HOVER_QUERY = "(any-hover: hover) and (any-pointer: fine)";
let fineHoverMediaQuery: MediaQueryList | null = null;

function getFineHoverMediaQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || !window.matchMedia) return null;
  fineHoverMediaQuery ??= window.matchMedia(FINE_HOVER_QUERY);
  return fineHoverMediaQuery;
}

/** 只让真正具备悬停能力的精细指针进入柱条 hover 交互；触摸输入始终排除。 */
export function supportsFineHover(pointerType?: string): boolean {
  if (pointerType === "touch") return false;
  return getFineHoverMediaQuery()?.matches ?? false;
}

/** 当前系统是否开启了「减弱动态效果」。 */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(REDUCED_MOTION_QUERY).matches
  );
}
