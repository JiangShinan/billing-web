// 改一笔（编辑记录，FR-1.4）：布局几何覆盖 + 端到端流程。三机型 × 有无更新提示条。合成数据（「示例·」前缀）。
// 流程：改金额保存 → 行 / 合计 / 统计同步更新、条数不变；取消（无改动 / 有改动放弃）→ 库里一字不差；提示条随操作单 / 面板收起、关闭后回来。
// 截图写到 /workspace/jizhang-qa-shots/edit-record/。
import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { expectLayoutClean } from '../helpers/layout-geometry';
import { RICH, expect, failWrites, keys, seedRows, settleAnimations, showUpdateBanner, tab, test } from './fixtures';

const SHOTS = '/workspace/jizhang-qa-shots/edit-record';
const DEV: Record<string, string> = { 'iphonese-webkit': 'SE', 'iphone14-webkit': '14', 'iphone15pm-webkit': '15PM' };
const sheet = (page: Page) => page.getByRole('dialog', { name: '修改记录' });
const shot = async (page: Page, name: string, dev: string, banner: boolean) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: SHOTS + '/' + dev + '-' + (banner ? 'banner-' : '') + name + '.png' });
};
async function openEdit(page: Page, row = 0) {
  await page.getByTestId('tx-row').nth(row).click();
  await expect(page.getByTestId('row-actions')).toBeVisible();
  await page.getByTestId('row-edit').click();
  await expect(sheet(page)).toBeVisible();
  await settleAnimations(page);
}
/** 库里全部流水的快照（按 id 排序的 JSON），用来证明「取消没有动任何东西」 */
const dbSnap = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open('jizhang');
      r.onsuccess = () => res(r.result);
    });
    const rows = await new Promise<Record<string, unknown>[]>((res) => {
      const q = db.transaction('transactions').objectStore('transactions').getAll();
      q.onsuccess = () => res(q.result as Record<string, unknown>[]);
    });
    db.close();
    return JSON.stringify(rows.sort((a, b) => String(a.id).localeCompare(String(b.id))));
  });
const money = (s: string) => Number(s.replace(/[^\d.]/g, ''));

for (const banner of [false, true]) {
  const tag = banner ? '·带更新提示条' : '';
  const ready = async (app: Page) => {
    await seedRows(app, RICH());
    if (banner) await showUpdateBanner(app);
  };
  test.describe('改一笔·布局' + tag, () => {
    test('操作单（编辑这笔 / 删除这笔 / 取消）', async ({ app, layoutOpts }, info) => {
      await ready(app);
      await app.getByTestId('tx-row').first().click();
      await expect(app.getByTestId('row-edit')).toBeVisible();
      await settleAnimations(app);
      await shot(app, 'actions', DEV[info.project.name]!, banner);
      await expectLayoutClean(app, info, '改一笔·操作单' + tag, layoutOpts);
    });
    test('面板·预填', async ({ app, layoutOpts }, info) => {
      await ready(app);
      await openEdit(app);
      if (banner) await expect(app.getByTestId('update-banner')).toBeHidden();
      await shot(app, 'prefill', DEV[info.project.name]!, banner);
      await expectLayoutClean(app, info, '改一笔·预填' + tag, layoutOpts);
    });
    test('面板·已改动（改金额 + 长备注 + 渠道）', async ({ app, layoutOpts }, info) => {
      await ready(app);
      await openEdit(app, 5); // 长备注那条
      await keys(app, '1234567.89');
      await sheet(app).getByLabel('备注').fill('示例·这是一条比较长的备注，看看改一笔面板的输入框会不会撑坏一行');
      await sheet(app).getByLabel('支付渠道').selectOption({ index: 1 });
      await shot(app, 'dirty', DEV[info.project.name]!, banner);
      await expectLayoutClean(app, info, '改一笔·已改动' + tag, layoutOpts);
    });
    test('面板·金额无效（保存禁用，提示带原金额）', async ({ app, layoutOpts }, info) => {
      await ready(app);
      await openEdit(app);
      await keys(app, '5-5');
      await expect(app.getByTestId('expr')).toContainText('金额要大于 0');
      await shot(app, 'invalid', DEV[info.project.name]!, banner);
      await expectLayoutClean(app, info, '改一笔·金额无效' + tag, layoutOpts);
    });
    test('面板·极端大金额', async ({ app, layoutOpts }, info) => {
      await ready(app);
      await openEdit(app);
      await keys(app, '9999999.99');
      await expectLayoutClean(app, info, '改一笔·极端大金额' + tag, layoutOpts);
    });
    test('面板·类型改成收入（原分类不在网格里，要求重选）', async ({ app, layoutOpts }, info) => {
      await ready(app);
      await openEdit(app);
      await sheet(app).locator('.edit-row').getByRole('button', { name: '收入' }).click();
      await expectLayoutClean(app, info, '改一笔·改收入' + tag, layoutOpts);
    });
    test('放弃这次修改？（确认单）', async ({ app, layoutOpts }, info) => {
      await ready(app);
      await openEdit(app);
      await keys(app, '38');
      await sheet(app).getByRole('button', { name: '取消' }).click();
      await expect(app.getByTestId('discard-sheet')).toBeVisible();
      await settleAnimations(app);
      await shot(app, 'discard', DEV[info.project.name]!, banner);
      await expectLayoutClean(app, info, '改一笔·放弃确认' + tag, layoutOpts);
    });
    test('保存失败·面板内联错误', async ({ app, layoutOpts }, info) => {
      await ready(app);
      await openEdit(app);
      await keys(app, '38');
      await failWrites(app, true);
      await sheet(app).locator('[data-key="done"]').click();
      await expect(app.getByTestId('sheet-error')).toBeVisible();
      await shot(app, 'save-error', DEV[info.project.name]!, banner);
      await expectLayoutClean(app, info, '改一笔·保存失败' + tag, layoutOpts);
    });
    test('保存后 toast（已修改）', async ({ app, layoutOpts }, info) => {
      await ready(app);
      await openEdit(app);
      await keys(app, '38');
      await sheet(app).locator('[data-key="done"]').click();
      await expect(sheet(app)).toBeHidden();
      await expect(app.getByTestId('toast')).toContainText('已修改');
      await shot(app, 'saved', DEV[info.project.name]!, banner);
      await expectLayoutClean(app, info, '改一笔·保存后 toast' + tag, layoutOpts);
    });
    test('原分类已删除（金额行「已删除」）', async ({ app, layoutOpts }, info) => {
      await ready(app);
      await app.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((res) => {
          const r = indexedDB.open('jizhang');
          r.onsuccess = () => res(r.result);
        });
        const t = db.transaction('categories', 'readwrite');
        const st = t.objectStore('categories');
        const g = st.get('cat_exp_food');
        g.onsuccess = () => st.put({ ...g.result, deleted_at: Date.now(), updated_at: Date.now() });
        await new Promise((res) => (t.oncomplete = res));
        db.close();
      });
      await app.reload();
      await expect(app.getByTestId('tx-row').first()).toBeVisible();
      if (banner) await showUpdateBanner(app);
      await openEdit(app); // 第一行：示例·午餐（餐饮）
      await shot(app, 'cat-deleted', DEV[info.project.name]!, banner);
      await expectLayoutClean(app, info, '改一笔·原分类已删除' + tag, layoutOpts);
    });
  });

  test.describe('改一笔·流程' + tag, () => {
    test('改金额保存：行 / 合计 / 统计同步，条数不变，只有这一条变', async ({ app }) => {
      await ready(app);
      const rows0 = await app.getByTestId('tx-row').count();
      const sum0 = money(await app.getByTestId('sum-expense').innerText());
      const before = JSON.parse(await dbSnap(app)) as { id: string }[];
      await openEdit(app); // 11-30 12:05 示例·午餐 ¥32.00（餐饮）
      await keys(app, '38');
      await sheet(app).locator('[data-key="done"]').click();
      await expect(sheet(app)).toBeHidden();
      await expect(app.getByTestId('toast')).toContainText('已修改 餐饮 ¥38.00');
      await expect(app.getByTestId('tx-row')).toHaveCount(rows0);
      await expect(app.getByTestId('tx-row').first()).toContainText('−38.00');
      expect(money(await app.getByTestId('sum-expense').innerText()), '合计 +6 元').toBeCloseTo(sum0 + 6, 2);
      const after = JSON.parse(await dbSnap(app)) as { id: string; amount_cents: number }[];
      expect(after.length).toBe(before.length);
      const changed = after.filter((r, i) => JSON.stringify(r) !== JSON.stringify(before[i]));
      expect(
        changed.map((r) => r.amount_cents),
        '只有被改的那一条变了',
      ).toEqual([3800]);
      if (banner) await expect(app.getByTestId('update-banner')).toBeVisible();
      await tab(app, '统计');
      await expect(app.locator('.legend li').first()).toBeAttached();
      await expect(app.getByTestId('rank-row').filter({ hasText: '餐饮' }).first()).toContainText('106.00'); // 32→38：32+45+23=100 → 106
    });
    test('取消：无改动直接关；有改动放弃——库里一字不差，没有 toast', async ({ app }) => {
      await ready(app);
      const before = await dbSnap(app);
      await openEdit(app);
      await sheet(app).getByRole('button', { name: '取消' }).click();
      await expect(sheet(app)).toBeHidden();
      await expect(app.getByTestId('discard-sheet')).toHaveCount(0);
      expect(await dbSnap(app)).toBe(before);
      await openEdit(app);
      await keys(app, '38');
      await sheet(app).getByRole('button', { name: '取消' }).click();
      await expect(app.getByTestId('discard-sheet')).toBeVisible();
      await app.getByRole('button', { name: '放弃修改' }).click();
      await expect(sheet(app)).toBeHidden();
      await expect(app.getByTestId('toast')).toHaveCount(0);
      await expect(app.getByTestId('tx-row').first()).toContainText('−32.00');
      expect(await dbSnap(app)).toBe(before);
      if (banner) await expect(app.getByTestId('update-banner')).toBeVisible();
    });
    if (banner)
      test('提示条：开操作单 / 面板时收起，关掉后回来', async ({ app }) => {
        await ready(app);
        await expect(app.getByTestId('update-banner')).toBeVisible();
        await app.getByTestId('tx-row').first().click();
        await expect(app.getByTestId('update-banner')).toBeHidden();
        await app.getByTestId('row-edit').click();
        await expect(sheet(app)).toBeVisible();
        await expect(app.getByTestId('update-banner')).toBeHidden();
        await sheet(app).getByRole('button', { name: '取消' }).click();
        await expect(sheet(app)).toBeHidden();
        await expect(app.getByTestId('update-banner')).toBeVisible();
      });
  });
}
