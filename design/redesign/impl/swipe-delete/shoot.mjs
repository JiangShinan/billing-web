// feat/swipe-delete（rebase 到 2558aae + 点行直接改一笔）自查，三机型：
// 明细页和分类下钻页：点行 → 改一笔（没有操作单、面板里没有删除）；左滑停驻「删除」/ 过半松手即删；撤销 toast 不压 Dock；读屏删除；热区 = sampledHit（elementFromPoint）。
// 用法：node shoot.mjs <port>（先 pnpm build，再 node scripts/serve.mjs <port>）
import { writeFileSync } from 'node:fs';
import { DEVICES, launch, open, runner, sampledHit, shot, tab } from '../shoot-lib.mjs';
import { extra, lines, settle, swipe, swipeDel, toastGeo } from './lib.mjs';

const port = process.argv[2] || 4196;
const out = new URL('.', import.meta.url).pathname;
const { check, done } = runner(out);
const browser = await launch();
const metrics = {};
const ok44 = (h) => !h.covered && Math.round(h.w) >= 44 && Math.round(h.h) >= 44;

async function page(p, D, where, M) {
  const rows = p.getByTestId('tx-row');
  await rows.first().waitFor();
  await settle(p);
  const r = where === '明细' ? rows.filter({ hasText: '楼下兰州拉面' }).first() : rows.first();
  const tag = where === '明细' ? '' : 'drill-';
  M[where] = {};

  // 1. 点行 → 改一笔
  await r.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await settle(p);
  await r.click();
  const sheet = p.getByRole('dialog', { name: '修改记录' });
  await sheet.waitFor();
  await settle(p);
  const st = { actions: await p.getByTestId('row-actions').count(), delInSheet: await sheet.getByRole('button', { name: /删除/ }).count() };
  check(D, where + '：点行直接打开改一笔，没有操作单，面板里没有「删除」', st.actions === 0 && st.delInSheet === 0, st);
  const hs = {};
  for (const [n, loc] of [['取消', sheet.getByRole('button', { name: '取消' })], ['保存', sheet.locator('[data-key="done"]')], ['支出', sheet.locator('.edit-row').getByRole('button', { name: '支出' })]]) {
    hs[n] = await sampledHit(loc);
    check(D, where + '·改一笔「' + n + '」热区 ' + hs[n].w + '×' + hs[n].h, ok44(hs[n]), hs[n]);
  }
  await shot(p, out, D, tag + '1-tap-edit');
  await sheet.getByRole('button', { name: '取消' }).click();
  await sheet.waitFor({ state: 'hidden' });
  await settle(p);

  // 2. 左滑停驻
  await r.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await settle(p);
  await swipe(p, r, -80);
  const del = swipeDel(r);
  const text = (await del.textContent())?.trim();
  const hit = await sampledHit(del);
  const dk = await del.evaluate((el) => { const b = el.getBoundingClientRect(); const d = document.querySelector('.tab .dock').getBoundingClientRect(); const f = document.querySelector('[data-testid="fab"]').getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), clear: b.bottom <= Math.min(d.top, f.top) + 0.5 }; });
  check(D, where + '：左滑停驻「' + text + '」键 ' + dk.w + '×' + dk.h + '，热区 ' + hit.w + '×' + hit.h + '，不压 Dock', text === '删除' && ok44(hit) && dk.clear, { hit, dk });
  const sl = (await lines(p, '[data-testid="swipe-del"] span')).filter((x, i, a) => a.length === 1 || x.lines > 0);
  const openDel = await del.evaluate((el) => { const s = el.querySelector('span'); const range = document.createRange(); range.selectNodeContents(s); return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size; });
  sl.length = 0;
  sl.push({ text: text, lines: openDel, ok: openDel === 1 });
  check(D, where + '：「删除」键文字单行', sl.length > 0 && sl.every((x) => x.ok), sl);
  await shot(p, out, D, tag + '2-swipe-open');

  // 3. 点「删除」→ 撤销 toast
  const n0 = await rows.count();
  await del.click();
  await p.getByTestId('toast').waitFor();
  await settle(p);
  const tg = await toastGeo(p);
  const undo = p.getByTestId('toast').getByRole('button', { name: '撤销' });
  const uh = await sampledHit(undo);
  const n1 = await rows.count();
  check(D, where + '：删除后少一行，toast「' + tg.text + '」在 Dock 上方，「撤销」热区 ' + uh.w + '×' + uh.h, n1 === n0 - 1 && tg.clearDock && tg.clearBanner && ok44(uh) && /^已删除/.test(tg.text || ''), { tg, uh, n0, n1 });
  const tl = await lines(p, '[data-testid="toast"] span');
  check(D, where + '：toast 文字单行', tl.length > 0 && tl.every((x) => x.ok), tl);
  await shot(p, out, D, tag + '3-undo-toast');
  await undo.click();
  await p.waitForFunction((n) => document.querySelectorAll('[data-testid="tx-row"]').length === n, n0);
  await settle(p);

  // 4. 过半松手即删
  const r2 = where === '明细' ? rows.filter({ hasText: '楼下兰州拉面' }).first() : rows.first();
  await r2.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await settle(p);
  const box = await r2.boundingBox();
  await swipe(p, r2, -Math.ceil(box.width * 0.55), 12);
  await p.getByTestId('toast').filter({ hasText: '已删除' }).waitFor();
  const n2 = await rows.count();
  check(D, where + '：滑过 50% 松手即删', n2 === n0 - 1, { n0, n2 });
  await p.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await p.waitForFunction((n) => document.querySelectorAll('[data-testid="tx-row"]').length === n, n0);
  await settle(p);

  // 5. 读屏删除
  const a11y = await p.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-testid="tx-row"]')];
    const dels = [...document.querySelectorAll('[data-testid="sr-delete"]')];
    const f = [...document.querySelectorAll('button, a[href], input, [tabindex]:not([tabindex="-1"])')];
    return {
      rows: rows.length, dels: dels.length,
      order: rows.length > 0 && rows.every((r) => (f[f.indexOf(r) + 1]?.getAttribute('aria-label') ?? '').startsWith('删除，')),
      hidden: dels.every((el) => { const b = el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && el.getAttribute('aria-hidden') == null && b.width <= 1 && b.height <= 1; }),
      names: dels.slice(0, 3).map((el) => el.getAttribute('aria-label')),
    };
  });
  check(D, where + '：每行一个读屏删除按钮（' + a11y.dels + '/' + a11y.rows + '），视觉隐藏，焦点顺序紧跟该行', a11y.rows === a11y.dels && a11y.order && a11y.hidden, a11y);
  const sr = p.getByTestId('sr-delete').first();
  await sr.focus();
  await p.keyboard.press('Enter');
  await p.getByTestId('toast').filter({ hasText: '已删除' }).waitFor();
  await settle(p);
  const after = await p.evaluate(() => ({ rows: document.querySelectorAll('[data-testid="tx-row"]').length, focus: document.activeElement?.textContent?.trim() }));
  check(D, where + '：读屏删除后少一行，焦点在「撤销」', after.rows === a11y.rows - 1 && after.focus === '撤销', after);
  if (where === '明细') await shot(p, out, D, '4-sr-delete-undo');
  await p.keyboard.press('Enter');
  await p.waitForFunction((n) => document.querySelectorAll('[data-testid="tx-row"]').length === n, a11y.rows);
  await settle(p);

  // 6. 不折行：行标题 / 副标题
  const rl = await lines(p, '[data-testid="tx-row"] .n, [data-testid="tx-row"] .s-n, [data-testid="tx-row"] .s-r');
  check(D, where + '：行标题与副标题单行（' + rl.length + ' 处）', rl.length > 0 && rl.every((x) => x.ok), rl.filter((x) => !x.ok));
  M[where] = { edit: hs, swipeDel: { hit, dk }, toast: tg, undoHit: uh, a11y };
}

for (const dev of DEVICES) {
  const D = dev[0];
  const p = await open(browser, dev, port);
  await tab(p, '我的');
  await p.getByTestId('import-json').setInputFiles({ name: 'extra.json', mimeType: 'application/json', buffer: extra() });
  await p.getByTestId('toast').filter({ hasText: '已恢复' }).waitFor();
  await p.reload();
  await p.waitForSelector('h1');
  const M = (metrics[D] = {});
  await tab(p, '明细');
  await page(p, D, '明细', M);
  await tab(p, '统计');
  await p.getByTestId('rank-row').first().click();
  await p.getByTestId('drill-page').waitFor();
  await page(p, D, '下钻', M);
  await p.context().close();
}
await browser.close();
writeFileSync(new URL('./metrics.json', import.meta.url), JSON.stringify(metrics, null, 1));
process.exitCode = done() ? 1 : 0;
