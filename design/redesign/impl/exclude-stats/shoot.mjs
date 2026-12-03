// 不计入统计（US-14）：三机型自查（SE 375×667 safe 0/0、14 390×844 safe 47/34、15PM 430×932 safe 59/34）。
// 用法：node shoot.mjs <port>（静态服务 app/dist，私有端口，不要用 4173）。合成数据：demo.json（11 月）+ EXTRA。
import { DEVICES, launch, open, tab, shot, sampledHit, singleLine, runner } from '../shoot-lib.mjs';
import { writeFileSync, createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const PORT = process.argv[2] || '4493';
const OUT = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const { check, done } = runner(OUT);
const metrics = {};

// [iso, cat, cents, type, note, exclude]
const EXTRA = [
  ['2026-11-29T12:20:00', 'cat_exp_food', 26800, 'expense', '示例·替同事垫付午饭（AA）', 1],
  ['2026-11-28T18:00:00', 'cat_inc_other', 52000, 'income', '示例·差旅报销款', 1],
  ['2026-10-12T09:00:00', 'cat_exp_transport', 128000, 'expense', '示例·出差机票（公司报销）', 1],
];
async function addExtra(p) {
  await p.evaluate(async (rows) => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('jizhang');
      r.onsuccess = () => res(r.result);
    });
    const tx = db.transaction('transactions', 'readwrite');
    rows.forEach(([iso, cat, cents, type, note, ex], i) => {
      const t = Date.parse(iso + '+08:00');
      tx.objectStore('transactions').put({
        id: `01EXCL${String(i).padStart(20, '0')}`, type, amount_cents: cents, category_id: cat, occurred_at: t, note,
        channel: 'wechat', exclude_from_stats: ex, source: 'manual', external_id: null, counterparty: null, raw_channel: null,
        refund_of: null, import_batch_id: null, raw: null, created_at: t, updated_at: t, deleted_at: null, device_id: 'SHOOT',
      });
    });
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  }, EXTRA);
  await p.reload();
  await p.waitForSelector('h1');
  // Dexie liveQuery 在 reload 后偶发还没把合计刷出来，先等到本月支出不是占位的 ¥0.00
  await p.getByTestId('sum-expense').waitFor();
  await p.waitForFunction(() => {
    const el = document.querySelector('[data-testid="sum-expense"]');
    return el && el.textContent && el.textContent !== '¥0.00';
  });
}
const hit = async (dev, name, loc) => {
  const h = await sampledHit(loc);
  check(dev, `热区 ${name} ≥44×44`, !h.covered && h.w >= 44 && h.h >= 44, h);
  return h;
};
const box = (loc) => loc.evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; });
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const allOk = (xs) => xs.every((x) => x.ok);

// 「新版本提示条」场景：用同一份源码构建的 e2e-v1 / e2e-v2（JIZHANG_VERSION 不同），在 4644 上模拟「部署新版」。
// 构建命令见文件末尾注释。目录用 JZ_EXCL_SWU（默认 /tmp/jz-excl-swu）。
const SWU = process.env.JZ_EXCL_SWU ?? '/tmp/jz-excl-swu';
let swuDir = join(SWU, 'e2e-v1');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const swuSrv = createServer((req, res) => {
  let f = normalize(join(swuDir, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  try { if (statSync(f).isDirectory()) f = join(f, 'index.html'); statSync(f); } catch { f = join(swuDir, 'index.html'); }
  const nc = /(sw\.js|index\.html|version\.json|manifest\.webmanifest)$/.test(f);
  res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': nc ? 'no-cache' : 'public, max-age=31536000, immutable' });
  createReadStream(f).pipe(res);
});
await new Promise((r) => swuSrv.listen(4644, '127.0.0.1', r));
const foreground = (p) =>
  p.evaluate(() => {
    const set = (v) => Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
    set('hidden'); document.dispatchEvent(new Event('visibilitychange'));
    set('visible'); document.dispatchEvent(new Event('visibilitychange'));
  });

const browser = await launch();
for (const dev of DEVICES) {
  const [name] = dev;
  const p = await open(browser, dev, PORT);
  await addExtra(p);
  const dock = () => p.evaluate(() => { const d = document.querySelector('.dock').getBoundingClientRect(); const r = document.querySelector('.dock .rec').getBoundingClientRect(); return Math.min(d.top, r.top); });
  const m = (metrics[name] = {});

  // ---- 明细：灰行 + 小标；合计不含不计入 ----
  const expTxt = await p.getByTestId('sum-expense').innerText();
  const row = p.getByTestId('tx-row').filter({ hasText: '替同事垫付' });
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await p.waitForTimeout(300);
  await shot(p, OUT, name, 'ledger-grey');
  const badge = row.getByTestId('exclude-badge');
  const bb = await box(badge);
  check(name, '小标 高 18、单行', Math.round(bb.h) === 18 && allOk(await singleLine(p, '[data-testid="exclude-badge"]')), bb);
  const subH = await p.evaluate(() => [...document.querySelectorAll('.item.excl .s')].map((e) => Math.round(e.getBoundingClientRect().height)));
  check(name, '灰行次行不折行（高 ≤ 20）', subH.length > 0 && subH.every((h) => h <= 20), subH);
  check(name, '灰行次行文字单行', allOk(await singleLine(p, '.item.excl .st')), await singleLine(p, '.item.excl .st'));
  const rb = await box(row);
  check(name, '灰行不被 Dock 挡（滚到可见处）', rb.b <= (await dock()) + 0.5, { row: rb });
  await hit(name, '灰行', row);
  const col = await row.evaluate((el) => ({ a: getComputedStyle(el.querySelector('.a')).color, n: getComputedStyle(el.querySelector('.n')).color }));
  check(name, '灰行金额/主文字为 ink-2', col.a === 'rgb(92, 85, 71)' && col.n === 'rgb(92, 85, 71)', col);
  m.ledger = { badge: bb, row: rb, sumExpense: expTxt };
  check(name, '明细无横向溢出', await noOverflow(p));

  // ---- 记一笔：不计入胶囊 ----
  await p.getByTestId('fab').click();
  await p.getByTestId('sheet').waitFor();
  await p.waitForTimeout(450);
  const chip = p.getByTestId('exclude-toggle');
  await chip.click();
  await p.locator('[data-key="6"]').click();
  await p.locator('[data-key="6"]').click();
  await shot(p, OUT, name, 'sheet-chip-on');
  await hit(name, '记一笔 不计入胶囊', chip);
  await hit(name, '记一笔 渠道胶囊', p.locator('.meta .chip').first());
  const note = await box(p.getByLabel('备注'));
  check(name, '备注输入框仍够宽（≥120）', note.w >= 120, note);
  const chipH = await p.evaluate(() => [...document.querySelectorAll('.meta .chip')].map((e) => Math.round(e.getBoundingClientRect().height)));
  check(name, '底部这排胶囊都单行（高 ≤ 36）', chipH.every((h) => h <= 36), chipH);
  check(name, '胶囊 aria-pressed=true', (await chip.getAttribute('aria-pressed')) === 'true');
  m.sheet = { chip: await box(chip), channel: await box(p.locator('.meta .chip').first()), note };
  await p.locator('[data-key="done"]').click();
  await p.getByTestId('sheet').waitFor({ state: 'detached' });
  await p.waitForTimeout(400);
  check(name, '保存后本月支出不变（不计入）', (await p.getByTestId('sum-expense').innerText()) === expTxt, { before: expTxt });
  check(name, '新记录带小标', (await p.getByTestId('tx-row').first().getByTestId('exclude-badge').count()) === 1);

  // ---- 行操作面板：整行开关 ----
  await p.waitForTimeout(5200); // 等 toast 消失
  const normal = p.getByTestId('tx-row').filter({ hasNotText: '不计入' }).first();
  await normal.click();
  const ra = p.getByTestId('row-actions');
  await ra.waitFor();
  await p.waitForTimeout(450);
  const sw = p.getByTestId('exclude-switch');
  await shot(p, OUT, name, 'row-actions-switch');
  await hit(name, '行操作 开关', sw);
  await hit(name, '行操作 删除这笔', ra.getByRole('button', { name: '删除这笔' }));
  await hit(name, '行操作 取消', ra.getByRole('button', { name: '取消' }));
  check(name, '开关行文字单行', allOk(await singleLine(p, '.excl-row .m small')) , await singleLine(p, '.excl-row .m small'));
  const before = await p.getByTestId('sum-expense').innerText();
  await sw.click();
  await p.getByTestId('toast').waitFor();
  await p.waitForTimeout(450);
  await shot(p, OUT, name, 'row-actions-on-toast');
  const tb = await box(p.getByTestId('toast'));
  const swb = await box(sw);
  check(name, '切换后 toast 不挡开关和按钮', tb.b <= swb.t + 0.5 || tb.t >= (await box(ra)).b, { toast: tb, sw: swb });
  check(name, '开关 aria-checked=true、面板内出现小标', (await sw.getAttribute('aria-checked')) === 'true' && (await ra.getByTestId('exclude-badge').count()) === 1);
  await p.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await p.waitForTimeout(300);
  check(name, '撤销后开关回到关', (await sw.getAttribute('aria-checked')) === 'false');
  await ra.getByRole('button', { name: '取消' }).click();
  check(name, '撤销后合计不变', (await p.getByTestId('sum-expense').innerText()) === before);
  m.rowActions = { switch: swb, toast: tb, panel: await box(ra).catch(() => null) };

  // ---- 统计页入口 + 列表（跟着「支出 / 收入」切换，只算当前类型） ----
  await tab(p, '统计');
  await p.waitForTimeout(800);
  const link = p.getByTestId('excluded-open');
  await link.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await p.waitForTimeout(300);
  await shot(p, OUT, name, 'stats-link');
  await hit(name, '统计 另有 N 笔支出不计入', link);
  const lb = await box(link);
  check(name, '入口不被 Dock 挡', lb.b <= (await dock()) + 0.5, { link: lb });
  check(name, '入口文字单行', allOk(await singleLine(p, '.st-excl > span')), await singleLine(p, '.st-excl > span'));
  check(name, '入口写「另有 2 笔支出不计入统计」', (await link.innerText()).includes('另有 2 笔支出不计入统计'), await link.innerText());
  m.statsLink = lb;
  await link.click();
  const xl = p.getByTestId('excluded-list');
  await xl.waitFor();
  await p.waitForTimeout(450);
  await shot(p, OUT, name, 'excluded-list');
  const xb = await box(xl);
  const vh = await p.evaluate(() => innerHeight);
  check(name, '列表面板在屏内（盖在 Dock 之上）', xb.t >= 0 && xb.b <= vh + 0.5, { panel: xb, vh });
  check(name, '支出列表 2 行，标题是「不计入的支出」', (await xl.getByTestId('excluded-row').count()) === 2 && (await xl.getByRole('heading', { name: '不计入的支出' }).count()) === 1, await xl.locator('.xl-sum').innerText());
  await hit(name, '列表 关闭', xl.locator('.xl-close'));
  check(name, '列表标题/合计/次行单行', allOk(await singleLine(p, '.xl-top h2, .xl-sum, .xl-list .st')), await singleLine(p, '.xl-top h2, .xl-sum, .xl-list .st'));
  check(name, '列表无横向溢出', await noOverflow(p));
  m.list = { panel: xb };
  await p.keyboard.press('Escape');
  await p.waitForTimeout(200);
  check(name, 'Esc 关闭列表', (await xl.count()) === 0);

  // 切到收入
  await p.getByRole('button', { name: '收入', exact: true }).click();
  await p.waitForTimeout(500);
  const linkInc = p.getByTestId('excluded-open');
  await linkInc.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await p.waitForTimeout(300);
  await shot(p, OUT, name, 'stats-link-income');
  await hit(name, '统计 另有 N 笔收入不计入', linkInc);
  check(name, '入口写「另有 1 笔收入不计入统计」', (await linkInc.innerText()).includes('另有 1 笔收入不计入统计'), await linkInc.innerText());
  check(name, '收入入口文字单行', allOk(await singleLine(p, '.st-excl > span')), await singleLine(p, '.st-excl > span'));
  await linkInc.click();
  const xlInc = p.getByTestId('excluded-list');
  await xlInc.waitFor();
  await p.waitForTimeout(450);
  await shot(p, OUT, name, 'excluded-list-income');
  check(name, '收入列表 1 行，标题是「不计入的收入」', (await xlInc.getByTestId('excluded-row').count()) === 1 && (await xlInc.getByRole('heading', { name: '不计入的收入' }).count()) === 1, await xlInc.locator('.xl-sum').innerText());
  check(name, '收入列表标题/合计/次行单行', allOk(await singleLine(p, '.xl-top h2, .xl-sum, .xl-list .st')), await singleLine(p, '.xl-top h2, .xl-sum, .xl-list .st'));
  await p.keyboard.press('Escape');
  await p.waitForTimeout(200);
  await p.getByRole('button', { name: '支出', exact: true }).click();
  await p.waitForTimeout(300);

  // ---- 只有不计入记录的月份：空状态 + 入口 ----
  await p.getByRole('button', { name: '上个月', exact: true }).click();
  await p.waitForTimeout(800);
  const link2 = p.getByTestId('excluded-open');
  await link2.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await p.waitForTimeout(300);
  await shot(p, OUT, name, 'stats-empty-link');
  check(name, '空月份显示空状态 + 入口「另有 1 笔支出不计入统计」', (await p.getByTestId('stats-empty').count()) === 1 && (await link2.innerText()).includes('另有 1 笔支出不计入统计'));
  const lb2 = await box(link2);
  check(name, '空状态下入口不被 Dock 挡', lb2.b <= (await dock()) + 0.5, { link: lb2 });
  await hit(name, '空状态 入口', link2);
  m.statsEmptyLink = lb2;
  await p.getByRole('button', { name: '收入', exact: true }).click();
  await p.waitForTimeout(400);
  check(name, '空月份切到收入：当前类型 N 为 0，入口消失', (await p.getByTestId('excluded-open').count()) === 0);
  await shot(p, OUT, name, 'stats-empty-income');
  await p.getByRole('button', { name: '支出', exact: true }).click();
  await p.waitForTimeout(300);
  await p.context().close();

  // ---- 带「新版本提示条」的统计页：入口、列表都不被提示条 / Dock 挡 ----
  swuDir = join(SWU, 'e2e-v1');
  const q = await open(browser, dev, 4644);
  await addExtra(q);
  await q.evaluate(() => navigator.serviceWorker.ready);
  await q.reload();
  await q.waitForSelector('h1');
  await q.waitForTimeout(1500);
  swuDir = join(SWU, 'e2e-v2');
  await foreground(q);
  await q.waitForTimeout(2500);
  await q.getByTestId('update-banner').waitFor({ timeout: 8000 });
  await tab(q, '统计');
  await q.waitForTimeout(900);
  const bn = await box(q.getByTestId('update-banner'));
  const h1 = await box(q.locator('h1'));
  const qdock = () => q.evaluate(() => { const d = document.querySelector('.dock').getBoundingClientRect(); const r = document.querySelector('.dock .rec').getBoundingClientRect(); return Math.min(d.top, r.top); });
  check(name, '带提示条：提示条在最上，标题在它下面不重叠', bn.b <= h1.t + 0.5, { banner: bn, h1 });
  const qlink = q.getByTestId('excluded-open');
  await qlink.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await q.waitForTimeout(400);
  await shot(q, OUT, name, 'stats-banner');
  await hit(name, '带提示条 统计入口', qlink);
  const ql = await box(qlink);
  check(name, '带提示条 入口不被提示条 / Dock 挡', ql.t >= bn.b - 0.5 || (await q.evaluate(() => document.querySelector('main.scroll').scrollTop)) > 0, { link: ql, banner: bn });
  check(name, '带提示条 入口在 Dock 上方', ql.b <= (await qdock()) + 0.5, { link: ql });
  await hit(name, '带提示条 立即更新', q.getByTestId('update-now'));
  await qlink.click();
  await q.getByTestId('excluded-list').waitFor();
  await q.waitForTimeout(450);
  await shot(q, OUT, name, 'excluded-list-banner');
  const xb2 = await box(q.getByTestId('excluded-list'));
  check(name, '带提示条 列表面板在屏内', xb2.t >= 0 && xb2.b <= (await q.evaluate(() => innerHeight)) + 0.5, { panel: xb2 });
  await hit(name, '带提示条 列表关闭', q.locator('.xl-close'));
  m.banner = { banner: bn, link: ql, list: xb2 };
  await q.context().close();
}
swuSrv.close();
await browser.close();
writeFileSync(`${OUT}/metrics.json`, JSON.stringify(metrics, null, 1));
process.exit(done() ? 1 : 0);

// 构建两份「已部署的新旧版」（只版本号不同，其余是当前源码）：
//   cd app && for v in 1 2; do JIZHANG_VERSION=e2e-v$v npx vite build --outDir /tmp/jz-excl-swu/e2e-v$v --emptyOutDir --logLevel error \
//     && echo '{"version":"e2e-v'$v'","git":"e2e-v'$v'","dirty":false}' > /tmp/jz-excl-swu/e2e-v$v/version.json; done
