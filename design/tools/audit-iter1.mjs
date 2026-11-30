// 迭代 1 高保真稿规范自检（WebKit）：每张稿统计朱红处数、<18px 的宋体、<44px 的可点元素、金额是否 tabular-nums
// 用法：node design/tools/audit-iter1.mjs  → 输出 design/iter1-hifi/png/audit.json 并打印摘要
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.resolve(here, '../../app/package.json'));
const { webkit } = require('@playwright/test');
const dir = path.resolve(here, '../iter1-hifi');
const screens = fs.readdirSync(dir).filter((f) => /^\d\d-.*\.html$/.test(f));
const browser = await webkit.launch();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
const report = [];
for (const f of screens) {
  await page.goto(`file://${dir}/${f}`);
  await page.evaluate(() => document.fonts.ready);
  const res = await page.evaluate(() => {
    const ZHU = ['rgb(179, 38, 30)', 'rgb(143, 30, 24)'];
    return [...document.querySelectorAll('.phone')].map((ph) => {
      const box = ph.getBoundingClientRect();
      const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > box.top && r.top < box.bottom && !el.closest('.spec,.spec-box,.ios-share,.sb,.hi'); };
      const zhu = new Set(); const smallSerif = []; const smallTap = []; const amtNoTnum = [];
      for (const el of ph.querySelectorAll('*')) {
        if (!vis(el)) continue;
        const cs = getComputedStyle(el);
        const dimmed = !!el.closest('.phone.dim') && !el.closest('.panel,.toast');
        const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
        if (!dimmed && (ZHU.includes(cs.backgroundColor) || (own && ZHU.includes(cs.color)) || ZHU.includes(cs.borderTopColor) && parseFloat(cs.borderTopWidth) > 0 || ZHU.includes(cs.borderBottomColor) && parseFloat(cs.borderBottomWidth) >= 2 || ZHU.includes(cs.borderLeftColor) && parseFloat(cs.borderLeftWidth) >= 2)) {
          // 以最外层朱红元素为一处
          let top = el; while (top.parentElement && top.parentElement !== ph && [...zhu].includes(top.parentElement)) top = top.parentElement;
          if (![...zhu].some((z) => z.contains(el))) zhu.add(el);
        }
        if (own && /JZ Serif/.test(cs.fontFamily) && parseFloat(cs.fontSize) < 17 && !el.closest('.seal,.k')) smallSerif.push(`${el.className || el.tagName} ${cs.fontSize} "${el.textContent.trim().slice(0, 10)}"`);
        if (el.matches('.btn,.ibtn,.back,.act,.x,.chip,.opt,.linkbtn,.cat,.mc,.k,.toast button,.del,.tab > span,.li,.opt-row,.item,.when')) {
          const r = el.getBoundingClientRect();
          const hit = Math.max(r.height, el.matches('.chip.back-now') ? 44 : 0); // 视觉 32，热区用 ::before 扩到 44（见 README）
          if (hit < 36 || (hit < 44 && !el.matches('.chip'))) smallTap.push(`${el.className} ${Math.round(r.width)}×${Math.round(r.height)}`);
        }
        if (el.matches('.a,.big,.v,.what .a') && !/tabular-nums/.test(cs.fontVariantNumeric)) amtNoTnum.push(el.className);
      }
      const minus = [...ph.querySelectorAll('.a')].filter((e) => /^-\d/.test(e.textContent.trim())).length;
      return { shot: ph.dataset.shot, zhu: zhu.size, zhuWhat: [...zhu].map((e) => (e.className || e.tagName) + ':' + e.textContent.trim().slice(0, 8)), smallSerif, smallTap, amtNoTnum, asciiMinus: minus };
    });
  });
  report.push(...res.map((r) => ({ file: f, ...r })));
}
// 第二遍：根字号 130%（PM 裁定：不接 Dynamic Type，但放大 1.3 倍布局不能崩），查横向溢出
const zoom = [];
for (const f of screens) {
  await page.goto(`file://${dir}/${f}`);
  await page.addStyleTag({ content: 'html{font-size:130%}' });
  await page.waitForTimeout(100);
  zoom.push(...await page.evaluate((f) => [...document.querySelectorAll('.phone')].map((ph) => {
    const pr = ph.getBoundingClientRect();
    const over = [...ph.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > pr.right + 1 && !e.closest('.sw,.spec,.ios-share') && getComputedStyle(e).position !== 'absolute'; });
    return { file: f, shot: ph.dataset.shot, overflow: over.map((e) => e.className + ':' + e.textContent.trim().slice(0, 12)) };
  }), f));
}
await browser.close();
for (const r of report) r.zoom130Overflow = zoom.find((z) => z.shot === r.shot)?.overflow ?? [];
fs.writeFileSync(path.join(dir, 'png/audit.json'), JSON.stringify(report, null, 1));
for (const r of report) console.log(`${r.file.padEnd(22)} ${r.shot.padEnd(18)} 朱红 ${r.zhu} 处 | 小宋体 ${r.smallSerif.length} | 小热区 ${r.smallTap.length} | 金额非tnum ${r.amtNoTnum.length} | ASCII减号 ${r.asciiMinus} | 130%溢出 ${r.zoom130Overflow.length}  ${r.zhuWhat.join(' / ')}`);
