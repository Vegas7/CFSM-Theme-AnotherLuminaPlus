import { describe, expect, it } from "vitest";
import {
  resolvePingLossAxisRange,
  summarizePingRecords,
  withColorAlpha,
} from "@/components/instance/PingChart";
import type { PingRecord } from "@/types/cfsm";

function record(
  time: string,
  value: number,
  count: number,
  loss: number,
): PingRecord {
  return { task_id: 1, client: "node-a", time: Date.parse(time), value, count, loss };
}

describe("summarizePingRecords", () => {
  it("weights aggregate latency and loss by the represented sample counts", () => {
    const summary = summarizePingRecords([
      record("2026-01-01T00:00:00Z", 10, 10, 0),
      record("2026-01-01T00:01:00Z", 100, 2, 50),
      record("2026-01-01T00:02:00Z", -1, 5, 100),
    ]);

    expect(summary).toMatchObject({
      latest: 100,
      min: 10,
      max: 100,
      p50: 10,
      total: 17,
      lost: 6,
    });
    expect(summary.avg).toBeCloseTo(200 / 11, 8);
    expect(summary.p99).toBeCloseTo(91, 8);
    expect(summary.loss).toBeCloseTo((6 / 17) * 100, 8);
  });
});

describe("PingChart visual helpers", () => {
  it("keeps the loss axis ceiling at least 20% and scales up cleanly to 100%", () => {
    expect(resolvePingLossAxisRange(0)).toEqual([0, 20]);
    expect(resolvePingLossAxisRange(4)).toEqual([0, 20]);
    expect(resolvePingLossAxisRange(32)).toEqual([0, 40]);
    expect(resolvePingLossAxisRange(95)).toEqual([0, 100]);
  });

  it("rewrites oklch, hsl, and hex colors to soft alpha stops", () => {
    expect(withColorAlpha("oklch(0.7 0.2 120 / 0.95)", 0.34)).toBe("oklch(0.7 0.2 120 / 0.34)");
    expect(withColorAlpha("hsl(120, 50%, 60%)", 0.28)).toBe("hsla(120, 50%, 60%, 0.28)");
    expect(withColorAlpha("#2997ff", 0.5)).toBe("#2997ff80");
  });
});
