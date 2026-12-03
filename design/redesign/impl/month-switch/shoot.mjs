// 切换月份 + 日柱吸附：三机型自查（SE 375×667 safe 0/0、14 390×844 safe 47/34、15PM 430×932 safe 59/34）。
// 用法：node shoot.mjs <port>（静态服务 app/dist，私有端口，不要用 4173）。合成数据：demo.json（11 月）+ 下面的 EXTRA（10 月、1 月、2025-12）。
import { DEVICES, demo, launch, open, tab, shot, sampledHit, singleLine, runner } from '../shoot-lib.mjs';
import { writeFileSync } from 'node:fs';

const PORT = process.argv[2] || '4492';
const OUT = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const { check, done } = runner(OUT);
const metrics = {};

const EXTRA = [
  ['2026-10-05T12:00:00', 'cat_exp_food', 402680, 'expense', '示例·十月大餐'],
  ['2026-10-20T19:00:00', 'cat_exp_shopping', 999999900, 'expense', '示例·十月大额（单元格不溢出）'],
  ['2026-10-10T09:00:00', 'cat_inc_salary', 1200000, 'income', '示例·十月工资'],
  ['2026-01-15T12:00:00', 'cat_exp_food', 12300, 'expense', '示例·一月'],
  ['2025-12-31T20:00:00', 'cat_exp_food', 7700, 'expense', '示例·去年年底'],
];
async function addExtra(p) {
  await p.evaluate(async (rows) => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('jizhang');
      r.onsuccess = () => res(r.result);
    });
    const tx = db.transaction('transactions', 'readwrite');
    rows.forEach(([iso, cat, cents, type, note], i) => {
      const t = Date.parse(iso + '+08:00');
      tx.objectStore('transactions').put({
        id: `01SHOOT${String(i).padStart(19, '0')}`, type, amount_cents: cents, category_id: cat, occurred_at: t, note,
        channel: 'wechat', exclude_from_stats: 0, source: 'manual', external_id: null, counterparty: null, raw_channel: null,
        refund_of: null, import_batch_id: null, raw: null, created_at: t, updated_at: t, deleted_at: null, device_id: 'SHOOT',
      });
    });
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  }, EXTRA);
  await p.reload();
  await p.waitForSelector('h1');
}

const hit = async (dev, name, loc) => {
  const h = await sampledHit(loc);
  check(dev, `热区 ${name} ≥44×44`, !h.covered && h.w >= 44 && h.h >= 44, h);
  return h;
};
const box = (loc) => loc.evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; });
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

const browser = await launch();
for (const dev of DEVICES) {
  const [name, W] = dev;
  const p = await open(browser, dev, PORT);
  await addExtra(p);
  const dock = () => p.evaluate(() => { const d = document.querySelector('.dock').getBoundingClientRect(); const r = document.querySelector('.dock .rec').getBoundingClientRect(); return Math.min(d.top, r.top); });
  const title = p.getByTestId('month-title');
  const prev = p.getByRole('button', { name: '上个月', exact: true });
  const next = p.getByRole('button', { name: '下个月', exact: true });

  // ---- 明细：本月 ----
  await shot(p, OUT, name, 'ledger-cur');
  await hit(name, '明细 月份标题', title);
  await hit(name, '明细 ‹', prev);
  check(name, '明细本月 › 禁用、没有「回到本月」', (await next.isDisabled()) && (await p.getByTestId('month-back-cur').count()) === 0);
  check(name, '明细标题不折行', (await singleLine(p, '.hd-led h1 .mt-h')).every((x) => x.ok), await singleLine(p, '.hd-led h1 .mt-h'));

  // ---- 明细：历史月（标题 + ‹ › + 回到本月 同排，SE 最窄） ----
  await prev.click();
  await p.waitForTimeout(300);
  await shot(p, OUT, name, 'ledger-oct');
  const back = p.getByTestId('month-back-cur');
  await hit(name, '明细(历史月) 月份标题', title);
  await hit(name, '明细(历史月) ‹', prev);
  await hit(name, '明细(历史月) ›', next);
  await hit(name, '明细(历史月) 回到本月', back);
  const tb = await box(title), bb = await box(back), nb = await box(next), pb = await box(prev);
  check(name, '明细(历史月) 标题与右侧按钮不重叠', tb.r <= pb.l - 0.5 && (bb.l >= tb.r || bb.r <= tb.l), { title: tb, back: bb, prev: pb, next: nb });
  check(name, '明细(历史月) 右侧不超出屏幕', nb.r <= W + 0.5, { nextRight: nb.r, W });
  const lines = [...(await singleLine(p, '.hd-led h1 .mt-h')), ...(await singleLine(p, '.msw-back span'))];
  check(name, '明细(历史月) 头部不折行', lines.every((x) => x.ok), lines);
  check(name, '明细(历史月) 无横向溢出', await noOverflow(p));
  metrics[name] = { ...(metrics[name] || {}), ledgerOct: { title: tb, back: bb, prev: pb, next: nb } };

  // ---- 月份面板 ----
  await title.click();
  const grid = p.getByTestId('month-grid');
  await grid.waitFor();
  await p.waitForTimeout(450);
  await shot(p, OUT, name, 'grid-oct');
  const gb = await box(grid);
  const dk = await dock();
  check(name, '面板整块在屏幕内、不被 Dock 挡（面板盖在 Dock 之上）', gb.b <= (await p.evaluate(() => innerHeight)) + 0.5 && gb.t >= 0, { panel: gb, dockTop: dk });
  const topEl = await p.evaluate(() => { const g = document.querySelector('[data-testid="month-grid"]').getBoundingClientRect(); const e = document.elementFromPoint(g.left + g.width / 2, g.bottom - 6); return !!e?.closest('[data-testid="month-grid"]'); });
  check(name, '面板底部可点（Dock 没盖在上面）', topEl);
  for (const m of ['2026-01', '2026-09', '2026-10', '2026-11', '2026-12']) {
    const c = grid.locator(`[data-month="${m}"]`);
    if (m === '2026-12') {
      // 未来月：不可点，只要求视觉不小于 44
      const h = await sampledHit(c);
      check(name, `格子 ${m}（未来，不可点）尺寸 ≥44`, h.visualW >= 44 && h.visualH >= 44, h);
    } else await hit(name, `格子 ${m}`, c);
  }
  await hit(name, '面板 上一年', grid.getByRole('button', { name: '上一年' }));
  await hit(name, '面板 关闭', grid.locator('.mg-close'));
  await hit(name, '面板 回到本月', p.getByTestId('month-grid-cur'));
  const cellLines = await singleLine(p, '.mg-cell .mn, .mg-cell .ms, .mg-tag, .mg-year b, .mg-cur');
  check(name, '面板文字都单行（含 ¥10,000,000 的格子）', cellLines.every((x) => x.ok), cellLines.filter((x) => !x.ok));
  const cellOverflow = await p.evaluate(() => [...document.querySelectorAll('.mg-cell')].filter((c) => c.scrollWidth > c.clientWidth + 0.5).map((c) => c.dataset.month));
  check(name, '格子内容不溢出格子', cellOverflow.length === 0, cellOverflow);
  check(name, '面板无横向溢出', await noOverflow(p));
  // 上一年
  await grid.getByRole('button', { name: '上一年' }).click();
  await p.waitForTimeout(250);
  await shot(p, OUT, name, 'grid-2025');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(250);
  // 空月份
  await title.click();
  await p.getByTestId('month-grid').locator('[data-month="2026-09"]').click();
  await p.waitForTimeout(400);
  await shot(p, OUT, name, 'ledger-empty-sep');
  check(name, '空月份提示「9 月没有记录」', (await p.getByText('9 月没有记录').count()) > 0);
  const ek = await p.getByTestId('empty').count();
  check(name, '空月份提示不被 Dock 挡', ek === 0 || (await box(p.getByTestId('empty').first())).b <= (await dock()) + 0.5);

  // ---- 统计：胶囊标题 + 日柱吸附 ----
  await title.isVisible();
  await p.getByTestId('month-back-cur').click();
  await tab(p, '统计');
  await p.waitForTimeout(700);
  const st = p.getByTestId('month-title');
  await shot(p, OUT, name, 'stats-cur');
  await hit(name, '统计 月份标题', st);
  await hit(name, '统计 ‹', prev);
  check(name, '统计标题不折行', (await singleLine(p, '.msw .mt')).every((x) => x.ok), await singleLine(p, '.msw .mt'));
  await prev.click();
  await p.waitForTimeout(500);
  await shot(p, OUT, name, 'stats-oct');
  await hit(name, '统计(历史月) 回到本月', p.getByTestId('month-back-cur'));
  await hit(name, '统计(历史月) ›', next);
  await hit(name, '统计(历史月) 月份标题', st);
  const sb = await box(next), tt = await box(st);
  check(name, '统计(历史月) 头部不折行、不超屏', (await singleLine(p, '.msw .mt, .msw-back span')).every((x) => x.ok) && sb.r <= W + 0.5, { sb, tt });
  await p.getByTestId('month-back-cur').click();
  await p.waitForTimeout(500);

  // 日柱（11 月，今天 30 日）
  const bars = p.locator('.bars');
  await bars.scrollIntoViewIfNeeded();
  await p.waitForTimeout(600);
  const b = await bars.boundingBox();
  const colW = (b.width - 29 * 2) / 30;
  const pitch = colW + 2;
  const info = () => p.locator('.st-info .dt').innerText();
  const cx = (d) => b.x + pitch * (d - 1) + colW / 2;
  await p.touchscreen.tap(cx(7), b.y + b.height - 6);
  const t7 = await info();
  check(name, '日柱：点第 7 根柱 → 7 日', /11月7日/.test(t7), t7);
  const gx = Math.round(b.x + pitch * 11 + colW + 1); // 12/13 之间的缝
  await p.touchscreen.tap(gx, b.y + b.height - 6);
  const tg = await info();
  check(name, '日柱：点 12/13 之间的缝 → 12 或 13 日', /11月1[23]日/.test(tg), tg);
  await p.touchscreen.tap(cx(20), b.y + 4);
  const tt20 = await info();
  check(name, '日柱：点第 20 根上方空白 → 20 日', /11月20日/.test(tt20), tt20);
  await p.touchscreen.tap(b.x + 1, b.y + b.height / 2);
  const t1 = await info();
  check(name, '日柱：点最左边缘 → 1 日', /11月1日/.test(t1), t1);
  await p.touchscreen.tap(b.x + b.width - 1, b.y + b.height / 2);
  const tl = await info();
  check(name, '日柱：点最右边缘 → 今天 30 日', /11月30日/.test(tl), tl);
  await shot(p, OUT, name, 'stats-bars-snap');
  // 柱的实际点击区（高度整列；宽度 = 柱宽，由指针吸附补足到「缝」）
  const colHit = await sampledHit(p.locator('.bars .col').nth(14));
  const dx = await p.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e?.closest('.bars'); }, [gx, b.y + b.height / 2]);
  metrics[name] = { ...(metrics[name] || {}), bars: { width: b.width, col: colW, pitch, colHit, gapInsideBars: dx } };
  check(name, '日柱：缝落在 .bars 内（事件由 .bars 接住）', dx);
  check(name, '日柱：纵向高度 ≥44', colHit.h >= 44, colHit);
  check(name, '统计无横向溢出', await noOverflow(p));

  // ---- 保存到别的月：跳过去 + toast 第二行「已记到 10 月」 ----
  await tab(p, '明细');
  await p.waitForTimeout(300);
  await p.getByTestId('fab').click();
  await p.getByLabel('发生时间').fill('2026-10-08T09:30');
  await p.locator('[data-key="8"]').click();
  await p.locator('[data-key="done"]').click();
  const toast = p.getByTestId('toast');
  await toast.getByTestId('toast-detail').waitFor();
  await p.waitForTimeout(450);
  await p.screenshot({ path: `${OUT}/${name}-toast-detail.png` });
  const det = await toast.getByTestId('toast-detail').innerText();
  check(name, '保存到 10 月：跳到十月，toast 第二行「已记到 10 月」', det === '已记到 10 月' && (await p.getByRole('heading', { name: /十月/ }).count()) > 0, { det });
  const tbx = await box(toast);
  const dTop = await dock();
  check(name, 'toast 在 Dock 之上', tbx.b <= dTop + 0.5, { toast: tbx, dockTop: dTop });
  await hit(name, 'toast 撤销', toast.getByRole('button', { name: '撤销' }));
  const tl2 = await singleLine(p, '[data-testid="toast"] small');
  const tl1 = await toast.evaluate((el) => { const s = el.querySelector('span'); const r = document.createRange(); r.setStart(s.firstChild, 0); r.setEnd(s.firstChild, s.firstChild.length); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; });
  check(name, 'toast 两行各自不折行', tl1 === 1 && tl2.every((x) => x.ok), { firstLineRows: tl1, tl2 });
  metrics[name] = { ...(metrics[name] || {}), toast: { box: tbx, dockTop: dTop } };
  await p.context().close();
}
await browser.close();
writeFileSync(`${OUT}/metrics.json`, JSON.stringify(metrics, null, 1));
process.exit(done() ? 1 : 0);
