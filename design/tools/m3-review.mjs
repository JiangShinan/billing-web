// M3 设计走查脚本（设计 bot，2026-11-30 UTC+8）
// 用法：node design/tools/m3-review.mjs [baseURL] [outDir]
//   baseURL 默认 http://127.0.0.1:4199（对 app/dist 快照跑的 vite preview），outDir 默认 design/m3-review-shots
// 做三件事：1) WebKit 模拟 iPhone 14（390×844，DPR 3）截主要页面与状态；2) 读计算样式、点击区、朱红用量；
// 3) 字体实测（JZ Serif 是否生效、数字是否等宽）。不改 app 代码；合成数据通过 App 自带的“从 JSON 恢复”灌入 IndexedDB。
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const require = createRequire(path.join(root, 'app/package.json'));
const { webkit, devices } = require('@playwright/test');

const base = process.argv[2] ?? 'http://127.0.0.1:4199';
const out = path.resolve(process.argv[3] ?? path.join(root, 'design/m3-review-shots'));
mkdirSync(out, { recursive: true });

// ---------- 合成数据（全部虚构，备注带“示例·”前缀） ----------
const sh = (d, hm) => { const [h, m] = hm.split(':').map(Number); return Date.UTC(2026, 10, d, h - 8, m); };
const rows = [
  [30, '12:31', 'expense', 2800, 'cat_exp_food', '示例·楼下兰州拉面', 'wechat'],
  [30, '08:52', 'expense', 400, 'cat_exp_transport', '示例·地铁通勤', 'alipay'],
  [30, '08:40', 'expense', 1800, 'cat_exp_food', '', 'wechat'],
  [29, '22:47', 'expense', 3260, 'cat_exp_transport', '示例·打车回家（暴雨加价，绕了二环一大圈才到小区北门）', 'alipay'],
  [29, '19:05', 'expense', 4650, 'cat_exp_food', '示例·晚饭 黄焖鸡', 'alipay'],
  [29, '14:10', 'expense', 1288800, 'cat_exp_shopping', '示例·笔记本电脑', 'bank'],
  [28, '12:02', 'expense', 2500, 'cat_exp_food', '', 'cash'],
  [28, '10:00', 'income', 1200000, 'cat_inc_salary', '示例·十一月工资', 'bank'],
  [28, '09:15', 'expense', 350, 'cat_exp_daily', '示例·矿泉水', null],
  [27, '20:30', 'expense', 9900, 'cat_exp_gone', '示例·分类已被删除的旧记录', 'wechat'],
  [27, '18:00', 'income', 8888, 'cat_inc_transfer', '示例·AA 饭钱', 'wechat'],
  [25, '09:00', 'expense', 320000, 'cat_exp_housing', '示例·十二月房租', 'bank'],
  [20, '21:00', 'expense', 1500, 'cat_exp_subscription', '示例·音乐会员', 'alipay'],
];
const tx = rows.map(([d, hm, type, cents, cat, note, ch], i) => {
  const t = sh(d, hm);
  return { id: `01REVIEW${String(i).padStart(18, '0')}`, type, amount_cents: cents, category_id: cat, occurred_at: t, note, channel: ch,
    exclude_from_stats: 0, source: 'manual', external_id: null, counterparty: null, raw_channel: null, refund_of: null,
    import_batch_id: null, raw: null, created_at: t, updated_at: t, deleted_at: null, device_id: 'REVIEW' };
});
const fixture = { app: 'jizhang', schema: 1, exported_at: 0, device_id: 'REVIEW', origin: '', transactions: tx, categories: [], budgets: [] };
const fixturePath = path.join(here, 'm3-review-fixture.json');
writeFileSync(fixturePath, JSON.stringify(fixture, null, 1));

// ---------- 浏览器 ----------
const browser = await webkit.launch();
// iPhone 14 描述符默认 viewport 是 390×664（扣掉 Safari 地址栏）；PWA standalone 全屏，所以显式改成 390×844
const ctx = await browser.newContext({ ...devices['iPhone 14'], viewport: { width: 390, height: 844 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', serviceWorkers: 'block' });
const page = await ctx.newPage();
await page.clock.setFixedTime(new Date('2026-11-30T12:40:00+08:00'));
const shots = [];
const shot = async (name, note) => {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(350); // 等进场动画（220ms）结束
  const p = path.join(out, `${name}.png`);
  await page.screenshot({ path: p });
  shots.push({ name, note, file: path.relative(root, p) });
};

// 在页面里读计算样式；sel → 首个匹配元素
const AUDIT = () => {
  const px = (v) => Math.round(parseFloat(v) * 100) / 100;
  return (sels) => sels.map((sel) => {
    const el = document.querySelector(sel);
    if (!el) return { sel, missing: true };
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    return { sel, text: (el.textContent || '').trim().slice(0, 24), color: cs.color, bg: cs.backgroundColor, fontSize: px(cs.fontSize),
      lineHeight: cs.lineHeight, fontWeight: cs.fontWeight, family: cs.fontFamily.split(',')[0].replace(/"/g, ''),
      nums: cs.fontVariantNumeric, w: px(r.width), h: px(r.height), x: px(r.x), y: px(r.y), radius: cs.borderRadius,
      border: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`, shadow: cs.boxShadow, padding: cs.padding };
  });
};
const audit = async (sels) => page.evaluate(`(${AUDIT.toString()})()(${JSON.stringify(sels)})`);

// 可交互元素点击区（<44 记下来）
const hitAreas = () => page.evaluate(() => {
  const els = [...document.querySelectorAll('button, a, input:not([type=file]):not([type=datetime-local]), select, label')];
  return els.filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').map((e) => {
    const target = e.tagName === 'SELECT' || (e.tagName === 'INPUT' && getComputedStyle(e).opacity === '0') ? e.closest('label') ?? e : e;
    const r = target.getBoundingClientRect();
    return { tag: e.tagName.toLowerCase(), cls: (target.className || '').toString(), label: (e.getAttribute('aria-label') || e.textContent || e.getAttribute('placeholder') || '').trim().slice(0, 16), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
  }).filter((x) => x.w > 0 && (x.w < 44 || x.h < 44));
});

// 朱红用量：颜色/底色/边框为 --zhu 或 #F08A7E 等朱红系的可见元素
const zhuUsage = () => page.evaluate(() => {
  const isZhu = (c) => /rgba?\((179, 38, 30|143, 30, 24|240, 138, 126)/.test(c);
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.bottom < 0 || r.top > innerHeight) continue;
    const cs = getComputedStyle(el); const hits = [];
    if (isZhu(cs.color) && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) hits.push('文字');
    if (isZhu(cs.backgroundColor)) hits.push('底色');
    if (isZhu(cs.borderTopColor) && parseFloat(cs.borderTopWidth) > 0) hits.push('上边框');
    if (isZhu(cs.borderBottomColor) && parseFloat(cs.borderBottomWidth) > 0) hits.push('下边框');
    if (isZhu(cs.borderLeftColor) && parseFloat(cs.borderLeftWidth) > 0) hits.push('左边框');
    for (const pe of ['::after', '::before']) { const p = getComputedStyle(el, pe); if (p.content !== 'none' && isZhu(p.backgroundColor)) hits.push('伪元素' + pe); }
    if (hits.length) out.push(`${el.tagName.toLowerCase()}.${(el.className || '').toString().split(' ').join('.')}「${(el.textContent || '').trim().slice(0, 8)}」:${hits.join('+')}`);
  }
  return out;
});

const report = { base, at: '2026-11-30（UTC+8，页面时钟固定为 12:40）', device: 'iPhone 14 WebKit 390×844 DPR3', shots, screens: {} };
const record = async (key, sels) => { report.screens[key] = { styles: sels ? await audit(sels) : undefined, hit: await hitAreas(), zhu: await zhuUsage() }; };

// ---------- 1. 空状态 ----------
await page.goto(base);
await page.getByTestId('empty').waitFor();
await shot('01-ledger-empty', '明细空状态');
await record('ledger-empty', ['.hd h1', '.hd small', '.sum', '.sum .lb', '.sum .big', '.sum .big .yen', '.sum .row', '.sum .row b', '.empty .seal', '.empty h2', '.empty p', '.tab', '.tab > button', '.tab > button[aria-current]', '.tab .rec', '.scroll']);

// 字体实测
report.font = await page.evaluate(async () => {
  await document.fonts.ready;
  const faces = [...document.fonts].map((f) => ({ family: f.family, weight: f.weight, status: f.status }));
  const c = document.createElement('canvas').getContext('2d');
  const w = (font, s) => { c.font = font; return Math.round(c.measureText(s).width * 100) / 100; };
  const probe = (s) => ({ jz: w('700 40px "JZ Serif", sans-serif', s), fallbackSans: w('700 40px sans-serif', s), fallbackSerif: w('700 40px serif', s) });
  // 数字等宽：tabular-nums 是否生效（在真实 DOM 里测）
  const mk = (txt) => { const s = document.createElement('span'); s.className = 'num'; s.style.cssText = 'font-size:40px;font-weight:700;position:absolute;left:-9999px;white-space:nowrap'; s.textContent = txt; document.body.append(s); const W = s.getBoundingClientRect().width; s.remove(); return Math.round(W * 100) / 100; };
  return { faces, loaded: document.fonts.check('700 30px "JZ Serif"', '十一月'), glyph十一月: probe('十一月'), glyph宠: probe('宠'),
    digits: { '111.11': mk('111.11'), '888.88': mk('888.88'), '000.00': mk('000.00') } };
});

for (const [name, label] of [['统计', '02-tab-stats'], ['预算', '03-tab-budget'], ['我的', '04-tab-me-empty']]) {
  await page.getByRole('button', { name, exact: true }).click();
  await shot(label, `${name} tab`);
}
await record('me', ['.sec', '.kv', '.kv span:first-child', '.notice', '.btn.primary', '.btn', '.file-btn', '.hint']);
await page.getByRole('button', { name: '统计', exact: true }).click();
await record('coming-soon', ['.hd h1', '.empty .seal', '.empty h2', '.empty p']);

// ---------- 2. 记一笔面板 ----------
await page.getByRole('button', { name: '明细', exact: true }).click();
await page.getByTestId('fab').click();
await page.getByTestId('sheet').waitFor();
await shot('05-sheet-default', '记一笔面板：初始（金额 0，完成禁用）');
await record('sheet-default', ['.top .x', '.seg button[aria-pressed="true"]', '.seg button[aria-pressed="false"]', '.when', '.amt', '.amt .lbl', '.amt .v', '.amt .v .yen', '.caret', '.expr', '.cats', '.cat', '.cat .seal', '.cat[aria-pressed="true"] .seal', '.cat.more .seal', '.meta', '.chip', '.note', '.keys', '.k', '.k.fn', '.k.op', '.k.ok', '.k.ok:disabled']);
const key = async (s) => { for (const k of s) await page.locator(`[data-key="${k}"]`).click(); };
report.sheetLayout = await page.evaluate(() => Object.fromEntries(['.top', '.amt', '.cats', '.meta', '.keys'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [q, { top: Math.round(r.top), bottom: Math.round(r.bottom) }]; })));
await key('0');
await shot('06a-sheet-invalid-zero', '金额非法：0');
report.screens['sheet-invalid-zero'] = { styles: await audit(['.expr', '.k.ok', '[data-key="again"]']) };
await page.locator('[data-key="back"]').click();
await key('12+');
await shot('06b-sheet-invalid-incomplete', '金额非法：算式不完整 12+');
await page.locator('[data-key="back"]').click(); await page.locator('[data-key="back"]').click(); await page.locator('[data-key="back"]').click();
await key('9999999+9999999');
await shot('06c-sheet-invalid-too-large', '金额非法：超过上限');
for (let i = 0; i < 15; i++) await page.locator('[data-key="back"]').click();
await key('28+8.5');
await page.getByRole('textbox', { name: '备注' }).fill('示例·牛肉面加蛋');
await page.locator('.amt').click();
await shot('07-sheet-valid-expr', '算式合法 28+8.5，备注已填');
await page.locator('.cat.more').click();
await shot('08-sheet-more-expanded', '分类“更多”展开');
await page.locator('.cat.more').click();
await page.getByRole('button', { name: '收入', exact: true }).click();
await shot('09-sheet-income', '切换收入');
await record('sheet-income', ['.seg button[aria-pressed="true"]', '.cat[aria-pressed="true"]', '.cat[aria-pressed="true"] .seal']);
await page.getByRole('button', { name: '取消' }).click();
await page.waitForTimeout(300);

// ---------- 3. 灌合成数据 ----------
await page.getByRole('button', { name: '我的', exact: true }).click();
await page.getByTestId('import-json').setInputFiles(fixturePath);
await page.getByTestId('toast').waitFor();
await shot('10-me-restore-toast', '我的：恢复成功 toast');
await page.waitForTimeout(5300);
await page.getByRole('button', { name: '明细', exact: true }).click();
await page.getByTestId('day-group').first().waitFor();
await shot('11-ledger-data', '明细：有数据（含长备注、收入、大额、已删除分类）');
await record('ledger-data', ['.sum .big', '.sum .row b.in', '.day-h', '.day-h .d', '.day-h .d span', '.day-h .t', '.item', '.item .seal', '.item .n', '.item .s', '.item .a', '.item .a.in', '.seal.in', '.fade']);
report.amountColumn = await page.evaluate(() => [...document.querySelectorAll('.item .a')].map((a) => {
  const r = a.getBoundingClientRect(); // 小数点位置 = 右边缘 − “.00”宽度，tabular 时全部相同
  const range = document.createRange(); const t = a.firstChild; const i = t.textContent.lastIndexOf('.');
  range.setStart(t, i); range.setEnd(t, i + 1); const d = range.getBoundingClientRect();
  return { text: a.textContent, right: Math.round(r.right * 100) / 100, dotX: Math.round(d.x * 100) / 100 };
}));
await page.locator('.scroll').evaluate((e) => e.scrollTo(0, 99999));
await shot('12-ledger-data-bottom', '明细：滚到底（检查底栏遮挡与渐隐）');
await page.locator('.scroll').evaluate((e) => e.scrollTo(0, 0));

// ---------- 4. 保存 toast ----------
await page.getByTestId('fab').click();
await key('35');
await page.locator('.cat', { hasText: '餐饮' }).first().click(); // 点分类即保存
await page.getByTestId('toast').waitFor();
await page.waitForTimeout(120);
await shot('13-saved-toast-stamp', '保存后：toast + 新行盖章动画进行中');
await record('toast', ['.toast', '.toast span', '.toast button', '.item.fresh']);

// ---------- 5. 删除操作单 ----------
await page.waitForTimeout(5200);
await page.getByTestId('tx-row').nth(1).click();
await page.locator('.action').waitFor();
await shot('14-row-action-sheet', '点行 → 操作单');
await record('action', ['.scrim', '.action', '.action .what', '.action .what .a', '.btn.danger', '.action .btn:not(.danger)', '.hint']);
await page.getByRole('button', { name: '删除这笔' }).click();
await shot('15-deleted-toast', '删除后 toast“已删除 撤销”');
await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
await page.waitForTimeout(300);

// ---------- 6. 写入失败 → 错误条（页面内临时让 IndexedDB add 抛错，不改代码） ----------
await page.evaluate(() => { IDBObjectStore.prototype.add = function () { throw new DOMException('模拟：磁盘已满', 'QuotaExceededError'); }; });
await page.getByTestId('fab').click();
await key('12');
await page.locator('[data-key="done"]').click();
await page.waitForTimeout(400);
await shot('16-error-save-failed', '保存失败：错误条（面板仍开）');
await record('errbar', ['.errbar', '.errbar span', '.errbar button', '.top .x']);
// 走查发现：错误条 z-index 90 盖住面板顶栏，“取消”点不到（Playwright 报 intercepts pointer events）
report.errbarCoversCancel = await page.evaluate(() => { const b = document.querySelector('.top .x').getBoundingClientRect(); const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return { cancelRect: { y: b.y, h: b.height }, topElementAtCancel: hit?.closest('.errbar') ? 'errbar' : hit?.className }; });
await page.getByRole('button', { name: '知道了' }).click();
await page.getByRole('button', { name: '取消' }).click();
await page.waitForTimeout(300);

// ---------- 7. 我的（有数据） ----------
await page.getByRole('button', { name: '我的', exact: true }).click();
await shot('18-me-data', '我的：有数据');

// ---------- 8. 大字号压力测试：根字号 16→20（≈125%） ----------
await page.getByRole('button', { name: '明细', exact: true }).click();
await page.evaluate(() => document.documentElement.style.setProperty('font-size', '20px', 'important')); // CSP 禁止注入 style 标签，用 CSSOM
await shot('19-ledger-text-125', '根字号 125%：明细');
await page.getByTestId('fab').click();
await shot('20-sheet-text-125', '根字号 125%：记一笔面板');

report.contrastInputs = 'see m3-review-report.json';
writeFileSync(path.join(out, 'm3-review-report.json'), JSON.stringify(report, null, 1));
await browser.close();
console.log(`ok: ${shots.length} shots → ${out}`);
