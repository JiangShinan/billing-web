import { expect, type Page } from '@playwright/test';
import path from 'node:path';
import { waitDbReady } from '../helpers/idb-ready';

export const NOW = new Date('2026-11-30T12:30:00+08:00');
export const EVID = process.env.QA_EVID ?? path.resolve(import.meta.dirname, '../../../docs/qa-evidence/m3');
export const FIX = (f: string) => path.join(import.meta.dirname, 'fixtures', f);

export async function open(page: Page, fixed = true) {
  if (fixed) await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /十一月/ })).toBeVisible();
  await waitDbReady(page); // 标题先于建库出现；直接 indexedDB.open 的用例要等库建好
}
export const keys = async (page: Page, s: string) => {
  for (const ch of s) await page.locator(`[data-key="${ch === '<' ? 'back' : ch}"]`).click();
};
export async function importFixture(page: Page, file: string) {
  await page.getByRole('button', { name: '我的' }).click();
  await page.getByTestId('import-json').setInputFiles(file);
  await expect(page.getByTestId('toast')).toContainText('已恢复');
  await page.getByRole('button', { name: '明细' }).click();
}
export async function record(page: Page, amount: string, cat: string) {
  await page.getByTestId('fab').click();
  await keys(page, amount);
  await page.locator('.cat', { hasText: cat }).first().click();
  await expect(page.getByTestId('sheet')).toBeHidden();
}
export const shot = (page: Page, name: string, project: string) =>
  page.screenshot({ path: path.join(EVID, `${project}-${name}.png`), fullPage: false });

/**
 * 导出新流程（§3A.8，feat/export-page）：「我的」→ 全部导出 → 选格式 → 生成 → 等「文件已生成」。停在 5c，分享 / 下载由用例自己点 export-share。
 * 已经在导出页里（例如点了「重新选择」）就不再点入口。5000 条也要等得下来，所以超时给到 15 秒。
 */
export async function generateExport(page: Page, ext: 'json' | 'csv') {
  if (!(await page.getByTestId('export-page').isVisible())) await page.getByTestId('export-all').click();
  await expect(page.getByTestId('export-page')).toBeVisible();
  await page.getByTestId(`export-${ext}`).check();
  await page.getByTestId('export-generate').click();
  await expect(page.getByTestId('export-status')).toContainText('文件已生成', { timeout: 15_000 });
}
