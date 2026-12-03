# feat/export-page 自查截图（5f / 5g 全屏导出页）

WebKit，@2x，时钟固定 2026-11-30 12:40（+08），demo.json 10 条；第 6 张导入 1,200 条合成数据。
脚本：`node shoot.mjs <port>`（先 `pnpm build` 并用 dist 起服务），检查结果在 geometry-report.json（3 机型 18/18 通过）。

| 文件 | 内容 |
| --- | --- |
| *-1-me-entry | 「我的」导出区：文件准备好后出现常驻入口「下载没反应？查看并复制内容」（热区 ≥44） |
| *-2-me-bottom | 滚到底，Dock 不挡内容 |
| *-3-preview-json | 5f 全屏导出页（JSON），盖住 Dock，Safari 提示，复制全部在 Home 指示条上方 |
| *-4-preview-csv | 切到 CSV：内容与 CSV 文件逐字节一致（BOM + CRLF） |
| *-5-copied-toast | 5g 复制后 toast「已复制全部（10 条）」在按钮上方，不重叠 |
| *-6-big-csv-scrolled | 1,210 条，上下左右滚动；读屏名带千分位 |

实现要点：内容区用 `role="textbox"` 只读容器包 `<pre>`（textarea 会把 CRLF 规范成 LF）；复制失败时全选内容并提示长按拷贝；Escape / 关闭 返回并把焦点还给入口。
