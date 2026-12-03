// feat/export-page 自查：每月备份提醒、「全部导出」入口、导出页 5a / 5b / 5c / 已过期、全屏导出页 5f / 5g。用法：node shoot.mjs <port>
import { DEVICES, hitTargets, launch, open, runner, scrollBottom, shot, singleLine, tab } from '../shoot-lib.mjs';
const port = process.argv[2] || 4622;
const out = new URL('.', import.meta.url).pathname;
const { check, done } = runner(out);
const browser = await launch();

/** 1,200 条合成账目，测 5b 进度与大内容 */
function bigBackup() {
  const cats = ['cat_exp_food', 'cat_exp_transport', 'cat_exp_shopping', 'cat_exp_daily'];
  const t0 = Date.parse('2026-11-30T12:00:00+08:00');
  const transactions = Array.from({ length: 1200 }, (_, i) => {
    const t = t0 - i * 3_600_000;
    return { id: `01EXPBIG${String(i).padStart(18, '0')}`, type: 'expense', amount_cents: 100 + ((i * 37) % 9000), category_id: cats[i % 4], occurred_at: t, note: `示例·第${i + 1}笔 地铁通勤`, channel: 'wechat', exclude_from_stats: 0, source: 'manual', external_id: null, counterparty: null, raw_channel: null, refund_of: null, import_batch_id: null, raw: null, created_at: t, updated_at: t, deleted_at: null, device_id: 'DEMO' };
  });
  return Buffer.from(JSON.stringify({ app: 'jizhang', schema: 2, exported_at: t0, device_id: 'DEMO', transactions }));
}

/** 页头、正文块（.xpg-body 直接子元素并集）、底部主按钮的左右边缘。左右应对齐（误差 < 0.6px）。 */
const pageAlign = (p) =>
  p.evaluate(() => {
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left * 10) / 10, right: Math.round(r.right * 10) / 10 };
    };
    const hd = box(document.querySelector('.xp-hd'));
    const btn = box(document.querySelector('.xpg-foot .btn.primary') || document.querySelector('.xpg-foot .btn'));
    const kids = [...document.querySelectorAll('.xpg-body > *')].filter((e) => e.getBoundingClientRect().height > 0);
    const body = {
      left: Math.round(Math.min(...kids.map((e) => e.getBoundingClientRect().left)) * 10) / 10,
      right: Math.round(Math.max(...kids.map((e) => e.getBoundingClientRect().right)) * 10) / 10,
    };
    const eq = (a, b) => Math.abs(a - b) < 0.6;
    return { hd, body, btn, ok: eq(hd.left, body.left) && eq(hd.right, body.right) && eq(btn.left, body.left) && eq(btn.right, body.right) };
  });

const footGeo = (p) =>
  p.evaluate(() => {
    const safeB = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-b')) || 0;
    const els = [...document.querySelectorAll('.xpg-foot button')].filter((b) => b.offsetParent);
    const last = els.at(-1).getBoundingClientRect();
    const dock = document.querySelector('.dock').getBoundingClientRect();
    const hit = document.elementFromPoint(dock.left + 20, dock.top + dock.height / 2);
    return { lastBottom: Math.round(last.bottom), limit: innerHeight - safeB, dockCovered: !!hit?.closest('.xpg'), n: els.length };
  });

for (const dev of DEVICES) {
  const D = dev[0];
  const p = await open(browser, dev, port);
  await tab(p, '我的');
  const rem = p.getByTestId('backup-reminder');
  await rem.waitFor();
  await p.evaluate(() => document.querySelector('main.scroll').scrollTo(0, 0));
  await shot(p, out, D, '1-me-reminder');
  check(D, '备份提醒：按钮热区 ≥44、文案不截断', (await hitTargets(p, '[data-testid=backup-reminder]')).length === 0 && (await hitTargets(p, '.me-card')).length === 0, await hitTargets(p, '[data-testid=backup-reminder], .me-card'));
  const all = p.getByRole('button', { name: '全部导出' });
  await all.scrollIntoViewIfNeeded();
  await p.evaluate(() => document.querySelector('main.scroll').scrollBy(0, 140));
  await shot(p, out, D, '2-me-export');
  const names = await p.getByRole('button', { name: /导出/ }).allTextContents();
  check(D, '「我的」只有一个导出按钮「全部导出」', JSON.stringify(names) === '["全部导出"]', names);
  await scrollBottom(p);
  await shot(p, out, D, '2b-me-bottom');

  // 5a
  await all.click();
  await p.getByRole('heading', { level: 1, name: '导出' }).waitFor();
  await p.waitForTimeout(300);
  await shot(p, out, D, '3-5a-choose');
  let g = await footGeo(p);
  // 单选框本身 22px，热区是整行 label（≥ 64 高、满宽），所以排除 INPUT 单独量 label
  const bad5a = (await hitTargets(p, '.xpg')).filter((x) => x.name !== 'INPUT');
  const rows = await p.locator('.xpg-radio').evaluateAll((ls) => ls.map((l) => Math.round(l.getBoundingClientRect().height)));
  check(D, '5a：热区 ≥44（单选整行 ≥44）、主按钮在 Home 指示条上方、盖住 Dock', bad5a.length === 0 && rows.every((h) => h >= 44) && g.lastBottom <= g.limit && g.dockCovered, { g, rows, bad5a });
  check(D, '5a：标题 / 摘要不折行', (await singleLine(p, '.xp-hd h1, .xpg-kv b, .xpg-radio b, .xpg-foot .btn')).every((x) => x.ok), await singleLine(p, '.xp-hd h1, .xpg-kv b, .xpg-radio b, .xpg-foot .btn'));
  const aAlign = await pageAlign(p);
  check(D, '5a：正文左右边距与页头、底部按钮相等', aAlign.ok, aAlign);
  const fn = await singleLine(p, '.xpg-fn');
  check(D, '5a：提示里的文件名整体一行', fn.length === 1 && fn[0].ok, fn);
  await p.getByText('JSON 完整备份').click();
  await shot(p, out, D, '3b-5a-json');
  await p.getByText('CSV 表格').click();
  await p.getByRole('button', { name: '生成 CSV 文件' }).click();
  await p.getByTestId('export-status').waitFor();
  await shot(p, out, D, '4-5c-ready');
  g = await footGeo(p);
  check(D, '5c：分享… / 文字链 / 重新选择 热区 ≥44，最后一个按钮在 Home 指示条上方', (await hitTargets(p, '.xpg')).length === 0 && g.lastBottom <= g.limit && g.n === 3, { g, bad: await hitTargets(p, '.xpg') });
  check(D, '5c：文件名、文件信息、按钮不折行', (await singleLine(p, '.xpg-file small, .xpg-foot .btn > span, .xpg-foot .btn:not(:has(span)), .xp-entry, .xpg-status > span')).every((x) => x.ok), await singleLine(p, '.xpg-file b, .xpg-file small, .xpg-foot .btn > span, .xpg-foot .btn:not(:has(span)), .xp-entry, .xpg-status > span'));
  const cAlign = await pageAlign(p);
  check(D, '5c：正文左右边距与页头、底部按钮相等', cAlign.ok, cAlign);

  // 5f / 5g
  await p.getByRole('button', { name: '下载没反应？查看并复制内容' }).click();
  await p.getByRole('heading', { level: 1, name: '导出数据' }).waitFor();
  await shot(p, out, D, '5-5f-preview-csv');
  await p.getByRole('button', { name: '复制全部' }).click();
  await p.getByTestId('toast').waitFor();
  await shot(p, out, D, '6-5g-copied');
  const ov = await p.evaluate(() => {
    const a = document.querySelector('[data-testid=toast]').getBoundingClientRect();
    const b = document.querySelector('[data-testid=export-copy-all]').getBoundingClientRect();
    return { toastBottom: Math.round(a.bottom), btnTop: Math.round(b.top), overlap: !(a.bottom <= b.top || b.bottom <= a.top) };
  });
  check(D, '5g toast 不挡「复制全部」', !ov.overlap, ov);
  await p.getByRole('button', { name: '关闭' }).click();

  // 已过期：另一个标签页记一笔（Dexie 跨标签页通知 liveQuery）
  const p2 = await p.context().newPage();
  await p2.goto(`http://127.0.0.1:${port}/`);
  await p2.getByTestId('fab').click();
  for (const k of '9') await p2.locator(`[data-key="${k}"]`).click();
  await p2.locator('.cat', { hasText: '餐饮' }).click();
  await p2.getByTestId('sheet').waitFor({ state: 'hidden' });
  await p2.close();
  await p.getByText('已过期', { exact: true }).waitFor({ timeout: 5000 });
  await shot(p, out, D, '7-5c-expired');
  check(D, '已过期：主按钮变「重新生成」，文字链隐藏', (await p.getByTestId('export-share').textContent()) === '重新生成' && (await p.getByTestId('export-preview-entry').count()) === 0);
  await p.getByRole('button', { name: '返回我的' }).click();

  // 5b：1,200 条，把 0ms 让步拉长到 150ms 以便截到进度
  await p.getByTestId('import-json').setInputFiles({ name: 'big.json', mimeType: 'application/json', buffer: bigBackup() });
  await p.getByTestId('toast').filter({ hasText: '已恢复' }).waitFor();
  await p.waitForTimeout(2200);
  await p.evaluate(() => {
    const st = window.setTimeout;
    window.setTimeout = (fn, ms, ...a) => st(fn, ms === 0 ? 500 : ms, ...a);
  });
  await p.getByRole('button', { name: '全部导出' }).click();
  await p.getByRole('button', { name: '生成 CSV 文件' }).click();
  await p.locator('.xpg-prog').waitFor();
  const dis = await p.getByTestId('export-csv').isDisabled({ timeout: 500 });
  const line = await singleLine(p, '.xpg-prog > p');
  const hit = await hitTargets(p, '.xpg-prog');
  await shot(p, out, D, '8-5b-generating');
  check(D, '5b：进度行单行、「取消」热区 ≥44、选项禁用', line.length === 1 && line[0].ok && hit.length === 0 && dis, { line, hit, dis });
  await p.getByTestId('export-status').waitFor({ timeout: 15000 });
  await shot(p, out, D, '9-5c-big');
  await p.context().close();
}
await browser.close();
process.exit(done() ? 1 : 0);
