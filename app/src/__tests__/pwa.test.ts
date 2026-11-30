// F2：Service Worker 不能把 /api/ 的导航请求回退成 index.html。
import { describe, expect, it } from 'vitest';
import { NAVIGATE_FALLBACK_DENYLIST, workbox } from '../../pwa.workbox';

const denied = (p: string) => NAVIGATE_FALLBACK_DENYLIST.some((r) => r.test(p));

describe('Workbox 导航回退', () => {
  it.each(['/api/v1/auth/login', '/api/v1/auth/login?return=%2F', '/api/', '/api/v1/sync/pull'])('%s 不回退', (p) =>
    expect(denied(p)).toBe(true),
  );
  it.each(['/', '/stats', '/me/export', '/apiary', '/x/api/y'])('%s 仍回退到 index.html', (p) =>
    expect(denied(p)).toBe(false),
  );
  it('配置里确实启用了 denylist，且没有任何运行时缓存规则匹配 /api/', () => {
    expect(workbox?.navigateFallback).toBe('/index.html');
    expect(workbox?.navigateFallbackDenylist).toBe(NAVIGATE_FALLBACK_DENYLIST);
    for (const r of workbox?.runtimeCaching ?? []) {
      const p = r.urlPattern;
      if (p instanceof RegExp) expect(p.test('https://x.test/api/v1/sync/pull')).toBe(false);
      else throw new Error('runtimeCaching 只允许正则，便于审计');
    }
  });
});
