// 下钻明细 / 流水行副标题：长分类名（6 字上限）在窄屏上不折行、不留孤字。分类名可省略（…），渠道和时间必须完整。
// 合成数据；SE 375×667 与 iPhone 14 390×844 两种宽度。
import { expect, test, type Page } from '@playwright/test';
import { waitDbReady } from '../helpers/idb-ready';

const NOW = new Date('2026-11-30T12:30:00+08:00');
const WIDTHS = [
  { name: 'SE', width: 375, height: 667 },
  { name: '14', width: 390, height: 844 },
];

async function seed(page: Page) {
  const base = Date.parse('2026-11-10T09:00:00+08:00');
  await page.evaluate(async (base) => {
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open('jizhang');
      r.onsuccess = () => res(r.result);
    });
    const tx = db.transaction(['categories', 'transactions'], 'readwrite');
    const cats = tx.objectStore('categories');
    const cur = await new Promise<Record<string, unknown>>((res) => {
      const q = cats.get('cat_exp_food');
      q.onsuccess = () => res(q.result as Record<string, unknown>);
    });
    cur.name = '每月生活开支';
    cur.updated_at = base;
    cats.put(cur);
    const rows: [number, string | null, string][] = [
      [1234567, 'alipay', ''],
      [38600, 'bank', '周末聚餐'],
      [2250, 'wechat', ''],
      [999, null, ''],
    ];
    rows.forEach(([cents, channel, note], i) => {
      const t = base + i * 3_600_000;
      tx.objectStore('transactions').put({
        id: `01E2EDDSUB${String(i).padStart(16, '0')}`,
        type: 'expense',
        amount_cents: cents,
        category_id: 'cat_exp_food',
        occurred_at: t,
        note,
        channel,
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
        device_id: 'E2E',
      });
    });
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  }, base);
}

for (const vp of WIDTHS) {
  test(`${vp.name} ${vp.width}px：长分类名的副标题单行，渠道和时间完整，不留孤字`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.clock.setFixedTime(NOW);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
    await waitDbReady(page);
    await seed(page);
    await page.reload();
    await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '统计' }).click();
    await page.getByTestId('rank-row').filter({ hasText: '每月生活开支' }).click();
    await expect(page.getByTestId('tx-row')).toHaveCount(4);
    await page.evaluate(() => document.fonts.ready);

    const rows = await page.getByTestId('tx-row').evaluateAll((els) =>
      els.map((row) => {
        const s = row.querySelector('.s') as HTMLElement;
        const n = s.querySelector('.s-n') as HTMLElement;
        const r = s.querySelector('.s-r') as HTMLElement;
        const m = row.querySelector('.m') as HTMLElement;
        const lh = parseFloat(getComputedStyle(s).lineHeight) || parseFloat(getComputedStyle(s).fontSize) * 1.5;
        // 逐字取行：所有字符的 top 只能有一个值
        const tops = new Set<number>();
        const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
        for (let t = w.nextNode(); t; t = w.nextNode()) {
          for (let i = 0; i < (t as Text).length; i++) {
            const rg = document.createRange();
            rg.setStart(t, i);
            rg.setEnd(t, i + 1);
            const rc = [...rg.getClientRects()].find((x) => x.width > 0);
            if (rc) tops.add(Math.round(rc.top));
          }
        }
        return {
          lines: tops.size,
          sH: s.getBoundingClientRect().height,
          lh,
          tail: r.textContent ?? '',
          tailInside: r.getBoundingClientRect().right <= m.getBoundingClientRect().right + 0.5,
          tailClipped: r.scrollWidth > r.clientWidth + 0.5,
          nameFull: n.textContent,
          full: s.textContent,
        };
      }),
    );
    for (const r of rows) {
      expect(r.lines, r.full ?? '').toBe(1);
      expect(r.sH).toBeLessThan(r.lh * 1.6);
      expect(r.tailInside).toBe(true);
      expect(r.tailClipped).toBe(false);
      expect(r.tail).toMatch(/\d{2}:\d{2}$/); // 时间在
      expect(r.nameFull).toBe('每月生活开支'); // DOM 里名字是完整的（省略只是视觉）
    }
    // 没有横向滚动
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
