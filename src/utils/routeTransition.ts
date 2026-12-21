/**
 * 标记是否刚从详情页/子页返回首页，让首页只在“返回”时播放一次轻柔的 Apple Crisp Lift 过渡，
 * 避免首次冷加载首页时多一层整页淡入拖慢首屏体感。
 */
let pendingHomeReturn = false;
/** 离开首页前记录的纵向滚动位置，用于从详情页/资产页点「返回」回首页时无感恢复。 */
let savedHomeScrollY: number | null = null;

export function markHomeReturnTransition() {
  pendingHomeReturn = true;
}

export function hasPendingHomeReturnTransition() {
  return pendingHomeReturn;
}

export function clearHomeReturnTransition() {
  pendingHomeReturn = false;
}

export function saveHomeScrollY(scrollY: number) {
  savedHomeScrollY = Number.isFinite(scrollY) && scrollY >= 0 ? scrollY : 0;
}

export function consumeHomeScrollY(): number | null {
  const value = savedHomeScrollY;
  savedHomeScrollY = null;
  return value;
}

export function clearSavedHomeScrollY() {
  savedHomeScrollY = null;
}
