// QA：无障碍——axe-core 扫描（WCAG 2.1 A/AA）、逐元素文字对比度、可点击热区 ≥ 44×44pt。
// 结果写到 docs/qa-evidence/m3/a11y-<设备>.json，报告引用。
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { EVID, FIX, importFixture, keys, open } from './helpers';

type Finding = Record<string, unknown>;

async function contrast(page: Page): Promise<Finding[]> {
  return page.evaluate(() => {
    const parse = (c: string) => { const m = c.match(/[\d.]+/g)!.map(Number); return { r: m[0]!, g: m[1]!, b: m[2]!, a: m[3] ?? 1 }; };
    const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const blend = (top: ReturnType<typeof parse>, bot: ReturnType<typeof parse>) => ({
      r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
    const bgOf = (el: Element | null): ReturnType<typeof parse> => {
      const stack: ReturnType<typeof parse>[] = [];
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c.a > 0) { stack.push(c); if (c.a >= 1) break; }
      }
      let acc = { r: 246, g: 241, b: 228, a: 1 }; // --paper
      for (const c of stack.reverse()) acc = blend(c, acc);
      return acc;
    };
    const out: Record<string, unknown>[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement!;
      if (!n.textContent!.trim() || seen.has(el)) continue;
      seen.add(el);
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (r.width === 0 || cs.visibility === 'hidden' || Number(cs.opacity) === 0 || el.closest('[aria-hidden="true"]') && !el.closest('.seal')) continue;
      if (el.closest('select, option')) continue;
      const disabled = !!el.closest(':disabled');
      const fg = parse(cs.color);
      const bg = bgOf(el);
      const fgb = blend(fg, bg);
      const [l1, l2] = [lum(fgb), lum(bg)].sort((a, b) => b - a);
      const ratio = (l1! + 0.05) / (l2! + 0.05);
      const px = parseFloat(cs.fontSize), w = Number(cs.fontWeight);
      const large = px >= 24 || (px >= 18.66 && w >= 700);
      const need = large ? 3 : 4.5;
      if (ratio < need) out.push({ text: n.textContent!.trim().slice(0, 20), cls: el.className || el.tagName, color: cs.color, bg: `rgb(${bg.r.toFixed(0)},${bg.g.toFixed(0)},${bg.b.toFixed(0)})`, ratio: +ratio.toFixed(2), need, px, w, disabled, decorative: !!el.closest('[aria-hidden="true"]') });
    }
    return out;
  });
}

async function hotzones(page: Page): Promise<Finding[]> {
  return page.evaluate(() => {
    const out: Record<string, unknown>[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('button, a[href], input, select, [role="button"]')) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden') continue;
      if (r.bottom < 0 || r.top > innerHeight) continue;
      if (r.width < 44 || r.height < 44) {
        const label = el.getAttribute('aria-label') || el.textContent?.trim() || el.getAttribute('placeholder') || el.tagName;
        out.push({ el: `${el.tagName.toLowerCase()}${el.className ? '.' + String(el.className).split(' ')[0] : ''}`, label: label.slice(0, 16), w: Math.round(r.width), h: Math.round(r.height) });
      }
    }
    return out;
  });
}

test('TC-A11Y-1/2/3 axe + 对比度 + 热区（明细 / 记一笔 / 收入 / 改一笔面板 / toast / 我的 / 错误条）', async ({ page }, info) => {
  // BUG-M3-05（热区 < 44）与 BUG-M3-06（label-content-name-mismatch）修复前预期失败；明细见 a11y-<设备>.json
  test.fail(true, 'BUG-M3-05 / BUG-M3-06');
  await open(page);
  await importFixture(page, FIX('us06.json'));
  const states: Record<string, () => Promise<void>> = {
    '明细': async () => {},
    '记一笔-支出': async () => { await page.getByTestId('fab').click(); await keys(page, '35'); },
    '记一笔-收入': async () => { await page.getByRole('button', { name: '收入' }).click(); },
    '保存后toast': async () => { await page.locator('.cat', { hasText: '报销' }).click(); await expect(page.getByTestId('toast')).toBeVisible(); },
    '改一笔面板': async () => { await page.getByTestId('tx-row').first().click(); await expect(page.getByRole('dialog', { name: '修改记录' })).toBeVisible(); },
    '我的': async () => { await page.getByRole('button', { name: '取消' }).click(); await page.getByRole('button', { name: '我的' }).click(); },
    '错误条': async () => { await page.getByTestId('import-json').setInputFiles(FIX('other-app.json')); await expect(page.getByRole('alert')).toBeVisible(); },
  };
  const result: Record<string, { axe: Finding[]; contrast: Finding[]; hot: Finding[] }> = {};
  for (const [name, go] of Object.entries(states)) {
    await go();
    await page.waitForTimeout(300); // 等进场动画结束
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    result[name] = {
      axe: axe.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 6) })),
      contrast: await contrast(page),
      hot: await hotzones(page),
    };
  }
  fs.writeFileSync(path.join(EVID, `a11y-${info.project.name}.json`), JSON.stringify(result, null, 1));
  const serious = Object.entries(result).flatMap(([s, r]) => r.axe.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${s}:${v.id}`));
  const lowContrast = Object.entries(result).flatMap(([s, r]) => r.contrast.filter((c) => !c.disabled && !c.decorative).map((c) => `${s}:${c.text}(${c.ratio})`));
  const smallHot = Object.entries(result).flatMap(([s, r]) => r.hot.map((h) => `${s}:${h.label} ${h.w}×${h.h}`));
  info.annotations.push({ type: 'axe-serious', description: serious.join('; ') || '无' },
    { type: 'contrast-fail', description: lowContrast.join('; ') || '无' }, { type: 'hotzone-fail', description: smallHot.join('; ') || '无' });
  expect.soft(serious, 'axe serious/critical').toEqual([]);
  expect.soft(lowContrast, '对比度不达标').toEqual([]);
  expect.soft(smallHot, '热区 < 44×44').toEqual([]);
});
