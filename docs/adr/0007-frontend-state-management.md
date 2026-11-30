# ADR-0007：前端状态管理——React 内置 + Dexie liveQuery，不引入全局状态库

- 状态：已接受（PM 于 2026-11-30 拍板）
- 日期：2026-11-30（UTC+8）
- 决策人：前端 bot，PM 复核
- 关联：PRD 7.8 / 8（本地优先、首包 ≤ 200 KB）；US-09~29；`docs/09-iter1-frontend-plan.md` 第 5 节；团队规范 3.2 第 1、7 条

> 编号说明：团队规范第 4 节预留 ADR-0001~0006（前端技术栈、本地存储与同步等），目前 `docs/adr/` 里还没有这些文件。为避免撞号，本 ADR 从 0007 起编。

## 背景
M3 已经是“IndexedDB 为唯一数据源”：`src/hooks.ts` 的 `useLive()` 用 Dexie `liveQuery` 订阅查询，写入后界面自动刷新；界面状态（当前 Tab、面板开关、toast）都在 `App.tsx` 的 `useState` 里。迭代 1 要加编辑、分类管理、预算、统计、导出，`App.tsx` 会变大，还要让“明细 / 统计 / 预算”共用“当前查看的月份”。约束：单用户、离线优先、iPhone 主屏 PWA、首包 JS gzip ≤ 200 KB（现 105.7 KB）。

## 备选方案
| 方案 | 优点 | 缺点 | 体积（本地实测 Δgzip，见下） | 风险 |
|---|---|---|---|---|
| A. React 内置（useState / Context / useSyncExternalStore）+ 现有 `useLive`（Dexie liveQuery） | 零依赖；数据只有一个来源（IndexedDB），不会出现“store 和数据库不一致” | 要自己约束 Context 粒度，避免整树重渲染 | 0 KB | 低 |
| A'. 同 A，但把 `useLive` 换成官方 `dexie-react-hooks` 的 `useLiveQuery` | 官方维护，行为与 A 一致 | 和现有 `useLive` 功能重复，迁移无收益 | +0.4 KB（与 dexie 共享代码后） | 低 |
| B. Zustand 管 UI 状态 + liveQuery 管数据 | API 小，selector 精细订阅 | 多一个依赖；UI 状态很少，收益有限 | +0.4 KB | 低 |
| C. Jotai（原子化） | 派生状态写起来顺 | 心智负担更大；与 liveQuery 结合需要自写 atom | +2.9 KB | 中 |
| D. 把业务数据也放进 Zustand/Redux 再回写 IndexedDB | 读写同步 | 两份数据源，违背“IndexedDB 为唯一读写源”，写入失败难以可见 | ≥ +0.4 KB | 高（数据不一致、丢写） |

体积数据来源：2026-11-30 在 `/workspace/jizhang-bench` 用与 app 相同的 Vite 8.4 + React 19.3 打包最小用例，gzip level 9，减去“仅 React”基线 66.1 KB（脚本 `measure.mjs`）。全包对照：bundlephobia API（min+gzip）zustand@5.1.0 0.5 KB、jotai@3.0.2 3.2 KB、dexie-react-hooks@4.4.0 1.9 KB。

## 决策
采用 A：数据一律从 IndexedDB 经 `useLive`（liveQuery）读；少量跨页面 UI 状态（当前查看月份、导航栈、toast 队列、更新提示）用 2～3 个细粒度 Context + `useReducer`；不引入全局状态库。

## 理由
1. 数据已经有唯一来源 IndexedDB，liveQuery 跨组件、跨标签页都会自动刷新（Dexie 用 BroadcastChannel 通知），再加 store 只会多一份要同步的副本（团队规范 3.2 第 1、7 条）。
2. 需要共享的 UI 状态只有几项、变化频率低，Context 足够；按关注点拆成多个 Provider，可以避免一处变化导致整树重渲染。
3. 0 字节。B 方案只多 0.4 KB，体积不是主要理由，主要理由是不重复建模。
4. 迭代 2 的同步只要监听 Dexie 写入（hooks / `updated_at` 游标），和 UI 状态无关，A 方案不挡路。

## 后果
- 正面：依赖不变；写入路径集中在 `src/db.ts`（统一补 `updated_at` / `device_id` / 校验），便于迭代 2 同步。
- 负面 / 技术债：要自觉控制 Context 粒度；`useLive` 的 deps 需要手写（已有 eslint 注释），后续加 ESLint 时配 `react-hooks` 规则检查。
- 后续动作：把 `App.tsx` 拆为 `AppShell` + `ViewMonthProvider` + `NavProvider` + `ToastProvider`；写入函数集中在 `db.ts` / `repo/*`；为 `useLive` 写一个带 fake-indexeddb 的单测。

## 回滚 / 退出策略
如果 UI 状态变复杂（例如迭代 2 的导入预览向导跨多屏），可以只为那一块引入 Zustand（+0.4 KB），把对应 Context 换成 store，页面组件接口不变；代价约 2～3 小时。
