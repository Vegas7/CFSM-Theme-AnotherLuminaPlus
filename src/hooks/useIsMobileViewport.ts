import { useSyncExternalStore } from "react";
import {
  getDetailLayoutModeSnapshot,
  subscribeDetailLayoutMode,
  type DetailLayoutMode,
} from "@/utils/mediaQuery";

/**
 * 详情页三档布局断点订阅：
 * - `mobile`（<= 720px）：手机 / iPhone Duo 外屏竖横放 & 内屏竖放
 * - `tablet`（721px ~ 1179px）：iPhone Duo 内屏横放（951×669 / 867×669）与平板
 * - `desktop`（>= 1180px）：桌面宽屏方案 A
 */
export function useDetailLayoutMode(): DetailLayoutMode {
  return useSyncExternalStore(
    subscribeDetailLayoutMode,
    getDetailLayoutModeSnapshot,
    () => "desktop",
  );
}
