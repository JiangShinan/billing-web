// 布局几何检查：所有页面 × 主要状态（SE 375×667 / 14 390×844 / 15 Pro Max 430×932，WebKit）。
// 每个用例走到一个状态 → expectLayoutClean（重叠 / 越界 / 对齐 / 点击区≥44×44 且不被遮挡）。
// 新增页面或状态：在这里加一个 test()，参考 docs/07f-layout-geometry.md「怎么给新页面加覆盖」。
// 已确认的真问题登记在 known.ts（带原因），不放宽阈值、不加白名单；修好后条目会让用例失败，提醒移除。
import type { Page } from '@playwright/test';
import { setShareMode } from '../qa/share-mock';
import { expectLayoutClean } from '../helpers/layout-geometry';
import { KNOWN } from './known';
import {
  EXTREME,
  RICH,
  THIN,
  expect,
  failWrites,
  generateExport,
  keys,
  meReady,
  renameCats,
  seedRows,
  settleAnimations,
  showUpdateBanner,
  showsToast,
  tab,
  test,
  toastOverSheet,
} from './fixtures';
import { backupFile } from '../iphone/fixtures';

const scrollEnd = (page: Page) =>
  page.evaluate(() => {
    const s =
      [...document.querySelectorAll<HTMLElement>('main.scroll')].find(
        (m) => m.getClientRects().length > 0 && getComputedStyle(m).visibility !== 'hidden',
      ) ?? null;
    if (s) s.scrollTop = s.scrollHeight;
  });
/** 统计页数据加载完（图例出现、「加载中」骨架消失）；有数据的状态都要先等这个，否则量到的是骨架 */
const statsReady = async (page: Page) => {
  await expect(page.locator('.legend li').first()).toBeAttached();
  await expect(page.locator('svg[aria-label="加载中"]')).toHaveCount(0);
};
const openSheet = async (page: Page) => {
  await page.getByTestId('fab').click();
  await expect(page.getByTestId('sheet')).toBeVisible();
};

type Ctx = { page: Page; opts: Parameters<typeof expectLayoutClean>[3]; info: Parameters<typeof expectLayoutClean>[1] };
const check = (name: string, { page, opts, info }: Ctx) =>
  expectLayoutClean(page, info, name, { ...opts, known: KNOWN[name] });

test.describe('明细', () => {
  test('空状态', async ({ app, layoutOpts }, info) => {
    await check('明细·空状态', { page: app, opts: layoutOpts, info });
  });
  test('有数据·顶部', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await check('明细·有数据·顶部', { page: app, opts: layoutOpts, info });
  });
  test('有数据·滚到底', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await scrollEnd(app);
    await check('明细·有数据·滚到底', { page: app, opts: layoutOpts, info });
  });
  // 点行 = 改一笔（行操作单已去掉）；面板本身的全规则覆盖在 edit-record.spec，这里只留两条数据形态不同的入口
  test('点行打开改一笔（大金额那条）', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await app.getByTestId('tx-row').nth(4).click();
    await expect(app.getByRole('dialog', { name: '修改记录' })).toBeVisible();
    await check('明细·点行改一笔', { page: app, opts: layoutOpts, info });
  });
  test('点行打开改一笔·长备注', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await app.getByTestId('tx-row').nth(5).click();
    await expect(app.getByRole('dialog', { name: '修改记录' })).toBeVisible();
    await check('明细·点行改一笔·长备注', { page: app, opts: layoutOpts, info });
  });
  test('删除后 toast（已删除·撤销）', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await app
      .getByRole('button', { name: /^删除，/ })
      .first()
      .press('Enter'); // 读屏删除
    await showsToast(app, '已删除');
    await check('明细·删除后 toast', { page: app, opts: layoutOpts, info });
  });
  test('删除失败·错误条', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await failWrites(app, true);
    await app
      .getByRole('button', { name: /^删除，/ })
      .first()
      .press('Enter');
    await expect(app.getByTestId('errbar')).toBeVisible();
    await check('明细·删除失败错误条', { page: app, opts: layoutOpts, info });
  });
});

test.describe('极端数据', () => {
  test('明细·极端大金额', async ({ app, layoutOpts }, info) => {
    await seedRows(app, EXTREME());
    await check('明细·极端大金额', { page: app, opts: layoutOpts, info });
  });
  test('统计·极端大金额', async ({ app, layoutOpts }, info) => {
    await seedRows(app, EXTREME());
    await tab(app, '统计');
    await statsReady(app);
    await check('统计·极端大金额', { page: app, opts: layoutOpts, info });
  });
});

test.describe('记一笔', () => {
  test('初始', async ({ app, layoutOpts }, info) => {
    await openSheet(app);
    await check('记一笔·初始', { page: app, opts: layoutOpts, info });
  });
  test('输入金额后', async ({ app, layoutOpts }, info) => {
    await openSheet(app);
    await keys(app, '35');
    await check('记一笔·输入金额后', { page: app, opts: layoutOpts, info });
  });
  test('长算式 + 大金额', async ({ app, layoutOpts }, info) => {
    await openSheet(app);
    await keys(app, '1234567.89+1000.5+99');
    await check('记一笔·长算式', { page: app, opts: layoutOpts, info });
  });
  test('金额上限', async ({ app, layoutOpts }, info) => {
    await openSheet(app);
    await keys(app, '9999999.99');
    await check('记一笔·金额上限', { page: app, opts: layoutOpts, info });
  });
  test('收入', async ({ app, layoutOpts }, info) => {
    await openSheet(app);
    await app.getByRole('button', { name: '收入' }).click();
    await keys(app, '8000');
    await check('记一笔·收入', { page: app, opts: layoutOpts, info });
  });
  test('更多分类展开', async ({ app, layoutOpts }, info) => {
    await openSheet(app);
    const more = app.locator('.cat.more');
    if (await more.count()) await more.click();
    await check('记一笔·更多分类', { page: app, opts: layoutOpts, info });
  });
  test('备注已填', async ({ app, layoutOpts }, info) => {
    await openSheet(app);
    await keys(app, '35');
    await app.getByLabel('备注').fill('示例·这是一条比较长的备注，看看输入框会不会撑坏一行');
    await app.getByLabel('支付渠道').selectOption({ index: 1 });
    await check('记一笔·备注与渠道', { page: app, opts: layoutOpts, info });
  });
  test('保存失败·错误条', async ({ app, layoutOpts }, info) => {
    await openSheet(app);
    await keys(app, '35');
    await failWrites(app, true);
    await app.locator('.cat').first().click(); // 金额已输入时，点分类直接保存
    await expect(app.getByTestId('sheet-error')).toBeVisible();
    await check('记一笔·保存失败错误条', { page: app, opts: layoutOpts, info });
  });
  test('「再记」后 toast', async ({ app, layoutOpts }, info) => {
    await openSheet(app);
    await keys(app, '35');
    await app.locator('[data-key="again"]').click();
    await showsToast(app, '已记');
    await check('记一笔·再记后 toast', { page: app, opts: layoutOpts, info });
  });
  test('保存后回明细 toast（已记·撤销）', async ({ app, layoutOpts }, info) => {
    await openSheet(app);
    await keys(app, '35');
    await app.locator('.cat').first().click();
    await showsToast(app, '已记');
    await check('明细·已记 toast', { page: app, opts: layoutOpts, info });
  });
});

test.describe('我的', () => {
  test('顶部', async ({ app, layoutOpts }, info) => {
    await tab(app, '我的');
    await meReady(app);
    await check('我的·顶部', { page: app, opts: layoutOpts, info });
  });
  test('滚到底', async ({ app, layoutOpts }, info) => {
    await tab(app, '我的');
    await meReady(app);
    await scrollEnd(app);
    await check('我的·滚到底', { page: app, opts: layoutOpts, info });
  });
  test('版本号复制 toast', async ({ app, layoutOpts }, info) => {
    await tab(app, '我的');
    const v = app.getByTestId('app-version');
    await v.scrollIntoViewIfNeeded();
    await v.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true });
    await app.waitForTimeout(650);
    await v.dispatchEvent('pointerup', { pointerType: 'touch', isPrimary: true });
    await showsToast(app, /复制/);
    await check('我的·版本号复制 toast', { page: app, opts: layoutOpts, info });
  });
  test('导出后 toast', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await tab(app, '我的');
    await meReady(app);
    await generateExport(app, 'csv');
    await app.getByTestId('export-share').click();
    await showsToast(app, /已导出 CSV/);
    await check('导出页·导出后 toast', { page: app, opts: layoutOpts, info });
  });
  test('分享被拒·重试按钮', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await tab(app, '我的');
    await meReady(app);
    await generateExport(app, 'json');
    await setShareMode(app, 'NotAllowedError');
    const dl = app.waitForEvent('download');
    await app.getByTestId('export-share').click();
    await dl;
    await showsToast(app, '分享未完成');
    await expect(app.getByTestId('export-retry')).toBeVisible();
    await check('导出页·分享被拒重试', { page: app, opts: layoutOpts, info });
  });
  test('恢复成功 toast', async ({ app, layoutOpts }, info) => {
    await tab(app, '我的');
    await app.getByTestId('import-json').setInputFiles(backupFile(RICH()));
    await showsToast(app, '已恢复');
    await check('我的·恢复成功 toast', { page: app, opts: layoutOpts, info });
  });
  test('恢复失败·错误条', async ({ app, layoutOpts }, info) => {
    await tab(app, '我的');
    await app.getByTestId('import-json').setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from('这不是 JSON'),
    });
    await expect(app.getByTestId('errbar')).toBeVisible();
    await check('我的·恢复失败错误条', { page: app, opts: layoutOpts, info });
  });
});

test.describe('统计', () => {
  test('空状态', async ({ app, layoutOpts }, info) => {
    await tab(app, '统计');
    await check('统计·空状态', { page: app, opts: layoutOpts, info });
  });
  test('有数据·顶部', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await tab(app, '统计');
    await statsReady(app);
    await check('统计·有数据·顶部', { page: app, opts: layoutOpts, info });
  });
  test('有数据·滚到底', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await tab(app, '统计');
    await statsReady(app);
    await expect(app.locator('.bars .col').first()).toBeAttached();
    await scrollEnd(app);
    // 日柱在页顶：滚到底后可能完全离开视口，此时命中区检查看不到柱子，
    // 不应再要求 known 里的 button.col 豁免「仍然出现」，否则会偶发误报已修好。
    const barsInView = await app
      .locator('.bars .col')
      .first()
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.bottom > 8 && r.top < innerHeight - 8;
      });
    await expectLayoutClean(app, info, '统计·有数据·滚到底', {
      ...layoutOpts,
      known: barsInView ? KNOWN['统计·有数据·滚到底'] : undefined,
    });
  });
  test('收入', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await tab(app, '统计');
    await app.getByRole('button', { name: '收入', exact: true }).click();
    await statsReady(app);
    await check('统计·收入', { page: app, opts: layoutOpts, info });
  });
  test('数据不足 7 天', async ({ app, layoutOpts }, info) => {
    await seedRows(app, THIN());
    await tab(app, '统计');
    await statsReady(app);
    await check('统计·数据不足7天', { page: app, opts: layoutOpts, info });
  });
  test('上个月', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await tab(app, '统计');
    await app.getByRole('button', { name: '上个月' }).click();
    await statsReady(app);
    await check('统计·上个月', { page: app, opts: layoutOpts, info });
  });
});

/** 统计 → 点排行里名字含 name 的那一行 → 下钻页（隐藏的统计页仍挂在 DOM 里，所以检查必须取可见的滚动区）。
 *  用 DOM click：Playwright 的 click 会为了「不被 Dock 挡住」再滚一次 */
const openDrillFromStats = async (page: Page, name: string | RegExp) => {
  const row = page.getByTestId('rank-row').filter({ hasText: name }).first();
  await row.evaluate((e) => {
    e.scrollIntoView({ block: 'center' });
    (e as HTMLElement).click();
  });
  await expect(page.getByTestId('drill-page')).toBeVisible();
  await expect(page.getByTestId('drill-summary').or(page.getByTestId('drill-empty'))).toBeVisible();
  await settleAnimations(page);
};
const openDrill = async (page: Page, name: string | RegExp) => {
  await tab(page, '统计');
  await statsReady(page);
  await openDrillFromStats(page, name);
};

test.describe('分类下钻', () => {
  test('餐饮·多笔 + 长备注', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await openDrill(app, '餐饮');
    await expect(app.getByTestId('tx-row')).toHaveCount(3);
    await check('下钻·餐饮', { page: app, opts: layoutOpts, info });
  });
  test('收入分类（工资）', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await tab(app, '统计');
    await statsReady(app);
    await app.getByRole('button', { name: '收入', exact: true }).click();
    await statsReady(app);
    await openDrillFromStats(app, '工资');
    await check('下钻·收入', { page: app, opts: layoutOpts, info });
  });
  test('长分类名（6 字）', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await renameCats(app, { cat_exp_food: '每月生活开支', cat_exp_housing: '共享单车月卡' });
    await openDrill(app, '每月生活开支');
    await check('下钻·长分类名', { page: app, opts: layoutOpts, info });
  });
  test('长分类名 + 渠道 + 大金额（行副标题）', async ({ app, layoutOpts }, info) => {
    // 副标题 = 分类名 + 渠道 + 时间，用全角空格连起来：6 字名 + 「支付宝」「银行卡」+ 时间，在窄屏上最容易折行
    const withChannel = (r: object, channel: string) => ({ ...r, channel });
    const rows = RICH().map((r, i) => (i === 0 ? withChannel(r, 'alipay') : i === 5 ? withChannel(r, 'bank') : r));
    await seedRows(app, rows);
    await renameCats(app, { cat_exp_food: '每月生活开支' });
    await openDrill(app, '每月生活开支');
    await check('下钻·长分类名·渠道', { page: app, opts: layoutOpts, info });
  });
  test('长分类名 + 渠道 + 极端大金额（行副标题）', async ({ app, layoutOpts }, info) => {
    const rows = EXTREME().map((r) => ({ ...r, channel: 'alipay' }));
    await seedRows(app, rows);
    await renameCats(app, { cat_exp_housing: '共享单车月卡', cat_exp_food: '每月生活开支' });
    await openDrill(app, '共享单车月卡');
    await check('下钻·长分类名·渠道·极端金额', { page: app, opts: layoutOpts, info });
  });
  test('极端大金额', async ({ app, layoutOpts }, info) => {
    await seedRows(app, EXTREME());
    await openDrill(app, '居住');
    await check('下钻·极端大金额', { page: app, opts: layoutOpts, info });
  });
  test('点行打开改一笔', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await openDrill(app, '餐饮');
    await app.getByTestId('tx-row').first().click();
    await expect(app.getByRole('dialog', { name: '修改记录' })).toBeVisible();
    await check('下钻·点行改一笔', { page: app, opts: layoutOpts, info });
  });
  test('删光后空状态 + 已删除 toast', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await openDrill(app, '居住'); // 本月只有一笔房租
    await app
      .getByRole('button', { name: /^删除，/ })
      .first()
      .press('Enter');
    await expect(app.getByTestId('drill-empty')).toBeVisible();
    await showsToast(app, '已删除');
    await check('下钻·空状态 + toast', { page: app, opts: layoutOpts, info });
  });
  test('有新版本提示条', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await openDrill(app, '餐饮');
    await showUpdateBanner(app);
    await check('下钻·更新提示条', { page: app, opts: layoutOpts, info });
  });
  test('有新版本提示条·长分类名', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await renameCats(app, { cat_exp_food: '每月生活开支' });
    await openDrill(app, '每月生活开支');
    await showUpdateBanner(app);
    await check('下钻·更新提示条·长分类名', { page: app, opts: layoutOpts, info });
  });
  test('先出提示条再进下钻', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await tab(app, '统计');
    await statsReady(app);
    await showUpdateBanner(app);
    await openDrillFromStats(app, '餐饮');
    await check('下钻·先提示条后进入', { page: app, opts: layoutOpts, info });
  });
});

test.describe('预算', () => {
  test('ComingSoon', async ({ app, layoutOpts }, info) => {
    await tab(app, '预算');
    await check('预算·ComingSoon', { page: app, opts: layoutOpts, info });
  });
});

test.describe('更新提示条', () => {
  // 提示条是应用外壳的第一行（占位，不盖内容）：要看它有没有压住标题 / 把内容挤出屏、按钮热区是否 ≥44×44
  test('有新版本·明细', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await showUpdateBanner(app);
    await check('其他·更新提示条·明细', { page: app, opts: layoutOpts, info });
  });
  test('有新版本·我的', async ({ app, layoutOpts }, info) => {
    await tab(app, '我的');
    await showUpdateBanner(app);
    await check('其他·更新提示条·我的', { page: app, opts: layoutOpts, info });
  });
  test('有新版本·统计', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await tab(app, '统计');
    await statsReady(app);
    await showUpdateBanner(app);
    await check('其他·更新提示条·统计', { page: app, opts: layoutOpts, info });
  });
  test('有新版本·点「稍后」后收起，内容回位', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    const top0 = await app.locator('h1').evaluate((e) => e.getBoundingClientRect().top);
    await showUpdateBanner(app);
    expect(await app.locator('h1').evaluate((e) => e.getBoundingClientRect().top)).toBeGreaterThan(top0);
    await app.getByTestId('update-later').click();
    await expect(app.getByTestId('update-banner')).toBeHidden();
    await settleAnimations(app);
    expect(Math.abs((await app.locator('h1').evaluate((e) => e.getBoundingClientRect().top)) - top0)).toBeLessThan(1);
    await check('其他·更新提示条·稍后收起', { page: app, opts: layoutOpts, info });
  });
  test('记一笔面板打开时提示条让路（收起）', async ({ app, layoutOpts }, info) => {
    await showUpdateBanner(app);
    await openSheet(app);
    await expect(app.getByTestId('update-banner')).toBeHidden();
    await check('其他·更新提示条·记一笔面板', { page: app, opts: layoutOpts, info });
  });
});

test.describe('其他 toast', () => {
  test('记一笔面板上的 toast（再记一笔）', async ({ app, layoutOpts }, info) => {
    await toastOverSheet(app);
    await check('其他·toast·记一笔面板', { page: app, opts: layoutOpts, info });
  });
});
