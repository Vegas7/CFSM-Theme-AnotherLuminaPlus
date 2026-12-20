import { memo } from "react";

/**
 * 首页无边框骨架屏 (HomeSkeleton)
 * 在首屏数据尚未抵达前提供与真实 Apple Developer 仪表盘对齐的占位骨架，
 * 消除空荡荡的白屏与转圈，实现视觉上的“即开即见”。
 */
export const HomeSkeleton = memo(function HomeSkeleton() {
  return (
    <div className="home-skeleton-container space-y-6 animate-pulse" aria-hidden="true">
      {/* 问候语占位 */}
      <div className="flex items-center justify-between pt-1">
        <div className="h-6 w-44 rounded-lg bg-(--surface)" />
        <div className="h-5 w-28 rounded-md bg-(--surface) opacity-70" />
      </div>

      {/* 监控总览双栏骨架 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 左栏：核心指标区 (6格) */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:col-span-7">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="flex flex-col gap-2.5 rounded-[18px] bg-(--surface) p-4"
            >
              <div className="h-3 w-12 rounded bg-(--chip-bg)" />
              <div className="h-5 w-20 rounded bg-(--chip-bg)" />
            </div>
          ))}
        </div>

        {/* 右栏：集群状态区 */}
        <div className="flex flex-col justify-between rounded-[18px] bg-(--surface) p-4 lg:col-span-5">
          <div>
            <div className="mb-3.5 flex items-center justify-between">
              <div className="h-4 w-24 rounded bg-(--chip-bg)" />
              <div className="h-4 w-12 rounded bg-(--chip-bg)" />
            </div>
            <div className="grid grid-cols-10 gap-1.5 py-2">
              {Array.from({ length: 20 }).map((_, i) => (
                <div
                  key={i}
                  className="h-3.5 rounded-sm bg-(--chip-bg)"
                />
              ))}
            </div>
          </div>
          <div className="mt-4 h-12 w-full rounded-xl bg-(--chip-bg)" />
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
