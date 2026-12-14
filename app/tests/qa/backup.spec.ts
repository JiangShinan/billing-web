// QA：导出导入（UI 往返）、重复导入、坏文件。WebKit iPhone 13 / 14。合成数据。
import { expect, test, type Page } from '@playwright/test';
import { FIX, generateExport, keys, open, shot } from './helpers';
import { BASE } from './env';
import fs from 'node:fs';

async function seedUi(page: Page) {
  for (const [a, c] of [
    ['35', '餐饮'],
    ['12+8.5', '交通'],
    ['0.01', '日用'],
    ['199.99', '购物'],
  ] as const) {
    await page.getByTestId('fab').click();
    await keys(page, a);
    await page.locator('.cat', { hasText: c }).click();
    await expect(page.getByTestId('sheet')).toBeHidden();
  }
  await page.getByTestId('fab').click();
  await page.getByRole('button', { name: '收入' }).click();
  await keys(page, '100');
  await page.locator('.cat', { hasText: '报销' }).click();
  await expect(page.getByTestId('sheet')).toBeHidden();
  // 删除一笔（软删除也应随备份走）
  // 读屏删除按钮紧跟在该行后面（行点击现在是改一笔）
  await page
    .getByTestId('tx-row')
    .filter({ hasText: '日用' })
    .locator('xpath=ancestor::div[@data-testid="swipe-row"]/following-sibling::button[@data-testid="sr-delete"]')
    .press('Enter');
  await expect(page.getByTestId('tx-row')).toHaveCount(4);
}
const sums = async (page: Page) => ({
  expense: await page.getByTestId('sum-expense').innerText(),
  income: await page.getByTestId('sum-income').innerText(),
  balance: await page.getByTestId('sum-balance').innerText(),
  rows: await page.getByTestId('tx-row').count(),
});

test('TC-BAK-1 导出 JSON → 新设备导入：条数、合计一致；再导入一次不重复', async ({ page, browser }, info) => {
  test.skip(!['iphone13-webkit', 'iphone14-webkit'].includes(info.project.name));
  await open(page);
  await seedUi(page);
  const before = await sums(page);
  expect(before).toEqual({ expense: '¥255.49', income: '¥100.00', balance: '\u2212¥155.49', rows: 4 });
  await page.getByRole('button', { name: '我的' }).click();
  await generateExport(page, 'json');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-share').click()]);
  expect(dl.suggestedFilename()).toBe('jizhang-export-20261130.json');
  const file = test.info().outputPath('export.json');
  await dl.saveAs(file);
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(json.transactions).toHaveLength(5); // 含 1 条软删除
  expect(json.transactions.every((t: { amount_cents: number }) => Number.isInteger(t.amount_cents))).toBe(true);
  await page.getByTestId('export-reselect').click(); // 回到 5a 换格式
  await generateExport(page, 'csv');
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-share').click()]);
  expect(csv.suggestedFilename()).toBe('jizhang-export-20261130.csv');
  const csvText = fs.readFileSync(await csv.path(), 'utf8');
  expect(csvText.charCodeAt(0)).toBe(0xfeff);
  expect(csvText.trim().split('\r\n')).toHaveLength(1 + 4);

  // 模拟“新链接 / 新设备”：全新的浏览器上下文（独立 IndexedDB）
  const ctx2 = await browser.newContext({ ...info.project.use, baseURL: BASE });
  const p2 = await ctx2.newPage();
  await open(p2);
  await p2.getByRole('button', { name: '我的' }).click();
  await p2.getByTestId('import-json').setInputFiles(file);
  await expect(p2.getByTestId('toast')).toContainText('新增 5 条');
  await expect(p2.getByTestId('me-count')).toHaveText('4');
  await p2.getByRole('button', { name: '明细' }).click();
  expect(await sums(p2)).toEqual(before);
  await shot(p2, 'import-roundtrip', info.project.name);
  // 重复导入
  await p2.getByRole('button', { name: '我的' }).click();
  await p2.getByTestId('import-json').setInputFiles(file);
  await expect(p2.getByTestId('toast')).toContainText('新增 0 条，更新 0 条');
  await p2.getByRole('button', { name: '明细' }).click();
  expect(await sums(p2)).toEqual(before);
  await ctx2.close();
});

test('TC-BAK-2 坏文件：非 JSON / 其他 App → 中文错误提示、不写入；缺 id 的行按规则跳过（toast「导入 0 条，跳过 1 条」）', async ({
  page,
}, info) => {
  // 改写（a749e5c）：缺 id 不再整批报错弹 alert，而是逐行校验、坏行跳过，用 toast 告诉用户
  test.skip(!['iphone13-webkit', 'iphone14-webkit'].includes(info.project.name));
  await open(page);
  await page.getByRole('button', { name: '我的' }).click();
  const msgs: Record<string, string> = {};
  for (const f of ['not-json.json', 'other-app.json']) {
    await page.getByTestId('import-json').setInputFiles(FIX(f));
    const bar = page.getByRole('alert');
    await expect(bar).toBeVisible();
    msgs[f] = await bar.locator('span').innerText();
    await shot(page, `bad-file-${f.replace('.json', '')}`, info.project.name);
    await bar.getByRole('button', { name: '知道了' }).click();
    await expect(page.getByTestId('me-count')).toHaveText('0');
  }
  // 新文案（fix/restore-errors，设计 §3A.5「从 JSON 恢复失败：原因，下一步」）
  expect(msgs['other-app.json']).toBe('从 JSON 恢复失败：不是记账 App 导出的备份，请重新选择文件');
  expect(msgs['not-json.json']).toBe('从 JSON 恢复失败：文件不是有效的备份，请重新选择文件');
  for (const m of Object.values(msgs))
    expect(m.replace(/JSON|CSV|App/g, ''), 'BUG-M3-03：提示不能是英文技术报错').not.toMatch(/[A-Za-z]{4,}/);
  // 缺 id：toast，不弹 alert
  await page.getByTestId('import-json').setInputFiles(FIX('bad-missing-id.json'));
  const toast = page.getByTestId('toast');
  await expect(toast).toBeVisible();
  msgs['bad-missing-id.json'] = await toast.innerText();
  await expect(toast).toHaveText(/导入\s*0\s*条(（[^）]*）)?[，,]\s*跳过\s*1\s*条/);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByTestId('me-count')).toHaveText('0');
  await shot(page, 'bad-file-bad-missing-id', info.project.name);
  info.annotations.push({ type: 'messages', description: JSON.stringify(msgs) });
});

test('TC-BAK-3 字段非法的备份：不应写入非法金额、不应把合计算错', async ({ page }, info) => {
  // BUG-M3-02：a749e5c 已修，去掉 test.fail
  test.skip(!['iphone13-webkit', 'iphone14-webkit'].includes(info.project.name));
  await open(page);
  await page.getByRole('button', { name: '我的' }).click();
  await page.getByTestId('import-json').setInputFiles(FIX('bad-fields.json'));
  await expect(page.getByTestId('toast')).toContainText('已恢复');
  info.annotations.push({ type: 'toast', description: await page.getByTestId('toast').innerText() });
  await expect(page.getByTestId('toast')).toHaveText(/导入\s*1\s*条(（[^）]*）)?[，,]\s*跳过\s*2\s*条/);
  await page.getByRole('button', { name: '明细' }).click();
  const sum = await page.getByTestId('sum-expense').innerText();
  const balance = await page.getByTestId('sum-balance').innerText();
  info.annotations.push({ type: 'actual', description: `本月支出=${sum}；结余=${balance}` });
  await shot(page, 'bug02-bad-fields-totals', info.project.name);
  // 文件里只有 1 条合法的 ¥10.00；另两条（字符串 "35"、小数分 12.5）应被跳过
  expect(sum).toBe('¥10.00');
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
});
