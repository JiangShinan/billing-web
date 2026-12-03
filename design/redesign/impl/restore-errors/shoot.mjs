// fix/restore-errors 自查：toast 不盖 Dock、「知道了」≥44、英雄区/记一笔金额不溢出、统计「今天」不单字折行。
// 用法：node shoot.mjs <port>（先 pnpm build，再 node scripts/serve.mjs <port>）。点击区 = sampledHit。
import { writeFileSync } from 'node:fs';
import { DEVICES, launch, open, runner, sampledHit, shot, singleLine, tab } from '../shoot-lib.mjs';

const port = process.argv[2] || 4482;
const out = new URL('.', import.meta.url).pathname;
const { check, done } = runner(out);
const T0 = Date.parse('2026-11-30T12:40:00+08:00');
const MAX = 999_999_999; // ¥9,999,999.99

const cat = (id, type, name, icon, sort) => ({
  id, type, name, icon, color: null, sort_order: sort, hidden: 0, is_system: 0,
  created_at: 1, updated_at: 1, deleted_at: null, device_id: 'DEMO',
});
const tx = (i, catId, cents, iso, note, type = 'expense') => {
  const t = Date.parse(iso + '+08:00');
  return {
    id: `01FIXRE${String(i).padStart(19, '0')}`, type, amount_cents: cents, category_id: catId, occurred_at: t,
    note, channel: 'wechat', exclude_from_stats: 0, source: 'manual', external_id: null, counterparty: null,
    raw_channel: null, refund_of: null, import_batch_id: null, raw: null, created_at: t, updated_at: t,
    deleted_at: null, device_id: 'DEMO',
  };
};
const extra = () =>
  Buffer.from(
    JSON.stringify({
      app: 'jizhang', schema: 2, exported_at: T0, device_id: 'DEMO',
      transactions: [
        tx(1, 'cat_exp_food', MAX, '2026-11-30T12:00:00', '示例·上限支出'),
        tx(2, 'cat_inc_salary', MAX, '2026-11-15T10:00:00', '示例·上限收入', 'income'),
      ],
      categories: [],
    }),
  );

const settle = (p) =>
  p.evaluate(() =>
    Promise.all(
      document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished),
    ).then(() => 0),
  );
const boxFit = (p, sel) =>
  p.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return { ok: false, reason: 'missing' };
    const r = el.getBoundingClientRect();
    const parent = el.parentElement.getBoundingClientRect();
    const clipped = el.scrollWidth > el.clientWidth + 1;
    const overflowsParent = r.right > parent.right + 0.5 || r.left < parent.left - 0.5;
    const overflowsView = r.right > innerWidth + 0.5 || r.left < -0.5;
    return {
      ok: !clipped && !overflowsParent && !overflowsView,
      w: Math.round(r.width), h: Math.round(r.height),
      scrollW: el.scrollWidth, clientW: el.clientWidth,
      clipped, overflowsParent, overflowsView,
      text: el.textContent.trim().slice(0, 24),
    };
  }, sel);

const browser = await launch();
const metrics = {};

for (const dev of DEVICES) {
  const D = dev[0];
  const p = await open(browser, dev, port);
  await tab(p, '我的');
  await p.getByTestId('import-json').setInputFiles({ name: 'extra.json', mimeType: 'application/json', buffer: extra() });
  await p.getByTestId('toast').filter({ hasText: '已恢复' }).waitFor();
  await p.reload();
  await p.waitForSelector('h1');

  // ---------- 1. 「我的」页 toast 在版本行滚出视口时，仍停在 Dock 上方，不盖「记」 ----------
  await tab(p, '我的');
  await p.evaluate(() => { document.querySelector('main.scroll').scrollTop = 0; });
  await p.waitForTimeout(200);
  // 粘性「有新版本」toast（版本行此时在视口外）
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('jz:need-refresh', { detail: () => {} })));
  const toast = p.getByTestId('toast');
  await toast.waitFor();
  await settle(p);
  const toastGeo = await p.evaluate(() => {
    const t = document.querySelector('[data-testid="toast"]').getBoundingClientRect();
    const dock = document.querySelector('.tab .dock').getBoundingClientRect();
    const rec = document.querySelector('[data-testid="fab"]').getBoundingClientRect();
    const ver = document.querySelector('[data-testid="app-version"]').getBoundingClientRect();
    const hit = document.elementFromPoint(rec.left + rec.width / 2, rec.top + rec.height / 2);
    return {
      toastBottom: Math.round(t.bottom),
      dockTop: Math.round(dock.top),
      recTop: Math.round(rec.top),
      clearDock: t.bottom <= dock.top + 0.5,
      clearFab: t.bottom <= rec.top + 0.5,
      fabCenterHit: hit && (hit.closest('[data-testid="fab"]') ? 'fab' : hit.className),
      versionTop: Math.round(ver.top),
      vh: innerHeight,
      versionOffscreen: ver.top >= innerHeight,
    };
  });
  check(D, '我的（滚动位置 0）：toast 在 Dock 和「记」之上，不拦截记一笔', toastGeo.clearDock && toastGeo.clearFab && toastGeo.fabCenterHit === 'fab', toastGeo);
  await shot(p, out, D, '1-me-toast-over-dock');
  const undoHit = await sampledHit(toast.getByRole('button', { name: '刷新' }));
  check(D, `toast「刷新」点击区 ≥44×44（${undoHit.w}×${undoHit.h}）`, !undoHit.covered && Math.round(undoHit.w) >= 44 && Math.round(undoHit.h) >= 44, undoHit);
  // 关掉这条 toast，避免后面挡画面
  await toast.getByRole('button', { name: '刷新' }).evaluate((el) => el.click());
  await toast.waitFor({ state: 'hidden' }).catch(() => {});

  // ---------- 2. 错误条「知道了」≥44×44 ----------
  await p.getByTestId('import-json').setInputFiles({
    name: 'not-json.json',
    mimeType: 'application/json',
    buffer: Buffer.from('this is not json'),
  });
  const bar = p.getByTestId('errbar');
  await bar.waitFor();
  await settle(p);
  const okBtn = bar.getByRole('button', { name: '知道了' });
  const errHit = await sampledHit(okBtn);
  const errBox = await okBtn.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
  });
  check(D, `错误条「知道了」盒子和实际点击区 ≥44×44（盒 ${errBox.w}×${errBox.h}，点 ${errHit.w}×${errHit.h}）`, errBox.w >= 44 && errBox.h >= 44 && !errHit.covered && Math.round(errHit.w) >= 44 && Math.round(errHit.h) >= 44, { errBox, errHit });
  await shot(p, out, D, '2-errbar');
  await okBtn.click();

  // ---------- 3. 英雄区金额在上限时不溢出 ----------
  await tab(p, '明细');
  await p.waitForSelector('[data-testid="sum-expense"]');
  await settle(p);
  const hero = {
    expense: await boxFit(p, '[data-testid="sum-expense"]'),
    income: await boxFit(p, '[data-testid="sum-income"]'),
    balance: await boxFit(p, '[data-testid="sum-balance"]'),
  };
  check(D, '明细英雄区：上限金额（¥9,999,999.99）支出 / 收入 / 结余都不溢出卡片或视口', hero.expense.ok && hero.income.ok && hero.balance.ok, hero);
  await shot(p, out, D, '3-hero-max');

  // ---------- 6. 环图页脚「5/30 天」在极端金额下「天」不单独掉行 ----------
  await tab(p, '统计');
  await p.locator('.st-ov-f .days').waitFor();
  await p.locator('.st-ov-f').scrollIntoViewIfNeeded();
  await settle(p);
  const footer = await p.evaluate(() => {
    const wrap = document.querySelector('.st-ov-f');
    const days = wrap?.querySelector('.days');
    if (!wrap || !days) return { ok: false, reason: 'missing' };
    const range = document.createRange();
    range.selectNodeContents(days);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0);
    const lines = new Set(rects.map((r) => Math.round(r.top))).size;
    const p2 = wrap.querySelectorAll('p')[1];
    range.selectNodeContents(p2);
    const prects = [...range.getClientRects()].filter((r) => r.width > 0);
    const byTop = new Map();
    for (const r of prects) {
      const k = Math.round(r.top);
      byTop.set(k, (byTop.get(k) || '') + (document.caretPositionFromPoint ? '' : ''));
    }
    // 用行框宽判断末行是不是只有一个字那么窄
    const tops = [...new Set(prects.map((r) => Math.round(r.top)))].sort((a, b) => a - b);
    const lastTop = tops[tops.length - 1];
    const lastW = prects.filter((r) => Math.round(r.top) === lastTop).reduce((w, r) => w + r.width, 0);
    return {
      ok: lines === 1 && /\d+\/\d+\s*天/.test(days.textContent || '') && lastW > 24,
      daysText: days.textContent.trim(),
      daysLines: lines,
      lastLineWidth: Math.round(lastW),
      paraLines: tops.length,
      paraText: p2.textContent.replace(/\s+/g, ' ').trim(),
      className: wrap.className,
    };
  });
  check(D, '环图页脚「5/30 天」整段 nowrap，「天」不单独掉到下一行（.st-ov-f 未改）', footer.ok && footer.className === 'st-ov-f', footer);
  await shot(p, out, D, '6-donut-footer');

  // ---------- 5. 统计页「今天」在极端金额下不单字折行（日柱状图热区不改） ----------
  await p.locator('.st-info .dt').waitFor();
  await p.locator('.st-info').scrollIntoViewIfNeeded();
  await settle(p);
  const today = await singleLine(p, '.st-info .dt');
  const todayText = await p.locator('.st-info .dt').textContent();
  // 只锁日期行：原来是「今天」末字「天」单独折到下一行。金额侧字数随数据变，不在本项。
  check(D, '统计「今天」日期行单行，不把「天」拆到下一行', today.length === 1 && today[0].ok && today[0].lines === 1 && /今天/.test(todayText), { todayText, today });
  await shot(p, out, D, '5-stats-today');

  // ---------- 4. 记一笔金额在 12 位数字时不溢出（QA：iPhone 14 曾溢出 21px） ----------
  await p.getByTestId('fab').click();
  const sheet = p.getByTestId('sheet');
  await sheet.waitFor();
  await settle(p);
  // 触发算式预览，走 formatMoney 得到 12 位分组「1,235,667.39」（QA：iPhone 14 上 .m 曾溢出 21px）
  for (const ch of '1235667.39+0') {
    await p.locator(`[data-key="${ch}"]`).click();
  }
  const amt = await boxFit(p, '[data-testid="amount"]');
  const amtClass = await p.getByTestId('amount').getAttribute('class');
  check(D, '记一笔：分组金额 ¥1,235,667.39 完整显示在金额卡内', amt.ok && /1,235,667\.39/.test(amt.text), { amt, amtClass });
  await shot(p, out, D, '4-sheet-amount');
  for (let i = 0; i < 20; i++) await p.locator('[data-key="back"]').click();
  for (const ch of '9999999.99+0') {
    await p.locator(`[data-key="${ch}"]`).click();
  }
  const amtMax = await boxFit(p, '[data-testid="amount"]');
  check(D, '记一笔：上限分组 ¥9,999,999.99 完整显示在金额卡内', amtMax.ok && /9,999,999\.99/.test(amtMax.text), amtMax);
  await p.getByRole('button', { name: '取消' }).click();
  await sheet.waitFor({ state: 'hidden' });

  metrics[D] = { toastGeo, errBox, errHit, hero, footer, today, amt, amtMax };
  await p.context().close();
}

await browser.close();
writeFileSync(`${out}/geometry-report.json`, JSON.stringify((await import('node:fs')).readFileSync ? metrics : metrics, null, 1));
writeFileSync(new URL('./metrics.json', import.meta.url), JSON.stringify(metrics, null, 1));
process.exitCode = done() ? 1 : 0;
