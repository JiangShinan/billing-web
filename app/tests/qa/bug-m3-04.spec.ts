// QA 回归：BUG-M3-04（0cab9f8）——导出按真实结果提示；分享被拒（NotAllowedError）后改为下载，并给「重试分享」入口。
// 导出新流程（feat/export-page）：全部导出 → 选格式 → 生成 → 等「文件已生成」→ 点 export-share；重试按钮 export-retry 在 5c。
// navigator.share 用 share-mock 模拟（Linux WebKit 没有 Web Share；系统分享面板是否真的弹出要实机确认）。合成数据。
import { expect, test } from '@playwright/test';
import { preflight } from './env';
import { generateExport, open, record } from './helpers';
import { installShareMock, setShareMode, shareCalls } from './share-mock';

test.beforeAll(() => preflight());

const gotoMe = async (page: import('@playwright/test').Page, withRecord = false) => {
  await open(page);
  if (withRecord) await record(page, '8', '餐饮'); // 没有记录时「生成 CSV 文件」按钮是禁用的（空账本只能导 JSON），CSV 用例先记一笔
  await page.getByRole('button', { name: '我的' }).click();
  await expect(page.getByTestId('export-all')).toBeVisible();
};

test('BUG-M3-04 分享被拒（NotAllowedError）：改为下载、如实提示、出现「重试分享」；重试成功后提示已导出', async ({
  page,
}) => {
  await installShareMock(page, 'NotAllowedError');
  await gotoMe(page);
  await generateExport(page, 'json');
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 5000 }),
    page.getByTestId('export-share').click(),
  ]);
  expect(dl.suggestedFilename()).toBe('jizhang-export-20261130.json');
  const toast = page.getByTestId('toast');
  await expect(toast).toContainText('分享未完成，已改为下载 JSON');
  await expect(toast).not.toContainText('已导出');
  const retry = page.getByTestId('export-retry');
  await expect(retry).toHaveText('重试分享 JSON');
  await setShareMode(page, 'resolve');
  await retry.click();
  await expect(toast).toContainText('已导出 JSON');
  await expect(retry).toHaveCount(0);
  const calls = await shareCalls(page);
  expect(calls).toHaveLength(2);
  expect(calls.every((c) => c.files[0] === 'jizhang-export-20261130.json')).toBe(true);
  // 先生成后分享：两次调用时用户激活都还在（引擎支持 userActivation 时）
  for (const c of calls) if (c.active !== null) expect(c.active).toBe(true);
});

test('BUG-M3-04 分享成功：提示已导出，不触发下载，不出现重试', async ({ page }) => {
  await installShareMock(page, 'resolve');
  await gotoMe(page, true);
  await generateExport(page, 'csv');
  let downloaded = false;
  page.on('download', () => (downloaded = true));
  await page.getByTestId('export-share').click();
  await expect(page.getByTestId('toast')).toContainText('已导出 CSV');
  await page.waitForTimeout(500);
  expect(downloaded).toBe(false);
  await expect(page.getByTestId('export-retry')).toHaveCount(0);
});

test('BUG-M3-04 用户取消分享（AbortError）：不提示成功、不下载、不出现重试', async ({ page }) => {
  await installShareMock(page, 'AbortError');
  await gotoMe(page);
  await generateExport(page, 'json');
  let downloaded = false;
  page.on('download', () => (downloaded = true));
  await page.getByTestId('export-share').click();
  await page.waitForTimeout(800);
  expect(downloaded).toBe(false);
  await expect(page.getByTestId('toast')).toHaveCount(0);
  await expect(page.getByTestId('export-retry')).toHaveCount(0);
  expect(await shareCalls(page)).toHaveLength(1);
});
