// QA 回归：设计 P1 修复 D-01（b726649 数字等宽）、D-02（56f23de 保存失败不挡“取消”）、D-03（3b067ff 分类区下沉）+ 点击区复测。
// iPhone SE / 13 / 15 Pro Max（WebKit）。QA_LABEL=before|after 决定截图文件名；结论以 after（含三个提交的构建）为准。
import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { BASE, preflight } from './env';
import { keys, open } from './helpers';
import { measureHits, obscured, under44 } from './hit';
import { failWrites } from './idb-fault';

const LABEL = process.env.QA_LABEL ?? 'after';
const SHOTS = process.env.QA_SHOTS ?? path.resolve(import.meta.dirname, '../../../design/qa-regression-p1');
const shot = (page: Page, name: string, project: string) =>
  page.screenshot({ path: path.join(SHOTS, `${LABEL}-${project}-${name}.png`) });
const record = (project: string, key: string, data: unknown) => {
  const f = path.join(SHOTS, `${LABEL}-${project}-metrics.json`);
  const cur = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
  cur[key] = data;
  fs.writeFileSync(f, JSON.stringify(cur, null, 1));
};

test.beforeAll(() => {
  fs.mkdirSync(SHOTS, { recursive: true });
  return preflight();
});

test('D-01 数字 0–9 等宽：111.11 与 888.88 宽度相同；字体子集 ≤ 21.5 KB', async ({ page, request }, info) => {
  await open(page);
  await page.evaluate(() => document.fonts.ready);
  const m = await page.evaluate(async () => {
    await document.fonts.load('700 40px "JZ Serif"');
    const w = (txt: string) => {
      const s = document.createElement('span');
      s.className = 'num';
      s.style.cssText = 'font-size:40px;font-weight:700;position:absolute;left:-9999px;white-space:nowrap';
      s.textContent = txt;
      document.body.append(s);
      const W = s.getBoundingClientRect().width;
      s.remove();
      return Math.round(W * 100) / 100;
    };
    return {
      w111: w('111.11'),
      w888: w('888.88'),
      digits: Object.fromEntries([...'0123456789'].map((d) => [d, w(d.repeat(5))])),
      loaded: document.fonts.check('700 40px "JZ Serif"'),
    };
  });
  const font = await request.get(BASE + '/fonts/jz-serif.woff2');
  const bytes = (await font.body()).length;
  record(info.project.name, 'D-01', { ...m, fontBytes: bytes });
  // 截图：两个金额上下对齐
  await page.evaluate(() => {
    const box = document.createElement('div');
    box.id = 'qa-d01';
    box.style.cssText =
      'position:fixed;inset:0;z-index:999;background:#F6F1E4;padding:40px 24px;font-size:40px;font-weight:700';
    box.innerHTML =
      '<div class="num">¥111.11</div><div class="num">¥888.88</div><div class="num">¥1,234.50</div><div class="num">¥9,999,999.99</div>';
    document.body.append(box);
  });
  await shot(page, 'd01-digits', info.project.name);
  expect(m.loaded, 'JZ Serif 已加载').toBe(true);
  expect(Math.abs(m.w111 - m.w888), `111.11=${m.w111} 888.88=${m.w888}`).toBeLessThanOrEqual(0.05);
  const ws = Object.values(m.digits);
  expect(Math.max(...ws) - Math.min(...ws), JSON.stringify(m.digits)).toBeLessThanOrEqual(0.05);
  expect(bytes).toBeLessThanOrEqual(Math.floor(21.5 * 1024)); // D-01：Jason 同意放宽到 21.5 KB（v1.3）
});

test('D-02 保存失败：错误不遮住“取消”，“取消”在最上层且能点', async ({ page }, info) => {
  await open(page);
  await page.getByTestId('fab').click();
  await keys(page, '35');
  await failWrites(page, true);
  await page.locator('.cat').first().click();
  const err = page.getByRole('alert');
  await expect(err.first()).toBeVisible();
  await page.waitForTimeout(300);
  const cancel = page.getByRole('button', { name: '取消', exact: true });
  const geo = await cancel.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const pts = [
      [r.left + r.width / 2, r.top + r.height / 2],
      [r.left + 4, r.top + 4],
      [r.right - 4, r.bottom - 4],
    ];
    const top = pts.map(([x, y]) => {
      const t = document.elementFromPoint(x!, y!);
      return !!t && (t === el || el.contains(t));
    });
    const alerts = [...document.querySelectorAll('[role="alert"]')].map((a) => {
      const b = a.getBoundingClientRect();
      return {
        top: Math.round(b.top),
        bottom: Math.round(b.bottom),
        overlap: !(b.bottom <= r.top || b.top >= r.bottom || b.right <= r.left || b.left >= r.right),
      };
    });
    return {
      cancel: { top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) },
      onTop: top,
      alerts,
    };
  });
  const errText = await err.first().innerText();
  // 顺带记录：错误条占位后，渠道/备注行和分类区是否还完整可见（小屏观察项）
  const metaRow = await page.evaluate(() => {
    const r = (q: string) => {
      const e = document.querySelector(q);
      if (!e) return null;
      const b = e.getBoundingClientRect();
      return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) };
    };
    return { cats: r('.cats'), meta: r('.meta'), keys: r('.keys') };
  });
  const hits = under44(await measureHits(page));
  record(info.project.name, 'D-02', { ...geo, errText, metaRow, under44: hits });
  await shot(page, 'd02-save-error', info.project.name);
  expect(geo.onTop, '“取消”三个采样点都在最上层').toEqual([true, true, true]);
  expect(
    geo.alerts.some((a) => a.overlap),
    '错误提示与“取消”重叠',
  ).toBe(false);
  await cancel.click();
  await expect(page.getByTestId('sheet')).toBeHidden();
  await failWrites(page, false);
  // 恢复写入后能正常记账（失败没有留下脏状态）
  await page
    .getByRole('button', { name: '知道了' })
    .click()
    .catch(() => {});
  await page.getByTestId('fab').click();
  await keys(page, '35');
  await page.locator('.cat').first().click();
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
});

test('D-03 分类区下沉：分类 / 备注行贴近键盘（约 12px），留白在算式提示和分类之间', async ({ page }, info) => {
  await open(page);
  await page.getByTestId('fab').click();
  await keys(page, '28+8.5');
  await page.waitForTimeout(300);
  const L = await page.evaluate(() =>
    Object.fromEntries(
      ['.top', '.amt', '.expr', '.cats', '.meta', '.keys'].map((q) => {
        const r = document.querySelector(q)!.getBoundingClientRect();
        return [q, { top: Math.round(r.top * 10) / 10, bottom: Math.round(r.bottom * 10) / 10 }];
      }),
    ),
  );
  const gapMetaKeys = Math.round((L['.keys']!.top - L['.meta']!.bottom) * 10) / 10;
  const gapExprCats = Math.round((L['.cats']!.top - L['.expr']!.bottom) * 10) / 10;
  record(info.project.name, 'D-03', { layout: L, gapMetaKeys, gapExprCats, viewport: page.viewportSize() });
  await shot(page, 'd03-sheet', info.project.name);
  expect(gapMetaKeys, '备注行底边到键盘顶边').toBeGreaterThanOrEqual(8);
  expect(gapMetaKeys).toBeLessThanOrEqual(16);
});

test('点击区复测：各状态实际点击区 ≥ 44×44（::before 扩展计入；被弹层盖住的不算）', async ({ page }, info) => {
  // 07a 曾记录的 P2 遗留（seg 宽 40、渠道 chip 高 36、备注高 37、toast 撤销高 40）已随 redesign 修好，13 / 14 / 15 Pro Max 实测通过。
  // SE（375×667）仍失败：「再记」后 toast 盖住分类区，居住 / 娱乐 / 订阅 / 更多 只剩 11.5px 可点；前端修好后去掉这一行。
  test.fail(info.project.name === 'iphonese-webkit', 'SE：toast 盖住分类区，点击区 < 44（前端）');
  await open(page);
  const toastGone = () => expect(page.getByTestId('toast')).toBeHidden({ timeout: 8000 });
  const states: [string, () => Promise<void>][] = [
    ['明细', async () => {}],
    [
      '记一笔',
      async () => {
        await page.getByTestId('fab').click();
        await keys(page, '35');
      },
    ],
    [
      '记一笔·保存后toast',
      async () => {
        await page.locator('[data-key="again"]').click();
        await expect(page.getByTestId('toast')).toBeVisible();
      },
    ],
    [
      '操作单',
      async () => {
        await page.getByRole('button', { name: '取消', exact: true }).click();
        await expect(page.getByTestId('sheet')).toBeHidden();
        await toastGone();
        await page.getByTestId('tx-row').first().click();
      },
    ],
    [
      '我的',
      async () => {
        await page.getByRole('dialog', { name: '这笔记录' }).getByRole('button', { name: '取消' }).click();
        await page.getByRole('button', { name: '我的' }).click();
      },
    ],
  ];
  const all: Record<string, unknown> = {};
  const bad: string[] = [];
  for (const [name, go] of states) {
    await go();
    await page.waitForTimeout(300);
    const h = await measureHits(page);
    all[name] = { under44: under44(h), obscured: obscured(h).map((x) => x.label || x.el), all: h };
    for (const x of under44(h))
      bad.push(`${name}:${x.label || x.el} 实际 ${x.hitW}×${x.hitH}（视觉 ${x.visualW}×${x.visualH}）`);
  }
  record(info.project.name, 'hit', all);
  info.annotations.push({ type: 'under44', description: bad.join('；') || '无' });
  expect.soft(bad, '实际点击区 < 44×44').toEqual([]);
});

test('观察：保存后 5 秒内 toast 是否盖住操作单按钮（只记录，不判失败）', async ({ page }, info) => {
  await open(page);
  await page.getByTestId('fab').click();
  await keys(page, '35');
  await page.locator('.cat').first().click();
  await expect(page.getByTestId('toast')).toBeVisible();
  await page.getByTestId('tx-row').first().click();
  await page.waitForTimeout(300);
  const h = (await measureHits(page)).filter((x) => ['删除这笔', '取消', '撤销'].includes(x.label));
  record(info.project.name, 'toast-over-actions', h);
  await shot(page, 'obs-toast-over-actions', info.project.name);
  info.annotations.push({
    type: 'toast-over-actions',
    description: h.map((x) => `${x.label} 实际 ${x.hitW}×${x.hitH}（视觉 ${x.visualW}×${x.visualH}）`).join('；'),
  });
});
