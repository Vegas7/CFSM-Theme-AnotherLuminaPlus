import { memo } from "react";

/**
 * 首页无边框骨架屏 (HomeSkeleton)
 * 在首屏数据尚未抵达前提供与真实 Apple Developer 仪表盘对齐的占位骨架，
 * 消除空荡荡的白屏与转圈，实现视觉上的“即开即见”。
 */
export const HomeSkeleton = memo(function HomeSkeleton() {
  return (
    <div className="home-skeleton-container space-y-5 animate-pulse" aria-hidden="true">
      {/* H3 Apple Bento 双聚合卡片骨架 */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
        {/* 左 Bento 卡：单行问候 + 内嵌 3×2 指标格 */}
        <div className="flex flex-col gap-3 rounded-[18px] bg-(--surface) p-3.5 lg:col-span-7">
          <div className="flex items-center justify-between gap-3">
            <div className="h-5 w-40 rounded-md bg-(--chip-bg)" />
            <div className="h-3.5 w-44 rounded bg-(--chip-bg) opacity-70" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="flex flex-col gap-2 rounded-xl bg-(--surface-nested) p-2.5"
              >
                <div className="h-3 w-12 rounded bg-(--chip-bg)" />
                <div className="h-5 w-18 rounded bg-(--chip-bg)" />
              </div>
            ))}
          </div>
        </div>

        {/* 右 Bento 卡：集群在线轨道 + 双路实时带宽 */}
        <div className="flex flex-col justify-between gap-2.5 rounded-[18px] bg-(--surface) p-3.5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <div className="h-4 w-24 rounded bg-(--chip-bg)" />
            <div className="h-5 w-16 rounded-full bg-(--chip-bg)" />
          </div>
          <div className="rounded-xl bg-(--surface-nested) p-2.5">
            <div className="mb-2 h-3.5 w-20 rounded bg-(--chip-bg)" />
            <div className="h-1.5 w-full rounded-full bg-(--chip-bg)" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="h-20 rounded-xl bg-(--surface-nested)" />
            <div className="h-20 rounded-xl bg-(--surface-nested)" />
          </div>
        </div>
      </div>

      {/* 节点控制栏占位 */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <div className="flex gap-2">
          <div className="h-8 w-20 rounded-full bg-(--surface)" />
          <div className="h-8 w-20 rounded-full bg-(--surface)" />
        </div>
        <div className="h-8 w-24 rounded-full bg-(--surface)" />
      </div>

      {/* 节点卡片网格占位 (4张大卡) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="flex flex-col gap-4 rounded-[18px] bg-(--surface) p-5"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="h-6 w-8 rounded bg-(--chip-bg)" />
                <div className="h-4 w-28 rounded bg-(--chip-bg)" />
              </div>
              <div className="h-4 w-16 rounded bg-(--chip-bg)" />
            </div>
            <div className="grid grid-cols-3 gap-3 pt-2">
              <div className="space-y-1.5">
                <div className="h-3 w-10 rounded bg-(--chip-bg)" />
                <div className="h-4 w-14 rounded bg-(--chip-bg)" />
              </div>
              <div className="space-y-1.5">
                <div className="h-3 w-10 rounded bg-(--chip-bg)" />
                <div className="h-4 w-14 rounded bg-(--chip-bg)" />
              </div>
              <div className="space-y-1.5">
                <div className="h-3 w-10 rounded bg-(--chip-bg)" />
                <div className="h-4 w-14 rounded bg-(--chip-bg)" />
              </div>
            </div>
            <div className="h-1.5 w-full rounded-full bg-(--chip-bg)" />
            <div className="h-7 w-full rounded-lg bg-(--chip-bg)" />
          </div>
        ))}
      </div>
    </div>
  );
});
