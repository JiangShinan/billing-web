# 迭代 1 前端技术方案（US-08 ~ US-29）

> 作者：前端 bot ｜ 日期：2026-11-30（UTC+8）｜ 状态：已由 PM 拍板（2026-11-30）
> 关联：`02-prd.md`（5.1、7.1~7.8、8、9）、`03-user-stories.md`（迭代 1）、`04-team-playbook.md`（3.2、4）、`design/design-system.md`、`design/mockups/screens/A-stats.png`、`A-budget.png`
> ADR：[ADR-0007 状态管理](adr/0007-frontend-state-management.md)（已接受）、[ADR-0008 图表方案](adr/0008-chart-library.md)（已接受）
> 本文只是方案，没有改功能代码。

---

## 0. 顶尖前端工程师会怎么做（检查清单）及本方案如何做到

| # | 顶尖做法 | 本方案如何做到 |
|---|---|---|
| 1 | **先量后选**：依赖选型用自己项目的构建链实测体积，不凭印象 | 用与 app 相同的 Vite 8.4 + React 19.3 给 7 个图表方案、3 个状态方案、拖拽库、路由库各打一个最小包，测 gzip 增量，再拿 bundlephobia 全包数据对照（第 6 节、ADR-0008） |
| 2 | **性能预算先行**：首包 ≤ 200 KB 是门禁，不是愿望 | 基线 105.7 KB；新页面按路由懒加载；门禁改成“首包 ≤ 200 KB + 首包较基线增量 ≤ 25 KB + 每个懒加载 chunk ≤ 20 KB”（第 9.3 节） |
| 3 | **本地优先，数据只有一个来源**：IndexedDB 是唯一读写源，写入失败必须看得见 | 沿用 `useLive`（liveQuery），不加全局 store（ADR-0007）；所有写入集中在 `db.ts`，失败一律进错误条 |
| 4 | **为迭代 2 的同步留好路**：软删除、单调 `updated_at`、`device_id`、迁移可回放 | 第 4 节：所有删除都写墓碑；每次写入都刷新 `updated_at`/`device_id`；Dexie v2 只加表不改字段，配升级测试 |
| 5 | **钱算对**：整数分、阈值比较不用浮点、百分比凑满 100% | `core/budget.ts`、`core/stats.ts` 纯函数先写测试（TDD），阈值用 `used*100 >= amount*80` 整数比较，占比用最大余数法 |
| 6 | **每个故事一条纵向切片**：先 P0，小 PR，带截图 | 任务表按里程碑排，P0 先行，每个故事一个 PR（第 11 节） |
| 7 | **真机思维**：iOS 主屏 PWA 的坑先列出来 | 列出分享需要用户手势、standalone 下 `<a download>` 不可靠、无返回键、懒加载 chunk 在更新后丢失这四个坑，并给出对策（第 7、8 节） |
| 8 | **无障碍不是收尾工作**：44pt 点击区、读屏、系统字号放大 | 柱状图做整列命中区 + 拖动选择；图表配等价列表；左滑删除保留“点行 → 操作单”作为可访问替代（第 3、6 节） |
| 9 | **测试金字塔 + WebKit**：规则用单测，主路径用 WebKit E2E | 第 9 节：Vitest 参数化测试覆盖三档预算等；Playwright `iphone-webkit` 每个 P0 故事至少一条 |
| 10 | **不确定就问，不扩大范围** | 第 10 节列出 12 个待 PM / 设计确认的点，未确认前按“默认做法”栏实现，改起来成本低 |

---

## 1. 现状基线（2026-11-30 11:15 UTC+8 实测）

| 项 | 现状 |
|---|---|
| 仓库 | git 仓库只在 `app/`（7 个提交，最新 `2de3672 docs: README; chore: rebuild`）。`docs/`、`design/` 不在 git 里。工作区有一处别人未提交的改动：`package.json` / `pnpm-lock.yaml` 新增 `@axe-core/playwright`（可能是 QA 加的），本方案没动它 |
| 技术栈 | React 19.3.1、Vite 8.4.0、TypeScript 7（strict）、Dexie 4.4.7、vite-plugin-pwa 2.0（generateSW，`registerType: 'prompt'`）、workbox-window 7.4；测试 Vitest 5.1 + fake-indexeddb，Playwright 1.65（`iphone-webkit` 冒烟 + `chromium-sw` 离线） |
| 目录 | `src/core`（纯函数：money、time、ulid、summary、categories、types）、`src/db.ts`（Dexie v1：transactions / categories / budgets / settings）、`src/backup.ts`（JSON/CSV 导出、LWW 合并恢复、`saveFile` 分享/下载）、`src/hooks.ts`（`useLive`、`useNow`）、`src/components`（RecordSheet、RowActions、TxRow、Toast、Icon）、`src/pages`（LedgerPage、MePage、ComingSoon） |
| 路由 / 状态 | 无路由库，`App.tsx` 用 `useState<Tab>` 切页；数据全部经 `useLive` 订阅 IndexedDB；toast 只有一个槽位 |
| 构建产物 | 入口 `index-*.js` 344.2 KB min / **105.7 KB gzip（首包）**；懒加载 `workbox-window` 2.1 KB、`virtual_pwa-register` 0.6 KB；CSS 3.4 KB gzip；字体 `jz-serif.woff2` 16.3 KB；预缓存 20 项 411.8 KiB |
| 预算余量 | 200 − 105.7 = **94.3 KB gzip** |
| 测试 | `vitest run`：6 个文件，141 通过 + 3 个预期失败；E2E 12 条（US-01~07 + 删除撤销 + 持久化 + 离线） |
| 与迭代 1 相关的已有能力 | 软删除 + 撤销（M3 已有，从操作单删除）；`datetime-local` 改时间、渠道沿用上一次、备注、`+ −` 算式（RecordSheet 已有）；`exclude_from_stats` 字段与汇总口径已有，但没有开关；新版本提示（sticky toast）已有雏形；JSON/CSV 导出与“分享优先、下载兜底”已有 |
| 已知缺口 | 没有 ESLint / Prettier（团队规范要求）；`settings` 表没有同步字段；`setDeleted` 不更新 `device_id`；JSON 备份只含 3 类数据（US-29 要 5 类） |

---

## 2. 故事 → 页面 / 组件映射

图例：🆕 新增 ｜ ♻️ 改造 ｜ ✅ M3 已基本实现，只补验收与测试。

| 故事 | 优先级 | 页面 / 入口 | 组件与模块 | 状态 |
|---|---|---|---|---|
| US-08 新版本提示 | P1 | 全局 | 🆕 `UpdateBanner`（与 toast 分开，记一笔面板打开时先不显示）；♻️ `main.tsx` 回到前台时调 `registration.update()` | 雏形已有 |
| US-09 编辑记录 | P0 | 明细 → 点行（操作单已去掉，点行直接进“改一笔”） | ♻️ `RecordSheet` 增加 `mode: 'create' \| 'edit'`（按高保真 01-edit：预填并整段选中、标题“改一笔”、改动确认、保存后 toast “已修改 · 撤销”，撤销恢复整条快照）；底部“删除这笔” | 🆕 |
| US-10 删除与撤销 | P0 | 明细 | 🆕 `SwipeRow`（左滑露出“删除”，阈值 / 回弹 / 全滑删除，按 02-swipe-delete）；两个备用入口（P0 验收）：每行紧跟一个只给读屏的“删除”按钮（sr-only）、编辑面板底部弱化的“删除这笔”；删除后焦点移到 toast“撤销”（见 3.4）；♻️ `TxRow`；`Toast` 撤销 | 撤销 ✅、左滑 🆕 |
| US-11 修改日期时间 | P0 | 记一笔 / 修改 | `RecordSheet` 的时间 chip（已有）在编辑模式复用 | ✅ |
| US-12 备注与渠道 | P1 | 记一笔 / 修改 | 已有；编辑时**不**改写 `last_channel` | ✅ |
| US-13 算式键盘 | P2 | 记一笔 | `core/money` 已有测试 | ✅ |
| US-14 不计入统计 | P1 | 记一笔 / 修改；明细行 | ♻️ `RecordSheet` 增加开关 chip；♻️ `TxRow` 显示“不计入”小标 | 🆕 |
| US-15 切换月份 | P1（Q12） | 明细（统计、预算共用） | 🆕 `MonthSwitcher` + `MonthGrid`（年月网格，PM 已裁定，7A.1 列表作废）；🆕 `ViewMonthProvider` | 🆕 |
| US-16 新增 / 编辑分类 | P0 | 我的 → 分类管理 | 🆕 `CategoryManagerPage`（支出 / 收入两段）、🆕 `CategoryEditSheet`（名称、印章字） | 🆕 |
| US-17 排序与隐藏 | P1 | 分类管理 | 🆕 `SortableList`（长按拖动，自写 pointer events）+ 每行“上移 / 下移”按钮作为无障碍替代；隐藏开关 | 🆕 |
| US-18 删除分类（软删除） | P0（Q12） | 分类管理 | 🆕 `CategoryDeleteSheet`（选目标分类 → 确认）；`db.deleteCategory(id, targetId)` 单事务 | 🆕 |
| US-19 设置总预算 | P1（PM 12:00） | 预算 | 🆕 `BudgetPage`、🆕 `BudgetEditSheet`（复用 Keypad，提示“从本月起生效”） | 🆕 |
| US-20 设置分类预算 | P1 | 预算 → 分类预算 | `BudgetEditSheet`（分类模式）+ 合计超出提示 | 🆕 |
| US-21 预算进度 | P1（PM 12:00） | 预算；明细概览卡 | 🆕 `ProgressBar`（含“时间进度”刻度，见样稿 A-budget）、🆕 `BudgetRow`；♻️ 概览卡增加“预算剩余 / 已用 y%”（PRD 5.1、5.2） | 🆕 |
| US-22 跨阈值提示 | P1（PM 12:00） | 记一笔保存后 | `core/budget.crossings()`；🆕 `budget_alerts` 表；♻️ `Toast` 支持第二行说明 | 🆕 |
| US-23 日均可花 | P2 | 预算 | `core/budget.dailyAllowance()` | 🆕 |
| US-24 分类环形图 | P1（PM 12:00） | 统计（懒加载） | 🆕 `StatsPage`、🆕 `DonutChart`、🆕 `CategoryRanking`（印章 + 进度线，见样稿 A-stats） | 🆕 |
| US-25 下钻 | P1 | 统计 → 点分类 | 🆕 `CategoryTxList`（复用 `groupByDay` + `TxRow`，顶部显示合计） | 🆕 |
| US-26 按日柱状图 | P1 | 统计 | 🆕 `DailyBars`（整列命中区、拖动刷选、虚线日均）+ 选中说明行 | 🆕 |
| US-27 对比上月 | P1 | 统计 | `core/stats.compare()`；总额行 + 排行每行的 ±金额 | 🆕 |
| US-28 导出 CSV | P0 | 我的 → 导出 | 🆕 `ExportPanel`（只有“全部导出”；先生成，再分享 → 下载 → 主屏全屏预览“复制全部”，高保真 5a~5g）；🆕 `ExportPreview`；♻️ `buildCsv`（公式注入防护） | 改造 |
| US-29 导出 JSON | P0 | 我的 → 导出 | ♻️ `buildBackup` schema 2（5 类数据）；♻️ `restoreBackup` 兼容 schema 1 | 改造 |

---

## 3. 组件拆分

### 3.1 目标目录（与现有结构对齐，只加不搬）

```
src/
  core/                    纯函数，迭代 2 迁到 packages/core
    money.ts time.ts ulid.ts summary.ts categories.ts types.ts   （已有）
    budget.ts      🆕 当月预算解析、已用、档位、跨阈值、日均可花、分类预算合计校验
    stats.ts       🆕 分类占比（最大余数法）、按日序列、对比上月、日均
    category.ts    🆕 名称校验（同类型不重名、去空格、长度）、印章字默认取首字
    csv.ts         🆕 从 backup.ts 拆出：转义 + 公式注入防护
  db.ts            ♻️ v2 schema；写入函数集中在这里（或拆 repo/tx.ts、repo/category.ts、repo/budget.ts）
  backup.ts        ♻️ schema 2、准备文件与分享分离
  hooks.ts         ♻️ 增加 useViewMonth、useNav、useToast
  app/             🆕 AppShell.tsx（原 App.tsx 拆出）、providers.tsx、nav.ts（导航栈 + history 同步）
  components/
    RecordSheet.tsx ♻️（create / edit 模式、不计入开关）  TxRow.tsx ♻️  RowActions.tsx ♻️  Toast.tsx ♻️（队列 + 第二行）
    Keypad.tsx      🆕 从 RecordSheet 拆出，BudgetEditSheet 复用
    SwipeRow.tsx  MonthSwitcher.tsx  ProgressBar.tsx  Seal.tsx  Sheet.tsx（通用底部面板）  UpdateBanner.tsx   🆕
    charts/DonutChart.tsx  charts/DailyBars.tsx  charts/Legend.tsx   🆕（只被统计 chunk 引用）
  pages/
    LedgerPage.tsx ♻️（MonthSwitcher、概览卡加预算）  MePage.tsx ♻️（入口：分类管理、导出）
    BudgetPage.tsx  StatsPage.tsx  CategoryTxList.tsx  CategoryManagerPage.tsx  ExportPage.tsx  🆕
```

### 3.2 导航
- 不引入 react-router（实测 +29.5 KB gzip，见 6.3）。用一个很小的导航栈：`{ tab, stack: Screen[] }`，`Screen = 'categories' | 'export' | { kind: 'category-tx', categoryId, month }`。
- 进入子页时 `history.pushState`，监听 `popstate` 出栈：Mac 浏览器的返回键、Android 返回手势都能用。iOS 主屏 standalone 模式没有浏览器返回按钮，所以每个子页左上角都有“‹ 返回”。
- 4 个 Tab 页仍然按需挂载（与现在一样），离开即卸载，liveQuery 订阅随之释放。

### 3.3 懒加载切分

| chunk | 内容 | 预计 gzip | 加载时机 |
|---|---|---|---|
| 首包 | 壳、明细、记一笔（含编辑）、SwipeRow、MonthSwitcher、预算核心计算（概览卡要用）、Toast、UpdateBanner | 105.7 → 约 115～120 KB | 启动 |
| `stats` | StatsPage、CategoryTxList、charts/*、core/stats | ≤ 12 KB | 点“统计”，且空闲时用 `requestIdleCallback` 预取 |
| `budget` | BudgetPage、BudgetEditSheet、ProgressBar | ≤ 8 KB | 点“预算”，空闲预取 |
| `settings` | CategoryManagerPage、SortableList、分类编辑 / 删除面板、ExportPage | ≤ 10 KB | 进入子页 |

所有 chunk 都在 Workbox `globPatterns: **/*.js` 里，安装后都会预缓存，离线也能打开（第 8 节）。

---

### 3.4 删除的三个入口、读屏与焦点（P0 验收，高保真 9e5fe87 + 设计审阅）
- 三个入口：左滑删除键、编辑面板底部“删除这笔”、每行的读屏“删除”按钮，都调同一个 `setDeleted()`，给同一条 5 秒撤销 toast。
- 读屏按钮：iOS 上 Web 内容没有可用的 VoiceOver custom action（`aria-actions` 在 iOS 27 Safari 里仍是默认关闭的功能标志），所以每行里直接放一个 `sr-only` 的 `<button>`，`aria-label` 带分类和金额（如“删除 餐饮 支出 28 元”）。DOM 上紧跟在它那一行的主按钮后面，焦点顺序就是“行 → 删除 → 下一行”。不加 `aria-hidden`，不设 `tabindex=-1`。
- 焦点：删除后（三个入口一样）焦点移到 toast 的“撤销”按钮，不能跳回列表顶部；编辑面板里删除时，面板先关、再聚焦“撤销”。点撤销后焦点回到恢复的那一行；toast 到时消失时焦点放到相邻的一行（优先下一行，没有就上一行，列表空了就放到列表标题）。实现：`Toast` 增加 `focusOnShow` 和 `onDismiss(reason)`，`LedgerPage` 删除前记下相邻行的 id，用 `data-tx-id` 找回 DOM 再 `focus()`。
- 测试：Playwright 断言 `document.activeElement`（删除后是“撤销”，撤销后是原行，超时后是相邻行）和 Tab 顺序；axe 检查 sr-only 按钮有名字。VoiceOver 实机由 QA 核对。

### 3.5 空状态插画（设计审阅已通过）
- S1 / S2 插画替换现在的虚线印章：沿用 3168ea1 的 `EmptyState` 容器和上下 2:3 的留白比例，插画 160pt，布局不再改。
- 插画文件放在 `app/src/assets/art/`，按需加载（`EmptyState` 里 `import()` 插画模块或用 Vite 资源 URL 配 `<img loading="lazy">`），不进首包 JS；Workbox 的 `globPatterns` 目前不含 svg，要把 `assets/art` 的格式加进预缓存，保证离线也能显示。
- “迭代 1 开放”这类占位文案：做到对应页面时按高保真稿替换，`ComingSoon` 在最后一个 Tab 做完后删除。

## 4. 数据层改动

### 4.1 Dexie schema v2（只加不改）

```ts
this.version(1).stores({ ...现有不变 });
this.version(2).stores({
  transactions: 'id, occurred_at, [category_id+occurred_at], updated_at, &[source+external_id]', // 不变
  categories:   'id, type, sort_order, updated_at',                                            // 不变
  budgets:      'id, category_id, effective_from, updated_at',                                 // 不变
  settings:     'key',
  category_rules: 'id, category_id, updated_at',          // 🆕 迭代 2 导入用，现在建空表，US-29 导出要带上
  import_batches: 'id, imported_at, updated_at',          // 🆕 同上
  budget_alerts:  '&[month+budget_key+threshold]',        // 🆕 仅本地，不同步（PRD 9）
}).upgrade(async (tx) => { /* v2 无需改数据；保留钩子，统一补 device_id 等以后用 */ });
```

- **为什么只加表**：v1 → v2 不改已有字段和索引，旧数据零迁移成本，升级失败面最小。
- **升级测试**：用 fake-indexeddb 先以 v1 建库写入夹具，再用 v2 打开，断言数据完整、新表存在。
- **多标签页**：Mac 上开着旧版标签页时，新版本打开会触发 `versionchange`。Dexie 默认关闭旧连接；在 `db.on('versionchange')` 里提示“App 已在其他窗口更新，请刷新”，不要静默失效。
- **索引注意**：总预算的 `category_id` 是 `null`，IndexedDB 不索引 null，所以查总预算要读整张 budgets 表再在内存里过滤（表很小，没问题），不能用 `where('category_id').equals(null)`。

### 4.2 写入约定（为迭代 2 同步做准备）

| 规则 | 做法 |
|---|---|
| 每次写入都打戳 | 所有写函数统一走 `stamp(row)`：`updated_at = max(Date.now(), prev.updated_at + 1)`（保证单调，避免手机时钟回拨导致 LWW 输掉），`device_id = 本机`。现在 `setDeleted` 漏了 `device_id`，顺手修 |
| 软删除 / 墓碑 | 记录、分类、预算一律 `deleted_at = now`，不做物理删除；读取时过滤 `deleted_at === null`。撤销 = 把 `deleted_at` 改回 null 并重新打戳 |
| 编辑撤销 | 保存修改前留一份快照，toast“已修改 · 撤销”时把快照字段写回（重新打戳，而不是回退 `updated_at`） |
| 分类删除迁移（US-18） | 一个 Dexie `rw` 事务内：① 把该分类下**所有**记录（包括已软删除的）改到目标分类，逐条打戳；② 该分类的预算记录软删除（是否合并到目标分类待确认，见 Q6）；③ `category_rules` 指向它的改到目标分类；④ 分类本身写墓碑。系统分类（`is_system = 1`）不可删 |
| 分类名唯一 | 同类型、未删除的分类里，去掉首尾空格后不能重名；已删除的名字可以复用 |
| 排序 | `sort_order` 用整数重排（最多二十几项，整体重写并打戳，不用分数排序） |
| 预算“从本月起” | 设置时写一条 `effective_from = 当前月`；同一分类、同一个月已有记录就更新那一条，否则新增。查询某月 = `effective_from ≤ 该月` 中最新一条。取消预算 = 写一条 `amount_cents = 0`（表示从该月起“未设预算”），见 Q5 |
| 跨阈值记录 | `budget_alerts` 主键 `[month+budget_key+threshold]`，`budget_key` 为 `total` 或分类 id；记一次后本月不再提示 |
| settings | 迭代 2 才决定是否同步。`last_channel` 等只存本地；需要同步的设置项到时再加 `updated_at/device_id` |

### 4.3 金额、时间、ID
- **金额**：一律整数分；百分比、阈值用整数比较（`used * 100 >= amount * 80`），只在展示时转小数；日均可花 = `floor(remaining / daysLeft)`（往少里算，宁可保守，Q8）。占比用最大余数法，保证显示的整数百分比加起来正好 100%。
- **时间**：存 UTC 毫秒；月份边界用现有 `monthRange()`（固定 UTC+8）；“今天是几号 / 本月还剩几天”统一用 `dayKey(now)`，不用 `new Date().getDate()`（Mac 不在上海时区时会错）。E2E 已固定 `timezoneId: 'Asia/Shanghai'`，再加一条用 `America/Los_Angeles` 跑的单测，确认结果不受设备时区影响。
- **ID**：新记录、分类、预算都用 `ulid()`；默认分类继续用固定 id。

### 4.4 备份格式 schema 2（US-29）
- `BACKUP_SCHEMA = 2`，新增 `category_rules`、`import_batches` 两个数组（现在为空数组）。`budget_alerts` 只存本地，不导出。
- `restoreBackup` 同时接受 schema 1（缺的两类当作空）和 2；仍按 id + `updated_at` LWW 合并。
- 导出 JSON 包含软删除记录（恢复和同步需要），CSV 只导出未删除的。

---

## 5. 状态管理（详见 ADR-0007，已接受）

| 方案 | 实测 Δgzip | 结论 |
|---|---|---|
| React 内置 + 现有 `useLive`（Dexie liveQuery） | 0 KB | ✅ **选它** |
| 改用 `dexie-react-hooks` 的 `useLiveQuery` | +0.4 KB（全包 1.9 KB） | 与现有 `useLive` 等价，没必要换 |
| Zustand 5.1.0 | +0.4 KB（全包 0.5 KB） | 体积不是问题，但 UI 状态很少，会重复建模；留作退路 |
| Jotai 3.0.2 | +2.9 KB（全包 3.2 KB） | 不需要原子化派生 |
| 把业务数据放进 store 再回写 IndexedDB | — | ❌ 两份数据源，写入失败难发现 |

- **数据状态**：页面直接用 `useLive(() => 查询, [deps])`。liveQuery 会在任何写入后自动重算，跨标签页也会刷新。统计这类较重的计算放在 `useMemo` 里，以 liveQuery 结果为输入。
- **UI 状态**：`ViewMonthProvider`（当前查看月份，明细 / 统计 / 预算共用，冷启动回到本月，Q9）、`NavProvider`（导航栈）、`ToastProvider`（队列，撤销类优先），各自独立，避免一处变动整树重渲染。
- **性能**：月查询走 `occurred_at` 索引；统计页要两个月的数据（本月 + 上月），1 万条总量下单月通常几百条，内存计算很快。单测里用 1 万条合成数据压测 `core/stats`，断言 < 300 ms（PRD 8）。

---

## 6. 图表库选型（详见 ADR-0008，已接受）

### 6.1 体积数据（真实测量，不是估算）

**来源 A：本地实测**（2026-11-30 11:20 UTC+8，`/workspace/jizhang-bench/measure.mjs`）。用与 app 相同的 Vite 8.4.0 + React 19.3.1 + `target: es2022` 打包“1 个环形图 + 1 个 30 根柱状图”的最小可用代码，gzip level 9；“仅 React”基线 66.1 KB，下表为增量。

**来源 B：bundlephobia API**（`https://bundlephobia.com/api/size?package=<名称@版本>`，同日查询），是整个包的 min+gzip，没有 tree-shaking。

| 方案 | 版本 | A：实测 Δmin | A：实测 Δgzip | B：bundlephobia gzip | 备注 |
|---|---|---|---|---|---|
| 自绘 SVG | — | +1.0 KB | **+0.5 KB** | — | 与样稿 `charts.js` 同算法 |
| d3-shape + 自绘 | 3.2.1 | +18.0 KB | +4.4 KB | 8.3 KB | 只用 `arc` / `pie` |
| visx（shape + scale + group） | 4.0.0 | +41.2 KB | +14.9 KB | 10.5 KB（仅 @visx/shape） | |
| uPlot | 1.6.32 | +50.4 KB | +21.2 KB | 21.3 KB | 只能画柱状，**没有环形图** |
| Chart.js（只注册 Doughnut/Bar/Arc/Category/Linear/Tooltip） | 4.6.2 | +160.2 KB | +54.6 KB | 69.0 KB | Canvas |
| Recharts | 3.11.3 | +409.0 KB | +114.4 KB | 173.4 KB | |
| ECharts 按需（Pie + Bar + Grid + Tooltip + SVGRenderer） | 6.1.0 | +503.3 KB | +169.4 KB | 359.3 KB | 按需引入仍然很大 |

同批对照（用于其他决定）：`@dnd-kit/core 6.3.1 + sortable 10.0.0 + utilities 3.2.2` +13.3 KB gzip；`react-router 8.5.3` +29.5 KB gzip。

### 6.2 选择与理由
**自绘 SVG**（`DonutChart`、`DailyBars`），放进懒加载的 `stats` chunk。
1. 首包余量 94.3 KB，Recharts、ECharts 一个就会吃掉大半甚至超出；Chart.js 最轻也要 54.6 KB，换来的是要大量覆写才贴近纸本风格的 Canvas 图。
2. 只要两种图，样稿已经证明约 25 行 SVG 就能画出设计稿效果，代价是自己写交互和测试（约 3～4 小时，已计入工时）。
3. SVG 是 DOM，读屏、44pt 命中区、CSS 变量（深色模式）都好做。

### 6.3 交互与无障碍要点
- **环形图**：`stroke-dasharray` 画段，段间 1.2px 留白；中心显示最大类占比（样稿）；≤ 6 段直接显示，超过合并为“其他”（Q10）；净额 ≤ 0 的分类（迭代 2 的退款冲减可能出现）不进环形图，但留在排行里。
- **柱状图**：一个月 30 根柱子在 342px 宽里每根只有约 11px，没法单独点准。做法：整列（全高）都是命中区，手指按下后左右拖动可以连续选日（scrub），选中日在图下方显示“11月15日 支出 ¥500.00”（US-26）。同时提供“按日列表”作为读屏替代。
- `role="img"` + `aria-label` 总述；每段 / 每柱有 `<title>`；`prefers-reduced-motion` 下不做动画。

### 6.4 统计页懒加载 / 代码分割
- `const StatsPage = lazy(() => import('./pages/StatsPage'))`，外层 `Suspense` 显示纸面骨架（不显示转圈）。
- 首页渲染完、浏览器空闲时预取 `stats` 和 `budget` chunk（`requestIdleCallback(() => import(...))`），实际切页时已在内存或 SW 缓存里。
- 监听 `vite:preloadError`：更新后旧页面要加载已被清理的旧 chunk 时，提示“有新版本，点击刷新”，而不是白屏（第 8 节）。

---

## 7. 导出方案（US-28 / US-29）

### 7.1 格式
- **CSV**：UTF-8 带 BOM、CRLF（已有）。列：日期、时间、类型、分类、金额、备注、渠道、不计入统计、id。新增：**公式注入防护**：备注 / 分类这些文本列，如果以 `= + - @ \t \r` 开头，前面加 `'`，防止 Excel / Numbers 把备注当公式执行（OWASP CSV Injection）。金额列是数字，不受影响。
- **JSON**：schema 2，5 类数据（4.4）。
- 文件名：`jizhang-export-YYYYMMDD.csv/json`，日期按上海时区（已有 `exportFileName`）。

### 7.2 iOS 主屏 PWA 的限制与对策
| 事实 | 来源 | 对策 |
|---|---|---|
| iOS / macOS Safari 14+ 支持 `navigator.canShare({ files })` 和带文件的 `navigator.share()`（Web Share API Level 2）；Firefox 桌面版不支持 | caniuse `mdn-api_navigator_canshare_data_files_parameter`（2026-11-30 查询） | iPhone 上优先走系统分享面板（存到“文件”、隔空投送、邮件）；不支持时回退 Blob 下载 |
| `share()` 必须在**用户手势的短暂激活期内**调用；在点击回调里先 `await` 读数据库再 `share()`，激活过期后会报 `NotAllowedError`。WebKit 不公开激活时长 | WebKit 博客《The User Activation API》（2023-02）、MDN `Navigator.share()`、WebKit Bug 225559 | **先生成，后分享**：进入导出页时（或点“生成”后）先在后台把文件做好放在内存里，按钮变成“分享 CSV”，点击回调里同步调用 `share()`，中间不 `await`。现有 `MePage` 是“点击 → await 生成 → share”，数据多时在 iPhone 上可能失败，这一点作为 M3 遗留风险报给 QA 验证 |
| iOS standalone PWA 里 `<a download>` + Blob URL 的表现不稳定（可能打开预览、没有返回路径） | 社区经验，**待实机验证** | 在 iPhone 上不把下载当主路径；Mac（`pointer: fine`）上优先直接下载，分享作为备选 |
| 用户在分享面板里点取消会抛 `AbortError` | MDN | 视为取消，不报错（已有） |

### 7.3 交互
我的 → 导出（只保留“全部导出”，范围选择进 backlog）→ 选 CSV / JSON → 生成（> 300ms 显示进度和取消）→ 文件卡 →“分享…”（Mac 上主按钮是“下载文件”）→ toast“已导出 CSV”。兜底顺序按 PM 裁定（高保真 5e~5g）：`navigator.share` 失败（`AbortError` 除外）→ `<a download>` → 主屏（`display-mode: standalone`）下仍不行 → 全屏预览页“导出内容”：等宽字体、预览区单独滚动、底部固定“复制全部”（点击回调里同步调用 `navigator.clipboard.writeText`），提示“在 Safari 中打开可下载”，复制成功 toast“已复制全部”浮在按钮上方、不挡住按钮。`<a download>` 在主屏里是否真的落地无法从页面检测，所以**主屏模式下常驻“下载没反应？查看并复制内容”入口**（PM 2026-11-30 12:00 裁定），文案以设计写进 design-system §3A.8 的为准。写本节时 §3A.8 还没有这条，先用这句作占位；全屏页的标题、toast 等也以 §3A.8 为准（§3A.8 目前写的是“导出数据”“已复制 5,000 条”，高保真 5f/5g 是“导出内容”“已复制全部”，实现时以规范为准，差异已请设计统一）。1 万条数据时 JSON 约 4～5 MB，准备时间需要实测；超过 1 秒显示“正在准备…”。

---

## 8. 离线与 PWA 缓存影响

| 影响 | 处理 |
|---|---|
| 新增懒加载 chunk | Workbox `globPatterns` 已含 `**/*.js`，安装和更新时会一起预缓存；离线首次打开统计页也能用。预缓存总量预计从 412 KiB 增加到约 450 KiB |
| 更新后旧 chunk 被清理 | `cleanupOutdatedCaches: true` 加上新版本激活后，旧页面再去加载旧哈希的 chunk 会失败。对策：`registerType: 'prompt'` 不变（新 SW 等用户点刷新才接管）；另外监听 `vite:preloadError`，提示刷新 |
| US-08 新版本提示 | 回到前台（`visibilitychange`）时调 `registration.update()`；`onNeedRefresh` 改为写入 `UpdateBanner` 状态，**记一笔面板或修改面板打开时先不显示**，关闭后再出现；点击后 `updateSW(true)` |
| Dexie 升级 | 新 JS 激活后第一次打开时自动执行 v1 → v2；只加表，耗时可忽略；失败时错误条提示并保留旧数据（Dexie 升级在事务里，失败会回滚） |
| 存储持久化 | 继续在第一次保存时调用 `navigator.storage.persist()`；导出页显示“持久存储：已开启 / 未开启”，提醒定期导出 |
| CSP | 不新增内联脚本；SVG 图表用 React 元素（不用 `innerHTML`） |

---

## 9. 测试策略

### 9.1 Vitest 单测（先写测试）
| 模块 | 用例要点 |
|---|---|
| `core/budget` | 某月预算解析（`effective_from` 取最新、10 月“未设预算”）；已用口径（排除软删除和不计入，退款负数冲减）；档位参数化：79.99% / 80% / 99.99% / 100% / 超支；跨阈值：1480+30 → 跨 100%、超支 ¥10，已提示过不再提示，一笔同时跨 80 和 100 时只提示 100；分类预算合计超出总预算 ¥500；日均可花（11-21，剩 10 天，¥1000 → ¥100.00；最后一天；已超支） |
| `core/stats` | 占比 600/300/100 → 60/30/10；最大余数法加起来等于 100；按日序列补 0；对比上月 +¥1,000（+25%）、上月为 0、本月为 0；1 万条合成数据 < 300 ms |
| `core/category`、`core/csv` | 重名（含首尾空格）、系统分类不可删；CSV 转义、公式注入、BOM |
| `db`（fake-indexeddb） | v1 → v2 升级保数据；编辑打戳（`updated_at` 单调、`device_id`）；删除分类迁移事务（含软删除记录）；预算同月更新、跨月新增；schema 1 备份能恢复 |

### 9.2 Playwright E2E（`iphone-webkit` 为主）
每个 P0 故事至少一条，按 Gherkin 写：US-09 改 35 → 38 后合计同步；US-10 左滑删除 → 5 秒内撤销；US-11 补记到 11 月 29 日；US-15 切换到 10 月；US-16 新增“咖啡”；US-19 设总预算后 10 月仍“未设预算”；US-21 84% 警示色；US-22 超支提示只出现一次；US-24 环形图 60/30/10；US-28 / US-29 导出（Chromium 下拦截 download，校验 BOM、行数、5 类数据）。离线项目（`chromium-sw`）增加“离线打开统计页”。如果 QA 引入的 `@axe-core/playwright` 合入，就对新页面跑一次 axe 检查。
**说明**：Playwright 的 WebKit 不能模拟 iOS 分享面板和主屏 standalone 行为，导出分享、左滑手感、拖动排序需要 iPhone 实机检查（列入 QA 实机清单）。

### 9.3 体积门禁（改造 `scripts/check-size.mjs`）
1. 首包 gzip ≤ 200 KB（现有）。
2. 首包相对 `size-baseline.json`（105.7 KB）增量 ≤ 25 KB，超了要在 PR 说明原因（防止慢慢长胖）。
3. 每个懒加载 chunk ≤ 20 KB gzip；新增依赖必须在 PR 里写明理由和实测体积（团队规范第 2 节）。

---

## 10. 风险与待决问题

### 10.1 风险
| 风险 | 影响 | 应对 |
|---|---|---|
| 迭代 1 总工时（约 104 小时 + 缓冲，按 9e5fe87 重核）超过故事地图写的“约 1 周” | 延期 | 按里程碑先做全部 P0（约 54 小时），P1 / P2 可以顺延（第 11 节分界线） |
| iOS 分享需要用户手势，现有导出代码是 await 之后才分享 | iPhone 上导出可能失败 | 改成先生成后分享；请 QA 在 iPhone 上用 1 万条数据验证现有版本 |
| 编辑、左滑删除、分类管理、月份切换、导出的高保真稿以 9e5fe87 为准（`design/iter1-hifi/`）；预算、统计页仍只有样稿；design-system v1.2.1 还没到 | 返工 | 工时按 9e5fe87 核过（第 11 节）；v1.2.1 到了再核一次 |
| iOS Web 没有可用的 VoiceOver custom action（`aria-actions` 在 iOS 27 Safari 是默认关闭的功能标志） | 读屏用户找不到删除 | 按设计结论用每行紧跟的 sr-only“删除”按钮做同等验收（3.4）；rotor 行为不依赖，QA 实机核对焦点顺序 |
| 主屏 PWA 里 `<a download>` 失败无法检测 | 用户以为下载了 | PM 已裁定：主屏模式下常驻“下载没反应？查看并复制内容”入口，进全屏预览“复制全部”（7.3）；PM 安排真机验证 |
| 新分类的印章字可能不在 JZ Serif 子集里 | 回退到系统字体，风格不一致 | 字体栈已能逐字回退；可选方案：限定从子集字里选，或接受回退（Q4） |
| 左滑手势和 iOS 系统边缘手势、列表纵向滚动冲突 | 误触 | 横向位移 > 纵向 1.5 倍才进入左滑；从屏幕最左 20px 开始的滑动不处理 |
| 拖动排序自写（不用 dnd-kit，省 13.3 KB） | 手感需要调 | 提供“上移 / 下移”按钮兜底；如果实机手感不行，再在 settings chunk 里引入 dnd-kit（只影响懒加载 chunk） |
| 故事文档写迭代 1 有 13 个 P0，实际标 P0 的只有 11 个（09、10、11、15、16、19、21、22、24、28、29） | 范围认知不一致 | 请 PM 核对（Q12） |

### 10.2 待 PM / 设计确认（括号内为未确认时的默认做法）

> **2026-11-30 更新**：Q1~Q12 已全部定案，最终结论以 `design/iter1-q-decisions.md`（9e5fe87）为准；下表保留前端当时的建议，与最终结论不同的地方以设计文件为准。影响实现的几条：Q3 当月比上月同期、历史月比整月（`compareMonths` 的 `'auto'` 默认值正好如此）；Q5 取消预算只影响当月及以后，历史月保留快照；Q7 编辑也走跨阈值提示；Q11 迭代 1 不做深色模式；Q12 P0 = 编辑、左滑删除（带撤销）、分类管理（软删除）、导出兜底，月份选择降为 P1。

> 2026-11-30 11:35（UTC+8）补充：工程类问题写了前端建议答案，标注“**前端建议，待设计/PM 确认**”；交互和视觉类问题留给设计。写的时候 `design/iter1-q-decisions.md` 还不存在，设计的决定出来后以设计文件为准，本表跟着改。已经落到代码里的建议都做成了参数，改口径只要改调用参数，不用改算法。

| # | 问题 | 找谁 | 类型 | 前端建议答案（待设计/PM 确认） |
|---|---|---|---|---|
| Q1 | 编辑面板、左滑删除、分类管理、月份选择、导出页需要补高保真稿吗？ | 设计 | 交互/视觉 | 留给设计（`design/iter1-hifi/` 已开始出稿：01-edit、02-swipe-delete） |
| Q2 | 样稿底栏是“流水 / 统计 / 预算 / 设置”，PRD 和 App 是“明细 / 统计 / 预算 / 我的” | PM / 设计 | 文案 | 留给设计。工程上没有影响，文案集中在 `App.tsx` 的 `TABS` |
| Q3 | US-27“比上月”：整月对比还是“比上月同期” | PM | 计算口径 | **前端建议，待设计/PM 确认**：当月用“同期”（上月只算到同一时间点，上月较短时截到月末），历史月份用整月。已实现为 `compareMonths(txs, month, now, basis)`，`basis = 'auto' \| 'same-period' \| 'full'`，默认 `'auto'`。界面标签要分开写“比上月同期”和“比上月” |
| Q4 | 新建分类的印章字：任意字还是只能从子集字里选 | 设计 | 视觉 | 留给设计。工程约束：子集外的字会回退系统宋体/黑体，不会出豆腐块。如果要统一字形，可以在 CI 里重新子集化（`scripts/subset-font.py`），代价是字体变大，每个汉字约 0.1–0.2 KB |
| Q5 | 怎样“取消预算” | PM | 数据 | **前端建议，待设计/PM 确认**：写一条 `effective_from = 本月`、`amount_cents = 0` 的预算记录，表示“从本月起未设预算”，历史月份不受影响，也能同步（不用物理删除）。`core/budget.budgetFor()` 已按这个口径实现 |
| Q6 | 删除分类时，它的分类预算怎么办 | PM | 数据 | **前端建议，待设计/PM 确认**：随分类一起软删除，不合并到目标分类（合并会悄悄抬高目标分类额度）。确认弹窗写明“该分类的预算也会删除” |
| Q7 | 编辑记录导致跨阈值时也提示吗 | PM | 规则 | **前端建议，待设计/PM 确认**：提示，规则和新增相同（只有首次跨过才提示，每个阈值每月一次）；改小、删除不提示、不撤销已提示记录。`core/budget.crossings(before, after, budget, alerted)` 对新增和编辑都适用 |
| Q8 | 百分比保留几位；日均可花怎么取整 | PM / 设计 | 计算 + 展示 | **PM 已定（2026-11-30）：日均可花按整数分向下取整**；百分比按设计结论一律取整（<1% 写“<1%”，>999% 写“>999%”）。原前端建议：已用比例用千分整数存储并向下取整（99.96% 不会显示成 100%，没超支就不显示 100%）；对比上月四舍五入（远离 0）；日均可花向下取整到分（往少里算）。显示几位（预算页 1 位、概览卡整数）留给设计，`formatPermille(x, { decimals, rounding })` 两种都支持 |
| Q9 | 切换月份后切 Tab 是否保持；冷启动是否回本月 | 设计 | 交互 | **PM 已定（2026-11-30）**：用 ADR-0007 的“当前月份”Context（`ViewMonthProvider`），放在 App 根节点，明细 / 统计 / 预算三个 Tab 共用；值写进 `sessionStorage`（主屏 PWA 冷启动是新会话，自然回到本月）；按设计结论，回到前台时如果自然月已经变了也回到本月（`visibilitychange` 时比较） |
| Q10 | 环形图分类太多时合并“其他”的规则 | 设计 | 视觉 | 留给设计定具体数值。工程上已做成参数：`donutSlices(totals, { maxSlices = 6, minPermille = 0 })`；只多出一个分类时不合并；净额 ≤ 0 的分类不画但保留在排行里；占比用最大余数法凑满 100 |
| Q11 | 深色模式是否在迭代 1 做 | PM | 范围 | **前端建议，待设计/PM 确认**：不放进迭代 1，放到 P1 全部完成之后。token 已定，图表用 CSS 变量，到时约 4 小时 |
| Q12 | 迭代 1 的 P0 是 11 个还是 13 个 | PM | 范围 | **前端建议，待设计/PM 确认**：以故事卡上的标注为准，共 11 个（US-09、10、11、15、16、19、21、22、24、28、29），请 PM 把 `03-user-stories.md` 第 3 节的“13”改掉，或者说明另外 2 个是哪两个 |

### 10.2A 后端 review a749e5c 的 PM 裁定（2026-11-30 12:07）
- **系统分类规则**：系统分类（`cat_exp_uncategorized` 待分类、`cat_inc_other` 其他收入）的 id、type、is_system 不能改、不能删、不能隐藏；名字、排序、图标可以改。分类管理里系统分类不显示删除和隐藏入口（T5.7）。
- **P1-1（同步路径绕过保护）**：后端在 shared/schema 放固定 id 清单和检查函数；前端在 `core/sync.ts` 的 `mergePulled` / `mergeConflict` 写入前调用它，违反的不写入、丢弃对应 outbox 项并记日志。**列为迭代 2 打开同步之前的门槛**，任务 T6.1，2 小时（含测试），依赖后端函数。
- **P2 客户端部分排进迭代 1 收尾，由前端做**：P2-1 → T5.4（1.5 h，等后端函数）；P2-2 → T5.5（3 h）；P2-3 → T5.6（0.5 h）。P2-4 的边界用例和共享常量已完成（54bf70e）；迭代 2 读 CSV 账单文件时同样先 `size > MAX_BACKUP_FILE_BYTES` 再读，算进迭代 2 导入任务。P2-5 的反例用例由 QA 补，前端不计工时。
- 顺带（review 小建议）：shared/schema 如果提供 `parseImportRow()`，`db.ts` 就不再直接 `import('zod/mini')`，改动约 0.5 h，跟 T5.4 一起做。

### 10.3 PM 裁定（2026-11-30 12:00）
1. 预算和统计（US-19/21/22/24）降为 P1，P0 只保留 Q12 四项；统计页已上线的部分保持现状，不回退。工时见第 11 节（P0 54 h，P1 41 h）。
2. 主屏模式下常驻“下载没反应？查看并复制内容”入口，文案以 design-system §3A.8 为准（7.3）。
3. 5 MB 恢复上限由后端加进 `@jizhang/schema/limits`；前端之后把 `MAX_RESTORE_BYTES`（`app/src/backup.ts`）改成引用它。**待办，依赖后端**（约 0.5 h，含门禁）。
4. N4 冲突备份保留最近 5 份（12.2）。

### 10.4 需要 PM 拍板（早期条目，多数已关闭）
1. 接受 ADR-0007（不加状态库）和 ADR-0008（自绘 SVG 图表 + 统计页懒加载），状态从“提议”改为“已接受”。
2. 迭代 1 的工期：约 82 小时 + 15% 缓冲，是否接受“先 P0、P1/P2 可顺延”的分界线（第 11 节）。
3. 体积门禁加严（首包增量 ≤ 25 KB、懒加载 chunk ≤ 20 KB）写进团队规范。
4. 由谁补 ESLint + Prettier（团队规范要求、现在缺）：建议放在 M0 由前端顺手补（+2 小时，已计入 T0.4）。
5. ADR 编号：规范预留的 0001~0006 还没写，本次从 0007 起编。是否需要前端补写 ADR-0001（前端技术栈）？

---

## 11. 任务拆解与工时

估算单位：小时（含单测和对应 E2E，不含 QA 验收和设计走查等待）。依赖列写任务编号。

### M0 基础（先做，解锁其余所有任务）
| 编号 | 任务 | 故事 | 工时 | 依赖 |
|---|---|---|---|---|
| T0.1 | Dexie v2（3 张新表）+ 统一打戳 `stamp()` + 升级测试；修 `setDeleted` 的 `device_id` | US-22/29 基础 | 4 | — |
| T0.2 | `core/budget.ts`、`core/stats.ts`、`core/category.ts` 纯函数 + 参数化测试（TDD） | US-16/19~27 | 5 | — |
| T0.3 | 拆 `App.tsx` → AppShell + ViewMonth / Nav / Toast Provider；Toast 队列 + 第二行；lazy + Suspense + `vite:preloadError` | 全部 | 4 | — |
| T0.4 | 体积门禁升级（基线文件、增量、chunk 上限）+ ESLint/Prettier 最小配置 | — | 2 | — |
| | **小计** | | **15** | |

### M1 记账闭环（P0 优先）
| 编号 | 任务 | 故事 | 优先级 | 工时 | 依赖 |
|---|---|---|---|---|---|
| T1.1 | RecordSheet 编辑模式（按 01-edit：点行直接进入（1-entry 按下态）、预填整段选中、“原 ¥35.00”提示、类型切换移到底部、改动确认 ConfirmSheet、已删除 / 隐藏分类的显示、跨月保存 toast 第二行、内联保存失败） | US-09 | P0 | 6 | T0.1, T0.3 |
| T1.1b | 修改记录的撤销快照（保存前存整条记录，撤销时整条写回并重新打戳）+ 测试 | US-09 | P0 | 2 | T1.1 |
| T1.2 | SwipeRow 左滑删除 + 撤销（按 02-swipe-delete：边缘 20pt 让给系统、1.5 倍判定、停驻 / 回弹 / 全滑删除、同时只开一行、行高收起、reduced-motion、toast 倒计时细条） | US-10 | P0 | 6 | T0.3 |
| T1.9 | 删除的备用入口与焦点（P0 验收，3.4）：每行紧跟 sr-only“删除”按钮，aria-label 带分类和金额（1 h）；编辑面板底部弱化“删除这笔”，同样 5 秒撤销（1 h）；焦点管理：删除后到 toast“撤销”，撤销回原行、消失后到相邻行（2 h）；焦点 / Tab 顺序 E2E + axe（1 h） | US-10 | P0 | 5 | T1.1, T1.2 |
| T1.3 | 编辑模式下改日期时间 + E2E | US-11 | P0 | 1.5 | T1.1 |
| T1.4 | MonthSwitcher + MonthGrid（按 04-month：年份行、4×3 网格带月支出、有 / 无记录 / 未来月三种格、回到本月、空月态）+ 当前月份 Context（Q9：sessionStorage、冷启动和跨月回前台回本月） | US-15 | P1（Q12） | 5 | T0.3 |
| T1.5 | 不计入统计开关 + 小标 | US-14 | P1 | 2 | T1.1 |
| T1.6 | 备注 / 渠道在编辑模式下的行为 + 验收测试 | US-12 | P1 | 1 | T1.1 |
| T1.7 | 算式键盘验收（补 E2E） | US-13 | P2 | 0.5 | — |
| T1.8 | UpdateBanner（面板打开时延后、回前台检查更新） | US-08 | P1 | 2.5 | T0.3 |
| | **小计** | | | **31.5** | |

### M2 预算（P1，PM 2026-11-30 12:00 降级）
| 编号 | 任务 | 故事 | 优先级 | 工时 | 依赖 |
|---|---|---|---|---|---|
| T2.1 | BudgetPage + BudgetEditSheet（总预算，从本月起）；Keypad 拆出复用；“不设预算”（Q5：只影响当月及以后，历史月只读、保留快照） | US-19 | P1 | 3.5 | T0.2, T0.3 |
| T2.2 | ProgressBar（时间进度刻度）+ 分类进度列表 + 概览卡显示预算剩余 | US-21 | P1 | 5 | T2.1 |
| T2.3 | 跨阈值提示（`budget_alerts` + 保存 toast 第二行） | US-22 | P1 | 3 | T0.1, T2.1 |
| T2.4 | 分类预算 + 合计超出提示 | US-20 | P1 | 2 | T2.1 |
| T2.5 | 日均可花 | US-23 | P2 | 1 | T2.2 |
| | **小计** | | | **14.5** | |

### M3 统计（P1）+ 导出 + 分类（P0）
| 编号 | 任务 | 故事 | 优先级 | 工时 | 依赖 |
|---|---|---|---|---|---|
| T3.1 | StatsPage（懒加载）+ DonutChart + 分类排行 | US-24 | P1（已上线部分保持现状，不回退） | 5 | T0.2, T0.3 |
| T3.2 | CategoryManagerPage + CategoryEditSheet（按 03-categories 3a/3c/3d/3e：本月笔数、名称按字素 ≤ 6、SealPicker 18 字 + 自定义、同类型重名校验） | US-16 | P0 | 5 | T0.2, T0.3 |
| T3.3 | 导出页（按 9e5fe87 的 5a~5g：只有“全部导出”、格式单选、生成中进度 + 取消、文件卡、分享失败的内联提示 + “下载文件 / 再试一次分享”、主屏全屏预览“复制全部”（等宽、可滚动、按钮固定底部、toast 不挡按钮）、Mac 主按钮为下载）。逻辑层已完成：先生成后分享、公式注入防护、按真实结果提示（0cab9f8）、5 MB 上限（07b93c7） | US-28 | P0 | 5.5 | T0.3 |
| T3.4 | JSON schema 2（5 类）+ 恢复兼容 schema 1（逻辑已完成，含 BUG-M3-02 校验 a749e5c；剩恢复结果的界面） | US-29 | P0 | 2 | T0.1 |
| T3.5 | 删除分类（PM 裁定 Q9 / N2：软删除，记录不迁移）：ConfirmSheet 影响清单 + 旧账“已删除”小标（2 h）；撤销快照——一个 Dexie 事务里一起恢复受影响的分类、记录、规则和预算（3 h）+ 测试（1 h） | US-18 | P0（Q12 分类管理含软删除） | 6 | T3.2, T0.1 |
| | **小计** | | | **23.5** | |

> **P0 分界线**（2026-11-30 12:00 PM 裁定后）：P0 只保留 Q12 四项——编辑、左滑删除（带撤销）、分类管理（含软删除）、导出兜底。M0（15 h）+ M1 的 P0（T1.1、T1.1b、T1.2、T1.3、T1.9，20.5 h）+ M3 的 P0（T3.2~T3.5，18.5 h）= **54 小时**。预算和统计（US-19/21/22/24：T2.1~T2.3、T3.1，共 16.5 h）降为 P1；统计页已经上线的部分保持现状，不回退。

### M4 P1 / P2 补齐（可顺延）
| 编号 | 任务 | 故事 | 优先级 | 工时 | 依赖 |
|---|---|---|---|---|---|
| T4.1 | 下钻分类流水 | US-25 | P1 | 2 | T3.1 |
| T4.2 | DailyBars（整列命中、拖动刷选、日均虚线） | US-26 | P1 | 4 | T3.1 |
| T4.3 | 对比上月（总额 + 各分类 ±） | US-27 | P1 | 2 | T3.1 |
| T4.4 | 排序（长按拖动 + 上移 / 下移）+ 隐藏 | US-17 | P1 | 4 | T3.2 |
| | **小计** | | | **12** | |

### M5 收尾
| 编号 | 任务 | 工时 | 依赖 |
|---|---|---|---|
| T5.1 | E2E 回归（WebKit + 离线统计页）、体积报告、截图给设计走查 | 4 | 全部 |
| T5.2 | README / ADR 更新、配合 QA 实机清单修缺陷 | 2 | 全部 |
| T5.3 | 空状态 S1/S2 插画（3.5：沿用 3168ea1 容器、2:3 留白、160pt、按需加载 + 预缓存）；占位文案随页面替换 | 1.5 | T0.3 |
| T5.4 | 系统分类按固定 id 判断（后端 review P2-1）：恢复路径改用 shared/schema 的固定 id 清单和检查函数，不再看本机 `is_system`；本机缺失系统分类时用 `seedCategories()` 补回；按 PM 规则放宽为只锁 id / type / is_system / 删除 / 隐藏，名字、排序、图标允许恢复覆盖；测试 | 1.5 | 后端检查函数 |
| T5.5 | 引用完整性（P2-2）：恢复和导入时在同一事务里检查交易、规则的 `category_id`，不存在、已删除或类型不符时改挂到同类型兜底分类（支出 →“待分类” `cat_exp_uncategorized`；收入按同一规则 → `cat_inc_other`“其他收入”，待 PM 确认），提示“N 条改为待分类”；分类 `type` 不允许被备份改写；测试 | 3 | T5.4 |
| T5.6 | `$ZodType` 门禁加固（P2-3）：特征串列表（`$ZodType`、`_zod`、`ZodMini`，任一命中即判首包有 zod）+ 正向对照（至少一个懒加载块必须命中，否则门禁失败并提示“zod 特征串变了”） | 0.5 | — |
| T5.7 | 分类管理里系统分类去掉“删除”和“隐藏”入口，名字 / 排序 / 图标照常可改（PM 裁定 a）；测试 | 0.5 | T3.2、T3.5 |
| | **小计** | **13** | |

### 汇总
| 里程碑 | 工时 |
|---|---|
| M0 基础 | 15 |
| M1 记账闭环 | 31.5 |
| M2 预算 | 14.5 |
| M3 统计 / 分类 / 导出（P0） | 23.5 |
| M4 P1/P2 补齐 | 12 |
| M5 收尾 | 13 |
| **合计** | **109.5 小时**（约 14 个工作日）；加 15% 缓冲约 **126 小时** |
| 其中 P0 | **54 小时**（M0 15 + M1 20.5 + M3 18.5：Q12 四项）；加 P0 回归约 57 小时 |
| 其中 P1 | **41 小时**（T1.4、T1.5、T1.6、T1.8、T2.1~T2.4、T3.1、T4.1~T4.4） |
| 其中 P2 | 1.5 小时（T1.7、T2.5） |
| 收尾 | 13 小时（M5，含后端 review a749e5c 的客户端 P2：T5.4~T5.7 共 5.5 h） |
| 迭代 2 开同步前的门槛（不计入） | 2 小时：T6.1 |
| 不含 | N3/N4（第 12 节，9.5 小时，等 PM 排期）。BUG-M3-02 接入 `shared/schema` 已完成（a749e5c），不再单列 |

**2026-11-30 重核说明（对照 9e5fe87，取代 8678a0f）**：点行直接进编辑、操作单去掉；左滑 P0，加读屏按钮、“删除这笔”和焦点管理（T1.9 从 2.5 h 加到 5 h）；月份选择降 P1；删除分类（软删除）升 P0 移到 M3（T3.5）；导出去掉范围选择、加主屏全屏预览（T3.3 4 → 5.5 h）；Q5 取消预算 +0.5 h；空状态插画 +1.5 h（T5.3）。快照撤销 6 h 仍按 PM 的拆法：修改快照 2 h 在 T1.1b，删除分类快照 4 h 在 T3.5。M0 的 T0.1、T0.4 实际已做完，工时保留作对账。

建议顺序（12:00 裁定后）：M0 → M1（P0）→ M3 的 P0（T3.2~T3.5）→ 交 QA 验收 P0 → M2、T3.1、M1 的 P1/P2 → M4 → M5。每个故事一个 PR（分支 `feat/US-xx-*`），PR 附 WebKit 截图和体积报告。

---

## 12. 同步异常的本地处理：N3 / N4（PM 裁定，设计 v1.2，PRD f9f0545）

> 只写方案和工时；N4 的代码等 PM 排期。N2（删除改软删除）已在 T3.5 和 F 系列里体现。

### 12.1 N3 自动备份失败：不丢弃、不重拉，只暂停同步并提示
- 触发：收到 409 `CURSOR_RESET` 时，按 08 文档 4.8 节先做“导出本地数据”这一步；这一步失败（存储满、生成异常、写入冲突备份失败）时**什么都不删**：outbox 保持原样，游标不动，不做全量重拉。
- 状态：本机 `settings.sync_state = { paused: true, reason: 'backup-failed', at }`，只存本机（F8，不进 outbox）。同步循环每次开始前读它，`paused` 时直接跳过推和拉，记账照常可用。
- 提示：明细页顶部 InlineNotice“同步已暂停：本机备份没有成功，数据都还在这台手机上”+“重试”；“我的”页同步区同样显示。点“重试”重新走一遍 4.8 的流程，成功后清掉 `paused`。
- 测试：纯逻辑单测（备份失败 → outbox 条数不变、游标不变、`paused = true`；重试成功 → 走正常的丢弃 + 重拉）；E2E 用 `page.route` 模拟 409 + 让备份抛错。
- 工时：**2.5 小时**（状态 + 同步循环判断 1 h、提示 UI 1 h、测试 0.5 h）。网络层接入时一起做。

### 12.2 N4 CURSOR_RESET 的备份存在 App 内“冲突备份”
- 数据：Dexie 新版本**只加表** `conflict_backups: 'id, created_at'`，字段 `{ id: ULID, created_at, reason: 'CURSOR_RESET', schema: 2, json: string, counts }`。本机表，不在 `SYNC_TABLES`，不进 outbox，不进 JSON 备份（避免备份套备份）；`stamp()` 守卫测试里加一条“这张表不走打戳”。
- 写入：4.8 的“先导出”就是 `readSnapshot()` → `makeExportFiles()` 的 JSON → 写进 `conflict_backups`，和丢弃 outbox、清游标放在**同一个 Dexie 事务**里；写入失败就进 N3 的暂停分支。
- 展示：“我的 → 冲突备份”列表（时间、条数、大小），进入页面时把每条备份预先构造成 `File`；点“存到文件”在点击回调里同步调用现有 `deliverFile()`（第一步就是 `navigator.share`，不支持就下载，失败按 BUG-M3-04 的规则提示并给重试）。
- 保留份数：**PM 已裁定（12:00）保留最近 5 份**，写入第 6 份时在同一事务里删掉最旧的一份，不提示。design-system §3A.7 现在写的是“只保留最近一份”，与裁定不一致，已请设计按 5 份改规范（列表改成 5 行，每行时间 + 条数 +“存到文件”）。是否允许用户手动删除仍待定，默认不做。
- 体积：页面放在“我的”的懒加载块里，预计 < 2 KB gzip，首包不变。
- 工时：**7 小时**（表 + 迁移 + 守卫测试 2 h，重置流程里写备份 1 h，列表页与“存到文件”3 h，E2E 1 h）。

N3 + N4 合计 **9.5 小时**，不计入迭代 1 的 104 小时，跟同步网络层一起排期。

---

## 13. 暂停时未做（2026-11-30 12:37 UTC+8）

项目在本批 P2/P3 之后暂停。下列问题当时记为未做：

1. **「我的」页复制版本号时，toast 会盖住版本号那一行。** 本地 main 在写下本段之前已有 `488220a`（给版本行加了 `data-toast-anchor`），按暂停时 PM 指示保留，不撤回。
2. **iPhone SE 上保存失败时，分类区最后一行会被裁掉一点。** 渠道和备注已钉在自绘键盘上方（`795cf9f`）；错误条占高时，分类区最下一行可能被这条渠道行裁掉，可上滑看到。未再改布局。
3. **QA 报的 P3：「我的」页记录条数的加载占位「…」不在字体子集里，会短暂显示成系统字体。** 未补字、也未改占位符。

复工后先做：请 QA 在 iPhone SE、14、15 Pro Max 三台机型上回归本批修复；接入 `checkCategoryChange`（1663de4）；分类编辑面板按设计 v1.2.8 §11.3 和 db713c7 做；5f/5g 全屏导出页。

---

## 附：体积测量复现
```bash
cd /workspace/jizhang-bench          # 独立目录，不影响 app 依赖
node measure.mjs baseline svg d3shape visx uplot chartjs echarts recharts zustand jotai dexiebase dexiehooks dndkit router
```
