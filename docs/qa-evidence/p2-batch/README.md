# P2/P3 批次对比图（暂停前留存）

来源：`/workspace/jizhang-shots/p2-batch/`（未入库的 Playwright 对比截图与度量）。拍摄时间约 2026-11-30 12:15–12:37（Asia/Shanghai，UTC+8），三机型均为 WebKit 模拟：iPhone SE、iPhone 14、iPhone 15 Pro Max。合成数据（餐饮 ¥35.00 等），无真实账单。

只收入修改前（`before`）与该条目最终态（源目录里的 `after5`，本目录改名为 `after`；第 6 项只有一轮 `after`）。同一条目下的中间态 `after` / `after3` 多为迭代过程重复或未完成画面，未入库。`4-toast-duration` 源目录里那组更大的 `after-*.png` 拍的是「我的」页复制版本号（属第 6 项场景），不是时长对比，已排除。

同级还看过 `empty-state/`、`font/`、`p1-fixes/`、`version/`：P1 与空状态已有部分在 `docs/qa-evidence/m3/`，字体与版本行可分别对照 07e / 第 6 项，本批不再重复入库。合计约 4.4 MB。

## 1-toast-anchor（toast 抬到面板上方，操作可点）

对应提交：`407b695` fix(ui): raise toast above any bottom panel so actions stay tappable。

| 文件 | 机型 | 用途 |
|---|---|---|
| `before-iphonese.png` / `after-iphonese.png` | iPhone SE | 删除确认底部面板打开时，修改前 toast 挡住「取消」；修改后 toast 抬到面板上方 |
| `before-iphone14.png` / `after-iphone14.png` | iPhone 14 | 同上 |
| `before-iphone15pm.png` / `after-iphone15pm.png` | iPhone 15 Pro Max | 同上 |

## 2-hit-targets（排印控件扩大到 44pt 点击区域）

对应提交：`2f0d9d4` fix(ui): expand typography controls to a 44pt hit target。首轮 `after` 与 `before` 像素相同（尚未体现），此处用最终 `after5`。视觉差异较小，几何数据见 `../after5-metrics.json` 的 `hit` 字段。

| 文件 | 机型 | 用途 |
|---|---|---|
| `before-iphonese.png` / `after-iphonese.png` | iPhone SE | 记一笔面板排印/类型控件点击区域前后对比 |
| `before-iphone14.png` / `after-iphone14.png` | iPhone 14 | 同上 |
| `before-iphone15pm.png` / `after-iphone15pm.png` | iPhone 15 Pro Max | 同上 |

## 3-keyboard-and-error-copy（小屏键盘上方露出渠道/备注 + 保存失败文案）

两处修改落在同一组最终截图里，只存一份避免重复：

- `795cf9f` fix(ui): keep channel and note visible above the keypad on small screens
- `58e01c2` fix(ui): map save errors to human copy, keep details in the log

| 文件 | 机型 | 用途 |
|---|---|---|
| `before-iphonese.png` / `after-iphonese.png` | iPhone SE | 修改前：渠道/备注被键盘顶掉，失败文案含 `QuotaExceededError` 技术细节；修改后：渠道与备注露在键盘上方，文案改为「手机存储空间不足…」 |
| `before-iphone14.png` / `after-iphone14.png` | iPhone 14 | 同上 |
| `before-iphone15pm.png` / `after-iphone15pm.png` | iPhone 15 Pro Max | 同上 |

## 4-toast-duration（无撤销的 toast 约 2 秒后消失）

对应提交：`f056052` fix(ui): give toasts a per-item duration, 2s without undo。截图只说明「已记」toast 仍出现；时长以 `after-timing.json` 为准（约 1.5s 仍可见，约 1.9s 已消失）。

| 文件 | 机型 | 用途 |
|---|---|---|
| `before-iphonese.png` / `after-iphonese.png` | iPhone SE | 明细页「已记」toast 画面（时长本身看 json） |
| `before-iphone14.png` / `after-iphone14.png` | iPhone 14 | 同上 |
| `before-iphone15pm.png` / `after-iphone15pm.png` | iPhone 15 Pro Max | 同上 |
| `after-timing.json` | 三机型 | 可见/消失毫秒数 |

## 6-version-toast（「我的」页版本号不被 toast 挡住）

对应提交：`488220a` fix(ui): keep Me-page version line clear of the toast。附 `before-metrics.json` / `after-metrics.json`。

| 文件 | 机型 | 用途 |
|---|---|---|
| `before-iphonese.png` / `after-iphonese.png` | iPhone SE | 复制版本号后，修改前 toast 挡住版本行；修改后 toast 抬到版本行上方，版本号仍可见 |
| `before-iphone14.png` / `after-iphone14.png` | iPhone 14 | 同上 |
| `before-iphone15pm.png` / `after-iphone15pm.png` | iPhone 15 Pro Max | 同上 |

根目录 `after5-metrics.json` 是第 1–5 项最终态的点击区域与文案度量，供对照。
