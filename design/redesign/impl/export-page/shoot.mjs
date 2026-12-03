// feat/export-page 自查：常驻入口、全屏导出页 5f（JSON / CSV）、5g 复制全部 toast、1,200 条大数据。用法：node shoot.mjs <port>
import { DEVICES, hitTargets, launch, open, runner, scrollBottom, shot, singleLine, tab } from '../shoot-lib.mjs';
const port = process.argv[2] || 4622;
const out = new URL('.', import.meta.url).pathname;
const { check, done } = runner(out);
const browser = await launch();

/** 1,200 条合成账目（备注带「示例·」），测大内容下的滚动与复制 */
function bigBackup() {
  const cats = ['cat_exp_food', 'cat_exp_transport', 'cat_exp_shopping', 'cat_exp_daily'];
  const t0 = Date.parse('2026-11-30T12:00:00+08:00');
  const transactions = Array.from({ length: 1200 }, (_, i) => {
    const t = t0 - i * 3_600_000;
    return { id: `01EXPBIG${String(i).padStart(18, '0')}`, type: 'expense', amount_cents: 100 + ((i * 37) % 9000), category_id: cats[i % 4], occurred_at: t, note: `示例·第${i + 1}笔 地铁通勤`, channel: 'wechat', exclude_from_stats: 0, source: 'manual', external_id: null, counterparty: null, raw_channel: null, refund_of: null, import_batch_id: null, raw: null, created_at: t, updated_at: t, deleted_at: null, device_id: 'DEMO' };
  });
  return Buffer.from(JSON.stringify({ app: 'jizhang', schema: 2, exported_at: t0, device_id: 'DEMO', transactions }));
}

for (const dev of DEVICES) {
  const D = dev[0];
  const p = await open(browser, dev, port);
  await tab(p, '我的');
  await p.getByTestId('export-status').filter({ hasText: '已准备好' }).waitFor();
  const entry = p.getByRole('button', { name: '下载没反应？查看并复制内容' });
  await entry.scrollIntoViewIfNeeded();
  await p.evaluate(() => document.querySelector('main.scroll').scrollBy(0, 120));
  await shot(p, out, D, '1-me-entry');
  const eb = await entry.boundingBox();
  check(D, '常驻入口：热区高 ≥44、宽占满、单行', eb.height >= 44 && eb.width >= dev[1] - 2 * 20 - 1 && (await singleLine(p, '.xp-entry')).every((x) => x.ok), eb);
  await scrollBottom(p);
  await shot(p, out, D, '2-me-bottom');

  await entry.click();
  await p.getByRole('heading', { level: 1, name: '导出数据' }).waitFor();
  await shot(p, out, D, '3-preview-json');
  check(D, '导出页：热区 ≥44', (await hitTargets(p, '.xp')).length === 0, await hitTargets(p, '.xp'));
  check(D, '导出页：标题 / 提示 / 格式行不折行', (await singleLine(p, '.xp-hd h1, .xp-meta span, .xp-meta b, .xp-tip')).every((x) => x.ok), await singleLine(p, '.xp-hd h1, .xp-meta span, .xp-meta b, .xp-tip, .xp-note'));
  const geo = await p.evaluate(() => {
    const b = document.querySelector('[data-testid=export-copy-all]').getBoundingClientRect();
    const safeB = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-b')) || 0;
    const dock = document.querySelector('.dock').getBoundingClientRect();
    const hitDock = document.elementFromPoint(dock.left + 20, dock.top + dock.height / 2);
    const body = document.querySelector('.xp-body').getBoundingClientRect();
    return { btnBottom: Math.round(b.bottom), limit: innerHeight - safeB, btnH: Math.round(b.height), dockCovered: !!hitDock?.closest('.xp'), bodyH: Math.round(body.height) };
  });
  check(D, '「复制全部」在 Home 指示条上方；Dock 被盖住；内容区够高', geo.btnBottom <= geo.limit && geo.dockCovered && geo.bodyH >= 200, geo);
  await p.getByRole('button', { name: 'CSV', exact: true }).click();
  await shot(p, out, D, '4-preview-csv');
  await p.getByRole('button', { name: '复制全部' }).click();
  await p.getByTestId('toast').waitFor();
  await shot(p, out, D, '5-copied-toast');
  const ov = await p.evaluate(() => {
    const a = document.querySelector('[data-testid=toast]').getBoundingClientRect();
    const b = document.querySelector('[data-testid=export-copy-all]').getBoundingClientRect();
    return { toastBottom: Math.round(a.bottom), btnTop: Math.round(b.top), overlap: !(a.bottom <= b.top || b.bottom <= a.top) };
  });
  check(D, '5g toast「已复制全部（10 条）」不挡「复制全部」', !ov.overlap && (await p.getByTestId('toast').textContent()).includes('已复制全部（10 条）'), ov);
  await p.getByRole('button', { name: '关闭' }).click();

  // 大数据：1,200 条
  await p.getByTestId('import-json').setInputFiles({ name: 'big.json', mimeType: 'application/json', buffer: bigBackup() });
  await p.getByTestId('toast').filter({ hasText: '已恢复' }).waitFor();
  await p.getByTestId('export-status').filter({ hasText: '1210 条' }).waitFor({ timeout: 15000 });
  await p.waitForTimeout(5200);
  const t0 = Date.now();
  await p.getByRole('button', { name: '下载没反应？查看并复制内容' }).click();
  await p.getByRole('heading', { level: 1, name: '导出数据' }).waitFor();
  const openMs = Date.now() - t0;
  await p.getByRole('button', { name: 'CSV', exact: true }).click();
  await p.evaluate(() => {
    const el = document.querySelector('.xp-body');
    el.scrollTop = el.scrollHeight / 2;
    el.scrollLeft = 120;
  });
  await shot(p, out, D, '6-big-csv-scrolled');
  check(D, '1,210 条：打开 < 1.5 s，读屏名带千分位', openMs < 1500 && (await p.getByRole('textbox', { name: '导出内容，共 1,210 条' }).count()) === 1, { openMs });
  await p.context().close();
}
await browser.close();
process.exit(done() ? 1 : 0);
