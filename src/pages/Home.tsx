import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { NodeGrid } from "@/components/node/NodeGrid";
import { FloatingControls } from "@/components/shell/FloatingControls";
import { Spinner } from "@/components/ui/Spinner";
import { useNodeStoreStatus } from "@/hooks/useNode";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import {
  clearHomeReturnTransition,
  hasPendingHomeReturnTransition,
} from "@/utils/routeTransition";
import { safeLazy } from "@/utils/safeLazy";
import { useLang } from "@/i18n";

const ThemeManage = safeLazy(() =>
  import("@/pages/ThemeManage").then((module) => ({ default: module.ThemeManage })),
);

function HomeDashboard() {
  const [controlsExpanded, setControlsExpanded] = useState(false);
  const [animateReturn] = useState(() => hasPendingHomeReturnTransition());
  const themeSettings = useThemeSettings();
  const { hydrated: storeHydrated } = useNodeStoreStatus();
  const homeReady = themeSettings.isReady && storeHydrated;

  useEffect(() => {
    if (animateReturn && homeReady) {
      clearHomeReturnTransition();
    }
  }, [animateReturn, homeReady]);

  useEffect(() => {
    document.body.classList.toggle("is-nav-controls-expanded", controlsExpanded);
    return () => {
      document.body.classList.remove("is-nav-controls-expanded");
    };
  }, [controlsExpanded]);

  return (
    <div
      className={`home-dashboard relative flex flex-1 flex-col${controlsExpanded ? " is-controls-expanded" : ""}`}
    >
      {homeReady && <FloatingControls onExpandedChange={setControlsExpanded} />}
      <div className={animateReturn && homeReady ? "flex flex-1 flex-col page-return-enter" : "flex flex-1 flex-col"}>
        <NodeGrid />
        <SiteFooter />
      </div>
    </div>
  );
}

export function Home() {
  useLang();
  const [searchParams, setSearchParams] = useSearchParams();
  const windowView = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("view") : null;
  const isThemeManageView = searchParams.get("view") === "theme-manage" || windowView === "theme-manage";

  // 若用户直接在浏览器 URL (而非 hash) 传入了 ?view=theme-manage，自动将其同步入 hash 路由
  useEffect(() => {
    if (typeof window !== "undefined") {
      const windowParams = new URLSearchParams(window.location.search);
      if (windowParams.get("view") === "theme-manage" && searchParams.get("view") !== "theme-manage") {
        const next = new URLSearchParams(searchParams);
        windowParams.forEach((val, key) => {
          next.set(key, val);
        });
        setSearchParams(next, { replace: true });
      }
    }
  }, [searchParams, setSearchParams]);

  // 主题设置只写本机浏览器，不需要登录态；管理后台入口另行跳转 /admin#/admin。
  if (isThemeManageView) {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-[60vh] items-center justify-center">
            <Spinner size={24} />
          </div>
        }
      >
        <ThemeManage />
      </Suspense>
    );
  }

  return <HomeDashboard />;
}
