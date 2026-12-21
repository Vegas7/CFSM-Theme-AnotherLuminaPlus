import { describe, expect, it } from "vitest";
import {
  changedThemeSettings,
  LEGACY_DEFAULT_TRAFFIC_SPECTRUM_COLORS,
  normalizeThemeSettings,
  resolveThemeSettings,
  STATUS_BAR_PRESETS,
} from "@/utils/themeSettings";

describe("normalizeThemeSettings", () => {
  it("keeps mini and falls unknown saved view modes back to compact", () => {
    const settings = normalizeThemeSettings({
      desktopNodeViewMode: "retired-view",
      mobileNodeViewMode: "retired-view",
    } as never);

    expect(settings.desktopNodeViewMode).toBe("compact");
    expect(settings.mobileNodeViewMode).toBe("compact");
    expect(normalizeThemeSettings({ desktopNodeViewMode: "mini" }).desktopNodeViewMode).toBe(
      "mini",
    );
    expect(normalizeThemeSettings({ mobileNodeViewMode: "mini" }).mobileNodeViewMode).toBe("mini");
    expect(normalizeThemeSettings({ mobileNodeViewMode: "list" }).mobileNodeViewMode).toBe(
      "compact",
    );
  });

  it("defaults overview ratings on unless explicitly disabled, while asset rating defaults to false", () => {
    const defaults = normalizeThemeSettings({});
    expect(defaults.showOverviewRatings).toBe(true);
    expect(defaults.showBandwidthRating).toBe(true);
    expect(defaults.showAssetRating).toBe(false);

    expect(normalizeThemeSettings({ showOverviewRatings: false }).showOverviewRatings).toBe(false);
    expect(normalizeThemeSettings({ showAssetRating: true }).showAssetRating).toBe(true);
    expect(normalizeThemeSettings({ showBandwidthRating: false }).showBandwidthRating).toBe(false);
  });

  it("normalizes homepage multi-ping tasks while preserving an enabled draft for repair", () => {
    const untouched = normalizeThemeSettings({});
    expect(untouched.enableHomepageMultiPing).toBe(true);
    expect(untouched.homepageMultiPingTaskIds).toEqual([1, 2, 3]);
    expect(normalizeThemeSettings({ enableHomepageMultiPing: false }).enableHomepageMultiPing).toBe(
      false,
    );
    expect(
      normalizeThemeSettings({ homepageMultiPingTaskIds: [] }).homepageMultiPingTaskIds,
    ).toEqual([]);
    expect(
      normalizeThemeSettings({
        enableHomepageMultiPing: true,
        homepageMultiPingTaskIds: [3, 1],
      }).enableHomepageMultiPing,
    ).toBe(true);

    const resolved = normalizeThemeSettings({
      enableHomepageMultiPing: true,
      homepageMultiPingTaskIds: [3, 1, 3, 2, 4],
    });
    expect(resolved.enableHomepageMultiPing).toBe(true);
    expect(resolved.homepageMultiPingTaskIds).toEqual([3, 1, 2, 4]);
  });

  it("defaults home sort to weight ascending and falls back to a field's natural direction", () => {
    const base = normalizeThemeSettings({});
    expect(base.enableHomeSort).toBe(true);
    expect(base.homeSortField).toBe("default");
    expect(base.homeSortDirection).toBe("asc");

    // 指定字段但缺省方向 → 回落该字段自然方向(网速为降序)。
    expect(normalizeThemeSettings({ homeSortField: "speed" } as never).homeSortDirection).toBe("desc");
    // 非法字段回落 default。
    expect(normalizeThemeSettings({ homeSortField: "nope" } as never).homeSortField).toBe("default");
  });

  it("keeps the in-card asset entry and the floating entry as two independent switches (SAO)", () => {
    expect(normalizeThemeSettings({}).showCostSummary).toBe(true);
    expect(normalizeThemeSettings({}).showCostSummaryFloatingButton).toBe(true);
    const onlyFloating = normalizeThemeSettings({
      showCostSummary: false,
      showCostSummaryFloatingButton: true,
    } as never);
    expect(onlyFloating.showCostSummary).toBe(false);
    expect(onlyFloating.showCostSummaryFloatingButton).toBe(true);
  });

  it("clamps the renewal reminder window and treats 0 as off", () => {
    expect(normalizeThemeSettings({}).renewalReminderDays).toBe(7);
    expect(normalizeThemeSettings({ renewalReminderDays: 0 } as never).renewalReminderDays).toBe(0);
    expect(normalizeThemeSettings({ renewalReminderDays: 999 } as never).renewalReminderDays).toBe(60);
    expect(normalizeThemeSettings({ renewalReminderDays: -3 } as never).renewalReminderDays).toBe(0);
    // 写坏了回到默认，而不是 0（0 等于悄悄关掉提醒）。
    expect(normalizeThemeSettings({ renewalReminderDays: "later" } as never).renewalReminderDays).toBe(7);
  });

  it("keeps the homepage default group only when it is a non-empty string", () => {
    expect(normalizeThemeSettings({}).homeDefaultGroup).toBe("");
    expect(normalizeThemeSettings({ homeDefaultGroup: " 生产 " } as never).homeDefaultGroup).toBe("生产");
    expect(normalizeThemeSettings({ homeDefaultGroup: 12 } as never).homeDefaultGroup).toBe("");
  });

  it("puts offline nodes last unless asked otherwise", () => {
    expect(normalizeThemeSettings({}).offlineNodesFirst).toBe(false);
    expect(normalizeThemeSettings({ offlineNodesFirst: true } as never).offlineNodesFirst).toBe(true);
  });

  it("defaults showPriceForGuests to false unless explicitly enabled", () => {
    expect(normalizeThemeSettings({}).showPriceForGuests).toBe(false);
    expect(normalizeThemeSettings({ showPriceForGuests: true }).showPriceForGuests).toBe(true);
    expect(normalizeThemeSettings({ showPriceForGuests: false }).showPriceForGuests).toBe(false);
    expect(normalizeThemeSettings({ showPriceForGuests: "yes" } as never).showPriceForGuests).toBe(false);
  });

  it("parses hiddenNodes from a delimited string and dedupes", () => {
    expect(normalizeThemeSettings({}).hiddenNodes).toEqual([]);
    expect(
      normalizeThemeSettings({ hiddenNodes: "节点A, 节点A\nuuid-1；节点B" } as never).hiddenNodes,
    ).toEqual(["节点A", "uuid-1", "节点B"]);
  });

  it("normalizes and trims adminNickname cleanly", () => {
    expect(normalizeThemeSettings({}).adminNickname).toBe("");
    expect(normalizeThemeSettings({ adminNickname: "  jerry  " }).adminNickname).toBe("jerry");
  });
});

describe("overview metric card toggles", () => {
  const CARD_KEYS = [
    "showConnectionsOverview",
    "showCpuOverview",
    "showRamOverview",
    "showDiskOverview",
    "showUptimeOverview",
    "showAssetOverview",
  ] as const;

  it("shows every card when nothing is configured", () => {
    const settings = normalizeThemeSettings({});
    for (const key of CARD_KEYS) expect(settings[key]).toBe(true);
  });

  it("hides only the cards switched off", () => {
    const settings = normalizeThemeSettings({ showCpuOverview: false, showUptimeOverview: false });
    expect(settings.showCpuOverview).toBe(false);
    expect(settings.showUptimeOverview).toBe(false);
    expect(settings.showConnectionsOverview).toBe(true);
    expect(settings.showRamOverview).toBe(true);
    expect(settings.showDiskOverview).toBe(true);
    expect(settings.showAssetOverview).toBe(true);
  });
});

describe("resolveThemeSettings", () => {
  it("lays local overrides over the backend settings and the backend default appearance", () => {
    const resolved = resolveThemeSettings(
      { showHomeOverview: true, showGroupTabs: false },
      { showHomeOverview: false },
      "dark",
    );
    expect(resolved.showHomeOverview).toBe(false);
    expect(resolved.showGroupTabs).toBe(false);
    expect(resolved.defaultAppearance).toBe("dark");

    expect(resolveThemeSettings({ defaultAppearance: "light" }, {}, "dark").defaultAppearance).toBe(
      "light",
    );
    expect(resolveThemeSettings(undefined, {}, undefined)).toEqual(normalizeThemeSettings({}));
  });
});

describe("changedThemeSettings", () => {
  it("returns only the keys whose normalized value differs from the base", () => {
    const base = resolveThemeSettings({ showGroupTabs: false }, { showHomeOverview: false }, "dark");
    const next = { ...base, showRegionBar: !base.showRegionBar };
    expect(changedThemeSettings(next, base)).toEqual({ showRegionBar: next.showRegionBar });
    expect(changedThemeSettings({ ...base }, base)).toEqual({});
  });

  it("ignores key order inside objects", () => {
    const base = normalizeThemeSettings({
      costPremiums: { a: { amount: 1 }, b: { amount: 2, paidCny: 15 } },
    });
    const reordered = {
      ...base,
      costPremiums: Object.fromEntries(Object.entries(base.costPremiums).reverse()),
    };
    expect(changedThemeSettings(reordered, base)).toEqual({});
  });
});

describe("homepage ping style", () => {
  it("defaults to the sparkline curve", () => {
    expect(normalizeThemeSettings({}).homepagePingStyle).toBe("line");
  });

  it("accepts the bars style and falls unknown values back to line", () => {
    expect(normalizeThemeSettings({ homepagePingStyle: "bars" }).homepagePingStyle).toBe("bars");
    expect(normalizeThemeSettings({ homepagePingStyle: "line" }).homepagePingStyle).toBe("line");
    expect(
      normalizeThemeSettings({ homepagePingStyle: "wave" } as unknown as Parameters<typeof normalizeThemeSettings>[0])
        .homepagePingStyle,
    ).toBe("line");
  });
});

describe("Apple redesign settings migration & legacy SAO cleanup", () => {
  it("silently strips legacy matrixColorTheme and falls back deprecated matrixBootEffect to laser-scan", () => {
    const normalized = normalizeThemeSettings({
      matrixColorTheme: "eva",
      matrixBootEffect: "cyber-glitch",
    } as never);
    expect("matrixColorTheme" in normalized).toBe(false);
    expect(normalized.matrixBootEffect).toBe("laser-scan");

    const divergence = normalizeThemeSettings({
      matrixBootEffect: "divergence-flux",
    } as never);
    expect(divergence.matrixBootEffect).toBe("laser-scan");
  });

  it("auto-migrates legacy default 4-color trafficSpectrumColors to Apple solid threshold mode", () => {
    const empty = normalizeThemeSettings({});
    expect(empty.trafficSpectrumMode).toBe("apple");

    const legacySaved = normalizeThemeSettings({
      trafficSpectrumColors: { ...LEGACY_DEFAULT_TRAFFIC_SPECTRUM_COLORS },
    });
    expect(legacySaved.trafficSpectrumMode).toBe("apple");

    const customSaved = normalizeThemeSettings({
      trafficSpectrumColors: { start: "#06b6d4", mid: "#8b5cf6", high: "#f97316", end: "#ef4444" },
    });
    expect(customSaved.trafficSpectrumMode).toBe("spectrum");

    const explicitClassic = normalizeThemeSettings({
      trafficSpectrumMode: "spectrum",
      trafficSpectrumColors: { ...LEGACY_DEFAULT_TRAFFIC_SPECTRUM_COLORS },
    });
    expect(explicitClassic.trafficSpectrumMode).toBe("spectrum");
  });

  it("leads STATUS_BAR_PRESETS with the apple preset while keeping classic/icefire/marine selectable", () => {
    expect(STATUS_BAR_PRESETS[0]?.id).toBe("apple");
    expect(STATUS_BAR_PRESETS.map((p) => p.id)).toEqual(["apple", "classic", "icefire", "marine"]);
  });

  it("auto-upgrades legacy default ping latency/loss colors in apple mode without touching explicit spectrum or custom colors", () => {
    const migrated = normalizeThemeSettings({
      pingLatencyColors: {
        excellent: "#10b981",
        good: "#84cc16",
        moderate: "#eab308",
        elevated: "#f97316",
        critical: "#ef4444",
      },
      pingLossColors: { zero: "#30d158", low: "#eab308", medium: "#ff9f0a", high: "#ff453a" },
    });
    expect(migrated.pingLatencyColors.excellent).toBe("#34a86e");
    expect(migrated.pingLatencyColors.good).toBe("#5cb88a");
    expect(migrated.pingLossColors.zero).toBe("#34a86e");

    const migratedOriginalDefault = normalizeThemeSettings({
      pingLatencyColors: {
        excellent: "#10b981",
        good: "#84cc16",
        moderate: "#eab308",
        elevated: "#f59e0b",
        critical: "#ef4444",
      },
    });
    expect(migratedOriginalDefault.pingLatencyColors.excellent).toBe("#34a86e");
    expect(migratedOriginalDefault.pingLatencyColors.good).toBe("#5cb88a");

    const migratedPreviewBlueDefault = normalizeThemeSettings({
      pingLatencyColors: {
        excellent: "#2997ff",
        good: "#5ac8fa",
        moderate: "#ff9f0a",
        elevated: "#ff7b1c",
        critical: "#ff453a",
      },
      pingLossColors: { zero: "#2997ff", low: "#ff9f0a", medium: "#ff7b1c", high: "#ff453a" },
    });
    expect(migratedPreviewBlueDefault.pingLatencyColors.excellent).toBe("#34a86e");
    expect(migratedPreviewBlueDefault.pingLossColors.zero).toBe("#34a86e");
    expect(migratedPreviewBlueDefault.pingLatencyColorMode).toBe("smart");
    expect(migratedPreviewBlueDefault.pingLatencySmartCeiling).toBe(225);

    const explicitClassic = normalizeThemeSettings({
      trafficSpectrumMode: "spectrum",
      pingLatencyColors: {
        excellent: "#10b981",
        good: "#84cc16",
        moderate: "#eab308",
        elevated: "#f97316",
        critical: "#ef4444",
      },
    });
    expect(explicitClassic.pingLatencyColors.excellent).toBe("#10b981");

    const custom = normalizeThemeSettings({
      pingLatencyColors: {
        excellent: "#00aa88",
        good: "#84cc16",
        moderate: "#eab308",
        elevated: "#f97316",
        critical: "#ef4444",
      },
    });
    expect(custom.pingLatencyColors.excellent).toBe("#00aa88");
  });
});
