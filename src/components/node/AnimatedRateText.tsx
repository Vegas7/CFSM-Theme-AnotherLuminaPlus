import { useEffect, useRef, useState } from "react";
import { formatByteRate } from "@/utils/format";

const DEFAULT_DURATION_MS = 350;
const FRAME_INTERVAL_MS = 32; // ~30fps：单页共享调度，兼顾 350ms 轻快滚落与低功耗

interface RateTask {
  startVal: number;
  targetVal: number;
  currentVal: number;
  startTime: number;
  durationMs: number;
  lastValueText: string;
  lastUnitText: string;
  valueEl: HTMLSpanElement | null;
  unitEl: HTMLElement | null;
}

const activeTasks = new Set<RateTask>();
let schedulerRafId: number | null = null;
let lastFrameTime = 0;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function writeFormatted(task: RateTask, bytes: number) {
  const formatted = formatByteRate(bytes);
  if (task.valueEl && formatted.value !== task.lastValueText) {
    task.valueEl.textContent = formatted.value;
    task.lastValueText = formatted.value;
  }
  if (task.unitEl && formatted.unit !== task.lastUnitText) {
    task.unitEl.textContent = formatted.unit;
    task.lastUnitText = formatted.unit;
  }
}

function runScheduler(now: number) {
  schedulerRafId = null;
  if (activeTasks.size === 0) return;

  if (typeof document !== "undefined" && document.hidden) {
    for (const task of activeTasks) {
      task.currentVal = task.targetVal;
      writeFormatted(task, task.targetVal);
    }
    activeTasks.clear();
    return;
  }

  if (lastFrameTime !== 0 && now - lastFrameTime < FRAME_INTERVAL_MS) {
    schedulerRafId = requestAnimationFrame(runScheduler);
    return;
  }
  lastFrameTime = now;

  for (const task of activeTasks) {
    const progress = Math.min(1, (now - task.startTime) / task.durationMs);
    const eased = 1 - Math.pow(1 - progress, 3);
    const nextVal =
      progress >= 1
        ? task.targetVal
        : task.startVal + (task.targetVal - task.startVal) * eased;
    task.currentVal = nextVal;
    writeFormatted(task, nextVal);
    if (progress >= 1) {
      activeTasks.delete(task);
    }
  }

  if (activeTasks.size > 0) {
    schedulerRafId = requestAnimationFrame(runScheduler);
  } else {
    lastFrameTime = 0;
  }
}

function enqueueTask(task: RateTask) {
  activeTasks.add(task);
  if (schedulerRafId === null && typeof requestAnimationFrame === "function") {
    lastFrameTime = 0;
    schedulerRafId = requestAnimationFrame(runScheduler);
  }
}

// 全站共用单个 IntersectionObserver：仅屏幕内可见卡片参与动画，离屏卡片零动画开销
let sharedObserver: IntersectionObserver | null = null;
const visibilityCallbacks = new WeakMap<Element, (visible: boolean) => void>();

function observeVisibility(el: Element, onChange: (visible: boolean) => void): () => void {
  if (typeof IntersectionObserver === "undefined") {
    onChange(true);
    return () => {};
  }
  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          visibilityCallbacks.get(entry.target)?.(entry.isIntersecting);
        }
      },
      { threshold: 0.01 },
    );
  }
  visibilityCallbacks.set(el, onChange);
  sharedObserver.observe(el);
  return () => {
    visibilityCallbacks.delete(el);
    sharedObserver?.unobserve(el);
  };
}

/**
 * 轻量级实时速率滚动文本：
 * - 单一共享 rAF 调度 + 30fps 节流，避免多卡片并发开定时器；
 * - 单一共享 IntersectionObserver，离屏卡片直跳不耗电；
 * - 纯 ref 直写 textContent，动画期间零 React 重渲染。
 */
export function AnimatedRateText({
  bytes,
  durationMs = DEFAULT_DURATION_MS,
  unitAs = "span",
  unitClassName,
  tightUnit,
}: {
  bytes: number;
  durationMs?: number;
  unitAs?: "span" | "small";
  unitClassName?: string;
  tightUnit?: boolean;
}) {
  const safeBytes = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
  const [initial] = useState(() => formatByteRate(safeBytes));
  const valueRef = useRef<HTMLSpanElement | null>(null);
  const unitRef = useRef<HTMLElement | null>(null);
  const inViewRef = useRef<boolean>(true);
  const taskRef = useRef<RateTask | null>(null);

  useEffect(() => {
    const el = valueRef.current;
    if (!el) return;
    return observeVisibility(el, (visible) => {
      inViewRef.current = visible;
      if (!visible && taskRef.current && activeTasks.has(taskRef.current)) {
        const task = taskRef.current;
        activeTasks.delete(task);
        task.currentVal = task.targetVal;
        writeFormatted(task, task.targetVal);
      }
    });
  }, []);

  useEffect(() => {
    let task = taskRef.current;
    if (!task) {
      task = {
        startVal: safeBytes,
        targetVal: safeBytes,
        currentVal: safeBytes,
        startTime: 0,
        durationMs,
        lastValueText: initial.value,
        lastUnitText: initial.unit,
        valueEl: valueRef.current,
        unitEl: unitRef.current,
      };
      taskRef.current = task;
      writeFormatted(task, safeBytes);
      return;
    }

    task.valueEl = valueRef.current;
    task.unitEl = unitRef.current;
    task.durationMs = durationMs;

    const delta = Math.abs(safeBytes - task.currentVal);
    if (
      delta < 0.5 ||
      durationMs <= 0 ||
      !inViewRef.current ||
      prefersReducedMotion() ||
      (typeof document !== "undefined" && document.hidden)
    ) {
      activeTasks.delete(task);
      task.startVal = safeBytes;
      task.targetVal = safeBytes;
      task.currentVal = safeBytes;
      writeFormatted(task, safeBytes);
      return;
    }

    // 若格式化结果与当前完全一致，直接落位避免空跑帧
    const targetFmt = formatByteRate(safeBytes);
    if (targetFmt.value === task.lastValueText && targetFmt.unit === task.lastUnitText) {
      activeTasks.delete(task);
      task.startVal = safeBytes;
      task.targetVal = safeBytes;
      task.currentVal = safeBytes;
      return;
    }

    task.startVal = task.currentVal;
    task.targetVal = safeBytes;
    task.startTime = performance.now();
    enqueueTask(task);
  }, [durationMs, initial.unit, initial.value, safeBytes]);

  useEffect(() => {
    return () => {
      if (taskRef.current) {
        activeTasks.delete(taskRef.current);
      }
    };
  }, []);

  return (
    <>
      <span ref={valueRef}>{initial.value}</span>
      {unitAs === "small" ? (
        <small
          ref={(node) => {
            unitRef.current = node;
          }}
          className={unitClassName}
          data-tight={tightUnit ? "true" : undefined}
        >
          {initial.unit}
        </small>
      ) : (
        <span
          ref={(node) => {
            unitRef.current = node;
          }}
          className={unitClassName}
          data-tight={tightUnit ? "true" : undefined}
        >
          {initial.unit}
        </span>
      )}
    </>
  );
}
