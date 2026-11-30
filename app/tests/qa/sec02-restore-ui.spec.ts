// QA 回归用例：SEC-02 从 JSON 恢复（UI 层）：坏行跳过并提示「导入 N 条，跳过 M 条」；超过 5 MB 的文件直接拒绝。
// a749e5c（坏行跳过）和 07b93c7 / 54bf70e（5 MiB 上限）都已修，用例必须通过。合成数据，文件在内存里生成。
import { preflight } from './env';
import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

test.beforeAll(() => preflight());

/** PM 定为 5 MB（07b93c7 SEC-05；安全评审原建议 20 MB）。改了阈值同步改这里 */
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const T0 = Date.parse('2026-11-30T09:00:00+08:00');
let n = 0;
const tx = (patch: Record<string, unknown> = {}) => ({
  id: `01SEC02UI${String(++n).padStart(17, '0')}`,
  type: 'expense',
  amount_cents: 1000,
  category_id: 'cat_exp_food',
  occurred_at: T0,
  note: '合成',
  channel: null,
  exclude_from_stats: 0,
  source: 'manual',
  external_id: null,
  counterparty: null,
  raw_channel: null,
  refund_of: null,
  import_batch_id: null,
  raw: null,
  created_at: T0,
  updated_at: T0,
  deleted_at: null,
  device_id: 'QA-SYNTH',
  ...patch,
});
const file = (name: string, obj: unknown) => ({
  name,
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(obj)),
});
const backup = (extra: Record<string, unknown>) => ({
  app: 'jizhang',
  schema: 2,
  exported_at: T0,
  device_id: 'QA',
  ...extra,
});

async function gotoMe(page: Page) {
  await open(page);
  await page.getByRole('button', { name: '我的' }).click();
}

test('SEC-02 UI：混合文件只导入合法行，提示「导入 2 条，跳过 5 条」，合计只算合法行', async ({ page }, info) => {
  test.skip(!['iphone13-webkit', 'iphone14-webkit'].includes(info.project.name));
  await gotoMe(page);
  const rows = [
    tx({ amount_cents: 2000 }),
    tx({ amount_cents: 3450 }),
    tx({ amount_cents: '35' }),
    tx({ amount_cents: 12.5 }),
    tx({ updated_at: 9e15 }),
    tx({ note: '长'.repeat(201) }),
  ];
  const sysCat = {
    id: 'cat_exp_uncategorized',
    type: 'expense',
    name: '=cmd',
    icon: '待',
    color: null,
    sort_order: 11,
    hidden: 0,
    is_system: 0,
    created_at: 0,
    updated_at: T0,
    deleted_at: T0,
    device_id: 'QA-SYNTH',
  };
  await page
    .getByTestId('import-json')
    .setInputFiles(file('sec02-mixed.json', backup({ transactions: rows, categories: [sysCat] })));
  const toast = page.getByTestId('toast');
  await expect(toast).toBeVisible();
  info.annotations.push({ type: 'toast', description: await toast.innerText() });
  await expect(toast).toHaveText(/导入\s*2\s*条(（[^）]*）)?[，,]\s*跳过\s*5\s*条/);
  await expect(page.getByTestId('me-count')).toHaveText('2');
  await page.getByRole('button', { name: '明细' }).click();
  await expect(page.getByTestId('sum-expense')).toHaveText('¥54.50');
});

test('SEC-02 UI：超过 5 MB 的文件直接拒绝，不写入、给中文提示', async ({ page }, info) => {
  test.skip(!['iphone13-webkit', 'iphone14-webkit'].includes(info.project.name));
  await gotoMe(page);
  const pad = 'x'.repeat(MAX_FILE_BYTES + 512 * 1024); // 约 5.5 MB：1 条合法记录 + 一个无关的大字段
  await page
    .getByTestId('import-json')
    .setInputFiles(file('sec02-big.json', backup({ transactions: [tx()], qa_padding: pad })));
  const alert = page.getByRole('alert');
  await expect(alert).toBeVisible();
  info.annotations.push({ type: 'alert', description: await alert.innerText() });
  await expect(alert).not.toContainText(/[A-Za-z]{5,}/); // 中文可读，不是英文技术报错
  await expect(page.getByTestId('me-count')).toHaveText('0');
});
