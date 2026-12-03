// feat/category-edit 回归修复的三机型实测 + 截图（修复前后各跑一次）。
// 用法：node fix-shoot.mjs <port> <before|after>。每个可点区域用 elementFromPoint 采样（和 QA hit.ts 同算法），不是读 CSS 尺寸。
// ① 「我的」滚到顶部时的「分类管理」行  ② 分类页「‹ 我的」  ③ 手动排序时的「恢复自动排序」  ④ toast 显示时「新增分类」和最后一行
import { writeFileSync } from 'node:fs';
import { DEVICES, launch, open, sampledHit, scrollBottom, shot, tab } from '../shoot-lib.mjs';
const port = process.argv[2] || 4651;
const label = process.argv[3] || 'after';
const out = new URL('./fix/', import.meta.url).pathname;
const browser = await launch();
const res = {};
const ok = (h) => h.w >= 44 && h.h >= 44;
let bad = 0;
const rec = (D, k, h, extra = {}) => {
  (res[D] ||= {})[k] = { ...h, ok: ok(h), ...extra };
  if (!ok(h)) bad++;
  console.log(ok(h) ? 'ok  ' : 'FAIL', label, D, k, JSON.stringify(h));
};
for (const dev of DEVICES) {
  const D = dev[0];
  const p = await open(browser, dev, port);
  const pre = (n) => `${label}-${n}`;
  // ① 我的（滚动位置 0）
  await tab(p, '我的');
  await p.waitForTimeout(500);
  const me = p.getByRole('button', { name: '分类管理' });
  const vis = await me.evaluate((e) => e.getBoundingClientRect().top < innerHeight);
  rec(D, '1-我的·分类管理（滚动位置 0）', vis ? await sampledHit(me) : { w: 0, h: 0, visualW: 0, visualH: 0, covered: true, note: '在屏幕外' });
  await shot(p, out, D, pre('1-me-top'));
  // ② 返回
  await me.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await me.click();
  await p.getByRole('heading', { level: 1, name: '分类' }).waitFor();
  await p.waitForTimeout(700);
  rec(D, '2-分类页·‹ 我的', await sampledHit(p.locator('.back')));
  await shot(p, out, D, pre('2-back'));
  // ③ 手动排序 → 恢复自动排序
  await p.getByRole('button', { name: /^餐饮/ }).click();
  const dlg = p.getByRole('dialog');
  await dlg.getByRole('button', { name: '下移' }).click();
  await p.getByTestId('toast').filter({ hasText: '已改用你的顺序' }).waitFor();
  await dlg.getByRole('button', { name: '取消' }).click();
  await dlg.waitFor({ state: 'hidden' });
  await p.waitForTimeout(2300);
  rec(D, '3-手动排序·恢复自动排序', await sampledHit(p.getByRole('button', { name: '恢复自动排序' })));
  await shot(p, out, D, pre('3-restore-auto'));
  // ④ toast 与列表底部：新增一个分类（toast 2 秒），toast 显示期间滚到底，量「新增分类」和最后一行
  await p.getByRole('button', { name: '新增分类' }).evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await p.getByRole('button', { name: '新增分类' }).click();
  await p.getByRole('dialog').getByRole('textbox').fill('示例咖啡店');
  await p.getByRole('dialog').getByRole('button', { name: '保存' }).click();
  await p.getByRole('dialog').waitFor({ state: 'hidden' });
  await p.getByTestId('toast').waitFor();
  await p.waitForTimeout(150);
  await p.evaluate(() => {
    const s = document.querySelector('main.scroll');
    s.scrollTop = s.scrollHeight;
  });
  await p.waitForTimeout(150);
  const items = p.locator('.c-list .c-item');
  const n = await items.count();
  const newBtn = p.getByRole('button', { name: '新增分类' });
  const lastRow = items.nth(n - 2); // 「新增分类」前面的最后一个分类行
  rec(D, '4-toast 显示时·新增分类', await sampledHit(newBtn));
  rec(D, '4-toast 显示时·最后一行分类', await sampledHit(lastRow));
  await shot(p, out, D, pre('4-toast-bottom'));
  await p.context().close();
}
writeFileSync(`${out}${label}-metrics.json`, JSON.stringify(res, null, 1));
await browser.close();
console.log(bad ? `${label}: ${bad} 项不足 44×44` : `${label}: 全部 ≥ 44×44`);
