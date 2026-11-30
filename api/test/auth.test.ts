import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { AUD, call, certsFetches, makeKey, mockJwks, token, type KeySet } from './helpers';

let good: KeySet, rogue: KeySet;
beforeAll(async () => { good = await makeKey('kid-good'); rogue = await makeKey('kid-good'); /* 同 kid 不同密钥 = 伪造签名 */ });
beforeEach(() => { vi.restoreAllMocks(); mockJwks([good]); });

const me = (jwt?: string) => call('/api/v1/me', { jwt });

describe('Access JWT 校验', () => {
  it('健康检查无需令牌，且不泄露配置', async () => {
    const r = await call('/api/v1/health');
    expect(r.status).toBe(200);
    const body = await r.json<Record<string, unknown>>();
    expect(body.status).toBe('ok');
    expect(JSON.stringify(body)).not.toContain(AUD);
    expect(r.headers.get('cache-control')).toBe('no-store');
  });

  it('有效令牌 → 200，返回 sub 作为 user_id', async () => {
    const r = await me(await token(good));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ user_id: 'user-jason', email: 'jason@example.com' });
  });

  it('缺少令牌 → 401 UNAUTHENTICATED 且带 WWW-Authenticate', async () => {
    const r = await me();
    expect(r.status).toBe(401);
    expect((await r.json<{ error: { code: string } }>()).error.code).toBe('UNAUTHENTICATED');
    expect(r.headers.get('www-authenticate')).toContain('CloudflareAccess');
  });

  it('签名无效（同 kid 不同私钥）→ 401', async () => {
    const r = await me(await token(rogue));
    expect(r.status).toBe(401);
    expect((await r.json<{ error: { details: { reason: string } } }>()).error.details.reason).toBe('signature');
  });

  it('过期（超出 60 秒容差）→ 401 expired', async () => {
    const now = Math.floor(Date.now() / 1000);
    const r = await me(await token(good, { expSec: now - 120, iatSec: now - 3600 }));
    expect(r.status).toBe(401);
    expect((await r.json<{ error: { details: { reason: string } } }>()).error.details.reason).toBe('expired');
  });

  it('aud 错误 → 401', async () => {
    const r = await me(await token(good, { aud: 'some-other-app' }));
    expect(r.status).toBe(401);
    expect((await r.json<{ error: { details: { reason: string } } }>()).error.details.reason).toBe('claim:aud');
  });

  it('iss 错误 → 401', async () => {
    const r = await me(await token(good, { iss: 'https://evil.cloudflareaccess.com' }));
    expect(r.status).toBe(401);
  });

  it('alg=none / 乱码令牌 → 401', async () => {
    const none = `${btoa(JSON.stringify({ alg: 'none', typ: 'JWT' }))}.${btoa(JSON.stringify({ sub: 'x', aud: AUD }))}.`;
    expect((await me(none)).status).toBe(401);
    expect((await me('not-a-jwt')).status).toBe(401);
  });

  it('缺少 sub（如服务令牌）→ 401', async () => {
    expect((await me(await token(good, { sub: '' }))).status).toBe(401);
  });

  it('未知 kid（密钥轮换）会刷新 JWKS 后通过', async () => {
    const rotated = await makeKey('kid-rotated');
    mockJwks([good]);
    expect((await me(await token(good))).status).toBe(200);
    expect(certsFetches).toBe(1);
    expect((await me(await token(good))).status).toBe(200);
    expect(certsFetches).toBe(1); // 命中缓存
    mockJwks([good, rotated]);
    expect((await me(await token(rotated))).status).toBe(200);
  });

  it('邮箱白名单（纵深防御）：不在名单 → 403', async () => {
    const e = { ...env, ALLOWED_EMAILS: 'jason@example.com' };
    const { default: worker } = await import('../src/index');
    const { createExecutionContext } = await import('cloudflare:test');
    const req = (jwt: string) => new Request('https://jz.example.test/api/v1/me', { headers: { 'Cf-Access-Jwt-Assertion': jwt } });
    expect((await worker.fetch(req(await token(good, { email: 'mallory@example.com' })), e, createExecutionContext())).status).toBe(403);
    expect((await worker.fetch(req(await token(good, { email: 'Jason@Example.com' })), e, createExecutionContext())).status).toBe(200);
  });

  it('配置仍为占位值时失败即关闭 → 500 CONFIG_ERROR', async () => {
    const e = { ...env, ACCESS_AUD: 'REPLACE_ME_ACCESS_APPLICATION_AUD_TAG' };
    const { default: worker } = await import('../src/index');
    const { createExecutionContext } = await import('cloudflare:test');
    const r = await worker.fetch(new Request('https://jz.example.test/api/v1/me', { headers: { 'Cf-Access-Jwt-Assertion': await token(good) } }), e, createExecutionContext());
    expect(r.status).toBe(500);
    expect((await r.json<{ error: { code: string } }>()).error.code).toBe('CONFIG_ERROR');
  });

  it('写请求的跨站 Origin → 403；非 JSON Content-Type → 415', async () => {
    const jwt = await token(good);
    const r1 = await call('/api/v1/sync/push', { method: 'POST', jwt, body: '{}', headers: { origin: 'https://evil.example', 'content-type': 'application/json', 'idempotency-key': 'abcdefgh1' } });
    expect(r1.status).toBe(403);
    const r2 = await call('/api/v1/sync/push', { method: 'POST', jwt, body: '{}', headers: { 'content-type': 'text/plain', 'idempotency-key': 'abcdefgh2' } });
    expect(r2.status).toBe(415);
  });

  it('重新登录入口只允许站内相对路径（防开放重定向）', async () => {
    const jwt = await token(good);
    const ok = await call('/api/v1/auth/login?return=%2F%3Fsynced%3D1', { jwt, redirect: 'manual' });
    expect(ok.status).toBe(302);
    expect(ok.headers.get('location')).toBe('/?synced=1');
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example']) {
      const r = await call(`/api/v1/auth/login?return=${encodeURIComponent(bad)}`, { jwt, redirect: 'manual' });
      expect(r.headers.get('location')).toBe('/');
    }
    expect((await call('/api/v1/auth/login', { redirect: 'manual' })).status).toBe(401);
  });
});
