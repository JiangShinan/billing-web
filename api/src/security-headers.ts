/**
 * API 安全响应头（SEC-08）。
 * `/api/*` 由 Worker 响应，Pages 的 `_headers` 管不到，所以 Worker 自己给**每一个**响应加：
 * 200 / 4xx / 5xx / 404 / 302 登录重定向 / 未捕获异常，统一在 fetch 出口处理，不依赖路由中间件。
 * API 只返回 JSON，没有任何需要渲染的文档 → CSP 用最严格的 default-src 'none'。
 * HSTS 不在这里加：由 Cloudflare 边缘对整个域名统一配置（见 08 文档 §7）。
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'cross-origin-resource-policy': 'same-origin',
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'x-permitted-cross-domain-policies': 'none',
});

/** 返回带安全头的响应。Response 头可能不可改（如 fetch 得到的响应），此时复制一份。 */
export function withSecurityHeaders(res: Response): Response {
  let out = res;
  try {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  } catch {
    out = new Response(res.body, res);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  }
  return out;
}
