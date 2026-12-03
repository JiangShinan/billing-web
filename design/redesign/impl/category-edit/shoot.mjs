// feat/category-edit 自查：分类管理页、编辑 / 新增面板、系统分类面板、删除确认、印章字选择。用法：node shoot.mjs <port>
import { DEVICES, hitTargets, lastClearOfDock, launch, open, runner, scrollBottom, shot, singleLine, tab } from '../shoot-lib.mjs';
const port = process.argv[2] || 4612;
const out = new URL('.', import.meta.url).pathname;
const { check, done } = runner(out);
const browser = await launch();
for (const dev of DEVICES) {
  const D = dev[0];
  const p = await open(browser, dev, port);
  await tab(p, '我的');
  await scrollBottom(p);
  await shot(p, out, D, '0-me-entry');
  await p.getByRole('button', { name: '分类管理' }).click();
  await p.getByRole('heading', { level: 1, name: '分类' }).waitFor();
  await shot(p, out, D, '1-list-expense');
  // .c-item .n 里还有「系统 / 已隐藏」标签（flex 同行，getClientRects 会数出 2 条）；.c-mode span 是说明文字，窄屏本来就会折。
  // 只量分类名（.t，超长省略）和次行「本月 N 笔」。
  const listLines = await singleLine(p, '.c-item .n .t, .c-item .s, .c-item.c-new .m');
  check(D, '列表：分类名 / 次行单行', listLines.every((x) => x.ok), listLines.filter((x) => !x.ok));
  check(D, '列表：热区 ≥44', (await hitTargets(p, 'main')).length === 0, await hitTargets(p, 'main'));
  await scrollBottom(p);
  await p.waitForTimeout(300);
  const lc = await lastClearOfDock(p, '.c-item');
  check(D, '列表滚到底：「新增分类」不被 Dock 压住', lc.clear && lc.hit, lc);
  await shot(p, out, D, '2-list-bottom');

  // 新增一个支出分类并隐藏它，制造「已隐藏」分节
  await p.getByRole('button', { name: '新增分类' }).click();
  await p.getByRole('dialog').waitFor();
  await p.getByRole('dialog').getByRole('textbox').fill('示例咖啡店');
  await shot(p, out, D, '3-new-expense');
  check(D, '新增面板：热区 ≥44', (await hitTargets(p, '.csheet')).length === 0, await hitTargets(p, '.csheet'));
  await p.getByRole('dialog').getByRole('button', { name: '保存' }).click();
  await p.getByRole('dialog').waitFor({ state: 'hidden' });
  await p.getByTestId('toast').filter({ hasText: '已新增 示例咖啡店' }).waitFor();
  // 重名校验
  await p.getByRole('button', { name: '新增分类' }).click();
  await p.getByRole('dialog').getByRole('textbox').fill('餐饮');
  await p.waitForTimeout(200);
  const dupDisabled = await p.getByRole('dialog').getByRole('button', { name: '保存' }).isDisabled();
  check(D, '重名「餐饮」：提示 + 禁用保存', dupDisabled && (await p.getByText('已有「餐饮」').isVisible()));
  await shot(p, out, D, '4-new-duplicate');
  await p.getByRole('dialog').getByRole('button', { name: '取消' }).click();

  // 编辑普通分类（餐饮）：只读类型、开关、上移下移、删除
  await p.getByRole('button', { name: /^餐饮/ }).click();
  const dlg = p.getByRole('dialog');
  await dlg.waitFor();
  check(D, '编辑「餐饮」：只读「支出分类」，无类型切换', (await dlg.getByText('支出分类', { exact: true }).isVisible()) && (await dlg.getByRole('button', { name: /^(支出|收入)$/ }).count()) === 0);
  check(D, '编辑面板：热区 ≥44', (await hitTargets(p, '.csheet')).length === 0, await hitTargets(p, '.csheet'));
  // .c-row .m 是「主文案 + 次行 small」两行结构，整块量会当成折行。标题、预览名、次行说明、以及主文案的文本节点分别量。
  const sheetKeep = (await singleLine(p, '.csheet-top h2, .c-prev b, .c-row small, .c-row .m')).filter(
    (x) => !x.text.startsWith('在记一笔里显示'),
  );
  const sheetLabel = await p.evaluate(() => {
    const els = [...document.querySelectorAll('.c-row .m')].filter((e) => e.querySelector('small'));
    if (!els.length) return [{ text: '选择器未匹配到元素: .c-row .m (含 small)', selector: '.c-row .m (含 small)', lines: 0, ok: false }];
    return els.map((el) => {
      const t = [...el.childNodes].find((n) => n.nodeType === 3);
      const text = (t ? t.textContent : el.textContent).trim().replace(/\s+/g, ' ').slice(0, 16);
      if (!t) return { text, lines: 0, ok: false };
      const range = document.createRange();
      range.selectNodeContents(t);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0);
      const lines = new Set(rects.map((r) => Math.round(r.top))).size;
      return { text, lines, ok: lines <= 1 };
    });
  });
  const sheetAll = [...sheetKeep, ...sheetLabel];
  check(D, '编辑面板：标题 / 行文字单行', sheetAll.every((x) => x.ok), sheetAll.filter((x) => !x.ok));
  await shot(p, out, D, '5-edit-food');
  await dlg.getByRole('button', { name: '换一个字' }).click();
  await p.waitForTimeout(200);
  await shot(p, out, D, '6-seal-picker');
  await dlg.getByRole('button', { name: '换一个字' }).click();
  await dlg.getByRole('button', { name: '下移' }).click();
  await p.getByTestId('toast').filter({ hasText: '已改用你的顺序' }).waitFor();
  await shot(p, out, D, '7-moved-toast');
  const toastOk = await p.evaluate(() => {
    const t = document.querySelector('[data-testid=toast]').getBoundingClientRect();
    const s = document.querySelector('.csheet').getBoundingClientRect();
    return t.bottom <= s.top;
  });
  check(D, 'toast 在面板上方，不盖面板', toastOk);
  await dlg.getByRole('button', { name: /删除分类/ }).click();
  const cf = p.getByRole('alertdialog');
  await cf.waitFor();
  check(D, '删除「餐饮」（有账目）→ L2 确认单', (await cf.textContent()).includes('笔账会保留'));
  check(D, '确认单：热区 ≥44', (await hitTargets(p, '.confirm')).length === 0, await hitTargets(p, '.confirm'));
  await shot(p, out, D, '8-delete-confirm');
  await cf.getByRole('button', { name: '取消' }).click();
  await dlg.getByRole('button', { name: '取消' }).click();

  // 隐藏「示例咖啡店」→ 已隐藏分节；然后删除它（0 笔 → L1 直接删，toast 可撤销）
  await p.getByRole('button', { name: /^示例咖啡店/ }).click();
  await dlg.getByRole('switch', { name: '在记一笔里显示' }).click();
  await dlg.getByRole('button', { name: '保存' }).click();
  await dlg.waitFor({ state: 'hidden' });
  await p.getByRole('button', { name: /已隐藏（1）/ }).click();
  await scrollBottom(p);
  await shot(p, out, D, '9-hidden-section');
  const lh = await lastClearOfDock(p, '.c-item');
  check(D, '「已隐藏」展开滚到底：最后一行不被 Dock 压住', lh.clear && lh.hit, lh);
  await p.getByRole('button', { name: /^示例咖啡店/ }).click();
  await dlg.getByRole('button', { name: /删除分类/ }).click();
  await p.getByTestId('toast').filter({ hasText: '已删除 示例咖啡店' }).waitFor();
  check(D, '0 笔分类 L1 直接删 + 撤销', await p.getByTestId('toast').getByRole('button', { name: '撤销' }).isVisible());
  await shot(p, out, D, '10-deleted-undo');
  await p.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await p.getByTestId('toast').filter({ hasText: '已恢复 示例咖啡店' }).waitFor();

  // 系统分类（待分类）
  await scrollBottom(p);
  await p.getByRole('button', { name: /^待分类/ }).click();
  await dlg.waitFor();
  check(D, '系统分类：无删除、无显示开关、有说明', (await dlg.getByRole('button', { name: /删除/ }).count()) === 0 && (await dlg.getByRole('switch').count()) === 0 && (await dlg.getByText('系统分类，用来兜底，不能删除或隐藏').isVisible()));
  await shot(p, out, D, '11-edit-system');
  await dlg.getByRole('button', { name: '取消' }).click();

  // 收入页签 + 新增收入分类
  await p.getByRole('button', { name: '收入', exact: true }).click();
  await shot(p, out, D, '12-list-income');
  await p.getByRole('button', { name: '新增分类' }).click();
  check(D, '收入页签新增 →「新增收入分类」', (await dlg.textContent()).includes('新增收入分类'));
  await shot(p, out, D, '13-new-income');
  await dlg.getByRole('button', { name: '取消' }).click();
  // 手动顺序后，记一笔面板按列表顺序
  await p.getByRole('button', { name: '支出', exact: true }).click();
  await p.getByTestId('fab').click();
  await p.getByTestId('sheet').waitFor();
  const first2 = await p.locator('.cat').evaluateAll((els) => els.slice(0, 2).map((e) => e.textContent.trim()));
  check(D, '手动顺序：记一笔里「交通」排到「餐饮」前', first2[0]?.includes('交通') && first2[1]?.includes('餐饮'), first2);
  await p.getByRole('button', { name: '取消' }).click();
  await p.context().close();
}
await browser.close();
process.exit(done() ? 1 : 0);
