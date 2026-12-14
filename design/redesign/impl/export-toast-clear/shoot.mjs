// 导出页分享被拒后，「重试分享」是否被 toast / Dock / 提示条挡住。
// 用法：node shoot.mjs <port> <outdir>
//   outdir 建议 before / after；可选环境 JZ_SWU_DIR + 参数 banner 测带提示条。
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import os from 'node:os';
import {
  DEVICES,
  launch,
  runner,
  sampledHit,
  shot,
  tab,
  demo,
} from '../shoot-lib.mjs';

const port = Number(process.argv[2] || 4688);
const outName = process.argv[3] || 'after';
const wantBanner = process.argv.includes('banner');
const OUT = new URL('./', import.meta.url).pathname;
const dest = join(OUT, outName);
const { check, done } = runner(dest);

const ROOT = process.env.JZ_SWU_DIR ?? join(os.tmpdir(), 'jizhang-sw-update-e2e');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

let dir = '';
let srv = null;
if (wantBanner) {
  dir = join(ROOT, 'e2e-v1');
  srv = createServer((req, res) => {
    let f = normalize(join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!f.startsWith(dir)) {
      res.writeHead(403).end();
      return;
    }
    if (statSync(f, { throwIfNoEntry: false })?.isDirectory()) f = join(f, 'index.html');
    if (!existsSync(f)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' });
    createReadStream(f).pipe(res);
  });
  await new Promise((r) => srv.listen(port, '127.0.0.1', r));
}

const foreground = (p) =>
  p.evaluate(() => {
    const set = (v) => Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
    set('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    set('visible');
    document.dispatchEvent(new Event('visibilitychange'));
  });

const shareInit = () => {
  const w = window;
  w.__n = 0;
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: async () => {
      if (w.__n++ === 0) throw new DOMException('模拟', 'NotAllowedError');
    },
  });
};

async function openPage(browser, dev) {
  const [, w, h, st, sb] = dev;
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });
  if (wantBanner) dir = join(ROOT, 'e2e-v1');
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date('2026-11-30T12:40:00+08:00'));
  await p.addInitScript(
    ([t, b]) => {
      const ap = () => {
        const r = document.documentElement;
        if (!r) return false;
        r.style.setProperty('--safe-t', t + 'px');
        r.style.setProperty('--safe-b', b + 'px');
        return true;
      };
      if (!ap()) new MutationObserver((_, o) => ap() && o.disconnect()).observe(document, { childList: true });
    },
    [st, sb],
  );
  await p.addInitScript(shareInit);
  await p.goto(`http://127.0.0.1:${port}/`);
  await p.waitForSelector('h1');
  if (wantBanner) {
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.reload();
    await p.waitForSelector('h1');
    await p.waitForTimeout(1500);
    dir = join(ROOT, 'e2e-v2');
    await foreground(p);
    await p.getByTestId('update-banner').waitFor({ timeout: 8000 });
  }
  await tab(p, '我的');
  await p.getByTestId('import-json').setInputFiles({ name: 'demo.json', mimeType: 'application/json', buffer: demo });
  await p.getByTestId('toast').waitFor();
  await p.reload();
  await p.waitForSelector('h1');
  if (wantBanner) await p.getByTestId('update-banner').waitFor({ timeout: 8000 });
  return p;
}

/** 44×44 中心方块 + 按钮整面的 elementFromPoint 命中比例；以及与 toast / Dock / 提示条的重叠。 */
const geometry = (loc) =>
  loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const toast = document.querySelector('[data-testid=toast]')?.getBoundingClientRect() ?? null;
    const dock = document.querySelector('.dock')?.getBoundingClientRect() ?? null;
    const banner = document.querySelector('[data-testid=update-banner]')?.getBoundingClientRect() ?? null;
    const overlap = (a, b) => {
      if (!b) return 0;
      const x = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
      const y = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      return x * y;
    };
    const sample = (left, top, w, h, step = 2) => {
      let hit = 0,
        total = 0;
      for (let x = left + step / 2; x < left + w; x += step) {
        for (let y = top + step / 2; y < top + h; y += step) {
          total++;
          const t = x < 0 || y < 0 || x >= innerWidth || y >= innerHeight ? null : document.elementFromPoint(x, y);
          if (t && (t === el || el.contains(t))) hit++;
        }
      }
      return { hit, total, ratio: total ? Math.round((hit / total) * 1000) / 10 : 0 };
    };
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const box44 = sample(cx - 22, cy - 22, 44, 44);
    const full = sample(r.left, r.top, r.width, r.height);
    const area = r.width * r.height;
    return {
      w: Math.round(r.width * 10) / 10,
      h: Math.round(r.height * 10) / 10,
      top: Math.round(r.top * 10) / 10,
      bottom: Math.round(r.bottom * 10) / 10,
      toastTop: toast ? Math.round(toast.top * 10) / 10 : null,
      toastOverlapPct: toast && area ? Math.round((overlap(r, toast) / area) * 1000) / 10 : 0,
      dockOverlapPct: dock && area ? Math.round((overlap(r, dock) / area) * 1000) / 10 : 0,
      bannerOverlapPct: banner && banner.height > 1 && area ? Math.round((overlap(r, banner) / area) * 1000) / 10 : 0,
      bannerVisible: !!(banner && banner.height > 1 && banner.bottom > 0 && banner.top < innerHeight),
      box44,
      full,
      pad: getComputedStyle(document.querySelector('.xpg-body')).paddingBottom,
      toastClear: getComputedStyle(document.documentElement).getPropertyValue('--toast-clear').trim(),
      bodyScroll: {
        top: document.querySelector('.xpg-body').scrollTop,
        max: document.querySelector('.xpg-body').scrollHeight - document.querySelector('.xpg-body').clientHeight,
      },
    };
  });

async function goExportRetry(p) {
  await tab(p, '我的');
  await p.getByRole('button', { name: '全部导出' }).click();
  await p.getByRole('heading', { level: 1, name: '导出' }).waitFor();
  await p.getByTestId('export-json').check();
  await p.getByTestId('export-generate').click();
  await p.getByTestId('export-status').filter({ hasText: '文件已生成' }).waitFor({ timeout: 15_000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByTestId('export-share').click()]);
  await dl.path().catch(() => {});
  await p.getByTestId('toast').waitFor();
  await p.getByTestId('export-retry').waitFor();
  await p.waitForTimeout(300);
}

const browser = await launch();
const tag = wantBanner ? 'banner' : 'nobanner';
for (const dev of DEVICES) {
  const D = dev[0];
  const p = await openPage(browser, dev);
  await goExportRetry(p);
  await shot(p, dest, D, `${tag}-retry-toast`);
  const g = await geometry(p.getByTestId('export-retry'));
  const hit = await sampledHit(p.getByTestId('export-retry'));
  const clickable = hit.w >= 43.5 && hit.h >= 43.5 && !hit.covered && g.box44.ratio === 100 && g.toastOverlapPct === 0 && g.dockOverlapPct === 0 && g.bannerOverlapPct === 0;
  check(D, `${tag}：分享被拒后「重试分享 JSON」≥44×44 可点，不被 toast / Dock / 提示条挡住`, clickable, { g, hit });
  await p.context().close();
}
await browser.close();
if (srv) srv.close();
process.exit(done() ? 1 : 0);
