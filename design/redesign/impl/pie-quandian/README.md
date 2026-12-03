# 环形图 丙 · 古籍圈点：边界截图

由 `app/tests/e2e/stats-donut.spec.ts` 生成：`PIE_SHOTS=<dir> npx playwright test tests/e2e/stats-donut.spec.ts`，WebKit，固定时间 2026-12-03 12:30（UTC+8）。截图前同一条用例先跑完全部 DOM 几何断言。

- 设备：`se` 375×667 @2x（无安全区）、`iphone14` 390×844 @3x（安全区 47/34）、`iphone15pm` 430×932 @3x（59/34）。
- 数据：`single` 单一分类；`tiny` 99.9% + 0.1%；`many` 12 个分类（合并成 6 + 其他）；`smalls` 98% + 4×0.5%；`big` 七位数金额；`normal` 6 个分类。
- 状态：`plain` 未选中；`sel-last` 选中最小一段；`sel-first` 选中第一段（只有放大图）。
- `<设备>-<数据>-<状态>.jpg`：整屏（@3x 的缩到 2/3，JPEG 82）。
- `zoom3x-<设备>-<数据>-<状态>.png`：环形图区域按设备像素截取后再最近邻放大 3 倍（256 色），用来看缝隙、错位和重叠。
