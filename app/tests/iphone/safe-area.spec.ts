// safe-area：注入 iPhone 14 的安全区后，每个页面上看得见、点得到的控件都不能落在刘海区（顶部 47pt）和 Home 指示条区（底部 34pt）。
// 判定：控件中心点在视口内、中心点上最上层的就是它（没被盖住），它的上下边不能伸进不安全区。
import type { Page } from '@playwright/test';
import { SAFE, VIEW, expect, keys, seed, tab, test } from './fixtures';

async function unsafeTargets(page: Page) {
  return page.evaluate(
    ([top, bottom, h]) => {
      const out: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>('button, a[href], input, [role="button"], label.btn')) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const cx = r.left + r.width / 2,
          cy = r.top + r.height / 2;
        if (cy < 0 || cy > h) continue;
        const hit = document.elementFromPoint(cx, cy);
        if (!hit || !(hit === el || el.contains(hit))) continue;
        if (r.top < top || r.bottom > h - bottom) {
          const name = (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName).trim().slice(0, 20);
          out.push(`${name} [${Math.round(r.top)}–${Math.round(r.bottom)}]`);
        }
      }
      return out;
    },
    [SAFE.top, SAFE.bottom, VIEW.height] as const,
  );
}

test('注入生效：--safe-t / --safe-b 是 47px / 34px', async ({ app }) => {
  const v = await app.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return [s.getPropertyValue('--safe-t').trim(), s.getPropertyValue('--safe-b').trim()];
  });
  expect(v).toEqual(['47px', '34px']);
});

const SCREENS: [string, (p: Page) => Promise<void>][] = [
  ['明细', (p) => seed(p)],
  ['统计', (p) => tab(p, '统计')],
  ['预算', (p) => tab(p, '预算')],
  ['我的', (p) => tab(p, '我的')],
  [
    '记一笔面板',
    async (p) => {
      await p.getByTestId('fab').click();
      await keys(p, '1');
    },
  ],
  [
    '点行打开改一笔面板',
    async (p) => {
      await seed(p);
      await p.getByTestId('tx-row').first().click();
    },
  ],
];
for (const [name, go] of SCREENS) {
  test(`${name}：可点控件不在刘海区 / Home 指示条区`, async ({ app }) => {
    await go(app);
    await app.waitForTimeout(400); // 等面板动画结束
    expect(await unsafeTargets(app)).toEqual([]);
  });
}

test('底部导航让出 Home 指示条区（导航栏底边距 ≥ 34）', async ({ app }) => {
  const pad = await app
    .getByRole('navigation', { name: '主导航' })
    .evaluate((n) => parseFloat(getComputedStyle(n).paddingBottom));
  expect(pad).toBeGreaterThanOrEqual(SAFE.bottom);
});
