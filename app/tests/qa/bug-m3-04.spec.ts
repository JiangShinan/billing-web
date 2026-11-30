// QA 回归：BUG-M3-04（0cab9f8）——导出按真实结果提示；分享被拒（NotAllowedError）后改为下载，并给「重试分享」入口。
// navigator.share 用 share-mock 模拟（Linux WebKit 没有 Web Share；系统分享面板是否真的弹出要实机确认）。合成数据。
import { expect, test } from '@playwright/test';
import { preflight } from './env';
import { open } from './helpers';
import { installShareMock, setShareMode, shareCalls } from './share-mock';

test.beforeAll(() => preflight());

const gotoMe = async (page: import('@playwright/test').Page) => {
  await open(page);
  await page.getByRole('button', { name: '我的' }).click();
  await expect(page.getByTestId('export-json')).toBeEnabled();
};

test('BUG-M3-04 分享被拒（NotAllowedError）：改为下载、如实提示、出现「重试分享」；重试成功后提示已导出', async ({
  page,
}) => {
  await installShareMock(page, 'NotAllowedError');
  await gotoMe(page);
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 5000 }),
    page.getByTestId('export-json').click(),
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
  await gotoMe(page);
  let downloaded = false;
  page.on('download', () => (downloaded = true));
  await page.getByTestId('export-csv').click();
  await expect(page.getByTestId('toast')).toContainText('已导出 CSV');
  await page.waitForTimeout(500);
  expect(downloaded).toBe(false);
  await expect(page.getByTestId('export-retry')).toHaveCount(0);
});

test('BUG-M3-04 用户取消分享（AbortError）：不提示成功、不下载、不出现重试', async ({ page }) => {
  await installShareMock(page, 'AbortError');
  await gotoMe(page);
  let downloaded = false;
  page.on('download', () => (downloaded = true));
  await page.getByTestId('export-json').click();
  await page.waitForTimeout(800);
  expect(downloaded).toBe(false);
  await expect(page.getByTestId('toast')).toHaveCount(0);
  await expect(page.getByTestId('export-retry')).toHaveCount(0);
  expect(await shareCalls(page)).toHaveLength(1);
});
