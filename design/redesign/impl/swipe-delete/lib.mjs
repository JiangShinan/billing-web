// swipe-delete 自查共用（shoot.mjs / shoot-banner.mjs）

const T0 = Date.parse('2026-11-30T12:40:00+08:00');
const tx = (i, catId, cents, iso, note, type = 'expense') => {
  const t = Date.parse(iso + '+08:00');
  return { id: '01SWIPE' + String(i).padStart(19, '0'), type, amount_cents: cents, category_id: catId, occurred_at: t, note, channel: 'wechat', exclude_from_stats: 0, source: 'manual', external_id: null, counterparty: null, raw_channel: null, refund_of: null, import_batch_id: null, raw: null, created_at: t, updated_at: t, deleted_at: null, device_id: 'DEMO' };
};
export const extra = () =>
  Buffer.from(JSON.stringify({ app: 'jizhang', schema: 2, exported_at: T0, device_id: 'DEMO', transactions: [
    tx(1, 'cat_exp_food', 3500, '2026-11-30T12:31:00', '楼下兰州拉面'),
    tx(2, 'cat_exp_transport', 400, '2026-11-30T08:00:00', '地铁'),
    tx(3, 'cat_exp_food', 128800, '2026-11-30T09:15:00', '示例·公司楼下咖啡和三明治团购套餐'),
  ], categories: [] }));
export const settle = (p) => p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished)).then(() => 0));
/** 左滑：pauseMs > 0 为慢拖（松手速度低，按位移判定） */
export const swipe = async (p, loc, dx, steps = 8, pauseMs = 0) => {
  const box = await loc.boundingBox();
  if (!box) throw new Error('no box to swipe');
  const x0 = box.x + Math.min(80, box.width * 0.4);
  const y0 = box.y + box.height / 2;
  await p.mouse.move(x0, y0);
  await p.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await p.mouse.move(x0 + (dx * i) / steps, y0, { steps: 1 });
    if (pauseMs) await p.waitForTimeout(pauseMs);
  }
  await p.mouse.up();
  await settle(p);
};
export const swipeDel = (row) => row.locator('xpath=ancestor::*[@data-testid="swipe-row"][1]').locator('[data-testid="swipe-del"]');
/** toast 与 Dock /「记」/ 提示条的关系 + 「撤销」实际热区 */
export const toastGeo = (p) => p.evaluate(() => {
  const R = (s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && { top: Math.round(r.top * 10) / 10, bottom: Math.round(r.bottom * 10) / 10, h: Math.round(r.height) }; };
  const t = R('[data-testid="toast"]'), dock = R('.tab .dock'), fab = R('[data-testid="fab"]'), bn = R('[data-testid="update-banner"]');
  const top = Math.min(dock?.top ?? 9999, fab?.top ?? 9999);
  const bannerOn = !!bn && bn.h > 1;
  return { toast: t, dockTop: top, banner: bannerOn ? bn : null, clearDock: !!t && t.bottom <= top + 0.5, clearBanner: !bannerOn || (!!t && t.top >= bn.bottom - 0.5), text: document.querySelector('[data-testid="toast"]')?.textContent?.trim() };
});
/** 每个可见元素（宽高 > 0）的文字行数：按文字 range 的 client rects 去重 top（不受 line-height: normal / flex 高度影响） */
export const lines = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].filter((el) => { const b = el.getBoundingClientRect(); return b.width > 1 && b.height > 0; }).map((el) => {
  const range = document.createRange();
  range.selectNodeContents(el);
  const n = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
  return { text: el.textContent.trim().slice(0, 14), lines: n, ok: n <= 1 };
}), sel);
