// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_CARRIER_PING, type NodeInfo, type NodeMetrics } from "@/types/cfsm";

const mocks = vi.hoisted(() => ({
  meta: null as NodeInfo | null,
  metrics: null as NodeMetrics | null,
  isPriceVisible: true,
  layoutMode: "desktop" as "desktop" | "tablet" | "mobile",
}));

vi.mock("@/hooks/useNode", () => ({
  useNodeMeta: () => mocks.meta,
  useNodeMetrics: () => mocks.metrics,
}));

vi.mock("@/hooks/usePriceVisibility", () => ({
  usePriceVisibility: () => ({
    isPriceVisible: mocks.isPriceVisible,
    canToggle: false,
    togglePriceVisibility: vi.fn(),
    setPriceVisible: vi.fn(),
    resetPriceVisibilityOverride: vi.fn(),
  }),
}));

vi.mock("@/hooks/useIsMobileViewport", () => ({
  useDetailLayoutMode: () => mocks.layoutMode,
}));

vi.mock("@/hooks/useSideColumn", () => ({
  useSideColumn: () => null,
}));

vi.mock("@/hooks/useMetricColors", () => ({
  useOverriddenMetricColors: () => new Set<string>(),
}));

vi.mock("@/hooks/useThemeSettings", () => ({
  useThemeSettings: () => ({
    renewalReminderDays: 7,
  }),
}));

vi.mock("@/hooks/useClock", () => ({
  useHourlyClock: () => Date.parse("2027-01-01T00:00:00Z"),
}));

vi.mock("../InstanceSwitcher", () => ({
  InstanceSwitcher: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

vi.mock("@/components/ui/Flag", () => ({
  Flag: ({ region }: { region: string }) => <span data-flag={region} />,
}));

import { InstanceDetails } from "../InstanceDetails";

const BASE_META: NodeInfo = {
  uuid: "node-1",
  name: "Tokyo · DMIT Pro",
  group: "Japan",
  region: "JP",
  hidden: false,
  cpu_name: "AMD EPYC 7B13",
  cpu_cores: 2,
  arch: "amd64",
  os: "Debian GNU/Linux 12",
  kernel_version: "6.1.0-28-amd64",
  gpu_name: "",
  mem_total: 4 * 1024 ** 3,
  swap_total: 1024 ** 3,
  disk_total: 40 * 1024 ** 3,
  weight: 1,
  price: 39.9,
  billing_cycle: "year",
  auto_renewal: true,
  currency: "$",
  expired_at: "2027-05-29T00:00:00Z",
  tags: "CN2 GIA-blue;Native IP",
  public_remark: "",
  traffic_limit: 1024 ** 4,
  traffic_limit_type: "max",
  traffic_reset_day: 15,
  report_interval: 2,
  agent_version: "1.0.0",
  ipv4: "1",
  ipv6: "1",
  created_at: "",
  updated_at: "",
};

const BASE_METRICS: NodeMetrics = {
  online: true,
  cpuPct: 14.2,
  ramUsed: 1.2 * 1024 ** 3,
  ramTotal: 4 * 1024 ** 3,
  ramPct: 30,
  swapUsed: 64 * 1024 ** 2,
  swapTotal: 1024 ** 3,
  diskUsed: 14.2 * 1024 ** 3,
  diskTotal: 40 * 1024 ** 3,
  diskPct: 35.5,
  netUp: 2.5 * 1024 ** 2,
  netDown: 11.4 * 1024 ** 2,
  trafficUp: 500 * 1024 ** 3,
  trafficDown: 900 * 1024 ** 3,
  trafficUpMonthly: 128 * 1024 ** 3,
  trafficDownMonthly: 312 * 1024 ** 3,
  uptime: 42 * 86400,
  load1: 0.18,
  load5: 0.24,
  load15: 0.21,
  process: 118,
  connectionsTcp: 142,
  connectionsUdp: 18,
  gpuPct: 0,
  gpuName: "",
  diskIo: null,
  ping: EMPTY_CARRIER_PING,
  updatedAt: Date.parse("2027-01-01T09:56:12Z"),
};

describe("InstanceDetails", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mocks.meta = { ...BASE_META };
    mocks.metrics = { ...BASE_METRICS };
    mocks.isPriceVisible = true;
    mocks.layoutMode = "desktop";
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  function renderDetails() {
    act(() => {
      root.render(<InstanceDetails uuid="node-1" />);
    });
  }

  it("renders enriched network speed tiles, connections, quota reset day, header chips, and Plan & Meta card", () => {
    renderDetails();

    const text = container.textContent ?? "";
    const groups = container.querySelectorAll(".instance-info-group");
    expect(groups.length).toBe(4);
    expect(groups[0]?.classList.contains("is-plan")).toBe(true);
    expect(container.querySelector(".instance-info-groups")?.classList.contains("has-plan")).toBe(true);
    expect(container.querySelectorAll(".instance-net-tile").length).toBe(2);
    expect(text).toContain("IPv4 · IPv6");
    expect(text).toContain("CN2 GIA");
    expect(text).toContain("Native IP");
    expect(text).toContain("TCP 142 · UDP 18");
    expect(text).toContain("每月 15 日重置");
    expect(text).toContain("方案与信息");
    expect(text).toContain("$39.90/年 · 自动续费");
    expect(text).toContain("Japan");
    // Group already sits in Plan & Meta header, so header chips should not duplicate it
    const chipTexts = [...container.querySelectorAll(".instance-meta-chip")].map((el) => el.textContent);
    expect(chipTexts).toEqual(["IPv4 · IPv6", "CN2 GIA", "Native IP"]);
  });

  it("masks price when price visibility is off while preserving billing cycle", () => {
    mocks.isPriceVisible = false;
    renderDetails();

    const text = container.textContent ?? "";
    expect(text).not.toContain("39.90");
    expect(text).not.toContain("$");
    expect(text).toContain("年付 · 自动续费");
  });

  it("omits Plan & Meta card cleanly on minimal nodes and moves group to header chips", () => {
    mocks.meta = {
      ...BASE_META,
      price: null,
      billing_cycle: "",
      auto_renewal: false,
      expired_at: "",
      tags: "",
      traffic_limit: 0,
      traffic_reset_day: 0,
      ipv6: "",
    };
    renderDetails();

    const text = container.textContent ?? "";
    expect(container.querySelectorAll(".instance-info-group").length).toBe(3);
    expect(container.querySelector(".instance-info-groups")?.classList.contains("has-plan")).toBe(false);
    expect(text).toContain("不限流量");
    const chipTexts = [...container.querySelectorAll(".instance-meta-chip")].map((el) => el.textContent);
    expect(chipTexts).toEqual(["IPv4", "Japan"]);
  });

  it("keeps full-width stretch alignment on desktop .is-meter and .is-stack items in surface.css", () => {
    const css = readFileSync(path.resolve(process.cwd(), "src/styles/surface.css"), "utf8");
    const desktopStart = css.indexOf("@media (min-width: 1180px)");
    expect(desktopStart).toBeGreaterThan(-1);
    const desktopSlice = css.slice(desktopStart, desktopStart + 3000);
    expect(desktopSlice).toMatch(/\.instance-workspace\s+\.instance-info-item\.is-meter\s*\{[^}]*align-items:\s*stretch;/s);
    expect(desktopSlice).toMatch(/\.instance-workspace\s+\.instance-info-item\.is-stack\s*\{[^}]*align-items:\s*stretch;/s);
    expect(css).toMatch(/\.instance-switcher-trigger\s*\{[^}]*max-width:\s*calc\(100%\s*\+\s*12px\);/s);
  });
});
