import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { SignJWT, exportJWK, generateKeyPair, type JWK } from 'jose';
import { vi } from 'vitest';
import worker from '../src/index';
import { resetJwksCache } from '../src/auth';

export const ISS = 'https://jizhang-test.cloudflareaccess.com';
export const AUD = 'test-aud-0123456789abcdef';
export const BASE = 'https://jz.example.test';

/** 本地自生成的“Access 签名密钥”，模拟 /cdn-cgi/access/certs */
export interface KeySet { kid: string; privateKey: CryptoKey; jwk: JWK }
export async function makeKey(kid: string): Promise<KeySet> {
  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
  return { kid, privateKey, jwk: { ...(await exportJWK(publicKey)), kid, alg: 'RS256', use: 'sig' } };
}

export let certsFetches = 0;
/** 拦截对 JWKS 地址的 fetch，返回本地公钥；其他请求一律报错（测试不出网） */
export function mockJwks(keys: KeySet[]) {
  resetJwksCache();
  certsFetches = 0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === `${ISS}/cdn-cgi/access/certs`) {
      certsFetches++;
      return Response.json({ keys: keys.map((k) => k.jwk), public_cert: {}, public_certs: [] });
    }
    throw new Error(`测试中不允许外部请求：${url}`);
  });
}

export async function token(key: KeySet, opts: { sub?: string; email?: string; aud?: string; iss?: string; expSec?: number; iatSec?: number } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const jwt = new SignJWT({ email: opts.email ?? 'jason@example.com', type: 'app', identity_nonce: 'x' })
    .setProtectedHeader({ alg: 'RS256', kid: key.kid })
    .setIssuer(opts.iss ?? ISS)
    .setAudience(opts.aud ?? AUD)
    .setIssuedAt(opts.iatSec ?? now - 10)
    .setExpirationTime(opts.expSec ?? now + 3600);
  if (opts.sub !== '') jwt.setSubject(opts.sub ?? 'user-jason');
  return jwt.sign(key.privateKey);
}

export async function call(path: string, init: RequestInit & { jwt?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.jwt) headers.set('Cf-Access-Jwt-Assertion', init.jwt);
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(BASE + path, { ...init, headers }), env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

let n = 0;
export const idem = () => `idem-${Date.now()}-${n++}`;

export async function pushReq(jwt: string, body: unknown, key = idem()) {
  return call('/api/v1/sync/push', {
    method: 'POST', jwt, body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'idempotency-key': key },
  });
}

export async function pullReq(jwt: string, cursor?: string | null, limit?: number) {
  const q = new URLSearchParams();
  if (cursor) q.set('cursor', cursor);
  if (limit) q.set('limit', String(limit));
  return call(`/api/v1/sync/pull?${q}`, { jwt });
}

/** 合成测试数据（无真实账单） */
export function tx(id: string, over: Record<string, unknown> = {}) {
  const t = 1_764_480_000_000; // 2025-11-30 附近的固定时间
  return {
    id, type: 'expense', amount_cents: 3500, category_id: 'cat_exp_food', occurred_at: t, note: '午饭',
    channel: 'wechat', exclude_from_stats: 0, source: 'manual', external_id: null, counterparty: null,
    raw_channel: null, refund_of: null, import_batch_id: null, raw: null,
    created_at: t, updated_at: t, deleted_at: null, device_id: 'DEV_A', ...over,
  };
}
