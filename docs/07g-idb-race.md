# 07g · 并行 e2e 偶发 IndexedDB「object store not found」

**现象**：多 worker 并行时，TC-EXP-2（5000 条）等用例偶发 `NotFoundError: One of the specified object stores was not found`，串行重跑通过。

## 根因（测试代码竞态，不是用例间串库）

- 排查结论：每个用例都是全新 BrowserContext，没有共用库名 / storageState / origin；测试里没有 `deleteDatabase`；多个 project 共用的 webServer 只吐静态文件。所以不是隔离问题。
- 真正原因：App 用 Dexie **惰性开库**，首屏标题出现时库不一定建好、升级完。而 `open()` 和各 helper 只等标题，随后直接在页面里 `indexedDB.open('jizhang')`（不带版本号）：库不存在时这会**抢先建出一个版本 1 的空库**，下一句 `transaction('transactions')` 就抛 NotFoundError。CPU 越紧（高并发、5000 条）窗口越大。
- 位置：`tests/qa/export-activation.spec.ts` `seedMany`（约 30–33 行）是复现中失败的点；同类裸开库还有 `explore.spec.ts` `countRows`、`us-gherkin.spec.ts`、`idb-fault.ts`、`tests/e2e/export.spec.ts` `seed`、`tests/e2e/save-lock.spec.ts`。

## 修复（只改测试 / helper）

- 新增 `tests/helpers/idb-ready.ts` 的 `waitDbReady(page)`：轮询 `indexedDB.databases()` 到库存在且版本 >1，再开库确认 `transactions`、`categories` 都在。
- 接入点：`tests/qa/helpers.ts open()`、iphone / layout 的 `app` fixture、`idb-fault.ts`（holdStore / countRows）、`tests/e2e/export.spec.ts seed`；`seedMany` 顺手补了 `db.close()`。
- 新增 `tests/qa/idb-race.spec.ts`：确定性演示机制（同源空白页里裸开库得到版本 1 的空库且 transaction 抛 NotFoundError）+ 验证 `open()` 返回时库已就绪。
- `QA_SKIP_DBWAIT=1` 可关掉等待，用来复现修复前的行为，平时不要设。

## 验证（同一条件：iphone13-webkit，`--workers=12 --repeat-each=40`，export-activation + idb-race，共 320 次）

|                              | 失败                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------- |
| 修复前（`QA_SKIP_DBWAIT=1`） | 7/320（TC-EXP-2 5000 条 ×3、TC-EXP-2 5 条 ×1、TC-EXP-3 ×1、idb-race ×2），全是 NotFoundError |
| 修复后                       | 0/320                                                                                        |

## 同批并行不稳定失败（PM 追加：export 两条、stats-donut）

| 用例                                                            | 现象                                                                 | 是否同一类         | 原因与处理                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/e2e/export.spec.ts` 分享路径（5000 条）                  | NotFoundError（修复前）；修复后仍偶发 `ms < 50` 失败（实测 51–94ms） | 前者同类，后者不是 | NotFoundError 同上，`seed` 已加 `waitDbReady`。`ms<50` 是墙钟阈值，抢 CPU 就误报：改成「share 先于点击后排的宏任务」（`ticked === false`）判定「点击到 share 之间没有异步 I/O」，耗时只留 <1000ms 兜底；探针用「同步 / await 之后」两种写法验证过能分开                                                                                           |
| `tests/e2e/export.spec.ts` 其余两条（CSV 下载 / JSON schema 2） | NotFoundError                                                        | 同类               | 同一个 `seed`，已修                                                                                                                                                                                                                                                                                                                               |
| `tests/e2e/save-lock.spec.ts` 连按两次回车                      | 面板「没关」（金额 ¥0，toBeHidden 超时）                             | 不同类             | 第二次回车晚于面板关闭（180ms 定时器）时，焦点已回到「记一笔」按钮，回车又开了一个新面板。改成在页面里派发两次回车、间隔 60ms（与 App 的定时器同线程，顺序固定）。应用行为可接受，不改                                                                                                                                                            |
| `stats-donut`（feat/pie-quandian 分支，尚未合入 main）          | 偶发拿到空分类 / 找不到分类名                                        | 同类，且更隐蔽     | 它的 `seed` 用「循环裸开库直到有 transactions 表」。库不存在时第一次裸开就会**抢先建出空 v1 库**；App 随后从 v1 升级，**不再执行 populate，categories 为 0**（`idb-race.spec.ts` 机制② 已确定性复现）。建议饼图分支合入后把 `seed` 开头的轮询换成 `await waitDbReady(page)`（`import { waitDbReady } from '../helpers/idb-ready'`），本分支不动它 |

复现命令（e2e 配置要换端口时临时拷一份 `playwright.config.ts`）：`pnpm exec playwright test -c <cfg> --project=iphone-webkit tests/e2e/export.spec.ts tests/e2e/save-lock.spec.ts --repeat-each=30 --workers=12`。修复前 22/138 失败，修复后 240/240 通过。

另：同样 12 worker 下 `categories.spec.ts`「删除有账目的分类」、`hit-areas.spec.ts`（toast / 手动排序两条）在 216 次里各有零星 30s 超时（共 4 次），是整机负载（别的 agent 的回归同时在跑）造成的点击超时，没有 IndexedDB 错误；没有处理，需要的话单独立项。

## 给前端的建议（不改应用代码）

启动时主动 `db.open()`，并在就绪后暴露信号（例如 `document.documentElement.dataset.dbReady = '1'` 或全局 promise），测试直接等它，不用轮询 `indexedDB.databases()`。在此之前，测试里不要裸开不带版本号的 `jizhang`。
