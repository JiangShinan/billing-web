# jizhang-api（Cloudflare Workers + D1 + R2）

设计：`../docs/08-backend-design.md` ｜ 契约：`openapi.yaml` ｜ ADR：`../docs/adr/0013`（同步）、`0014`（JWT 与 PWA 登录，原 ADR-0003）、`0015`（备份）、`0016`（框架）

> 本目录只用本地 Miniflare，不连接任何 Cloudflare 账号。`wrangler.toml` 中的 ID 与 Access 配置均为占位值；占位配置下数据接口会以 `CONFIG_ERROR` 拒绝（失败即关闭）。

```bash
pnpm install
pnpm test                 # vitest + @cloudflare/vitest-plugin（35 个用例）
pnpm typecheck            # tsc --noEmit
pnpm db:migrate:local     # wrangler d1 migrations apply DB --local
pnpm dev                  # wrangler dev --local；curl localhost:8787/api/v1/health
curl "http://localhost:8787/cdn-cgi/local/scheduled"   # 本地手动触发备份 Cron

# 恢复：备份(.json.gz/.json) → SQL → 执行
node scripts/backup-to-sql.ts backup.json.gz --user <sub> --mode merge|replace --out restore.sql
npx wrangler d1 execute DB --local --file restore.sql   # 生产 --remote 须经 PM/Jason 批准
```

接口：`GET /api/v1/health`、`GET /api/v1/me`、`GET /api/v1/auth/login`、`GET /api/v1/sync/pull`、`POST /api/v1/sync/push`。
