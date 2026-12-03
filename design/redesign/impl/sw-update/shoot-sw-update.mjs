// fix/sw-update 三机型自查：更新提示条、「我的 → 关于」。合成数据（tests/fixtures/demo.json）。
// 用法：先 `E2E_PORT=<端口> npx playwright test --project=sw-update-build`（在 /tmp/jizhang-sw-update-e2e 构建 e2e-v1 / e2e-v2），
//       再 node design/redesign/impl/sw-update/shoot-sw-update.mjs
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import os from 'node:os';
import { DEVICES, launch, open, runner, sampledHit, scrollBottom, shot, tab, lastClearOfDock } from '../shoot-lib.mjs';

const ROOT = process.env.JZ_SWU_DIR ?? join(os.tmpdir(), 'jizhang-sw-update-e2e');
const OUT = new URL('./', import.meta.url).pathname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
let dir = join(ROOT, 'e2e-v1');
const srv = createServer((req, res) => {
  let f = normalize(join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  try { if (statSync(f).isDirectory()) f = join(f, 'index.html'); statSync(f); } catch { f = join(dir, 'index.html'); }
  const nc = /(sw\.js|index\.html|version\.json|manifest\.webmanifest)$/.test(f);
  res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': nc ? 'no-cache' : 'public, max-age=31536000, immutable' });
  createReadStream(f).pipe(res);
});
await new Promise((r) => srv.listen(4642, '127.0.0.1', r));

const { check, done } = runner(OUT);
const browser = await launch();
const foreground = (p) =>
  p.evaluate(() => {
    const set = (v) => Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
    set('hidden'); document.dispatchEvent(new Event('visibilitychange')); set('visible'); document.dispatchEvent(new Event('visibilitychange'));
  });
const rect = (p, sel) => p.evaluate((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }, sel);
const overlap = (a, b) => !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

for (const dev of DEVICES) {
  const name = dev[0];
  dir = join(ROOT, 'e2e-v1');
  const p = await open(browser, dev, 4642);
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload();
  await p.waitForSelector('h1');
  await p.waitForTimeout(1500);
  dir = join(ROOT, 'e2e-v2'); // 部署新版
  await foreground(p);
  await p.waitForTimeout(2500);
  if (process.env.DBG) console.log(await p.evaluate(async () => { try { const r = await navigator.serviceWorker.getRegistration(); await r.update(); return 'update ok ' + !!r.waiting + !!r.installing; } catch (e) { return 'update err ' + e; } }), await fetch('http://127.0.0.1:4642/version.json').then((r) => r.text()));
  if (process.env.DBG) console.log(await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { w: !!r?.waiting, i: !!r?.installing, a: !!r?.active, c: !!navigator.serviceWorker.controller, v: document.querySelector('meta[name=app-version]').content }; }));
  await p.getByTestId('update-banner').waitFor({ timeout: 5000 });
  await shot(p, OUT, name, '1-banner-ledger');
  for (const id of ['update-now', 'update-later']) {
    const h = await sampledHit(p.getByTestId(id));
    check(name, `${id} 实际点击区 ≥44×44`, h.w >= 44 && h.h >= 44, h);
  }
  const bn = await rect(p, '[data-testid=update-banner]');
  const dock = await rect(p, '.dock');
  check(name, '提示条在 Dock 之上、不重叠', bn.bottom < dock.top && !overlap(bn, dock), { bn, dock });
  const one = await p.evaluate(() => { const t = document.querySelector('.upd-text'); return t.getBoundingClientRect().height; });
  check(name, '提示文字行数', true, { textHeight: Math.round(one), note: one > 24 ? '两行' : '单行' });

  // 我的页 + toast 同时出现：互不遮挡
  await tab(p, '我的');
  await p.waitForTimeout(500);
  await p.locator('[data-testid=app-version]').focus();
  await p.keyboard.press('Enter');
  await p.getByTestId('toast').waitFor();
  await shot(p, OUT, name, '2-banner-me-toast');
  const tt = await rect(p, '[data-testid=toast]');
  const bn2 = await rect(p, '[data-testid=update-banner]');
  check(name, '提示条与 toast 不重叠', !overlap(tt, bn2), { tt, bn2 });
  const h2 = await sampledHit(p.getByTestId('update-now'));
  check(name, 'toast 在时 update-now 仍点得到', h2.w >= 44 && h2.h >= 44, h2);
  await p.waitForTimeout(2600);

  // 「关于」：滚到底
  await p.getByTestId('update-later').click();
  await scrollBottom(p);
  await p.waitForTimeout(300);
  await shot(p, OUT, name, '3-about');
  for (const id of ['check-update']) {
    const h = await sampledHit(p.getByTestId(id));
    check(name, `${id} 实际点击区 ≥44×44（滚到底）`, h.w >= 44 && h.h >= 44, h);
  }
  const rem = await p.getByTestId('about-remote').textContent();
  check(name, '线上版本取到 /version.json', rem === 'e2e-v2', { rem, cur: await p.getByTestId('about-current').textContent() });
  await p.getByTestId('check-update').click();
  await p.getByTestId('update-status').filter({ hasText: '发现新版本' }).waitFor({ timeout: 8000 });
  await scrollBottom(p);
  await p.waitForTimeout(400);
  await shot(p, OUT, name, '4-about-ready');
  for (const id of ['check-update', 'update-apply']) {
    const h = await sampledHit(p.getByTestId(id));
    check(name, `${id} 实际点击区 ≥44×44（发现新版本后）`, h.w >= 44 && h.h >= 44, h);
  }
  const last = await lastClearOfDock(p, '.scroll > *:last-child');
  check(name, '滚到底：最后一行（版本行）在 Dock 上方且点得到', last.clear && last.hit, last);
  const ver = await lastClearOfDock(p, '[data-testid=app-version]');
  check(name, '滚到底：app-version 在 Dock 上方', ver.clear && ver.hit, ver);
  await p.context().close();
}
await browser.close();
srv.close();
process.exit(done() ? 1 : 0);
