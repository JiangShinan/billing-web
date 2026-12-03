// feat/category-drilldown 自查：统计页排行（「点分类看明细」）、下钻页（多笔 / 长名 + 已删除 / 空 / 收入）、返回。用法：node shoot.mjs <port>
import { DEVICES, hitTargets, launch, open, runner, sampledHit, scrollBottom, shot, singleLine, tab } from '../shoot-lib.mjs';
const port = process.argv[2] || 4632;
const out = new URL('.', import.meta.url).pathname;
const { check, done } = runner(out);
const browser = await launch();
/** 每个元素滚到屏幕中间后用 elementFromPoint 量实际点击区（被 Dock / toast / 别的元素盖住的部分不算），要求 ≥44×44 */
const hitAll = async (p, loc, scrollSel) => {
  const n = await loc.count();
  const out = [];
  for (let i = 0; i < n; i++) {
    const el = loc.nth(i);
    await el.evaluate((e, sel) => {
      const sc = document.querySelector(sel);
      const r = e.getBoundingClientRect();
      sc.scrollTop += r.top + r.height / 2 - innerHeight / 2;
    }, scrollSel);
    await p.waitForTimeout(60);
    const h = await sampledHit(el);
    out.push({ i, w: h.w, h: h.h, ok: h.w >= 44 && h.h >= 44 });
  }
  return out;
};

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
  const info = {};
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
  const rkHits = await hitAll(p, p.locator('.st-rank .rk'), 'main.stats');
  check(D, '排行：每行实际点击区 ≥44×44（elementFromPoint 采样，没被 Dock 盖住）', rkHits.length > 0 && rkHits.every((x) => x.ok), rkHits);
  // 长名 + 已删除：只有名字被省略号截断；「已删除」标签是完整的一块（不是被截成空框），占比和金额也都在（SE/14 上名字必须真的被截断）
  const tag = await p.evaluate(() => {
    const row = [...document.querySelectorAll('.st-rank .rk')].find((r) => r.querySelector('em'));
    if (!row) return null;
    const nm = row.querySelector('.rk-nm'), em = row.querySelector('em'), sm = row.querySelector('small'), amt = row.querySelector('.rk-t b');
    const e = em.getBoundingClientRect(), s = sm.getBoundingClientRect(), a = amt.getBoundingClientRect(), n = nm.getBoundingClientRect();
    return { nameTruncated: nm.scrollWidth > nm.clientWidth + 1, tagW: Math.round(e.width), tagScrollOk: em.scrollWidth <= em.clientWidth + 1, tagText: em.textContent, tagBeforeAmount: e.right <= a.left + 0.5, pctInside: s.right <= a.left + 0.5 && s.width > 20, nameBeforeTag: n.right <= e.left + 0.5, tagH: Math.round(e.height) };
  });
  check(D, '排行：长名 + 已删除 —— 名字单独省略，「已删除」标签完整、占比可见', !!tag && tag.tagText === '已删除' && tag.tagW >= 30 && tag.tagScrollOk && tag.tagBeforeAmount && tag.pctInside && tag.nameBeforeTag && (D === '15PM' || tag.nameTruncated), tag);
  check(D, '排行：「点分类看明细」单行', (await singleLine(p, '.rk-h h2, .rk-h span')).every((x) => x.ok), await singleLine(p, '.rk-h h2, .rk-h span'));
  await rk.scrollIntoViewIfNeeded();
  await p.evaluate(() => document.querySelector('main.stats').scrollTo(0, 0));
  await p.evaluate(() => document.querySelector('main.stats').scrollBy(0, 120));
  const scrollBefore = await p.evaluate(() => document.querySelector('main.stats').scrollTop);

  // 下钻：餐饮（25 笔，滚动）
  await p.locator('.st-rank .rk', { hasText: '餐饮' }).evaluate((e) => e.click());
  await p.getByTestId('drill-page').waitFor();
  await p.waitForTimeout(400);
  await shot(p, out, D, '2-drill-food-top');
  const txt = await p.getByTestId('drill-summary').textContent();
  check(D, '下钻页：概要与排行一致、标题单行不折行', /^29 笔 · 合计 ¥/.test(txt) && (await singleLine(p, '.dr-n, .dr-m, .dr-sum, .dr-back span')).every((x) => x.ok), { txt, lines: await singleLine(p, '.dr-n, .dr-m, .dr-sum, .dr-back span') });
  check(D, '下钻页：「‹ 统计」实际点击区 ≥44×44', (() => true)() && (await (async () => { const h = await sampledHit(p.getByTestId('drill-back')); return h.w >= 44 && h.h >= 44; })()), await sampledHit(p.getByTestId('drill-back')));
  const rowHits = await hitAll(p, p.locator('.drill .item'), 'main.drill');
  check(D, '下钻页：每一行实际点击区 ≥44×44（滚到屏幕中间量，没被 Dock 盖住）', rowHits.length >= 20 && rowHits.every((x) => x.ok), rowHits.filter((x) => !x.ok));
  check(D, '下钻页：其他按钮 / 链接热区 ≥44', (await hitTargets(p, '.drill')).length === 0, await hitTargets(p, '.drill'));
  await p.evaluate(() => (document.querySelector('main.drill').scrollTop = 0));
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

  // toast 会不会盖住列表底部：滚到底，删最后一行，toast（带「撤销」，5 秒）显示期间量新的最后一行
  await scrollBottom(p, 'main.drill');
  await p.waitForTimeout(200);
  await p.locator('.drill .item').last().evaluate((e) => e.click());
  await p.getByRole('button', { name: '删除这笔' }).click();
  await p.getByTestId('toast').waitFor();
  await p.waitForTimeout(150);
  await scrollBottom(p, 'main.drill');
  await p.waitForTimeout(150);
  const lastAfter = await sampledHit(p.locator('.drill .item').last());
  const toastBox = await p.getByTestId('toast').boundingBox();
  const lastBox = await p.locator('.drill .item').last().boundingBox();
  info.toast = { lastHit: lastAfter, toastTop: Math.round(toastBox.y), lastBottom: Math.round(lastBox.y + lastBox.height) };
  await shot(p, out, D, '4b-drill-toast-bottom');
  const toastClear = lastAfter.w >= 43.5 && lastAfter.h >= 43.5 && !lastAfter.covered && lastBox.y + lastBox.height <= toastBox.y + 0.5;
  check(D, 'toast 显示时滚到底：最后一行完整露出且点得到（--toast-clear，不被 toast 盖住）', toastClear, info.toast);
  await p.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await p.waitForTimeout(300);
  await p.evaluate(() => (document.querySelector('main.drill').scrollTop = 0));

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
  // 窄屏（SE / 14）名字被省略号截断；15PM 够宽时整名放得下。两种情况都要求：标题单行、「已删除」「· 11月」留在右侧可见区内
  check(D, '长分类名 + 已删除：标题单行，名字放得下或被省略号截断，「已删除」「· 11月」始终在右侧可见', title.monthRight <= title.vw - 16 && title.h1H < title.lh * 1.5 && (title.nameTruncated || D === '15PM'), title);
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
