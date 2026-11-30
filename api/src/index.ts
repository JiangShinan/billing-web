import './zod-locale';
import { Hono } from 'hono';
import { ApiError, errorResponse } from './errors';
import { verifyAccessJwt } from './auth';
import type { AuthUser, Env } from './env';
import { log } from './log';
import { MAX_BODY_BYTES } from './schema';
import { pull, push } from './sync';
import { runDailyBackup } from './backup';
import { withSecurityHeaders } from './security-headers';

const API_VERSION = '0.1.0';

const app = new Hono<{ Bindings: Env; Variables: { user: AuthUser } }>().basePath('/api/v1');

// 健康检查：不需要令牌，不返回任何数据或配置
app.get('/health', (c) => c.json({ status: 'ok', version: API_VERSION, server_time: Date.now() }));

// 其余接口：校验 Access JWT；写操作再做同源检查（CSRF 纵深防御）
app.use('*', async (c, next) => {
  const user = await verifyAccessJwt(c.req.raw, c.env);
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    const origin = c.req.header('origin');
    if (origin && origin !== new URL(c.req.url).origin) throw new ApiError(403, 'FORBIDDEN', '不允许跨站请求');
  }
  c.set('user', user);
  await next();
});

app.get('/me', (c) => {
  const u = c.get('user');
  return c.json({ user_id: u.id, email: u.email, server_time: Date.now() });
});

// 重新登录入口：PWA 在 401 后整页跳转到这里（受 Access 保护 → 走 Access 登录 → 回到这里 → 302 回 App）
app.get('/auth/login', (c) => {
  const ret = c.req.query('return') ?? '/';
  const safe = /^\/(?![/\\])[\w\-./?=&#%]*$/.test(ret) ? ret : '/'; // 只允许站内相对路径，防开放重定向
  return c.redirect(safe, 302);
});

app.get('/sync/pull', (c) => pull(c.env, c.get('user'), new URL(c.req.url)));

app.post('/sync/push', async (c) => {
  const ct = c.req.header('content-type') ?? '';
  if (!/^application\/json\b/i.test(ct)) throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type 必须为 application/json');
  const key = c.req.header('idempotency-key') ?? '';
  if (!/^[0-9A-Za-z_-]{8,64}$/.test(key)) throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED', '缺少或非法的 Idempotency-Key 请求头');
  const len = Number(c.req.header('content-length') ?? '0');
  if (len > MAX_BODY_BYTES) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', '请求体超过 1 MB');
  const text = await c.req.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', '请求体超过 1 MB');
  return push(c.env, c.get('user'), text, key);
});

app.notFound(() => errorResponse(404, 'NOT_FOUND', '接口不存在'));

app.onError((err) => {
  if (err instanceof ApiError) {
    if (err.status >= 500) log('api.error', { code: err.code });
    const res = errorResponse(err.status, err.code, err.message, err.details);
    if (err.status === 401) res.headers.set('www-authenticate', 'CloudflareAccess realm="jizhang"');
    return res;
  }
  log('api.error', { code: 'INTERNAL', error: String(err).slice(0, 200) });
  return errorResponse(500, 'INTERNAL', '服务器内部错误');
});

export default {
  // 安全头在出口统一加（SEC-08）：覆盖所有状态码，包括 302 登录重定向和兜底 500
  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    let res: Response;
    try {
      res = await app.fetch(req, env, ctx);
    } catch (err) {
      log('api.error', { code: 'INTERNAL', error: String(err).slice(0, 200) });
      res = errorResponse(500, 'INTERNAL', '服务器内部错误');
    }
    return withSecurityHeaders(res);
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    // 直接 await：失败会让本次 Cron 记为失败，便于在 Workers Logs / 告警中发现
    void ctx;
    const r = await runDailyBackup(env);
    log('backup.done', { users: r.users, written: r.written.length, deleted: r.deleted.length });
  },
} satisfies ExportedHandler<Env>;
