// JZ Serif 字体子集（58b7684：N1/N6 补的 28 个字，design/font-glyphs.md）。
// 1) 字体文件真的加载了：网络 200、字节数和 dist 一致、document.fonts 里状态是 loaded
// 2) 逐字查有没有落到系统兜底字体（canvas 对比，见 coverage()）
// 3) 截图基线：28 字字样（按 App 自己的 --f-serif 字体栈）+ App 里现在用到这些字的位置
// 4) 28 字在 App 固定文案里的位置：大部分页面（分类管理、导出页、统计、预算、面板顶栏）迭代 1 还没做，标预期失败，负责人：前端
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, keys, seed, tab, test } from './fixtures';

/** 58b7684 新增的 28 个字（必加 12 + 已纳入 16），以 design/font-glyphs.md 的「交付版」为准 */
export const GLYPHS_28 = [...'分类导入出排每支%超已结改笔新增收编辑设未暂无单过「」>'];
const APP = path.resolve(import.meta.dirname, '../..');
/** 子集字符表全集（scripts/serif-chars.txt，去掉注释和空白） */
const SUBSET = [
  ...new Set(
    fs
      .readFileSync(path.join(APP, 'scripts/serif-chars.txt'), 'utf8')
      .split('\n')
      .filter((l) => !l.startsWith('#'))
      .join('')
      .replace(/\s/g, ''),
  ),
];

/**
 * 逐字判断 JZ Serif 里有没有这个字：canvas 上分别用 `"JZ Serif", monospace` 和 `monospace` 画同一个字，
 * 像素一样 = JZ Serif 没有这个字、落到了兜底。不能拿 App 的兜底（Noto Serif CJK）比：JZ Serif 就是从思源宋体切出来的，
 * 字形一样，截图也看不出来，所以专门用等宽字体当对照。对照组：「弃」不在子集里必须判成兜底，「月」必须判成命中，
 * 两个对照不成立就说明这台机器上这个方法不可靠，用例直接报错，不会悄悄通过。
 */
async function coverage(page: Page, chars: string[]) {
  const rates = await page.evaluate(async (cs) => {
    await document.fonts.load('700 48px "JZ Serif"', cs.join(''));
    await document.fonts.ready;
    const c = document.createElement('canvas');
    c.width = c.height = 80;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    const draw = (family: string, ch: string) => {
      x.clearRect(0, 0, 80, 80);
      x.font = `700 48px ${family}`;
      x.textBaseline = 'alphabetic'; // 按基线画：'top' 会用首选字体的 ascent 定位，同一兜底字形也会被错开
      x.fillText(ch, 8, 56);
      return x.getImageData(0, 0, 80, 80).data;
    };
    // 差异率 = Σ|α1−α2| / max(Σα1, Σα2)。同一兜底字体两次绘制只有抗锯齿级的差别（< 1%），换了字体是整字不同（> 10%）
    const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
      let d = 0,
        sa = 0,
        sb = 0;
      for (let i = 3; i < a.length; i += 4) {
        d += Math.abs(a[i]! - b[i]!);
        sa += a[i]!;
        sb += b[i]!;
      }
      return d / Math.max(sa, sb, 1);
    };
    const out: Record<string, number> = {};
    for (const ch of cs) out[ch] = diff(draw('"JZ Serif", monospace', ch), draw('monospace', ch));
    return out;
  }, chars);
  return Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, v > 0.05])) as Record<string, boolean>;
}
const fellBack = (cov: Record<string, boolean>) => Object.keys(cov).filter((k) => !cov[k]);

test('字体文件加载了：/fonts/jz-serif.woff2 返回 200、大小和 dist 一致，document.fonts 里是 loaded', async ({
  page,
}) => {
  const res = page.waitForResponse((r) => r.url().endsWith('/fonts/jz-serif.woff2'));
  await page.goto('/');
  const r = await res;
  expect(r.status()).toBe(200);
  expect((await r.body()).length).toBe(fs.statSync(path.join(APP, 'dist/fonts/jz-serif.woff2')).size);
  const faces = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].map((f) => ({
      family: f.family.replace(/["']/g, ''),
      status: f.status,
      weight: f.weight,
    }));
  });
  const jz = faces.filter((f) => f.family === 'JZ Serif');
  expect(jz, JSON.stringify(faces)).toHaveLength(1);
  expect(jz[0]!.status).toBe('loaded');
  expect(await page.evaluate(() => document.fonts.check('700 30px "JZ Serif"', '分类导出'))).toBe(true);
});

test('检测方法自检：「月」判成命中，「弃」（不在子集）判成兜底', async ({ app }) => {
  const cov = await coverage(app, ['月', '弃']);
  expect(cov).toEqual({ 月: true, 弃: false });
});

test('28 个补字都在 JZ Serif 里，没有一个落到系统兜底字体', async ({ app }) => {
  const control = await coverage(app, ['月', '弃']);
  expect(control, '对照不成立，检测方法在这台机器上不可靠').toEqual({ 月: true, 弃: false });
  expect(fellBack(await coverage(app, GLYPHS_28))).toEqual([]);
});

test('子集字符表（serif-chars.txt）里的每个字都在字体里', async ({ app }) => {
  expect(fellBack(await coverage(app, SUBSET))).toEqual([]);
});

/** 在 App 页面里放一块字样，字体栈用 App 自己的 --f-serif，字号取设计里用到的 30（h1）和 18（面板顶栏） */
async function specimen(page: Page) {
  await page.evaluate((g) => {
    const d = document.createElement('div');
    d.id = 'qa-specimen';
    d.style.cssText =
      'position:fixed;left:0;top:0;width:390px;z-index:99999;background:var(--paper);color:var(--ink);padding:16px;font-family:var(--f-serif);font-weight:700;box-sizing:border-box';
    d.innerHTML = [30, 18]
      .map((s) => `<div style="font-size:${s}px;line-height:1.5;word-break:break-all">${g.join('')}</div>`)
      .join('');
    document.body.appendChild(d);
  }, GLYPHS_28);
  await page.evaluate(() => document.fonts.ready);
  return page.locator('#qa-specimen');
}

test('截图基线：28 字字样（App 的 --f-serif，30px / 18px）', async ({ app }) => {
  const s = await specimen(app);
  await expect(s).toHaveScreenshot('font-28-specimen.png');
});

test('截图基线：App 里现在用到补字的位置（明细日期组「支出 / 收入」）', async ({ app }) => {
  await seed(app);
  await app.evaluate(() => document.fonts.ready);
  const groups = app.getByTestId('day-group');
  await expect(groups.nth(1)).toContainText('收入');
  // 日期组头部：「11月29日 周日 支出 ¥129.00 收入 ¥500.00」，宋体
  await expect(groups.nth(1).locator('h2.day-h')).toHaveScreenshot('font-28-day-group.png');
});

/** 遍历当前页面上以 JZ Serif 渲染、看得见的文字，返回其中出现的字。动态文字（备注、分类名）按设计走回退链，不算 */
async function serifChars(page: Page) {
  return page.evaluate(() => {
    const out = new Set<string>();
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n: Node | null;
    while ((n = w.nextNode())) {
      const el = n.parentElement!;
      if (el.closest('[data-testid="tx-row"] .n, input, textarea')) continue;
      if (!/^["']?JZ Serif/.test(getComputedStyle(el).fontFamily)) continue;
      if (!el.getBoundingClientRect().width) continue;
      for (const ch of n.textContent ?? '') if (ch.trim()) out.add(ch);
    }
    return [...out];
  });
}
async function walkScreens(page: Page) {
  const seen = new Set<string>();
  const add = async () => (await serifChars(page)).forEach((c) => seen.add(c));
  await seed(page);
  await add();
  await page.getByTestId('fab').click();
  await keys(page, '3');
  await add();
  await page.getByRole('button', { name: '取消' }).click();
  for (const t of ['统计', '预算', '我的'] as const) {
    await tab(page, t);
    // 「我的 › 记录条数」加载前显示占位「…」，那个字单独有一条用例（见下），这里等加载完再收字，避免时序造成的偶发失败
    if (t === '我的') await expect(page.getByTestId('me-count')).toHaveText(/^\d+$/);
    await add();
  }
  return [...seen];
}

test('App 现有页面上用宋体显示的固定文字，没有一个字落到兜底字体', async ({ app }) => {
  const chars = await walkScreens(app);
  expect(chars.length).toBeGreaterThan(10);
  expect(fellBack(await coverage(app, chars))).toEqual([]);
});

test('28 字在 App 固定文案里都以 JZ Serif 出现（分类管理、导出数据、统计、预算、面板顶栏、空状态）', async ({
  app,
}) => {
  // 现在只有「支出 / 收入」四个字出现在宋体文字里，其余 24 个字所在的页面迭代 1 还没做；负责人：前端。做完后去掉 test.fail
  test.fail(true, '28 字所在页面未实现（前端，迭代 1）');
  const chars = await walkScreens(app);
  expect(GLYPHS_28.filter((g) => !chars.includes(g))).toEqual([]);
});

test('「我的 › 记录条数」加载占位「…」（宋体 .num）也在子集里', async ({ app }) => {
  // 占位符「…」不在 serif-chars.txt 里，加载那一下会落到兜底字体（真机上是 Songti SC / 系统字体）。P3，负责人：前端：
  // 把「…」加进子集（体积余量约 100 B），或者占位改用 sans / 已有的「—」。修好后去掉 test.fail
  test.fail(true, '「…」不在字体子集里（前端，P3）');
  await tab(app, '我的');
  const ff = await app.getByTestId('me-count').evaluate((e) => getComputedStyle(e).fontFamily);
  expect(ff).toMatch(/^["']?JZ Serif/);
  expect(fellBack(await coverage(app, ['…']))).toEqual([]);
});
