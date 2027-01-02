import { describe, expect, it } from "vitest";
import {
  buildLoadTimeRangeOptions,
  buildPingTimeRangeOptions,
  clampZoomSelection,
  computeChartSize,
  computeMinZoomSpanSeconds,
  createAutoAxisSize,
  formatZoomRangeLabel,
} from "@/components/instance/chartShared";
import { normalizeHistoryHours } from "@/services/api";

const ALL_STEPS = [
  { label: "1 天", value: 24 },
  { label: "2 天", value: 48 },
  { label: "3 天", value: 72 },
  { label: "7 天", value: 168 },
];

describe("detail chart time ranges", () => {
  it("offers 1d/2d/3d/7d (plus Live for load) to a logged-in admin", () => {
    expect(buildPingTimeRangeOptions(168)).toEqual(ALL_STEPS);
    expect(buildLoadTimeRangeOptions(168)).toEqual([
      { label: "实时", value: 0 },
      ...ALL_STEPS,
    ]);
  });

  it("caps anonymous visitors at 24 hours", () => {
    expect(buildPingTimeRangeOptions(24)).toEqual([{ label: "1 天", value: 24 }]);
    expect(buildLoadTimeRangeOptions(24)).toEqual([
      { label: "实时", value: 0 },
      { label: "1 天", value: 24 },
    ]);
  });

  it("maps 3d (72h) requests to the 96h backend bucket so the full 72h window is covered", () => {
    expect(normalizeHistoryHours(72)).toBe(96);
    expect(normalizeHistoryHours(24)).toBe(24);
    expect(normalizeHistoryHours(48)).toBe(48);
    expect(normalizeHistoryHours(168)).toBe(168);
  });

  it("formats zoomed range labels cleanly for same-day and cross-day spans", () => {
    const start = new Date(2027, 0, 2, 14, 20, 0).getTime() / 1000;
    const sameDayEnd = new Date(2027, 0, 2, 15, 5, 0).getTime() / 1000;
    const nextDayEnd = new Date(2027, 0, 3, 2, 15, 0).getTime() / 1000;
    expect(formatZoomRangeLabel([start, sameDayEnd])).toBe("14:20 – 15:05");
    expect(formatZoomRangeLabel([start, nextDayEnd])).toBe("01/02 14:20 – 01/03 02:15");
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

describe("data-driven chart zoom limits", () => {
  it("computes minimum zoom span from actual sample density with a 5-minute floor", () => {
    // 1 天 120 点 ≈ 720s 间隔 -> 6 个点 = 4320s (~1.2h)
    const day120 = Array.from({ length: 120 }, (_, i) => 1_700_000_000 + i * 720);
    expect(computeMinZoomSpanSeconds(day120, [day120[0], day120[119]])).toBe(4320);

    // 高密采样 (30s 间隔) 下限不低于 5 分钟 (300s)
    const dense = Array.from({ length: 120 }, (_, i) => 1_700_000_000 + i * 30);
    expect(computeMinZoomSpanSeconds(dense, [dense[0], dense[119]])).toBe(300);
  });

  it("expands overly narrow selections to minSpan around center and stops further zoom at limit", () => {
    const full: [number, number] = [0, 86_400];
    const minSpan = 4320;
    // 拖了一个很窄的 120s 选区 -> 以中点 40000 自动撑开到 4320s
    expect(clampZoomSelection([39_940, 40_060], full, minSpan)).toEqual([37_840, 42_160]);
    // 贴着右边界拖选 -> 夹紧在 full[1] 内
    expect(clampZoomSelection([86_000, 86_200], full, minSpan)).toEqual([86_400 - minSpan, 86_400]);
    // 已处于最小精度区间时不再继续无限套娃放大
    expect(clampZoomSelection([39_000, 40_000], full, minSpan, [37_840, 42_160])).toBeNull();
  });
});

describe("createAutoAxisSize", () => {
  it("sizes y-axis tightly to measured tick text with 6px quantization and safe fallback", () => {
    const sizer = createAutoAxisSize(24, 8);
    expect(typeof sizer).toBe("function");
    if (typeof sizer !== "function") return;

    const fakePlot = {
      ctx: {
        save() {},
        restore() {},
        font: "",
        measureText: (text: string) => ({ width: text.length * 6 }),
      },
    } as Parameters<typeof sizer>[0];

    expect(sizer(fakePlot, ["", "50"], 1, 1)).toBe(24);
    expect(sizer(fakePlot, ["0%", "25%"], 1, 1)).toBe(30);
    expect(sizer(fakePlot, ["", "9.77 KB/s"], 1, 1)).toBe(66);
    expect(sizer({ ctx: null } as unknown as Parameters<typeof sizer>[0], ["9.77 KB/s"], 1, 1)).toBe(24);
  });
});
