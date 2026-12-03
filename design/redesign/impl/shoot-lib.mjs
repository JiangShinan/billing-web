// 新功能自查共用：WebKit 三机型（SE / 14 / 15 Pro Max）、safe-area 注入、示例数据导入、几何检查（Dock 遮挡、折行、热区）。
// 只用合成数据（app/tests/fixtures/demo.json，备注带「示例·」）；不读任何 secrets。
import { webkit } from '../../../app/node_modules/@playwright/test/index.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

export const DEVICES = [
  ['SE', 375, 667, 0, 0],
  ['14', 390, 844, 47, 34],
  ['15PM', 430, 932, 59, 34],
];
export const demo = readFileSync(new URL('../../../app/tests/fixtures/demo.json', import.meta.url));

export function runner(out) {
  mkdirSync(out, { recursive: true });
  const report = {};
  let bad = 0;
  const check = (dev, name, ok, info = {}) => {
    (report[dev] ||= {})[name] = { ok: !!ok, info };
    if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${dev} ${name}`, JSON.stringify(info));
  };
  const done = () => {
    writeFileSync(`${out}/geometry-report.json`, JSON.stringify(report, null, 1));
    console.log(bad ? `FAILED ${bad}` : 'ALL OK');
    return bad;
  };
  return { check, done };
}

export async function launch() {
  return webkit.launch();
}

export async function open(browser, [, w, h, st, sb], port, now = '2026-11-30T12:40:00+08:00', withDemo = true) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date(now));
  await p.addInitScript(
    ([t, b]) => {
      const ap = () => {
        const r = document.documentElement;
        if (!r) return false;
        r.style.setProperty('--safe-t', t + 'px');
        r.style.setProperty('--safe-b', b + 'px');
        return true;
      };
      if (!ap()) new MutationObserver((_, o) => ap() && o.disconnect()).observe(document, { childList: true });
      const w = window;
      w.__qaClip = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (s) => void w.__qaClip.push(s) },
      });
    },
    [st, sb],
  );
  await p.goto(`http://127.0.0.1:${port}/`);
  await p.waitForSelector('h1');
  if (withDemo) {
    await tab(p, '我的');
    await p.getByTestId('import-json').setInputFiles({ name: 'demo.json', mimeType: 'application/json', buffer: demo });
    await p.waitForSelector('[data-testid="toast"]');
    await p.reload();
    await p.waitForSelector('h1');
  }
  return p;
}
export const tab = (p, name) => p.getByRole('navigation', { name: '主导航' }).getByRole('button', { name }).click();
export const shot = async (p, out, dev, name) => {
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(650);
  await p.screenshot({ path: `${out}/${dev}-${name}.png` });
};
export const scrollBottom = (p, sel = 'main.scroll') =>
  p.evaluate((s) => {
    const el = document.querySelector(s);
    el.scrollTop = el.scrollHeight;
  }, sel);

/** 滚到底后：最后一个元素整块在 Dock（含「记」上浮）上方，中心点能点到它自己 */
export const lastClearOfDock = (p, sel) =>
  p.evaluate((s) => {
    const els = [...document.querySelectorAll(s)];
    const el = els[els.length - 1];
    const r = el.getBoundingClientRect();
    const dock = document.querySelector('.dock').getBoundingClientRect();
    const rec = document.querySelector('.dock .rec').getBoundingClientRect();
    const top = Math.min(dock.top, rec.top);
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { bottom: Math.round(r.bottom), dockTop: Math.round(top), clear: r.bottom <= top + 0.5, hit: !!hit && el.contains(hit) };
  }, sel);

/** 选择器内每个元素文字是否单行（高度 < 1.6 倍行高） */
export const singleLine = (p, sel) =>
  p.evaluate((s) =>
    [...document.querySelectorAll(s)].map((el) => {
      const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.3;
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0);
      const lines = new Set(rects.map((r) => Math.round(r.top))).size;
      return { text: el.textContent.trim().slice(0, 16), lines, ok: lines <= 1 || el.getBoundingClientRect().height < lh * 1.6 };
    }),
    sel,
  );

/** 范围内所有可见按钮 / 链接 / 开关 / 输入的热区（宽高都 ≥ 44；行内文字链接只看高） */
export const hitTargets = (p, scope = 'body') =>
  p.evaluate((s) => {
    const root = document.querySelector(s) || document.body;
    const els = [...root.querySelectorAll('button, a[href], input:not([type=file]), [role=switch], label.btn')];
    return els
      .filter((e) => {
        const r = e.getBoundingClientRect();
        const st = getComputedStyle(e);
        return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.opacity !== '0' && !e.closest('.dock');
      })
      .map((e) => {
        const r = e.getBoundingClientRect();
        const b = getComputedStyle(e, '::before');
        const extra = b.content !== 'none' && b.position === 'absolute' ? 44 : 0; // ::before 扩热区
        return {
          name: (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 14),
          w: Math.round(r.width),
          h: Math.round(Math.max(r.height, extra)),
        };
      })
      .filter((x) => x.h < 44 || x.w < 44);
  }, scope);
