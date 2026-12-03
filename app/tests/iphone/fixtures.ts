// iPhone 回归套件（第一层）共享 fixture：固定时间、safe-area 注入、分享 mock、剪贴板记录、合成数据。
// 只用合成数据；不读任何 secrets；不依赖 Xcode / 模拟器（Playwright 自带的 WebKit + iPhone 14 设备参数）。
import { test as base, expect, type Page } from '@playwright/test';
import { installShareMock } from '../qa/share-mock';
import { waitDbReady } from '../helpers/idb-ready';

/** iPhone 14 竖屏、主屏全屏（standalone）时的安全区：顶部刘海 47pt，底部 Home 指示条 34pt */
export const SAFE = { top: 47, bottom: 34 } as const;
export const VIEW = { width: 390, height: 844 } as const;
export const NOW = new Date('2026-11-30T12:30:00+08:00');

/**
 * safe-area 注入：Linux WebKit 里 env(safe-area-inset-*) 恒为 0。App 的样式统一走
 * tokens.css 的 --safe-t / --safe-b（= env(safe-area-inset-*, 0px)），这里在 <html> 上用行内样式覆盖成 iPhone 14 的值，
 * 等价于真机主屏启动时 env() 给出的数。
 */
async function injectSafeArea(page: Page) {
  await page.addInitScript(
    ([t, b]) => {
      const apply = () => {
        const r = document.documentElement;
        if (!r) return false;
        r.style.setProperty('--safe-t', `${t}px`);
        r.style.setProperty('--safe-b', `${b}px`);
        r.dataset.qaSafeArea = `${t}/${b}`;
        return true;
      };
      if (!apply()) new MutationObserver((_, o) => apply() && o.disconnect()).observe(document, { childList: true });
    },
    [SAFE.top, SAFE.bottom] as const,
  );
}

/** 剪贴板：WebKit 无头模式下 clipboard 权限不可控，改成记录写入内容（App 只用 writeText） */
async function recordClipboard(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __qaClip: string[] };
    w.__qaClip = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (s: string) => void w.__qaClip.push(s) },
    });
  });
}
export const clipboard = (page: Page) => page.evaluate(() => (window as unknown as { __qaClip: string[] }).__qaClip);

export const test = base.extend<{ app: Page }>({
  page: async ({ page }, use) => {
    await page.clock.setFixedTime(NOW);
    await injectSafeArea(page);
    await installShareMock(page, 'resolve');
    await recordClipboard(page);
    await use(page);
  },
  /** 打开首页并等到「明细」标题出现 */
  app: async ({ page }, use) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: /十一月/ })).toBeVisible();
    await waitDbReady(page);
    await use(page);
  },
});
export { expect };

// ---- 操作 ----
export const tab = (page: Page, name: '明细' | '统计' | '预算' | '我的') =>
  page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name }).click();
export const keys = async (page: Page, s: string) => {
  for (const ch of s) await page.locator(`[data-key="${ch === '<' ? 'back' : ch}"]`).click();
};
export async function record(page: Page, amount: string, cat?: string) {
  await page.getByTestId('fab').click();
  await keys(page, amount);
  await (cat ? page.locator('.cat', { hasText: cat }) : page.locator('.cat')).first().click();
  await expect(page.getByTestId('sheet')).toBeHidden();
}

// ---- 合成数据 ----
const at = (s: string) => Date.parse(s + '+08:00');
export function tx(n: number, type: 'expense' | 'income', cents: number, cat: string, when: string, note = '') {
  const t = at(when);
  return {
    id: `01QAIP${String(n).padStart(20, '0')}`,
    type,
    amount_cents: cents,
    category_id: cat,
    occurred_at: t,
    note,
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
    device_id: 'QA-IPHONE',
  };
}
/** 一份固定的合成账本（截图基线用，内容改了要更新基线） */
export const LEDGER = () => [
  tx(1, 'expense', 3200, 'cat_exp_food', '2026-11-30T12:05:00', '午餐'),
  tx(2, 'expense', 1800, 'cat_exp_transport', '2026-11-30T08:40:00', '合成地铁'),
  tx(3, 'income', 50000, 'cat_inc_reimburse', '2026-11-29T18:00:00', '合成报销'),
  tx(4, 'expense', 12900, 'cat_exp_shopping', '2026-11-29T20:15:00', '合成日用品'),
  tx(5, 'expense', 100000, 'cat_exp_housing', '2026-11-01T09:00:00', '合成房租'),
];
export function backupFile(transactions: object[]) {
  return {
    name: 'qa-iphone.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        app: 'jizhang',
        schema: 2,
        exported_at: at('2026-11-30T12:00:00'),
        device_id: 'QA-IPHONE',
        transactions,
      }),
    ),
  };
}
/** 通过「我的 → 从 JSON 恢复」导入合成账本，然后刷新（去掉 5 秒提示，截图稳定），停在明细 */
export async function seed(page: Page, rows = LEDGER()) {
  await tab(page, '我的');
  await page.getByTestId('import-json').setInputFiles(backupFile(rows));
  await expect(page.getByTestId('toast')).toContainText('已恢复');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: /十一月/ })).toBeVisible();
  await expect(page.getByTestId('tx-row')).toHaveCount(rows.length);
}

/**
 * 导出新流程（§3A.8，feat/export-page）：「我的」→ 全部导出 → 选格式（export-json / export-csv）→ 生成（export-generate）
 * → 等 export-status 出现「文件已生成」。停在 5c，交付（export-share）由用例自己点。
 */
export async function generateExport(page: Page, ext: 'json' | 'csv') {
  // 已经在导出页里（例如点了「重新选择」回到 5a）就不用再点入口
  if (!(await page.getByTestId('export-page').isVisible())) await page.getByTestId('export-all').click();
  await expect(page.getByTestId('export-page')).toBeVisible();
  await page.getByTestId(`export-${ext}`).check();
  await page.getByTestId('export-generate').click();
  await expect(page.getByTestId('export-status')).toContainText('文件已生成');
}
