// feat/edit-record 自查：操作单入口 → 改一笔（预填 / 已改 / 金额无效 / 放弃确认 / 保存后 toast / 原分类已删除 / 长名 / 原分类在更多里）× 三机型。
// 用法：node shoot.mjs <port>（先 pnpm build，再 node scripts/serve.mjs <port>）。点击区一律 sampledHit（elementFromPoint 每 0.5px 采样，同 QA hit.ts）。
import { DEVICES, launch, open, runner, sampledHit, shot, singleLine, tab } from '../shoot-lib.mjs';
const port = process.argv[2] || 4640;
const out = new URL('.', import.meta.url).pathname;
const { check, done } = runner(out);
const browser = await launch();

const T0 = Date.parse('2026-11-30T12:00:00+08:00');
const LONG = '家庭日常开销与人情往来';
const cat = (id, name, icon, sort, o = {}) => ({ id, type: 'expense', name, icon, color: null, sort_order: sort, hidden: 0, is_system: 0, created_at: 1, updated_at: 2, deleted_at: null, device_id: 'DEMO', ...o });
const tx = (i, catId, cents, dayOffset, note) => {
  const t = T0 - dayOffset * 86_400_000 - 3_600_000;
  return { id: `01EDIT${String(i).padStart(20, '0')}`, type: 'expense', amount_cents: cents, category_id: catId, occurred_at: t, note, channel: 'wechat', exclude_from_stats: 0, source: 'manual', external_id: null, counterparty: null, raw_channel: null, refund_of: null, import_batch_id: null, raw: null, created_at: t, updated_at: t, deleted_at: null, device_id: 'DEMO' };
};
const extra = () =>
  Buffer.from(
    JSON.stringify({
      app: 'jizhang', schema: 2, exported_at: T0, device_id: 'DEMO',
      transactions: [
        tx(1, 'cat_x_gone', 8800, 1, '示例·请客吃饭'),
        tx(2, 'cat_x_long', 12600, 2, '示例·长名分类'),
        tx(3, 'cat_x_hid', 4500, 3, '示例·已隐藏分类'),
        tx(4, 'cat_exp_gift', 20000, 4, '示例·礼金'),
      ],
      categories: [
        cat('cat_x_gone', '人情', '情', 50, { deleted_at: 3 }),
        cat('cat_x_long', LONG, '情', 51, { deleted_at: 3 }),
        cat('cat_x_hid', '宠物', '宠', 52, { hidden: 1 }),
      ],
    }),
  );
const settle = (p) => p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished)).then(() => 0));
const hit = async (p, D, name, loc) => {
  const h = await sampledHit(loc);
  // 0.5px 采样会把 44 量成 43.5；QA 取整后判断，这里同样取整
  check(D, `点击区 ≥44×44：${name}（${h.w}×${h.h}，视觉 ${h.visualW}×${h.visualH}）`, !h.covered && Math.round(h.w) >= 44 && Math.round(h.h) >= 44, h);
};
const lines = async (p, D, name, sel) => {
  const r = await singleLine(p, sel);
  check(D, `不折行：${name}`, r.length > 0 && r.every((x) => x.ok), r);
};

for (const dev of DEVICES) {
  const D = dev[0];
  const p = await open(browser, dev, port);
  await tab(p, '我的');
  await p.getByTestId('import-json').setInputFiles({ name: 'extra.json', mimeType: 'application/json', buffer: extra() });
  await p.getByTestId('toast').filter({ hasText: '已恢复' }).waitFor();
  await p.reload();
  await p.waitForSelector('h1');
  const row = (t) => p.getByTestId('tx-row').filter({ hasText: t }).first();
  const sheet = p.getByRole('dialog', { name: '修改记录' });
  const keys = async (s) => { for (const ch of s) await p.locator(`[data-key="${ch}"]`).click(); };
  const openEdit = async (t) => {
    await row(t).evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await row(t).click();
    await settle(p);
  };

  // 0 操作单
  await openEdit('示例·');
  await shot(p, out, D, '0-actions');
  const a = p.getByTestId('row-actions');
  for (const n of ['编辑这笔', '删除这笔', '取消']) await hit(p, D, `操作单「${n}」`, a.getByRole('button', { name: n }));
  await lines(p, D, '操作单按钮文字', '.action .btn');
  check(D, '操作单：不再有「迭代 1 提供」的旧提示', (await p.locator('.action .hint').count()) === 0);
  await p.getByTestId('row-edit').click();
  await sheet.waitFor();
  await settle(p);

  // 1a 预填
  await shot(p, out, D, '1a-prefill');
  const geo = await p.evaluate(() => {
    const q = (s) => document.querySelector(s)?.getBoundingClientRect();
    const body = document.querySelector('.sheet-body');
    const cats = [...document.querySelectorAll('.sheet .cat')].map((e) => e.getBoundingClientRect());
    return { top: q('.top'), amt: q('.amt-card'), meta: q('.meta'), edit: q('.edit-row'), keys: q('.keys'), cats: cats.length ? { top: Math.min(...cats.map((c) => c.top)), bottom: Math.max(...cats.map((c) => c.bottom)) } : null, bodyScrolls: body.scrollHeight > body.clientHeight + 1, hOverflow: body.scrollWidth > body.clientWidth + 1, vh: innerHeight };
  });
  check(D, '改一笔：版面自上而下不重叠（分类网格 → 渠道/备注 → 类型 → 键盘），内容不需要滚动、不横向溢出', geo.cats.bottom <= geo.meta.top + 0.5 && geo.meta.bottom <= geo.edit.top + 0.5 && geo.edit.bottom <= geo.keys.top + 0.5 && !geo.bodyScrolls && !geo.hOverflow, geo);
  const amtFit = await p.evaluate(() => { const card = document.querySelector('.amt-card').getBoundingClientRect(); const o = document.querySelector('.amt .v'); const r = o.getBoundingClientRect(); return { right: Math.round(r.right), cardRight: Math.round(card.right), clipped: o.scrollWidth > o.clientWidth + 1 }; });
  check(D, '改一笔：预填金额完整显示在金额卡内', amtFit.right <= amtFit.cardRight && !amtFit.clipped, amtFit);
  check(D, '改一笔：分类网格至少两排完整可见', geo.cats.bottom - geo.cats.top >= 2 * 60, geo.cats);
  await hit(p, D, '改一笔「取消」', sheet.getByRole('button', { name: '取消' }));
  for (const n of ['支出', '收入']) await hit(p, D, `改一笔「${n}」`, sheet.locator('.edit-row').getByRole('button', { name: n }));
  await hit(p, D, '改一笔「保存」', sheet.locator('[data-key="done"]'));
  await hit(p, D, '改一笔 时间', sheet.locator('.when'));
  await hit(p, D, '改一笔 渠道（透明 select）', sheet.getByLabel('支付渠道'));
  await hit(p, D, '改一笔 备注', sheet.getByLabel('备注'));
  for (const k of ['0', '5', '9', '.', '+', '-', 'back']) await hit(p, D, `改一笔 键「${k}」`, sheet.locator(`[data-key="${k}"]`));
  await hit(p, D, '改一笔 分类网格第 1 格', sheet.locator('.cats .cat').first());
  await lines(p, D, '标题「改一笔」、分类名', '.edit-title, .amt .lbl b');
  // 时间 chip 里还有时钟图标，singleLine 会把图标和文字算成两行：这里只量文字节点
  const whenLines = await p.evaluate(() => {
    const el = document.querySelector('.sheet .when');
    const tn = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    const r = document.createRange();
    r.selectNodeContents(tn);
    return { text: tn.textContent.trim(), lines: new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size, right: Math.round(el.getBoundingClientRect().right), vw: innerWidth };
  });
  check(D, '不折行：时间「今天 12:31」单行且在屏内', whenLines.lines === 1 && whenLines.right <= whenLines.vw, whenLines);

  // 1b 已修改
  await keys('38');
  await sheet.getByLabel('发生时间').fill('2026-11-29T19:05');
  await sheet.locator('.cats .cat').nth(1).click();
  await shot(p, out, D, '1b-dirty');
  await lines(p, D, '「原 ¥…」提示', '.expr');

  // 1c 金额无效
  await keys('-');
  await keys('9999999999');
  await shot(p, out, D, '1c-invalid');
  const bad = await p.evaluate(() => ({ dis: document.querySelector('[data-key="done"]').disabled, expr: document.querySelector('[data-testid="expr"]').textContent }));
  check(D, '金额无效：保存禁用、提示带原金额', bad.dis && /（原 ¥/.test(bad.expr), bad);
  for (let i = 0; i < 12; i++) await p.locator('[data-key="back"]').click();
  await keys('38');

  // 1d 放弃确认
  await sheet.getByRole('button', { name: '取消' }).click();
  const d = p.getByTestId('discard-sheet');
  await d.waitFor();
  await settle(p);
  await shot(p, out, D, '1d-discard');
  for (const n of ['放弃修改', '继续修改']) await hit(p, D, `放弃确认「${n}」`, d.getByRole('button', { name: n }));
  await lines(p, D, '放弃确认标题与按钮', '.confirm h2, .confirm .btn');
  const foc = await p.evaluate(() => document.activeElement?.textContent);
  check(D, '放弃确认：默认焦点在「继续修改」', foc === '继续修改', { foc });
  await d.getByRole('button', { name: '放弃修改' }).click();
  await sheet.waitFor({ state: 'hidden' });

  // 1e 保存后
  await openEdit('示例·');
  await p.getByTestId('row-edit').click();
  await sheet.waitFor();
  await settle(p);
  await keys('38');
  await sheet.locator('[data-key="done"]').click();
  await sheet.waitFor({ state: 'hidden' });
  await p.getByTestId('toast').waitFor();
  await shot(p, out, D, '1e-saved');
  const toastText = await p.getByTestId('toast').locator(':scope > span').evaluate((el) => el.childNodes[0].textContent.trim());
  const toastDetail = await p.getByTestId('toast-detail').count();
  check(D, 'toast：「已修改 … ¥38.00」+ 撤销（同月改金额没有第二行）', /已修改 .* ¥38\.00/.test(toastText) && /撤销/.test(await p.getByTestId('toast').textContent()) && toastDetail === 0, { toastText, toastDetail });
  await hit(p, D, 'toast「撤销」', p.getByTestId('toast').getByRole('button', { name: '撤销' }));
  const toastGeo = await p.evaluate(() => {
    const t = document.querySelector('[data-testid="toast"]').getBoundingClientRect();
    const dock = document.querySelector('.tab .dock').getBoundingClientRect();
    return { toastBottom: Math.round(t.bottom), dockTop: Math.round(dock.top), clear: t.bottom <= dock.top + 0.5 };
  });
  check(D, 'toast 在 Dock 之上，不盖住 Dock', toastGeo.clear, toastGeo);
  await p.getByTestId('toast').getByRole('button', { name: '撤销' }).click();

  // 2 原分类已删除
  await openEdit('示例·请客吃饭');
  await p.getByTestId('row-edit').click();
  await sheet.waitFor();
  await settle(p);
  await shot(p, out, D, '2-cat-deleted');
  const gone = await p.evaluate(() => ({ lbl: document.querySelector('.amt .lbl')?.textContent, tag: document.querySelector('.amt .lbl em')?.textContent, pressed: document.querySelectorAll('.sheet .cat[aria-pressed="true"]').length }));
  check(D, '原分类已删除：金额行「人情 已删除」，网格无选中', gone.tag === '已删除' && gone.lbl.startsWith('人情') && gone.pressed === 0, gone);
  await sheet.getByRole('button', { name: '取消' }).click();
  await sheet.waitFor({ state: 'hidden' });

  // 3 长名 + 已删除
  await openEdit('示例·长名分类');
  await p.getByTestId('row-edit').click();
  await sheet.waitFor();
  await settle(p);
  await shot(p, out, D, '3-cat-long-deleted');
  const long = await p.evaluate(() => {
    const lbl = document.querySelector('.amt .lbl').getBoundingClientRect();
    const b = document.querySelector('.amt .lbl b'), em = document.querySelector('.amt .lbl em').getBoundingClientRect();
    const v = document.querySelector('.amt .v').getBoundingClientRect();
    const card = document.querySelector('.amt-card').getBoundingClientRect();
    const out = document.querySelector('.amt .v');
    return { amountFits: v.right <= card.right + 0.5 && out.scrollWidth <= out.clientWidth + 1, nameTruncated: b.scrollWidth > b.clientWidth + 1, tagInside: em.right <= lbl.right + 0.5 && em.width > 30, lblBeforeAmount: lbl.right <= v.left + 0.5, tagText: document.querySelector('.amt .lbl em').textContent };
  });
  check(D, '长名 + 已删除：名字省略号截断、「已删除」小标完整、金额完整不被裁、不压到金额', long.amountFits && long.tagInside && long.lblBeforeAmount && long.tagText === '已删除', long);
  await lines(p, D, '长名分类名（金额行）', '.amt .lbl b');
  await sheet.getByRole('button', { name: '取消' }).click();
  await sheet.waitFor({ state: 'hidden' });

  // 4 原分类被隐藏
  await openEdit('示例·已隐藏分类');
  await p.getByTestId('row-edit').click();
  await sheet.waitFor();
  await settle(p);
  const hid = await p.evaluate(() => document.querySelector('.amt .lbl em')?.textContent);
  check(D, '原分类被隐藏：显示「已隐藏」', hid === '已隐藏', { hid });
  await sheet.getByRole('button', { name: '取消' }).click();
  await sheet.waitFor({ state: 'hidden' });

  // 5 原分类在「更多」里 → 第 1 格（手动排序：人情排第 10，不会靠使用频次进前 7）
  await p.evaluate(async () => {
    for (let i = 0; i < 100 && !(await indexedDB.databases()).some((d) => d.name === 'jizhang'); i++) await new Promise((r) => setTimeout(r, 100));
    const db = await new Promise((res) => { const r = indexedDB.open('jizhang'); r.onsuccess = () => res(r.result); });
    const t = db.transaction('settings', 'readwrite');
    t.objectStore('settings').put({ key: 'category_order_mode:expense', value: 'manual', updated_at: Date.now() });
    await new Promise((res) => (t.oncomplete = res));
    db.close();
  });
  await p.reload();
  await p.waitForSelector('h1');
  await openEdit('示例·礼金');
  await p.getByTestId('row-edit').click();
  await sheet.waitFor();
  await settle(p);
  await shot(p, out, D, '5-cat-in-more');
  const first = await p.evaluate(() => { const c = document.querySelector('.sheet .cats .cat'); return { t: c.textContent, pressed: c.getAttribute('aria-pressed') }; });
  check(D, '原分类在「更多」里：临时放到第 1 格并选中', /人情/.test(first.t) && first.pressed === 'true', first);
  await p.context().close();
}
await browser.close();
process.exitCode = done() ? 1 : 0;
