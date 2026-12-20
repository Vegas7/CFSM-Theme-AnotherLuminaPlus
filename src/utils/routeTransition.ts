/**
 * 标记是否刚从详情页/子页返回首页，让首页只在“返回”时播放一次轻柔的 Apple Crisp Lift 过渡，
 * 避免首次冷加载首页时多一层整页淡入拖慢首屏体感。
 */
let pendingHomeReturn = false;

export function markHomeReturnTransition() {
  pendingHomeReturn = true;
}

export function hasPendingHomeReturnTransition() {
  return pendingHomeReturn;
}

export function clearHomeReturnTransition() {
  pendingHomeReturn = false;
}
