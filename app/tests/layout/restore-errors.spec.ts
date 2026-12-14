// 恢复失败 / 成功的错误条与 toast 专项（fix/restore-errors 回归）：三机型 × 有无更新提示条。
// 量：「知道了」≥44×44 且 44×44 方块内每 2px 的点都命中自己；toast 不压 Dock（量间距）；带提示条时错误条 / toast 在提示条下方且不相交；
// 再跑整页布局检查（重叠 / 越界 / 对齐 / 折行 / 点击区 / 遮挡）。截图写到 /workspace/jizhang-qa-shots/restore-errors/（目录不存在就建）。合成数据「示例·」。
import fs from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { expectLayoutClean } from '../helpers/layout-geometry';
import { backupFile } from '../iphone/fixtures';
import { RICH, expect, settleAnimations, showUpdateBanner, showsToast, tab, test } from './fixtures';

const SHOTS = '/workspace/jizhang-qa-shots/restore-errors';
const DEV: Record<string, string> = { 'iphonese-webkit': 'SE', 'iphone14-webkit': '14', 'iphone15pm-webkit': '15PM' };

const rect = (loc: Locator) =>
  loc.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height, b: r.bottom, r: r.right };
  });
/** 以元素中心为中心的 44×44 方块里每 2px 取一点，没命中自己（或子孙）的个数 */
const misses = (loc: Locator) =>
  loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let miss = 0;
    let total = 0;
    for (let dx = -21; dx <= 21; dx += 2)
      for (let dy = -21; dy <= 21; dy += 2) {
        total++;
        const x = cx + dx;
        const y = cy + dy;
        const t = x < 0 || y < 0 || x >= innerWidth || y >= innerHeight ? null : document.elementFromPoint(x, y);
        if (!t || !(t === el || el.contains(t))) miss++;
      }
    return { miss, total };
  });
const metric = (info: { annotations: { type: string; description?: string }[] }, v: object) => {
  const d = JSON.stringify(v);
  info.annotations.push({ type: 'metrics', description: d });
  console.log('METRICS ' + d);
};
const shot = async (page: Page, name: string, dev: string, banner: boolean) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${dev}-${banner ? 'banner-' : ''}${name}.png` });
};
const intersects = (
  a: { x: number; y: number; r: number; b: number },
  b: { x: number; y: number; r: number; b: number },
) => a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;

for (const banner of [false, true]) {
  const tag = banner ? '·带更新提示条' : '';
  test.describe(`恢复错误 UI${tag}`, () => {
    test('失败：「知道了」≥44×44 且不被盖住；带提示条时错误条在提示条下方', async ({ app, layoutOpts }, info) => {
      const dev = DEV[info.project.name]!;
      await tab(app, '我的');
      if (banner) await showUpdateBanner(app);
      await app.getByTestId('import-json').setInputFiles({
        name: 'bad.json',
        mimeType: 'application/json',
        buffer: Buffer.from('这不是 JSON'),
      });
      const bar = app.getByTestId('errbar');
      await expect(bar).toBeVisible();
      await expect(bar).toContainText('从 JSON 恢复失败：文件不是有效的备份，请重新选择文件');
      await settleAnimations(app);
      const ok = bar.getByRole('button', { name: '知道了' });
      const r = await rect(ok);
      const m = await misses(ok);
      const br = await rect(bar);
      let gap: number | null = null;
      if (banner) {
        const b = await rect(app.getByTestId('update-banner'));
        gap = br.y - b.b;
        expect(intersects(br, b), '错误条与提示条不相交').toBe(false);
        expect(br.y, '错误条在提示条下方').toBeGreaterThanOrEqual(b.b - 0.5);
      }
      metric(info, {
        dev,
        banner,
        okBtn: [+r.w.toFixed(1), +r.h.toFixed(1)],
        miss: `${m.miss}/${m.total}`,
        errbarBelowBanner: gap,
      });
      await shot(app, 'errbar', dev, banner);
      expect(r.w, '「知道了」宽').toBeGreaterThanOrEqual(44);
      expect(r.h, '「知道了」高').toBeGreaterThanOrEqual(44);
      expect(m.miss, `44×44 内 ${m.miss}/${m.total} 个点没命中「知道了」`).toBe(0);
      await expectLayoutClean(app, info, `恢复错误·失败错误条${tag}`, layoutOpts);
    });

    test('成功 toast：不压 Dock；带提示条时 toast 在提示条下方不相交', async ({ app, layoutOpts }, info) => {
      const dev = DEV[info.project.name]!;
      await tab(app, '我的');
      if (banner) await showUpdateBanner(app);
      await app.getByTestId('import-json').setInputFiles(backupFile(RICH()));
      await showsToast(app, '已恢复');
      await settleAnimations(app);
      await app.waitForTimeout(300);
      const t = await rect(app.getByTestId('toast'));
      const dock = await rect(app.locator('nav.tab'));
      const gap = dock.y - t.b;
      let below: number | null = null;
      if (banner) {
        const b = await rect(app.getByTestId('update-banner'));
        below = t.y - b.b;
        expect(intersects(t, b), 'toast 与提示条不相交').toBe(false);
      }
      expect(intersects(t, dock), 'toast 不与 Dock 相交').toBe(false);
      metric(info, { dev, banner, toastToDockGap: +gap.toFixed(1), toastBelowBanner: below });
      await shot(app, 'toast', dev, banner);
      expect(gap, 'toast 下沿到 Dock 上沿的间距').toBeGreaterThanOrEqual(30);
      await expectLayoutClean(app, info, `恢复错误·成功 toast${tag}`, layoutOpts);
    });
  });
}
