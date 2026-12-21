import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
} from "react";
import {
  computeFlipPlan,
  isRectNearViewport,
  selectLeavingItems,
  type FlipItemRect,
  type FlipSnapshot,
} from "@/utils/flipLayout";

export interface FlipRenderItem {
  uuid: string;
  leaving: FlipItemRect | null;
}

const LEAVE_UNMOUNT_MS = 165;
const STYLE_CLEANUP_MS = 285;
const MOVE_TRANSITION = "transform 250ms cubic-bezier(0.22, 1, 0.36, 1)";
const ENTER_TRANSITION =
  "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease-out";

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function clearFlipInlineStyles(el: HTMLElement) {
  el.style.transition = "";
  el.style.transform = "";
  el.style.opacity = "";
  el.style.zIndex = "";
}

export function getLeavingItemStyle(leaving: FlipItemRect | null): CSSProperties | undefined {
  if (!leaving) return undefined;
  return {
    position: "absolute",
    left: `${leaving.relLeft}px`,
    top: `${leaving.relTop}px`,
    width: `${leaving.width}px`,
    height: `${leaving.height}px`,
    pointerEvents: "none",
    zIndex: 0,
  };
}

interface UseFlipGridOptions {
  orderedUuids: readonly string[];
  activeSnapshot: FlipSnapshot | null;
  scope: string;
  isList?: boolean;
  onClearSnapshot: (snapshotId: number) => void;
}

export function useFlipGrid({
  orderedUuids,
  activeSnapshot,
  scope,
  isList = false,
  onClearSnapshot,
}: UseFlipGridOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const nextSnapshotIdRef = useRef(0);
  const lastProcessedIdRef = useRef<number | null>(null);
  const cleanupTimerRef = useRef<number | null>(null);
  const animatedElsRef = useRef<HTMLElement[]>([]);

  // 只处理属于当前视图模式的快照，切换大卡/紧凑/迷你/列表时直接跳过 FLIP。
  const scopedSnapshot =
    activeSnapshot && (!activeSnapshot.scope || activeSnapshot.scope === scope)
      ? activeSnapshot
      : null;

  const leavingItems = useMemo(
    () => selectLeavingItems(scopedSnapshot, orderedUuids),
    [scopedSnapshot, orderedUuids],
  );

  // 合并为单一扁平数组渲染，确保卡片切换为 leaving 时保留同一 React 实例与 <canvas> 位图，杜绝白闪。
  const renderItems = useMemo<FlipRenderItem[]>(() => {
    const items: FlipRenderItem[] = orderedUuids.map((uuid) => ({ uuid, leaving: null }));
    for (const item of leavingItems) {
      items.push({ uuid: item.uuid, leaving: item });
    }
    return items;
  }, [orderedUuids, leavingItems]);

  const captureSnapshot = useCallback((): FlipSnapshot | null => {
    if (prefersReducedMotion()) return null;
    const container = containerRef.current;
    if (!container) return null;

    const viewportHeight = window.innerHeight || 0;
    const containerRect = container.getBoundingClientRect();
    const originLeft = containerRect.left + container.clientLeft;
    const originTop = containerRect.top + container.clientTop;
    const rects = new Map<string, FlipItemRect>();
    const visibleItems: FlipItemRect[] = [];

    for (const child of container.children) {
      if (!(child instanceof HTMLElement)) continue;
      // 已在退场中的卡片不再纳入下一次快照，避免连点筛选时退场卡片重新闪现。
      if (child.classList.contains("is-flip-leaving")) continue;
      const uuid = child.dataset.flipId;
      if (!uuid) continue;

      const rect = child.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) continue;

      const visible = isRectNearViewport(rect.top, rect.bottom, viewportHeight, 0);
      const itemRect: FlipItemRect = {
        uuid,
        left: rect.left,
        top: rect.top,
        relLeft: rect.left - originLeft,
        relTop: rect.top - originTop,
        width: rect.width,
        height: rect.height,
        visible,
      };
      rects.set(uuid, itemRect);
      if (visible) visibleItems.push(itemRect);
    }

    if (rects.size === 0) return null;
    nextSnapshotIdRef.current += 1;
    return {
      id: nextSnapshotIdRef.current,
      scope,
      rects,
      visibleItems,
    };
  }, [scope]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    if (!scopedSnapshot) {
      if (container.style.minHeight) {
        container.style.minHeight = "";
      }
      return;
    }

    if (lastProcessedIdRef.current === scopedSnapshot.id) return;
    lastProcessedIdRef.current = scopedSnapshot.id;

    if (cleanupTimerRef.current !== null) {
      window.clearTimeout(cleanupTimerRef.current);
      cleanupTimerRef.current = null;
    }
    for (const el of animatedElsRef.current) {
      clearFlipInlineStyles(el);
    }
    animatedElsRef.current = [];

    // 先释放上一轮可能残留的 minHeight，确保容器自然高度与落点测量准确。
    if (container.style.minHeight) {
      container.style.minHeight = "";
    }

    const activeEls = new Map<string, HTMLElement>();
    for (const child of container.children) {
      if (!(child instanceof HTMLElement)) continue;
      const uuid = child.dataset.flipId;
      if (!uuid) continue;

      // 无论是退场还是留存，先清空上一轮残留的 FLIP 内联样式：
      // 退场卡片从锚定位置干净播放缩小淡出；留存卡片读到准确的最终网格落点。
      clearFlipInlineStyles(child);
      if (!child.classList.contains("is-flip-leaving")) {
        activeEls.set(uuid, child);
      }
    }

    // 退场期间短暂稳住容器高度（仅包住视口内可见的退场卡片），避免退场卡片压到下方页脚或被列表裁剪。
    if (leavingItems.length > 0) {
      let maxLeavingBottom = 0;
      for (const item of leavingItems) {
        const bottom = item.relTop + item.height;
        if (bottom > maxLeavingBottom) maxLeavingBottom = bottom;
      }
      if (maxLeavingBottom > container.offsetHeight) {
        container.style.minHeight = `${Math.ceil(maxLeavingBottom)}px`;
      }
    }

    const afterRects = new Map<string, { left: number; top: number; bottom: number }>();
    for (const uuid of orderedUuids) {
      const el = activeEls.get(uuid);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      afterRects.set(uuid, { left: rect.left, top: rect.top, bottom: rect.bottom });
    }

    const viewportHeight = window.innerHeight || 0;
    const plan = computeFlipPlan(scopedSnapshot, orderedUuids, afterRects, viewportHeight);
    if (plan.moving.length === 0 && plan.entering.length === 0) return;

    const touched: HTMLElement[] = [];

    // 1) Invert：把位移卡片拉回旧坐标、新入场卡片置为轻量缩放透明态。
    for (const { uuid, dx, dy } of plan.moving) {
      const el = activeEls.get(uuid);
      if (!el) continue;
      el.style.transition = "none";
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      el.style.zIndex = "2";
      touched.push(el);
    }
    for (const uuid of plan.entering) {
      const el = activeEls.get(uuid);
      if (!el) continue;
      el.style.transition = "none";
      el.style.opacity = "0";
      el.style.transform = isList ? "translate3d(0, 8px, 0)" : "scale(0.94)";
      touched.push(el);
    }

    // 单次批量 flush，让浏览器确认起始状态后再开播纯 GPU 合成层过渡。
    void container.offsetWidth;

    // 2) Play：纯 transform / opacity 滑移到新网格槽位。
    for (const { uuid } of plan.moving) {
      const el = activeEls.get(uuid);
      if (!el) continue;
      el.style.transition = MOVE_TRANSITION;
      el.style.transform = "translate3d(0, 0, 0)";
    }
    for (const uuid of plan.entering) {
      const el = activeEls.get(uuid);
      if (!el) continue;
      el.style.transition = ENTER_TRANSITION;
      el.style.opacity = "1";
      el.style.transform = "translate3d(0, 0, 0) scale(1)";
    }

    animatedElsRef.current = touched;
    cleanupTimerRef.current = window.setTimeout(() => {
      for (const el of animatedElsRef.current) {
        clearFlipInlineStyles(el);
      }
      animatedElsRef.current = [];
      cleanupTimerRef.current = null;
    }, STYLE_CLEANUP_MS);
  }, [scopedSnapshot, orderedUuids, leavingItems, isList]);

  // 退场动画（150ms）结束后清理快照、卸载已透明的退场卡片并释放容器 minHeight。
  useEffect(() => {
    if (!scopedSnapshot) return;
    const snapshotId = scopedSnapshot.id;
    const timer = window.setTimeout(() => {
      onClearSnapshot(snapshotId);
    }, LEAVE_UNMOUNT_MS);
    return () => window.clearTimeout(timer);
  }, [scopedSnapshot, onClearSnapshot]);

  useEffect(() => {
    return () => {
      if (cleanupTimerRef.current !== null) {
        window.clearTimeout(cleanupTimerRef.current);
      }
    };
  }, []);

  return {
    containerRef,
    renderItems,
    captureSnapshot,
  };
}
