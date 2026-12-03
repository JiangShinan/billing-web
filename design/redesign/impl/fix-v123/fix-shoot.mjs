// V1/V2/V3 修复验证：三机型截图 + 几何断言。用法：node fix-shoot.mjs <outDir> <port>
import { webkit } from '/workspace/jizhang/app/node_modules/@playwright/test/index.mjs';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
const out = process.argv[2], port = process.argv[3] || 4590;
mkdirSync(out, { recursive: true });
const demo = readFileSync(new URL('./demo.json', import.meta.url));
const DEV = [
  ['SE', 375, 667, 0, 0],
  ['14', 390, 844, 47, 34],
  ['15PM', 430, 932, 59, 34],
];
const browser = await webkit.launch();
const report = {}; let bad = 0;
const check = (dev, name, ok, info) => { (report[dev] ||= {})[name] = { ok, info }; if (!ok) { bad++; console.log(`FAIL ${dev} ${name}`, JSON.stringify(info)); } else console.log(`ok   ${dev} ${name}`, JSON.stringify(info)); };

async function open(w, h, st, sb, now) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date(now));
  await p.addInitScript(([t, b]) => {
    const ap = () => { const r = document.documentElement; if (!r) return false; r.style.setProperty('--safe-t', t + 'px'); r.style.setProperty('--safe-b', b + 'px'); return true; };
    if (!ap()) new MutationObserver((_, o) => ap() && o.disconnect()).observe(document, { childList: true });
  }, [st, sb]);
  await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('h1');
  await p.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '我的' }).click();
  await p.getByTestId('import-json').setInputFiles({ name: 'demo.json', mimeType: 'application/json', buffer: demo });
  await p.waitForSelector('[data-testid="toast"]'); await p.reload(); await p.waitForSelector('h1');
  return p;
}
const keys = async (p, s) => { for (const c of s) await p.locator(`[data-key="${c === '<' ? 'back' : c}"]`).click(); };
const shot = async (p, dev, name) => { await p.waitForTimeout(700); await p.screenshot({ path: `${out}/${dev}-${name}.png` }); };

// 分类区几何：两排以上、标签与印章整个落在「可见区」（sheet-body 可视范围，且没被别的元素盖住）
const catsGeom = (p) => p.evaluate(() => {
  const body = document.querySelector('.sheet-body'), br = body.getBoundingClientRect();
  const cats = [...document.querySelectorAll('.cat')];
  const rows = new Set(cats.map((c) => Math.round(c.getBoundingClientRect().top)));
  const vis = cats.filter((c) => { const r = c.getBoundingClientRect(); return r.top >= br.top - 0.5 && r.bottom <= br.bottom + 0.5; });
  const seals = cats.map((c) => c.querySelector('.seal').getBoundingClientRect());
  const sealsOk = seals.every((r) => r.top >= br.top - 0.5 && r.bottom <= br.bottom + 0.5);
  const labelsOk = cats.every((c) => { const r = c.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.bottom - 8); return !!t && c.contains(t); });
  return { n: cats.length, rows: rows.size, visible: vis.length, sealsOk, labelsOk, scrollOver: Math.round(body.scrollHeight - body.clientHeight), hits: cats.map((c) => { const r = c.getBoundingClientRect(); return [0.15, 0.5, 0.85].every((f) => { const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height * f); return !!t && c.contains(t); }); }).filter(Boolean).length };
});

for (const [dev, w, h, st, sb] of DEV) {
  // V1：12-02 当天看，12/1 = 昨天，同时有支出和收入（最长的一行）
  let p = await open(w, h, st, sb, '2026-12-02T12:30:00+08:00');
  await p.evaluate(() => { const g = document.querySelectorAll('[data-testid="day-group"]'); g[g.length - 1]?.scrollIntoView({ block: 'center' }); });
  await p.waitForTimeout(300);
  const dh = await p.evaluate(() => [...document.querySelectorAll('.day-h')].map((el) => {
    const d = el.querySelector('.d'), r = d.getBoundingClientRect(), lh = parseFloat(getComputedStyle(d).lineHeight);
    const range = document.createRange(); range.selectNodeContents(d);
    return { text: d.textContent, dLines: r.height < lh * 1.6 ? 1 : 2, dH: Math.round(r.height), tLines: Math.round(el.querySelector('.t').getBoundingClientRect().height / 16) };
  }));
  check(dev, 'V1 日期标题不折行', dh.length > 0 && dh.every((x) => x.dLines === 1), dh.length ? dh.map((x) => `${x.text}:${x.dLines}行`).join(' | ') : '选择器未匹配到元素: .day-h');
  await shot(p, dev, '1-ledger-day-header');
  await p.locator('.day-h').last().screenshot({ path: `${out}/${dev}-1-day-h-element.png` });

  // V2-a：输入金额后（32.5+8，餐饮已选）
  await p.getByTestId('fab').click(); await p.waitForSelector('[data-testid="sheet"]'); await keys(p, '32.5+8'); await p.waitForTimeout(500);
  let g = await catsGeom(p);
  check(dev, 'V2 输入金额后：2 排分类、印章/标签完整可见', g.rows >= 2 && g.visible === g.n && g.sealsOk && g.labelsOk && g.scrollOver <= 1, g);
  await shot(p, dev, '2-sheet-amount');
  // V2-b：保存失败出现错误条
  await p.evaluate(() => {
    window.__qaFail = true; if (window.__qaPatched) return; window.__qaPatched = true;
    for (const m of ['put', 'add']) { const o = IDBObjectStore.prototype[m]; IDBObjectStore.prototype[m] = function (...a) { if (window.__qaFail) throw new DOMException('QA 模拟：存储空间不足', 'QuotaExceededError'); return o.apply(this, a); }; }
  });
  await p.locator('.cat').first().click(); await p.waitForSelector('[data-testid="sheet-error"]'); await p.waitForTimeout(500);
  g = await catsGeom(p);
  check(dev, 'V2 错误条出现：印章不被裁、2 排可见', g.rows >= 2 && g.visible === g.n && g.sealsOk && g.labelsOk && g.scrollOver <= 1, g);
  const cancelHit = await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '取消'); const r = b.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return b.contains(t); });
  check(dev, 'V2 错误条不遮「取消」', cancelHit, {});
  await shot(p, dev, '3-sheet-error');
  await p.evaluate(() => (window.__qaFail = false));
  await p.getByRole('button', { name: '知道了' }).click();
  await p.getByRole('button', { name: '取消', exact: true }).click(); await p.waitForSelector('[data-testid="sheet"]', { state: 'hidden' });

  // V3：再记后的 toast
  await p.getByTestId('fab').click(); await p.waitForSelector('[data-testid="sheet"]'); await keys(p, '35');
  await p.locator('[data-key="again"]').click(); await p.waitForSelector('[data-testid="toast"]'); await p.waitForTimeout(600);
  const tv = await p.evaluate(() => {
    const t = document.querySelector('[data-testid="toast"]').getBoundingClientRect();
    const cats = [...document.querySelectorAll('.cat')];
    const overlap = cats.filter((c) => { const r = c.getBoundingClientRect(); return !(r.bottom <= t.top || r.top >= t.bottom || r.right <= t.left || r.left >= t.right); }).length;
    const undo = document.querySelector('[data-testid="toast"] button'); const ur = undo.getBoundingClientRect();
    const uh = document.elementFromPoint(ur.left + ur.width / 2, ur.top + ur.height / 2);
    const slot = [document.documentElement.dataset.toastSlotOn, getComputedStyle(document.documentElement).getPropertyValue('--toast-slot-top'), getComputedStyle(document.querySelector('[data-testid=toast]')).top].join('/');
    const keysTop = document.querySelector('.keys').getBoundingClientRect().top;
    const expr = document.querySelector('.amt .v').getBoundingClientRect();
    return { slot, toast: [Math.round(t.top), Math.round(t.bottom)], overlapCats: overlap, undoHit: undo.contains(uh), undoH: Math.round(ur.height), toastOverAmountDigits: !(t.top >= expr.bottom - 0.5), toastBelowKeysTop: t.bottom <= keysTop };
  });
  g = await catsGeom(p);
  check(dev, 'V3 toast 不盖分类区', tv.overlapCats === 0 && g.hits === g.n, { ...tv, catsHittable: `${g.hits}/${g.n}` });
  check(dev, 'V3 撤销按钮可点且 ≥44', tv.undoHit && tv.undoH >= 44, { undoH: tv.undoH });
  // 分类点击区高度（沿竖直方向探测）
  const hh = await p.evaluate(() => [...document.querySelectorAll('.cat')].map((c) => { const r = c.getBoundingClientRect(); const cx = r.left + r.width / 2; let n = 0; for (let y = r.top - 20; y < r.bottom + 20; y += 0.5) { const t = document.elementFromPoint(cx, y); if (t && c.contains(t)) n += 0.5; } return n; }));
  check(dev, 'V3 分类可点高度 ≥44', Math.min(...hh) >= 44, { min: Math.min(...hh) });
  await shot(p, dev, '4-toast-after-again');
  await p.context().close();
}
writeFileSync(`${out}/geometry-report.json`, JSON.stringify(report, null, 1));
await browser.close();
console.log(bad ? `FAILED ${bad}` : 'ALL OK'); process.exit(bad ? 1 : 0);
