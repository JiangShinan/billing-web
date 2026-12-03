# feat/export-page 自查截图（导出收口：5a–5c「全部导出」+ 5f/5g + 每月备份提醒）

WebKit，@2x，时钟固定 2026-11-30 12:40（+08），demo.json 10 条（最早 11-01，满足提醒条件）；5b 用 1,200 条合成数据（脚本把分批之间的 0ms 让步拉长到 500ms 才截得到进度）。
脚本：`node shoot.mjs <port>`（先 `pnpm build`，用 dist 起服务）。检查结果见 geometry-report.json（3 机型 × 11 项全部通过）。

**rebase 到 142a53b 之后补充**（更新提示条是占位布局：`.app` 竖向，提示条一行，下面是滚动区）：`node shoot-banner.mjs`（先 `E2E_PORT=<端口> npx playwright test --project=sw-update-build` 在 /tmp 构建 e2e-v1/e2e-v2；脚本在 4643 起服务，部署新版触发提示条）。检查结果见 banner-report/geometry-report.json（3 机型全部通过）。

| 文件 | 内容 |
| --- | --- |
| *-1-me-reminder | 「我的」顶部每月备份提醒（黛青轻提示：去备份 / 本月不再提醒）；卡片里「每月备份提醒」开关 |
| *-2-me-export | 唯一的「全部导出」；恢复按钮「从 JSON 恢复（合并，不覆盖）」 |
| *-2b-me-bottom | 滚到底：恢复说明（只合并、不覆盖）与版本行 |
| *-3-5a-choose / 3b-5a-json | 5a 选格式（CSV 默认 / JSON），将导出、时间跨度、文件名说明；没有范围选择 |
| *-8-5b-generating | 5b 生成中：底部「正在生成 CSV · 已处理 x / N 条」+ 进度线 +「取消」，选项变灰 |
| *-4-5c-ready / 9-5c-big | 5c 已生成：文件卡、两步说明、「分享…」、文字链「下载没反应？查看并复制内容」、「重新选择」 |
| *-7-5c-expired | 另一个标签页记了一笔 → 「已过期」，主按钮「重新生成」，文字链隐藏 |
| *-5-5f-preview-csv | 5f 全屏导出页（盖住 Dock） |
| *-6-5g-copied | 5g toast「已复制全部（10 条）」不挡「复制全部」 |

偏离高保真的地方：主按钮用 v1.3 墨底（高保真 5a/5c 是 v1.2 的朱红）；「格式」小标题用 sans 700（「格」「式」不在衬线子集里）。

| *-10-me-banner-top | 「我的」顶部带提示条：h1、「分类管理」、备份提醒都在提示条下沿之下 |
| *-11-me-bottom-banner | 「我的」带提示条滚到底：恢复说明、关于、版本行在提示条与 Dock 之间 |
| *-12-5a-with-banner | 导出页 5a，此时顶部有提示条：导出页是全屏层（z 60），盖住提示条与 Dock，页头在刘海区下方 |
| *-13-5g-toast-with-banner | 同上状态下 5g：toast 在底栏锚点上方，不挡「复制全部」 |
| *-14-5a-no-banner | 点「稍后」收起提示条后的导出页 5a（页头位置与有提示条时完全一致） |

返回键（`.xpg-back`）原来被 h1 行盒盖住下沿 4px（实际点击区 40 高），已抬到页头上面（position: relative; z-index: 1），实际点击区 ≥44。
