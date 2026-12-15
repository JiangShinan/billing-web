import { DEVICES, launch, open, tab, shot, sampledHit } from '/workspace/jizhang-wt/feat-budget/design/redesign/impl/shoot-lib.mjs';
import { createServer } from 'node:http';
import { createReadStream, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
const PORT = 4786;
const DIST = '/workspace/jizhang-wt/feat-budget/app/dist';
const OUT = '/workspace/budget-grid-shots';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const srv = createServer((req, res) => {
  let f = normalize(join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  try { if (statSync(f).isDirectory()) f = join(f, 'index.html'); statSync(f); } catch { f = join(DIST, 'index.html'); }
  res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' });
  createReadStream(f).pipe(res);
}).listen(PORT, '127.0.0.1');
const browser = await launch();
const report = {};
const box = (l) => l.evaluate((e) => { const r = e.getBoundingClientRect(); return { l: +r.left.toFixed(1), r: +r.right.toFixed(1), t: +r.top.toFixed(1), b: +r.bottom.toFixed(1) }; });
for (const dev of DEVICES) {
  const [name] = dev;
  const R = (report[name] = {});
  const p = await open(browser, dev, PORT);
  await p.evaluate(async () => {
    const db = await new Promise((res) => { const r = indexedDB.open('jizhang'); r.onsuccess = () => res(r.result); });
    const tx = db.transaction('budgets', 'readwrite');
    tx.objectStore('budgets').put({ id: '01BUDGRID00000000000000001', category_id: null, amount_cents: 500000, effective_from: '2026-11', created_at: 1, updated_at: 1, deleted_at: null, device_id: 'S' });
    await new Promise((res) => (tx.oncomplete = res)); db.close();
  });
  await p.reload(); await p.waitForSelector('h1');
  await p.evaluate(async () => {
    const db = await new Promise((res) => { const r = indexedDB.open('jizhang'); r.onsuccess = () => res(r.result); });
    const t = db.transaction('transactions', 'readwrite');
    const at = Date.parse('2025-12-10T09:00:00+08:00');
    t.objectStore('transactions').put({ id: '01BUDGRIDTX2025DEC00000001', type: 'expense', amount_cents: 12300, category_id: 'cat_exp_food', occurred_at: at, note: '示例·去年', channel: null, exclude_from_stats: 0, source: 'manual', external_id: null, counterparty: null, raw_channel: null, refund_of: null, import_batch_id: null, raw: null, created_at: at, updated_at: at, deleted_at: null, device_id: 'S' });
    await new Promise((res) => (t.oncomplete = res)); db.close();
  });
  await p.reload(); await p.waitForSelector('h1');
  await tab(p, '预算');
  await p.waitForSelector('[data-testid="budget-total"]');
  await p.waitForTimeout(600);
  const title = p.getByTestId('budget-month');
  R.cur = { hit: await sampledHit(title), title: await box(title), edit: await box(p.getByTestId('budget-edit')), prev: await sampledHit(p.getByRole('button', { name: '上个月' })) };
  R.cur.gapTitleEdit = +(R.cur.edit.l - R.cur.title.r).toFixed(1);
  await shot(p, OUT, name, 'grid-header-cur');
  await title.click();
  await p.getByTestId('month-grid').waitFor();
  await p.waitForTimeout(500);
  R.curGridBackBtn = await p.getByTestId('month-grid-cur').count();
  await shot(p, OUT, name, 'grid-open-cur');
  // 选 10 月
  await p.locator('[data-month="2026-10"]').click();
  await p.getByTestId('month-grid').waitFor({ state: 'detached' });
  await p.waitForSelector('[data-testid="budget-readonly"]');
  await p.waitForTimeout(400);
  R.hist = { month: await title.innerText(), hit: await sampledHit(title), title: await box(title), ro: await box(p.getByTestId('budget-readonly')), backInHeader: await p.getByTestId('month-back-cur').count() };
  R.hist.gapRoTitle = +(R.hist.title.l - R.hist.ro.r).toFixed(1);
  await shot(p, OUT, name, 'grid-header-history');
  await title.click();
  await p.getByTestId('month-grid').waitFor();
  await p.waitForTimeout(500);
  R.histGridBack = { count: await p.getByTestId('month-grid-cur').count(), hit: await sampledHit(p.getByTestId('month-grid-cur')) };
  await shot(p, OUT, name, 'grid-open-history');
  // 面板底部「回到本月」
  await p.getByTestId('month-grid-cur').click();
  await p.getByTestId('month-grid').waitFor({ state: 'detached' });
  await p.waitForTimeout(300);
  R.afterBack = await title.innerText();
  // 共用：预算选 10 月，切到明细 / 统计
  await title.click(); await p.getByTestId('month-grid').waitFor(); await p.waitForTimeout(400);
  await p.locator('[data-month="2026-10"]').click();
  await p.getByTestId('month-grid').waitFor({ state: 'detached' });
  await tab(p, '明细'); await p.waitForTimeout(300);
  R.ledgerTitle = await p.locator('#ledger-title').innerText();
  await tab(p, '统计'); await p.waitForTimeout(300);
  R.statsTitle = await p.getByTestId('month-title').innerText();
  R.stored = await p.evaluate(() => sessionStorage.getItem('jz_view_month'));
  // 上一年显示
  await tab(p, '预算'); await p.waitForSelector('[data-testid="budget-month"]');
  await title.click(); await p.getByTestId('month-grid').waitFor(); await p.waitForTimeout(400);
  await p.getByRole('button', { name: '上一年' }).click(); await p.waitForTimeout(300);
  await p.locator('[data-month="2025-12"]').click();
  await p.getByTestId('month-grid').waitFor({ state: 'detached' }); await p.waitForTimeout(300);
  R.prevYear = { text: await title.innerText(), hit: await sampledHit(title), title: await box(title), ro: await box(p.getByTestId('budget-readonly')) };
  R.prevYear.gapRoTitle = +(R.prevYear.title.l - R.prevYear.ro.r).toFixed(1);
  R.prevYear.right = R.prevYear.title.r;
  R.overflow = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  await shot(p, OUT, name, 'grid-header-prevyear');
  await p.context().close();
}
await browser.close(); srv.close();
writeFileSync(`${OUT}/grid-metrics.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
