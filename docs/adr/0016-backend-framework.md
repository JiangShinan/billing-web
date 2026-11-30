# ADR-0016：后端框架与库——Hono + zod + jose，测试用 @cloudflare/vitest-plugin

- 状态：提议
- 日期：2026-11-30（UTC+8）
- 决策人：后端 bot，PM 复核
- 关联：团队规范 3.3（建议技术栈）、2（依赖需说明理由）；ADR-0013、ADR-0014

## 背景
> 编号说明：0001–0003 属运维（正改号为 0010–0012），0007–0009 属前端；后端 ADR 统一从 0013 起编。

Worker 需要路由与错误处理、严格输入校验、JWT/JWKS 验签，并能在本地 workerd 中跑集成测试。约束：免费版 Worker 脚本 ≤ 3 MB（压缩后）、CPU 10 ms/请求；依赖越少越好。

## 备选方案
| 方案 | 优点 | 缺点 | 成本 | 风险 |
|---|---|---|---|---|
| A. **Hono + zod + jose** | Hono 为 Workers 原生、体积小；zod 校验即类型；jose 支持 WebCrypto、远程 JWKS 缓存与 kid 轮换，是 Workers 上验 JWT 的事实标准 | 3 个运行时依赖 | ¥0 | 低 |
| B. 原生 fetch handler + 手写校验 + 手写 JWKS | 零依赖 | 手写 JWT 验签与 JWKS 缓存易出安全漏洞 | ¥0 | 高 |
| C. itty-router + valibot | 更小 | 团队规范已建议 Hono/zod；收益有限 | ¥0 | 低 |

测试：`@cloudflare/vitest-pool-workers` 已更名为 `@cloudflare/vitest-plugin`（旧包 README 标注弃用，2026-11-30 npm 查询），选新包 1.10.1 + vitest 4.1。

## 决策
采用 A；测试用 `@cloudflare/vitest-plugin`，在本地 Miniflare（workerd）中运行，D1/R2 为本地模拟。

## 理由
JWT 校验是安全关键路径，用成熟库而不是手写；zod 让"逐条拒绝"实现简单；Hono 与 Workers 绑定类型集成好。

## 后果
- 正面：实现紧凑（src 约 600 行）；35 个集成测试 2 秒内跑完。
- 负面 / 技术债：zod 4 体积较大（仍远低于 3 MB 上限），如 CPU 预算吃紧可换 `zod/mini`。
- 需要的后续动作：CI 中加入 `pnpm typecheck && pnpm test`；Dependabot 关注 jose 安全公告。

## 回滚 / 退出策略
三个库都只在边界层使用（路由、校验、验签），替换成本各约 0.5 人日。
