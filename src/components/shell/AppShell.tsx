import { Suspense, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Lock, WifiOff, RotateCw, ArrowRight } from "lucide-react";
import { safeLazy } from "@/utils/safeLazy";
import { RealtimeSessionPrompt } from "./RealtimeSessionPrompt";
import { SiteThemeSyncNotice } from "./SiteThemeSyncNotice";
import { Spinner } from "@/components/ui/Spinner";
import { useAppearance } from "@/hooks/useAppearance";
import { useAuth } from "@/hooks/useAuth";
import { usePublicConfig } from "@/hooks/usePublicConfig";
import { useSiteMetadata, readStoredSiteMetadata } from "@/hooks/useSiteMetadata";
import { useTurnstileVerificationRequired } from "@/hooks/useTurnstileVerification";
import { useMetricColorsSync } from "@/hooks/useMetricColors";
import { useNodeStoreStatus, useRetainNodeStore } from "@/hooks/useNode";
import { getAdminUrl, subscribeTurnstileCredentialsCleared } from "@/services/cfsm/config";
import { invalidateSiteConfigCache } from "@/services/api";
import { HomeSkeleton } from "./HomeSkeleton";
import {
  clearSavedHomeScrollY,
  consumeHomeScrollY,
  markHomeReturnTransition,
  saveHomeScrollY,
} from "@/utils/routeTransition";
import { t, useLang } from "@/i18n";

const LazyTurnstileGate = safeLazy(() =>
  import("./TurnstileGate").then((m) => ({ default: m.TurnstileGate })),
);

export function AppShell() {
  useLang();
  useAppearance();
  useSiteMetadata();
  useMetricColorsSync();

  const queryClient = useQueryClient();
  // 凭证过期后由 http 层通知这里重新拉 config，让 needsVerification 变为 true 时再按需加载 TurnstileGate。
  useEffect(
    () =>
      subscribeTurnstileCredentialsCleared(() => {
        invalidateSiteConfigCache();
        void queryClient.invalidateQueries({ queryKey: ["public"] });
      }),
    [queryClient],
  );

  const { pathname, search } = useLocation();
  const publicConfig = usePublicConfig();
  const auth = useAuth();
  const cachedMeta = readStoredSiteMetadata();
  const siteName =
    publicConfig.data?.sitename?.trim() ||
    cachedMeta.siteName ||
    (publicConfig.isPending ? "" : "CF-Server-Monitor");
  const needsVerification = useTurnstileVerificationRequired();
  const normalizedPath = (pathname.replace(/\/+$/, "") || "/").toLowerCase();
  const isDataRoute =
    normalizedPath === "/" ||
    normalizedPath === "/assets" ||
    normalizedPath.startsWith("/server/") ||
    normalizedPath.startsWith("/instance/");
  const isCheckingAccess =
    isDataRoute &&
    (publicConfig.isPending ||
      (publicConfig.data?.private_site === true && auth.isPending));
  const isMockError =
    new URLSearchParams(search).get("mock_error") === "1" ||
    new URLSearchParams(search).get("mock-error") === "1" ||
    (typeof window !== "undefined" &&
      (new URLSearchParams(window.location.search).get("mock_error") === "1" ||
        new URLSearchParams(window.location.search).get("mock-error") === "1"));
  const accessError =
    isMockError || (isDataRoute && publicConfig.isError && !publicConfig.data);
  const isPrivateVisitor =
    isDataRoute &&
    publicConfig.data?.private_site === true &&
    !auth.isPending &&
    auth.data?.logged_in !== true;
  // 站点要人机验证、还没验证：数据页一个都不挂。挂上去节点 store 就去请求 `/api/servers`，没凭证被 403，
  // 「节点数据暂时无法加载」露在验证弹窗后面；验证过了还得按失败退避干等下一次重试（线上实测间隔
  // 10、15、25 秒往上涨，最长 80 秒）。不挂的话 store 根本不启动，验证一过页面挂上来就是一次全新的首屏同步。
  // 用了一小时凭证过期、中途重新弹验证时同理：页面先卸掉（实时连接跟着断，弹窗挡着也看不见），过了再重新拉。
  const awaitingVerification = isDataRoute && needsVerification;
  const isThemeManage =
    new URLSearchParams(search).get("view") === "theme-manage" ||
    (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "theme-manage");
  const isHomeDashboard = normalizedPath === "/" && !isThemeManage;
  const routeKey = `${pathname}${search}`;
  const pendingHomeScrollRef = useRef(false);
  const prevRouteKeyRef = useRef<string | null>(null);

  const handleBrandClick = (event: MouseEvent<HTMLAnchorElement>) => {
    // 带修饰键 / 非左键的点击（新标签页打开等）交给浏览器和 <Link> 自己处理
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    if (!isHomeDashboard) {
      pendingHomeScrollRef.current = true;
      markHomeReturnTransition();
      return;
    }
    // 已经在首页：路由不会变，改成滚回顶部，链接始终有反馈
    event.preventDefault();
    const reduceMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  };
  const isInstanceRoute =
    normalizedPath.startsWith("/server/") || normalizedPath.startsWith("/instance/");
  const canHydrateHome =
    isHomeDashboard &&
    !isCheckingAccess &&
    !accessError &&
    !awaitingVerification &&
    !isPrivateVisitor;
  // 首页与详情页之间切换时（即便详情页还在 Suspense 拉取 chunk），保持实时 store 不断开；
  // 直接深链打开详情页时也能与 chunk 下载并行拉起 /api/servers。
  const canKeepRealtimeStore =
    (isHomeDashboard || isInstanceRoute) &&
    !isCheckingAccess &&
    !accessError &&
    !awaitingVerification &&
    !isPrivateVisitor;
  useRetainNodeStore(canKeepRealtimeStore);
  const homeStoreStatus = useNodeStoreStatus(canHydrateHome);
  const isCheckingHomeData =
    canHydrateHome && !homeStoreStatus.hydrated && !homeStoreStatus.nodeInfoError;
  const isCheckingShell = isCheckingAccess || isCheckingHomeData;

  // 路由切换滚动治理（先恢复/归零，再绑定首页滚动监听，避免返回首帧把旧位置覆盖为 0）：
  // - 点击顶栏站点名回首页：清空旧位置并回顶；
  // - 进入详情页/资产页/设置页或切换实例：始终瞬间回顶；
  // - 从子页返回首页：首帧绘制前恢复离开首页前的滚动位置。
  useLayoutEffect(() => {
    if (isCheckingShell) return;
    const prevKey = prevRouteKeyRef.current;
    prevRouteKeyRef.current = routeKey;

    if (pendingHomeScrollRef.current) {
      pendingHomeScrollRef.current = false;
      clearSavedHomeScrollY();
      window.scrollTo({ top: 0, left: 0 });
      return;
    }

    if (prevKey === null || prevKey === routeKey) return;

    if (isHomeDashboard) {
      const savedY = consumeHomeScrollY();
      if (savedY != null) {
        window.scrollTo({ top: savedY, left: 0 });
      }
      return;
    }

    window.scrollTo({ top: 0, left: 0 });
  }, [isCheckingShell, isHomeDashboard, routeKey]);

  // 首页停留期间被动记录滚动位置；离开首页时在 layout 阶段立即解绑，防止较短子页截断 scrollY。
  useLayoutEffect(() => {
    if (!isHomeDashboard || isCheckingShell) return;
    const record = () => {
      saveHomeScrollY(window.scrollY);
    };
    record();
    window.addEventListener("scroll", record, { passive: true });
    return () => {
      window.removeEventListener("scroll", record);
    };
  }, [isHomeDashboard, isCheckingShell]);

  return (
    <div className="relative flex min-h-screen min-h-dvh flex-col">
      {needsVerification && (
        <Suspense fallback={null}>
          <LazyTurnstileGate />
        </Suspense>
      )}
      {/* Apple LocalNav 磨砂吸顶导航栏 */}
      <header className="mao-top-nav-bar">
        <div className="mx-auto flex h-12 sm:h-13 w-full max-w-430 items-center justify-between px-3 sm:px-5 md:px-6 lg:px-8">
          {/* 图标 + 站点名整块是回首页的链接：任何页面都能点，首页内再点则滚回顶部 */}
          <Link
            to="/"
            className="mao-nav-brand-left flex items-center gap-2.5"
            onClick={handleBrandClick}
          >
            <SiteLogo />
            <span className="mao-nav-title" title={siteName}>
              {siteName}
            </span>
          </Link>
          <div className="flex items-center gap-2 min-w-8" />
        </div>
      </header>
      <main className="app-main flex flex-1 flex-col px-3 pb-8 pt-6 sm:px-5 md:px-6 lg:px-8">
        <div className="mx-auto flex w-full max-w-430 flex-1 flex-col">
          {isCheckingShell ? (
            isHomeDashboard && !isPrivateVisitor ? (
              <HomeSkeleton />
            ) : (
              <div className="flex min-h-[60vh] items-center justify-center">
                <Spinner size={24} />
              </div>
            )
          ) : accessError ? (
            <AccessError onRetry={() => void publicConfig.refetch()} />
          ) : awaitingVerification ? (
            // 验证弹窗是全屏遮罩，这里只占住高度，免得页脚顶上来。
            <div className="min-h-[60vh]" aria-hidden />
          ) : isPrivateVisitor ? (
            <PrivateSiteGate />
          ) : (
            <Outlet />
          )}
        </div>
      </main>
      <RealtimeSessionPrompt />
      <SiteThemeSyncNotice />
    </div>
  );
}

/**
 * 页头站点图标：和浏览器标签页同一个图标 —— 后端把后台「外观设置」里的站点图标写进页面的
 * `<link rel="icon">`（见后端 injectFavicon），这里直接读它。没配图标时那条链接指向后端默认的
 * /favicon.ico，同样是站点自己的图标。读不到或图片加载失败才退回 SAO 的螺旋图形。
 */
function readSiteIconHref(): string | null {
  if (typeof document === "undefined") return null;
  const link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  const href = link?.getAttribute("href")?.trim();
  return href ? link!.href : null;
}

function SiteLogo() {
  const [src] = useState(readSiteIconHref);
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        width={22}
        height={22}
        className="size-[22px] shrink-0 rounded-[6px] object-contain"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-(--text-primary)"
      aria-hidden
    >
      <path stroke="none" d="M0 0h24v24H0z" fill="none" />
      <path d="M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" />
      <path d="M16.924 11.132a5 5 0 1 0 -4.056 5.792" />
      <path d="M3 12a9 9 0 1 0 9 -9" />
    </svg>
  );
}

function AccessError({ onRetry }: { onRetry: () => void }) {
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = () => {
    setRefreshing(true);
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      if (sp.has("mock_error") || sp.has("mock-error")) {
        sp.delete("mock_error");
        sp.delete("mock-error");
        const nextUrl =
          window.location.pathname + (sp.toString() ? `?${sp.toString()}` : "");
        window.location.href = nextUrl;
        return;
      }
      window.location.reload();
    } else {
      onRetry();
    }
  };

  return (
    <div className="flex min-h-[60vh] items-center justify-center py-10">
      <section className="access-error-card" role="alert" aria-live="assertive">
        <div className="access-error-icon-wrap" aria-hidden="true">
          <WifiOff size={22} strokeWidth={2} />
        </div>
        <div className="space-y-1.5">
          <h2 className="access-error-title">{t("无法读取站点配置")}</h2>
          <p className="access-error-desc">
            {t("与监控服务通信失败或接口未响应，请检查网络连接后重试。")}
          </p>
        </div>
        <div className="access-error-actions">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="access-error-refresh-btn"
          >
            <RotateCw
              size={14}
              className={refreshing ? "animate-spin" : ""}
              aria-hidden="true"
            />
            <span>{refreshing ? t("正在刷新…") : t("刷新页面")}</span>
          </button>
        </div>
      </section>
    </div>
  );
}

function PrivateSiteGate() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center py-10">
      <section className="access-error-card" role="alert">
        <div className="access-error-icon-wrap is-lock" aria-hidden="true">
          <Lock size={22} strokeWidth={2} />
        </div>
        <div className="space-y-1.5">
          <h2 className="access-error-title">{t("站点已设为私有")}</h2>
          <p className="access-error-desc">
            {t("该探针已被站长设为私有访问，登录后即可查看节点实时状态。")}
          </p>
        </div>
        <div className="access-error-actions">
          <a
            href={getAdminUrl()}
            target="_blank"
            rel="noopener noreferrer"
            className="access-error-refresh-btn"
          >
            <span>{t("前往登录")}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </a>
        </div>
      </section>
    </div>
  );
}
