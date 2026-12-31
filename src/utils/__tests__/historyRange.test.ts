import { describe, expect, it } from "vitest";
import { historyChartRangeSeconds } from "@/utils/historyRange";

describe("history range metadata", () => {
  it("converts the requested API range into a fixed chart range", () => {
    expect(
      historyChartRangeSeconds({ rangeStartMs: 1_000_000, rangeEndMs: 4_600_000 }),
    ).toEqual([1_000, 4_600]);
    expect(
      historyChartRangeSeconds({ rangeStartMs: 4_600_000, rangeEndMs: 1_000_000 }),
    ).toBeNull();
  });
});
