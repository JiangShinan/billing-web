import { createRemoteJWKSet, jwtVerify, errors as joseErrors, type JWTVerifyGetKey } from 'jose';
import { ApiError } from './errors';
import type { AuthUser, Env } from './env';

/**
 * Cloudflare Access JWT 校验（纵深防御：即使 Access 被误配置或 Worker 被直连，也拒绝未认证请求）。
 * - 令牌来源：请求头 Cf-Access-Jwt-Assertion（Access 在边缘注入；不读 Cookie，避免被跨站请求利用）
 * - 签名：RS256，公钥来自 <team>/cdn-cgi/access/certs（JWKS，按 kid 选钥；内存缓存 10 分钟，未知 kid 时冷却 30 秒后刷新）
 * - 声明：iss 必须等于团队域名；aud 必须包含应用 AUD Tag；exp/nbf 校验（容忍 60 秒时钟偏差）；sub 必须非空
 */
const jwksCache = new Map<string, JWTVerifyGetKey>();

function getJwks(certsUrl: string): JWTVerifyGetKey {
  let jwks = jwksCache.get(certsUrl);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(certsUrl), { cacheMaxAge: 10 * 60_000, cooldownDuration: 30_000, timeoutDuration: 5_000 });
    jwksCache.set(certsUrl, jwks);
  }
  return jwks;
}

/** 测试用：清空 JWKS 缓存 */
export function resetJwksCache(): void {
  jwksCache.clear();
}

export function assertAuthConfig(env: Env): { issuer: string; audience: string } {
  const issuer = (env.ACCESS_TEAM_DOMAIN ?? '').replace(/\/+$/, '');
  const audience = env.ACCESS_AUD ?? '';
  // 失败即关闭：占位值或缺失时拒绝一切请求，而不是放行
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) || issuer.includes('replace_me') || !audience || /REPLACE_ME/i.test(audience)) {
    throw new ApiError(500, 'CONFIG_ERROR', 'Access 配置缺失或仍为占位值');
  }
  return { issuer, audience };
}

export async function verifyAccessJwt(request: Request, env: Env): Promise<AuthUser> {
  const { issuer, audience } = assertAuthConfig(env);
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) throw new ApiError(401, 'UNAUTHENTICATED', '缺少 Access 令牌，请重新登录');

  let payload;
  try {
    ({ payload } = await jwtVerify(token, getJwks(`${issuer}/cdn-cgi/access/certs`), {
      issuer,
      audience,
      algorithms: ['RS256'],
      clockTolerance: 60,
      requiredClaims: ['exp', 'iat', 'sub'],
    }));
  } catch (e) {
    const reason =
      e instanceof joseErrors.JWTExpired ? 'expired'
      : e instanceof joseErrors.JWTClaimValidationFailed ? `claim:${e.claim}`
      : e instanceof joseErrors.JWSSignatureVerificationFailed ? 'signature'
      : e instanceof joseErrors.JWKSNoMatchingKey ? 'unknown_kid'
      : e instanceof joseErrors.JWKSTimeout || e instanceof joseErrors.JOSEError ? (e as joseErrors.JOSEError).code
      : 'malformed';
    throw new ApiError(401, 'UNAUTHENTICATED', 'Access 令牌无效或已过期，请重新登录', { reason });
  }

  const sub = typeof payload.sub === 'string' ? payload.sub : '';
  if (!sub) throw new ApiError(401, 'UNAUTHENTICATED', '令牌缺少用户标识（服务令牌不允许访问数据接口）');
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : null;

  const allow = (env.ALLOWED_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (allow.length > 0 && (!email || !allow.includes(email))) {
    throw new ApiError(403, 'FORBIDDEN', '该账号无权访问');
  }
  return { id: sub, email };
}
