# 记账 PWA（M3 试用版）

纯本地 PWA：React 19 + Vite + TypeScript（strict），Dexie（IndexedDB），vite-plugin-pwa（Workbox）。设计规范见 `../design/design-system.md`（A 纸本手账）。

```bash
pnpm i
pnpm dev                      # 开发
pnpm test                     # Vitest 单测（src/core 金额算式、时间、汇总、ULID；src/__tests__ 数据库与备份）
pnpm build && pnpm size       # 构建 + 首包 JS 体积门禁（gzip ≤ 200 KB）
pnpm test:e2e                 # Playwright：WebKit iPhone 14 冒烟 + Chromium 离线（SW）
node scripts/serve.mjs 4321                 # 试用期静态服务（默认只绑 127.0.0.1）
node scripts/serve.mjs --host 0.0.0.0 4321  # 同上，允许局域网访问
node scripts/screens.mjs      # 真实运行截图 → ../design/m3-screens
python3 scripts/subset-font.py  # 改了宋体大字的固定文案后，重新子集化 JZ Serif
python3 scripts/make-icons.py   # 重新生成图标与 iOS 启动屏
```

目录：`src/core`：纯函数业务规则，不依赖 DOM，以后迁到 `packages/core`。`src/db.ts`：本地数据库。`src/backup.ts`：导出、恢复。`src/components`、`src/pages`：界面。

数据约定：金额为整数“分”；id 为 ULID；时间为 UTC 毫秒，展示按 Asia/Shanghai；软删除用 `deleted_at`；每条记录都带 `updated_at` 和 `device_id`，方便迭代 2 做增量同步（last-write-wins）。默认分类用固定 id（如 `cat_exp_food`），多台设备不会各生成一套。
