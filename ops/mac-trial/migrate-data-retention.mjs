#!/usr/bin/env node
// Mac 试用版「旧扁平包 → 新包」数据保留实测的浏览器部分。
// 由 migrate-data-retention.sh 调用。不要把 userDataDir / 报告提交进仓库。
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const pnpmDir = '/workspace/jizhang/app/node_modules/.pnpm';
const pwName = readdirSync(pnpmDir).find((n) => n.startsWith('playwright@') && !n.startsWith('playwright-core'));
if (!pwName) throw new Error('找不到 app/node_modules/.pnpm/playwright@*');
const pwRoot = join(pnpmDir, pwName, 'node_modules/playwright');
const require = createRequire(join(pwRoot, 'package.json'));
const { chromium, webkit } = require(pwRoot);

const args = process.argv.slice(2);
const opt = {};
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a.startsWith('--')) {
    const key = a.slice(2);
    opt[key] = args[i + 1] ?? '1';
    i++;
  }
}

const phase = opt.phase;
const browserName = opt.browser;
const dir = opt.dir;
const url = opt.url;
const expectedVersion = opt.version || '';
const oldAsset = opt['old-asset'] || 'index-D1CswPNW.js';
const newAsset = opt['new-asset'] || 'index-CbAIXlsA.js';
const markerCents = 3500;

if (!phase || !browserName || !dir || !url) {
  console.error('usage: migrate-data-retention.mjs --phase seed|verify|origin --browser webkit|chromium --dir DIR --url URL [--version VER]');
  process.exit(2);
}

mkdirSync(dir, { recursive: true });

function launch() {
  const common = {
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    viewport: { width: 390, height: 844 },
    headless: true,
  };
  if (browserName === 'webkit') return webkit.launchPersistentContext(dir, common);
  if (browserName === 'chromium') {
    return chromium.launchPersistentContext(dir, { ...common, channel: 'chrome' });
  }
  throw new Error(`unknown browser ${browserName}`);
}

async function waitApp(page) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.getByTestId('fab').waitFor({ timeout: 20_000 });
}

async function idbSnapshot(page) {
  return page.evaluate(() => {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('jizhang');
      req.onerror = () => reject(req.error || new Error('idb open failed'));
      req.onsuccess = () => {
        const db = req.result;
        const version = db.version;
        const names = [...db.objectStoreNames];
        if (!names.includes('transactions')) {
          db.close();
          resolve({ version, names, count: 0, rows: [] });
          return;
        }
        const tx = db.transaction('transactions', 'readonly');
        const getAll = tx.objectStore('transactions').getAll();
        getAll.onerror = () => {
          db.close();
          reject(getAll.error);
        };
        getAll.onsuccess = () => {
          const rows = (getAll.result || []).map((r) => ({
            id: r.id,
            amount_cents: r.amount_cents,
            category_id: r.category_id,
          }));
          db.close();
          resolve({ version, names, count: rows.length, rows });
        };
      };
    });
  });
}

async function metaVersion(page) {
  return page.evaluate(() => document.querySelector('meta[name="app-version"]')?.getAttribute("content") || null);
}

async function meVersionText(page) {
  await page.getByRole('button', { name: '我的' }).click();
  const about = page.locator('h2.sec', { hasText: '关于' });
  await about.waitFor({ timeout: 10_000 });
  const text = await page.locator('.kv').filter({ hasText: '版本' }).innerText();
  await page.getByRole('button', { name: '明细' }).click();
  await page.getByTestId('fab').waitFor({ timeout: 10_000 });
  return text;
}

async function cachedHas(page, substring) {
  return page.evaluate(async (part) => {
    const names = await caches.keys();
    for (const n of names) {
      const c = await caches.open(n);
      const reqs = await c.keys();
      if (reqs.some((r) => r.url.includes(part))) return true;
    }
    return false;
  }, substring);
}

async function safeReload(page) {
  try {
    await page.reload({ waitUntil: "domcontentloaded", timeout: 15_000 });
  } catch {
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
    } catch {
      await page.waitForLoadState("domcontentloaded").catch(() => {});
    }
  }
  await page.getByTestId("fab").waitFor({ timeout: 20_000 }).catch(() => {});
}

async function activateNewSw(page) {
  // registerType=prompt：可能出现「有新版本 · 刷新」。
  // Playwright WebKit 的持久化 context 在关掉最后一个 page 后再 newPage 会崩，所以只用等待 + 点击 + reload。
  const clickPrompt = async () => {
    const toast = page.getByTestId("toast").filter({ hasText: "有新版本" });
    if (await toast.isVisible().catch(() => false)) {
      const refresh = page.getByRole("button", { name: "刷新" });
      if (await refresh.isVisible().catch(() => false)) {
        await refresh.click();
        await page.getByTestId("fab").waitFor({ timeout: 20_000 });
        return true;
      }
    }
    return false;
  };

  if (await clickPrompt()) return "clicked-prompt";

  await page.waitForTimeout(2000);
  if (await clickPrompt()) return "clicked-prompt-after-wait";

  await safeReload(page);
  if ((await metaVersion(page)) === expectedVersion) return "reload-once";
  if (await clickPrompt()) return "clicked-prompt-after-reload";

  // 主动检查更新并让 waiting worker 接管（对应用户把 App 划掉再打开）。
  const skipped = await page.evaluate(async () => {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const r of regs) {
        try { await r.update(); } catch { /* ignore */ }
        if (r.waiting) {
          r.waiting.postMessage({ type: "SKIP_WAITING" });
          await new Promise((resolve) => setTimeout(resolve, 400));
          return "had-waiting";
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    return "no-waiting";
  });
  await safeReload(page);
  if ((await metaVersion(page)) === expectedVersion) return `skip-waiting-reload:${skipped}`;
  if (await clickPrompt()) return "clicked-prompt-after-skip-waiting";

  // 最后手段：注销 SW 并清 Cache Storage（不动 IndexedDB），再从网络拉新版。
  await page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
  });
  await safeReload(page);
  return `unregister-caches-reload:${skipped}`;
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const context = await launch();
let page = context.pages()[0] || (await context.newPage());
const report = { browser: browserName, phase, url };

try {
  if (phase === 'seed') {
    await waitApp(page);
    const before = await idbSnapshot(page);
    report.idbBefore = before;
    if (before.count === 0) {
      await page.getByTestId('fab').click();
      for (const ch of '35') {
        await page.locator(`[data-key="${ch}"]`).click();
      }
      await page.locator('.cat', { hasText: '餐饮' }).click();
      await page.getByTestId('tx-row').first().waitFor({ timeout: 10_000 });
      await page.getByTestId('tx-row').first().getByText('−35.00').waitFor({ timeout: 5_000 });
    }
    const after = await idbSnapshot(page);
    report.idbAfterSeed = after;
    report.uiHas35 = (await page.getByTestId('tx-row').filter({ hasText: '−35.00' }).count()) > 0;
    report.meta = await metaVersion(page);
    report.oldAssetCached = await cachedHas(page, oldAsset);
    report.dexieVersion = after.version;
    assert(after.count >= 1, `seed: IndexedDB 没有流水 count=${after.count}`);
    assert(
      after.rows.some((r) => r.amount_cents === markerCents),
      `seed: 没有 amount_cents=${markerCents} 的记录`,
    );
    assert(report.uiHas35, 'seed: 页面上没有 −35.00');
    console.log(JSON.stringify({ ok: true, ...report }));
  } else if (phase === 'verify') {
    await waitApp(page);
    let how = 'first-load';
    let meta = await metaVersion(page);
    if (meta !== expectedVersion) {
      how = await activateNewSw(page);
      meta = await metaVersion(page);
    }
    if (meta !== expectedVersion) {
      how = `${how}+goto-again`;
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await page.getByTestId("fab").waitFor({ timeout: 20_000 }).catch(() => {});
      meta = await metaVersion(page);
    }
    const idb = await idbSnapshot(page);
    report.swHow = how;
    report.meta = meta;
    report.meVersion = await meVersionText(page);
    report.idb = idb;
    report.uiHas35 = (await page.getByTestId('tx-row').filter({ hasText: '−35.00' }).count()) > 0;
    report.newAssetCached = await cachedHas(page, newAsset);
    report.oldAssetCached = await cachedHas(page, oldAsset);
    assert(meta === expectedVersion, `verify: meta app-version 是 ${meta}，期望 ${expectedVersion}`);
    assert(idb.count >= 1, `verify: 升级后 IndexedDB 没有流水 count=${idb.count}`);
    assert(
      idb.rows.some((r) => r.amount_cents === markerCents),
      'verify: 升级后找不到原先那笔 35 元',
    );
    assert(report.uiHas35, 'verify: 升级后页面上没有 −35.00');
    // Dexie 把 schema 版本映射到 IDB version（v1 → 10，v4 → 40）。旧包只有 v1 四张表。
    const newStores = ["category_rules", "import_batches", "budget_alerts", "outbox"];
    const missing = newStores.filter((n) => !idb.names.includes(n));
    assert(idb.version >= 20, `verify: IndexedDB 版本仍是 ${idb.version}，F1/v2+ 迁移后应 ≥20（v4 为 40）`);
    assert(missing.length === 0, `verify: 升级后缺少新表 ${missing.join(",")}，现有 ${idb.names.join(",")}`);
    console.log(JSON.stringify({ ok: true, ...report }));
  } else if (phase === 'origin') {
    await waitApp(page);
    const idb = await idbSnapshot(page);
    report.idb = idb;
    report.emptyVisible = await page.getByTestId('empty').isVisible().catch(() => false);
    report.rowCount = await page.getByTestId('tx-row').count();
    assert(idb.count === 0, `origin: 换端口后 IndexedDB 不是空的 count=${idb.count}（说明 origin 隔离失败或串库）`);
    assert(report.rowCount === 0, `origin: 换端口后页面仍有 ${report.rowCount} 条流水`);
    console.log(JSON.stringify({ ok: true, ...report }));
  } else {
    throw new Error(`unknown phase ${phase}`);
  }
} catch (err) {
  console.error(JSON.stringify({ ok: false, ...report, error: String(err && err.stack ? err.stack : err) }));
  await context.close().catch(() => {});
  process.exit(1);
}

await context.close();
process.exit(0);
