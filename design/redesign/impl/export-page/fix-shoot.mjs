// feat/export-page 视觉回归：5a/5c 正文左右边距与页头、底部按钮对齐；5a 提示里的文件名整体不断行。
// 用法：node fix-shoot.mjs <port> <before|after>
import { writeFileSync } from 'node:fs';
import { DEVICES, launch, open, shot, tab } from '../shoot-lib.mjs';

const port = process.argv[2] || 4670;
const label = process.argv[3] || 'after';
const out = new URL('./fix/', import.meta.url).pathname;
const browser = await launch();
const res = {};
let bad = 0;

const measure = (p) =>
  p.evaluate(() => {
    const r = (el) => {
      const b = el.getBoundingClientRect();
      return { left: Math.round(b.left * 10) / 10, right: Math.round(b.right * 10) / 10 };
    };
    const hd = document.querySelector('.xp-hd');
    const btn = document.querySelector('.xpg-foot .btn.primary') || document.querySelector('.xpg-foot .btn');
    const kids = [...document.querySelectorAll('.xpg-body > *')].filter((e) => e.getBoundingClientRect().height > 0);
    const body = {
      left: Math.round(Math.min(...kids.map((e) => e.getBoundingClientRect().left)) * 10) / 10,
      right: Math.round(Math.max(...kids.map((e) => e.getBoundingClientRect().right)) * 10) / 10,
    };
    const eq = (a, b) => Math.abs(a - b) < 0.6;
    const H = r(hd);
    const B = r(btn);
    const aligned = eq(H.left, body.left) && eq(H.right, body.right) && eq(B.left, body.left) && eq(B.right, body.right);
    const fn = document.querySelector('.xpg-fn');
    let filename = null;
    if (fn) {
      const range = document.createRange();
      range.selectNodeContents(fn);
      const rects = [...range.getClientRects()].filter((x) => x.width > 0);
      const lines = new Set(rects.map((x) => Math.round(x.top))).size;
      filename = { text: fn.textContent.trim(), lines, ok: lines <= 1, w: Math.round(fn.getBoundingClientRect().width * 10) / 10 };
    }
    return { hd: H, body, btn: B, aligned, filename };
  });

for (const dev of DEVICES) {
  const D = dev[0];
  const p = await open(browser, dev, port);
  await tab(p, '我的');
  await p.getByRole('button', { name: '全部导出' }).click();
  await p.getByRole('heading', { level: 1, name: '导出' }).waitFor();
  await p.waitForTimeout(300);
  const a = await measure(p);
  (res[D] ||= {})['5a'] = a;
  if (!a.aligned || (a.filename && !a.filename.ok)) bad++;
  console.log((a.aligned && (!a.filename || a.filename.ok) ? 'ok  ' : 'FAIL'), label, D, '5a', JSON.stringify(a));
  await shot(p, out, D, `${label}-5a`);
  await p.getByTestId('export-generate').click();
  await p.getByTestId('export-status').waitFor();
  await p.waitForTimeout(200);
  const c = await measure(p);
  res[D]['5c'] = c;
  if (!c.aligned) bad++;
  console.log((c.aligned ? 'ok  ' : 'FAIL'), label, D, '5c', JSON.stringify(c));
  await shot(p, out, D, `${label}-5c`);
  await p.context().close();
}
writeFileSync(`${out}${label}-metrics.json`, JSON.stringify(res, null, 1));
await browser.close();
console.log(bad ? `${label}: ${bad} 项未过` : `${label}: 对齐和文件名全部通过`);
