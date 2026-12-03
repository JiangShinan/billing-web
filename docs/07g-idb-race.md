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

## 给前端的建议（不改应用代码）

启动时主动 `db.open()`，并在就绪后暴露信号（例如 `document.documentElement.dataset.dbReady = '1'` 或全局 promise），测试直接等它，不用轮询 `indexedDB.databases()`。在此之前，测试里不要裸开不带版本号的 `jizhang`。
