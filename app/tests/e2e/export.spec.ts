// US-28 / US-29 导出：「我的 › 全部导出」→ 导出页选格式（5a）→ 生成（5b）→ 分享…（5c），§3A.8。
// Playwright 的 Linux WebKit 没有 navigator.share，所以分享路径用注入的探针验证“share 在点击的激活期内被同步调用”；
// 下载回退路径用真实下载事件验证文件内容。iOS 分享面板本身需要实机检查。
import { expect, test, type Page } from '@playwright/test';
import { waitDbReady } from '../helpers/idb-ready';

const NOW = new Date('2026-11-30T12:30:00+08:00');

async function seed(page: Page, n: number) {
  await waitDbReady(page); // 标题先于建库出现，直接 indexedDB.open 前要等库建好（见 helpers/idb-ready.ts）
  await page.evaluate(async (count) => {
    // 应用的 Dexie 还没建完表时 open 会拿到空库（高负载下偶发）：等表出现再写
    const open = () =>
      new Promise<IDBDatabase>((res) => {
        const r = indexedDB.open('jizhang');
        r.onsuccess = () => res(r.result);
      });
    let db = await open();
    for (let i = 0; i < 100 && !db.objectStoreNames.contains('transactions'); i++) {
      db.close();
      await new Promise((r) => setTimeout(r, 50));
      db = await open();
    }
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
}
/** 全部导出 → 选格式 → 生成；停在 5c（文件已生成） */
async function generate(page: Page, ext: 'json' | 'csv', n: number) {
  await page.getByRole('button', { name: '全部导出' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '导出' })).toBeVisible();
  await expect(page.getByText(`全部记录 · ${n.toLocaleString('en-US')} 条`)).toBeVisible();
  await page.getByTestId(`export-${ext}`).check();
  await page.getByTestId('export-generate').click();
  await expect(page.getByTestId('export-status')).toContainText('文件已生成', { timeout: 15_000 });
  await expect(page.getByText(`jizhang-export-20261130.${ext}`)).toBeVisible();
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
  await generate(page, 'json', 5000);
  await page.getByTestId('export-share').click();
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
  await generate(page, 'csv', 100);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-share').click()]);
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
  await generate(page, 'json', 3);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-share').click()]);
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
  await generate(page, 'csv', 3);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-share').click()]);
  expect(dl.suggestedFilename()).toBe('jizhang-export-20261130.csv');
  await expect(page.getByTestId('toast')).toContainText('分享未完成，已改为下载 CSV');
  await expect(page.getByTestId('toast')).not.toContainText(/^已下载/);
  await page.getByTestId('export-retry').click();
  await expect(page.getByTestId('toast')).toHaveText(/已导出 CSV/);
  await expect(page.getByTestId('export-retry')).toHaveCount(0);
});

/** 44×44 热区中心方块里 elementFromPoint 命中自己的比例；以及按钮与 toast 的面积重叠。 */
async function retryClearance(page: Page) {
  return page.getByTestId('export-retry').evaluate((el) => {
    const r = el.getBoundingClientRect();
    const toast = document.querySelector('[data-testid="toast"]')?.getBoundingClientRect();
    const hit = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
      const t = document.elementFromPoint(x, y);
      return !!t && (t === el || el.contains(t));
    };
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let ok = 0;
    let total = 0;
    for (let dx = -21; dx <= 21; dx += 2) {
      for (let dy = -21; dy <= 21; dy += 2) {
        total++;
        if (hit(cx + dx, cy + dy)) ok++;
      }
    }
    const overlap = toast
      ? Math.max(0, Math.min(r.right, toast.right) - Math.max(r.left, toast.left)) *
        Math.max(0, Math.min(r.bottom, toast.bottom) - Math.max(r.top, toast.top))
      : 0;
    return { w: r.width, h: r.height, hit: ok, total, overlap, covered: !hit(cx, cy) };
  });
}

for (const size of [
  { name: 'SE', width: 375, height: 667 },
  { name: 'iPhone14', width: 390, height: 844 },
  { name: '15PM', width: 430, height: 932 },
]) {
  test(`分享被拒后「重试分享 JSON」在 ${size.name} 上不被 toast 挡住，44×44 热区点得到`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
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
    await generate(page, 'json', 3);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-share').click()]);
    expect(dl.suggestedFilename()).toBe('jizhang-export-20261130.json');
    await expect(page.getByTestId('toast')).toContainText('分享未完成，已改为下载 JSON');
    await expect(page.getByTestId('export-retry')).toBeVisible();
    // toast 入场动画（220ms）结束、滚动补位完成后再量；高负载下动画可能晚开始，所以等到「不再与 toast 重叠」或超时再取最终值
    await expect
      .poll(async () => (await retryClearance(page)).overlap, { timeout: 3000 })
      .toBe(0)
      .catch(() => {});
    const g = await retryClearance(page);
    expect(g.w, `${size.name} 宽`).toBeGreaterThanOrEqual(44);
    expect(g.h, `${size.name} 高`).toBeGreaterThanOrEqual(44);
    expect(g.covered, `${size.name} 中心被挡`).toBe(false);
    expect(g.overlap, `${size.name} 与 toast 重叠面积`).toBe(0);
    expect(g.hit, `${size.name}：44×44 里 ${g.total - g.hit}/${g.total} 个点没命中`).toBe(g.total);
    // 真点一次：重试分享成功
    await page.getByTestId('export-retry').click();
    await expect(page.getByTestId('toast')).toHaveText(/已导出 JSON/);
    await expect(page.getByTestId('export-retry')).toHaveCount(0);
  });
}

test('「我的」只有一个「全部导出」；5a 默认 CSV，0 条时 CSV 不能生成但 JSON 可以', async ({ page }) => {
  await openMe(page, 0);
  expect(await page.getByRole('button', { name: /导出/ }).allTextContents()).toEqual(['全部导出']);
  await page.getByRole('button', { name: '全部导出' }).click();
  await expect(page.getByTestId('export-csv')).toBeChecked();
  await expect(page.getByText('没有可导出的记录')).toBeVisible();
  await expect(page.getByRole('button', { name: '生成 CSV 文件' })).toBeDisabled();
  await page.getByText('JSON 完整备份').click();
  await expect(page.getByRole('button', { name: '生成 JSON 文件' })).toBeEnabled();
  // 不做按月 / 按范围导出
  await expect(page.getByText(/本月|选月份|范围/)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-page')).toHaveCount(0);
});

test('5c：数据有新改动 → 文件卡标「已过期」，主按钮变「重新生成」，重新生成后条数更新', async ({ page, context }) => {
  await openMe(page, 3);
  await generate(page, 'csv', 3);
  await expect(page.getByText('3 条 ·', { exact: false })).toBeVisible();
  // 另一个标签页记一笔（Dexie 跨标签页通知）
  const p2 = await context.newPage();
  await p2.clock.setFixedTime(NOW);
  await p2.goto('/');
  await expect(p2.getByTestId('fab')).toBeEnabled();
  await p2.getByTestId('fab').click();
  await p2.locator('[data-key="8"]').click();
  await p2.locator('.cat', { hasText: '餐饮' }).click();
  await expect(p2.getByTestId('sheet')).toBeHidden();
  await p2.close();
  await expect(page.getByText('已过期', { exact: true })).toBeVisible({ timeout: 5000 });
  await expect(page.getByTestId('export-share')).toHaveText('重新生成');
  await expect(page.getByTestId('export-preview-entry')).toHaveCount(0);
  await page.getByTestId('export-share').click();
  await expect(page.getByTestId('export-status')).toContainText('文件已生成');
  await expect(page.getByText('4 条 ·', { exact: false })).toBeVisible();
});

test('5b：生成中显示进度和「取消」，取消后回到 5a 并保留选择', async ({ page }) => {
  await openMe(page, 3000);
  // 把分批之间的 0ms 让步拉长，确保超过 300ms 才会出现进度
  await page.evaluate(() => {
    const st = window.setTimeout;
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...a: unknown[]) =>
      st(fn, ms === 0 ? 400 : ms, ...a)) as typeof window.setTimeout;
  });
  await page.getByRole('button', { name: '全部导出' }).click();
  await page.getByTestId('export-generate').click();
  const prog = page.getByRole('status').filter({ hasText: '正在生成 CSV' });
  await expect(prog).toContainText(/已处理 [\d,]+ \/ 3,000 条/);
  await expect(page.getByTestId('export-json')).toBeDisabled();
  await prog.getByRole('button', { name: '取消' }).click();
  await expect(page.getByTestId('export-csv')).toBeChecked();
  await expect(page.getByTestId('export-generate')).toBeEnabled();
  await expect(page.getByTestId('export-status')).toHaveCount(0);
});
