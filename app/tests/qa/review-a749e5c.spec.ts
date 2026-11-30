// QA 反例（E2E 部分）：review §4 规则 20（5 MiB 边界，实际选文件一次）；保存失败文案（设计 31d2787）。合成数据。
import { expect, test, type Page } from '@playwright/test';
import { preflight } from './env';
import { keys, open } from './helpers';
import { DB_CLOSED, OTHER, QUOTA, countRows, failWrites } from './idb-fault';

test.beforeAll(() => preflight());
const only = (name: string) => !['iphone13-webkit', 'iphone14-webkit'].includes(name);

const MIB5 = 5 * 1024 * 1024; // 5,242,880
/** 一份合法备份，用尾部空白补到正好 size 字节（UTF-8） */
function backupOfSize(size: number) {
  const t = Date.parse('2026-11-30T09:00:00+08:00');
  const json = JSON.stringify({
    app: 'jizhang',
    schema: 2,
    exported_at: t,
    device_id: 'QA',
    transactions: [
      {
        id: '01QA5MIB0000000000000000001',
        type: 'expense',
        amount_cents: 1234,
        category_id: 'cat_exp_food',
        occurred_at: t,
        note: '合成·5MiB 边界',
        channel: null,
        exclude_from_stats: 0,
        source: 'manual',
        external_id: null,
        counterparty: null,
        raw_channel: null,
        refund_of: null,
        import_batch_id: null,
        raw: null,
        created_at: t,
        updated_at: t,
        deleted_at: null,
        device_id: 'QA',
      },
    ],
  });
  const head = Buffer.byteLength(json);
  const buf = Buffer.from(json + ' '.repeat(size - head));
  expect(buf.length).toBe(size);
  return buf;
}

test('规则 20：正好 5,242,880 字节的备份能恢复', async ({ page }, info) => {
  test.skip(only(info.project.name));
  await open(page);
  await page.getByRole('button', { name: '我的' }).click();
  await page
    .getByTestId('import-json')
    .setInputFiles({ name: 'exact-5mib.json', mimeType: 'application/json', buffer: backupOfSize(MIB5) });
  await expect(page.getByTestId('toast')).toContainText('新增 1 条', { timeout: 15_000 });
  await expect(page.getByTestId('me-count')).toHaveText('1');
});

test('规则 20：5,242,881 字节（多 1 字节）读之前就拒绝，中文提示，不写入', async ({ page }, info) => {
  test.skip(only(info.project.name));
  await open(page);
  await page.getByRole('button', { name: '我的' }).click();
  await page
    .getByTestId('import-json')
    .setInputFiles({ name: 'over-5mib.json', mimeType: 'application/json', buffer: backupOfSize(MIB5 + 1) });
  const bar = page.getByRole('alert');
  await expect(bar).toContainText('文件超过 5 MB');
  await expect(page.getByTestId('me-count')).toHaveText('0');
});

// ---- 保存失败（设计 31d2787 v1.2.6：错误细节只进日志） ----
async function failSave(page: Page, err: { name: string; message: string }) {
  await open(page);
  await page.getByTestId('fab').click();
  await keys(page, '35');
  await failWrites(page, true, err);
  await page.locator('.cat').first().click();
  const e = page.getByTestId('sheet-error');
  await expect(e).toBeVisible();
  return e;
}

test('保存失败：面板不关、金额保留、能取消（已实现，必须通过）', async ({ page }) => {
  await failSave(page, QUOTA);
  await expect(page.getByTestId('sheet')).toBeVisible();
  await expect(page.getByTestId('amount')).toContainText('35');
  expect(await countRows(page)).toBe(0);
});

const COPY: [string, { name: string; message: string }, string][] = [
  ['存储空间不足', QUOTA, '保存失败：手机存储空间不足，清理后重试'],
  ['数据库被系统关闭', DB_CLOSED, '保存失败：数据库被系统关闭，请重新打开 App'],
  ['其他错误', OTHER, '保存失败：出了点问题，请再试一次'],
];
for (const [name, err, text] of COPY) {
  test(`保存失败文案（31d2787）：${name} →「${text}」，界面不出现技术细节`, async ({ page }) => {
    // 设计 31d2787 已定，前端未实现（当前把异常名和原始消息拼给用户，07a O-2）；负责人：前端。修好后去掉 test.fail
    test.fail(true, '31d2787 保存失败文案未实现（前端）');
    const e = await failSave(page, err);
    await expect(e.locator('span').first()).toHaveText(text, { timeout: 2000 });
    const body = await page.locator('body').innerText();
    expect(body).not.toContain(err.name);
    expect(body).not.toContain(err.message);
  });
}
