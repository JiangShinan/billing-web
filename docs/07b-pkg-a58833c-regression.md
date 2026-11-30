# 07b 试用包 20261130115652-a58833c 交包回归记录

- 日期：2026-11-30（UTC+8）。QA 独立执行，全部是合成数据
- 被测对象：`ops/mac-trial/out/jizhang-mac-trial-20261130115652-a58833c.tar.gz`。sha256 `ab01c00ff3fdb4deec1f11cb7c7beaaa6139288e922e7960679ee18985e49888`，**与运维给的值一致**。解压到 `/tmp/qa-pkg`，out/ 里的原文件没有动
- 服务：用包里的 `serve.mjs` 在 127.0.0.1:4300 提供包里的 `dist/`，`QA_BASE_URL=http://127.0.0.1:4300`。测试代码来自 worktree `/workspace/jizhang-qa`。没有碰 4321 和 4500
- 设备：Playwright 1.65。WebKit 模拟 iPhone 14（390×844）、iPhone SE（375×667）、iPhone 15 Pro Max（430×932）；Chromium 用 Pixel 7（390×844）补测 SW

## 结论

**可以放行交给 Jason。** 升级用例（交包硬门槛）在 WebKit 和 Chromium 上都通过，没有数据丢失或被覆盖。BUG-M3-01、SEC-01、D-01～D-03、空状态和 28 字子集全部通过。遗留问题是点击区和小屏布局（P2/P3，见下），都不影响数据，也不是本包引入的。

## 逐项结果

| 项 | 用例 | 结果 |
|---|---|---|
| 版本一致 | `pkg-version.spec.ts`：`/version.json` 的 version 和 `<meta name="app-version">` 都是 `20261130115652-a58833c` | 通过 |
| SEC-01 静态 | `sec01-sw-api.spec.ts`：sw.js 中有 `NavigationRoute(createHandlerBoundToURL("/index.html"),{denylist:[/^\/api\//]})` | 通过 |
| SEC-01 WebKit | 同上：SW 接管后断网导航 `/api/v1/auth/login?return=/`、`/api/v1/health`，响应不来自 SW，也不是 App 页 | 通过（2 条） |
| SEC-01 Chromium | `sec01-sw-api-chromium.spec.ts`：SW 接管后联网导航上面两个路径，请求走到网络（拿到 route 返回的标记） | 通过（2 条） |
| BUG-M3-01 连点 | `explore.spec.ts` TC-03-3a（60ms、120ms 连点分类）、TC-03-3b（连点完成）、TC-03-3d（连按回车）：都只写 1 条。已去掉 test.fail | 通过（4 条） |
| BUG-M3-01 保存中 | `bug-m3-01.spec.ts`：写入排队时面板 `aria-busy="true"`，完成键禁用并显示「保存中」，分类禁用；期间点分类、点完成、按回车，最终只写 1 条 | 通过 |
| BUG-M3-01 失败解锁 | 同上：拦截 IDBObjectStore put/add 让写入失败后，aria-busy 撤掉，完成键恢复为「完成」可点；「重试」写入 1 条；「取消」关闭后能正常再记 1 条 | 通过（2 条） |
| D-01 / D-02 / D-03 | `p1-regression.spec.ts` × SE、14、15 Pro Max，详见 `docs/07a-p1-regression.md` | 通过（9 条） |
| 空状态 3168ea1 | `empty-state.spec.ts`：明细、统计、预算 × 3 台机型 | 通过（9 条） |
| 28 字子集 58b7684 | 包里的字体和 58b7684 的文件逐字节一致；28 字都在 cmap 里；0–9 等宽 596；19,904 B，不超过 20 KB | 通过 |
| **升级（硬门槛）** | `upgrade.spec.ts` × iPhone 14 WebKit、Chromium | **通过（2 条）** |
| 点击区 ≥ 44 | `p1-regression.spec.ts` 第 4 条 | 不通过（遗留，见问题 1） |

对照组：同一批 D-01～D-03 用例在修复前的构建（f9f0545）上 9 条全部失败；SEC-01 用例在未修复的构建上 5 条全部失败。这说明这些用例确实能抓到缺陷。

## 升级用例细节

- 旧版：Jason Mac 上的 `ops/m3-mac`（扁平包，没有 version.json）。我把它复制到 `/tmp/qa-oldpkg` 原样使用。对应的提交是 2de3672，app 源码和 680cda2 相同（两者只差 README）。依据：在临时目录用 2de3672 重新构建，index JS 去掉构建时间字符串后和包里的逐字节一致；sw.js 只差压缩变量名和 precache 顺序；其余静态文件相同
- 步骤：两个浏览器各用一个 persistent 配置目录，origin 都是 127.0.0.1:4300。
  1. 先起旧包，等 SW 接管。用旧版界面记一笔 23.50，再按旧 schema 直接写入合成数据：4 条手工记录（其中 1 条收入、1 条用自定义分类）、导入批次 QA-BATCH-1 的 2 条（wechat）、已撤销的导入批次 QA-BATCH-2 的 2 条（alipay，deleted_at 已设）、1 条已删除的手工记录；自定义分类「QA咖啡」；系统分类「餐饮」改名为「吃饭」
  2. 停掉旧服务，在同一端口起新包，重新打开。出现「有新版本 · 刷新」，点「刷新」后 meta 是新版本号
- 核对（两个浏览器结果相同）：
  - 条数和合计：共 10 行，升级前后 id 集合完全相同；有效 7 条；支出合计 9237 分、收入合计 1444 分，前后一致；已删除、已撤销的仍是删除状态；「我的」页记录条数显示 7
  - 分类：19 个，前后一样多；id 不重复，同类型下名字不重复；「吃饭」没被种子改回「餐饮」；「QA咖啡」还在
  - 撤销后再导入：新版界面里唯一的导入入口是 JSON 恢复，用它重新导入 QA-BATCH-2 的 2 条（deleted_at 为空，updated_at 更新）。toast 是「已恢复：导入 2 条（新增 0 条，更新 2 条），跳过 0 条」；总行数还是 10，没有重复；有效记录 7 → 9，原 id 复活
  - IndexedDB：库还在，version 10 → 40（Dexie v1 → v4），新增 import_batches、category_rules、budget_alerts、outbox 四张表
- 说明：包里没有账单导入或撤销导入的界面（F4 提交说明写明「Parser/UI come in iteration 2」），所以 F4 的 `importTransactions` 复活路径在包的界面里走不到。这里只验了旧库里的导入批次数据能平稳升级，以及走 JSON 恢复能复活。F4 的代码路径在下一批单元测试里补
- 证据：`docs/qa-evidence/upgrade/<项目>-log.json`（升级前、升级后、再导入的快照）和 `<项目>-{1-old,2-new}.png`

## 问题

1. **P2 点击区仍有 4 处 < 44（不是本包引入，修复前就有）**：「支出」「收入」切换 40×45（宽不够）；支付渠道 chip 50×36，代码里没有 `::before` 扩展；备注输入框高 37；toast「撤销」56×40。详见 07a
2. **P2 保存后 5 秒内 toast 盖住操作单按钮**：SE 和 14 上「取消」只剩 23.5 高可点；15 Pro Max 上「删除这笔」整个被盖住。修复前也一样
3. **P2 iPhone SE 上保存失败时渠道/备注行被键盘盖住**：iPhone 14 全屏和 15 Pro Max 没有这个问题
4. **P3 保存失败文案带技术细节**：显示的是「…QuotaExceededError: …」
5. **已知差异（PM 确认，不算缺陷）**：包不含 3836227，所以「我的」页显示「版本 M3 试用版 0.3.0，构建时间 2026-11-30 11:56（UTC+8）」，没有完整版本号；JS 里的 `__APP_VERSION__` 还是 package.json 的版本号
6. **测试工具备忘**：用例里不能用 `Date.now()` 计时，因为 `page.clock.setFixedTime` 会把它冻住，要用 `performance.now()`。`idb-fault.ts` 已经按这个写

## 复跑

```
# 在 worktree 的 app/ 目录下
export QA_BASE_URL=http://127.0.0.1:4300 QA_DIST=<包>/dist QA_EXPECT_VERSION=20261130115652-a58833c
npx playwright test -c playwright.qa.config.ts explore bug-m3-01 sec01 pkg-version empty-state p1-regression \
  --project iphone14-webkit --project iphonese-webkit --project iphone15pm-webkit --project chromium-sw
# 升级用例会自己起旧包和新包，所以 4300 要空着，项目之间串行跑
QA_UPGRADE_OLD=/tmp/qa-oldpkg QA_UPGRADE_NEW=<包目录> npx playwright test -c playwright.qa.config.ts upgrade \
  --project iphone14-webkit --project chromium-sw --workers=1
```
