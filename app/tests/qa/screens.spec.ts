// QA：WebKit iPhone 多尺寸实测——各页面截图、无横向溢出、记一笔面板的键盘与“完成”在视口内可点。
import { expect, test } from '@playwright/test';
import { FIX, importFixture, keys, open, shot } from './helpers';

test('TC-UI-1 多尺寸截图与布局检查', async ({ page }, info) => {
  const p = info.project.name;
  const noOverflow = async (where: string) => {
    const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect.soft(o, `${where} 横向溢出 px`).toBe(0);
  };
  await open(page);
  await shot(page, '0-empty', p); await noOverflow('空状态');
  await importFixture(page, FIX('us07.json'));
  await importFixture(page, FIX('us06.json'));
  await shot(page, '1-ledger', p); await noOverflow('明细');
  await page.getByTestId('fab').click();
  await keys(page, '28+8.5');
  await page.waitForTimeout(300);
  await shot(page, '2-record', p); await noOverflow('记一笔');
  const vh = page.viewportSize()!.height;
  for (const k of ['done', 'again', '0', '1']) {
    const b = (await page.locator(`[data-key="${k}"]`).boundingBox())!;
    expect.soft(b.y + b.height, `键 ${k} 底边在视口内`).toBeLessThanOrEqual(vh + 0.5);
  }
  await page.getByRole('button', { name: '更多' }).click();
  await page.waitForTimeout(200);
  await shot(page, '3-record-more', p);
  const done = (await page.locator('[data-key="done"]').boundingBox())!;
  expect.soft(done.y + done.height, '展开“更多”后“完成”仍在视口内').toBeLessThanOrEqual(vh + 0.5);
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.getByTestId('sheet')).toBeHidden();
  await expect(page.getByTestId('toast')).toBeHidden({ timeout: 8000 }); // 等导入的 toast 消失，别拍进证据图
  await page.getByTestId('tx-row').first().click();
  await page.waitForTimeout(300);
  await shot(page, '4-edit-panel', p); // 点行 = 改一笔面板（行操作单已去掉）
  await expect(page.getByRole('dialog', { name: '修改记录' })).toBeVisible();
  await page.getByRole('button', { name: '取消' }).click();
  await page.getByRole('button', { name: '我的' }).click();
  await shot(page, '5-me', p); await noOverflow('我的');
});
