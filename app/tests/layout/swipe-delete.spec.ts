// 左滑删除 + 读屏删除 + 点行改一笔（feat/swipe-delete）：布局几何覆盖（三机型 × 有无更新提示条）+ 手势防误删 + 端到端流程。
// 布局：左滑停驻露出「删除」、拖过半「松手删除」、删除后 toast（撤销）；明细页和分类下钻页各一套；全规则集 + 点击区 ≥44。
// 流程：滑删 / 撤销 / 统计同步 / 读屏删除 / 点行改一笔 / 半滑与纵向滚动不触发删除或改一笔 / 同一时间只开一行 / 退款冲减行点了只提示。
// 手势用鼠标事件（WebKit 的 Playwright 没有 touch 手势），目标元素的 touch-action 另在断言里查。
// 截图写到 /workspace/jizhang-qa-shots/swipe-delete/。合成数据（「示例·」前缀）。
import fs from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { expectLayoutClean } from '../helpers/layout-geometry';
import { tx } from '../iphone/fixtures';
import { RICH, expect, seedRows, settleAnimations, showUpdateBanner, showsToast, tab, test } from './fixtures';

const SHOTS = '/workspace/jizhang-qa-shots/swipe-delete';
const DEV: Record<string, string> = { 'iphonese-webkit': 'SE', 'iphone14-webkit': '14', 'iphone15pm-webkit': '15PM' };
const shot = async (page: Page, name: string, dev: string, banner: boolean) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: SHOTS + '/' + dev + '-' + (banner ? 'banner-' : '') + name + '.png' });
};
const money = (s: string) => Number(s.replace(/[^\d.]/g, ''));
const rows = (p: Page) => p.getByTestId('tx-row');
const swipeOf = (loc: Locator) => loc.locator('xpath=ancestor::*[@data-testid="swipe-row"][1]');
const delBtn = (loc: Locator) => swipeOf(loc).locator('[data-testid="swipe-del"]');
/** 像手指一样点「删除」：先等停驻动画结束，再在它中心按下 / 抬起。
 * 不用 locator.click：Playwright 点击前可能把元素 scrollIntoView，而 App 设计上列表一滚动就收起已展开的行，会把刚滑开的行收回去（偶发「element is not stable」直到超时）。 */
async function tapDel(page: Page, loc: Locator) {
  await settleAnimations(page);
  const b = (await delBtn(loc).boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}
/** 「点行外」：真实指针点合计卡中间。要求点完月份面板没打开、月份没变，证明收起是「点到行外」造成的，不是打开了面板 */
async function tapOutside(page: Page) {
  const sum = page.getByTestId('summary');
  const b = (await sum.boundingBox())!;
  const before = await page.getByRole('heading', { level: 1 }).innerText();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await expect(page.getByTestId('month-grid')).toHaveCount(0);
  expect(await page.getByRole('heading', { level: 1 }).innerText()).toBe(before);
}
const editSheet = (p: Page) => p.getByRole('dialog', { name: '修改记录' });

/** 在行上模拟左滑（dx 为负）；pauseMs>0 = 慢拖（松手速度低于停驻阈值）；hold = 不松手，返回 up()，用来截「拖到过半」 */
async function swipe(
  page: Page,
  target: Locator,
  dx: number,
  o: { steps?: number; pauseMs?: number; dy?: number; hold?: boolean } = {},
) {
  const { steps = 8, pauseMs = 0, dy = 0, hold = false } = o;
  const box = (await target.boundingBox())!;
  // 大幅度左滑从行右侧起手，免得指针跑出屏幕左缘
  const x0 = Math.abs(dx) > box.width * 0.4 ? box.x + box.width - 30 : box.x + Math.min(80, box.width * 0.4);
  const y0 = box.y + box.height / 2;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x0 + (dx * i) / steps, y0 + (dy * i) / steps, { steps: 1 });
    if (pauseMs) await page.waitForTimeout(pauseMs);
  }
  if (!hold) await page.mouse.up();
  return () => page.mouse.up();
}
/** 库里全部流水快照（按 id 排序）；证明「没动任何东西」 */
const dbSnap = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open('jizhang');
      r.onsuccess = () => res(r.result);
    });
    const all = await new Promise<Record<string, unknown>[]>((res) => {
      const q = db.transaction('transactions').objectStore('transactions').getAll();
      q.onsuccess = () => res(q.result as Record<string, unknown>[]);
    });
    db.close();
    return JSON.stringify(all.sort((a, b) => String(a.id).localeCompare(String(b.id))));
  });
const liveIds = async (p: Page) =>
  (JSON.parse(await dbSnap(p)) as { id: string; deleted_at: number | null }[])
    .filter((r) => r.deleted_at == null)
    .map((r) => r.id);

const openDrill = async (page: Page, name: string) => {
  await tab(page, '统计');
  const row = page.getByTestId('rank-row').filter({ hasText: name }).first();
  await expect(row).toBeVisible();
  await row.evaluate((e) => {
    e.scrollIntoView({ block: 'center' });
    (e as HTMLElement).click();
  });
  await expect(page.getByTestId('drill-page')).toBeVisible();
  await expect(page.getByTestId('drill-summary')).toBeVisible();
  await settleAnimations(page);
};

/** 点击区：元素 ≥44×44，且它 44×44 方块里每个采样点命中的都是它自己（没被 Dock / toast / 别的盒子抢走） */
async function clickable(loc: Locator, what: string) {
  const m = await loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2,
      cy = r.top + r.height / 2;
    let miss = 0,
      total = 0;
    for (let dx = -21; dx <= 21; dx += 2)
      for (let dy = -21; dy <= 21; dy += 2) {
        total++;
        const t = document.elementFromPoint(cx + dx, cy + dy);
        if (!t || !(t === el || el.contains(t))) miss++;
      }
    return { miss, total, w: r.width, h: r.height };
  });
  expect(m.w, what + ' 宽').toBeGreaterThanOrEqual(44);
  expect(m.h, what + ' 高').toBeGreaterThanOrEqual(44);
  expect(m.miss, what + '：44×44 方块里有 ' + m.miss + '/' + m.total + ' 个点没命中自己').toBe(0);
}

for (const banner of [false, true]) {
  const tag = banner ? '·带更新提示条' : '';
  const ready = async (app: Page) => {
    await seedRows(app, RICH());
    if (banner) await showUpdateBanner(app);
  };
  test.describe('左滑删除·布局' + tag, () => {
    test('明细·左滑停驻（露出「删除」）', async ({ app, layoutOpts }, info) => {
      await ready(app);
      const r = rows(app).first();
      await swipe(app, r, -80);
      await expect(delBtn(r)).toHaveText('删除');
      await settleAnimations(app);
      if (banner) await expect(app.getByTestId('update-banner')).toBeVisible();
      await clickable(delBtn(r), '左滑「删除」');
      await shot(app, 'ledger-swipe-open', DEV[info.project.name]!, banner);
      await expectLayoutClean(app, info, '左滑·明细·停驻' + tag, layoutOpts);
    });
    test('明细·拖过半（「松手删除」，手还没松）', async ({ app, layoutOpts }, info) => {
      await ready(app);
      const r = rows(app).first();
      const w = (await r.boundingBox())!.width;
      const up = await swipe(app, r, -Math.ceil(w * 0.6), { steps: 12, hold: true });
      await expect(delBtn(r)).toHaveText('松手删除');
      await settleAnimations(app);
      await shot(app, 'ledger-swipe-full', DEV[info.project.name]!, banner);
      await expectLayoutClean(app, info, '左滑·明细·拖过半' + tag, layoutOpts);
      await up(); // 松手 → 删除
      await expect(app.getByTestId('toast')).toContainText('已删除');
    });
    test('明细·删除后 toast（撤销）', async ({ app, layoutOpts }, info) => {
      await ready(app);
      const r = rows(app).first();
      await swipe(app, r, -80);
      await tapDel(app, r);
      await showsToast(app, '已删除 餐饮 ¥32.00');
      await settleAnimations(app);
      await clickable(app.getByTestId('toast').getByRole('button', { name: '撤销' }), '「撤销」');
      await shot(app, 'ledger-undo-toast', DEV[info.project.name]!, banner);
      await expectLayoutClean(app, info, '左滑·明细·删除后 toast' + tag, layoutOpts);
    });
    test('下钻·左滑停驻', async ({ app, layoutOpts }, info) => {
      await ready(app);
      await openDrill(app, '餐饮');
      if (banner) await showUpdateBanner(app);
      const r = rows(app).first();
      await swipe(app, r, -80);
      await expect(delBtn(r)).toHaveText('删除');
      await settleAnimations(app);
      await clickable(delBtn(r), '下钻·左滑「删除」');
      await shot(app, 'drill-swipe-open', DEV[info.project.name]!, banner);
      await expectLayoutClean(app, info, '左滑·下钻·停驻' + tag, layoutOpts);
    });
    test('下钻·删除后 toast（撤销）', async ({ app, layoutOpts }, info) => {
      await ready(app);
      await openDrill(app, '餐饮');
      if (banner) await showUpdateBanner(app);
      const r = rows(app).first();
      await swipe(app, r, -80);
      await tapDel(app, r);
      await showsToast(app, '已删除');
      await settleAnimations(app);
      await clickable(app.getByTestId('toast').getByRole('button', { name: '撤销' }), '下钻「撤销」');
      await shot(app, 'drill-undo-toast', DEV[info.project.name]!, banner);
      await expectLayoutClean(app, info, '左滑·下钻·删除后 toast' + tag, layoutOpts);
    });
  });
}

test.describe('左滑删除·流程', () => {
  test('滑删：行少一条、合计和统计排行同步；撤销后全部回来（库里与删前一致）', async ({ app }) => {
    await seedRows(app, RICH());
    const ids0 = await liveIds(app);
    const n0 = await rows(app).count();
    const sum0 = money(await app.getByTestId('sum-expense').innerText());
    const r = rows(app).first(); // 11-30 示例·午餐 ¥32.00（餐饮）
    const w = (await r.boundingBox())!.width;
    await swipe(app, r, -Math.ceil(w * 0.6), { steps: 12 });
    await expect(rows(app)).toHaveCount(n0 - 1);
    await showsToast(app, '已删除 餐饮 ¥32.00');
    expect(money(await app.getByTestId('sum-expense').innerText())).toBeCloseTo(sum0 - 32, 2);
    expect((await liveIds(app)).length).toBe(ids0.length - 1);
    await app.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
    await expect(rows(app)).toHaveCount(n0);
    expect(money(await app.getByTestId('sum-expense').innerText())).toBeCloseTo(sum0, 2);
    expect((await liveIds(app)).sort()).toEqual(ids0.sort());
  });
  test('滑删后统计页排行同步（餐饮 100.00 → 68.00；撤销后回到 100.00）', async ({ app }) => {
    await seedRows(app, RICH());
    await tab(app, '统计');
    const food = app.getByTestId('rank-row').filter({ hasText: '餐饮' }).first();
    await expect(food).toContainText('100.00');
    await tab(app, '明细');
    await settleAnimations(app); // 切回明细时每天一组有 rise 入场动画，先等它播完再滑
    const r = rows(app).first();
    await swipe(app, r, -80);
    await tapDel(app, r);
    await showsToast(app, '已删除');
    await app.getByTestId('toast').getByRole('button', { name: '撤销' }).waitFor();
    await tab(app, '统计');
    await expect(app.getByTestId('rank-row').filter({ hasText: '餐饮' }).first()).toContainText('68.00');
    await app.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
    await expect(app.getByTestId('rank-row').filter({ hasText: '餐饮' }).first()).toContainText('100.00');
  });
  test('读屏删除：明细页和分类下钻页都能删、能撤销，焦点落到「撤销」', async ({ app }) => {
    await seedRows(app, RICH());
    const n0 = await rows(app).count();
    const del = app.getByRole('button', { name: /^删除，/ });
    await expect(del).toHaveCount(n0);
    await del.first().focus();
    await app.keyboard.press('Enter');
    await expect(rows(app)).toHaveCount(n0 - 1);
    await expect.poll(() => app.evaluate(() => document.activeElement?.textContent?.trim())).toBe('撤销');
    await app.keyboard.press('Enter');
    await expect(rows(app)).toHaveCount(n0);
    await openDrill(app, '餐饮');
    const m = await rows(app).count();
    await expect(app.getByRole('button', { name: /^删除，/ })).toHaveCount(m);
    await app
      .getByRole('button', { name: /^删除，/ })
      .first()
      .press('Enter');
    await expect(rows(app)).toHaveCount(m - 1);
    await expect(app.getByTestId('drill-summary')).toContainText(m - 1 + ' 笔');
    await app.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
    await expect(rows(app)).toHaveCount(m);
  });
  test('下钻页：左滑删除、撤销，概要同步；点行打开改一笔', async ({ app }) => {
    await seedRows(app, RICH());
    await openDrill(app, '餐饮');
    const m = await rows(app).count();
    const r = rows(app).first();
    await swipe(app, r, -80);
    await tapDel(app, r);
    await expect(rows(app)).toHaveCount(m - 1);
    await expect(app.getByTestId('drill-summary')).toContainText(m - 1 + ' 笔');
    await app.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
    await expect(rows(app)).toHaveCount(m);
    await rows(app).first().click();
    await expect(editSheet(app)).toBeVisible();
    await expect(app.getByTestId('row-actions')).toHaveCount(0);
    await expect(editSheet(app).getByRole('button', { name: /删除/ })).toHaveCount(0);
  });
  test('点行直接打开改一笔：预填，面板里没有删除；取消后什么都没变', async ({ app }) => {
    await seedRows(app, RICH());
    const before = await dbSnap(app);
    await rows(app).first().click();
    await expect(editSheet(app)).toBeVisible();
    await expect(app.getByTestId('amount')).toContainText('32');
    await expect(editSheet(app).getByRole('button', { name: /删除/ })).toHaveCount(0);
    await editSheet(app).getByRole('button', { name: '取消' }).click();
    await expect(editSheet(app)).toBeHidden();
    expect(await dbSnap(app)).toBe(before);
  });
  test('退款冲减行：点行只提示、不进改一笔，也不出现任何面板；左滑 / 读屏仍可删', async ({ app }) => {
    await seedRows(app, [
      tx(1, 'expense', 3200, 'cat_exp_food', '2026-11-30T12:05:00', '示例·午餐'),
      tx(2, 'expense', -2000, 'cat_exp_food', '2026-11-29T10:00:00', '示例·退款'),
    ]);
    const before = await dbSnap(app);
    await rows(app).filter({ hasText: '退款' }).click();
    await expect(app.getByTestId('toast')).toContainText('退款冲减不能修改');
    await expect(app.getByRole('dialog')).toHaveCount(0);
    expect(await dbSnap(app)).toBe(before);
    const r = rows(app).filter({ hasText: '退款' });
    await swipe(app, r, -80);
    await tapDel(app, r);
    await expect(rows(app)).toHaveCount(1);
  });
  test('同一时间只开一行；点行外 / 纵向滚动会收起；点已开的行不会误开改一笔、不会删', async ({ app }) => {
    await seedRows(app, RICH());
    const a = rows(app).nth(0);
    const b = rows(app).nth(1);
    const open = async (l: Locator) => expect(delBtn(l)).toHaveCSS('opacity', '1');
    const shut = async (l: Locator) => expect(delBtn(l)).toHaveCSS('opacity', '0');
    await swipe(app, a, -80);
    await open(a);
    await swipe(app, b, -80);
    await open(b);
    await shut(a);
    // 点行外（合计卡，不会打开月份面板）收起。明细 h1 里现在是可点的月份标题，点它会打开月份面板，所以不再点 h1
    await tapOutside(app);
    await shut(b);
    // 纵向滚动收起
    await swipe(app, a, -80);
    await open(a);
    await app.locator('main.scroll:visible').evaluate((m) => (m.scrollTop = 40));
    await shut(a);
    await app.locator('main.scroll:visible').evaluate((m) => (m.scrollTop = 0));
    await app.waitForTimeout(300); // scroll 事件是异步的，等它过去再滑，免得把新开的行又收回去
    // 点已开的行：不打开改一笔、不删除（观察：行仍停驻着不收起——SwipeRow 里「点已开的行收起」的分支因 locked 已为 true 而走不到；不影响安全，报 PM 作体验问题）
    const n0 = await rows(app).count();
    await swipe(app, a, -80);
    await open(a);
    const ab = (await a.boundingBox())!;
    await app.mouse.click(ab.x + ab.width - 100, ab.y + ab.height / 2); // 行还停驻着，点它可见的部分（不是左缘 20px 的系统返回区）
    await expect(editSheet(app)).toHaveCount(0);
    await expect(rows(app)).toHaveCount(n0);
    await expect(app.getByTestId('toast')).toHaveCount(0);
    await tapOutside(app);
    await shut(a);
  });
  test('防误删：半滑 / 慢拖 / 对角线 / 纵向拖动 / 差一点过半，都不删、不开改一笔，库里一字不差', async ({
    app,
  }, info) => {
    await seedRows(app, RICH());
    const before = await dbSnap(app);
    const n0 = await rows(app).count();
    const r = rows(app).first();
    const w = (await r.boundingBox())!.width;
    const settleClosed = async () => {
      await tapOutside(app); // 点行外（合计卡）收起上一步可能停驻的行
      await expect(delBtn(r)).toHaveCSS('opacity', '0');
    };
    const noHarm = async (what: string) => {
      await expect(rows(app), what + '：行数').toHaveCount(n0);
      await expect(app.getByTestId('toast'), what + '：不该有 toast').toHaveCount(0);
      await expect(app.getByRole('dialog'), what + '：不该开面板').toHaveCount(0);
      expect(await dbSnap(app), what + '：库').toBe(before);
    };
    const log: string[] = [];
    // 1 纵向拖动（带一点横向抖动，没到 10px 锁定阈值）
    await swipe(app, r, -6, { dy: 160, steps: 10 });
    await noHarm('纵向拖动');
    await expect(delBtn(r)).toHaveCSS('opacity', '0');
    log.push('纵向拖动 OK');
    // 2 对角线 dx=-60 dy=60（|dx| < 1.5|dy|，不接管）
    await swipe(app, r, -60, { dy: 60 });
    await noHarm('对角线');
    await expect(delBtn(r)).toHaveCSS('opacity', '0');
    // 3 横向 9px（低于锁定阈值 10px）：不接管为左滑，行不动；鼠标抖 9px 仍是一次点击 → 打开改一笔（只开面板，不删）
    await swipe(app, r, -9);
    await expect(delBtn(r)).toHaveCSS('opacity', '0');
    await expect(editSheet(app)).toBeVisible();
    await expect(rows(app)).toHaveCount(n0);
    await expect(app.getByTestId('toast')).toHaveCount(0);
    await editSheet(app).getByRole('button', { name: '取消' }).click();
    await expect(editSheet(app)).toBeHidden();
    expect(await dbSnap(app), '横向 9px：库').toBe(before);
    // 4 慢拖 -30px：松手位移 <36 且速度低 → 回弹，不停驻
    await swipe(app, r, -30, { steps: 8, pauseMs: 40 });
    await noHarm('慢拖 30px');
    await expect(delBtn(r)).toHaveCSS('opacity', '0');
    // 5 快速短扫 -25px（一步到位）：速度够快就停驻、不够快就回弹，都行（取决于 Playwright 的派发速度），但绝不删除、不开面板
    await swipe(app, r, -25, { steps: 1 });
    await noHarm('快速短扫');
    await settleClosed();
    // 5b 慢拖 -40px：位移 ≥36px，不看速度，一定停驻露出「删除」
    await swipe(app, r, -40, { steps: 8, pauseMs: 40 });
    await expect(delBtn(r)).toHaveCSS('opacity', '1');
    await noHarm('慢拖 40px');
    await settleClosed();
    // 6 慢拖到 -49% 行宽：停驻，不删
    await swipe(app, r, -Math.floor(w * 0.49), { steps: 10, pauseMs: 30 });
    await expect(delBtn(r)).toHaveCSS('opacity', '1');
    await noHarm('慢拖 49%');
    await settleClosed();
    // 7 拖过半又拖回来再松手（先 -60%，回到 -30%）：不删
    const box = (await r.boundingBox())!;
    const x0 = box.x + Math.min(80, box.width * 0.4);
    const y0 = box.y + box.height / 2;
    await app.mouse.move(x0, y0);
    await app.mouse.down();
    for (let i = 1; i <= 8; i++) await app.mouse.move(x0 - (w * 0.6 * i) / 8, y0, { steps: 1 });
    for (let i = 1; i <= 8; i++)
      (await app.waitForTimeout(25), await app.mouse.move(x0 - w * 0.6 + (w * 0.3 * i) / 8, y0, { steps: 1 }));
    await app.mouse.up();
    await noHarm('过半又拖回');
    await settleClosed();
    // 8 每次滑完松手，紧跟的 click 不能落到行上打开改一笔（上面每步都断言了 dialog=0）；再来一次明确的：滑开 → 点行外 → 再点行才开
    await swipe(app, r, -80);
    await expect(editSheet(app)).toHaveCount(0);
    await settleClosed();
    await r.click();
    await expect(editSheet(app)).toBeVisible();
    log.push('手势 8 项 OK');
    console.log(info.project.name, log.join('；'));
  });
  test('对照：没滑过的行，键盘 Enter 能打开改一笔', async ({ app }) => {
    await seedRows(app, RICH());
    await rows(app).first().focus();
    await app.keyboard.press('Enter');
    await expect(editSheet(app)).toBeVisible();
  });
  test('键盘 / 读屏激活行（没有指针事件）仍能打开改一笔，哪怕这行刚被滑过', async ({ app }) => {
    // 89fbca7 上失败（locked 未复位吞掉 click），f34ca08 修复后通过：反向验证见 QA 报告。
    await seedRows(app, RICH());
    const r = rows(app).first();
    await swipe(app, r, -20, { steps: 8, pauseMs: 30 }); // 慢拖 20px：锁定过、回弹
    await expect(delBtn(r)).toHaveCSS('opacity', '0');
    await r.focus();
    await app.keyboard.press('Enter');
    await expect(editSheet(app)).toBeVisible();
  });
  test('提示条不受影响：左滑 / 删除 toast 期间提示条还在；点行打开改一笔才收起', async ({ app }) => {
    await seedRows(app, RICH());
    await showUpdateBanner(app);
    const r = rows(app).first();
    await swipe(app, r, -80);
    await expect(app.getByTestId('update-banner')).toBeVisible();
    await tapDel(app, r);
    await showsToast(app, '已删除');
    await expect(app.getByTestId('update-banner')).toBeVisible();
    await app.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
    await rows(app).first().click();
    await expect(editSheet(app)).toBeVisible();
    await expect(app.getByTestId('update-banner')).toBeHidden();
    await editSheet(app).getByRole('button', { name: '取消' }).click();
    await expect(app.getByTestId('update-banner')).toBeVisible();
  });
  test('触摸属性：行 touch-action: pan-y（纵向滚动归系统），行容器 overflow:hidden', async ({ app }) => {
    await seedRows(app, RICH());
    const r = rows(app).first();
    expect(
      await swipeOf(r)
        .locator('.swipe-body')
        .evaluate((e) => getComputedStyle(e).touchAction),
    ).toBe('pan-y');
    expect(await swipeOf(r).evaluate((e) => getComputedStyle(e).overflow)).toBe('hidden');
  });
});
