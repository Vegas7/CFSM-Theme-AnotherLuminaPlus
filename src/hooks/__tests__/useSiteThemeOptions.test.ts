// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { buildSiteThemeOptions } from "@/hooks/useSiteThemeOptions";
import { EMPTY_PING_LINE_OVERRIDES_BY_NODE } from "@/utils/pingLineOverrides";

const base = {
  siteSettings: undefined,
  preferredAppearance: undefined,
  localSettings: {},
  localLineOverrides: EMPTY_PING_LINE_OVERRIDES_BY_NODE,
};

describe("buildSiteThemeOptions", () => {
  it("keeps the backend's default appearance when no theme setting names one", () => {
    // 取色器的「保存到后端」曾把「跟随系统」写进站点配置，后台设的深色对所有访客失效。
    expect(buildSiteThemeOptions({ ...base, preferredAppearance: "dark" }).defaultAppearance).toBe(
      "dark",
    );
    expect(
      buildSiteThemeOptions({
        ...base,
        preferredAppearance: "dark",
        localSettings: { defaultAppearance: "light" },
      }).defaultAppearance,
    ).toBe("light");
  });

  it("carries the line switches made on cards", () => {
    const snapshot = buildSiteThemeOptions({
      ...base,
      localLineOverrides: { "node-a": { "0": 5 } },
    });

    expect(snapshot.homepagePingLineOverrides).toEqual({ "node-a": { "0": 5 } });
  });

  it("layers site, local and draft settings, with colours merged one by one", () => {
    const snapshot = buildSiteThemeOptions({
      ...base,
      siteSettings: { desktopNodeViewMode: "list", metricColors: { cpu: "#111111", disk: "#222222" } },
      localSettings: { desktopNodeViewMode: "compact", metricColors: { cpu: "#333333" } },
      draftSettings: { desktopNodeViewMode: "large" },
    });

    expect(snapshot.desktopNodeViewMode).toBe("large");
    expect(snapshot.metricColors).toEqual({ cpu: "#333333", disk: "#222222" });
  });

  it("omits legacy trafficSpectrumColors in default apple mode, but keeps it in spectrum mode", () => {
    const appleSnapshot = buildSiteThemeOptions({
      ...base,
      siteSettings: {
        trafficSpectrumColors: { start: "#10b981", mid: "#eab308", high: "#f97316", end: "#ef4444" },
      },
    });
    expect(appleSnapshot.trafficSpectrumMode).toBe("apple");
    expect("trafficSpectrumColors" in appleSnapshot).toBe(false);

    const spectrumSnapshot = buildSiteThemeOptions({
      ...base,
      draftSettings: {
        trafficSpectrumMode: "spectrum",
        trafficSpectrumColors: { start: "#06b6d4", mid: "#8b5cf6", high: "#f97316", end: "#ef4444" },
      },
    });
    expect(spectrumSnapshot.trafficSpectrumMode).toBe("spectrum");
    expect(spectrumSnapshot.trafficSpectrumColors).toEqual({
      start: "#06b6d4",
      mid: "#8b5cf6",
      high: "#f97316",
      end: "#ef4444",
    });
  });
});
