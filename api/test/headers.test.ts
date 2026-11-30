import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { call, makeKey, mockJwks, pushReq, token, type KeySet } from './helpers';
import { SECURITY_HEADERS } from '../src/security-headers';

let key: KeySet;
beforeAll(async () => { key = await makeKey('kid-hdr'); });
beforeEach(() => { vi.restoreAllMocks(); mockJwks([key]); });

const EXPECTED: Record<string, string> = {
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'cross-origin-resource-policy': 'same-origin',
  'cross-origin-opener-policy': 'same-origin',
};

function expectSecure(r: Response) {
  for (const [k, v] of Object.entries(EXPECTED)) expect(r.headers.get(k), k).toBe(v);
  expect(r.headers.get('permissions-policy')).toContain('camera=()');
}

describe('SEC-08 安全响应头覆盖所有响应', () => {
  it('常量包含 PM 要求的全部头', () => {
    for (const k of Object.keys(EXPECTED)) expect(SECURITY_HEADERS[k]).toBe(EXPECTED[k]);
  });

  it('200 健康检查', async () => {
    const r = await call('/api/v1/health');
    expect(r.status).toBe(200);
    expectSecure(r);
  });

  it('200 已登录 /me', async () => {
    const r = await call('/api/v1/me', { jwt: await token(key, { sub: 'hdr-user' }) });
    expect(r.status).toBe(200);
    expectSecure(r);
  });

  it('302 登录重定向（含开放重定向被拦截后的 302）', async () => {
    const jwt = await token(key, { sub: 'hdr-user' });
    for (const ret of ['/me?tab=1', '//evil.example']) {
      const r = await call(`/api/v1/auth/login?return=${encodeURIComponent(ret)}`, { jwt, redirect: 'manual' });
      expect(r.status).toBe(302);
      expectSecure(r);
    }
  });

  it('401 未登录 / 403 跨站 / 404 / 400 / 415', async () => {
    const jwt = await token(key, { sub: 'hdr-user' });
    const cases: Array<[Promise<Response>, number]> = [
      [call('/api/v1/me'), 401],
      [call('/api/v1/sync/push', { method: 'POST', jwt, headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' }), 403],
      [call('/api/v1/nope', { jwt }), 404],
      [call('/nope'), 404],
      [pushReq(jwt, { device_id: 'd', changes: { bogus: [] } }), 400],
      [call('/api/v1/sync/push', { method: 'POST', jwt, headers: { 'content-type': 'text/plain', 'idempotency-key': 'idem-placeholder-415' }, body: '{}' }), 415], // gitleaks:allow 假幂等键
    ];
    for (const [p, status] of cases) {
      const r = await p;
      expect(r.status).toBe(status);
      expectSecure(r);
    }
  });

  it('500 配置错误（失败即关闭）也带安全头', async () => {
    const { env } = await import('cloudflare:test');
    const { default: worker } = await import('../src/index');
    const { createExecutionContext } = await import('cloudflare:test');
    const r = await worker.fetch(new Request('https://jz.example.test/api/v1/me'), { ...env, ACCESS_AUD: '' } as never, createExecutionContext());
    expect(r.status).toBe(500);
    expectSecure(r);
  });
});
