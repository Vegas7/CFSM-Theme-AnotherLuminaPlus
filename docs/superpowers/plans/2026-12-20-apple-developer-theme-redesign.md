# Apple Developer 无边框视觉重塑 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `preview` 分支中全面替换 `CFSM-Theme-AnotherLuminaPlus` 的 SAO 外观为贴近 Apple Developer 官网的无边框极简视觉体系（纯白/纯黑画布、零边框零阴影卡片、档位 1 单主色+阈值告警色、规格 A 磨砂顶栏与折叠快捷栏、容器查询防溢出），覆盖全站子页面并清理旧 SAO 集群主题、旧开屏特效、SAO/EVA 图案预设与暗色深度滑块。

**Architecture:** 采用 Token 驱动 + 就地重塑现有样式表的策略（保留 `.mao-*` 类名契约、现有路由与数据层、以及 iPhone Duo `.has-side-column` Liquid Glass 侧栏）。先在 `tokens.css` / `useMetricColors.ts` / `themeSettings.ts` / `metricTone.ts` / `matrixPatterns.ts` 建立 Apple 双模色阶、阈值着色函数与老配置静默迁移规则，再按外壳（顶栏/悬浮栏/页脚）→ 首页总览与集群矩阵 → 四种节点视图 → 子页面（详情/资产/设置）依次完成无边框视觉替换与旧代码清理。

**Tech Stack:** React 19, TypeScript 5.7, Vite 8, Tailwind CSS v4, Vitest + jsdom, uPlot, Lucide React

**Spec:** [2026-12-20-apple-developer-theme-redesign-design.md](file:///d:/GitHub/CFSM-Theme-AnotherLuminaPlus/docs/superpowers/specs/2026-12-20-apple-developer-theme-redesign-design.md)

## Global Constraints

- 目标分支为 `preview`；不改动任何后端 API 协议（`/api/config`、`/api/servers`、`/api/ws`、`/api/history/all`、`/api/theme_options`）与数据层 store。
- 浅色画布 `#ffffff`、卡片 `#f5f5f7`、悬停 `#ededf0`、离线 `#f8f8fa`、顶栏 `rgba(255, 255, 255, 0.80)`、文字 `#1d1d1f / #6e6e73 / #86868b`、强调 `#0071e3 / #0066cc`、语义 `#03a10e / #f56300 / #ff3037`。
- 深色画布 `#000000`、卡片 `#161617`、悬停 `#1f1f21`、离线 `#111112`、顶栏 `rgba(22, 22, 23, 0.80)`、文字 `#f5f5f7 / #a1a1a6 / #6e6e73`、强调 `#2997ff / #0071e3`、语义 `#30d158 / #ff9f0a / #ff453a`。
- 全站所有卡片、总览瓦片、标签与胶囊必须 `border: 0; box-shadow: none;`；仅吸顶顶栏底边、卡片内部分区与表格/列表行之间保留 `1px solid var(--hairline)`。
- 保留问候语的 `DiaTextReveal` 渐变/扫光效果（加 `max-width: 100%` 防溢出）。
- 保留 **iPhone Duo `.has-side-column` 侧边透明栏与 Liquid Glass 按钮样式**原样不动。
- 遵守 `src/styles/__tests__/homeLayout.test.ts` 的全部响应式布局契约（禁止 `:has()`、保留安全区 padding、`.node-grid-mini` 单一规则、`.mao-nav-brand-left:hover` 等）。
- 保持 `FloatingControls` 默认全部折叠且外观切换维持单个 `30px` 圆形循环按钮。
- 后端老配置 JSON 中遗留的 `matrixColorTheme`、`darkDepth`、废弃 `matrixBootEffect` 与旧默认 4 色 `trafficSpectrumColors` 必须静默兼容归并，不报错、不破坏现有站点。

## Review Focus

- **老站点已存默认 4 色 `trafficSpectrumColors`（`#10b981 / #eab308 / #f97316 / #ef4444`）升级后是否自动归并为 Apple 单色阈值模式**：由 Task 2 的 `themeSettings.test.ts` 与 `metricTone.test.ts` 覆盖，并确认显式选择的 `icefire` / `marine` / 自定义 4 色不被误归并。
- **站长在取色器手动覆盖单个指标色（如 CPU）时，高负载阈值（80%/90%）不能强行覆盖站长自定义色，而未覆盖的指标仍按阈值变橙/红**：由 Task 2 的 `metricTone.test.ts` 与 Task 5 的节点卡片集成逻辑覆盖。
- **`usePreferences.ts` 切换外观时不得给 `.mao-top-nav-bar` 写入不透明内联 `backgroundColor` 破坏磨砂玻璃，且 `theme-color` 必须同步为 `#ffffff` / `#000000`**：由 Task 1 的单元测试覆盖。
- **窄屏（390px 手机双列与中等桌面三列）下 6 宫格大数字（如 `12,158 Conn`、`¥2,480 / ¥5,600`）与长昵称 `DiaTextReveal` 不得溢出卡片，且续费浮窗展开时 `.mao-stat-card.is-popover-open` 不被 `overflow: hidden` 裁掉**：由 Task 4 的 CSS 契约测试与 Task 7 的 390px 视觉检查覆盖。
- **老站点已保存 `matrixColorTheme: "eva"`、`matrixBootEffect: "cyber-glitch"`、`darkDepth: 60` 时，反序列化不报错、导出配置快照不回写废弃字段、首屏不闪回旧灰黑或 "SAO" 开屏字样**：由 Task 1 与 Task 2 的单元测试覆盖。

---

### File Map

| 责任模块 | 涉及文件 |
| --- | --- |
| 首帧启动与外观同步 | `index.html`, `src/hooks/usePreferences.ts` |
| Apple 色彩/表面令牌与取色器默认 | `src/styles/tokens.css`, `src/hooks/useMetricColors.ts`, `src/hooks/__tests__/useMetricColors.test.ts` |
| 设置模型、老配置迁移与阈值着色 | `src/types/cfsm.ts`, `src/utils/themeSettings.ts`, `src/utils/metricTone.ts`, `src/utils/matrixPatterns.ts`, `src/hooks/useSiteThemeOptions.ts`, `src/utils/__tests__/themeSettings.test.ts`, `src/utils/__tests__/metricTone.test.ts`, `src/utils/__tests__/matrixPatterns.test.ts` |
| 顶栏、折叠快捷栏、门禁卡与页脚 | `src/components/shell/AppShell.tsx`, `src/styles/surface.css`, `src/components/shell/SiteFooter.tsx`, `src/styles/site-footer.css`, `src/styles/__tests__/homeLayout.test.ts` |
| 首页 Hero、6 宫格防溢出与集群矩阵 | `src/styles/home.css`, `src/components/node/NodeGrid.tsx`, `src/components/node/ClusterHeatmap.tsx`, `src/components/matrix/MatrixPatternEditor.tsx`, `src/components/node/__tests__/ClusterHeatmap.test.tsx`, `src/components/matrix/__tests__/MatrixPatternEditor.test.tsx` |
| 四种节点卡片/列表视图 | `src/styles/node-card.css`, `src/styles/compact-node-card.css`, `src/styles/mini-node-card.css`, `src/styles/node-list.css`, `src/components/node/NodeCard.tsx`, `src/components/node/CompactNodeCard.tsx`, `src/components/node/MiniNodeCard.tsx`, `src/components/node/NodeListView.tsx`, `src/components/node/MetricBar.tsx`, `src/components/node/__tests__/NodeListView.test.ts` |
| 子页面（详情/资产/设置）与文案 | `src/styles/cost-summary.css`, `src/components/instance/LoadChart.tsx`, `src/components/instance/PingChart.tsx`, `src/pages/Assets.tsx`, `src/pages/ThemeManage.tsx`, `src/i18n/en.ts` |

---

### Task 1: Apple 色彩令牌、首帧底色与 `darkDepth` 清理

**Files:**
- Modify: `index.html:12-189`
- Modify: `src/hooks/usePreferences.ts:108-143`
- Modify: `src/styles/tokens.css:1-306`
- Modify: `src/hooks/useMetricColors.ts:1-429`
- Modify: `src/hooks/__tests__/useMetricColors.test.ts`
- Create: `src/hooks/__tests__/usePreferences.test.ts`

**Interfaces:**
- Produces in `src/styles/tokens.css`: Apple Developer 浅/深双模 CSS 变量，包括新增 `--nav-bg`、`--ctrl-bg`、`--ctrl-hover`、`--chip-bg`，更新 `--bg-0`、`--surface`、`--hover-bg`、`--surface-elev`、`--surface-sunken`、`--hairline`、`--text-*`、`--accent-500`、`--accent-strong`、`--status-*`、`--progress-*`（全部默认 Apple 蓝）、`--traffic-up`、`--traffic-down`，所有 `--tag-*-bg / --tag-*-fg` 收敛为中性无边框色块。
- Produces in `src/hooks/useMetricColors.ts`:
  - `DEFAULT_METRIC_COLORS`: 浅/深模式下 `cpu/memory/disk/load/swap` 统一为 `#0071e3`（light）/ `#2997ff`（dark），`trafficUp` 为 `#0071e3` / `#2997ff`，`trafficDown` 为 `#6e6e73` / `#a1a1a6`，`speedIdle/Low/High/Max` 为克制阶梯。
  - `isMetricColorOverridden(colors: Partial<Record<MetricColorKey, string>>, key: MetricColorKey): boolean` 与 `useOverriddenMetricColors(): ReadonlySet<MetricColorKey>`（供 Task 5 节点卡片判断站长是否手动覆盖某指标色，未覆盖时启用 80%/90% 阈值着色）。
  - `pickPaletteSettings(site, local)`：不再导出 `darkDepth`，旧站点 `darkDepth` 字段静默忽略且不再写 `--dark-depth` 到 `document.documentElement`。

- [ ] **Step 1: 编写失败测试（`useMetricColors.test.ts` 与 `usePreferences.test.ts`）**

在 `src/hooks/__tests__/useMetricColors.test.ts` 中覆盖：
- `DEFAULT_METRIC_COLORS.light` 与 `.dark` 的 `cpu/memory/disk/load/swap` 分别等于 `#0071e3` 和 `#2997ff`；
- `pickPaletteSettings({ darkDepth: 60 }, {})` 返回 `{}`（不回写废弃 `darkDepth`）；
- `hasMetricColorOverride` 在未覆盖时返回 `false`，覆盖后返回 `true`（或通过暴露的纯函数 `isMetricColorOverridden(colors, key)` 测试）。

在 `src/hooks/__tests__/usePreferences.test.ts` 中覆盖：
- 调用 `applyResolvedAppearance`（或 `setAppearance`）切换到 `"dark"` / `"light"` 时，`document.documentElement.style.backgroundColor` 与 `<meta name="theme-color">` 分别更新为 `#000000` / `#ffffff`，且不对 `.mao-top-nav-bar` 写入内联 `backgroundColor`（不遮盖磨砂玻璃）。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/hooks/__tests__/useMetricColors.test.ts src/hooks/__tests__/usePreferences.test.ts`
Expected: FAIL（旧默认色仍是 `#3b82f6/#8b5cf6/...`，`pickPaletteSettings` 仍输出 `darkDepth`，`usePreferences` 仍写 `#09090b/#f4f5f7` 与 `navBar.style.backgroundColor`）。

- [ ] **Step 3: 更新 `index.html`、`src/hooks/usePreferences.ts`、`src/styles/tokens.css` 与 `src/hooks/useMetricColors.ts`**

- `index.html`: `<meta name="theme-color" content="#ffffff" />`；内联启动脚本底色改为 `isDark ? "#000000" : "#ffffff"`；删除 `komaritheme:dark-depth` 与 `--dark-depth` 读取逻辑；顺手将 `<meta>` 里残留的 `CFSM-Theme-SAO` 更新为 `AnotherLuminaPlus`。
- `src/hooks/usePreferences.ts`: `applyResolvedAppearance` 中 `color = isDark ? "#000000" : "#ffffff"`；移除直接给 `.mao-top-nav-bar` 写内联 `backgroundColor` 的代码块。
- `src/styles/tokens.css`: 按 Spec 5.1 完整替换浅色与深色变量（含 `--nav-bg`、`--ctrl-bg`、`--ctrl-hover`、`--chip-bg`、Apple 语义色、统一 `--progress-*` 为 Apple 蓝、所有 `--tag-*-bg / --tag-*-fg` 收敛为中性无边框色值）。
- `src/hooks/useMetricColors.ts`: 更新 `DEFAULT_METRIC_COLORS`；移除 `--dark-depth` DOM 写入、`DARK_DEPTH_CACHE_KEY` 写入与 `pickPaletteSettings`/`pickPaletteOverrides` 中的 `darkDepth` 输出；保留 `DEFAULT_DARK_DEPTH` / `normalizeDarkDepth` / `readDarkDepthFromSettings` 若外部测试无需则清理或保持最小静默兼容；导出当前有效覆盖查询 `useOverriddenMetricColors(): ReadonlySet<MetricColorKey>`（供 Task 5 卡片使用）。

- [ ] **Step 4: 运行测试验证通过**

Run: `npx vitest run src/hooks/__tests__/useMetricColors.test.ts src/hooks/__tests__/usePreferences.test.ts src/hooks/__tests__/siteThemeSync.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add index.html src/hooks/usePreferences.ts src/styles/tokens.css src/hooks/useMetricColors.ts src/hooks/__tests__/useMetricColors.test.ts src/hooks/__tests__/usePreferences.test.ts
git commit -m "feat(tokens): apply Apple Developer light/dark palette and retire darkDepth"
```

---

### Task 2: 设置模型迁移（月流量 Apple 单色阈值、移除旧集群主题/开屏特效/SAO&EVA 图案）

**Files:**
- Modify: `src/types/cfsm.ts:490-595`
- Modify: `src/utils/themeSettings.ts:45-260, 400-680`
- Modify: `src/utils/metricTone.ts:1-222`
- Modify: `src/utils/matrixPatterns.ts:1-203`
- Modify: `src/hooks/useSiteThemeOptions.ts:54-78`
- Modify: `src/utils/__tests__/themeSettings.test.ts`
- Modify: `src/utils/__tests__/metricTone.test.ts`
- Modify: `src/utils/__tests__/matrixPatterns.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `tokens.css` 变量（`--accent-500`, `--status-warning`, `--status-error`）。
- Produces in `src/utils/themeSettings.ts`:
  - `MatrixBootEffect = "laser-scan" | "digital-rain"`（移除 `"cyber-glitch"` 与 `"divergence-flux"`；老配置中出现废弃值时 `normalizeThemeSettings` 静默回退到 `"laser-scan"`）。
  - `matrixColorTheme` 从 `ResolvedThemeSettings` 中移除（`normalizeThemeSettings` 静默忽略旧 JSON 中的 `matrixColorTheme` 且导出不输出）。
  - `LEGACY_DEFAULT_TRAFFIC_SPECTRUM_COLORS`: `{ start: "#10b981", mid: "#eab308", high: "#f97316", end: "#ef4444" }`。
  - `isLegacyDefaultTrafficSpectrum(colors: TrafficSpectrumColors | null | undefined): boolean`。
  - `ResolvedThemeSettings.trafficSpectrumColors: TrafficSpectrumColors | null`：`null` 代表默认 **Apple 极简（按占比单色阈值）**；老站点已保存的 `LEGACY_DEFAULT_TRAFFIC_SPECTRUM_COLORS` 在 `normalizeThemeSettings` 中自动归一化为 `null`；仅当显式保存其他色谱（`icefire` / `marine` / 自定义 4 色，或手动选用 `"classic"` 时的显式区分——注：为了让 `"classic"` 在设置页仍可手动选回，在 `ResolvedThemeSettings` 中增加可选 `trafficSpectrumMode?: "apple" | "spectrum"` 或在 `trafficSpectrumColors` 为 `null` 时走 Apple 模式；选用 `trafficSpectrumMode: "apple" | "spectrum"` 更清晰：当老配置只有 `trafficSpectrumColors` 且无 `trafficSpectrumMode` 时，若等于旧默认 4 色则归并为 `"apple"`，否则归并为 `"spectrum"`；站长手动点击 `"classic"` 预设时写入 `trafficSpectrumMode: "spectrum"` + classic 4 色，点「重置色彩」写入 `trafficSpectrumMode: "apple"`）。
  - `STATUS_BAR_PRESETS`: 首位新增 `id: "apple"`（`"Apple 极简 (按占比单色阈值)"`），保留 `"classic"` / `"icefire"` / `"marine"` 为可选多段色谱预设。
- Produces in `src/utils/metricTone.ts`:
  - `resolveThresholdColor(fraction: number): string`: `< 0.8` 返回 `"var(--accent-500)"`，`0.8 <= f < 0.9` 返回 `"var(--status-warning)"`，`>= 0.9` 返回 `"var(--status-error)"`。
  - `resolveMetricPaint(cssVar: string, fraction: number, hasOverride: boolean): string`: `hasOverride` 为 `true` 返回 `var(${cssVar})`，否则返回 `resolveThresholdColor(fraction)`。
  - `resolveTrafficQuotaColor(fraction: number, mode: "apple" | "spectrum", spectrumColors?: TrafficSpectrumColors): { kind: "solid"; color: string } | { kind: "spectrum"; colors: string[] }`。
- Produces in `src/utils/matrixPatterns.ts`:
  - 删除 `PATTERN_PRESETS.sao` 与 `PATTERN_PRESETS.eva`，新增中性几何默认预设 `PATTERN_PRESETS.wave`（或 `diamond`），设 `DEFAULT_PATTERN = PATTERN_PRESETS.wave.indices`。

- [ ] **Step 1: 编写失败测试（`themeSettings.test.ts`、`metricTone.test.ts`、`matrixPatterns.test.ts`）**

在 `src/utils/__tests__/themeSettings.test.ts` 新增用例：
- `normalizeThemeSettings({ matrixColorTheme: "eva", matrixBootEffect: "cyber-glitch" } as never)` 不报错，`matrixBootEffect` 回退为 `"laser-scan"`，返回对象不含 `matrixColorTheme`；
- 老配置无 `trafficSpectrumMode` 且携带旧默认 4 色 `{ start: "#10b981", mid: "#eab308", high: "#f97316", end: "#ef4444" }` 时，归一化后 `trafficSpectrumMode === "apple"`；
- 老配置无 `trafficSpectrumMode` 但携带自定义/非默认 4 色（如 `icefire`）时，归一化后 `trafficSpectrumMode === "spectrum"` 并保留原色；
- 显式传入 `{ trafficSpectrumMode: "spectrum", trafficSpectrumColors: LEGACY_DEFAULT_TRAFFIC_SPECTRUM_COLORS }` 时保持 `"spectrum"`（支持站长手动选回「经典」预设）。

在 `src/utils/__tests__/metricTone.test.ts` 新增用例：
- `resolveThresholdColor(0.5)` → `"var(--accent-500)"`，`resolveThresholdColor(0.8)` → `"var(--status-warning)"`，`resolveThresholdColor(0.92)` → `"var(--status-error)"`；
- `resolveMetricPaint("--progress-cpu", 0.95, true)` → `"var(--progress-cpu)"`（尊重自定义色）；`resolveMetricPaint("--progress-cpu", 0.95, false)` → `"var(--status-error)"`；
- `resolveTrafficQuotaColor(0.6, "apple")` 返回 `{ kind: "solid", color: "var(--accent-500)" }`，`0.85` 返回 `"var(--status-warning)"`，`0.95` 返回 `"var(--status-error)"`。

在 `src/utils/__tests__/matrixPatterns.test.ts` 更新/新增用例：
- `PATTERN_PRESETS` 不再包含 `sao` 与 `eva`；
- `DEFAULT_PATTERN` 指向新的中性几何预设，所有索引在 `0..99` 范围内。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/utils/__tests__/themeSettings.test.ts src/utils/__tests__/metricTone.test.ts src/utils/__tests__/matrixPatterns.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 `cfsm.ts`、`themeSettings.ts`、`metricTone.ts`、`matrixPatterns.ts` 与 `useSiteThemeOptions.ts` 的迁移与精简**

同时将 `DEFAULT_PING_LATENCY_COLORS` 与 `DEFAULT_PING_LOSS_COLORS` 对齐 Apple 语义色（如 `#30d158` / `#84cc16` / `#eab308` / `#ff9f0a` / `#ff453a`），并确保 `changedThemeSettings` / `buildSiteThemeOptions` 在默认 `"apple"` 模式下不输出废弃键。

- [ ] **Step 4: 运行相关测试验证通过**

Run: `npx vitest run src/utils/__tests__/themeSettings.test.ts src/utils/__tests__/metricTone.test.ts src/utils/__tests__/matrixPatterns.test.ts src/hooks/__tests__/useSiteThemeOptions.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add src/types/cfsm.ts src/utils/themeSettings.ts src/utils/metricTone.ts src/utils/matrixPatterns.ts src/hooks/useSiteThemeOptions.ts src/utils/__tests__/themeSettings.test.ts src/utils/__tests__/metricTone.test.ts src/utils/__tests__/matrixPatterns.test.ts
git commit -m "feat(settings): migrate quota bar to Apple threshold mode and remove legacy SAO matrix presets"
```

---

### Task 3: 规格 A 顶栏、无边框折叠快捷栏、门禁卡与页脚胶囊

**Files:**
- Modify: `src/components/shell/AppShell.tsx:108-202`
- Modify: `src/styles/home.css:86-132`
- Modify: `src/styles/surface.css:1-600`（严格保留 600 行起 `.has-side-column` iPhone Duo Liquid Glass 区块不动）
- Modify: `src/styles/site-footer.css:1-285`
- Modify: `src/styles/__tests__/homeLayout.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `--nav-bg`、`--hairline`、`--ctrl-bg`、`--ctrl-hover`、`--surface`、`--hover-bg`。
- Produces: 规格 A 顶栏高度（`52px` 桌面 / `48px` 手机）与 `30px` 居中对齐的 `.floating-controls` 垂直定位变量，供全站所有路由复用。

- [ ] **Step 1: 在 `src/styles/__tests__/homeLayout.test.ts` 补充顶栏与无边框契约测试**

新增断言：
- `home.css` 中 `.mao-top-nav-bar` 使用 `backdrop-filter` 与 `var(--nav-bg)`；
- `surface.css` 不再包含已废弃的 `.floating-controls-appearance` 死规则；
- `surface.css` 中 `.has-side-column` 区块完整保留（含 `--lg-fill`、`--lg-blur`、`48px` 侧栏按钮）；
- `site-footer.css` 中 `.home-footer-capsule` 为 `border: 0` 且不包含 `sao` 扫光伪元素。

- [ ] **Step 2: 运行测试确认新增断言失败**

Run: `npx vitest run src/styles/__tests__/homeLayout.test.ts`
Expected: FAIL

- [ ] **Step 3: 实施顶栏、折叠快捷栏、门禁/错误卡与页脚改造**

- `AppShell.tsx`: 顶栏内部容器高度改为 `h-12 sm:h-13`（`48px` 手机 / `52px` 桌面），`<SiteLogo />` 尺寸升至 `22×22px`（`rounded-[6px]`）。
- `home.css`: `.mao-top-nav-bar` 背景改为 `var(--nav-bg)` + `-webkit-backdrop-filter / backdrop-filter: saturate(180%) blur(20px)`，底部 `::after` 使用 `var(--hairline)`（保留 `--col-l / --col-r` 避让）；`.mao-nav-title` 桌面 `20px`（`font-weight: 600; letter-spacing: -0.015em`）、`< 640px` 为 `17px`。
- `surface.css`:
  - `.floating-controls`: 桌面 `top: calc(env(safe-area-inset-top, 0px) + 11px)`（`11 + 30 + 11 = 52px`），手机 `<640px` `top: calc(env(safe-area-inset-top, 0px) + 9px)`（`9 + 30 + 9 = 48px`）；
  - `.floating-controls-row` 高 `30px`；`.control-button`、`.floating-controls-trigger` 改为 `30px × 30px`（`<=360px` 为 `28px`）、`border: 0; box-shadow: none; background: var(--ctrl-bg);` 悬停 `var(--ctrl-hover)`；按钮内 SVG 尺寸 `15px`；
  - 删除已废弃的 `.floating-controls-appearance` 区块；
  - `.theme-error-card`、`.access-error-card`、`.metric-color-picker` 全部改为 `border: 0; box-shadow: none`（悬浮弹窗如 `.metric-color-picker` 仅保留极淡浮层阴影避免与画布混淆，或用 `--surface-elev` 清晰色阶），主 CTA 按钮采用 `border-radius: 980px; background: var(--accent-strong); color: #fff; border: 0;`。
- `site-footer.css`: `.home-footer-capsule` 改为 `border: 0; box-shadow: none; background: var(--surface);`，删除 `.home-footer-capsule::before` 对角扫光动画，内部 `.home-footer-pill` / `.home-footer-version` / `.home-footer-update` 全部去边框改无边框色块。

- [ ] **Step 4: 运行测试验证通过**

Run: `npx vitest run src/styles/__tests__/homeLayout.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add src/components/shell/AppShell.tsx src/styles/home.css src/styles/surface.css src/styles/site-footer.css src/styles/__tests__/homeLayout.test.ts
git commit -m "feat(shell): implement Spec A frosted LocalNav, 30px borderless controls, and Apple footer"
```

---

### Task 4: 首页 Hero、防溢出 6 宫格总览与精简后的集群热力矩阵

**Files:**
- Modify: `src/styles/home.css`（总览、6 宫格、集群矩阵、地区/分组/排序栏，彻底清理 `[data-palette="eva"|"cyberpunk"|"divergence"]` 与 HUD 霓虹框）
- Modify: `src/components/node/NodeGrid.tsx`
- Modify: `src/components/node/ClusterHeatmap.tsx`
- Modify: `src/components/matrix/MatrixPatternEditor.tsx`
- Modify: `src/components/node/__tests__/ClusterHeatmap.test.tsx`
- Modify: `src/components/matrix/__tests__/MatrixPatternEditor.test.tsx`
- Modify: `src/styles/__tests__/homeLayout.test.ts`

**Interfaces:**
- Consumes: Task 1 tokens、Task 2 `MatrixBootEffect` 与 `DEFAULT_PATTERN`。
- Produces: 无外框的 Apple Hero 布局、容器查询自适应防溢出 6 宫格卡片（`.mao-stat-card`）、零旧主题依赖的 `ClusterHeatmap` 与 `MatrixPatternEditor` 组件签名（移除 `colorTheme` prop 与 `data-palette` 属性）。

- [ ] **Step 1: 更新/编写失败测试**

- 在 `src/styles/__tests__/homeLayout.test.ts` 新增静态契约断言：
  - `home.css` 不包含 `data-palette="eva"`、`data-palette="cyberpunk"`、`data-palette="divergence"`；
  - `home.css` 中 `.mao-stat-card` 声明 `container-type: inline-size`、`border: 0`、`min-width: 0`、`overflow: hidden` 且 `.mao-stat-card.is-popover-open` 恢复 `overflow: visible`；
  - `home.css` 中 `.dia-text-reveal-container` 包含 `max-width: 100%`。
- 更新 `src/components/node/__tests__/ClusterHeatmap.test.tsx` 与 `src/components/matrix/__tests__/MatrixPatternEditor.test.tsx`：移除对 `eva`/`cyberpunk`/`divergence` 与 `SAO` 默认图案的旧断言，校验新的 Apple 默认几何点阵与 `laser-scan`/`digital-rain` 开屏流程。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/styles/__tests__/homeLayout.test.ts src/components/node/__tests__/ClusterHeatmap.test.tsx src/components/matrix/__tests__/MatrixPatternEditor.test.tsx`
Expected: FAIL

- [ ] **Step 3: 实施 `home.css`、`NodeGrid.tsx`、`ClusterHeatmap.tsx` 与 `MatrixPatternEditor.tsx` 改造**

- `home.css`:
  - `.mao-dashboard-hero`: 移除背景灰盒、外边框与阴影（`background: transparent; border: 0; padding: 0; box-shadow: none;`），问候语直接落在画布上；
  - `.mao-hero-greeting`: `font-size: clamp(24px, 2.8vw, 34px); font-weight: 700; letter-spacing: -0.03em;`；保留 `.dia-text-reveal-*` 与 `.aurora-text-layer-*` 渐变动画，但将 `.dia-text-reveal-container` 改为 `max-width: 100%; overflow: hidden; text-overflow: ellipsis;`；
  - `.mao-stat-card`: `background: var(--surface-a); border: 0; box-shadow: none; border-radius: 18px; min-width: 0; overflow: hidden; container-type: inline-size;`；悬停仅改 `background: var(--hover-bg-a)`；`.mao-stat-card.is-popover-open { overflow: visible; z-index: 80; }`；
  - `.mao-stat-value`: `font-size: clamp(16px, 11.5cqi, 21px); font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;`；`.mao-stat-unit` 与 `.mao-stat-slash-total` 用 `clamp(11px, 6.5cqi, 13px)`；
  - `.mao-stat-icon-hud`: 浅/深色统一为纯中性矢量图标（`color: var(--text-secondary); background: transparent; border: 0; box-shadow: none;`），删除所有 6 色与深色 HUD 霓虹发光规则；
  - `.mao-progress-container`: `background: var(--surface-a); border: 0; box-shadow: none; border-radius: 18px; min-width: 0; overflow: hidden;`；内部 `.mao-progress-section` 去掉独立灰盒与边框，改用 `border-top: 1px solid var(--hairline)` 分隔；
  - 彻底删除 `home.css` 中所有 `[data-palette="eva"]`、`[data-palette="cyberpunk"]`、`[data-palette="divergence"]` 以及 `cyber-glitch` / `divergence-flux` 动画与配色规则（预估可删减 1000+ 行死代码）；
  - 地区栏（`.region-tabs`）、分组栏与排序按钮（`.home-sort-*`）统一为无边框 iOS 分段胶囊或 `--surface` 纯色阶胶囊。
- `NodeGrid.tsx` / `ClusterHeatmap.tsx` / `MatrixPatternEditor.tsx`: 移除 `matrixColorTheme` / `colorTheme` / `data-palette` 透传，清理 `cyber-glitch` 与 `divergence-flux` 分支及 `SAO_PIXEL_INDICES` 旧名（保留平滑的 Apple 蓝 `laser-scan` 与 `digital-rain`）。

- [ ] **Step 4: 运行测试验证通过**

Run: `npx vitest run src/styles/__tests__/homeLayout.test.ts src/components/node/__tests__/ClusterHeatmap.test.tsx src/components/matrix/__tests__/MatrixPatternEditor.test.tsx`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add src/styles/home.css src/components/node/NodeGrid.tsx src/components/node/ClusterHeatmap.tsx src/components/matrix/MatrixPatternEditor.tsx src/components/node/__tests__/ClusterHeatmap.test.tsx src/components/matrix/__tests__/MatrixPatternEditor.test.tsx src/styles/__tests__/homeLayout.test.ts
git commit -m "feat(home): borderless Apple hero, container-query stat cards, and clean cluster matrix"
```

---

### Task 5: 四种节点视图（大卡/小卡/迷你卡/列表）无边框化与档位 1 阈值着色

**Files:**
- Modify: `src/styles/node-card.css`
- Modify: `src/styles/compact-node-card.css`
- Modify: `src/styles/mini-node-card.css`
- Modify: `src/styles/node-list.css`
- Modify: `src/components/node/MetricBar.tsx`
- Modify: `src/components/node/NodeCard.tsx`
- Modify: `src/components/node/CompactNodeCard.tsx`
- Modify: `src/components/node/MiniNodeCard.tsx`
- Modify: `src/components/node/NodeListView.tsx`
- Modify: `src/components/node/__tests__/NodeListView.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `useOverriddenMetricColors`、Task 2 的 `resolveMetricPaint` 与 `resolveTrafficQuotaColor`。
- Produces: 全部 4 种节点视图采用无边框 `18px`（列表整板无边框）Apple 卡片、中性无边框标签/IP/价格胶囊、以及自动 80%/90% 阈值着色的进度条与月流量配额条。

- [ ] **Step 1: 补充节点视图无边框与阈值测试**

在 `src/components/node/__tests__/NodeListView.test.ts` 与 `src/styles/__tests__/homeLayout.test.ts` 中新增断言：
- `node-card.css` 中 `.server-card, .compact-node-card, .mini-node-card` 基底为 `border: 0; box-shadow: none; border-radius: 18px; min-width: 0; overflow: hidden;`；
- `node-list.css` 中 `.node-list` 为 `border: 0;`；
- `NodeCard` / `CompactNodeCard` / `MiniNodeCard` 在 `trafficSpectrumMode === "apple"` 时使用 `resolveTrafficQuotaColor` 单色阈值，且在未覆盖指标色时调用 `resolveMetricPaint` 触发 80%/90% 阈值色。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/components/node/__tests__/NodeListView.test.ts src/styles/__tests__/homeLayout.test.ts`
Expected: FAIL

- [ ] **Step 3: 改造 4 套节点样式表与卡片组件**

- `node-card.css` / `compact-node-card.css` / `mini-node-card.css` / `node-list.css`:
  - 移除所有硬编码 `#ffffff` / `#1c1c1f` / `#27272a` 与外边框、盒阴影、hover 上移抖动；基底全部走 `--node-card-bg: var(--surface-a)`、hover `--node-card-bg: var(--hover-bg-a)`、离线 `--node-card-bg: var(--surface-sunken)`；
  - `.ip-stack-badge`、`.dstatus-price-chip`、`.dstatus-tag-chip`、`.mini-node-price-tag`、`.mini-node-tag` 全部去掉 `border`，统一为 `background: var(--chip-bg); color: var(--text-secondary);`（无满屏彩色）；
  - 为大/小/迷你卡的数值、速率与底栏补齐 `min-width: 0` 与 `truncate`/`shrink-0` 防溢出约束，大卡速率字号收敛至 `16px–17px`。
- `MetricBar.tsx` / `NodeCard.tsx` / `CompactNodeCard.tsx` / `MiniNodeCard.tsx` / `NodeListView.tsx`:
  - 读取 `useOverriddenMetricColors()`，给 CPU / 内存 / 硬盘 / 负载 / Swap 传入 `resolveMetricPaint(cssVar, fraction, overridden.has(key))`；当使用率 `>= 80%` 且未覆盖时同步为百分比文字着色；
  - 月流量条根据 `themeSettings.trafficSpectrumMode` 调用 `resolveTrafficQuotaColor`：`"apple"` 模式下统一按占比单色填充（`<80%` 蓝 / `80–89%` 橙 / `>=90%` 红），`"spectrum"` 模式下按自定义 4 色彩虹段填充。

- [ ] **Step 4: 运行节点相关全部单元测试验证通过**

Run: `npx vitest run src/components/node/ src/styles/__tests__/homeLayout.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add src/styles/node-card.css src/styles/compact-node-card.css src/styles/mini-node-card.css src/styles/node-list.css src/components/node/MetricBar.tsx src/components/node/NodeCard.tsx src/components/node/CompactNodeCard.tsx src/components/node/MiniNodeCard.tsx src/components/node/NodeListView.tsx src/components/node/__tests__/NodeListView.test.ts src/styles/__tests__/homeLayout.test.ts
git commit -m "feat(nodes): borderless Apple node cards and Tier 1 threshold coloring"
```

---

### Task 6: 子页面（详情页、资产页、主题设置页）Apple 化与旧设置 UI/文案清理

**Files:**
- Modify: `src/styles/surface.css`（详情页 `InstancePanel` / `InstanceDetails` / `RangeSelector` 与设置页 `.theme-manage-*` 规则）
- Modify: `src/styles/cost-summary.css`
- Modify: `src/components/instance/LoadChart.tsx`
- Modify: `src/components/instance/PingChart.tsx`
- Modify: `src/pages/Assets.tsx`
- Modify: `src/pages/ThemeManage.tsx`
- Modify: `src/i18n/en.ts`
- Modify: `src/i18n/__tests__/i18n.test.ts`

**Interfaces:**
- Consumes: Task 1 tokens、Task 2 `STATUS_BAR_PRESETS`（含首位 `"apple"` 预设）、`MatrixBootEffect`（仅 `laser-scan` / `digital-rain`）。
- Produces: 全站子页面统一的 Apple 无边框卡片体验；`ThemeManage.tsx` 无任何 `matrixColorTheme`、`cyber-glitch`、`divergence-flux`、`darkDepth` 控件。

- [ ] **Step 1: 在 `src/i18n/__tests__/i18n.test.ts` / `src/components/instance/__tests__/` 检查并补充清理契约测试**

新增/确认测试：
- `ThemeManage.tsx` 源码不再引用 `matrixColorTheme`、`cyber-glitch`、`divergence-flux`、`darkDepth`；
- `cost-summary.css` 中 `.assets-hero` 为 `border: 0` 且无 `220px` 大水印；
- `i18n.test.ts` 保持中英文键映射完整通过。

- [ ] **Step 2: 运行测试确认现状**

Run: `npx vitest run src/i18n/__tests__/i18n.test.ts src/components/instance/__tests__/`
Expected: 确认新增契约断言在改造前失败。

- [ ] **Step 3: 改造详情页、资产页、设置页样式与组件**

- **详情页（`surface.css` + `LoadChart.tsx` + `PingChart.tsx`）**：
  - `.instance-panel`、硬件信息网格、节点切换器全部去边框去阴影改 `background: var(--surface-a); border-radius: 18px; border: 0;`，内部块用 `1px solid var(--hairline)` 分隔；
  - `RangeSelector` 改为无边框 iOS 分段胶囊；
  - `LoadChart.tsx` / `PingChart.tsx` 对齐 Apple 克制坐标网格线（`--hairline`）与文字色（`--text-tertiary`），默认曲线主色优先采用 Apple 蓝及低饱和 Apple 系统色。
- **资产页（`Assets.tsx` + `cost-summary.css`）**：
  - `.assets-hero` 去掉边框、斜向蓝色渐变底与 `.assets-hero-mark` 220px 水印，改为清爽的无边框 Apple 数据卡；
  - 资产账目表、移动端资产卡、排序条与悬浮资产入口球 `.cost-summary-ball` 统一无边框 Apple 表面 + 内部 `1px` 发丝线。
- **主题设置页（`ThemeManage.tsx` + `surface.css` + `en.ts`）**：
  - 全部设置分组卡（`.theme-manage-*`）改为 `border: 0; background: var(--surface-a); border-radius: 18px;`，选项卡改为无边框分段胶囊，开关与主按钮采用 Apple 蓝；
  - 删除「集群配色主题（EVA / 赛博朋克 / 命运石）」整个配置块；
  - 删除「开屏特效」中的 `cyber-glitch` 与 `divergence-flux` 选项，将 `laser-scan` 文案去除 SAO 字样改为简洁的「扫描光束」；
  - 删除「深色深度（`darkDepth`）」相关 UI（如存在）；
  - 更新「状态光柱」预设列表：首位默认「Apple 极简（按占比单色阈值）」，选中时隐藏或折叠 4 色自定义条（提示按 80%/90% 自动着色），选择「经典 / 冰火 / 深海」或自定义色时切到 `"spectrum"` 模式，点「重置色彩」回到 `"apple"` 模式；
  - 清理 `src/i18n/en.ts` 中已废弃的 EVA / 赛博朋克 / 命运石等死翻译键，补齐新增的 Apple 极简预设英文翻译。

- [ ] **Step 4: 运行测试验证通过**

Run: `npx vitest run src/i18n/__tests__/i18n.test.ts src/components/instance/__tests__/`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add src/styles/surface.css src/styles/cost-summary.css src/components/instance/LoadChart.tsx src/components/instance/PingChart.tsx src/pages/Assets.tsx src/pages/ThemeManage.tsx src/i18n/en.ts src/i18n/__tests__/i18n.test.ts
git commit -m "feat(pages): apply borderless Apple styling to Instance, Assets, and ThemeManage"
```

---

### Task 7: 全量工程验证与 `?mock=1` 双模/多端视觉验收

**Files:**
- Verify only (fix any lint/type/visual regressions discovered during verification)

- [ ] **Step 1: 运行全量静态检查、单元测试与生产构建**

Run:
```powershell
npm run typecheck
npm run lint
npm test
npm run build
```
Expected: 全部退出码 0，无 TypeScript 错误、无 ESLint 报错、全部 Vitest 用例通过、`dist/` 构建成功。

- [ ] **Step 2: 启动本地开发服务器并验证 `?mock=1` 页面渲染**

在浏览器中检查 `http://localhost:5173/?mock=1`：
1. **首页桌面端（浅色 + 深色）**：验证纯白 `#FFF` / 纯黑 `#000` 画布、所有卡片零外边框零阴影、顶栏 `52px` 磨砂玻璃与 `20px` 标题、右侧 `30px` 按钮默认折叠、问候语 Dia 渐变保留、常规进度条 Apple 蓝 + 高负载橙/红阈值；
2. **首页手机端（`390px` 宽度，浅色 + 深色）**：验证 `12,158 Conn` 与资产双段金额不溢出卡片、4 种视图（大/小/迷你/列表）排版整洁；
3. **子页面**：点进 `/#/server/:id`（详情页）、`/#/assets`（资产页）、`/?view=theme-manage`（设置页），确认全站无边框 Apple 风格一致且旧 SAO 集群主题/特效已彻底消失；
4. **iPhone Duo 侧栏**：打开 `http://localhost:5173/?mock=1&column`，验证右侧 `84px` 透明侧栏的 Liquid Glass 按钮栏与避让完好无损。

- [ ] **Step 3: 若验收发现任何样式微调则修复、复跑验证并提交**

```bash
git status
```
Expected: 工作树干净，所有改动已整洁提交在 `preview` 分支。
