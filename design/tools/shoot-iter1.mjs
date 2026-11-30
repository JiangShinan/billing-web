// 迭代 1 高保真稿导出：WebKit 390×844 @3x，每个 .phone 一张 PNG
// 用法：node design/tools/shoot-iter1.mjs [01-edit ...]
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.resolve(here, '../../app/package.json'));
const { webkit } = require('@playwright/test'); // app 依赖里的 Playwright 1.65（pnpm 只把 @playwright/test 提到顶层）
const dir = path.resolve(here, '../iter1-hifi');
const out = path.join(dir, 'png');
fs.mkdirSync(out, { recursive: true });
const screens = process.argv.slice(2).length ? process.argv.slice(2)
  : fs.readdirSync(dir).filter((f) => /^\d\d-.*\.html$/.test(f)).map((f) => f.replace('.html', ''));
const browser = await webkit.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, locale: 'zh-CN' });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.error('PAGEERR', e.message));
const mfile = path.join(out, 'manifest.json');
const manifest = (fs.existsSync(mfile) ? JSON.parse(fs.readFileSync(mfile, 'utf8')) : []).filter((m) => !screens.includes(m.screen));
for (const s of screens) {
  await page.goto(`file://${dir}/${s}.html`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);
  const phones = await page.locator('.phone').all();
  for (const ph of phones) {
    const id = await ph.getAttribute('data-shot');
    const cap = await ph.evaluate((el) => el.closest('figure')?.querySelector('figcaption')?.innerText ?? '');
    const file = `${s}--${id}.png`;
    await ph.screenshot({ path: path.join(out, file) });
    manifest.push({ screen: s, id, file, caption: cap.replace(/\n+/g, ' — ') });
    console.log('✔', file);
  }
}
manifest.sort((a, b) => a.file.localeCompare(b.file));
fs.writeFileSync(mfile, JSON.stringify(manifest, null, 1));
await browser.close();

// 总览页：按屏分组列出全部 PNG（静态 HTML，file:// 直接打开）
const titles = {
  '01-edit': ['01 编辑记录', 'US-09 · US-11 · US-12 · US-14'],
  '02-swipe-delete': ['02 左滑删除', 'US-10 · P0 · 边缘返回让位 · 5 秒撤销'],
  '03-categories': ['03 分类管理', 'US-16 · US-17 · US-18'],
  '04-month': ['04 月份选择', 'US-15 · P1 · 年月网格'],
  '05-export': ['05 导出', 'US-28 · US-29 · 分享 → 下载 → 全屏复制兜底'],
};
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const groups = [...new Set(manifest.map((m) => m.screen))];
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>迭代 1 高保真稿总览 · 记账 App（A 纸本手账）</title>
<link rel="stylesheet" href="shared/hifi.css">
<style>
 body { background: var(--paper); }
 main { max-width: 1400px; margin: 0 auto; padding: 32px 24px 64px; }
 header h1 { font: 700 32px/1.2 var(--f-serif); } header p { color: var(--ink-2); font-size: 14px; margin-top: 6px; }
 section { margin-top: 40px; } section h2 { font: 700 22px/1.3 var(--f-serif); border-bottom: 1px solid var(--ink); padding-bottom: 6px; display: flex; justify-content: space-between; align-items: baseline; }
 section h2 small, section h2 a { font: 400 13px/1 var(--f-sans); color: var(--ink-2); }
 .row { display: flex; gap: 20px; overflow-x: auto; padding: 16px 0 8px; }
 figure { flex: none; width: 240px; } figure img { width: 240px; display: block; border: 1px solid var(--ink); }
 figcaption { font: 400 12px/1.45 var(--f-sans); color: var(--ink-2); margin-top: 8px; min-height: 0; }
 figcaption b { color: var(--ink); display: block; font-size: 13px; }
</style></head><body><main>
<header><h1>迭代 1 高保真稿</h1><p>编辑 · 左滑删除 · 分类管理 · 月份选择 · 导出｜WebKit 390×844 @3x｜交互规格见 README.md，Q1~Q12 结论见 ../iter1-q-decisions.md｜生成于 ${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（UTC+8）</p></header>
${groups.map((g) => `<section><h2>${esc((titles[g] || [g])[0])} <small>${esc((titles[g] || ['', ''])[1])}　<a href="${g}.html">打开源稿 ${g}.html</a></small></h2><div class="row">
${manifest.filter((m) => m.screen === g).map((m) => { const [t, ...rest] = m.caption.split(' — '); return `<figure><a href="png/${m.file}"><img src="png/${m.file}" alt="${esc(t)}" loading="lazy"></a><figcaption><b>${esc(t)}</b>${esc(rest.join(' '))}</figcaption></figure>`; }).join('\n')}
</div></section>`).join('\n')}
</main></body></html>
`;
fs.writeFileSync(path.join(dir, 'index.html'), html);
console.log('✔ index.html');
