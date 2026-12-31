interface HistoryRangeMeta {
  rangeStartMs?: number;
  rangeEndMs?: number;
  intervalSeconds?: number;
}

function finitePositive(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function historyChartRangeSeconds(
  meta: HistoryRangeMeta | null | undefined,
): [number, number] | null {
  if (!finitePositive(meta?.rangeStartMs) || !finitePositive(meta?.rangeEndMs)) return null;
  const start = (meta?.rangeStartMs ?? 0) / 1000;
  const end = (meta?.rangeEndMs ?? 0) / 1000;
  return end > start ? [start, end] : null;
}
