// feat/swipe-delete 自查：左滑停驻「删除」≥44×44、读屏删除可被发现、点行仍开操作单。
// 用法：node shoot.mjs <port>（先 pnpm build，再 node scripts/serve.mjs <port>）。点击区 = sampledHit。
import { writeFileSync } from 'node:fs';
import { DEVICES, launch, open, runner, sampledHit, shot, tab } from '../shoot-lib.mjs';

const port = process.argv[2] || 4491;
const out = new URL('.', import.meta.url).pathname;
const { check, done } = runner(out);
const T0 = Date.parse('2026-11-30T12:40:00+08:00');

const tx = (i, catId, cents, iso, note, type = 'expense') => {
  const t = Date.parse(iso + '+08:00');
  return {
    id: `01SWIPE${String(i).padStart(19, '0')}`,
    type,
    amount_cents: cents,
    category_id: catId,
    occurred_at: t,
    note,
    channel: 'wechat',
    exclude_from_stats: 0,
    source: 'manual',
    external_id: null,
    counterparty: null,
    raw_channel: null,
    refund_of: null,
    import_batch_id: null,
    raw: null,
    created_at: t,
    updated_at: t,
    deleted_at: null,
    device_id: 'DEMO',
  };
};
const extra = () =>
  Buffer.from(
    JSON.stringify({
      app: 'jizhang',
      schema: 2,
      exported_at: T0,
      device_id: 'DEMO',
      transactions: [
        tx(1, 'cat_exp_food', 3500, '2026-11-30T12:31:00', '楼下兰州拉面'),
        tx(2, 'cat_exp_transport', 400, '2026-11-30T08:00:00', '地铁'),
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

const swipe = async (p, loc, dx, steps = 8) => {
  const box = await loc.boundingBox();
  if (!box) throw new Error("no box to swipe");
  const x0 = box.x + Math.min(80, box.width * 0.4);
  const y0 = box.y + box.height / 2;
  await p.mouse.move(x0, y0);
  await p.mouse.down();
  for (let i = 1; i <= steps; i++) await p.mouse.move(x0 + (dx * i) / steps, y0, { steps: 1 });
  await p.mouse.up();
  await settle(p);
};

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
  await tab(p, '明细');
  await p.getByTestId('tx-row').first().waitFor();
  await settle(p);

  // 点行仍开操作单
  const r = p.getByTestId('tx-row').filter({ hasText: '楼下兰州拉面' }).first();
  await r.click();
  const sheet = p.getByTestId('row-actions');
  const sheetOn = await sheet.isVisible();
  check(D, '点行仍打开操作单（未改 onRowTap）', sheetOn, { sheetOn });
  await shot(p, out, D, '1-row-actions');
  await p.keyboard.press('Escape').catch(() => {});
  if (await sheet.isVisible()) {
    const cancel = sheet.getByRole('button', { name: /取消|关闭/ });
    if (await cancel.count()) await cancel.click();
    else await p.locator('.scrim, [data-testid="sheet-dismiss"]').first().click({ force: true }).catch(() => {});
  }
  await sheet.waitFor({ state: 'hidden' }).catch(() => {});

  // 左滑停驻
  await r.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await swipe(p, r, -80);
  const del = r.locator('xpath=ancestor::*[@data-testid="swipe-row"][1]').locator('[data-testid="swipe-del"]');
  await del.waitFor();
  const text = (await del.textContent())?.trim();
  const geo = await del.evaluate((el) => {
    const b = el.getBoundingClientRect();
    const dock = document.querySelector('.tab .dock')?.getBoundingClientRect();
    const rec = document.querySelector('[data-testid="fab"]')?.getBoundingClientRect();
    const top = Math.min(dock?.top ?? 9999, rec?.top ?? 9999);
    return { w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10, bottom: Math.round(b.bottom), dockTop: Math.round(top), clear: b.bottom <= top + 0.5, text: el.textContent.trim() };
  });
  const hit = await sampledHit(del);
  check(
    D,
    `左滑停驻露出「删除」（${text}），键 ${geo.w}×${geo.h}，sampledHit ${hit.w}×${hit.h} ≥44×44，未被 Dock 盖住`,
    text === '删除' && geo.w >= 70 && geo.h >= 44 && !hit.covered && Math.round(hit.w) >= 44 && Math.round(hit.h) >= 44 && geo.clear,
    { geo, hit },
  );
  await shot(p, out, D, '2-swipe-open');

  // 读屏删除入口
  const a11y = await p.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-testid="tx-row"]')];
    const dels = [...document.querySelectorAll('[data-testid="sr-delete"]')];
    const f = [...document.querySelectorAll('button, a[href], input, [tabindex]:not([tabindex="-1"])')];
    const order = rows.length > 0 && rows.every((r) => (f[f.indexOf(r) + 1]?.getAttribute('aria-label') ?? '').startsWith('删除，'));
    return {
      rows: rows.length,
      dels: dels.length,
      names: dels.map((el) => el.getAttribute('aria-label')),
      hidden: dels.map((el) => {
        const b = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        return {
          w: b.width,
          h: b.height,
          clip: st.clip,
          ariaHidden: el.getAttribute('aria-hidden'),
          display: st.display,
        };
      }),
      order,
    };
  });
  const namesOk = a11y.names.every((n) => /^删除，.+ [\d,]+(\.\d+)?元$/.test(n || ''));
  const visHidden = a11y.hidden.every((h) => h.display !== 'none' && h.ariaHidden == null && h.w <= 1 && h.h <= 1);
  check(
    D,
    '每行一个读屏删除按钮，名字「删除，{分类} {金额}元」，视觉隐藏且焦点顺序紧跟该行',
    a11y.rows === a11y.dels && a11y.dels >= 2 && namesOk && visHidden && a11y.order,
    a11y,
  );

  // 点读屏删除：少一行，焦点到「撤销」
  const n = await p.getByTestId('tx-row').count();
  const sr = p.getByRole('button', { name: '删除，餐饮 35元' });
  await sr.focus();
  await p.keyboard.press('Enter');
  await p.getByTestId('toast').waitFor();
  await settle(p);
  const after = await p.evaluate(() => ({
    rows: document.querySelectorAll('[data-testid="tx-row"]').length,
    focus: document.activeElement?.textContent?.trim(),
    toast: document.querySelector('[data-testid="toast"]')?.textContent?.trim(),
  }));
  check(D, '读屏删除后少一行，焦点在 toast「撤销」', after.rows === n - 1 && after.focus === '撤销' && /已删除 餐饮/.test(after.toast || ''), after);
  await shot(p, out, D, '3-sr-delete-undo');

  metrics[D] = { geo, hit, a11y, after };
  await p.context().close();
}

await browser.close();
writeFileSync(new URL('./metrics.json', import.meta.url), JSON.stringify(metrics, null, 1));
process.exitCode = done() ? 1 : 0;
