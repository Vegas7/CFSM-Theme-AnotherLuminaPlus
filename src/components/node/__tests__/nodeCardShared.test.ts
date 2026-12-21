import { describe, expect, it } from "vitest";
import type { PingOverviewBucket } from "@/types/cfsm";
import {
  formatCompactBillingCycle,
  formatCompactExpire,
  formatCompactExpireParts,
  healthBarInteractionModel,
  healthBarSlotModel,
  shortOsPillLabel,
} from "@/components/node/nodeCardShared";
import { splitRenewalPriceParts } from "@/utils/billing";
import { formatBytesParts } from "@/utils/format";

function bucket(value: number | null, loss: number | null = 0): PingOverviewBucket {
  return {
    index: 0,
    value,
    loss,
    total: value == null ? 0 : 1,
    lost: 0,
    startAt: null,
    endAt: null,
  };
}

describe("healthBarSlotModel", () => {
  it("scales latency bucket heights dynamically and supports both Option D relative colors and absolute threshold colors", () => {
    const values = [0, 20, 55, 88.5, 151, 400];
    const relativeSlots = values.map((value) => healthBarSlotModel(bucket(value), "latency"));
    const absoluteSlots = values.map((value) =>
      healthBarSlotModel(bucket(value), "latency", { absoluteColor: true }),
    );

    expect(relativeSlots.every((slot) => slot.active)).toBe(true);
    // 延迟越高，波形柱高度严格递增（直到封顶）
    expect(relativeSlots[0]!.heightFraction).toBeLessThan(relativeSlots[2]!.heightFraction);
    expect(relativeSlots[2]!.heightFraction).toBeLessThan(relativeSlots[3]!.heightFraction);
    expect(relativeSlots[3]!.heightFraction).toBeLessThan(relativeSlots[4]!.heightFraction);
    expect(relativeSlots[4]!.heightFraction).toBeLessThan(relativeSlots[5]!.heightFraction);
    expect(relativeSlots.map((slot) => slot.color)).toEqual([
      "#34a86e",
      "#34a86e",
      "#34a86e",
      "#34a86e",
      "#34a86e",
      "#ff453a",
    ]);
    expect(absoluteSlots.map((slot) => slot.color)).toEqual([
      "var(--latency-excellent)",
      "var(--latency-excellent)",
      "var(--latency-excellent)",
      "var(--latency-good)",
      "var(--latency-moderate)",
      "var(--latency-critical)",
    ]);
  });

  it("renders missing latency as a short neutral gap", () => {
    expect(healthBarSlotModel(bucket(null, null), "latency")).toMatchObject({
      active: false,
      heightFraction: 0.2,
      color: "var(--progress-bg)",
    });
  });

  it("keeps zero loss calm and lifts packet-loss spikes sharply", () => {
    const zeroLoss = healthBarSlotModel(bucket(20, 0), "loss");
    const spikeLoss = healthBarSlotModel(bucket(20, 12.5), "loss");
    expect(zeroLoss).toMatchObject({ active: true, heightFraction: 0.26 });
    expect(spikeLoss.active).toBe(true);
    expect(spikeLoss.heightFraction).toBeGreaterThan(0.9);
  });

  it("keeps steady overseas nodes calm soft emerald while flagging relative spikes (Option D)", () => {
    const steadyOverseas = healthBarSlotModel(bucket(148), "latency", {
      baselineLatencyMs: 148,
    });
    const mildSpike = healthBarSlotModel(bucket(138), "latency", {
      baselineLatencyMs: 48,
    });
    const severeSpike = healthBarSlotModel(bucket(215), "latency", {
      baselineLatencyMs: 48,
    });

    expect(steadyOverseas.color).toBe("#34a86e");
    expect(mildSpike.color).toBe("#ff9f0a");
    expect(severeSpike.color).toBe("#ff453a");
    expect(severeSpike.alpha).toBeGreaterThan(steadyOverseas.alpha);
  });

  it("uses the shared hover lift and sibling fade for canvas renderers", () => {
    const slot = healthBarSlotModel(bucket(55), "latency");
    const hovered = healthBarInteractionModel(slot, true, 1);

    expect(hovered.alpha).toBe(1);
    expect(hovered.heightFraction).toBeGreaterThan(slot.heightFraction);
    expect(hovered.heightFraction).toBeLessThanOrEqual(1);
    expect(healthBarInteractionModel(slot, false, 1).alpha).toBeCloseTo(slot.alpha * 0.54);
    expect(healthBarInteractionModel(slot, true, 0)).toMatchObject({
      heightFraction: slot.heightFraction,
      alpha: slot.alpha,
    });
  });
});

describe("formatCompactExpire", () => {
  it("shows 永久 when no expiry date is set", () => {
    // 之前显示 "余 --",看不出是"没填"还是"算不出来"。
    expect(formatCompactExpire({ value: "—", unit: "" })).toBe("永久");
  });

  it("keeps the remaining-days form otherwise", () => {
    expect(formatCompactExpire({ value: "12", unit: "天" })).toBe("余 12天");
    expect(formatCompactExpire({ value: "长期", unit: "" })).toBe("长期");
  });

  it("splits expire, byte total, and renewal price into value + muted unit parts", () => {
    expect(formatCompactExpireParts({ value: "27", unit: "天" })).toEqual({
      prefix: "余 ",
      value: "27",
      unit: "天",
    });
    expect(formatCompactExpireParts({ value: "—", unit: "" })).toEqual({ value: "永久" });
    expect(formatBytesParts(60.9 * 1024 * 1024 * 1024)).toEqual({ value: "60.9", unit: "GB" });
    expect(splitRenewalPriceParts("$4.49/mo")).toEqual({ value: "$4.49", unit: "/mo" });
    expect(splitRenewalPriceParts("免费")).toEqual({ value: "免费" });
  });
});

describe("formatCompactBillingCycle", () => {
  it("formats standard cycles correctly", () => {
    expect(formatCompactBillingCycle("month")).toBe("月付");
    expect(formatCompactBillingCycle(30)).toBe("月付");
    expect(formatCompactBillingCycle("quarter")).toBe("季付");
    expect(formatCompactBillingCycle(90)).toBe("季付");
    expect(formatCompactBillingCycle("half_year")).toBe("半年付");
    expect(formatCompactBillingCycle(180)).toBe("半年付");
    expect(formatCompactBillingCycle("year")).toBe("年付");
    expect(formatCompactBillingCycle(365)).toBe("年付");
    expect(formatCompactBillingCycle("two_years")).toBe("2年付");
    expect(formatCompactBillingCycle("三年付")).toBe("3年付");
    expect(formatCompactBillingCycle("three_years")).toBe("3年付");
    expect(formatCompactBillingCycle("four_years")).toBe("4年付");
    expect(formatCompactBillingCycle("five_years")).toBe("5年付");
    expect(formatCompactBillingCycle(1095)).toBe("3年付");
    expect(formatCompactBillingCycle("lifetime")).toBe("永久");
    expect(formatCompactBillingCycle(-1)).toBe("永久");
  });

  it("handles free price sentinel", () => {
    expect(formatCompactBillingCycle("year", -1)).toBe("免费");
  });

  it("falls back to 年付 for invalid or empty cycle values", () => {
    expect(formatCompactBillingCycle("")).toBe("年付");
    expect(formatCompactBillingCycle(null)).toBe("年付");
    expect(formatCompactBillingCycle(undefined)).toBe("年付");
  });
});

describe("shortOsPillLabel", () => {
  it("keeps concise distro names and strips redundant trailing Linux suffix", () => {
    expect(shortOsPillLabel("Debian")).toBe("Debian");
    expect(shortOsPillLabel("Ubuntu")).toBe("Ubuntu");
    expect(shortOsPillLabel("Alpine Linux")).toBe("Alpine");
    expect(shortOsPillLabel("Arch Linux")).toBe("Arch");
    expect(shortOsPillLabel("Linux")).toBe("Linux");
    expect(shortOsPillLabel("Unknown")).toBe("");
    expect(shortOsPillLabel("  ")).toBe("");
  });
});
