// QA 回归：3168ea1 空状态（印章 + 文案放在内容区中间略偏上，上下留白 2:3）。明细 / 统计 / 预算三个页。
// 判定：空状态完整落在页标题和底部 Tab 之间，不与 FAB、Tab 重叠，留白上 < 下（偏上）。
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { preflight } from './env';
import { open } from './helpers';

const LABEL = process.env.QA_LABEL ?? 'after';
const SHOTS = process.env.QA_SHOTS ?? path.resolve(import.meta.dirname, '../../../design/qa-regression-p1');
test.beforeAll(() => {
  fs.mkdirSync(SHOTS, { recursive: true });
  return preflight();
});

for (const tab of ['明细', '统计', '预算']) {
  test(`空状态布局：${tab}`, async ({ page }, info) => {
    await open(page);
    if (tab !== '明细') await page.getByRole('button', { name: tab }).click();
    // .empty.rise 入场是 rise-in，时长 --d-slow（420ms）；只等 300ms 时元素还在 translateY(10px)，
    // 上下留白会量偏（加回约 10px 才是 flex 2:3）。等动画结束再量；不要等子元素上无限循环的 float。
    const empty = page.locator('.empty.rise');
    await expect(empty).toBeVisible();
    await empty.evaluate((el) =>
      Promise.all(
        el
          .getAnimations()
          .filter((a): a is CSSAnimation => a instanceof CSSAnimation && a.animationName === 'rise-in')
          .map((a) => a.finished),
      ),
    );
    const g = await page.evaluate(() => {
      const r = (e: Element | null) => (e ? e.getBoundingClientRect() : null);
      const empty = r(document.querySelector('.empty'));
      const tabBar = r(document.querySelector('nav.tab'));
      const fab = r(document.querySelector('[data-testid="fab"]'));
      const h1 = r(document.querySelector('h1'));
      const slot = r(document.querySelector('.empty-slot'));
      return { empty, tabBar, fab, h1, slot, vh: innerHeight };
    });
    await page.screenshot({ path: path.join(SHOTS, `${LABEL}-${info.project.name}-empty-${tab}.png`) });
    info.annotations.push({ type: 'geometry', description: JSON.stringify(g) });
    expect(g.empty, '有空状态').not.toBeNull();
    const e = g.empty!;
    expect(e.top).toBeGreaterThanOrEqual((g.h1?.bottom ?? 0) - 1);
    expect(e.bottom).toBeLessThanOrEqual((g.tabBar?.top ?? g.vh) + 1);
    if (g.fab) {
      const overlap = !(
        g.fab.bottom <= e.top ||
        g.fab.top >= e.bottom ||
        g.fab.right <= e.left ||
        g.fab.left >= e.right
      );
      expect(overlap, '空状态与 FAB 重叠').toBe(false);
    }
    if (g.slot) {
      const up = e.top - g.slot.top;
      const down = g.slot.bottom - e.bottom;
      expect(up, `上留白 ${up} 应小于下留白 ${down}`).toBeLessThan(down);
    }
  });
}
