// 流水行副标题（TxRow：分类名 + 渠道 + 时间）压力矩阵：明细首页 + 5 个分类的下钻页，三机型 × 有无更新提示条。
// 规则 6（layout-geometry「subtitle」）：副标题必须单行；分类名放不下用省略号；渠道 / 时间 / 金额不折行、不被截。PM 口径：折成多行算失败。
// 矩阵：5 种分类名长度（2/3/4/5/6 字）× 6 种渠道（无 + 微信 / 支付宝 / 银行卡 / 现金 / 其他）× 5 档金额（¥0.05 … ¥9,999,999.99），共 150 行；
// 含 SE 上最坏的「共享单车月卡　支付宝」+ ¥9,999,999.99。合成数据（备注「示例·」开头）。
import type { Page } from '@playwright/test';
import { expectLayoutClean } from '../helpers/layout-geometry';
import { tx } from '../iphone/fixtures';
import { expect, renameCats, seedRows, settleAnimations, showUpdateBanner, tab, test } from './fixtures';

const CATS: [string, string][] = [
  ['cat_exp_fun', '娱乐'], // 2 字
  ['cat_exp_daily', '日用品'], // 3 字
  ['cat_exp_transport', '公共交通'], // 4 字
  ['cat_exp_shopping', '日用百货店'], // 5 字
  ['cat_exp_housing', '共享单车月卡'], // 6 字（分类名上限）
];
const CHANNELS = [null, 'wechat', 'alipay', 'bank', 'cash', 'other'] as const;
const AMOUNTS = [5, 1234, 123456, 99999999, 999999999]; // ¥0.05 … ¥9,999,999.99（FR-1.1 上限）

const matrix = () => {
  const rows: object[] = [];
  let n = 500;
  for (const [cat] of CATS)
    for (const ch of CHANNELS)
      for (const a of AMOUNTS) {
        const day = String(1 + (n % 28)).padStart(2, '0');
        const hh = String(8 + (n % 12)).padStart(2, '0');
        rows.push({
          ...tx(n, 'expense', a, cat, `2026-11-${day}T${hh}:${String(n % 60).padStart(2, '0')}:00`, '示例·压力'),
          channel: ch,
        });
        n++;
      }
  return rows;
};
const RENAME = Object.fromEntries(CATS);

const statsReady = async (page: Page) => {
  await expect(page.locator('.legend li').first()).toBeAttached();
  await expect(page.locator('svg[aria-label="加载中"]')).toHaveCount(0);
};
const openDrill = async (page: Page, name: string) => {
  await tab(page, '统计');
  await statsReady(page);
  const row = page.getByTestId('rank-row').filter({ hasText: name }).first();
  await row.evaluate((e) => {
    e.scrollIntoView({ block: 'center' });
    (e as HTMLElement).click();
  });
  await expect(page.getByTestId('drill-page')).toBeVisible();
  await expect(page.getByTestId('tx-row').first()).toBeVisible();
  await settleAnimations(page);
};

for (const banner of [false, true]) {
  const tag = banner ? '·带更新提示条' : '';
  test.describe('行副标题单行（压力矩阵）' + tag, () => {
    test.setTimeout(150_000);
    test('明细首页：150 行', async ({ app, layoutOpts }, info) => {
      await seedRows(app, matrix());
      await renameCats(app, RENAME);
      await expect(app.getByTestId('tx-row').first()).toBeVisible();
      if (banner) await showUpdateBanner(app);
      const res = await expectLayoutClean(app, info, '明细·副标题压力矩阵' + tag, layoutOpts);
      expect(res.stats.subtitleRows ?? 0, '检查到的副标题行数').toBeGreaterThan(20);
    });
    for (const [, name] of CATS) {
      test('下钻：' + name + '（' + name.length + ' 字）× 6 渠道 × 5 档金额', async ({ app, layoutOpts }, info) => {
        await seedRows(app, matrix());
        await renameCats(app, RENAME);
        await openDrill(app, name);
        await expect(app.getByTestId('tx-row')).toHaveCount(30);
        if (banner) await showUpdateBanner(app);
        const res = await expectLayoutClean(app, info, '下钻·副标题压力·' + name + tag, layoutOpts);
        expect(res.stats.subtitleRows ?? 0, '检查到的副标题行数').toBeGreaterThanOrEqual(10);
      });
    }
  });
}
