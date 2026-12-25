import { useEffect, useRef, type RefObject } from "react";

/**
 * 统一浮层关闭交互：点击外部区域关闭、按 Escape 关闭并可选还原触发器焦点。
 */
export function useDismissablePopover({
  open,
  refs,
  onDismiss,
  returnFocusRef,
  dismissOnScroll = false,
}: {
  open: boolean;
  refs: ReadonlyArray<RefObject<HTMLElement | null>>;
  onDismiss: (viaEscape: boolean) => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  dismissOnScroll?: boolean;
}) {
  const latestRef = useRef({ refs, onDismiss, returnFocusRef });
  latestRef.current = { refs, onDismiss, returnFocusRef };

  useEffect(() => {
    if (!open) return;

    const isInside = (target: EventTarget | null) =>
      target instanceof Node &&
      latestRef.current.refs.some((ref) => ref.current?.contains(target) === true);

    const onPointerDown = (event: PointerEvent) => {
      if (!isInside(event.target)) latestRef.current.onDismiss(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      latestRef.current.onDismiss(true);
      latestRef.current.returnFocusRef?.current?.focus();
    };
    const onScroll = (event: Event) => {
      if (!isInside(event.target)) latestRef.current.onDismiss(false);
    };
    const onResize = () => latestRef.current.onDismiss(false);

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    if (dismissOnScroll) {
      window.addEventListener("scroll", onScroll, true);
      window.addEventListener("resize", onResize);
    }
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      if (dismissOnScroll) {
        window.removeEventListener("scroll", onScroll, true);
        window.removeEventListener("resize", onResize);
      }
    };
  }, [dismissOnScroll, open]);
}
