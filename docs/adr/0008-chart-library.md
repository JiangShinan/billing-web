# ADR-0008：统计图表——自绘 SVG 组件，不引入图表库；统计页懒加载

- 状态：已接受（PM 于 2026-11-30 拍板）
- 日期：2026-11-30（UTC+8）
- 决策人：前端 bot，PM 复核；设计 bot 确认视觉
- 关联：US-24（分类环形图）、US-26（按日柱状图）、US-27（对比上月）；PRD 8（首包 ≤ 200 KB、1 万条月统计 ≤ 300 ms）；`design/design-system.md` 2.1 图表序列；`design/mockups/screens/A-stats.png`、`design/mockups/shared/charts.js`；`docs/09-iter1-frontend-plan.md` 第 6 节

## 背景
迭代 1 只需要两种图：分类占比环形图（≤ 12 段 + 排行）、本月按日柱状图（≤ 31 根，点柱子显示当日金额，虚线日均）。样稿 A 是纸本手账风格：无阴影、细线、传统颜料色、宋体数字。约束：首包 JS gzip ≤ 200 KB（现 105.7 KB），离线可用，iPhone 触控（点击区域 ≥ 44pt），读屏可读。

## 备选方案
体积 = 与 app 同版本 Vite 8.4 + React 19.3 打包“一个环形图 + 一个柱状图”的最小用例后，相对“仅 React”基线的 gzip 增量（tree-shaking 后的真实代价）；括号内为 bundlephobia 全包 min+gzip。测量日期 2026-11-30（UTC+8），脚本 `/workspace/jizhang-bench/measure.mjs`。

| 方案 | 版本 | 实测 Δgzip | bundlephobia 全包 gzip | 优点 | 缺点 | 风险 |
|---|---|---|---|---|---|---|
| 自绘 SVG（React 组件） | — | **+0.5 KB** | — | 与样稿 `charts.js` 同算法，像素级贴合 A 风格；无障碍、触控完全可控 | 要自己写 tooltip / 交互 / 测试 | 低：只有两种图 |
| d3-shape + 自绘 | 3.2.1 | +4.4 KB | 8.3 KB | arc 路径（圆角、间隙）现成 | 仍需自写其余部分；环形图用 stroke-dasharray 已够 | 低 |
| visx（shape/scale/group） | 4.0.0 | +14.9 KB | 10.5 KB（仅 @visx/shape） | React 风格原语 | 价值主要是 scale，本场景用不到 | 低 |
| uPlot | 1.6.32 | +21.2 KB（仅柱状） | 21.3 KB | 时间序列极快 | **没有饼/环形图**，仍要自绘环形；Canvas，读屏要另做 | 中 |
| Chart.js（按需注册 Doughnut/Bar） | 4.6.2 | +54.6 KB | 69.0 KB | 功能全、文档好 | Canvas；样式要大量覆写；读屏要另做 | 中 |
| Recharts | 3.11.3 | +114.4 KB | 173.4 KB | React 声明式 | 太大；放首包会吃掉一半以上余量 | 高（体积） |
| ECharts 按需（Pie+Bar+Grid+Tooltip+SVGRenderer） | 6.1.0 | +169.4 KB | 359.3 KB | 功能最全 | 即使按需也超出剩余预算；懒加载也拖慢离线首开统计页 | 高（体积） |

## 决策
统计图用自绘 SVG React 组件（`DonutChart`、`DailyBars`），不引入图表库；统计页整体用 `React.lazy` 拆成独立 chunk，并由 Service Worker 预缓存。

## 理由
1. 两种图形状简单，样稿已经用约 25 行 SVG 实现（`design/mockups/shared/charts.js`），自绘版本增量 0.5 KB，可控性最高。
2. 首包余量 94 KB（200 − 105.7）。最轻的成熟库 Chart.js 也要 +54.6 KB，ECharts 按需 +169.4 KB 会直接超预算。
3. SVG 是 DOM：每段可以加 `<title>`、`role`、`aria-label`，也可以配一张等价数据表，比 Canvas 库好做无障碍；颜色直接用 design tokens（CSS 变量），深色模式不用改代码。
4. 计算（占比、最大余数法凑 100%、日均、对比上月）放在 `src/core/stats.ts` 纯函数里先写测试，图表组件只负责画。

## 后果
- 正面：几乎零体积；风格一致；无第三方依赖要审计。
- 负面 / 技术债：tooltip、点选、拖动刷选要自己写和测（估 3～4 小时）；以后要做年度视图、折线等复杂图时，可能要重新评估。
- 后续动作：写 `DonutChart`、`DailyBars`、`ChartLegend` + 单测（快照 + 交互）；体积门禁增加“统计 chunk ≤ 20 KB gzip”的检查。

## 回滚 / 退出策略
图表组件对外只接收 `{ label, value, color }[]` 这类纯数据。如果以后需要复杂图表，可以在统计 chunk 内换成 Chart.js（+54.6 KB，只进懒加载 chunk，不影响首包），页面代码只改图表组件内部，代价约半天。
