export interface FlipItemRect {
  uuid: string;
  /** 相对视口左上角（含当前 transform），用于计算 FLIP 位移 dx/dy。 */
  left: number;
  top: number;
  /** 相对容器内容区左上角，用于离开卡片绝对定位锚定。 */
  relLeft: number;
  relTop: number;
  width: number;
  height: number;
  /** 是否在当前视口可见范围内；屏外离开卡片直接卸载，不做无谓动画。 */
  visible: boolean;
}

export interface FlipSnapshot {
  id: number;
  scope?: string;
  rects: ReadonlyMap<string, FlipItemRect>;
  visibleItems: readonly FlipItemRect[];
}

export interface FlipPlan {
  /** 仍在列表且位置发生变化的卡片（需要 FLIP 挪位）。 */
  moving: Array<{ uuid: string; dx: number; dy: number }>;
  /** 新进入列表的卡片（需要轻量缩放淡入）。 */
  entering: string[];
}

const VIEWPORT_MARGIN_PX = 160;
const MIN_MOVE_PX = 0.5;

export function isRectNearViewport(
  top: number,
  bottom: number,
  viewportHeight: number,
  margin = VIEWPORT_MARGIN_PX,
): boolean {
  return bottom > -margin && top < viewportHeight + margin;
}

/** 筛选出即将消失且当前在视口内可见的卡片（屏外离开卡片立刻卸载，避免拖累性能或越出页脚）。 */
export function selectLeavingItems(
  snapshot: FlipSnapshot | null,
  nextUuids: readonly string[],
): FlipItemRect[] {
  if (!snapshot) return [];
  const nextSet = new Set(nextUuids);
  return snapshot.visibleItems.filter((item) => !nextSet.has(item.uuid));
}

/** 根据旧快照与新位置，规划哪些留存卡片需要 FLIP 挪位、哪些新卡片需要入场。 */
export function computeFlipPlan(
  snapshot: FlipSnapshot,
  nextUuids: readonly string[],
  afterRects: ReadonlyMap<string, { left: number; top: number; bottom: number }>,
  viewportHeight: number,
): FlipPlan {
  const moving: Array<{ uuid: string; dx: number; dy: number }> = [];
  const entering: string[] = [];

  for (const uuid of nextUuids) {
    const after = afterRects.get(uuid);
    if (!after) continue;
    const afterVisible = isRectNearViewport(after.top, after.bottom, viewportHeight);
    const before = snapshot.rects.get(uuid);

    if (!before) {
      if (afterVisible) entering.push(uuid);
      continue;
    }

    if (!before.visible && !afterVisible) continue;

    const dx = before.left - after.left;
    const dy = before.top - after.top;
    if (Math.abs(dx) > MIN_MOVE_PX || Math.abs(dy) > MIN_MOVE_PX) {
      moving.push({ uuid, dx, dy });
    }
  }

  return { moving, entering };
}
