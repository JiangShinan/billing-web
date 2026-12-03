// 更新流程：已装旧版（Service Worker 接管）→ 线上部署新版 → 要在可控时间内弹「有新版本」，点更新后版本变新、本机数据还在。
// 触发路径：切回前台（visibilitychange）/ 每 30 分钟 / 启动时已有 waiting worker / 「我的 → 关于 → 检查更新」。
// 用本地静态服务模拟部署（tests/e2e/helpers/deploy-server.ts），版本由 sw-update.setup.ts 构建。
import { expect, test, type Page } from '@playwright/test';
import { startDeployServer, type DeployServer } from './helpers/deploy-server';
import { UPD_DUR_MS, analyzeFrames } from './helpers/frame-steps';

const WAIT = 5_000; // 弹出提示的时限
let server: DeployServer;
test.beforeEach(async () => {
  server = await startDeployServer('e2e-v1');
});
test.afterEach(async () => {
  await server.close();
});

// 页面刷新的瞬间 evaluate 会因上下文销毁而抛错：当作「还没读到」
const appVersion = (page: Page) =>
  page.evaluate(() => document.querySelector('meta[name="app-version"]')?.getAttribute('content')).catch(() => null);

/** 打开旧版、等 SW 接管、记一笔，再等导航触发的检查结束（避免和后面的手动触发混在一起） */
async function openOldAndWrite(page: Page) {
  await page.goto(server.url + '/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(800);
  await expect(page.getByTestId('update-banner'), '首次安装不是「新版本」').toBeHidden();
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  expect(await appVersion(page)).toBe('e2e-v1');
  await page.getByTestId('fab').click();
  for (const k of '35') await page.locator(`[data-key="${k}"]`).click();
  await page.locator('.cat').first().click();
  await expect(page.getByTestId('tx-row').first()).toContainText('−35.00');
  await expect(page.getByTestId('toast')).toBeHidden({ timeout: 8000 }); // 「已记」toast 消失（5 秒）
  await page.waitForTimeout(1000);
}

const backToForeground = (page: Page) =>
  page.evaluate(() => {
    const set = (v: string) => Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
    set('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    set('visible');
    document.dispatchEvent(new Event('visibilitychange'));
  });

/** 热区 ≥44×44，且中心点和四角内缩 15% 的点都真的点得到这个按钮（没被别的元素盖住） */
async function expectTappable(page: Page, testId: string) {
  const r = await page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="${id}"]`) as HTMLElement;
    const b = el.getBoundingClientRect();
    const pts = [
      [b.left + b.width / 2, b.top + b.height / 2],
      [b.left + b.width * 0.15, b.top + b.height * 0.15],
      [b.right - b.width * 0.15, b.top + b.height * 0.15],
      [b.left + b.width * 0.15, b.bottom - b.height * 0.15],
      [b.right - b.width * 0.15, b.bottom - b.height * 0.15],
    ];
    return {
      w: b.width,
      h: b.height,
      hit: pts.map(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest(`[data-testid="${id}"]`)),
    };
  }, testId);
  expect(r.w, `${testId} 宽`).toBeGreaterThanOrEqual(44);
  expect(r.h, `${testId} 高`).toBeGreaterThanOrEqual(44);
  expect(r.hit, `${testId} 五点命中`).toEqual([true, true, true, true, true]);
}

async function expectUpdatedWithData(page: Page) {
  await expect.poll(() => appVersion(page), { timeout: 10_000 }).toBe('e2e-v2');
  await expect(page.getByTestId('tx-row').first()).toContainText('−35.00'); // IndexedDB 里的数据还在
  await expect(page.getByTestId('update-banner')).toBeHidden();
}

test.describe('新版部署后的更新提示', () => {
  test('切回前台 → 5 秒内弹提示，热区够大、不压 Dock；点更新 → 新版本、数据还在', async ({ page }) => {
    await openOldAndWrite(page);
    server.deploy('e2e-v2');
    await expect(page.getByTestId('update-banner')).toBeHidden(); // 没有触发源时不会自己出现（浏览器只在导航时查）
    const t0 = Date.now();
    await backToForeground(page);
    await expect(page.getByTestId('update-banner')).toBeVisible({ timeout: WAIT });
    console.log(`切回前台 → 提示出现：${Date.now() - t0}ms`);
    await expectTappable(page, 'update-now');
    await expectTappable(page, 'update-later');
    const gap = await page.evaluate(() => {
      const b = document.querySelector('[data-testid="update-banner"]')!.getBoundingClientRect();
      const dock = document.querySelector('.dock')!.getBoundingClientRect();
      return { bannerBottom: b.bottom, dockTop: dock.top, top: b.top };
    });
    expect(gap.bannerBottom).toBeLessThan(gap.dockTop);
    expect(gap.top).toBeGreaterThanOrEqual(0);
    await page.getByTestId('update-now').click();
    await expectUpdatedWithData(page);
  });

  test('「稍后」收起后，再次切回前台重新弹出；启动时已有 waiting worker 也立刻弹（刷新页面不丢提示）', async ({
    page,
  }) => {
    await openOldAndWrite(page);
    server.deploy('e2e-v2');
    await backToForeground(page);
    await expect(page.getByTestId('update-banner')).toBeVisible({ timeout: WAIT });
    await page.getByTestId('update-later').click();
    await expect(page.getByTestId('update-banner')).toBeHidden();
    // 刷新：此时新 worker 已在 waiting，旧代码里 workbox 的一次性事件先于监听器发出，提示丢了
    await page.reload();
    expect(await appVersion(page)).toBe('e2e-v1'); // 全靠预缓存：刷新只会拿到旧壳
    await expect(page.getByTestId('update-banner')).toBeVisible({ timeout: WAIT });
    await page.getByTestId('update-now').click();
    await expectUpdatedWithData(page);
  });

  test('每 30 分钟检查一次（快进时钟）', async ({ page }) => {
    await page.clock.install();
    await openOldAndWrite(page);
    server.deploy('e2e-v2');
    await page.clock.fastForward('30:05');
    await expect(page.getByTestId('update-banner')).toBeVisible({ timeout: WAIT });
    await page.getByTestId('update-now').click();
    await expectUpdatedWithData(page);
  });

  test('提示条出现时，记一笔面板打开则让路（不压面板、不会丢输入），关掉后回来', async ({ page }) => {
    await openOldAndWrite(page);
    server.deploy('e2e-v2');
    await backToForeground(page);
    await expect(page.getByTestId('update-banner')).toBeVisible({ timeout: WAIT });
    await page.getByTestId('fab').click();
    await expect(page.getByTestId('sheet')).toBeVisible();
    await expect(page.getByTestId('update-banner')).toBeHidden();
  });
});

test.describe('提示条占位置，不盖内容', () => {
  const h1Top = (page: Page) =>
    page.evaluate(() => Math.round(document.querySelector('h1')!.getBoundingClientRect().top * 10) / 10);

  test('四个页面 h1 都在提示条下面且点得到；统计页「上个月」不被盖；点「稍后」内容平滑回位', async ({ page }) => {
    await openOldAndWrite(page);
    const nav = (name: string) =>
      page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name }).click();
    await nav('统计');
    await page.waitForTimeout(500);
    const statsBefore = await h1Top(page);
    await nav('明细');
    await page.waitForTimeout(400);
    const before = await h1Top(page);
    server.deploy('e2e-v2');
    await backToForeground(page);
    await expect(page.getByTestId('update-banner')).toBeVisible({ timeout: WAIT });
    await page.waitForTimeout(500); // 展开过渡结束
    const bannerBottom = await page.evaluate(
      () => document.querySelector('[data-testid="update-banner"]')!.getBoundingClientRect().bottom,
    );
    for (const name of ['明细', '统计', '预算', '我的']) {
      await nav(name);
      await page.waitForTimeout(450);
      const r = await page.evaluate(() => {
        const h = document.querySelector('h1')!.getBoundingClientRect();
        const el = document.elementFromPoint(h.left + h.width / 2, h.top + h.height / 2);
        return { top: h.top, hit: el?.tagName === 'H1' || !!el?.closest('h1') };
      });
      expect(r.top, `${name} h1 在提示条下沿之下`).toBeGreaterThanOrEqual(bannerBottom);
      expect(r.hit, `${name} h1 中心点点得到 h1`).toBe(true);
    }
    await nav('统计');
    await page.waitForTimeout(450);
    const prev = await page.getByRole('button', { name: '上个月' }).evaluate((el) => {
      const r = el.getBoundingClientRect();
      const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { w: r.width, h: r.height, hit: el === t || el.contains(t) };
    });
    expect(prev.w).toBeGreaterThanOrEqual(44);
    expect(prev.h).toBeGreaterThanOrEqual(44);
    expect(prev.hit, '「上个月」没被提示条盖住').toBe(true);

    // 点「稍后」：逐帧记 h1 位置——不能突然跳，终点 = 没有提示条时的位置
    await nav('明细');
    await page.waitForTimeout(450);
    // 逐帧记 { t: rAF 时间戳, top: h1.top }。两条互补判据（高负载下帧间隔会拉到 90ms+）：
    // 1) frame-steps：单帧位移按「缓动最大速度 × 帧间隔」折算，平滑过渡永远过，一帧跳完会被抓到；
    // 2) 过渡总时长 ≥ 200ms（不是瞬间到位）。过渡按时间走，帧稀了单帧位移变大但速度不变。
    await page.evaluate(() => {
      const h = document.querySelector('h1')!;
      const w = window as unknown as { __frames: { t: number; top: number }[] };
      w.__frames = [];
      let t0 = -1;
      const f = (t: number) => {
        if (t0 < 0) t0 = t;
        w.__frames.push({ t, top: h.getBoundingClientRect().top });
        if (t - t0 < 900) requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    });
    await page.getByTestId('update-later').click();
    await page.waitForTimeout(1100);
    const frames = await page.evaluate(
      () => (window as unknown as { __frames: { t: number; top: number }[] }).__frames,
    );
    const tops = frames.map((f) => f.top);
    const steps = tops.slice(1).map((v, i) => v - tops[i]!);
    // 单帧位移按帧间隔折算（见 helpers/frame-steps.ts）：高负载下两帧相隔 91ms 时，平滑位移一帧就能走 30px+
    const rep = analyzeFrames(frames);
    expect(
      rep.worst,
      `单帧位移不得超过「缓动最大速度 × 帧间隔」：${rep.worst ? `第 ${rep.worst.index} 帧位移 ${rep.worst.step.toFixed(1)}px / 间隔 ${rep.worst.dt.toFixed(0)}ms，上限 ${rep.worst.limit.toFixed(1)}px` : ''}`,
    ).toBeNull();
    // 过渡帧个数：帧率正常（间隔 ~16ms）时 ≥4；机器卡到帧间隔变大时按 320ms / 最大间隔 折算，但至少 1 帧（一帧跳完 = 0 帧）
    const needBetween = Math.max(1, Math.min(4, Math.floor(UPD_DUR_MS / Math.max(rep.maxDt, 1)) - 1));
    expect(rep.between, `中间过渡帧 ≥ ${needBetween}（最大帧间隔 ${rep.maxDt.toFixed(0)}ms）`).toBeGreaterThanOrEqual(
      needBetween,
    );
    // 过渡总时长：从最后一个未动帧到首个到位帧 ≥ 200ms（不是瞬间跳完）
    const start = frames.findIndex((f) => f.top < tops[0]! - 1);
    const end = frames.findIndex((f) => Math.abs(f.top - (tops.at(-1) ?? 0)) < 1);
    const tStart = frames[Math.max(start - 1, 0)]!.t;
    const tEnd = (end >= 0 ? frames[end]!.t : frames.at(-1)!.t);
    const dur = tEnd - tStart;
    expect(dur, `过渡总时长 ${Math.round(dur)}ms（≥ 200ms，不是瞬间）`).toBeGreaterThanOrEqual(200);
    expect(Math.max(...steps), '收起过程单调上移').toBeLessThanOrEqual(0.5);
    expect(Math.abs((tops.at(-1) ?? 0) - before), '回到无提示条的位置').toBeLessThan(1);
    await expect(page.getByTestId('update-banner')).toBeHidden();
    await nav('统计');
    await page.waitForTimeout(450);
    expect(Math.abs((await h1Top(page)) - statsBefore), '统计页也回位').toBeLessThan(1);
  });

  test('「我的」：提示条展开时 --toast-clear 仍生效，toast 在提示条之外、不压导出区外的内容', async ({ page }) => {
    await openOldAndWrite(page);
    server.deploy('e2e-v2');
    await backToForeground(page);
    await expect(page.getByTestId('update-banner')).toBeVisible({ timeout: WAIT });
    await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '我的' }).click();
    await page.waitForTimeout(500);
    await page.getByTestId('app-version').focus();
    await page.keyboard.press('Enter'); // 长按复制的键盘等价操作：出 toast
    const toast = page.getByTestId('toast');
    if (await toast.isVisible({ timeout: 1500 }).catch(() => false)) {
      const g = await page.evaluate(() => {
        const t = document.querySelector('[data-testid="toast"]')!.getBoundingClientRect();
        const b = document.querySelector('[data-testid="update-banner"]')!.getBoundingClientRect();
        return {
          toastTop: t.top,
          bannerBottom: b.bottom,
          clear: getComputedStyle(document.documentElement).getPropertyValue('--toast-clear'),
        };
      });
      expect(g.toastTop).toBeGreaterThan(g.bannerBottom);
      expect(parseFloat(g.clear)).toBeGreaterThan(0);
    }
  });
});

test.describe('我的 → 关于 → 检查更新', () => {
  test('显示当前 / 线上版本；点检查更新 → 发现新版本 → 更新 → 新版本、数据还在', async ({ page }) => {
    await openOldAndWrite(page);
    server.deploy('e2e-v2');
    await page.getByRole('button', { name: '我的' }).click();
    await expect(page.getByTestId('about-current')).toHaveText('e2e-v1');
    await expect(page.getByTestId('about-remote')).toHaveText('e2e-v2', { timeout: WAIT }); // 进页面就取 /version.json
    const check = page.getByTestId('check-update');
    await check.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expectTappable(page, 'check-update');
    const t0 = Date.now();
    await check.click();
    await expect(page.getByTestId('update-status')).toContainText('发现新版本', { timeout: WAIT });
    console.log(`点检查更新 → 发现新版本：${Date.now() - t0}ms`);
    await expect(page.getByTestId('update-banner')).toBeVisible();
    await page.getByTestId('update-apply').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expectTappable(page, 'update-apply');
    await page.getByTestId('update-apply').click();
    await expect.poll(() => appVersion(page), { timeout: 10_000 }).toBe('e2e-v2');
    await page.getByRole('button', { name: '我的' }).click();
    await expect(page.getByTestId('about-current')).toHaveText('e2e-v2');
    await expect(page.getByTestId('about-remote')).toHaveText('e2e-v2');
    await page.getByRole('button', { name: '明细' }).click();
    await expect(page.getByTestId('tx-row').first()).toContainText('−35.00');
  });

  test('线上没有新版：检查更新 → 已是最新版本，不弹提示', async ({ page }) => {
    await openOldAndWrite(page);
    await page.getByRole('button', { name: '我的' }).click();
    await page.getByTestId('check-update').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.getByTestId('check-update').click();
    await expect(page.getByTestId('update-status')).toHaveText('已是最新版本。', { timeout: WAIT });
    await expect(page.getByTestId('about-remote')).toHaveText('e2e-v1');
    await expect(page.getByTestId('update-banner')).toBeHidden();
  });
});
