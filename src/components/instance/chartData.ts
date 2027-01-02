export type TimedMetricPoint = {
  time: number;
  // null = 真实断点 (丢包或检测到的中断)——切断线条。
  // undefined = 该 task 在这个对齐 anchor 上根本没有采样 (anchor 是另一个 task 建的)——
  // 须跨过、不当作断点。区分这两者，uPlot 才能跨越 off-phase 列画连续线，同时在真实空缺处断开。
  [key: string]: number | null | undefined;
};


function median(values: number[]) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

// `spanMissing` 决定缺失的 task key 填成什么。false (默认) 填 `null`——把缺采样当真实断点，
// 适用于 LoadChart 的 fillMissingMetricPoints 这类单序列填充。true 填 `undefined`，让 off-phase
// anchor (另一个 task 建的列) 保持可跨越而非切断每条线。(用布尔而非填充值，因为给有默认值的参数
// 传 `undefined` 只会再次触发默认值。)
function normalizePoints(points: TimedMetricPoint[], spanMissing = false) {
  if (points.length === 0) {
    return { points: [] as TimedMetricPoint[], keys: [] as string[] };
  }

  const keys = Array.from(
    points.reduce((set, point) => {
      Object.keys(point).forEach((key) => {
        if (key !== "time") set.add(key);
      });
      return set;
    }, new Set<string>()),
  );

  const fillValue = spanMissing ? undefined : null;
  const base = Object.fromEntries(keys.map((key) => [key, fillValue] as const));
  const deduped = new Map<number, TimedMetricPoint>();

  // 对同一时间戳的点做合并 (而非覆盖)，这样落在已有 anchor 上的某 task 哨兵 null
  // 不会丢掉该 anchor 上其他 task 的值。
  for (const point of [...points].sort((a, b) => a.time - b.time)) {
    const prev = deduped.get(point.time);
    deduped.set(point.time, prev ? { ...prev, ...point } : { ...base, ...point });
  }

  return {
    points: [...deduped.values()].sort((a, b) => a.time - b.time),
    keys,
  };
}

export function detectTypicalIntervalSeconds(
  times: number[],
  fallbackSeconds = 60,
) {
  if (times.length < 2) return fallbackSeconds;
  const unique = Array.from(new Set(times)).sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let index = 1; index < unique.length; index += 1) {
    const gap = unique[index] - unique[index - 1];
    if (gap > 0) gaps.push(gap);
  }
  return gaps.length > 0 ? median(gaps) : fallbackSeconds;
}

export function fillMissingMetricPoints(
  points: TimedMetricPoint[],
  options?: {
    intervalSeconds?: number;
    matchToleranceSeconds?: number;
  },
) {
  const normalized = normalizePoints(points);
  if (normalized.points.length < 2) return normalized.points;

  const { points: sortedPoints, keys } = normalized;
  const intervalSeconds =
    options?.intervalSeconds ?? detectTypicalIntervalSeconds(sortedPoints.map((point) => point.time));
  if (!Number.isFinite(intervalSeconds) || intervalSeconds <= 0) {
    return sortedPoints;
  }

  const matchToleranceSeconds = options?.matchToleranceSeconds ?? intervalSeconds / 2;
  const base = Object.fromEntries(keys.map((key) => [key, null] as const));
  const filled: TimedMetricPoint[] = [];
  const appendUnmatched = (point: TimedMetricPoint) => {
    const previous = filled[filled.length - 1];
    if (!previous || point.time > previous.time) {
      filled.push({ ...base, ...point });
    } else if (point.time === previous.time) {
      filled[filled.length - 1] = { ...previous, ...point };
    }
  };
  const start = sortedPoints[0].time;
  const end = sortedPoints[sortedPoints.length - 1].time;
  let pointer = 0;

  for (let current = start; current <= end; current += intervalSeconds) {
    while (
      pointer < sortedPoints.length &&
      sortedPoints[pointer].time < current - matchToleranceSeconds
    ) {
      appendUnmatched(sortedPoints[pointer]);
      pointer += 1;
    }

    const matched =
      pointer < sortedPoints.length &&
      Math.abs(sortedPoints[pointer].time - current) <= matchToleranceSeconds
        ? sortedPoints[pointer]
        : null;

    // 内部采样吸附到网格时间，但保留最新采样自己的时间戳——否则不在网格上的末点会被前移
    // 半个 interval，导致图表右边缘和覆盖范围标签都偏移。
    const isLastSample = matched === sortedPoints[sortedPoints.length - 1];
    filled.push(
      matched
        ? { ...base, ...matched, time: isLastSample ? matched.time : current }
        : { ...base, time: current },
    );

    if (matched) {
      pointer += 1;
    }
  }

  while (pointer < sortedPoints.length) {
    appendUnmatched(sortedPoints[pointer]);
    pointer += 1;
  }

  return filled;
}

export function insertMetricGapSentinels(
  points: TimedMetricPoint[],
  options?: {
    intervals?: Map<string, number>;
    defaultInterval?: number;
    matchToleranceRatio?: number;
  },
) {
  const normalized = normalizePoints(points, true);
  if (normalized.points.length < 2 || normalized.keys.length === 0) {
    return normalized.points;
  }

  const { points: sortedPoints, keys } = normalized;
  const existingTimes = sortedPoints.map((point) => point.time);
  const intervals = options?.intervals ?? new Map<string, number>();
  const defaultInterval =
    options?.defaultInterval ?? detectTypicalIntervalSeconds(existingTimes);
  const toleranceRatio = options?.matchToleranceRatio ?? 0.25;
  const sentinels = new Map<number, TimedMetricPoint>();
  const gapsByKey = new Map<string, Array<{ start: number; end: number }>>();

  for (const key of keys) {
    const validIndexes = sortedPoints.flatMap((point, index) =>
      typeof point[key] === "number" && Number.isFinite(point[key]) ? [index] : [],
    );
    if (validIndexes.length < 2) continue;

    const configuredInterval = intervals.get(key);
    const interval =
      typeof configuredInterval === "number" && configuredInterval > 0
        ? configuredInterval
        : detectTypicalIntervalSeconds(validIndexes.map((index) => sortedPoints[index].time), defaultInterval);
    if (!Number.isFinite(interval) || interval <= 0) continue;

    const tolerance = Math.max(1, interval * toleranceRatio);
    const breakThreshold = interval + tolerance;
    for (let index = 1; index < validIndexes.length; index += 1) {
      const previousIndex = validIndexes[index - 1];
      const currentIndex = validIndexes[index];
      const previous = sortedPoints[previousIndex].time;
      const current = sortedPoints[currentIndex].time;
      if (current - previous <= breakThreshold) continue;
      const gaps = gapsByKey.get(key) ?? [];
      gaps.push({ start: previous, end: current });
      gapsByKey.set(key, gaps);

      // 缺口内的已有锚点和新增断点都要标空，否则 uPlot 只裁掉部分空白，仍会画出跨缺口的线段。
      // 没有锚点时每个缺口只补一个断点，避免按缺测时长扩张数组。
      for (let pointIndex = previousIndex + 1; pointIndex < currentIndex; pointIndex += 1) {
        sortedPoints[pointIndex][key] = null;
      }
      if (currentIndex === previousIndex + 1) {
        const expected = previous + interval;
        const sentinel = sentinels.get(expected) ?? { time: expected };
        sentinel[key] = null;
        sentinels.set(expected, sentinel);
      }
    }
  }

  if (sentinels.size === 0) {
    return sortedPoints;
  }

  const sentinelPoints = [...sentinels.values()].sort((left, right) => left.time - right.time);
  for (const [key, gaps] of gapsByKey) {
    let gapIndex = 0;
    for (const point of sentinelPoints) {
      while (gapIndex < gaps.length && point.time >= gaps[gapIndex].end) gapIndex += 1;
      const gap = gaps[gapIndex];
      if (gap && point.time > gap.start) point[key] = null;
    }
  }

  return normalizePoints([...sortedPoints, ...sentinelPoints], true).points;
}

/**
 * 按「后端有没有返回行」判断断点，而不是按某条线路有没有值。
 *
 * 长区间历史是后端每个采样窗口取第一行（`ROW_NUMBER() ... PARTITION BY ts/interval`），而探针不是每次
 * 上报都带 Ping：取到的那行正好没测 Ping 时，这条线路在这个窗口就没有值。窗口长度和上报节奏一错相，
 * 「有 Ping 的行」会一簇一簇地出现（6 小时档最明显），按线路自身的间隔判断就会把线切成碎段。
 * 这类缺值只是没测、不是断线，应该跨过去；真正的断线是后端那段时间一行都没有（探针离线），
 * 或者明确的超时（记录值为 null，本来就是断点）。
 *
 * `coverageTimes` 是后端返回的全部行时间（秒）。断线门槛放宽到 `interval` 的 2.5 倍：每个窗口取的是
 * 窗口里的第一行，探针上报间隔不整除窗口长度时（比如每 65 秒报一次、窗口 180 秒），相邻两行的间隔
 * 会在「窗口 − 上报间隔」到「窗口 + 上报间隔」之间来回跳，最多接近两个窗口长；按 1.25 倍算会把
 * 正常的相位漂移当成断线。超过门槛时在缺口里补一个全部线路为 null 的点，并把缺口内已有的点也标空。
 */
export function insertCoverageGapSentinels(
  points: TimedMetricPoint[],
  keys: string[],
  coverageTimes: number[],
  interval: number,
): TimedMetricPoint[] {
  if (points.length < 2 || keys.length === 0 || !(interval > 0)) return points;
  const times = [...new Set(coverageTimes)].filter(Number.isFinite).sort((a, b) => a - b);
  if (times.length < 2) return points;
  const breakThreshold = interval * 2.5;
  const gaps: Array<{ start: number; end: number }> = [];
  for (let index = 1; index < times.length; index += 1) {
    if (times[index] - times[index - 1] > breakThreshold) {
      gaps.push({ start: times[index - 1], end: times[index] });
    }
  }
  if (gaps.length === 0) return points;

  const nullPoint = (time: number): TimedMetricPoint => {
    const point: TimedMetricPoint = { time };
    for (const key of keys) point[key] = null;
    return point;
  };
  const out = points.map((point) => {
    const inGap = gaps.some((gap) => point.time > gap.start && point.time < gap.end);
    return inGap ? nullPoint(point.time) : point;
  });
  for (const gap of gaps) out.push(nullPoint(gap.start + Math.min(interval, (gap.end - gap.start) / 2)));
  return out.sort((left, right) => left.time - right.time);
}

export function interpolateMetricGaps(
  points: TimedMetricPoint[],
  keys: string[],
  options?: {
    maxGapSeconds?: number;
    maxGapMultiplier?: number;
    minCapSeconds?: number;
    maxCapSeconds?: number;
  },
) {
  if (points.length < 3 || keys.length === 0) return points;

  const out = points.map((point) => ({ ...point }));
  const times = out.map((point) => point.time);
  const multiplier = options?.maxGapMultiplier ?? 6;
  const minCapSeconds = options?.minCapSeconds ?? 120;
  const maxCapSeconds = options?.maxCapSeconds ?? 1_800;
  const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, value));

  for (const key of keys) {
    const validIndices: number[] = [];
    for (let index = 0; index < out.length; index += 1) {
      const value = out[index][key];
      if (typeof value === "number" && Number.isFinite(value)) {
        validIndices.push(index);
      }
    }
    if (validIndices.length < 2) continue;

    let maxGapSeconds = options?.maxGapSeconds;
    if (maxGapSeconds == null) {
      const gaps: number[] = [];
      for (let index = 1; index < validIndices.length; index += 1) {
        const gap = times[validIndices[index]] - times[validIndices[index - 1]];
        if (gap > 0) gaps.push(gap);
      }
      if (gaps.length === 0) continue;
      maxGapSeconds = clamp(median(gaps) * multiplier, minCapSeconds, maxCapSeconds);
    }

    for (let index = 0; index < validIndices.length - 1; index += 1) {
      const startIndex = validIndices[index];
      const endIndex = validIndices[index + 1];
      if (endIndex - startIndex <= 1) continue;

      const startTime = times[startIndex];
      const endTime = times[endIndex];
      const totalGap = endTime - startTime;
      if (!Number.isFinite(totalGap) || totalGap <= 0 || totalGap > maxGapSeconds) {
        continue;
      }

      const startValue = out[startIndex][key] as number;
      const endValue = out[endIndex][key] as number;
      for (let gapIndex = startIndex + 1; gapIndex < endIndex; gapIndex += 1) {
        const ratio = (times[gapIndex] - startTime) / totalGap;
        out[gapIndex][key] = startValue + (endValue - startValue) * ratio;
      }
    }
  }

  return out;
}

export function cutPeakValues<T extends { [key: string]: number | null | undefined }>(
  data: T[],
  keys: string[],
  alpha = 0.1,
  windowSize = 15,
  spikeThreshold = 0.3,
) {
  if (!data || data.length === 0 || keys.length === 0) return data;

  const result = data.map((point) => ({ ...point }));
  const halfWindow = Math.floor(windowSize / 2);

  for (const key of keys) {
    // 记下哪些点本来就没值 (丢包/空缺)。下面的 EWMA 过程绝不能回填这些点——只能补它自己
    // 移除的尖峰——否则丢包空缺会被渲染成假的延迟。
    const originallyMissing = new Set<number>();
    for (let index = 0; index < result.length; index += 1) {
      const value = result[index][key];
      if (value == null || typeof value !== "number" || !Number.isFinite(value)) {
        originallyMissing.add(index);
      }
    }

    for (let index = 0; index < result.length; index += 1) {
      const currentValue = result[index][key];
      if (currentValue == null || typeof currentValue !== "number") continue;

      const neighbors: number[] = [];
      for (
        let pointer = Math.max(0, index - halfWindow);
        pointer <= Math.min(result.length - 1, index + halfWindow);
        pointer += 1
      ) {
        if (pointer === index) continue;
        const neighbor = result[pointer][key];
        if (neighbor != null && typeof neighbor === "number" && Number.isFinite(neighbor)) {
          neighbors.push(neighbor);
        }
      }

      if (neighbors.length < 2) continue;

      const mean = neighbors.reduce((sum, value) => sum + value, 0) / neighbors.length;
      if (mean > 0) {
        const relativeChange = Math.abs(currentValue - mean) / mean;
        if (relativeChange > spikeThreshold) {
          result[index] = {
            ...result[index],
            [key]: null,
          };
        }
      } else if (Math.abs(currentValue) > 10) {
        result[index] = {
          ...result[index],
          [key]: null,
        };
      }
    }

    let ewma: number | null = null;
    for (let index = 0; index < result.length; index += 1) {
      const currentValue = result[index][key];
      if (currentValue != null && typeof currentValue === "number" && Number.isFinite(currentValue)) {
        ewma = ewma == null ? currentValue : alpha * currentValue + (1 - alpha) * ewma;
        result[index] = {
          ...result[index],
          [key]: ewma,
        };
      } else if (ewma != null && !originallyMissing.has(index)) {
        // 平滑掉刚移除的尖峰，但真实丢包空缺保持 null。
        result[index] = {
          ...result[index],
          [key]: ewma,
        };
      }
    }
  }

  return result;
}

// 桶内偏离均值超过这个相对比例才判定为「真尖峰」，保峰模式下输出极值而非均值。
// 调小 → 更多波动被保留（线更跳）；调大 → 只有非常突出的尖峰才显出来。
const PEAK_PRESERVE_SPIKE_RATIO = 0.3;

// 按时间等宽分桶降采样：降到 uPlot 抽稀阈值以下避免尖刺。
// 三态保留：任何 null→null（断点优先，避免丢包被均值吞掉），有值→见下，全 off-phase→undefined。
// preservePeaks=false（默认）：桶内取均值——平滑，但单点尖峰会被均值吞掉。
// preservePeaks=true：平坦桶仍取均值（基线干净），但桶内极值偏离均值超过 PEAK_PRESERVE_SPIKE_RATIO
//   时输出该极值——让真实尖峰/突降穿透降采样显示出来（配合关闭额外滑动平均使用）。
export function downsampleAligned(
  times: number[],
  perTask: Array<Array<number | null | undefined>>,
  maxPoints: number,
  preservePeaks = false,
): { times: number[]; perTask: Array<Array<number | null | undefined>> } {
  const length = times.length;
  if (length <= maxPoints || maxPoints <= 0) return { times, perTask };

  const min = times[0];
  const max = times[length - 1];
  const span = max - min;
  if (!(span > 0)) return { times, perTask };
  const bucketDuration = span / maxPoints;

  const seriesCount = perTask.length;
  const timeSum = new Array<number>(maxPoints).fill(0);
  const timeCount = new Array<number>(maxPoints).fill(0);
  const valueSum = perTask.map(() => new Array<number>(maxPoints).fill(0));
  const valueCount = perTask.map(() => new Array<number>(maxPoints).fill(0));
  const nullCount = perTask.map(() => new Array<number>(maxPoints).fill(0));
  // 仅保峰模式需要：记录每桶每序列的最大/最小值，用来判断并输出尖峰极值。
  const valueMax = preservePeaks
    ? perTask.map(() => new Array<number>(maxPoints).fill(Number.NEGATIVE_INFINITY))
    : null;
  const valueMin = preservePeaks
    ? perTask.map(() => new Array<number>(maxPoints).fill(Number.POSITIVE_INFINITY))
    : null;

  for (let i = 0; i < length; i += 1) {
    let bucket = Math.floor((times[i] - min) / bucketDuration);
    if (bucket < 0) bucket = 0;
    else if (bucket >= maxPoints) bucket = maxPoints - 1;
    timeSum[bucket] += times[i];
    timeCount[bucket] += 1;
    for (let s = 0; s < seriesCount; s += 1) {
      const value = perTask[s][i];
      if (typeof value === "number" && Number.isFinite(value)) {
        valueSum[s][bucket] += value;
        valueCount[s][bucket] += 1;
        if (valueMax && value > valueMax[s][bucket]) valueMax[s][bucket] = value;
        if (valueMin && value < valueMin[s][bucket]) valueMin[s][bucket] = value;
      } else if (value === null) {
        nullCount[s][bucket] += 1;
      }
    }
  }

  const outTimes: number[] = [];
  const outPerTask: Array<Array<number | null | undefined>> = perTask.map(() => []);
  for (let bucket = 0; bucket < maxPoints; bucket += 1) {
    if (timeCount[bucket] === 0) continue; // 跳过没有任何样本的空桶
    outTimes.push(timeSum[bucket] / timeCount[bucket]);
    for (let s = 0; s < seriesCount; s += 1) {
      if (nullCount[s][bucket] > 0) {
        outPerTask[s].push(null); // 断点优先：桶内有丢包就断开
        continue;
      }
      if (valueCount[s][bucket] === 0) {
        outPerTask[s].push(undefined); // 全 off-phase：跨过、不当断点
        continue;
      }
      const mean = valueSum[s][bucket] / valueCount[s][bucket];
      if (!preservePeaks || !valueMax || !valueMin) {
        outPerTask[s].push(mean);
        continue;
      }
      // 保峰：取偏离均值更大的一侧极值；只有偏离超过阈值才用极值，否则保持均值基线干净。
      const upDev = valueMax[s][bucket] - mean;
      const downDev = mean - valueMin[s][bucket];
      const extreme = upDev >= downDev ? valueMax[s][bucket] : valueMin[s][bucket];
      const extDev = Math.max(upDev, downDev);
      const isSpike = mean > 0 && extDev > mean * PEAK_PRESERVE_SPIKE_RATIO;
      outPerTask[s].push(isSpike ? extreme : mean);
    }
  }

  // 首末桶保留原始边界时间戳，避免降采样把曲线左右两端各往里缩半个桶宽，造成边缘空白。
  if (outTimes.length >= 2) {
    outTimes[0] = min;
    outTimes[outTimes.length - 1] = max;
  }

  return { times: outTimes, perTask: outPerTask };
}

// 按点数的滑动平均：每个数值点取前后各 floor(window/2) 个点取均值。降采样后各时段点数一致，
// 用固定点窗能让 1h/4h/1d 获得一致的平滑度（按时间窗会因每点时间跨度不同而力度不均）。
// null/undefined（断点/off-phase）原样保留。
export function smoothByCount(
  perTask: Array<Array<number | null | undefined>>,
  windowPoints: number,
): Array<Array<number | null | undefined>> {
  if (windowPoints <= 1) return perTask;
  const half = Math.floor(windowPoints / 2);
  return perTask.map((series) => {
    const out = series.slice();
    const n = series.length;
    for (let i = 0; i < n; i += 1) {
      const value = series[i];
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      const start = Math.max(0, i - half);
      const end = Math.min(n - 1, i + half);
      let sum = 0;
      let count = 0;
      for (let j = start; j <= end; j += 1) {
        const neighbor = series[j];
        if (typeof neighbor === "number" && Number.isFinite(neighbor)) {
          sum += neighbor;
          count += 1;
        }
      }
      if (count > 0) out[i] = sum / count;
    }
    return out;
  });
}

/* ------------------------------------------------------------------ *
 * 历史图接实时样本
 * ------------------------------------------------------------------ */

/** 实时样本缓冲区的上限条数。 */
export const LIVE_TAIL_MAX_POINTS = 900;
/** 抽稀时最近这段保持原密度（WS 一台节点约 2 秒一帧）。 */
const LIVE_TAIL_DENSE_SECONDS = 300;
/** 更老的那截按历史行的密度抽稀（历史约 30 秒一行）。 */
const LIVE_TAIL_THIN_SECONDS = 30;

/**
 * 把一条实时样本接到缓冲区末尾。
 *
 * 同一秒内的重复样本直接丢（WS 偶尔补发同一个时间戳）。超过上限后两种档位取舍不同：
 * - `dense`（详情页「实时」档）：只看最近一段，砍掉最老的就行。
 * - 历史档（实时样本接在历史后面）：**不能砍最老的** —— 历史的末尾和实时段之间会留一道
 *   越来越宽的缝，页面开得越久缝越宽。改成把较老的那截按历史行的密度抽稀，
 *   抽完还超上限才砍最老的（30 秒一条、900 条 ≈ 7 小时）。
 */
export function appendLiveChartPoint<T extends TimedMetricPoint>(
  points: readonly T[],
  point: T,
  options: { dense?: boolean; limit?: number } = {},
): T[] {
  const limit = options.limit ?? LIVE_TAIL_MAX_POINTS;
  const last = points[points.length - 1];
  if (last && Math.abs(last.time - point.time) < 1) return points as T[];

  const next = [...points, point];
  if (next.length <= limit) return next;
  if (options.dense) return next.slice(-limit);

  const newest = next[next.length - 1]!.time;
  const denseFrom = newest - LIVE_TAIL_DENSE_SECONDS;
  const thinned: T[] = [];
  for (const candidate of next) {
    if (candidate.time >= denseFrom) {
      thinned.push(candidate);
      continue;
    }
    const kept = thinned[thinned.length - 1];
    if (!kept || candidate.time - kept.time >= LIVE_TAIL_THIN_SECONDS) thinned.push(candidate);
  }
  return thinned.length > limit ? thinned.slice(-limit) : thinned;
}

/**
 * 历史图接实时样本：只接历史末尾之后的那些。
 *
 * 历史那段仍以历史为准（后端的行是真采样，实时样本是推送的瞬时值，两者重叠时以历史为准，
 * 免得同一时刻画出两个点）。
 */
export function mergeHistoryWithLivePoints<T extends TimedMetricPoint>(
  history: readonly T[],
  live: readonly T[],
): T[] {
  if (live.length === 0) return history as T[];
  const lastHistoryTime = history[history.length - 1]?.time ?? Number.NEGATIVE_INFINITY;
  const tail = live.filter((point) => point.time > lastHistoryTime);
  return tail.length === 0 ? (history as T[]) : [...history, ...tail];
}
