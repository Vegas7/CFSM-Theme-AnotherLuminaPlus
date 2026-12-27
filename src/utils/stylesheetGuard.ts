const CSS_RELOAD_KEY = "cfsm_css_reload_ts";
const CSS_RELOAD_COOLDOWN_MS = 30_000;
const THEME_TOKEN_CHECK = "--surface";

declare global {
  interface Window {
    __FAILED_STYLESHEETS__?: HTMLLinkElement[] | null;
  }
}

function isThemeStylesheetLink(el: EventTarget | null): el is HTMLLinkElement {
  if (!(el instanceof HTMLLinkElement)) return false;
  if (el.rel !== "stylesheet") return false;
  if (el.dataset.cssRetry === "1") return false;
  const href = el.getAttribute("href") ?? "";
  return /(?:^|\/)assets\/.+\.css(?:[?#]|$)/.test(href);
}

function hasThemeCssApplied(): boolean {
  try {
    return (
      window
        .getComputedStyle(document.documentElement)
        .getPropertyValue(THEME_TOKEN_CHECK)
        .trim().length > 0
    );
  } catch {
    return true;
  }
}

function buildRetryHref(rawHref: string, now: number): string {
  const sep = rawHref.includes("?") ? "&" : "?";
  return `${rawHref}${sep}_css_r=${now}`;
}

export interface StylesheetGuardDeps {
  reload?: () => void;
  now?: () => number;
  hasApplied?: () => boolean;
}

/**
 * 样式表加载自愈守卫：
 * 1. 当主题主样式或按需样式（assets/*.css）加载失败（瞬态 503 / KV 同步窗口）时，先原位带缓存破坏参数重拉一次；
 * 2. 若重拉仍失败或样式令牌 `--surface` 仍未生效（常见于 iOS PWA 持有旧版 index.html、旧哈希 CSS 已被覆盖），
 *    在 30 秒冷却保护下自动刷新一次页面获取最新 index.html，防止长期停留在无样式裸 HTML 页面。
 */
export function installStylesheetGuard(deps: StylesheetGuardDeps = {}): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  const reload = deps.reload ?? (() => window.location.reload());
  const now = deps.now ?? (() => Date.now());
  const hasApplied = deps.hasApplied ?? hasThemeCssApplied;

  const retriedHrefs = new Set<string>();
  let reloadTriggered = false;

  const triggerGuardedReload = () => {
    if (reloadTriggered) return;
    reloadTriggered = true;
    try {
      const ts = now();
      const lastReload = Number(window.sessionStorage.getItem(CSS_RELOAD_KEY) || "0");
      if (Number.isFinite(lastReload) && ts - lastReload < CSS_RELOAD_COOLDOWN_MS) {
        return;
      }
      window.sessionStorage.setItem(CSS_RELOAD_KEY, String(ts));
    } catch {
      // 隐私模式无法写 sessionStorage 时仍允许尝试一次重载（由 reloadTriggered 保证单次）。
    }
    reload();
  };

  const recoverLink = (link: HTMLLinkElement, requireToken: boolean) => {
    const rawHref = link.getAttribute("href");
    if (!rawHref || retriedHrefs.has(rawHref)) return;
    retriedHrefs.add(rawHref);

    const retryLink = document.createElement("link");
    retryLink.rel = "stylesheet";
    if (link.crossOrigin) retryLink.crossOrigin = link.crossOrigin;
    retryLink.dataset.cssRetry = "1";
    retryLink.href = buildRetryHref(rawHref, now());

    retryLink.addEventListener("load", () => {
      if (requireToken && !hasApplied()) {
        retryLink.remove();
        triggerGuardedReload();
        return;
      }
      link.remove();
    });

    retryLink.addEventListener("error", () => {
      retryLink.remove();
      triggerGuardedReload();
    });

    (link.parentNode ?? document.head).insertBefore(retryLink, link.nextSibling);
  };

  const isMainThemeLink = (link: HTMLLinkElement) => {
    const href = link.getAttribute("href") ?? "";
    return /(?:^|\/)assets\/index-[^/?#]+\.css(?:[?#]|$)/.test(href);
  };

  const handleFailedLink = (link: HTMLLinkElement) => {
    recoverLink(link, isMainThemeLink(link));
  };

  // 处理在 main.tsx 执行前由 index.html 内联脚本捕获到的失败样式表，并关闭早期收集数组。
  const earlyFailed = window.__FAILED_STYLESHEETS__;
  window.__FAILED_STYLESHEETS__ = null;
  if (Array.isArray(earlyFailed) && earlyFailed.length > 0) {
    for (const link of earlyFailed) {
      if (isThemeStylesheetLink(link)) handleFailedLink(link);
    }
  }

  const onCaptureError = (event: Event) => {
    if (isThemeStylesheetLink(event.target)) {
      handleFailedLink(event.target);
    }
  };

  const verifyMainStylesheet = () => {
    const themeLinks = Array.from(
      document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
    ).filter((link) => isThemeStylesheetLink(link));
    if (themeLinks.length === 0) return;

    const mainLink = themeLinks.find(isMainThemeLink) ?? themeLinks[0];
    if (!hasApplied()) {
      handleFailedLink(mainLink);
    }
  };

  window.addEventListener("error", onCaptureError, true);

  if (document.readyState === "complete") {
    verifyMainStylesheet();
  } else {
    window.addEventListener("load", verifyMainStylesheet, { once: true });
  }

  return () => {
    window.removeEventListener("error", onCaptureError, true);
    window.removeEventListener("load", verifyMainStylesheet);
  };
}
