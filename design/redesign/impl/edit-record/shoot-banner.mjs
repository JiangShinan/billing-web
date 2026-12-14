// feat/edit-record（rebase 到 e4e3958 后）：带「有新版本」提示条时打开改一笔的自查。
// 用法：JZ_SWU_DIR=<含 e2e-v1 / e2e-v2 的目录> node shoot-banner.mjs <端口>   输出 banner/ 下截图和 geometry-report.json
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import os from 'node:os';
import { DEVICES, demo, launch, runner, sampledHit, shot, singleLine } from '../shoot-lib.mjs';

const port = Number(process.argv[2] || 4195);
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
const settle = (p) => p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished)).then(() => 0));
const bannerH = (p) => p.evaluate(() => { const b = document.querySelector('[data-testid="update-banner"]'); if (!b) return 0; const r = b.getBoundingClientRect(); return r.bottom > 0 && getComputedStyle(b).visibility !== 'hidden' ? Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) : 0; });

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
  await p.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '我的' }).click();
  await p.getByTestId('import-json').setInputFiles({ name: 'demo.json', mimeType: 'application/json', buffer: demo });
  await p.getByTestId('toast').waitFor();
  await p.reload();
  await p.waitForSelector('h1');
  await p.getByTestId('update-banner').waitFor({ timeout: 8000 });
  await p.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '明细' }).click();
  await settle(p);
  const before = await bannerH(p);
  const row = p.getByTestId('tx-row').first();
  await row.click();
  await p.getByRole('button', { name: '编辑这笔' }).click();
  const sheet = p.getByRole('dialog', { name: '修改记录' });
  await sheet.waitFor();
  await p.waitForTimeout(600);
  await settle(p);
  const during = await bannerH(p);
  const geo = await p.evaluate(() => {
    const s = document.querySelector('[role="dialog"]').getBoundingClientRect();
    const d = document.querySelector('.tab .dock')?.getBoundingClientRect();
    return { sheetTop: s.top, sheetBottom: s.bottom, vh: innerHeight, scrolls: document.querySelector('[role="dialog"]').scrollHeight > document.querySelector('[role="dialog"]').clientHeight + 1, dockTop: d?.top };
  });
  check(D, '带提示条·打开改一笔：提示条让路（面板打开时高度 0），面板在屏内、不需滚动', before > 1 && during === 0 && geo.sheetTop >= 0 && geo.sheetBottom <= geo.vh + 0.5 && !geo.scrolls, { before, during, geo });
  const hits = {};
  const targets = [['取消', sheet.getByRole('button', { name: '取消' })], ['保存', sheet.locator('[data-key="done"]')], ['支出', sheet.locator('.edit-row').getByRole('button', { name: '支出' })], ['收入', sheet.locator('.edit-row').getByRole('button', { name: '收入' })], ['键 0', p.locator('[data-key="0"]')], ['键 back', p.locator('[data-key="back"]')]];
  for (const [n, loc] of targets) {
    const hh = await sampledHit(loc);
    hits[n] = hh;
    check(D, '带提示条·改一笔 点击区 ≥44×44：' + n + '（' + hh.w + '×' + hh.h + '）', !hh.covered && Math.round(hh.w) >= 44 && Math.round(hh.h) >= 44, hh);
  }
  const sl = await singleLine(p, '[role="dialog"] .edit-title, [role="dialog"] .edit-row button, [role="dialog"] .amt .lbl');
  check(D, '带提示条·改一笔 不折行', sl.length > 0 && sl.every((x) => x.ok), sl);
  await shot(p, out, D, 'banner-edit');
  await sheet.getByRole('button', { name: '取消' }).click();
  await p.waitForTimeout(800);
  await settle(p);
  const after = await bannerH(p);
  check(D, '带提示条·关掉改一笔后提示条回来', after > 1, { after });
  await ctx.close();
}
await browser.close();
srv.close();
process.exit(done() ? 1 : 0);
