// QA 交包硬门槛：旧 M3（Jason Mac 上的 m3-mac 扁平包）→ 新试用包，原地升级不丢数据。合成数据。
// 做法：同一个浏览器配置目录（persistent context）+ 同一个 origin（127.0.0.1:QA_PORT）。
//   1) 用旧包的 serve.mjs 起服务，等 SW 接管，写入一份有数据的库（交易、自定义分类、改过名的系统分类、导入批次、已撤销的导入）
//   2) 停掉旧服务，在同一端口起新包，重新打开，点「有新版本 · 刷新」让 SW 更新
//   3) 核对：条数和金额合计不少；分类不重复、改过的名字没被种子覆盖；撤销的导入再导入能复活且不重复；IndexedDB 升到新版本
// 运行（端口会被本用例占用，项目之间要串行）：
//   QA_UPGRADE_OLD=<旧包目录> QA_UPGRADE_NEW=<新包目录> QA_EXPECT_VERSION=<新版本号> \
//   npx playwright test -c playwright.qa.config.ts upgrade --project iphone14-webkit --project chromium-sw --workers=1
// 包目录 = 含 serve.mjs 和 dist/ 的目录。不设 QA_UPGRADE_OLD / QA_UPGRADE_NEW 时跳过。
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test, webkit, type BrowserContext, type Page } from '@playwright/test';
import { QA_PORT } from './env';

const OLD = process.env.QA_UPGRADE_OLD;
const NEW = process.env.QA_UPGRADE_NEW;
const V = process.env.QA_EXPECT_VERSION;
const ORIGIN = `http://127.0.0.1:${QA_PORT}`;
const EVID = process.env.QA_EVID ?? path.resolve(import.meta.dirname, '../../../docs/qa-evidence/upgrade');

const portFree = () =>
  new Promise<boolean>((res) => {
    const s = net.createServer().once('error', () => res(false));
    s.listen(QA_PORT, '127.0.0.1', () => s.close(() => res(true)));
  });
async function serve(dir: string): Promise<ChildProcess> {
  const p = spawn(process.execPath, ['serve.mjs', String(QA_PORT)], { cwd: dir, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    if (
      await fetch(ORIGIN + '/').then(
        (r) => r.ok,
        () => false,
      )
    )
      return p;
    await new Promise((r) => setTimeout(r, 100));
  }
  p.kill();
  throw new Error(`${dir} 的 serve.mjs 没在 ${ORIGIN} 起来`);
}
const stop = async (p: ChildProcess | undefined) => {
  if (!p || p.exitCode !== null) return;
  p.kill();
  await new Promise((r) => p.once('exit', r));
};

// ---- 合成数据 ----
const T = Date.parse('2026-11-20T12:00:00+08:00');
const ids = { custom: '01QAUPGCUSTOMCAT000000000A' };
const tx = (n: number, patch: Record<string, unknown>) => ({
  id: `01QAUPG${String(n).padStart(19, '0')}`,
  type: 'expense',
  amount_cents: 1000 + n * 111,
  category_id: 'cat_exp_food',
  occurred_at: T + n * 3600_000,
  note: `合成·升级用例 ${n}`,
  channel: 'wechat',
  exclude_from_stats: 0,
  source: 'manual',
  external_id: null,
  counterparty: null,
  raw_channel: null,
  refund_of: null,
  import_batch_id: null,
  raw: null,
  created_at: T + n * 3600_000,
  updated_at: T + n * 3600_000,
  deleted_at: null,
  device_id: 'QA-OLD-DEVICE',
  ...patch,
});
const MANUAL = [1, 2, 3, 4].map((n) =>
  tx(n, n === 3 ? { category_id: ids.custom } : n === 4 ? { type: 'income', category_id: 'cat_inc_salary' } : {}),
);
const BATCH1 = [5, 6].map((n) =>
  tx(n, { source: 'wechat', external_id: `WX-QA-${n}`, import_batch_id: 'QA-BATCH-1', raw: '{"合成":true}' }),
);
const UNDONE = [7, 8].map((n) =>
  tx(n, {
    source: 'alipay',
    external_id: `ALI-QA-${n}`,
    import_batch_id: 'QA-BATCH-2',
    deleted_at: T + 99 * 3600_000,
    updated_at: T + 99 * 3600_000,
  }),
);
const DELETED_MANUAL = [tx(9, { deleted_at: T + 98 * 3600_000, updated_at: T + 98 * 3600_000 })];
const ALL = [...MANUAL, ...BATCH1, ...UNDONE, ...DELETED_MANUAL];

/** 读库里的原始情况（直接读 IndexedDB，不经过 App 代码） */
const snapshot = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Record<string, unknown>>((res, rej) => {
        const r = indexedDB.open('jizhang');
        r.onerror = () => rej(r.error);
        r.onsuccess = () => {
          const d = r.result;
          const stores = [...d.objectStoreNames];
          const t = d.transaction(['transactions', 'categories'], 'readonly');
          const all = (s: string) =>
            new Promise<Record<string, unknown>[]>((ok) => {
              const q = t.objectStore(s).getAll();
              q.onsuccess = () => ok(q.result);
            });
          Promise.all([all('transactions'), all('categories')]).then(([txs, cats]) => {
            d.close();
            const live = txs.filter((x) => x.deleted_at == null);
            res({
              version: d.version,
              stores,
              total: txs.length,
              live: live.length,
              liveExpense: live.filter((x) => x.type === 'expense').reduce((a, x) => a + (x.amount_cents as number), 0),
              liveIncome: live.filter((x) => x.type === 'income').reduce((a, x) => a + (x.amount_cents as number), 0),
              txIds: txs.map((x) => x.id).sort(),
              deleted: txs
                .filter((x) => x.deleted_at != null)
                .map((x) => x.id)
                .sort(),
              cats: cats.map((c) => ({
                id: c.id,
                type: c.type,
                name: c.name,
                deleted_at: c.deleted_at,
                is_system: c.is_system,
              })),
            });
          });
        };
      }),
  );

async function swControlled(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 10_000 }).toBe(true);
}

test.describe.configure({ mode: 'serial' });

test('升级：旧 M3 → 新包，原地升级数据不丢、不被覆盖', async ({}, info) => {
  test.skip(!OLD || !NEW, '未设置 QA_UPGRADE_OLD / QA_UPGRADE_NEW');
  test.setTimeout(120_000);
  expect(await portFree(), `端口 ${QA_PORT} 被占用：本用例要自己起旧包、新包，请先停掉该端口上的服务`).toBe(true);
  fs.mkdirSync(EVID, { recursive: true });
  const proj = info.project.name;
  const use = info.project.use as Record<string, unknown> & { defaultBrowserType?: string; channel?: string };
  const bt = use.defaultBrowserType === 'chromium' ? chromium : webkit;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), `qa-upgrade-${proj}-`));
  const ctxOpts = {
    viewport: use.viewport as { width: number; height: number },
    userAgent: use.userAgent as string,
    deviceScaleFactor: use.deviceScaleFactor as number,
    isMobile: (use.isMobile as boolean) ?? false,
    hasTouch: (use.hasTouch as boolean) ?? false,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    ...(use.channel ? { channel: use.channel } : {}),
  };
  let server: ChildProcess | undefined;
  let ctx: BrowserContext | undefined;
  const log: Record<string, unknown> = { proj, profile, old: OLD, new: NEW };
  try {
    // ---------- 1. 旧版建库 ----------
    server = await serve(OLD!);
    ctx = await bt.launchPersistentContext(profile, ctxOpts);
    let page = ctx.pages()[0] ?? (await ctx.newPage());
    await page.goto(ORIGIN + '/');
    await expect(page.getByTestId('fab')).toBeVisible();
    await swControlled(page);
    // 用旧版界面记一笔（走旧版真实写入路径）
    await page.getByTestId('fab').click();
    for (const k of '23.5') await page.locator(`[data-key="${k}"]`).click();
    await page.locator('.cat').first().click();
    await expect(page.getByTestId('sheet')).toBeHidden();
    // 其余数据直接写进旧库（旧版没有分类编辑和导入界面，按旧 schema 写原始记录）
    await page.evaluate(
      ([rows, custom, now]) =>
        new Promise<void>((ok, bad) => {
          const r = indexedDB.open('jizhang');
          r.onsuccess = () => {
            const d = r.result;
            const t = d.transaction(['transactions', 'categories'], 'readwrite');
            for (const x of rows as object[]) t.objectStore('transactions').put(x);
            const cs = t.objectStore('categories');
            cs.put({
              id: custom,
              type: 'expense',
              name: 'QA咖啡',
              icon: '啡',
              color: null,
              sort_order: 50,
              hidden: 0,
              is_system: 0,
              created_at: now,
              updated_at: now,
              deleted_at: null,
              device_id: 'QA-OLD-DEVICE',
            });
            const g = cs.get('cat_exp_food');
            g.onsuccess = () => cs.put({ ...g.result, name: '吃饭', updated_at: (now as number) + 1000 });
            t.oncomplete = () => (d.close(), ok());
            t.onerror = () => bad(t.error);
          };
        }),
      [ALL, ids.custom, Date.parse('2026-11-25T09:00:00+08:00')] as const,
    );
    await page.reload();
    const before = await snapshot(page);
    log.before = before;
    await page.screenshot({ path: path.join(EVID, `${proj}-1-old.png`) });
    expect(before.version, '旧库应是 Dexie v1（IndexedDB version 10）').toBe(10);
    expect(before.total).toBe(ALL.length + 1);
    await ctx.close();
    ctx = undefined;

    // ---------- 2. 原地换成新包 ----------
    await stop(server);
    server = await serve(NEW!);
    ctx = await bt.launchPersistentContext(profile, ctxOpts);
    page = ctx.pages()[0] ?? (await ctx.newPage());
    await page.goto(ORIGIN + '/');
    // registerType=prompt：新 SW 装好后在等待，必须弹出提示并真的点到按钮（不再静默 reload 兜底）。
    // 这一刻页面仍由旧 SW 从旧预缓存提供，跑的是旧包代码，所以提示长什么样取决于旧包：
    //   - fix/sw-update 之后的包：全局提示条 update-banner 里的「更新」（update-now）
    //   - 更早的包（默认旧包 680cda2、线上 ed1c706 以前）：toast「有新版本 · 刷新」——用 update-now 在这里永远等不到
    const banner = page.getByTestId('update-banner').getByTestId('update-now');
    const legacy = page.getByTestId('toast').getByRole('button', { name: '刷新' });
    const prompt = banner.or(legacy);
    await expect(prompt, '新版本装好后应弹出更新提示（update-now 或旧包 toast「刷新」）').toBeVisible({ timeout: 15_000 });
    log.prompted = (await banner.isVisible()) ? 'update-now' : 'legacy-toast-refresh';
    await Promise.all([page.waitForEvent('load', { timeout: 15_000 }), prompt.first().click()]);
    await page.waitForLoadState('load');
    const ver = await page
      .locator('meta[name="app-version"]')
      .getAttribute('content')
      .catch(() => null);
    log.version = ver;
    if (V) expect(ver, '刷新后应是新包').toBe(V);
    await expect(page.getByTestId('fab')).toBeVisible();
    await page.waitForTimeout(500);
    const after = await snapshot(page);
    log.after = after;
    await page.screenshot({ path: path.join(EVID, `${proj}-2-new.png`) });

    // ---------- 3. 核对 ----------
    // (1) 条数和金额合计一条不少
    expect(after.txIds, '所有交易 id 都在（含软删除）').toEqual(before.txIds);
    expect(after.live).toBe(before.live);
    expect(after.liveExpense).toBe(before.liveExpense);
    expect(after.liveIncome).toBe(before.liveIncome);
    expect(after.deleted, '已撤销 / 已删除的仍是删除状态').toEqual(before.deleted);
    await page.getByRole('button', { name: '我的' }).click();
    await expect(page.getByTestId('me-count')).toHaveText(String(before.live));
    // (2) 分类不重复，改过的名字没被种子覆盖，自定义分类还在
    type C = { id: string; type: string; name: string; deleted_at: number | null; is_system: number };
    const cats = after.cats as C[];
    const liveCats = cats.filter((c) => c.deleted_at == null);
    expect(new Set(cats.map((c) => c.id)).size, '分类 id 不重复').toBe(cats.length);
    expect(new Set(liveCats.map((c) => `${c.type}/${c.name}`)).size, '同类型下分类名不重复').toBe(liveCats.length);
    expect(cats.find((c) => c.id === 'cat_exp_food')?.name, '改过名的系统分类').toBe('吃饭');
    expect(cats.find((c) => c.id === ids.custom)?.name, '自定义分类').toBe('QA咖啡');
    expect(cats.length).toBe((before.cats as C[]).length);
    // (4) IndexedDB 还在，并升到新 schema（Dexie v4 → IndexedDB version 40，新增 outbox / import_batches 等表）
    expect(after.version as number).toBeGreaterThanOrEqual(40);
    expect(after.stores).toEqual(expect.arrayContaining(['transactions', 'categories', 'import_batches', 'outbox']));
    // (3) 撤销的导入再导入：用 JSON 恢复同一批（新版界面里唯一的导入入口），原记录复活、不重复
    const revived = UNDONE.map((x) => ({ ...x, deleted_at: null, updated_at: T + 200 * 3600_000 }));
    const file = path.join(profile, 'reimport.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        app: 'jizhang',
        schema: 1,
        exported_at: T + 200 * 3600_000,
        device_id: 'QA-OLD-DEVICE',
        transactions: revived,
        categories: [],
        budgets: [],
      }),
    );
    await page.getByTestId('import-json').setInputFiles(file);
    await expect(page.getByTestId('toast')).toBeVisible();
    log.reimportToast = await page.getByTestId('toast').innerText();
    const re = await snapshot(page);
    log.reimport = re;
    expect(re.total, '再导入不新增行').toBe(after.total);
    expect(re.live, '撤销的 2 条复活').toBe((after.live as number) + UNDONE.length);
    for (const x of UNDONE) expect((re.deleted as string[]).includes(x.id)).toBe(false);
    await expect(page.getByTestId('me-count')).toHaveText(String((after.live as number) + UNDONE.length));
  } finally {
    fs.writeFileSync(path.join(EVID, `${proj}-log.json`), JSON.stringify(log, null, 1));
    await ctx?.close().catch(() => {});
    await stop(server);
  }
});
