import { useCallback, type MouseEvent, type PointerEvent } from "react";
import { useHref, useNavigate } from "react-router-dom";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import {
  prefetchInstanceHistory,
  preloadInstancePage,
} from "@/services/instancePageLoader";

/** 节点详情页的路由地址（几种卡片共用）。 */
export function nodeDetailPath(uuid: string) {
  return `/server/${encodeURIComponent(uuid)}`;
}

function isPrimaryPlainPointer(event: PointerEvent<HTMLElement>): boolean {
  return (
    event.button === 0 &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/** 供列表映射场景（如资产页表格/卡片列表）复用同一套悬停预取 + 按下抢跑历史数据的事件处理器。 */
export function createNodeDetailPrefetchHandlers(
  queryClient: QueryClient,
  uuid: string,
  includePing: boolean,
) {
  return {
    onPointerEnter: preloadInstancePage,
    onFocus: preloadInstancePage,
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      preloadInstancePage();
      if (!isPrimaryPlainPointer(event)) return;
      prefetchInstanceHistory(queryClient, uuid, includePing);
    },
  };
}

/**
 * 独立 `<Link>` 入口（列表行、资产页节点链接）的详情预加载：
 * - 悬停/聚焦仅预取静态代码包（零后端请求）；
 * - 主键按下（pointerdown）才提前发起该节点历史查询，抢跑 100-200ms 且不浪费 D1 读行。
 */
export function useNodeDetailPrefetch(uuid: string) {
  const queryClient = useQueryClient();
  const themeSettings = useThemeSettings();
  const includePing = themeSettings.isReady && themeSettings.showPingChart;

  const onPointerEnter = useCallback(() => {
    preloadInstancePage();
  }, []);

  const onFocus = useCallback(() => {
    preloadInstancePage();
  }, []);

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      preloadInstancePage();
      if (!isPrimaryPlainPointer(event)) return;
      prefetchInstanceHistory(queryClient, uuid, includePing);
    },
    [includePing, queryClient, uuid],
  );

  return { onPointerEnter, onFocus, onPointerDown };
}

/**
 * 卡片顶部（旗帜、名字、系统图标这一行，连同空白处）点了都进详情页；下面的标签行除外，见文末。
 *
 * 不用「把名字链接 ::after 撑满整块」的做法：那层透明遮罩会盖住标签行，标签的完整列表 tooltip
 * 就再也悬停不出来了。这里挂在容器的 click 上，名字和系统图标本身仍是 `<Link>`（键盘、读屏、
 * 右键「在新标签页打开」照旧），点在它们身上交给链接自己处理，不重复导航。
 *
 * - 按住 Ctrl / ⌘ / Shift 或中键点：新标签页打开，和点链接一个习惯；
 * - 刚拖选了一段文字（比如复制节点名）：不跳走；
 * - 标签行（Edge / V4 / V6 / 自定义标签…）不算：那一行标了 `data-detail-click="off"`，
 *   点上去不跳、鼠标也是普通文字光标，方便看标签、选中复制。
 */
export function useNodeDetailClick(uuid: string) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const themeSettings = useThemeSettings();
  const includePing = themeSettings.isReady && themeSettings.showPingChart;
  const path = nodeDetailPath(uuid);
  const href = useHref(path);

  const open = useCallback(
    (event: MouseEvent<HTMLElement>, newTab: boolean) => {
      if (event.defaultPrevented) return;
      const target = event.target as Element | null;
      if (target?.closest("a, button, input, select, textarea, [role='button']")) return;
      if (target?.closest('[data-detail-click="off"]')) return;
      if (window.getSelection()?.toString()) return;
      if (newTab) {
        window.open(href, "_blank", "noopener");
        return;
      }
      navigate(path);
    },
    [href, navigate, path],
  );

  const onClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      open(event, event.ctrlKey || event.metaKey || event.shiftKey);
    },
    [open],
  );

  const onAuxClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (event.button === 1) open(event, true);
    },
    [open],
  );

  const onPointerEnter = useCallback(() => {
    preloadInstancePage();
  }, []);

  const onFocus = useCallback(() => {
    preloadInstancePage();
  }, []);

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      preloadInstancePage();
      if (!isPrimaryPlainPointer(event)) return;
      const target = event.target as Element | null;
      if (target?.closest("button, input, select, textarea, [role='button']")) return;
      if (target?.closest('[data-detail-click="off"]')) return;
      prefetchInstanceHistory(queryClient, uuid, includePing);
    },
    [includePing, queryClient, uuid],
  );

  return { onClick, onAuxClick, onPointerEnter, onFocus, onPointerDown };
}
