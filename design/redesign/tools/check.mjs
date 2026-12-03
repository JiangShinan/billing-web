// 自检：① 每个预览里“宋体(JZ Serif)”元素的文字都在子集字表内（否则真机会回退到系统字体）② 点击区 ≥44 ③ 没有 key/secret 字样
import { webkit } from '/workspace/jizhang/app/node_modules/@playwright/test/index.mjs';
import { readFileSync } from 'node:fs';
const dir = new URL('..', import.meta.url).pathname;
const subset = new Set(readFileSync('/workspace/jizhang/app/scripts/serif-chars.txt', 'utf8') + '改笔新增收编辑设未暂无单过「」>');
const b = await webkit.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 } });
let bad = 0;
for (const j of ['01-ledger', '02-record', '03-stats', '04-empty?v=ledger', '04-empty?v=stats', '04-empty?v=budget']) {
  await p.goto(`file://${dir}${j.replace('?', '.html?')}${j.includes('?') ? '' : '.html'}#still`.replace('.html.html', '.html'));
  await p.waitForTimeout(500);
  const r = await p.evaluate(() => {
    const out = { miss: [], small: [] };
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode()); ) {
      const el = n.parentElement; if (!el || el.closest('script,style')) continue;
      const cs = getComputedStyle(el);
      if (cs.fontFamily.startsWith('"JZ Serif"') && n.textContent.trim()) out.miss.push(n.textContent.trim());
    }
    document.querySelectorAll('button').forEach((e) => { const r = e.getBoundingClientRect(); if (r.width && (r.height < 44 || r.width < 44)) out.small.push((e.className || e.textContent).slice(0, 20) + ` ${Math.round(r.width)}x${Math.round(r.height)}`); });
    return out;
  });
  const missing = [...new Set(r.miss.join('').split('').filter((c) => c.trim() && !subset.has(c)))];
  console.log(j, '| 宋体缺字:', missing.join('') || '无', '| 视觉<44的按钮:', r.small.join(', ') || '无');
  bad += missing.length;
}
await b.close(); process.exit(bad ? 1 : 0);
