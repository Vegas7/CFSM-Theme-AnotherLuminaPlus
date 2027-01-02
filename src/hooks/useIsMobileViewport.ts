import { useSyncExternalStore } from "react";
import { getMobileViewportSnapshot, subscribeMobileViewport } from "@/utils/mediaQuery";

/** 订阅 `<= 720px` 手机视口断点，桌面/平板与手机版面切换时零额外事件监听。 */
export function useIsMobileViewport(): boolean {
  return useSyncExternalStore(subscribeMobileViewport, getMobileViewportSnapshot, () => false);
}
