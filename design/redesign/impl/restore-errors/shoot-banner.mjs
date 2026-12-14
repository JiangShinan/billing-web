// fix/restore-errors：带「有新版本」提示条时（sw-update 的 e2e-v1 → e2e-v2 原地更新）的自查。
// 用法：JZ_SWU_DIR=<含 e2e-v1 / e2e-v2 的目录> node shoot-banner.mjs <端口>   输出 banner-*.png、banner-report.json
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import os from 'node:os';
import { DEVICES, launch, runner, sampledHit, shot, tab } from '../shoot-lib.mjs';

const port = Number(process.argv[2] || 4194);
const out = new URL('.', import.meta.url).pathname;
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

const T0 = Date.parse('2026-11-30T12:40:00+08:00');
const MAX = 999_999_999;
const mk = (i, cat, cents, iso, note, type = 'expense') => {
  const t = Date.parse(iso + '+08:00');
  return { id: `01FIXRE${String(i).padStart(19, '0')}`, type, amount_cents: cents, category_id: cat, occurred_at: t, note, channel: 'wechat', exclude_from_stats: 0, source: 'manual', external_id: null, counterparty: null, raw_channel: null, refund_of: null, import_batch_id: null, raw: null, created_at: t, updated_at: t, deleted_at: null, device_id: 'DEMO' };
};
const extra = () => Buffer.from(JSON.stringify({ app: 'jizhang', schema: 2, exported_at: T0, device_id: 'DEMO', transactions: [mk(1, 'cat_exp_food', MAX, '2026-11-30T12:00:00', '示例·上限支出'), mk(2, 'cat_inc_salary', MAX, '2026-11-15T10:00:00', '示例·上限收入', 'income')], categories: [] }));
const demo = (await import('../shoot-lib.mjs')).demo;
const foreground = (p) => p.evaluate(() => {
  const set = (v) => Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
  set('hidden'); document.dispatchEvent(new Event('visibilitychange')); set('visible'); document.dispatchEvent(new Event('visibilitychange'));
});
const settle = (p) => p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished)).then(() => 0));
const rect = (sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r && { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height }; };
const inter = (a, b) => !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const browser = await launch();
const report = {};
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
  await p.reload();
  await p.waitForSelector('h1');
  await p.getByTestId('update-banner').waitFor({ timeout: 8000 });
  await settle(p);
  const R = (report[D] = {});

  // 1. 提示条在 + 恢复成功 toast：不压 Dock / 「记」/ 提示条
  await tab(p, '我的');
  await p.evaluate(() => { document.querySelector('main.scroll').scrollTop = 0; });
  await p.getByTestId('import-json').setInputFiles({ name: 'extra.json', mimeType: 'application/json', buffer: extra() });
  await p.getByTestId('toast').waitFor();
  await settle(p);
  const g = await p.evaluate(([rs]) => {
    const rect = new Function('sel', 'return (' + rs + ')(sel)');
    const t = rect('[data-testid="toast"]'), dock = rect('.tab .dock'), fab = rect('[data-testid="fab"]'), bn = rect('[data-testid="update-banner"]'), anchor = rect('[data-testid="app-version"]');
    const hit = document.elementFromPoint(fab.left + fab.w / 2, fab.top + fab.h / 2);
    return { toast: t, dock, fab, banner: bn, anchorTop: anchor && anchor.top, vh: innerHeight, fabHit: hit?.closest('[data-testid="fab"]') ? 'fab' : String(hit?.className), toastBottomVar: getComputedStyle(document.documentElement).getPropertyValue('--toast-bottom').trim() };
  }, [String(rect)]);
  const ok1 = g.banner.h > 1 && g.toast.bottom <= g.dock.top + 0.5 && g.toast.bottom <= g.fab.top + 0.5 && g.toast.top >= g.banner.bottom && g.fabHit === 'fab';
  check(D, '带提示条·我的：toast 停在 Dock / 「记」上方，不压提示条', ok1, g);
  R.toast = g;
  await shot(p, out, D, 'banner-1-me-toast');
  await p.getByTestId('toast').waitFor({ state: 'hidden' }).catch(() => {});

  // 2. 恢复失败：错误条「知道了」≥44×44，且不被提示条 / Dock 遮挡
  await p.getByTestId('import-json').setInputFiles({ name: 'not-json.json', mimeType: 'application/json', buffer: Buffer.from('this is not json') });
  const bar = p.getByTestId('errbar');
  await bar.waitFor();
  await settle(p);
  const okBtn = bar.getByRole('button', { name: '知道了' });
  const hit = await sampledHit(okBtn);
  const geo = await p.evaluate(([rs]) => {
    const rect = new Function('sel', 'return (' + rs + ')(sel)');
    const b = [...document.querySelectorAll('[data-testid=errbar] button')].find((x) => x.textContent.includes('知道了')).getBoundingClientRect();
    const bn = rect('[data-testid="update-banner"]'), dock = rect('.tab .dock');
    const el = document.querySelector('[data-testid=errbar]');
    const txt = el.querySelector('span, p, div') ?? el;
    return { btn: { top: b.top, bottom: b.bottom, left: b.left, right: b.right, w: b.width, h: b.height }, banner: bn, dock, text: el.textContent.trim().slice(0, 60), errbar: rect('[data-testid=errbar]') };
  }, [String(rect)]);
  const ok2 = hit.w >= 43.5 && hit.h >= 43.5 && !hit.covered && !inter(geo.btn, geo.banner) && !inter(geo.btn, geo.dock);
  check(D, '带提示条·恢复失败：「知道了」≥44×44，不被提示条 / Dock 遮挡（中文原因在条里）', ok2 && /请重新选择文件/.test(geo.text), { hit, geo });
  R.errbar = { hit, geo };
  await shot(p, out, D, 'banner-2-errbar');
  await okBtn.click();

  // 3. 带提示条·统计页「5/30 天」
  await p.getByTestId('import-json').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
  await p.getByTestId('errbar').waitFor();
  await p.getByTestId('errbar').getByRole('button', { name: '知道了' }).click();
  await tab(p, '统计');
  await p.locator('.st-ov-f .days').waitFor();
  await p.locator('.st-ov-f').scrollIntoViewIfNeeded();
  await settle(p);
  const days = await p.evaluate(() => {
    const d = document.querySelector('.st-ov-f .days');
    const range = document.createRange(); range.selectNodeContents(d);
    const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
    return { text: d.textContent.trim(), lines };
  });
  check(D, '带提示条·统计：「5/30 天」单行', days.lines === 1 && /\d+\/\d+ 天/.test(days.text), days);
  R.days = days;
  await shot(p, out, D, 'banner-3-donut-footer');
  await ctx.close();
}
await browser.close();
srv.close();
writeFileSync(out + 'banner-report.json', JSON.stringify(report, null, 1));
process.exit(done() ? 1 : 0);
