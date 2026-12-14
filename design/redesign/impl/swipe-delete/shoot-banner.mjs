// feat/swipe-delete：带「有新版本」提示条时的自查（明细 + 下钻）× 三机型。
// 用法：JZ_SWU_DIR=<含 e2e-v1 / e2e-v2 的目录> node shoot-banner.mjs <端口>   输出 banner/ 下截图和 geometry-report.json
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import os from 'node:os';
import { DEVICES, demo, launch, runner, sampledHit, shot, tab } from '../shoot-lib.mjs';
import { extra, settle, swipe, swipeDel, toastGeo } from './lib.mjs';

const port = Number(process.argv[2] || 4197);
const out = new URL('./banner/', import.meta.url).pathname;
const { check, done } = runner(out);
const ROOT = process.env.JZ_SWU_DIR ?? join(os.tmpdir(), 'jizhang-sw-update-e2e');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
let dir = join(ROOT, 'e2e-v1');
const srv = createServer((req, res) => {
  let f = normalize(join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!f.startsWith(dir)) return void res.writeHead(403).end();
  if (statSync(f, { throwIfNoEntry: false })?.isDirectory()) f = join(f, 'index.html');
  if (!existsSync(f)) return void res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' });
  createReadStream(f).pipe(res);
});
await new Promise((r) => srv.listen(port, '127.0.0.1', r));
const foreground = (p) => p.evaluate(() => {
  const set = (v) => Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
  set('hidden'); document.dispatchEvent(new Event('visibilitychange')); set('visible'); document.dispatchEvent(new Event('visibilitychange'));
});
const bannerH = (p) => p.evaluate(() => { const b = document.querySelector('[data-testid="update-banner"]'); if (!b) return 0; const r = b.getBoundingClientRect(); return r.bottom > 0 && getComputedStyle(b).visibility !== 'hidden' ? Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) : 0; });
const ok44 = (h) => !h.covered && Math.round(h.w) >= 44 && Math.round(h.h) >= 44;

async function run(p, D, where) {
  const rows = p.getByTestId('tx-row');
  await rows.first().waitFor();
  await settle(p);
  const tag = where === '明细' ? 'ledger' : 'drill';
  const r = rows.first();
  const bh0 = await bannerH(p);
  // 左滑停驻：「删除」不被提示条 / Dock 盖住（第一行紧贴提示条下方，最容易被盖）
  await swipe(p, r, -80);
  const del = swipeDel(r);
  const hit = await sampledHit(del);
  const bnBottom = await p.evaluate(() => document.querySelector('[data-testid="update-banner"]')?.getBoundingClientRect().bottom ?? 0);
  const delTop = await del.evaluate((el) => el.getBoundingClientRect().top);
  check(D, '带提示条·' + where + '：第一行左滑「删除」热区 ' + hit.w + '×' + hit.h + '，在提示条下方', bh0 > 1 && ok44(hit) && delTop >= bnBottom - 0.5, { bh0, hit, delTop, bnBottom });
  await shot(p, out, D, tag + '-1-swipe-open');
  const n0 = await rows.count();
  await del.click();
  await p.getByTestId('toast').waitFor();
  await settle(p);
  const tg = await toastGeo(p);
  const undo = p.getByTestId('toast').getByRole('button', { name: '撤销' });
  const uh = await sampledHit(undo);
  check(D, '带提示条·' + where + '：撤销 toast 在 Dock 上方、不压提示条，「撤销」热区 ' + uh.w + '×' + uh.h, tg.clearDock && tg.clearBanner && !!tg.banner && ok44(uh), { tg, uh });
  await shot(p, out, D, tag + '-2-undo-toast');
  await undo.click();
  await p.waitForFunction((n) => document.querySelectorAll('[data-testid="tx-row"]').length === n, n0);
  await settle(p);
  // 点行 → 改一笔：提示条让路；关掉回来
  await rows.first().click();
  const sheet = p.getByRole('dialog', { name: '修改记录' });
  await sheet.waitFor();
  await p.waitForTimeout(600);
  await settle(p);
  const during = await bannerH(p);
  const cancel = await sampledHit(sheet.getByRole('button', { name: '取消' }));
  check(D, '带提示条·' + where + '：点行打开改一笔，提示条让路（' + during + 'px），「取消」热区 ' + cancel.w + '×' + cancel.h, during === 0 && ok44(cancel), { during, cancel });
  await shot(p, out, D, tag + '-3-tap-edit');
  await sheet.getByRole('button', { name: '取消' }).click();
  await p.waitForTimeout(800);
  await settle(p);
  const after = await bannerH(p);
  check(D, '带提示条·' + where + '：关掉改一笔后提示条回来', after > 1, { after });
}

const browser = await launch();
for (const dev of DEVICES) {
  const [D, w, h, st, sb] = dev;
  dir = join(ROOT, 'e2e-v1');
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date('2026-11-30T12:40:00+08:00'));
  await p.addInitScript(([t, b]) => {
    const ap = () => { const r = document.documentElement; if (!r) return false; r.style.setProperty('--safe-t', t + 'px'); r.style.setProperty('--safe-b', b + 'px'); return true; };
    if (!ap()) new MutationObserver((_, o) => ap() && o.disconnect()).observe(document, { childList: true });
  }, [st, sb]);
  await p.goto('http://127.0.0.1:' + port + '/');
  await p.waitForSelector('h1');
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload();
  await p.waitForSelector('h1');
  await p.waitForTimeout(1500);
  dir = join(ROOT, 'e2e-v2');
  await foreground(p);
  await p.getByTestId('update-banner').waitFor({ timeout: 8000 });
  await tab(p, '我的');
  await p.getByTestId('import-json').setInputFiles({ name: 'demo.json', mimeType: 'application/json', buffer: demo });
  await p.getByTestId('toast').waitFor();
  await p.getByTestId('import-json').setInputFiles({ name: 'extra.json', mimeType: 'application/json', buffer: extra() });
  await p.getByTestId('toast').filter({ hasText: '已恢复' }).last().waitFor();
  await p.reload();
  await p.waitForSelector('h1');
  await p.getByTestId('update-banner').waitFor({ timeout: 8000 });
  await tab(p, '明细');
  await run(p, D, '明细');
  await tab(p, '统计');
  await p.getByTestId('rank-row').first().click();
  await p.getByTestId('drill-page').waitFor();
  await run(p, D, '下钻');
  await ctx.close();
}
await browser.close();
srv.close();
process.exit(done() ? 1 : 0);
