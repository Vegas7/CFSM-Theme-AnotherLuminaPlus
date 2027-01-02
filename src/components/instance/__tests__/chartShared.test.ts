import { describe, expect, it } from "vitest";
import {
  buildLoadTimeRangeOptions,
  buildPingTimeRangeOptions,
  computeChartSize,
} from "@/components/instance/chartShared";

const ALL_STEPS = [
  { label: "1 小时", value: 1 },
  { label: "6 小时", value: 6 },
  { label: "12 小时", value: 12 },
  { label: "1 天", value: 24 },
  { label: "2 天", value: 48 },
  { label: "4 天", value: 96 },
  { label: "7 天", value: 168 },
];

describe("detail chart time ranges", () => {
  it("offers every backend-supported step to a logged-in admin", () => {
    // 后端 /api/history/all 最长支持 7 天；10 / 30 分钟两档不放出来。
    expect(buildPingTimeRangeOptions(168)).toEqual(ALL_STEPS);
    expect(buildLoadTimeRangeOptions(168)).toEqual([
      { label: "实时", value: 0 },
      ...ALL_STEPS,
    ]);
  });

  it("caps anonymous visitors at 24 hours", () => {
    // 未登录时 hours > 24 会被后端拒绝，因此更长的档位不显示。
    expect(buildPingTimeRangeOptions(24)).toEqual([
      { label: "1 小时", value: 1 },
      { label: "6 小时", value: 6 },
      { label: "12 小时", value: 12 },
      { label: "1 天", value: 24 },
    ]);
    expect(buildLoadTimeRangeOptions(24)).toEqual([
      { label: "实时", value: 0 },
      { label: "1 小时", value: 1 },
      { label: "6 小时", value: 6 },
      { label: "12 小时", value: 12 },
      { label: "1 天", value: 24 },
    ]);
  });
});

describe("computeChartSize", () => {
  it("uses compact heights on desktop split workspace for 1080p single-screen fit", () => {
    expect(computeChartSize("grid", 1920, 920, 360, true)).toEqual({ w: 360, h: 104 });
    expect(computeChartSize("grid", 1920, 920, 360, false)).toEqual({ w: 360, h: 128 });
    expect(computeChartSize("wide", 1920, 920, 1120)).toEqual({ w: 1120, h: 256 });
  });

  it("clamps wide chart height cleanly on shorter and taller desktop viewports", () => {
    expect(computeChartSize("wide", 1280, 760, 880).h).toBe(224);
    expect(computeChartSize("wide", 2560, 1280, 1340).h).toBe(304);
  });

  it("adapts cleanly for iPhone Duo inner landscape, tablet, and phone viewports", () => {
    // iPhone Duo 内屏横放 (951×669)：左右并排双栏一屏完整
    expect(computeChartSize("wide", 951, 669, 410).h).toBe(272);
    expect(computeChartSize("grid", 951, 669, 410, true).h).toBe(184);
    // 普通平板 (1024×900)
    expect(computeChartSize("wide", 1024, 900, 460).h).toBe(280);
    // iPhone Duo 外屏横放 (678×466) 与标准手机 (390×844)
    expect(computeChartSize("wide", 678, 466, 560).h).toBe(168);
    expect(computeChartSize("wide", 390, 844, 340).h).toBe(196);
    expect(computeChartSize("grid", 390, 844, 340, true).h).toBe(144);
  });
});
