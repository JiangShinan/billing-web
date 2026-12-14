// QA 回归（a331c84 layout）两项修复自查：统计页 .st-info .dv 不被 overflow 切掉；错误条末行不剩单字（text-wrap: balance）。
// 用法：node shoot-fix2.mjs <port>（先 pnpm build，再 node scripts/serve.mjs <port>）。输出 *-fix2-*.png、fix2-report.json（runner 会覆盖同目录 geometry-report.json，提交前 git checkout 还原）
import { writeFileSync } from 'node:fs';
import { DEVICES, launch, open, runner, sampledHit, shot, tab } from '../shoot-lib.mjs';

const port = process.argv[2] || 4197;
const out = new URL('.', import.meta.url).pathname;
const { check, done } = runner(out);
const REASONS = ['手机存储空间不足，清理后重试', '数据库被系统关闭，请重新打开 App', '文件不是有效的备份，请重新选择文件', '不是记账 App 导出的备份，请重新选择文件', '文件超过 5 MB，请重新选择文件', '出了点问题，请再试一次'];
const PREFIX = ['保存失败：', '删除失败：', '从 JSON 恢复失败：'];
const settle = (p) => p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished)).then(() => 0));

const browser = await launch();
const report = {};
for (const dev of DEVICES) {
  const D = dev[0];
  const p = await open(browser, dev, port);
  const R = (report[D] = {});

  // 1. 统计页「选中日」说明行：.dv 不被切；行高与改前一致（21.6 = 容器高；.dv 外框高度不变）
  await tab(p, '统计');
  await p.locator('.st-info .dv').waitFor();
  await p.locator('.st-info').scrollIntoViewIfNeeded();
  await settle(p);
  const info = await p.evaluate(() => {
    const box = document.querySelector('.st-info'), dv = box.querySelector('.dv'), b = dv.querySelector('b'), dt = box.querySelector('.dt');
    const cs = getComputedStyle(dv);
    const rb = b.getBoundingClientRect(), rd = dv.getBoundingClientRect(), rbox = box.getBoundingClientRect();
    const clipTop = rd.top + parseFloat(cs.paddingTop), clipBottom = rd.bottom - parseFloat(cs.paddingBottom);
    return {
      boxH: Math.round(rbox.height * 10) / 10, dvOuterH: Math.round(rd.height * 10) / 10, bH: Math.round(rb.height * 10) / 10,
      padding: cs.paddingTop + '/' + cs.paddingBottom, margin: cs.marginTop + '/' + cs.marginBottom,
      bClippedV: rb.top < rd.top - 0.5 || rb.bottom > rd.bottom + 0.5,
      scrollH: dv.scrollHeight, clientH: dv.clientHeight, scrollW: dv.scrollWidth, clientW: dv.clientWidth,
      dtTop: Math.round(dt.getBoundingClientRect().top * 10) / 10, dvTop: Math.round(rd.top * 10) / 10,
      ellipsis: dv.scrollWidth > dv.clientWidth + 1,
    };
  });
  check(D, '统计 .st-info .dv：文字盒完整在 .dv 内（竖向不被 overflow 切），无横向溢出', !info.bClippedV && info.scrollH <= info.clientH && !info.ellipsis, info);
  R.stInfo = info;
  await shot(p, out, D, 'fix2-1-stats-info');

  // 2. 删除失败错误条（真实流程：写入失败 → 删除这笔）
  await tab(p, '明细');
  await p.evaluate(() => {
    window.__qaFail = true;
    for (const m of ['put', 'add']) {
      const o = IDBObjectStore.prototype[m];
      IDBObjectStore.prototype[m] = function (...a) { if (window.__qaFail) throw new DOMException('QA 模拟：存储空间不足', 'QuotaExceededError'); return o.apply(this, a); };
    }
  });
  await p.getByTestId('tx-row').first().click();
  await p.getByRole('button', { name: '删除这笔' }).click();
  const bar = p.getByTestId('errbar');
  await bar.waitFor();
  await settle(p);
  const lines = (sel) => p.evaluate((s) => {
    const el = document.querySelector(s);
    const range = document.createRange(); range.selectNodeContents(el);
    const rs = [...range.getClientRects()].filter((r) => r.width > 0);
    const tops = [...new Set(rs.map((r) => Math.round(r.top)))].sort((a, b) => a - b);
    const widths = tops.map((t) => Math.round(rs.filter((r) => Math.round(r.top) === t).reduce((w, r) => w + r.width, 0)));
    return { text: el.textContent, lines: tops.length, widths, fontPx: parseFloat(getComputedStyle(el).fontSize) };
  }, sel);
  const L = await lines('[data-testid=errbar] span');
  const okBtn = bar.getByRole('button', { name: '知道了' });
  const hit = await sampledHit(okBtn);
  check(D, '删除失败错误条：末行不剩单字，「知道了」仍 ≥44×44', (L.lines === 1 || L.widths[L.lines - 1] > L.fontPx * 1.6) && hit.w >= 43.5 && hit.h >= 43.5 && !hit.covered, { L, hit });
  R.deleteErr = { L, hit };
  await shot(p, out, D, 'fix2-2-delete-errbar');
  await okBtn.click();

  // 3. 其余错误条文案孤字扫描：克隆 errbar 外壳，逐条测末行宽
  await tab(p, '我的');
  await p.evaluate(() => { window.__qaFail = false; });
  const scan = [];
  for (const pre of PREFIX) for (const r of REASONS) {
    const t = pre + r;
    await p.evaluate((txt) => {
      document.getElementById('__scan')?.remove();
      const bar = document.createElement('div'); bar.id = '__scan'; bar.className = 'errbar'; bar.style.position = 'fixed'; bar.style.visibility = 'hidden';
      bar.innerHTML = '<span id="__scan_t"></span><button type="button">知道了</button>';
      document.body.appendChild(bar);
      document.getElementById('__scan_t').textContent = txt;
    }, t);
    const l = await lines('#__scan_t');
    scan.push({ t, lines: l.lines, widths: l.widths, ok: l.lines === 1 || l.widths[l.lines - 1] > l.fontPx * 1.6 });
  }
  await p.evaluate(() => document.getElementById('__scan')?.remove());
  const bad = scan.filter((x) => !x.ok);
  check(D, '全部错误条文案（3 前缀 × 6 原因）末行不剩单字', bad.length === 0, { total: scan.length, bad });
  R.scan = scan;
  await p.context().close();
}
await browser.close();
writeFileSync(out + 'fix2-report.json', JSON.stringify(report, null, 1));
process.exit(done() ? 1 : 0);
