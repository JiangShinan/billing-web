// feat/pie-quandian 点击区修复自查：统计页「分类图例」4 行 + 收支切换 + 月份切换，三机型。
// 用法：node shoot.mjs <port> <before|after>（先 pnpm build，再 node scripts/serve.mjs <port>）
// 点击区 = shoot-lib 的 sampledHit（与 QA tests/qa/hit.ts 同算法，elementFromPoint 每 0.5px 采样）。
import { DEVICES, launch, open, tab, sampledHit, singleLine, runner } from '../../shoot-lib.mjs';
import { writeFileSync } from 'node:fs';
const [port, tag] = [process.argv[2], process.argv[3] || 'after'];
const out = new URL('.', import.meta.url).pathname;
const { check, done } = runner(out);
const b = await launch();
const metrics = {};
for (const D of DEVICES) {
  const p = await open(b, D, port);
  await tab(p, '统计');
  await p.waitForSelector('.legend button');
  await p.waitForTimeout(900);
  const rows = [];
  const targets = [
    ['上个月', p.getByRole('button', { name: '上个月', exact: true })],
    ['下个月', p.getByRole('button', { name: '下个月', exact: true })],
    ['支出', p.getByRole('button', { name: '支出', exact: true })],
    ['收入', p.getByRole('button', { name: '收入', exact: true })],
  ];
  const n = await p.locator('.legend button').count();
  for (let i = 0; i < n; i++) targets.push([`图例${i + 1}`, p.locator('.legend button').nth(i)]);
  for (const [name, loc] of targets) {
    await loc.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const h = await sampledHit(loc);
    const label = name.startsWith('图例') ? await loc.locator('.ln').innerText() : name;
    rows.push({ name, label, ...h });
    // 取整（QA 同款 Math.round）后 ≥44；0.5px 采样步长会把 44 量成 43.5
    check(D[0], `${tag} ${name} 点击区 ≥44×44（${h.w}×${h.h}，视觉 ${h.visualW}×${h.visualH}）`, !h.covered && Math.round(h.w) >= 44 && Math.round(h.h) >= 44, h);
  }
  metrics[D[0]] = rows;
  const ln = await singleLine(p, '.legend .ln');
  check(D[0], `${tag} 图例名称单行`, ln.every((x) => x.ok), ln);
  await p.evaluate(() => (document.querySelector('main.scroll').scrollTop = 0));
  await p.waitForTimeout(200);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: `${out}/${tag}-${D[0]}-stats-top.png` });
  await p.context().close();
}
await b.close();
writeFileSync(`${out}/${tag}-metrics.json`, JSON.stringify(metrics, null, 1));
process.exitCode = done() ? 1 : 0;
