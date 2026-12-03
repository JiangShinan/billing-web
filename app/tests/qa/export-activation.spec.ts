// QA：导出在 WebKit 下的 NotAllowedError 风险——navigator.share 是否在 await（读 IndexedDB、生成文件）之后才调用，
// 导致用户手势（transient activation）失效。Playwright 的 Linux WebKit 没有 navigator.share，
// 所以用 init script 注入“探针版” share/canShare，在调用瞬间记录 navigator.userActivation.isActive 与距点击的耗时。
// 结论只代表 WebKit 引擎的 userActivation 状态；iOS Safari 的 share 门槛需实机确认（见 07 报告）。
// 新流程（feat/export-page）：先「生成」（可以 await、很慢），再点 export-share；share 必须在这次点击里同步调用。生成不计入 share 的耗时，
// 所以 share 调用时 userActivation 应为 true（引擎支持时）、耗时应是几毫秒量级，和条数无关。
import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { EVID, generateExport, open } from './helpers';

declare global { interface Window { __qa: { t0: number; calls: { api: string; active: boolean | null; ms: number }[] } } }

async function installProbe(page: Page) {
  await page.addInitScript(() => {
    window.__qa = { t0: 0, calls: [] };
    const ua = () => (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? null;
    const rec = (api: string) => window.__qa.calls.push({ api, active: ua(), ms: Math.round(performance.now() - window.__qa.t0) });
    addEventListener('click', () => { window.__qa.t0 = performance.now(); }, true);
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => { rec('canShare'); return true; } });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async () => {
      rec('share');
      // 模拟 iOS 行为：没有用户激活就拒绝
      if (!(navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive) throw new DOMException('模拟：需要用户手势', 'NotAllowedError');
    } });
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { if (this.download) rec('a[download].click'); return click.call(this); };
  });
}

async function seedMany(page: Page, n: number) {
  await page.evaluate(async (count) => {
    const db = await new Promise<IDBDatabase>((res) => { const r = indexedDB.open('jizhang'); r.onsuccess = () => res(r.result); });
    const tx = db.transaction('transactions', 'readwrite');
    const st = tx.objectStore('transactions');
    const base = Date.parse('2026-11-01T00:00:00+08:00');
    for (let i = 0; i < count; i++) st.put({ id: `01QAMANY${String(i).padStart(18, '0')}`, type: 'expense', amount_cents: 100 + i, category_id: 'cat_exp_food',
      occurred_at: base + i * 60_000, note: '合成', channel: null, exclude_from_stats: 0, source: 'manual', external_id: null, counterparty: null,
      raw_channel: null, refund_of: null, import_batch_id: null, raw: null, created_at: base, updated_at: base, deleted_at: null, device_id: 'QA' });
    await new Promise((res) => { tx.oncomplete = res; });
    db.close();
  }, n);
}

const result: Record<string, unknown> = {};
test.afterAll(() => { if (Object.keys(result).length) fs.writeFileSync(path.join(EVID, 'export-activation-webkit.json'), JSON.stringify(result, null, 1)); });

test('TC-EXP-0 环境：WebKit 是否提供 navigator.share / userActivation', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone13-webkit');
  await open(page);
  const env = await page.evaluate(() => ({ share: typeof navigator.share, canShare: typeof navigator.canShare,
    userActivation: typeof (navigator as Navigator & { userActivation?: unknown }).userActivation, ua: navigator.userAgent }));
  result.env = env;
  info.annotations.push({ type: 'env', description: JSON.stringify(env) });
});

test('TC-EXP-1 对照组：点击处理函数里同步调用 share，userActivation 为 true', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone13-webkit');
  await installProbe(page);
  await open(page);
  await page.evaluate(() => {
    const b = document.createElement('button'); b.id = 'qa-ctl'; b.textContent = 'ctl'; b.style.cssText = 'position:fixed;top:0;left:0;z-index:999;width:60px;height:60px';
    b.onclick = () => { void navigator.share({ title: 'x' }).catch(() => {}); }; document.body.append(b);
  });
  await page.locator('#qa-ctl').click();
  const calls = await page.evaluate(() => window.__qa.calls);
  result.control = calls;
  expect(calls[0]).toMatchObject({ api: 'share', active: true });
});

for (const n of [5, 5000]) {
  test(`TC-EXP-2 导出 JSON（${n} 条）：share 调用时刻的 userActivation 与耗时`, async ({ page }, info) => {
    test.skip(info.project.name !== 'iphone13-webkit');
    await installProbe(page);
    await open(page);
    await seedMany(page, n);
    await page.getByRole('button', { name: '我的' }).click();
    await generateExport(page, 'json');
    await page.evaluate(() => (window.__qa.calls.length = 0)); // 只记「点分享」之后的调用
    await page.getByTestId('export-share').click();
    await expect.poll(() => page.evaluate(() => window.__qa.calls.length)).toBeGreaterThanOrEqual(2);
    await page.waitForTimeout(500);
    const calls = await page.evaluate(() => window.__qa.calls);
    const toast = await page.getByTestId('toast').innerText({ timeout: 1000 }).catch(() => '');
    const err = await page.getByRole('alert').innerText({ timeout: 1000 }).catch(() => '');
    result[`json-${n}`] = { calls, toast, err };
    info.annotations.push({ type: 'calls', description: JSON.stringify(calls) }, { type: 'ui', description: `toast=${toast} err=${err}` });
    // 新流程：share 在点击里同步调用，用户激活必须还在（引擎不提供 userActivation 时为 null，不判）
    const share = calls.find((c) => c.api === 'share')!;
    expect(share.ms).toBeGreaterThanOrEqual(0);
    expect(share.active, `share 调用时 userActivation=${share.active}，iOS 上会 NotAllowedError`).not.toBe(false);
  });
}

test('TC-EXP-3 导出 CSV（5000 条）同样检查', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone13-webkit');
  await installProbe(page);
  await open(page);
  await seedMany(page, 5000);
  await page.getByRole('button', { name: '我的' }).click();
  await generateExport(page, 'csv');
  await page.evaluate(() => (window.__qa.calls.length = 0));
  await page.getByTestId('export-share').click();
  await expect.poll(() => page.evaluate(() => window.__qa.calls.length)).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(500);
  result['csv-5000'] = { calls: await page.evaluate(() => window.__qa.calls), toast: await page.getByTestId('toast').innerText({ timeout: 1000 }).catch(() => '') };
  const csvShare = (result['csv-5000'] as { calls: { api: string; active: boolean | null }[] }).calls.find((c) => c.api === 'share')!;
  expect(csvShare.active, 'CSV：share 调用时 userActivation 不应为 false').not.toBe(false);
  info.annotations.push({ type: 'calls', description: JSON.stringify(result['csv-5000']) });
});
