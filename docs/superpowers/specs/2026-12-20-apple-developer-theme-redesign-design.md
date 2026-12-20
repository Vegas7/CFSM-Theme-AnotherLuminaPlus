# CFSM-Theme-AnotherLuminaPlus · Apple Developer 无边框视觉重塑设计文档

- **日期**：2026-12-20
- **目标分支**：`preview`（全面替换当前 SAO 默认外观，验收后再由用户决定合入 `main`）
- **参考基准**：主参考 `https://developer.apple.com/programs/`，辅参考 `https://apps.apple.com/us/app/apple-developer/id640199958`、`https://share.vegasc.top/` 与 `https://displaykit.vegasc.top/`

---

## 1. 意图与背景（Why）

当前 `AnotherLuminaPlus` 采用「LuminaPlus 功能骨架 + SAO 界面外观」：灰黑基底（`#09090b / #121214 / #1c1c1f`）、带外框的灰色总览大容器、深色 HUD 霓虹发光图标框、四色节点进度条、多种装饰性彩色标签以及 EVA / 赛博朋克 / 命运石集群皮肤。

本次改造的目标是在 `preview` 分支中**全面替换为贴近 Apple 官网（Apple Developer Editorial）的极简无边框视觉体系**：
- 用纯粹的浅/深色阶对比替代重边框、重阴影和霓虹装饰；
- 将目前过于花哨的多彩界面收束为「Apple 蓝单主色 + 真实运维状态语义色」；
- 同步修复顶栏比例偏小、右侧按钮偏大以及卡片内大数字（如 `12,158 Conn`）在窄宽度下超出卡片范围的问题；
- 全站子页面保持统一的 Apple 官网质感，并清理不再需要的旧 SAO 集群主题与暗色深度滑块。

---

## 2. 目标、非目标与反目标

### 目标（Goals）
1. **无边框 Apple 官网视觉**：全站浅色采用纯白 `#FFFFFF` 画布 + `#F5F5F7` 无边框卡片，深色采用纯黑 `#000000` 画布 + `#161617` 无边框卡片；所有卡片、总览瓦片、标签与胶囊均为 `border: 0; box-shadow: none`。
2. **档位 1 色彩极简化**：除问候语保留原有 Dia 渐变/扫光效果外，去除所有装饰彩（6 色指标图标、深色 HUD 发光框、四色进度条、彩色标签/IP/价格胶囊、旧集群动漫皮肤）；常规进度条统一为 Apple 蓝并在高负载/高占用时自动转为 Apple 橙/红；仅保留有运维读数意义的语义色。
3. **规格 A 顶栏与折叠快捷栏**：桌面 `52px` / 手机 `48px` 磨砂吸顶导航 + `1px` 底部分割线；站点标题 `20px`（手机 `17px`）、图标 `22px`；右侧快捷按钮缩至 `30px–32px` 无边框轻质圆钮，默认全部折叠。
4. **全卡片防溢出排版**：使用容器查询与 `clamp()` 自适应字号 + 严格 `min-width: 0; overflow: hidden` 防线，彻底消除 `12,158 Conn`、资产双段金额等在窄卡/手机屏下的溢出问题。
5. **全站统一与旧代码清理**：覆盖首页（4 种视图）、详情页、资产页、主题设置页、错误/私有门禁页；清理 `eva` / `cyberpunk` / `divergence` 集群主题及 `darkDepth` 滑块，同时对后端已有老配置保持静默兼容不报错。

### 非目标（Non-goals）
- 不改动后端接口协议（`/api/config`、`/api/servers`、`/api/ws`、`/api/history/all`、`/api/theme_options`）与数据层 store 逻辑。
- 不改动 **iPhone Duo 透明侧栏的 Liquid Glass 样式与避让逻辑**（`.has-side-column` 及 `duoSideColumn.ts` 原样保留）。
- 不新增「SAO / Apple 双皮肤切换开关」——`preview` 分支直接完全替换。
- 不重新设计信息架构（如不改变 4 种卡片视图、分组/地区筛选、排序、详情页图表功能及资产统计逻辑）。

### 反目标（Anti-goals）
- **卡片出现外边框或阴影**：哪怕是 `1px` 淡边框或 hover 描边，都会破坏 Apple Developer 官网纯色阶卡片的核心观感（仅允许吸顶顶栏底边、卡片内部分区之间及表格行之间使用极淡 `1px` 发丝线）。
- **页面仍显五彩斑斓**：保留 6 色图标、彩色 IP/价格/装饰标签或四色常规进度条均视为违背色彩简化原则。
- **破坏既有响应式契约与老站点配置**：不得违反 `homeLayout.test.ts` 的布局契约，不得因移除 `matrixColorTheme` 旧枚举或 `darkDepth` 导致老站长的已保存 JSON 崩溃或报错。

---

## 3. 架构约束

1. **现有布局与测试契约**：
   - `src/styles/__tests__/homeLayout.test.ts` 校验若干关键约定：不使用 `:has()`、保持 `.home-dashboard.is-controls-expanded .home-brand`、安全区 `env(safe-area-inset-left/right)`、`.node-grid-mini` 单一规则、`FloatingControls` 收起时关闭调色盘、`.mao-nav-brand-left:hover` 等。实现时须遵守或同步维护测试语义。
2. **自定义背景图与卡片透明度**：
   - 后台外观设置可下发自定义背景图；现有 `--surface-a` / `--surface-elev-a` / `--hover-bg-a` 机制需继续工作，确保无背景图时呈现纯粹的 Apple 纯白/纯黑与 `#F5F5F7`/`#161617`，有背景图时卡片不透明度依然可用。
3. **Canvas 进度条与 uPlot 图表**：
   - 节点大卡进度条走 `CanvasStrip` 读取 CSS 变量，详情页图表走 `uPlot`；token 更新后 `clearCssColorCache()` 与重绘逻辑须能立即同步新色值。
4. **向后兼容老配置**：
   - 后端已存的 `theme_settings` 可能仍含 `matrixColorTheme: "eva" | "cyberpunk" | "divergence"` 或 `darkDepth: 60`；解析层须静默归并/忽略，不得抛出校验错误，也不再回写已废弃字段。

---

## 4. 实现方式与取舍（Approaches）

| 方式 | 做法 | 优点 | 代价 |
| --- | --- | --- | --- |
| **方式 1：Token 驱动 + 就地重塑现有样式表（已选定）** | 在 `tokens.css` 重建 Apple 双模色阶与简化语义 token；在现有 `surface.css`、`home.css`、`node-card.css`、`compact-node-card.css`、`mini-node-card.css`、`node-list.css`、`cost-summary.css`、`site-footer.css` 中就地清除 SAO 硬编码色值、外边框、阴影与 HUD 发光；清理 `eva/cyberpunk/divergence` 与 `darkDepth` UI 及死代码 | 完整保住现有路由、数据层、iPhone Duo 侧栏与测试契约；改动集中、回归风险低；显著精简 CSS 体积 | 保留 `.mao-*` 等既有 CSS 类名前缀（内部视觉完全换成 Apple 体系） |
| **方式 2：推倒重写全部样式与 JSX 类名** | 废除 `.mao-*` 及现有样式文件，重命名并重写所有页面标记与测试 | 类名无历史痕迹 | 改动面翻倍、易误伤既有响应式与 Duo 边界逻辑，无额外视觉收益 |

**选定结果**：采用 **方式 1**。

---

## 5. 详细设计规范（已确认项）

### 5.1 色彩与表面令牌（`src/styles/tokens.css`）

#### 浅色模式（`:root`, `:root[data-appearance="light"]`）
| 语义 | Token | 色值 | 说明 |
| --- | --- | --- | --- |
| 页面画布 | `--bg-0`, `--surface-bg` | `#ffffff` | Apple 官网纯白底 |
| 卡片基底 | `--surface`, `--node-card-bg` | `#f5f5f7` | Apple 标志性浅灰瓦片，无外边框 |
| 卡片悬停 | `--hover-bg` | `#ededf0` | 纯色阶微深，无边框/无阴影 |
| 嵌套/次级底 | `--surface-elev`, `--surface-sunken` | `#ededf0` / `#f5f5f7` | 卡片内标签/槽位用 `rgba(0, 0, 0, 0.055)` |
| 离线卡片 | 离线态底色 | `#f8f8fa` | 配合 `opacity: 0.58; filter: saturate(0.15)` |
| 顶栏磨砂 | `--nav-bg` | `rgba(255, 255, 255, 0.80)` | `backdrop-filter: saturate(180%) blur(20px)` |
| 发丝线 | `--hairline` | `rgba(0, 0, 0, 0.075)` | 仅用于顶栏底边、卡片内分区线、列表行分隔 |
| 主 / 次 / 弱文字 | `--text-primary` / `--text-secondary` / `--text-tertiary` | `#1d1d1f` / `#6e6e73` / `#86868b` | Apple Developer 官网标准三阶文字 |
| 品牌强调色 | `--accent-500` / `--accent-strong` | `#0071e3` / `#0066cc` | 按钮/进度条 `#0071e3`，文字链接 `#0066cc` |
| 语义状态色 | `--status-success` / `--status-warning` / `--status-error` | `#03a10e` / `#f56300` / `#ff3037` | 对应 `developer.apple.com` 官方状态色 |
| 轨道底色 | `--progress-bg` | `rgba(0, 0, 0, 0.075)` | 进度条/配额格/延迟空格统一底槽 |

#### 深色模式（`:root[data-appearance="dark"]`）
| 语义 | Token | 色值 | 说明 |
| --- | --- | --- | --- |
| 页面画布 | `--bg-0`, `--surface-bg` | `#000000` | Apple 官网纯黑底（默认即纯黑） |
| 卡片基底 | `--surface`, `--node-card-bg` | `#161617` | Apple Developer 深灰瓦片，无外边框 |
| 卡片悬停 | `--hover-bg` | `#1f1f21` | 纯色阶微亮，无边框/无阴影 |
| 嵌套/次级底 | `--surface-elev`, `--surface-sunken` | `#1d1d1f` / `#111112` | 卡片内标签/槽位用 `rgba(255, 255, 255, 0.075)` |
| 离线卡片 | 离线态底色 | `#111112` | 配合 `opacity: 0.58; filter: saturate(0.15)` |
| 顶栏磨砂 | `--nav-bg` | `rgba(22, 22, 23, 0.80)` | `backdrop-filter: saturate(180%) blur(20px)` |
| 发丝线 | `--hairline` | `rgba(255, 255, 255, 0.09)` | 仅用于顶栏底边、卡片内分区线、列表行分隔 |
| 主 / 次 / 弱文字 | `--text-primary` / `--text-secondary` / `--text-tertiary` | `#f5f5f7` / `#a1a1a6` / `#6e6e73` | Apple Developer 深色标准三阶文字 |
| 品牌强调色 | `--accent-500` / `--accent-strong` | `#2997ff` / `#0071e3` | 进度条/链接 `#2997ff`，实心主按钮 `#0071e3` |
| 语义状态色 | `--status-success` / `--status-warning` / `--status-error` | `#30d158` / `#ff9f0a` / `#ff453a` | Apple 系统深色语义色 |
| 轨道底色 | `--progress-bg` | `rgba(255, 255, 255, 0.09)` | 进度条/配额格/延迟空格统一底槽 |

### 5.2 无边框卡片原则
- **移除外层总览灰盒**：`.mao-dashboard-hero` 不再有独立灰底与外框，问候语直接落在页面画布上；下方 6 宫格指标卡（`.mao-stat-card`）与右侧集群状态卡（`.mao-progress-container`）各自作为独立的 `18px` 圆角无边框瓦片直接平铺在画布上。
- **全卡片零外框、零阴影**：`.mao-stat-card`、`.mao-progress-container`、`.server-card`、`.compact-node-card`、`.mini-node-card`、`.node-list`、`.assets-hero`、`.home-footer-capsule`、详情页 `InstancePanel`、设置页卡片、错误/私有门禁卡片全部采用 `border: 0; box-shadow: none;`。
- **悬停反馈**：统一通过 `background` 色阶切换（`#F5F5F7 → #EDEDF0` / `#161617 → #1F1F21`）表达可交互状态，不再加悬停边框、阴影或大幅位移。
- **内部子区块**：集群状态卡内的 `.mao-progress-section` 等嵌套区域改为以 `1px solid var(--hairline)` 分隔或极轻无边框色块，去掉双层套框感。

### 5.3 档位 1 色彩简化规则
1. **保留问候语渐变**：`DiaTextReveal` 保留在首页问候语昵称上，仅修正其宽度约束避免溢出。
2. **指标卡图标去彩**：顶部 6 宫格图标（`.mao-stat-icon-hud`）在浅/深色下统一为中性次要灰（`var(--text-secondary)`），完全移除 6 种彩色变量与深色 HUD 霓虹发光底框。
3. **常规进度条收敛 + 阈值告警**：
   - `DEFAULT_METRIC_COLORS` 中 `cpu` / `memory` / `disk` / `load` / `swap` 默认统一为 Apple 蓝（浅 `#0071e3` / 深 `#2997ff`）。
   - 在站长未手动覆盖该指标颜色时，进度条（CPU / 内存 / 硬盘 / 负载 / Swap）按使用率自动分级：`0–79%` 显示 Apple 蓝，`80–89%` 显示 `--status-warning`（橙），`>=90%` 显示 `--status-error`（红）；对应百分比数值在 `>=80%` 时同步着色提醒。若站长在取色器里为某指标手动指定了自定义色，则尊重自定义色。
4. **速率与流量收敛**：
   - 上行默认 `--accent-500`（Apple 蓝），下行默认 `--text-secondary`（中性灰，通过箭头区分方向，不再红蓝绿橙四档跳色）；速率热力默认色收敛为克制的单色/高负载提醒体系，同时保留取色器自定义能力。
   - **月流量配额条与老配置自动迁移**：
     - 新增默认的「Apple 极简（按占比单色阈值）」模式：`<80%` 填充 Apple 蓝、`80–89%` 为橙、`>=90%` 为红；
     - 兼容迁移：后端已保存的 `trafficSpectrumColors` 若缺失、或与旧默认 4 色（`#10b981 / #eab308 / #f97316 / #ef4444`）完全一致，均视为未自定义，**自动归并为新的 Apple 单色阈值模式**；仅当站长显式选用非旧默认的多段色谱（如 `icefire` / `marine` / 自定义 4 色）或手动切回多段色谱预设时才渲染多段热力条；
     - `ThemeManage.tsx`「状态光柱」默认档位切换为「Apple 极简」，原「经典 / 冰火 / 深海」保留为可手动切换的预设，点击「重置色彩」回到 Apple 极简，且导出 JSON 时默认模式不再写入旧 4 色对象。
5. **装饰性标签去彩**：
   - IPv4/IPv6 徽章（`.ip-stack-badge`）、价格芯片（`.dstatus-price-chip` / `.mini-node-price-tag`）、节点自定义标签（`.dstatus-tag-chip` / `.mini-node-tag`）全部改为无边框中性半透明底色（`--fill-tertiary`）+ 次要文字色，不再出现满屏绿/紫/粉/黄标签。
6. **保留真实运维语义色**：
   - 在线 / 离线状态点（绿 / 灰或红）；
   - 延迟柱与丢包柱（采用 Apple 语义色系映射的绿 / 黄绿 / 黄 / 橙 / 红）；
   - 临期 / 已过期续费提醒（橙 / 红）；
   - 离线集群状态徽章（橙/红）与全健康徽章（绿）。

### 5.4 顶栏与右侧悬浮快捷栏（规格 A）
- **顶栏（`.mao-top-nav-bar`）**：
  - 高度：桌面 `52px`，手机（`< 640px`）`48px`；
  - 材质：`background: var(--nav-bg); backdrop-filter: saturate(180%) blur(20px);`，仅底部保留 `1px solid var(--hairline)`（继续尊重 `--col-l / --col-r` 安全区与 Duo 摄像头避让）；
  - 品牌区：站点图标 `22px × 22px`（`border-radius: 6px`），站点标题 `.mao-nav-title` 桌面 **`20px`**（`font-weight: 600; letter-spacing: -0.015em`），手机 **`17px`**。
- **右侧快捷栏（`.floating-controls`）**：
  - 桌面与普通手机端**保持默认全部折叠**（仅显示展开箭头按钮）；
  - 按钮尺寸由 `36px` 收窄为 **`30px`**（桌面/手机一致，极窄屏 `<=360px` 为 `28px`），内部图标 `15px`，垂直居中对齐 `52px`/`48px` 顶栏；
  - 样式改为**无边框轻质圆钮**（浅色 `rgba(0,0,0,0.055)` / 悬停 `rgba(0,0,0,0.095)`；深色 `rgba(255,255,255,0.08)` / 悬停 `rgba(255,255,255,0.14)`）；
  - **外观切换按钮（实施者裁定）**：保留 `FloatingControls.tsx` 现有的单个 `30px` 圆形循环切换按钮（`system → light → dark`），不重建三段胶囊以保证窄屏宽度预算与 iPhone Duo 侧栏一致性，并同步清理 `surface.css` 中已废弃的 `.floating-controls-appearance` 死 CSS；
  - **iPhone Duo 侧边栏（`.has-side-column`）**：所有位置、尺寸、`48px` 按钮栏与 Liquid Glass 样式完全保持原样不动。

### 5.5 字号体系与防溢出规范
1. **全局卡片防线**：所有卡片（`.mao-stat-card`、`.mao-progress-container`、`.server-card`、`.compact-node-card`、`.mini-node-card`、`.assets-hero` 等）默认声明 `min-width: 0; overflow: hidden;`（仅 `.mao-stat-card.is-popover-open` 例外保持 `overflow: visible` 以容纳续费提醒浮窗）。卡片内部所有 flex/grid 文本子元素补齐 `min-width: 0`。
2. **6 宫格指标卡容器查询自适应**（根治 `12,158 Conn` 及 `¥2,480 / ¥5,600` 溢出）：
   - `.mao-stat-card` 启用 `container-type: inline-size;`；
   - `.mao-stat-value` 采用 `font-size: clamp(16px, 11.5cqi, 21px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;`；
   - `.mao-stat-unit` 与 `.mao-stat-slash-total` 采用 `font-size: clamp(11px, 6.5cqi, 13px);`，确保在桌面 3 列、中等屏、手机 2 列（`390px` 视口）下完整落于卡片内边距之内且绝不顶破右边界。
3. **问候语昵称防溢出**：`.dia-text-reveal-container` 增加 `max-width: 100%; overflow: hidden; text-overflow: ellipsis;` 替换无限制 `width: max-content`。
4. **节点卡与列表排版**：大卡速率字号收敛至 `16px–17px`、配额头与页脚信息行优先保数值完整（数值 `shrink-0`，次要文案/标签列 `min-width: 0; overflow: hidden; text-overflow: ellipsis`）。

### 5.6 全站子页面与旧 SAO 功能清理
- **首页筛选/排序/页脚**：
  - 地区栏与分组栏采用无边框 iOS 分段胶囊或纯色阶胶囊；排序控件改为无边框圆角胶囊；
  - 页脚胶囊（`SiteFooter` / `site-footer.css`）去掉外边框、阴影与 SAO 对角扫光动画，改为无边框纯色阶胶囊（`background: var(--surface)`），保留在线呼吸点、版本号与更新提示标签。
- **详情页（`Instance.tsx` / `InstanceDetails` / `InstancePanel` / `RangeSelector` / `LoadChart` / `PingChart`）**：
  - `InstancePanel` 与信息卡片全面去边框去阴影，改用 Apple `18px` 无边框卡片；时间范围选择器采用 iOS 分段胶囊；uPlot 网格线与文字统一用 `--hairline` 与 `--text-tertiary`，负载曲线默认色对齐简化后的 Apple 蓝/语义色。
- **资产页（`Assets.tsx` / `cost-summary.css`）**：
  - 资产总览卡 `.assets-hero` 去掉边框、渐变底与 220px 背景大水印，改为清爽的 Apple 无边框大字数据卡；账目列表/移动端卡片统一无边框 + 内部 `1px` 发丝线分隔；悬浮入口球同步极简 Apple 风格。
- **主题设置页（`ThemeManage.tsx`）与门禁页（`AccessError` / `PrivateSiteGate` / `TurnstileGate`）**：
  - 全部设置分组卡与控件统一无边框 Apple 表面；输入控件/开关采用 Apple 蓝焦点态；门禁卡片去掉外边框与重阴影。
- **清理旧 SAO 遗留项**：
  1. **彻底移除旧集群主题、旧开屏特效与旧 SAO/EVA 图案预设**：
     - 删除 `eva` / `cyberpunk` / `divergence` 集群配色主题（`home.css`、`ClusterHeatmap`、`ThemeManage.tsx`、i18n 及相关预设）；
     - 删除 `cyber-glitch` 与 `divergence-flux` 两种霓虹开屏特效，清理相关文案里的 SAO 描述；开屏特效收敛为清爽的 Apple 蓝色扫描动效（`laser-scan` 更名或保留平滑扫描语义 + 可选 `digital-rain` 以 Apple 蓝呈现）；
     - 删除 `matrixPatterns.ts` 中的 `"SAO"` 与 `"EVA"` 内置图案预设，将默认 `DEFAULT_PATTERN` 改为中性几何点阵（如居中菱形/波浪矩阵），保留站长自定义像素图案编辑能力；
     - `normalizeThemeSettings` 对老配置 JSON 中遗留的 `matrixColorTheme` / 废弃 `matrixBootEffect` 字段静默回退到默认值，不报错且导出时不再输出废弃值。
     - 集群矩阵保留「经典 / 全节点视图」与简洁的 Apple 语义配色（绿/红/蓝）。
  2. **移除暗色深度（`darkDepth`）UI 与逻辑**：
     - 取消深色模式深度调节（默认深色即为纯黑 `#000000`）；
     - 清理 `ThemeManage.tsx` / `MetricColorPicker.tsx` / `tokens.css` / `index.html` 首帧缓存中对 `--dark-depth` 的渲染依赖；`useMetricColors.ts` 对后端旧 `darkDepth` 字段静默忽略，不再输出到新配置中（同步清理/更新 `useMetricColors.test.ts`）。

---

## 6. 留给实施阶段（Builder）自主决断的细节

以下实现细节无需再次打扰用户，由实施者在计划与编码阶段按上述规范合理处理：
- 详情页 uPlot 多曲线（多条 Ping 线路、CPU/RAM/Swap/Disk 同图时）的具体区分色表（保持 Apple 系统高质感低饱和色系即可）；
- 现有 `home.css` / `surface.css` 中冗长重复规则的合并与精简顺序；
- `CompactNodeCard`、`MiniNodeCard` 与 `NodeListView` 内部具体的间距、行高微调；
- 涉及移除 `darkDepth` / `matrixColorTheme` 旧枚举的单元测试更新与新增的视觉契约测试；
- 在 `preview` 分支完成并通过 `npm run typecheck`、`npm run lint`、`npm test`、`npm run build` 及本地 `?mock=1` 浏览器双模验收。
