# ADR-0018：系统分类保护与引用完整性——固定 id 规则前后端共用，引用完整性归客户端

- 状态：已接受（PM 裁定 2026-11-30，review a749e5c (a)(b)）
- 日期：2026-11-30（UTC+8）
- 决策人：PM；后端 bot 起草
- 关联：`docs/reviews/backend-review-a749e5c.md`（P1-1、P2-1、P2-2）；`docs/08-backend-design.md` 2.5；ADR-0013（同步协议）；PRD 第 9 节默认分类、FR-3.2；设计规范 §11.5（兜底分类）；`shared/schema/src/system-categories.ts`

## 背景
"待分类"（支出）和"其他收入"（收入）是兜底分类：导入规则不命中、引用失配时都会落到这两个分类上。PRD 写明系统分类不可删除。
a749e5c 只在**前端恢复路径**里保护系统分类，而且是按"本机这条是不是 `is_system = 1`"来判断的。review 发现三个缺口：
1. 同步路径不拦：服务端照收改写，前端 `mergePulled` / `mergeConflict` 照写（P1-1）。
2. 本机缺失系统分类时，备份可以把它写回成普通分类（P2-1）。
3. 交易、规则可以引用不存在或类型不符的分类（P2-2）。

## 备选方案
| 方案 | 优点 | 缺点 | 成本 | 风险 |
|---|---|---|---|---|
| A. **固定 id 清单 + 纯函数放 shared/schema，前后端共用；服务端单条拒绝；引用完整性由客户端修正** | 规则只写一份；按 id 判断，不受本机现状影响；不含 zod，可进首包；离线乱序推送不会被误拒 | 引用完整性依赖每个客户端都做对，需要测试覆盖 | ¥0 | 低 |
| B. 只在前端保护 | 改动最小 | 旧版本或有 bug 的客户端推上来的数据会被服务端照收并扩散到所有设备 | ¥0 | 高 |
| C. 服务端用 D1 外键 + 触发器同时保证系统分类和引用完整性 | 数据库层强约束 | 分批、乱序、离线推送会被误拒并卡在 outbox；软删除分类仍需被历史交易引用，外键表达不了；回滚和恢复更复杂 | ¥0 | 中高 |

## 决策
采用 A：
- **系统分类清单**：`cat_exp_uncategorized`（待分类，expense）、`cat_inc_other`（其他收入，income），与前端 F1 种子一致（两条都是 `is_system = 1`）。新增系统分类时要同时改清单和种子。
- **规则**：系统分类的 `id`、`type`、`is_system` 不可改，不可删（含 `deleted_at` 软删），不可隐藏（`hidden`）；`name`、`sort_order`、`icon`、`color` 可改。按固定 id 判断；非系统 id 不得 `is_system = 1`。
- **兜底**：支出 → 待分类，收入 → 其他收入（`FALLBACK_CATEGORY_ID_BY_TYPE`）。
- **实现**：`@jizhang/schema/system-categories` 子入口，不含 zod（全部导出约 0.8 KB gzip，含补充裁定的 checkCategoryChange），主入口转出。导出：
  - 常量：`SYSTEM_CATEGORIES`、`SYSTEM_CATEGORY_IDS`、`FALLBACK_CATEGORY_ID_BY_TYPE`；
  - 判断与修复：`isSystemCategoryId`、`fallbackCategoryId`、`checkSystemCategoryChange`（结构化违反项，code `SYSTEM_CATEGORY`）、`normalizeSystemCategory`（客户端修复用）；
  - 引用检查：`checkCategoryRef`。
- **服务端**：迭代 2 在 push 中逐条调用，违反的单条拒绝 `SYSTEM_CATEGORY`，OpenAPI 增加该拒绝码。服务端**不做**引用外键。
- **前端**：分类管理页按 `isSystemCategoryId` 隐藏"删除""隐藏"、锁定类型；恢复路径和 `mergePulled` / `mergeConflict` 调用 `checkSystemCategoryChange`；恢复、导入、合并时用 `checkCategoryRef` 把失配引用改挂兜底分类。

## 排期
| 项 | 归属 | 时间 |
|---|---|---|
| 共享清单、函数、测试 | 后端 | 迭代 1（已完成） |
| 恢复路径改按固定 id 判断（P2-1）、引用修正（P2-2）、门禁正向对照（P2-3）、5 MB 边界（P2-4） | 前端 | 迭代 1 收尾 |
| 反例用例（review 第 4 节清单） | QA | 迭代 1 收尾 |
| 服务端 `SYSTEM_CATEGORY` / `CATEGORY_TYPE_IMMUTABLE` 单条拒绝 + OpenAPI；前端 `core/sync.ts` 合并调用 `checkCategoryChange` | 后端 / 前端 | **迭代 2 打开同步前的门槛** |

## 补充裁定（2026-11-30）：所有分类创建后都不能改 type
- **裁定**：普通分类也一样，创建后 `type` 不可改。想换类型就新建分类。这样可以避免改 type 后，下面的交易因类型失配被悄悄挪到兜底分类。设计不提供类型切换。
- **实现**：`@jizhang/schema/system-categories` 新增 `checkCategoryChange(before | undefined, after)`，内部调用 `checkSystemCategoryChange`，两类违规一起返回。返回 `{ ok: true }`，或 `{ ok: false, code, codes, violations[] }`，每个违反项带 `rule`（`SYSTEM_CATEGORY` / `CATEGORY_TYPE_IMMUTABLE`）、`field`、`reason`。
  - before 存在、id 相同、type 不同：拒 `CATEGORY_TYPE_IMMUTABLE / type / TYPE_CHANGED`。
  - before 为 undefined（新建、本机缺失）：不比较 type。
  - id 不同：视为两条分类，不比较 type。
  - 系统分类改 type：两条都报，主码 `SYSTEM_CATEGORY`。
  - `checkSystemCategoryChange` 的签名和语义不变。
- **调用方**：前端编辑、恢复、同步合并，以及服务端 push（迭代 2），统一改调 `checkCategoryChange`；服务端单条拒绝码多一个 `CATEGORY_TYPE_IMMUTABLE`，与 `SYSTEM_CATEGORY` 一起是迭代 2 打开同步的门槛。
- **`checkCategoryRef`** 保留，只用于处理历史脏数据：旧备份、旧设备上已经存在的类型失配和缺失引用。
- **不另开 ADR**：这条是同一决策（分类不变量由共享纯函数守住、服务端单条拒绝、引用完整性归客户端）的范围扩展，没有新的取舍。

## 理由
- 规则按固定 id 写，不依赖任何一端的现有数据，两端得出的结论一致，本机缺失时也能拦住。
- 系统分类是数据不变量，服务端必须守住，否则一个坏客户端就会把破坏扩散到所有设备。
- 引用完整性在离线优先、分批乱序推送的模型下不适合由服务端硬约束；LWW 收敛后由客户端统一修正，代价最小。

## 后果
- 正面：
  - 恢复、同步、服务端三条路径用同一套规则；
  - 前端首包能直接用清单（不含 zod）；
  - 违反项是结构化的，便于提示用户和排查。
- 负面 / 技术债：
  - 服务端无法发现"引用不存在的分类"，要靠客户端测试覆盖，以及 QA 的反例清单；
  - 将来如果要让系统分类可以隐藏或改类型，需要新的裁定并同步改规则、测试和本 ADR。
