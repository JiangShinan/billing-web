// feat/category-drilldown 自查：统计页排行（「点分类看明细」）、下钻页（多笔 / 长名 + 已删除 / 空 / 收入）、返回。用法：node shoot.mjs <port>
import { DEVICES, hitTargets, launch, open, runner, scrollBottom, shot, singleLine, tab } from '../shoot-lib.mjs';
const port = process.argv[2] || 4632;
const out = new URL('.', import.meta.url).pathname;
const { check, done } = runner(out);
const browser = await launch();

const T0 = Date.parse('2026-11-30T12:00:00+08:00');
const cat = (id, type, name, icon, sort, deleted) => ({ id, type, name, icon, color: null, sort_order: sort, hidden: 0, is_system: 0, created_at: 1, updated_at: 2, deleted_at: deleted ? 3 : null, device_id: 'DEMO' });
const tx = (i, catId, cents, dayOffset, note, type = 'expense') => {
  const t = T0 - dayOffset * 86_400_000 - (i % 5) * 3_600_000;
  return { id: `01DRILL${String(i).padStart(19, '0')}`, type, amount_cents: cents, category_id: catId, occurred_at: t, note, channel: i % 2 ? 'wechat' : 'alipay', exclude_from_stats: 0, source: 'manual', external_id: null, counterparty: null, raw_channel: null, refund_of: null, import_batch_id: null, raw: null, created_at: t, updated_at: t, deleted_at: null, device_id: 'DEMO' };
};
/** 25 笔餐饮（滚动）+ 长名且已删除的分类 + 一个本月没有记录的分类（用来演示删光后的空状态：另备一笔单独的）*/
const LONG = '家庭日常开销与人情往来';
function extra() {
  const transactions = [
    ...Array.from({ length: 25 }, (_, i) => tx(100 + i, 'cat_exp_food', 1500 + i * 137, Math.floor(i * 0.9), `示例·第${i + 1}笔 工作日午饭和同事拼单的外卖`)),
    ...Array.from({ length: 3 }, (_, i) => tx(200 + i, 'cat_x_long', 8800 + i * 1000, 2 + i, '示例·人情')),
    tx(300, 'cat_x_one', 4500, 3, '示例·唯一一笔'),
  ];
  const categories = [cat('cat_x_long', 'expense', LONG, '情', 50, true), cat('cat_x_one', 'expense', '宠物', '宠', 51, false)];
  return Buffer.from(JSON.stringify({ app: 'jizhang', schema: 2, exported_at: T0, device_id: 'DEMO', transactions, categories }));
}

for (const dev of DEVICES) {
  const D = dev[0];
  const p = await open(browser, dev, port);
  await tab(p, '我的');
  await p.getByTestId('import-json').setInputFiles({ name: 'extra.json', mimeType: 'application/json', buffer: extra() });
  await p.getByTestId('toast').filter({ hasText: '已恢复' }).waitFor();
  await p.reload();
  await p.waitForSelector('h1');
  await tab(p, '统计');
  await p.getByTestId('rank-row').first().waitFor();

  // 统计页：排行区
  const rk = p.locator('.st-rank');
  await rk.scrollIntoViewIfNeeded();
  await p.evaluate(() => document.querySelector('main.stats').scrollBy(0, 120));
  await shot(p, out, D, '1-stats-rank');
  check(D, '排行：每行整行可点（高 ≥44）、「点分类看明细」单行', (await p.locator('.st-rank .rk').evaluateAll((l) => l.every((e) => e.getBoundingClientRect().height >= 44))) && (await singleLine(p, '.rk-h h2, .rk-h span')).every((x) => x.ok), await singleLine(p, '.rk-h h2, .rk-h span'));
  const scrollBefore = await p.evaluate(() => document.querySelector('main.stats').scrollTop);

  // 下钻：餐饮（25 笔，滚动）
  await p.locator('.st-rank .rk', { hasText: '餐饮' }).evaluate((e) => e.click());
  await p.getByTestId('drill-page').waitFor();
  await p.waitForTimeout(400);
  await shot(p, out, D, '2-drill-food-top');
  const txt = await p.getByTestId('drill-summary').textContent();
  check(D, '下钻页：概要与排行一致、标题单行不折行', /^29 笔 · 合计 ¥/.test(txt) && (await singleLine(p, '.dr-n, .dr-m, .dr-sum, .dr-back span')).every((x) => x.ok), { txt, lines: await singleLine(p, '.dr-n, .dr-m, .dr-sum, .dr-back span') });
  check(D, '下钻页：「‹ 统计」热区 ≥44、列表行热区 ≥44（行内只看高）', (await hitTargets(p, '.drill')).length === 0, await hitTargets(p, '.drill'));
  check(D, '下钻页：日期头不折行', (await singleLine(p, '.drill .day-h .d')).every((x) => x.ok), await singleLine(p, '.drill .day-h .d'));
  await p.evaluate(() => document.querySelector('main.drill').scrollBy(0, 400));
  await shot(p, out, D, '3-drill-food-mid');
  await scrollBottom(p, 'main.drill');
  await shot(p, out, D, '4-drill-food-bottom');
  const last = await p.evaluate(() => {
    const items = [...document.querySelectorAll('.drill .item')];
    const dock = document.querySelector('.dock').getBoundingClientRect();
    return { lastBottom: Math.round(items.at(-1).getBoundingClientRect().bottom), dockTop: Math.round(dock.top) };
  });
  check(D, '下钻页：滚到底最后一行在 Dock 上方（不被悬浮 Dock 挡住）', last.lastBottom <= last.dockTop, last);

  // 返回：滚动位置、焦点
  await p.getByTestId('drill-back').click();
  await p.getByRole('heading', { level: 1, name: '统计' }).waitFor();
  const back = await p.evaluate(() => ({ top: document.querySelector('main.stats').scrollTop, focus: document.activeElement?.getAttribute('data-drill-id') }));
  check(D, '返回：统计页滚动位置不变，焦点回到「餐饮」行', Math.abs(back.top - scrollBefore) <= 1 && back.focus === 'cat_exp_food', { back, scrollBefore });

  // 长名 + 已删除
  await p.locator('.st-rank .rk', { hasText: LONG.slice(0, 4) }).evaluate((e) => e.click());
  await p.getByTestId('drill-page').waitFor();
  await p.waitForTimeout(400);
  await shot(p, out, D, '5-drill-long-deleted');
  const title = await p.evaluate(() => {
    const h = document.querySelector('.dr-t').getBoundingClientRect();
    const m = document.querySelector('.dr-m').getBoundingClientRect();
    const n = document.querySelector('.dr-n');
    return { h1Right: Math.round(h.right), monthRight: Math.round(m.right), vw: innerWidth, nameTruncated: n.scrollWidth > n.clientWidth, h1H: Math.round(h.height), lh: parseFloat(getComputedStyle(document.querySelector('.dr-t')).lineHeight) };
  });
  check(D, '长分类名 + 已删除：省略号截断名字，「已删除」「· 11月」始终在右侧可见，不折行', title.monthRight <= title.vw - 16 && title.h1H < title.lh * 1.5 && title.nameTruncated, title);
  await p.getByTestId('drill-back').click();

  // 只有一笔：删光 → 空状态
  await p.locator('.st-rank .rk', { hasText: '宠物' }).evaluate((e) => e.click());
  await p.getByTestId('drill-page').waitFor();
  await p.getByTestId('tx-row').click();
  await p.getByRole('button', { name: '删除这笔' }).click();
  await p.getByTestId('drill-empty').waitFor();
  await p.waitForTimeout(5400);
  await shot(p, out, D, '6-drill-empty');
  check(D, '删光后：空状态「这个月没有「宠物」记录」，Dock 不挡', (await p.getByTestId('drill-empty').textContent()).includes('这个月没有「宠物」记录') && !(await p.getByTestId('drill-summary').count()), {});
  await p.getByTestId('drill-back').click();

  // 收入
  await p.getByRole('button', { name: '收入' }).click();
  await p.locator('.st-rank .rk').first().evaluate((e) => e.click());
  await p.getByTestId('drill-page').waitFor();
  await p.waitForTimeout(400);
  await shot(p, out, D, '7-drill-income');
  check(D, '收入分类：概要「1 笔 · 合计」，日合计写「收入」', /^1 笔 · 合计 ¥12,000\.00$/.test(await p.getByTestId('drill-summary').textContent()) && (await p.locator('.drill .day-h .tp').first().textContent()).startsWith('收入'), {});
  await p.context().close();
}
await browser.close();
process.exit(done() ? 1 : 0);
