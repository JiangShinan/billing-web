// 反向验证：往页面里注入 CSS / DOM 制造问题，确认几何检查都能报出来（报告里点名元素、坐标、面积）。
// 这是检查工具自己的回归：改了 layout-geometry.ts 之后必须保持全绿，否则说明有一类问题漏检了。
// 每条用例先确认「注入前这一类问题不存在」，再注入，再确认报出。注入只改当前页面，用例结束页面即销毁。
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import {
  EVIDENCE_DIR,
  auditLayout,
  expectLayoutClean,
  settle,
  type Issue,
  type IssueKind,
} from '../helpers/layout-geometry';
import { RICH, expect, keys, seedRows, showUpdateBanner, tab, test, toastOverSheet } from './fixtures';

// 页面有 CSP（style-src 不含 unsafe-inline），<style> 标签会被拦；用构造样式表（adoptedStyleSheets）注入，不改 CSP
const css = (page: Page, text: string) =>
  page.evaluate((t) => {
    const sh = new CSSStyleSheet();
    sh.replaceSync(t);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sh];
  }, text);
const has = (res: { issues: Issue[] }, kind: IssueKind, re: RegExp) =>
  res.issues.filter((i) => i.level === 'error' && i.kind === kind && re.test(i.message));
const scrollEnd = (page: Page) =>
  page.evaluate(() => {
    const s =
      [...document.querySelectorAll<HTMLElement>('main.scroll')].find(
        (m) => m.getClientRects().length > 0 && getComputedStyle(m).visibility !== 'hidden',
      ) ?? null;
    if (s) s.scrollTop = s.scrollHeight;
  });

test.describe('反向验证：注入问题，检查必须报出', () => {
  test('重叠：金额压到备注上（text 重叠）', async ({ app, layoutOpts }) => {
    await seedRows(app, RICH());
    expect(has(await auditLayout(app, layoutOpts), 'overlap', /./)).toHaveLength(0);
    await css(app, '.card > div:first-child [data-testid="tx-row"] .a{position:relative;left:-150px}');
    const r = has(await auditLayout(app, layoutOpts), 'overlap', /span\.a.*重叠 [\d.]+×[\d.]+/);
    expect(r.length, '应报出金额与备注的重叠').toBeGreaterThan(0);
    expect(r[0]!.boxes.length).toBe(2);
  });

  test('重叠：被下一行压住（可点元素重叠 + 点击区被抢）', async ({ app, layoutOpts }) => {
    await seedRows(app, RICH());
    const before = await auditLayout(app, layoutOpts);
    expect(has(before, 'overlap', /tx-row/)).toHaveLength(0);
    expect(has(before, 'covered', /tx-row/)).toHaveLength(0);
    await css(app, '.card > div + div{margin-top:-26px;position:relative}');
    const res = await auditLayout(app, layoutOpts);
    expect(has(res, 'overlap', /tx-row.*与.*tx-row/).length, '行与行重叠').toBeGreaterThan(0);
    const c = has(res, 'covered', /tx-row.*盖住/);
    expect(c.length, '上一行的点击区被下一行抢走').toBeGreaterThan(0);
  });

  test('越界：金额推出屏幕右侧 + 页面横向滚动', async ({ app, layoutOpts }) => {
    await seedRows(app, RICH());
    const before = await auditLayout(app, layoutOpts);
    expect(has(before, 'out-of-viewport', /./)).toHaveLength(0);
    expect(has(before, 'hscroll', /./)).toHaveLength(0);
    await css(app, '.card > div:first-child [data-testid="tx-row"] .a{position:relative;left:220px}');
    expect(has(await auditLayout(app, layoutOpts), 'out-of-viewport', /超出视口左右/).length).toBeGreaterThan(0);
    await css(app, '.app{min-width:900px}');
    expect(has(await auditLayout(app, layoutOpts), 'hscroll', /横向滚动/).length).toBeGreaterThan(0);
  });

  test('越界：文字被 overflow:hidden 截断（无省略号）', async ({ app, layoutOpts }) => {
    await seedRows(app, RICH());
    expect(has(await auditLayout(app, layoutOpts), 'overflow', /./)).toHaveLength(0);
    await css(
      app,
      '.card > div:first-child [data-testid="tx-row"] .m{max-width:30px;overflow:hidden}.card > div:first-child [data-testid="tx-row"] .n{white-space:nowrap}',
    );
    expect(has(await auditLayout(app, layoutOpts), 'overflow', /截断|超出自身容器/).length).toBeGreaterThan(0);
  });

  test('越界：刘海 / Home 指示条区域放了可点元素', async ({ app, layoutOpts, safe }) => {
    test.skip(safe.bottom === 0, '无 Home 指示条的机型只验刘海区');
    await tab(app, '我的');
    expect(has(await auditLayout(app, layoutOpts), 'safe-area', /./)).toHaveLength(0);
    await css(app, 'nav.tab{padding-bottom:0 !important;bottom:-20px !important}');
    expect(has(await auditLayout(app, layoutOpts), 'safe-area', /Home 指示条/).length).toBeGreaterThan(0);
  });

  test('对齐：第二行金额右缘偏 3px', async ({ app, layoutOpts }) => {
    await seedRows(app, RICH());
    expect(has(await auditLayout(app, layoutOpts), 'align', /./)).toHaveLength(0);
    await css(app, '.card > div:nth-child(2) [data-testid="tx-row"] .a{position:relative;left:-3px}');
    const r = has(await auditLayout(app, layoutOpts), 'align', /流水金额右缘.*不齐/);
    expect(r.length, '应报出金额右缘不齐').toBeGreaterThan(0);
    expect(r[0]!.message).toMatch(/= [\d.]+/);
  });

  test('对齐：分类印章顶偏 2px（同一行）', async ({ app, layoutOpts }) => {
    await app.getByTestId('fab').click();
    await expect(app.getByTestId('sheet')).toBeVisible();
    expect(has(await auditLayout(app, layoutOpts), 'align', /./)).toHaveLength(0);
    await css(app, '.cats .cat:nth-child(2) .seal{position:relative;top:2px}');
    expect(has(await auditLayout(app, layoutOpts), 'align', /分类印章顶/).length).toBeGreaterThan(0);
  });

  test('单字折行：短标题被挤成一字一行', async ({ app, layoutOpts }) => {
    await tab(app, '我的');
    expect(has(await auditLayout(app, layoutOpts), 'short-text-wrapped', /./)).toHaveLength(0);
    await css(app, 'h1{width:1.1em;word-break:break-all}');
    const r = has(await auditLayout(app, layoutOpts), 'short-text-wrapped', /我 \/ 的/);
    expect(r.length, 'h1「我的」折成两行').toBeGreaterThan(0);
  });

  test('点击区：真的比 44 小（把按钮压到 30 高）', async ({ app, layoutOpts }) => {
    await tab(app, '我的');
    await expect(app.getByTestId('export-all')).toBeVisible();
    expect(has(await auditLayout(app, layoutOpts), 'hit-area', /export-all/)).toHaveLength(0);
    await css(
      app,
      '[data-testid="export-all"]{flex:none !important;min-height:30px !important;height:30px !important;padding:0 !important}',
    );
    const r = has(await auditLayout(app, layoutOpts), 'hit-area', /export-all.*实际点击区 \d+×(29|30|31)/);
    expect(r.length).toBeGreaterThan(0);
  });

  test('遮挡①被 Dock 盖住：滚到底最后一个按钮落在 Dock 下面', async ({ app, layoutOpts }) => {
    await tab(app, '我的');
    await expect(app.getByTestId('export-all')).toBeVisible();
    await scrollEnd(app);
    expect(has(await auditLayout(app, layoutOpts), 'dock-covers', /./), '注入前不应有').toHaveLength(0);
    await css(app, 'main.scroll{padding-bottom:0 !important}.ver-space{display:none !important}');
    await scrollEnd(app);
    const r = has(
      await auditLayout(app, layoutOpts),
      'dock-covers',
      /app-version.*被 Dock 盖住|Dock 盖住了.*app-version/,
    );
    expect(r.length, '版本按钮被 Dock 盖住').toBeGreaterThan(0);
  });

  test('遮挡①续：没滚到底时，滚动内容在 Dock 下面不算缺陷', async ({ app, layoutOpts }) => {
    await seedRows(app, RICH());
    const res = await auditLayout(app, layoutOpts);
    expect(has(res, 'dock-covers', /./)).toHaveLength(0);
  });

  test('遮挡②被相邻 h1 抢走下缘', async ({ app, layoutOpts }) => {
    await tab(app, '我的');
    await expect(app.getByTestId('export-all')).toBeVisible();
    expect(has(await auditLayout(app, layoutOpts), 'covered', /./)).toHaveLength(0);
    // 一个 h1 的盒子（line-height 过大 / 负 margin 一类写法的后果）向上伸出，盖住上面按钮下缘 18px
    await app.evaluate(() => {
      // 小屏（SE）上按钮在首屏之外：先滚到视口正中再量，注入的 fixed h1 才真的压在按钮下缘上
      document.querySelector('[data-testid="export-all"]')!.scrollIntoView({ block: 'center' });
      const b = document.querySelector('[data-testid="export-all"]')!.getBoundingClientRect();
      const h = document.createElement('h1');
      h.id = '__inject';
      h.textContent = '标题';
      h.style.cssText = `position:fixed;z-index:20;margin:0;left:${b.left}px;width:${b.width}px;top:${b.bottom - 18}px;height:40px;pointer-events:auto`;
      document.body.appendChild(h);
    });
    const r = has(await auditLayout(app, layoutOpts), 'covered', /export-all.*被 h1#__inject.*盖住/);
    expect(r.length, 'h1 抢走按钮下缘').toBeGreaterThan(0);
  });

  test('遮挡③被下一行压住（卡片内下一行的盒子盖住上一行下缘）', async ({ app, layoutOpts }) => {
    await seedRows(app, RICH());
    await css(
      app,
      '.card > div{margin-bottom:-20px;position:relative}.card > div:first-child{z-index:0}.card > div + div{z-index:1}',
    );
    const r = has(await auditLayout(app, layoutOpts), 'covered', /tx-row.*盖住/);
    expect(r.length).toBeGreaterThan(0);
  });

  test('遮挡④被 toast 盖住：toast 压在记一笔面板的分类格上', async ({ app, layoutOpts }) => {
    await toastOverSheet(app);
    expect(
      has(await auditLayout(app, layoutOpts), 'toast-covers', /./),
      '注入前 toast 在金额卡下沿，不盖分类',
    ).toHaveLength(0);
    await settle(app);
    const y = await app
      .locator('.cat')
      .first()
      .evaluate((e) => e.getBoundingClientRect().top + 4);
    await css(app, `html .toast{top:${y}px !important;bottom:auto !important;pointer-events:auto !important}`);
    const res = await auditLayout(app, layoutOpts);
    expect(has(res, 'toast-covers', /toast 盖住|被 toast 盖住/).length, 'toast 盖住分类按钮').toBeGreaterThan(0);
  });

  test('遮挡④续：toast 点击穿透时视觉上盖住按钮也要报', async ({ app, layoutOpts }) => {
    await toastOverSheet(app);
    await settle(app);
    const y = await app
      .locator('.cat')
      .first()
      .evaluate((e) => e.getBoundingClientRect().top + 4);
    await css(app, `html .toast{top:${y}px !important;bottom:auto !important}`);
    expect(has(await auditLayout(app, layoutOpts), 'toast-covers', /./).length).toBeGreaterThan(0);
  });

  test('遮挡⑤更新提示条盖住页标题（提示条从占位变成悬浮）', async ({ app, layoutOpts }) => {
    await seedRows(app, RICH());
    await showUpdateBanner(app);
    expect(has(await auditLayout(app, layoutOpts), 'covered', /./), '注入前提示条是占位，不盖任何东西').toHaveLength(0);
    await css(
      app,
      '.upd-wrap{position:fixed !important;top:0;left:0;right:0;z-index:50}.app{padding-top:0 !important}',
    );
    await settle(app);
    const res = await auditLayout(app, layoutOpts);
    expect(
      has(res, 'covered', /./).length + has(res, 'out-of-viewport', /./).length + has(res, 'overlap', /./).length,
      '悬浮后应报出盖住 / 重叠',
    ).toBeGreaterThan(0);
  });

  test('热区⑥更新提示条按钮缩到 30px 高要报 hit-area', async ({ app, layoutOpts }) => {
    await seedRows(app, RICH());
    await showUpdateBanner(app);
    expect(
      has(await auditLayout(app, layoutOpts), 'hit-area', /./),
      '注入前 update-now / update-later ≥44',
    ).toHaveLength(0);
    await css(
      app,
      '[data-testid="update-later"],[data-testid="update-now"]{min-height:0 !important;height:30px !important;flex:none !important}',
    );
    await settle(app);
    expect(has(await auditLayout(app, layoutOpts), 'hit-area', /update-(now|later)/).length).toBeGreaterThan(0);
  });

  test('报告：失败时给出点名元素、坐标、重叠面积，并落盘标注截图', async ({ app, layoutOpts }, info) => {
    await seedRows(app, RICH());
    await css(app, '.card > div:first-child [data-testid="tx-row"] .a{position:relative;left:-150px}');
    const err = await expectLayoutClean(app, info, '自测·故意注入的重叠', layoutOpts).then(
      () => null,
      (e: Error) => e,
    );
    expect(err, '注入重叠后 expectLayoutClean 必须失败').not.toBeNull();
    expect(err!.message).toMatch(
      /\[overlap\].*span\.a.*重叠 [\d.]+×[\d.]+（[\d.]+ px²），x [\d.]+–[\d.]+，y [\d.]+–[\d.]+/,
    );
    const tag = `${info.project.name}-自测_故意注入的重叠`;
    expect(fs.statSync(path.join(EVIDENCE_DIR, `${tag}.png`)).size, '标注截图').toBeGreaterThan(5_000);
    expect(fs.existsSync(path.join(EVIDENCE_DIR, `${tag}.txt`))).toBe(true);
    // 把预期失败的证据挪到 selftest 子目录，避免和真实检查结果混在一起
    const dir = path.join(EVIDENCE_DIR, 'selftest');
    fs.mkdirSync(dir, { recursive: true });
    for (const ext of ['png', 'txt', 'json'])
      fs.renameSync(path.join(EVIDENCE_DIR, `${tag}.${ext}`), path.join(dir, `${tag}.${ext}`));
  });

  test('已登记的已知问题消失时用例失败（提醒移除条目）', async ({ app, layoutOpts }, info) => {
    await tab(app, '我的');
    const err = await expectLayoutClean(app, info, '自测·过期的已知问题', {
      ...layoutOpts,
      known: [{ kind: 'overlap', match: '不存在的元素', reason: '自测：这条登记已经过期' }],
    }).then(
      () => null,
      (e: Error) => e,
    );
    expect(err?.message).toMatch(/已知问题没有再出现/);
    const tag = `${info.project.name}-自测_过期的已知问题`;
    const dir = path.join(EVIDENCE_DIR, 'selftest');
    fs.mkdirSync(dir, { recursive: true });
    for (const ext of ['txt'])
      if (fs.existsSync(path.join(EVIDENCE_DIR, `${tag}.${ext}`)))
        fs.renameSync(path.join(EVIDENCE_DIR, `${tag}.${ext}`), path.join(dir, `${tag}.${ext}`));
    for (const ext of ['png', 'json']) fs.rmSync(path.join(EVIDENCE_DIR, `${tag}.${ext}`), { force: true });
  });
});

// keys 在这里没用到，保留导出以便新增用例时直接用
void keys;
