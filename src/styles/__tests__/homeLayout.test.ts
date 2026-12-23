import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const tokensCss = readFileSync(new URL("../tokens.css", import.meta.url), "utf8");
const indexCss = readFileSync(new URL("../index.css", import.meta.url), "utf8");
const homeCss = readFileSync(new URL("../home.css", import.meta.url), "utf8");
const homeSkeletonSource = readFileSync(
  new URL("../../components/shell/HomeSkeleton.tsx", import.meta.url),
  "utf8",
);
const canvasStripSource = readFileSync(
  new URL("../../components/node/CanvasStrip.tsx", import.meta.url),
  "utf8",
);
const surfaceCss = readFileSync(new URL("../surface.css", import.meta.url), "utf8");
const siteFooterCss = readFileSync(new URL("../site-footer.css", import.meta.url), "utf8");
const nodeCardCss = readFileSync(new URL("../node-card.css", import.meta.url), "utf8");
const compactNodeCss = readFileSync(new URL("../compact-node-card.css", import.meta.url), "utf8");
const nodeListCss = readFileSync(new URL("../node-list.css", import.meta.url), "utf8");
const miniNodeCss = readFileSync(new URL("../mini-node-card.css", import.meta.url), "utf8");
const nodeCardSource = readFileSync(new URL("../../components/node/NodeCard.tsx", import.meta.url), "utf8");
const compactCardSource = readFileSync(new URL("../../components/node/CompactNodeCard.tsx", import.meta.url), "utf8");
const costSummaryCss = readFileSync(new URL("../cost-summary.css", import.meta.url), "utf8");
const themeManageSource = readFileSync(new URL("../../pages/ThemeManage.tsx", import.meta.url), "utf8");
const homeSource = readFileSync(new URL("../../pages/Home.tsx", import.meta.url), "utf8");
const controlsSource = readFileSync(
  new URL("../../components/shell/FloatingControls.tsx", import.meta.url),
  "utf8",
);
const miniSource = readFileSync(
  new URL("../../components/node/MiniNodeCard.tsx", import.meta.url),
  "utf8",
);
const detailClickSource = readFileSync(
  new URL("../../components/node/useNodeDetailClick.ts", import.meta.url),
  "utf8",
);
const nodeGridSource = readFileSync(
  new URL("../../components/node/NodeGrid.tsx", import.meta.url),
  "utf8",
);
const appShellSource = readFileSync(
  new URL("../../components/shell/AppShell.tsx", import.meta.url),
  "utf8",
);
const routerSource = readFileSync(new URL("../../router.tsx", import.meta.url), "utf8");
const instanceSource = readFileSync(new URL("../../pages/Instance.tsx", import.meta.url), "utf8");

describe("home responsive layout contracts", () => {
  it("uses an explicit expanded state through tablet widths without :has()", () => {
    expect(homeCss).not.toContain(":has(");
    expect(homeCss).toMatch(/@media \(max-width: 1023px\)[\s\S]*\.home-dashboard\.is-controls-expanded \.home-brand/);
    expect(homeSource).toContain("onExpandedChange={setControlsExpanded}");
  });

  it("keeps both horizontal edges inside viewport safe areas", () => {
    expect(surfaceCss).toContain("env(safe-area-inset-left, 0px)");
    expect(surfaceCss).toContain("env(safe-area-inset-right, 0px)");
    expect(surfaceCss).toMatch(/padding-left:\s*max\(var\(--app-gutter\)/);
    expect(surfaceCss).toMatch(/padding-right:\s*max\(var\(--app-gutter\)/);
  });

  it("sizes mini columns from the grid's own width: 260px floor, at most 5 columns", () => {
    const rule = homeCss.match(/\.node-grid-mini \{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toContain("auto-fill");
    expect(rule).toContain("max(var(--mini-card-min-width, 260px), calc((100% - 4rem) / 5))");
    // 只此一处：不再按视口断点改列数（断点没算面板内边距，会把卡片挤出面板）。
    expect(homeCss.match(/\.node-grid-mini \{/g)).toHaveLength(1);
  });

  it("resets child panels on collapse and keeps home-only routing out of controls", () => {
    expect(controlsSource).toContain("if (nextCollapsed) setColorsOpen(false)");
    expect(controlsSource).not.toContain("useLocation");
    expect(controlsSource).not.toContain("useSearchParams");
    expect(controlsSource).not.toContain("usePublicConfig");
  });

  it("keeps mini cards observer-free and URL-encodes their detail route", () => {
    expect(miniSource).not.toMatch(
      /from\s+["']\.\/(?:MetricBar|LatencyBars|QualityBars|CanvasStrip)["']/,
    );
    expect(miniSource).not.toContain("<canvas");
    // 详情路由统一由 nodeDetailPath 生成（几种卡片共用），编码在那里做。
    expect(miniSource).toContain("nodeDetailPath(node.uuid)");
    expect(detailClickSource).toContain("encodeURIComponent(uuid)");
  });

  it("does not render zero-value overview cards before the node store is hydrated", () => {
    expect(nodeGridSource).toContain("hydrated: storeHydrated");
    expect(nodeGridSource).toContain("!themeSettings.isReady || !storeHydrated");
    expect(nodeGridSource.indexOf("!themeSettings.isReady || !storeHydrated")).toBeLessThan(
      nodeGridSource.indexOf("const homeHeader"),
    );
    const loadingBranch = nodeGridSource.slice(
      nodeGridSource.indexOf("!themeSettings.isReady || !storeHydrated"),
      nodeGridSource.indexOf("const homeHeader"),
    );
    expect(loadingBranch).not.toContain("<HomeBrand");
    expect(loadingBranch).not.toContain("<Spinner");
    expect(homeSource).toContain("const homeReady = themeSettings.isReady && storeHydrated");
    expect(homeSource).toContain("{homeReady && <FloatingControls");
  });

  it("keeps the header brand a link home in every page", () => {
    expect(appShellSource).toMatch(/<Link[\s\S]{0,120}to="\/"[\s\S]{0,120}mao-nav-brand-left/);
    expect(appShellSource).toContain("<SiteLogo />");
    expect(appShellSource).toContain("pendingHomeScrollRef");
    expect(appShellSource).toContain("window.scrollTo({ top: 0");
    expect(appShellSource).toContain("prefers-reduced-motion: reduce");
    expect(homeCss).toContain(".mao-nav-brand-left:hover");
  });

  it("keeps access and initial home hydration behind one shell-owned spinner", () => {
    expect(appShellSource).toContain("useNodeStoreStatus(canHydrateHome)");
    expect(appShellSource).toContain("isCheckingAccess || isCheckingHomeData");
    expect(appShellSource).toContain("isCheckingShell ?");
    expect(routerSource).toContain('import { Home } from "@/pages/Home"');
    expect(routerSource).not.toMatch(/const Home\s*=\s*lazy/);
    expect(routerSource).toContain("element: <Home />");
  });

  it("applies Spec A frosted LocalNav, 30px borderless controls, intact Duo side column, and borderless Apple footer", () => {
    expect(homeCss).toMatch(/\.mao-top-nav-bar\s*\{[\s\S]*backdrop-filter:[\s\S]*var\(--nav-bg\)|\.mao-top-nav-bar\s*\{[\s\S]*var\(--nav-bg\)[\s\S]*backdrop-filter:/);
    expect(surfaceCss).not.toContain(".floating-controls-appearance");
    expect(surfaceCss).toContain("--lg-fill:");
    expect(surfaceCss).toContain("--lg-blur:");
    expect(surfaceCss).toContain("height: 48px;");
    expect(surfaceCss).toMatch(/\.floating-controls-actions \.control-button svg,\s*\.floating-controls-trigger svg\s*\{[^}]*width:\s*16px;\s*height:\s*16px;/);
    expect(siteFooterCss).toMatch(/\.home-footer-capsule\s*\{[\s\S]*border:\s*0;/);
    expect(siteFooterCss).toMatch(/\.home-site-footer\s*\{[\s\S]*margin-top:\s*auto;/);
    expect(siteFooterCss).not.toContain("home-footer-capsule::before");
  });

  it("removes legacy anime palettes and enforces borderless container-query stat cards with overflow protection", () => {
    expect(homeCss).not.toContain('data-palette="eva"');
    expect(homeCss).not.toContain('data-palette="cyberpunk"');
    expect(homeCss).not.toContain('data-palette="divergence"');
    expect(homeCss).not.toContain("cyber-glitch");
    expect(homeCss).not.toContain("divergence-flux");
    expect(homeCss).toMatch(/\.mao-stat-card\s*\{[^}]*container-type:\s*inline-size/);
    expect(homeCss).toMatch(/\.mao-stat-card\s*\{[^}]*border:\s*0/);
    expect(homeCss).toMatch(/\.mao-stat-card\s*\{[^}]*overflow:\s*hidden/);
    expect(homeCss).toMatch(/\.mao-stat-card\.is-popover-open\s*\{[^}]*overflow:\s*visible/);
    expect(homeCss).toMatch(/\.dia-text-reveal-container\s*\{[^}]*max-width:\s*100%/);
  });

  it("enforces borderless Apple styling and Tier 1 threshold coloring across all node views", () => {
    expect(nodeCardCss).toMatch(/\.server-card,\s*\.compact-node-card,\s*\.mini-node-card\s*\{[^}]*border:\s*0/);
    expect(nodeCardCss).toMatch(/\.server-card,\s*\.compact-node-card,\s*\.mini-node-card\s*\{[^}]*border-radius:\s*18px/);
    expect(nodeCardCss).toMatch(/\.ip-stack-badge\s*\{[^}]*border:\s*0/);
    expect(nodeListCss).toMatch(/\.node-list\s*\{[^}]*border:\s*0/);
    expect(miniNodeCss).toMatch(/\.mini-node-price-tag\s*\{[^}]*border:\s*0/);
    expect(nodeCardSource).toContain("resolveMetricPaint");
    expect(nodeCardSource).toContain("resolveTrafficQuotaColor");
    expect(compactCardSource).toContain("resolveMetricPaint");
    expect(compactCardSource).toContain("resolveTrafficQuotaColor");
  });

  it("applies borderless Apple styling to subpages and removes legacy SAO settings UI", () => {
    expect(surfaceCss).toMatch(/\.instance-panel\s*\{[^}]*border:\s*0/);
    expect(costSummaryCss).toMatch(/\.assets-hero\s*\{[^}]*border:\s*0/);
    expect(costSummaryCss).not.toContain(".assets-hero-mark");
    expect(themeManageSource).not.toContain("matrixColorTheme");
    expect(themeManageSource).not.toContain("cyber-glitch");
    expect(themeManageSource).not.toContain("divergence-flux");
    expect(themeManageSource).not.toContain("darkDepth");
  });

  it("defines --accent-tint, constrains DiaTextReveal wrapper, and removes stale CSS vars & fallbacks", () => {
    expect(tokensCss.match(/--accent-tint:/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(nodeGridSource).toContain("inline-flex items-center gap-1.5 min-w-0 max-w-full");
    expect(homeSkeletonSource).not.toContain("bg-(--bg-card)");
    expect(homeSkeletonSource).not.toContain("border-(--border-subtle)");
    expect(homeCss).not.toContain("var(--bg-card)");
    expect(homeCss).not.toContain("var(--theme-accent");
    expect(canvasStripSource).toContain('"--progress-cpu": "#2b7de9"');
    expect(canvasStripSource).toContain('"--progress-cpu": "#539bf5"');
    expect(canvasStripSource).toContain('"--progress-load": "#b975f0"');
    expect(canvasStripSource).not.toContain('"--progress-cpu": "#3b82f6"');
  });

  it("extends top nav fill across the root scrollbar gutter and toggles Light/Dark directly", () => {
    expect(indexCss).toContain(":root::-webkit-scrollbar-track");
    expect(indexCss).toContain("var(--nav-bg)");
    expect(controlsSource).not.toContain("跟随系统");
    expect(controlsSource).not.toContain("Monitor");
  });

  it("applies Flat 4+1+2 fusion: 6-color overview icons, iOS 4-color data bars, muted card icons, and micro-eyebrow traffic distinction", () => {
    const overviewChartSource = readFileSync(
      new URL("../../components/node/OverviewTrafficChart.tsx", import.meta.url),
      "utf8",
    );
    expect(homeCss).toMatch(/\.mao-stat-card\[data-metric="connections"\] \.mao-stat-icon-hud\s*\{[^}]*color:\s*var\(--progress-load\)/);
    expect(homeCss).toMatch(/\.mao-stat-card\[data-metric="asset"\] \.mao-stat-icon-hud\s*\{[^}]*color:\s*var\(--metric-asset\)/);
    expect(overviewChartSource).toContain('color={isDark ? "#6e6cf0" : "#5856d6"}');
    expect(compactNodeCss).toMatch(/\.compact-node-info-row-label\s*\{[^}]*color:\s*var\(--text-secondary\)/);
    expect(compactNodeCss).toMatch(/\.compact-node-info-row-label svg\s*\{[^}]*var\(--text-tertiary\)/);
    expect(compactNodeCss).toContain(".compact-node-uptime-pill");
    expect(compactNodeCss).toContain(".compact-node-info-eyebrow");
    expect(compactNodeCss).toMatch(/\.compact-node-traffic-used\s*\{[^}]*color:\s*var\(--text-primary\)/);
    expect(compactCardSource).toContain("speedRateValueColor");
    expect(compactCardSource).toContain("ArrowUpFromLine");
    expect(compactCardSource).toContain("ArrowDownToLine");
    expect(compactCardSource).not.toContain('color="var(--status-success)"');
    expect(nodeCardSource).toContain("speedRateValueColor");
    expect(miniSource).toContain("speedRateValueColor");
    expect(miniNodeCss).toMatch(/\.mini-metric-label svg\s*\{[^}]*var\(--mini-metric-color/);
    expect(miniNodeCss).toMatch(/\.mini-node-price-tag svg\s*\{[^}]*var\(--text-tertiary\)/);
    expect(nodeCardCss).toMatch(/\.dstatus-price-chip svg\s*\{[^}]*var\(--text-tertiary\)/);
  });

  it("styles .instance-page-back as a borderless Apple pill and applies soft emerald heartbeat tokens", () => {
    expect(surfaceCss).toMatch(/\.instance-page-back\s*\{[^}]*border-radius:\s*980px/);
    expect(surfaceCss).toMatch(/\.instance-page-back\s*\{[^}]*background:\s*var\(--surface-a\)/);
    expect(tokensCss).toContain("--status-success: #28965f;");
    expect(tokensCss).toContain("--status-success: #34a86e;");
    expect(tokensCss).toContain("--latency-good: #46aa78;");
    expect(tokensCss).toContain("--latency-good: #5cb88a;");
    expect(compactCardSource).toContain("latencyColors: pingLatencyColors");
    expect(miniSource).toContain("latencyColors: pingLatencyColors");
  });

  it("applies full-site Apple UI polish: smooth 5px pill bars, Apple glass blur(20px), HIG charts, Inset Grouped settings, and Assets breakdown", () => {
    const chartSharedSource = readFileSync(
      new URL("../../components/instance/chartShared.ts", import.meta.url),
      "utf8",
    );
    const assetsSource = readFileSync(
      new URL("../../pages/Assets.tsx", import.meta.url),
      "utf8",
    );
    expect(compactNodeCss).toMatch(/\.compact-node-gauge-track\s*\{[^}]*height:\s*5px/);
    expect(compactNodeCss).not.toContain("repeating-linear-gradient");
    expect(miniNodeCss).toMatch(/\.mini-metric-track\s*\{[^}]*height:\s*5px/);
    expect(nodeCardCss).toContain(".is-detail-clickable");
    expect(nodeCardCss).not.toContain(".node-card-hover-chevron");
    expect(homeCss).toContain("saturate(180%) blur(20px)");
    expect(costSummaryCss).toContain("saturate(180%) blur(20px)");
    expect(homeCss).toMatch(/\.mao-node-block\.is-online\s*\{[^}]*background:\s*var\(--status-success\)/);
    expect(chartSharedSource).toContain("getChartPalette");
    expect(chartSharedSource).toContain("Math.round((index * 360) / total)");
    expect(surfaceCss).toContain(".setting-inset-group");
    expect(surfaceCss).toContain(".apple-switch-track");
    expect(themeManageSource).toContain("AppleSwitch");
    expect(themeManageSource).toContain("pingLatencyColorMode");
    expect(assetsSource).toContain("assets-cost-breakdown");
    expect(costSummaryCss).toMatch(/\.assets-table\s*\{[^}]*border-collapse:\s*separate/);
  });

  it("applies compositor-only Apple Crisp Lift enter/return transitions respecting reduced motion", () => {
    const pageBackSource = readFileSync(
      new URL("../../components/shell/PageBack.tsx", import.meta.url),
      "utf8",
    );
    expect(surfaceCss).toContain("@keyframes apple-crisp-lift-in");
    expect(surfaceCss).toContain("@keyframes apple-crisp-lift-return");
    expect(surfaceCss).toContain("@keyframes apple-crisp-lift-return-slide");
    expect(surfaceCss).toContain(".instance-page-enter");
    expect(surfaceCss).toContain(".page-return-enter > .mao-dashboard-hero");
    expect(surfaceCss).toContain(".page-return-enter > .mao-cluster-card");
    expect(surfaceCss).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*\.instance-page-enter[\s\S]*\.page-return-enter > \*/);
    expect(instanceSource).toContain("instance-page-enter");
    expect(homeSource).toContain("page-return-enter");
    expect(controlsSource).toContain("markHomeReturnTransition");
    expect(pageBackSource).toContain("markHomeReturnTransition");
  });

  it("uses Option 1 Apple Developer compact cluster header with inline group/sort controls and flat hairline region pills", () => {
    expect(nodeGridSource).not.toContain("mao-section-top-row");
    expect(homeCss).toMatch(/\.mao-section-header\s*\{[^}]*align-items:\s*flex-end/);
    expect(homeCss).toMatch(/\.mao-section-header \+ \.home-region-bar[\s\S]*border-top:\s*1px solid var\(--hairline\)/);
    expect(homeCss).toMatch(/\.home-region-chip\[data-active="true"\]\s*\{[^}]*background:\s*var\(--accent-500\)/);
    expect(homeCss).not.toMatch(/\.home-region-chip-count\s*\{[^}]*border-radius:/);
    expect(homeCss).toContain("aurora-text-flow var(--aurora-speed, 8s) ease-in-out infinite;");
    expect(homeCss).toContain("@keyframes node-card-leave");
    expect(homeCss).toContain(".node-flip-item.is-flip-leaving");
    expect(homeCss).toContain(".node-list-row.is-flip-leaving");
    expect(nodeGridSource).toContain("useFlipGrid");
    expect(nodeGridSource).toContain("data-flip-id={uuid}");
  });

  it("preloads Instance chunk, keeps realtime store alive across detail transitions, and prefetches history on click commit", () => {
    expect(nodeGridSource).toContain("preloadInstancePage");
    expect(routerSource).toContain("getLoadedInstancePage");
    expect(routerSource).toContain("loadInstancePage");
    expect(appShellSource).toContain("useRetainNodeStore(canKeepRealtimeStore)");
    expect(detailClickSource).toContain("preloadInstancePage");
    expect(detailClickSource).toContain("prefetchInstanceHistory");
    expect(appShellSource).toContain("saveHomeScrollY");
    expect(appShellSource).toContain("consumeHomeScrollY");
    expect(instanceSource).not.toContain("alignCharts");
  });

  it("uses smooth dot-free bandwidth curves, Option C 22px OS pills, and Apple HIG elevated nested surfaces with hover lift", () => {
    const overviewChartSource = readFileSync(
      new URL("../../components/node/OverviewTrafficChart.tsx", import.meta.url),
      "utf8",
    );
    expect(overviewChartSource).toContain("traceMonotoneCurve");
    expect(overviewChartSource).toContain("ctx.bezierCurveTo(");
    expect(overviewChartSource).toContain("[draw, hoverActive]");
    expect(overviewChartSource).not.toContain("points.forEach((p, idx) =>");
    expect(surfaceCss).toMatch(/\.instance-uplot-wrap \.u-cursor-pt\s*\{[^}]*box-shadow:\s*0 0 0 2px var\(--surface-a\)/);

    expect(compactCardSource).toContain("compact-node-os-pill");
    expect(compactNodeCss).toMatch(/\.compact-node-os-pill\s*\{[^}]*height:\s*22px/);
    expect(compactNodeCss).toMatch(/\.compact-node-os-pill\s*\{[^}]*border-radius:\s*999px/);
    expect(compactNodeCss).not.toContain(".compact-node-detail-link");
    expect(nodeCardSource).toContain("server-card-os-pill");
    expect(nodeCardCss).toMatch(/\.server-card-os-pill\s*\{[^}]*height:\s*22px/);
    expect(nodeCardCss).not.toContain(".server-card-detail-link");
    expect(miniNodeCss).toMatch(/\.mini-node-os\s*\{[^}]*border-radius:\s*999px/);
    expect(miniNodeCss).not.toContain(".mini-node-os:hover");

    expect(tokensCss).toContain("--surface-nested: #ffffff;");
    expect(tokensCss).toContain("--surface-nested: #1e1e21;");
    expect(tokensCss).toContain("--surface-nested-hover: #26262a;");
    expect(tokensCss).toContain("--hover-bg: #1c1c1f;");
    expect(compactNodeCss).toMatch(/\.compact-node-vitals\s*\{[^}]*background:\s*var\(--surface-nested\)/);
    expect(compactNodeCss).toMatch(/\.compact-node-info-strip\s*\{[^}]*background:\s*var\(--surface-nested\)/);
    expect(compactNodeCss).toContain(".compact-node-card:hover .compact-node-vitals");
    expect(miniNodeCss).toMatch(/\.mini-node-vitals\s*\{[^}]*background:\s*var\(--surface-nested\)/);
    expect(miniNodeCss).toContain(".mini-node-card:hover .mini-node-vitals");
    expect(homeCss).toMatch(/\.mao-realtime-chart-card\s*\{[^}]*background:\s*var\(--surface-nested\)/);
    expect(homeCss).not.toContain("background: #141416;");
  });

  it("unifies translucent frosted tooltips, removes bandwidth vertical highlight bar, and syncs Large/Mini/List view styles", () => {
    const overviewChartSource = readFileSync(
      new URL("../../components/node/OverviewTrafficChart.tsx", import.meta.url),
      "utf8",
    );
    const nodeListSource = readFileSync(
      new URL("../../components/node/NodeListView.tsx", import.meta.url),
      "utf8",
    );
    expect(tokensCss).toContain("--tooltip-glass-bg: rgba(246, 246, 249, 0.72);");
    expect(tokensCss).toContain("--tooltip-glass-bg: rgba(48, 48, 54, 0.62);");
    expect(surfaceCss).toMatch(/\.instance-chart-tooltip\s*\{[^}]*border:\s*0;[\s\S]*background:\s*var\(--tooltip-glass-bg\)/);
    expect(homeCss).toMatch(/\.mao-chart-tooltip\s*\{[^}]*border:\s*0;[\s\S]*background:\s*var\(--tooltip-glass-bg\)/);
    expect(compactNodeCss).toMatch(/\.node-health-hover-tooltip\s*\{[^}]*border:\s*0;[\s\S]*background:\s*var\(--tooltip-glass-bg\)/);
    expect(compactNodeCss).not.toContain(".node-health-hover-tooltip::after");
    expect(overviewChartSource).not.toContain("const barWidth = 18");

    expect(nodeCardSource).toContain("ArrowUpFromLine");
    expect(nodeCardSource).toContain("TrafficStat");
    expect(nodeCardSource).toContain("server-card-uptime-pill");
    expect(nodeCardSource).not.toContain("GlobeArrow");
    expect(nodeCardCss).toMatch(/\.server-metric-grid\s*\{[^}]*background:\s*var\(--surface-nested\)/);
    expect(nodeCardCss).toMatch(/\.server-traffic-section\s*\{[^}]*background:\s*var\(--surface-nested\)/);
    expect(nodeCardCss).toMatch(/\.metric-track-canvas\s*\{[^}]*height:\s*5px/);

    expect(miniSource).toContain("ArrowUpFromLine");
    expect(miniSource).toContain("mini-node-uptime-pill");
    expect(miniNodeCss).toMatch(/\.mini-node-flow\s*\{[^}]*background:\s*var\(--surface-nested\)/);

    expect(nodeListSource).toContain("ArrowUpFromLine");
    expect(nodeListSource).toContain("node-list-os-pill");
    expect(nodeListSource).toContain("node-list-uptime-pill");
    expect(nodeListCss).toMatch(/\.node-list-gauge-track\s*\{[^}]*height:\s*5px/);
    expect(nodeListCss).toMatch(/\.node-list-line-icon\s*\{[^}]*color:\s*var\(--text-tertiary\)/);
  });

  it("unifies all three chart hover guide lines to a 1px 3px/3px vertical dashed line", () => {
    const overviewChartSource = readFileSync(
      new URL("../../components/node/OverviewTrafficChart.tsx", import.meta.url),
      "utf8",
    );
    expect(tokensCss).toContain("--chart-guide-color: rgba(0, 0, 0, 0.22);");
    expect(tokensCss).toContain("--chart-guide-color: rgba(255, 255, 255, 0.28);");
    expect(overviewChartSource).toContain('getPropertyValue("--chart-guide-color")');
    expect(overviewChartSource).toContain("ctx.setLineDash([3, 3])");
    expect(nodeCardCss).toMatch(
      /\.ping-sparkline-guide\s*\{[^}]*stroke:\s*var\(--chart-guide-color\);[\s\S]*stroke-dasharray:\s*3 3;/,
    );
    expect(surfaceCss).toMatch(
      /\.instance-uplot-wrap \.u-hz \.u-cursor-x\s*\{[^}]*width:\s*1px;[\s\S]*var\(--chart-guide-color\)\s*0 3px,[\s\S]*transparent 3px 6px/,
    );
    expect(surfaceCss).toMatch(/\.instance-uplot-wrap \.u-hz \.u-cursor-y\s*\{[^}]*display:\s*none;/);
    expect(overviewChartSource).toContain("IntersectionObserver");
    expect(overviewChartSource).toContain("visibilitychange");
    expect(overviewChartSource).toContain("prefers-reduced-motion: reduce");
    expect(overviewChartSource).toContain("ctx.clip()");
    expect(overviewChartSource).toContain("useAnimatedByteRate");
    expect(overviewChartSource).toContain("evaluateMonotoneAtX");
    expect(overviewChartSource).not.toContain("frozenNowRef");

    const animatedRateSource = readFileSync(
      new URL("../../components/node/AnimatedRateText.tsx", import.meta.url),
      "utf8",
    );
    const nodeListSource = readFileSync(
      new URL("../../components/node/NodeListView.tsx", import.meta.url),
      "utf8",
    );
    expect(animatedRateSource).toContain("DEFAULT_DURATION_MS = 350");
    expect(animatedRateSource).toContain("new IntersectionObserver");
    expect(animatedRateSource).toContain("prefers-reduced-motion: reduce");
    expect(nodeCardSource).toContain("AnimatedRateText");
    expect(compactCardSource).toContain("AnimatedRateText");
    expect(miniSource).toContain("AnimatedRateText");
    expect(nodeListSource).toContain("AnimatedRateText");
  });
});
