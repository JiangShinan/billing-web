// 导出兜底（设计 §3A.8，高保真 5a–5g，design/iter1-hifi/05-export.html；US-28 / US-29）。
// 新流程（feat/export-page）：我的 → 全部导出（export-all）→ 选 export-json / export-csv → export-generate → export-status「文件已生成」→ export-share。
// 兜底顺序：navigator.share → <a download> → 全屏导出页（「导出数据」+「复制全部」，生成后由 export-preview-entry 打开）。分享（mock）的用例在 share.spec.ts。
import type { Download, Page } from '@playwright/test';
import { clipboard, expect, generateExport, LEDGER, seed, tab, test } from './fixtures';

const FILE_DAY = '20261130'; // fixtures 固定时间 2026-11-30 12:30（上海）
type NoShare = 'no-share' | 'cannot-share';
/** 关掉分享：no-share = 没有 navigator.share / canShare；cannot-share = canShare 返回 false。在 fixtures 的分享 mock 之后注册，覆盖它 */
async function disableShare(page: Page, how: NoShare) {
  await page.addInitScript((h) => {
    const w = window as unknown as { __qaShareCalls: number };
    w.__qaShareCalls = 0;
    if (h === 'no-share') {
      delete (Navigator.prototype as unknown as Record<string, unknown>).share;
      delete (Navigator.prototype as unknown as Record<string, unknown>).canShare;
      for (const k of ['share', 'canShare'])
        Object.defineProperty(navigator, k, { configurable: true, value: undefined });
    } else {
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false });
      Object.defineProperty(navigator, 'share', { configurable: true, value: async () => void w.__qaShareCalls++ });
    }
  }, how);
}
async function readDownload(d: Download) {
  const p = await d.path();
  const fs = await import('node:fs');
  return fs.readFileSync(p, 'utf8');
}
async function openMe(page: Page) {
  await page.goto('/');
  await seed(page);
  await tab(page, '我的');
  await expect(page.getByTestId('export-all')).toBeVisible();
}
const ROWS = LEDGER();

for (const [ext, how] of [
  ['json', 'no-share'],
  ['csv', 'cannot-share'],
] as const) {
  test(`下载兜底（${how === 'no-share' ? '没有 navigator.share' : 'canShare 返回 false'}）：${ext.toUpperCase()} 走 <a download>，文件名和内容对`, async ({
    page,
  }) => {
    await disableShare(page, how);
    await openMe(page);
    await generateExport(page, ext);
    const dl = page.waitForEvent('download');
    await page.getByTestId('export-share').click();
    const d = await dl;
    expect(d.suggestedFilename()).toBe(`jizhang-export-${FILE_DAY}.${ext}`);
    const body = await readDownload(d);
    await expect(page.getByTestId('toast')).toContainText(`已开始下载 ${ext.toUpperCase()}`);
    expect(await page.evaluate(() => (window as unknown as { __qaShareCalls: number }).__qaShareCalls)).toBe(0);
    if (ext === 'json') {
      const j = JSON.parse(body);
      expect(j.app).toBe('jizhang');
      expect(j.schema).toBe(2);
      for (const k of ['transactions', 'categories', 'budgets', 'category_rules', 'import_batches'])
        expect(Array.isArray(j[k]), k).toBe(true);
      const got = (j.transactions as { id: string; amount_cents: number; note: string }[])
        .map((t) => [t.id, t.amount_cents, t.note])
        .sort();
      expect(got).toEqual(ROWS.map((t) => [t.id, t.amount_cents, t.note]).sort());
      expect(j.categories.some((c: { id: string }) => c.id === 'cat_exp_uncategorized')).toBe(true);
    } else {
      expect(body.startsWith('\uFEFF'), 'UTF-8 BOM').toBe(true);
      const lines = body.slice(1).split('\r\n').filter(Boolean);
      expect(lines).toHaveLength(1 + ROWS.length); // 表头 + 5 行
      for (const t of ROWS) expect(body).toContain(t.note);
      expect(body).toContain('32.00');
      expect(body).toContain('1000.00');
    }
  });
}

// ---- 5f / 5g 全屏导出页 ----
/** 常驻入口（§3A.8 v1.2.4）：文件生成后，导出页（5c）里始终有「下载没反应？查看并复制内容」。先断言入口存在，再点 */
async function openPreview(page: Page, ext: 'json' | 'csv' = 'csv') {
  await generateExport(page, ext);
  const entry = page.getByTestId('export-preview-entry');
  await expect(entry, '5c 里应有常驻入口「下载没反应？查看并复制内容」').toHaveText('下载没反应？查看并复制内容', T);
  await expect(entry).toBeVisible(T);
  await entry.click();
  await expect(page.getByTestId('export-preview')).toBeVisible(T);
}
const T = { timeout: 2000 };

test('5f 全屏导出页：常驻入口「下载没反应？查看并复制内容」→ h1「导出数据」、等宽只读内容、Safari 提示、「复制全部」', async ({
  page,
}) => {
  await disableShare(page, 'no-share');
  await openMe(page);
  await openPreview(page);
  await expect(page.getByRole('heading', { level: 1, name: '导出数据' })).toBeVisible(T);
  await expect(page.getByRole('textbox', { name: `导出内容，共 ${ROWS.length} 条` })).toBeVisible(T);
  await expect(page.getByText('在 Safari 中打开本 App 可以直接下载文件')).toBeVisible(T);
  await expect(page.getByRole('button', { name: '复制全部' })).toBeVisible(T);
  await expect(page.getByRole('button', { name: '关闭' })).toBeVisible(T);
});

test('5g 复制全部：剪贴板内容 = 页面内容 = 导出文件内容；toast「已复制全部（5 条）」不挡住「复制全部」', async ({
  page,
}) => {
  await disableShare(page, 'no-share');
  await openMe(page);
  // 先拿到两种导出文件的真实内容作对照（生成 → 下载；再「重新选择」换格式）
  const files: string[] = [];
  for (const ext of ['json', 'csv'] as const) {
    if (ext === 'csv') await page.getByTestId('export-reselect').click();
    await generateExport(page, ext);
    const dl = page.waitForEvent('download');
    await page.getByTestId('export-share').click();
    files.push(await readDownload(await dl));
  }
  // 此时停在 CSV 的 5c；从常驻入口打开全屏导出页，默认 CSV
  const entry = page.getByTestId('export-preview-entry');
  await expect(entry).toBeVisible(T);
  await entry.click();
  await expect(page.getByTestId('export-preview')).toBeVisible(T);
  const area = page.getByRole('textbox', { name: /^导出内容/ });
  await expect(area).toBeVisible(T);
  const shown = await area.inputValue(T).catch(async () => (await area.textContent(T)) ?? '');
  const copy = page.getByRole('button', { name: '复制全部' });
  await expect(copy).toBeVisible(T);
  await copy.click();
  const clip = await clipboard(page);
  expect(clip).toHaveLength(1);
  expect(clip[0]).toBe(shown);
  expect(clip[0], '默认格式 = 刚生成的 CSV，复制内容应和下载的 CSV 文件逐字节一致').toBe(files[1]);
  expect(files, '复制的内容应和某种导出文件完全一致').toContain(clip[0]);
  const toast = page.getByTestId('toast');
  await expect(toast).toContainText(`已复制全部（${ROWS.length} 条）`);
  const [a, b] = [await toast.boundingBox(), await copy.boundingBox()];
  expect(a && b).toBeTruthy();
  const overlap = !(
    a!.y + a!.height <= b!.y ||
    b!.y + b!.height <= a!.y ||
    a!.x + a!.width <= b!.x ||
    b!.x + b!.width <= a!.x
  );
  expect(overlap, `toast ${JSON.stringify(a)} 挡住了「复制全部」${JSON.stringify(b)}`).toBe(false);
});

test('导出入口只有一个「全部导出」（§3A.8：迭代 1 只保留「全部导出」）', async ({ page }) => {
  await openMe(page);
  await expect(page.getByRole('button', { name: '全部导出' })).toHaveCount(1, T);
  const exports = await page.getByRole('button', { name: /导出/ }).allTextContents();
  expect(exports, '「我的」里导出相关按钮只能有「全部导出」一个').toEqual(['全部导出']);
});
