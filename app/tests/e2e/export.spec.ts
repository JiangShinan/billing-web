// US-28 / US-29 导出：先生成、再分享。
// Playwright 的 Linux WebKit 没有 navigator.share，所以分享路径用注入的探针验证“share 在点击的激活期内被同步调用”；
// 下载回退路径用真实下载事件验证文件内容。iOS 分享面板本身需要实机检查。
import { expect, test, type Page } from '@playwright/test';
import { waitDbReady } from '../helpers/idb-ready';

const NOW = new Date('2026-11-30T12:30:00+08:00');

async function seed(page: Page, n: number) {
  await waitDbReady(page); // 标题先于建库出现，直接 indexedDB.open 前要等库建好（见 helpers/idb-ready.ts）
  await page.evaluate(async (count) => {
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open('jizhang');
      r.onsuccess = () => res(r.result);
    });
    const tx = db.transaction('transactions', 'readwrite');
    const st = tx.objectStore('transactions');
    const base = Date.parse('2026-11-01T00:00:00+08:00');
    for (let i = 0; i < count; i++)
      st.put({
        id: `01E2EEXP${String(i).padStart(18, '0')}`,
        type: 'expense',
        amount_cents: 100 + i,
        category_id: 'cat_exp_food',
        occurred_at: base + i * 60_000,
        note: i === 0 ? '=HYPERLINK("x")' : '合成',
        channel: null,
        exclude_from_stats: 0,
        source: 'manual',
        external_id: null,
        counterparty: null,
        raw_channel: null,
        refund_of: null,
        import_batch_id: null,
        raw: null,
        created_at: base,
        updated_at: base,
        deleted_at: null,
        device_id: 'E2E',
      });
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  }, n);
}

async function openMe(page: Page, n: number) {
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await seed(page, n);
  await page.getByRole('button', { name: '我的' }).click();
  await expect(page.getByTestId('export-status')).toHaveText(`导出文件已准备好（${n} 条记录）`);
}

test('分享路径：点击后同步调用 navigator.share（5000 条，不在 await 之后）', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __calls: { active: boolean | null; ms: number; name: string; ticked: boolean }[];
      __t0: number;
      __ticked: boolean;
    };
    w.__calls = [];
    addEventListener(
      'click',
      () => {
        w.__t0 = performance.now();
        // 点击后排一个宏任务探针：share 若在它之前被调用，说明点击到 share 之间没有任何异步 I/O（读库、读文件等）
        w.__ticked = false;
        setTimeout(() => (w.__ticked = true), 0);
      },
      true,
    );
    const ua = () =>
      (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? null;
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (d: ShareData) => {
        w.__calls.push({
          active: ua(),
          ms: performance.now() - w.__t0,
          name: d.files?.[0]?.name ?? '',
          ticked: w.__ticked,
        });
      },
    });
  });
  await openMe(page, 5000);
  await page.getByTestId('export-json').click();
  await expect(page.getByTestId('toast')).toHaveText(/已导出 JSON/);
  const calls = await page.evaluate(
    () =>
      (window as unknown as { __calls: { active: boolean | null; ms: number; name: string; ticked: boolean }[] })
        .__calls,
  );
  expect(calls).toHaveLength(1);
  expect(calls[0]!.name).toBe('jizhang-export-20261130.json');
  expect(calls[0]!.active).not.toBe(false); // WebKit 有 userActivation 时必须为 true
  // 点击到调用 share 之间没有读库等异步操作：用「share 先于点击后排的宏任务」判定，不看墙钟耗时
  // （原来的 ms < 50 在多 worker 抢 CPU 时 51–94ms 偶发误报，耗时只作参考）
  expect(calls[0]!.ticked).toBe(false);
  expect(calls[0]!.ms).toBeLessThan(1000);
});

test('下载回退：没有 navigator.share 时下载 CSV（BOM、行数、公式注入防护）', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });
  });
  await openMe(page, 100);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-csv').click()]);
  expect(dl.suggestedFilename()).toBe('jizhang-export-20261130.csv');
  const text = await (await dl.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8'));
  expect(text.charCodeAt(0)).toBe(0xfeff);
  expect(text.trim().split('\r\n')).toHaveLength(101);
  expect(text).toContain(`"'=HYPERLINK(""x"")"`);
  await expect(page.getByTestId('toast')).toHaveText(/已开始下载 CSV/);
});

test('下载回退：JSON 为 schema 2，含全部 5 类数据', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });
  });
  await openMe(page, 3);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-json').click()]);
  const json = JSON.parse(await (await dl.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8')));
  expect(json.schema).toBe(2);
  for (const k of ['transactions', 'categories', 'budgets', 'category_rules', 'import_batches'])
    expect(Array.isArray(json[k]), k).toBe(true);
  expect(json.transactions).toHaveLength(3);
});

test('BUG-M3-04：分享被拒（NotAllowedError）→ 提示“分享未完成，已改为下载”，重试分享可成功', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __n: number };
    w.__n = 0;
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async () => {
        if (w.__n++ === 0) throw new DOMException('模拟', 'NotAllowedError');
      },
    });
  });
  await openMe(page, 3);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-csv').click()]);
  expect(dl.suggestedFilename()).toBe('jizhang-export-20261130.csv');
  await expect(page.getByTestId('toast')).toContainText('分享未完成，已改为下载 CSV');
  await expect(page.getByTestId('toast')).not.toContainText(/^已下载/);
  await page.getByTestId('export-retry').click();
  await expect(page.getByTestId('toast')).toHaveText(/已导出 CSV/);
  await expect(page.getByTestId('export-retry')).toHaveCount(0);
});
