// 预算 + 日均可花 v1：三机型自查（SE 375×667 safe 0/0、14 390×844 safe 47/34、15PM 430×932 safe 59/34）。
// 用法：node shoot.mjs [port] [swuPort]。脚本自己起两个私有静态服务（不要用 4173）：
//   port（默认 4782）= app/dist；swuPort（默认 4783）= 「新版本提示条」场景的 e2e-v1 / e2e-v2（构建命令见文件末尾）。
// 合成数据：demo.json（11 月支出 ¥3,149.10）+ 脚本写入的预算记录。不读任何 secrets。
import { DEVICES, launch, open, tab, shot, sampledHit, singleLine, runner } from '../shoot-lib.mjs';
import { writeFileSync, createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const PORT = Number(process.argv[2] || 4782);
const SWU_PORT = Number(process.argv[3] || 4783);
const OUT = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const DIST = new URL('../../../../app/dist', import.meta.url).pathname;
const SWU = process.env.JZ_BUDGET_SWU ?? '/tmp/jz-budget-swu';
const { check, done } = runner(OUT);
const metrics = {};

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
function serve(port, dirOf) {
  const srv = createServer((req, res) => {
    const dir = dirOf();
    let f = normalize(join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    try { if (statSync(f).isDirectory()) f = join(f, 'index.html'); statSync(f); } catch { f = join(dir, 'index.html'); }
    const nc = /(sw\.js|index\.html|version\.json|manifest\.webmanifest)$/.test(f);
    res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': nc ? 'no-cache' : 'public, max-age=31536000, immutable' });
    createReadStream(f).pipe(res);
  });
  return new Promise((r) => srv.listen(port, '127.0.0.1', () => r(srv)));
}
let swuDir = join(SWU, 'e2e-v1');
const distSrv = await serve(PORT, () => DIST);
const swuSrv = await serve(SWU_PORT, () => swuDir);

const foreground = (p) =>
  p.evaluate(() => {
    const set = (v) => Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
    set('hidden'); document.dispatchEvent(new Event('visibilitychange'));
    set('visible'); document.dispatchEvent(new Event('visibilitychange'));
  });
async function seedBudgets(p, rows) {
  await p.evaluate(async (rows) => {
    const db = await new Promise((res) => { const r = indexedDB.open('jizhang'); r.onsuccess = () => res(r.result); });
    const tx = db.transaction('budgets', 'readwrite');
    rows.forEach(([from, cents], i) => tx.objectStore('budgets').put({
      id: `01BUDSHOOT${String(i).padStart(16, '0')}`, category_id: null, amount_cents: cents, effective_from: from,
      created_at: 1, updated_at: 1, deleted_at: null, device_id: 'SHOOT',
    }));
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  }, rows);
  await p.reload();
  await p.waitForSelector('h1');
}
const hit = async (dev, name, loc) => {
  const h = await sampledHit(loc);
  check(dev, `热区 ${name} ≥44×44`, !h.covered && h.w >= 44 && h.h >= 44, h);
  return h;
};
const box = (loc) => loc.evaluate((e) => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; });
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const allOk = (xs) => xs.every((x) => x.ok);
const dockTop = (p) => p.evaluate(() => { const d = document.querySelector('.dock').getBoundingClientRect(); const r = document.querySelector('.dock .rec').getBoundingClientRect(); return Math.min(d.top, r.top); });
/** 宋体大号金额（带“已超支”小字和 ¥）不折行：高度 < 字号 × 1.6 */
const bigOneLine = (p) => p.evaluate(() => { const e = document.querySelector('.bd-big'); const fs = parseFloat(getComputedStyle(e).fontSize); return { h: Math.round(e.getBoundingClientRect().height), fs, ok: e.getBoundingClientRect().height < fs * 1.6 }; });

/** 预算页通用检查：页头一行、热区、单行、卡片在 Dock 上方、无横向溢出 */
async function checkPage(p, dev, scene, { edit = true, hero = true, today = true } = {}) {
  const h1 = await box(p.locator('#budget-title'));
  const msw = await box(p.locator('.budget .msw'));
  check(dev, `${scene} 页头同一行（标题与月份切换垂直重叠）`, msw.t < h1.b && msw.b > h1.t, { h1, msw });
  check(dev, `${scene} 页头不超出屏宽`, msw.r <= (await p.evaluate(() => innerWidth)), { msw });
  await hit(dev, `${scene} 上个月`, p.getByRole('button', { name: '上个月' }));
  if (edit) await hit(dev, `${scene} 编辑`, p.getByTestId('budget-edit'));
  if (hero) await hit(dev, `${scene} 总预算块（点按编辑）`, p.locator('button.bd-hero'));
  const sel = `.bd-top, .bd-cols .kl, .bd-cols b, .bd-cols small${today ? ', .bd-today' : ''}`;
  const sl = await singleLine(p, sel);
  check(dev, `${scene} 文字不折行`, allOk(sl), sl.filter((x) => !x.ok));
  const big = await bigOneLine(p);
  check(dev, `${scene} 大金额单行`, big.ok, big);
  const card = await box(p.getByTestId('budget-total'));
  check(dev, `${scene} 总预算块整块在 Dock 上方`, card.b <= (await dockTop(p)) + 0.5, { card });
  check(dev, `${scene} 无横向溢出`, await noOverflow(p));
  return { card, h1, msw };
}
async function checkLedgerLine(p, dev, scene) {
  const bl = p.getByTestId('sum-budget');
  const sl = await singleLine(p, '[data-testid="sum-budget"] .bl-t');
  check(dev, `${scene} 明细预算行单行`, allOk(sl), sl);
  const b = await box(bl);
  const sum = await box(p.getByTestId('summary'));
  check(dev, `${scene} 明细预算行在概览卡内`, b.b <= sum.b && b.r <= sum.r, { line: b, sum });
  return { text: await bl.innerText(), line: b };
}
async function setVia(p, edit, digits) {
  await (edit ? p.getByTestId('budget-edit') : p.getByTestId('budget-set')).click();
  await p.getByTestId('budget-sheet').waitFor();
  await p.waitForTimeout(400);
  for (const d of digits) await p.getByTestId('budget-sheet').locator(`[data-key="${d}"]`).click();
}
const saveSheet = async (p) => {
  await p.getByTestId('budget-sheet').locator('[data-key="budget-save"]').click();
  await p.getByTestId('budget-sheet').waitFor({ state: 'detached' });
  await p.waitForTimeout(300);
};
const dismissToast = async (p) => p.evaluate(() => { const t = document.querySelector('[data-testid="toast"]'); if (t) t.style.visibility = 'hidden'; });

const browser = await launch();
for (const dev of DEVICES) {
  const [name] = dev;
  const m = (metrics[name] = {});
  // ===== 11 月 30 日（本月最后一天）=====
  const p = await open(browser, dev, PORT);
  await tab(p, '预算');
  await p.waitForSelector('[data-testid="empty"]');
  await shot(p, OUT, name, 'empty');
  await hit(name, '空状态 设置月预算', p.getByTestId('budget-set'));
  const eb = await box(p.getByTestId('budget-set'));
  check(name, '空状态按钮在 Dock 上方', eb.b <= (await dockTop(p)) + 0.5, eb);

  // 面板：新设
  await setVia(p, false, '5000');
  await shot(p, OUT, name, 'sheet-new');
  const sh = p.getByTestId('budget-sheet');
  await hit(name, '面板 取消', sh.getByRole('button', { name: '取消' }));
  await hit(name, '面板 保存键', sh.locator('[data-key="budget-save"]'));
  await hit(name, '面板 数字键 0', sh.locator('[data-key="0"]'));
  await hit(name, '面板 退格', sh.locator('[data-key="back"]'));
  const hintSl = await singleLine(p, '.bs-hint, .bs-title, .amt .lbl');
  check(name, '面板 提示 / 标题 / 标签单行', allOk(hintSl), hintSl);
  const keys = await box(sh.locator('.keys'));
  check(name, '面板 键盘在屏内', keys.b <= (await p.evaluate(() => innerHeight)) + 0.5, keys);
  m.sheetNew = { keys, save: await box(sh.locator('[data-key="budget-save"]')) };
  await saveSheet(p);
  await shot(p, OUT, name, 'ok-toast');
  await dismissToast(p);
  m.ok = await checkPage(p, name, '正常（63%）');
  await shot(p, OUT, name, 'ok');
  await tab(p, '明细');
  await p.waitForSelector('[data-testid="sum-budget"]');
  m.ledgerOk = await checkLedgerLine(p, name, '正常');
  await shot(p, OUT, name, 'ledger-ok');

  // 面板：编辑（预填 + 不设预算）
  await tab(p, '预算');
  await setVia(p, true, '');
  await shot(p, OUT, name, 'sheet-edit');
  await hit(name, '面板 不设预算', p.getByTestId('budget-clear'));
  const clr = await box(p.getByTestId('budget-clear'));
  const keys2 = await box(p.getByTestId('budget-sheet').locator('.keys'));
  check(name, '面板 不设预算不被键盘挡', clr.b <= keys2.t + 0.5, { clear: clr, keys: keys2 });
  for (const d of '3800') await p.getByTestId('budget-sheet').locator(`[data-key="${d}"]`).click();
  await saveSheet(p);
  await dismissToast(p);
  m.warn = await checkPage(p, name, '注意（82%）');
  const note = await singleLine(p, '.bd-note');
  check(name, '注意 提示单行', allOk(note), note);
  const cb = await box(p.getByTestId('budget-total'));
  check(name, '注意 卡片（含提示行）在 Dock 上方', cb.b <= (await dockTop(p)) + 0.5, cb);
  await shot(p, OUT, name, 'warn');
  await tab(p, '明细');
  await p.waitForSelector('[data-testid="sum-budget"] .bl-t');
  m.ledgerWarn = await checkLedgerLine(p, name, '注意');
  await shot(p, OUT, name, 'ledger-warn');

  // 超支
  await tab(p, '预算');
  await setVia(p, true, '3000');
  await saveSheet(p);
  await dismissToast(p);
  m.over = await checkPage(p, name, '超支');
  await shot(p, OUT, name, 'over');
  await tab(p, '明细');
  await p.waitForSelector('[data-testid="sum-budget"] .bl-t');
  m.ledgerOver = await checkLedgerLine(p, name, '超支');
  await shot(p, OUT, name, 'ledger-over');

  // 历史月：没设过 → 空状态无按钮
  await tab(p, '预算');
  await p.getByRole('button', { name: '上个月' }).click();
  await p.waitForSelector('[data-testid="empty"]');
  await shot(p, OUT, name, 'history-empty');
  check(name, '10 月未设预算：没有设置按钮', (await p.getByTestId('budget-set').count()) === 0);
  const ro = await singleLine(p, '.bd-ro');
  check(name, '只读小标单行', allOk(ro), ro);
  await p.context().close();

  // ===== 12 月 3 日：11 月起的预算沿用到 12 月；11 月只读 =====
  const q = await open(browser, dev, PORT, '2026-12-03T12:40:00+08:00');
  await seedBudgets(q, [['2026-11', 500_000]]);
  await tab(q, '预算');
  await q.waitForSelector('[data-testid="budget-total"]');
  m.dec = await checkPage(q, name, '12 月（沿用）');
  m.dec.today = await q.getByTestId('budget-today').innerText();
  m.dec.daily = await q.getByTestId('budget-daily').innerText();
  const tick = await q.evaluate(() => { const t = document.querySelector('.pbar .tick').getBoundingClientRect(); const l = document.querySelector('.bd-today').getBoundingClientRect(); return { tick: Math.round(t.left), label: [Math.round(l.left), Math.round(l.right)] }; });
  check(name, '12 月 刻度文字在刻度下方', tick.tick >= tick.label[0] && tick.tick <= tick.label[1], tick);
  await shot(q, OUT, name, 'dec-current');
  await q.getByRole('button', { name: '上个月' }).click();
  await q.waitForSelector('[data-testid="budget-readonly"]');
  m.history = await checkPage(q, name, '11 月只读', { edit: false, hero: false, today: false });
  check(name, '11 月只读：没有编辑、没有刻度', (await q.getByTestId('budget-edit').count()) === 0 && (await q.locator('.pbar .tick').count()) === 0);
  await hit(name, '11 月只读 下个月', q.getByRole('button', { name: '下个月' }));
  await shot(q, OUT, name, 'history-readonly');
  await q.context().close();

  // ===== 带「新版本提示条」=====
  swuDir = join(SWU, 'e2e-v1');
  const r = await open(browser, dev, SWU_PORT);
  await seedBudgets(r, [['2026-11', 500_000]]);
  await r.evaluate(() => navigator.serviceWorker.ready);
  await r.reload();
  await r.waitForSelector('h1');
  await r.waitForTimeout(1500);
  swuDir = join(SWU, 'e2e-v2');
  await foreground(r);
  await r.waitForTimeout(2500);
  await r.getByTestId('update-banner').waitFor({ timeout: 8000 });
  await tab(r, '预算');
  await r.waitForSelector('[data-testid="budget-total"]');
  await r.waitForTimeout(700);
  const bn = await box(r.getByTestId('update-banner'));
  const h1 = await box(r.locator('#budget-title'));
  check(name, '带提示条：提示条在最上，标题在它下面', bn.b <= h1.t + 0.5, { banner: bn, h1 });
  m.banner = await checkPage(r, name, '带提示条');
  await hit(name, '带提示条 立即更新', r.getByTestId('update-now'));
  await shot(r, OUT, name, 'banner');
  await r.getByTestId('budget-edit').click();
  await r.getByTestId('budget-sheet').waitFor();
  await r.waitForTimeout(900);
  const collapsed = await r.evaluate(() => !document.querySelector('.app').classList.contains('upd-on'));
  check(name, '带提示条：打开预算面板时提示条收起', collapsed);
  await hit(name, '带提示条 面板取消', r.getByTestId('budget-sheet').getByRole('button', { name: '取消' }));
  await shot(r, OUT, name, 'banner-sheet');
  await r.getByTestId('budget-sheet').getByRole('button', { name: '取消' }).click();
  await r.getByTestId('budget-sheet').waitFor({ state: 'detached' });
  await r.waitForTimeout(900);
  check(name, '带提示条：关面板后提示条回来', await r.evaluate(() => document.querySelector('.app').classList.contains('upd-on')));
  await tab(r, '明细');
  await r.waitForSelector('[data-testid="sum-budget"]');
  m.bannerLedger = await checkLedgerLine(r, name, '带提示条');
  await shot(r, OUT, name, 'banner-ledger');
  await r.context().close();
}
await browser.close();
distSrv.close();
swuSrv.close();
writeFileSync(`${OUT}/metrics.json`, JSON.stringify(metrics, null, 1));
process.exit(done() ? 1 : 0);

// 构建两份「已部署的新旧版」（只版本号不同，其余是当前源码）：
//   cd app && for v in 1 2; do JIZHANG_VERSION=e2e-v$v npx vite build --outDir /tmp/jz-budget-swu/e2e-v$v --emptyOutDir --logLevel error \
//     && echo '{"version":"e2e-v'$v'","git":"e2e-v'$v'","dirty":false}' > /tmp/jz-budget-swu/e2e-v$v/version.json; done
