# feat/category-edit 自查截图（分类管理 + 分类编辑面板 + checkCategoryChange）

> 记账App-开发 ｜ 2026-12-03（UTC+8）｜ WebKit，SE 375×667 / 14 390×844（safe 47/34）/ 15 Pro Max 430×932（safe 59/34），@2x，256 色压缩。示例数据 = `app/tests/fixtures/demo.json`。
> 复现：`cd app && pnpm build && node scripts/serve.mjs 4612 &`，然后 `node design/redesign/impl/category-edit/shoot.mjs 4612`（几何结果在 `geometry-report.json`，三机型 48 项全过）。

| 文件（`<机型>-…png`） | 内容 |
|---|---|
| 0-me-entry | 「我的」新增「记账 › 分类管理」入口（滚到底） |
| 1-list-expense / 2-list-bottom | 分类列表；滚到底「新增分类」完整停在 Dock 上方 |
| 3-new-expense / 4-new-duplicate | 新增面板；重名「已有「餐饮」」+ 禁用保存 |
| 5-edit-food / 6-seal-picker | 编辑面板（顶栏只读「支出分类」、显示开关、上移/下移、删除）；印章字选择 |
| 7-moved-toast | 下移后切到手动顺序，toast 在面板上方 |
| 8-delete-confirm | 有账目的分类删除 → L2 确认单（§11.5 文案） |
| 9-hidden-section / 10-deleted-undo | 「已隐藏（1）」分节；0 笔分类 L1 直接删 + 撤销 |
| 11-edit-system | 系统分类：无删除、无显示开关，底部说明「系统分类，用来兜底，不能删除或隐藏」 |
| 12-list-income / 13-new-income | 收入页签；「新增收入分类」 |

自查项：Dock 遮挡（滚到底最后一行中心可点）、名称/次行/面板标题不折行、页面/面板/确认单所有控件热区 ≥ 44、toast 不盖面板、手动顺序后记一笔面板按列表顺序。

与规范的差异（未做 / 改动）：
- §11.2 **拖动排序未做**，先用编辑面板的「上移 / 下移」（规范里的无障碍替代路径）；行右侧是 chevron，不是拖动手柄。排序模式 Q8（自动 / 手动、恢复自动排序 + 撤销）已做，存本机 settings。
- 「我的」入口所在分节标题用「记账」（「设置」的「置」不在 JZ Serif 子集里）。
