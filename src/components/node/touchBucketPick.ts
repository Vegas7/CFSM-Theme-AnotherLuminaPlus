import { useCallback, useEffect, useRef, type PointerEvent } from "react";
import { supportsFineHover } from "@/utils/mediaQuery";

/**
 * 触屏点选延迟/丢包柱子的共用口径。
 *
 * 三种渲染层各画各的（大卡/列表是 canvas、紧凑卡是 DOM、迷你卡是 SVG），但「点一下看数值」
 * 这件事必须一模一样，否则同一个面板换个视图手感就变了。
 *
 * 为什么触屏要单独一套：柱子的数值原来只有 hover 能看，而触屏根本没有 hover ——
 * `supportsFineHover()` 在触屏上恒为 false，于是手机上那排格子点了没有任何反应。
 */

/**
 * 点一下之后气泡还留多久。
 *
 * 抬手就收太短：手指本身压在柱子上，挪开才看得见。2.5 秒够读完「12:34 · 128ms」那一行，
 * 又不至于杵在那儿挡住卡片。
 */
export const TOUCH_BUCKET_HOLD_MS = 2_500;

/**
 * 按下的位置落在第几根柱子上。
 *
 * 判定按**整条的宽度**均分，而不是各根柱子自己的命中区 —— 一根柱子连间距才 4~5px，
 * 手指点不中，点到缝里就什么都不发生。整条都可点才叫能用。
 */
export function resolveTouchBucketIndex(
  clientX: number,
  rect: { left: number; width: number },
  count: number,
): number | null {
  if (count <= 0 || rect.width <= 0) return null;
  const ratio = (clientX - rect.left) / rect.width;
  return Math.max(0, Math.min(count - 1, Math.floor(ratio * count)));
}

/**
 * 触屏点选 + 自动收尾的统一指针交互 hook，供 DOM 柱条、SVG 柱条和 SVG 折线共用。
 * `fineHoverMove` 为 true 时同时处理桌面端的指针划过与移出。
 */
export function useBucketPointerPick({
  count,
  onPick,
  onClear,
  fineHoverMove = true,
}: {
  count: number;
  onPick: (index: number) => void;
  onClear: () => void;
  fineHoverMove?: boolean;
}) {
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestRef = useRef({ count, onPick, onClear });
  latestRef.current = { count, onPick, onClear };

  useEffect(
    () => () => {
      if (holdTimerRef.current != null) clearTimeout(holdTimerRef.current);
    },
    [],
  );

  const pickAt = useCallback((clientX: number, rect: { left: number; width: number }) => {
    const next = resolveTouchBucketIndex(clientX, rect, latestRef.current.count);
    if (next != null) latestRef.current.onPick(next);
    return next;
  }, []);

  const handleTouchPick = useCallback(
    (clientX: number, rect: { left: number; width: number }) => {
      const next = pickAt(clientX, rect);
      if (next == null) return;
      if (holdTimerRef.current != null) clearTimeout(holdTimerRef.current);
      holdTimerRef.current = setTimeout(() => {
        holdTimerRef.current = null;
        latestRef.current.onClear();
      }, TOUCH_BUCKET_HOLD_MS);
    },
    [pickAt],
  );

  const onPointerDown = useCallback(
    (event: PointerEvent<Element>) => {
      if (supportsFineHover(event.pointerType)) return;
      handleTouchPick(event.clientX, event.currentTarget.getBoundingClientRect());
    },
    [handleTouchPick],
  );

  const onPointerMove = useCallback(
    (event: PointerEvent<Element>) => {
      if (!supportsFineHover(event.pointerType)) {
        // 手指按着才跟随；触屏没有悬停，抬着手划过来不该动它。
        if (event.buttons !== 0) {
          handleTouchPick(event.clientX, event.currentTarget.getBoundingClientRect());
        }
        return;
      }
      if (fineHoverMove) {
        pickAt(event.clientX, event.currentTarget.getBoundingClientRect());
      }
    },
    [fineHoverMove, handleTouchPick, pickAt],
  );

  const onPointerLeave = useCallback(() => {
    // 触屏那份有自己的收尾计时，别被这里抢先清掉。
    if (holdTimerRef.current != null) return;
    latestRef.current.onClear();
  }, []);

  return { onPointerDown, onPointerMove, onPointerLeave };
}
