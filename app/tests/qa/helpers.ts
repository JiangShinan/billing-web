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
