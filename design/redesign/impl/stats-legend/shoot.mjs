// 统计页图例分类名截断修复自查：三机型（SE 375×667 / 14 390×844 / 15PM 430×932）。
// 用法：先 pnpm build，再 node scripts/serve.mjs 4347；然后
//   node design/redesign/impl/stats-legend/shoot.mjs 4347 before
//   node design/redesign/impl/stats-legend/shoot.mjs 4347 after
// 长名字用例：待分类、转账红包、每月生活开支（6 字）、共享单车月卡（6 字）。
// 热区用 shoot-lib sampledHit（elementFromPoint）。不读 secrets。
import { writeFileSync } from 'node:fs';
import { DEVICES, launch, open, tab, sampledHit, runner } from '../shoot-lib.mjs';

const [port, tag] = [process.argv[2], process.argv[3] || 'after'];
if (!port) {
  console.error('usage: node shoot.mjs <port> <before|after>');
  process.exit(2);
}
const out = new URL('.', import.meta.url).pathname;
const { check, done } = runner(out);
const NOW = '2026-12-03T12:30:00+08:00';
const DEC = Date.parse('2026-12-01T09:00:00+08:00');
const RENAME = {
  cat_exp_food: '每月生活开支',
  cat_exp_housing: '共享单车月卡',
};
const ROWS = [
  ['cat_exp_transfer', 38600],
  ['cat_exp_uncategorized', 25900],
  ['cat_exp_food', 22400],
  ['cat_exp_housing', 12400],
  ['cat_exp_shopping', 6800],
];

async function seedLong(page) {
  await page.evaluate(
    async ({ rows, rename, base }) => {
      let db;
      for (;;) {
        db = await new Promise((res, rej) => {
          const r = indexedDB.open('jizhang');
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
        if (db.objectStoreNames.contains('transactions') && db.objectStoreNames.contains('categories')) break;
        db.close();
        await new Promise((r) => setTimeout(r, 100));
      }
      const tx = db.transaction(['categories', 'transactions'], 'readwrite');
      const cats = tx.objectStore('categories');
      for (const [id, name] of Object.entries(rename)) {
        const cur = await new Promise((res, rej) => {
          const q = cats.get(id);
          q.onsuccess = () => res(q.result);
          q.onerror = () => rej(q.error);
        });
        if (cur) {
          cur.name = name;
          cur.updated_at = base;
          cats.put(cur);
        }
      }
      const st = tx.objectStore('transactions');
      rows.forEach(([cat, cents], i) => {
        const at = base + i * 3_600_000;
        st.put({
          id: `01LGNMS${String(i).padStart(19, '0')}`,
          type: 'expense',
          amount_cents: cents,
          category_id: cat,
          occurred_at: at,
          note: '图例长名测试',
          channel: null,
          exclude_from_stats: 0,
          source: 'manual',
          external_id: null,
          counterparty: null,
          raw_channel: null,
          refund_of: null,
          import_batch_id: null,
          raw: null,
          created_at: at,
          updated_at: at,
          deleted_at: null,
          device_id: 'E2E',
        });
      });
      await new Promise((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
      db.close();
    },
    { rows: ROWS, rename: RENAME, base: DEC },
  );
  await page.reload();
  await page.waitForSelector('h1');
  await tab(page, '统计');
  await page.waitForSelector('.legend button');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
}

async function measure(page) {
  return page.evaluate(() => {
    const names = [...document.querySelectorAll('.legend .ln')].map((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const ff = cs.fontFamily;
      const fs = parseFloat(cs.fontSize);
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((x) => x.width > 0);
      const lines = new Set(rects.map((x) => Math.round(x.top * 2) / 2)).size || 1;
      return {
        text: el.textContent.trim(),
        width: Math.round(r.width * 10) / 10,
        height: Math.round(r.height * 10) / 10,
        scrollW: el.scrollWidth,
        clientW: el.clientWidth,
        truncated: el.scrollWidth > el.clientWidth + 0.5,
        lines,
        fontSize: fs,
        fontFamily: ff,
        usesSerifSubset: /(^|,\s*)["']?JZ Serif["']?/i.test(ff),
        charsFit: fs ? r.width / fs : 0,
      };
    });
    const pcts = [...document.querySelectorAll('.legend .lp')].map((el) => {
      const r = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((x) => x.width > 0);
      const lines = new Set(rects.map((x) => Math.round(x.top * 2) / 2)).size || 1;
      return {
        text: el.textContent.trim(),
        width: Math.round(r.width * 10) / 10,
        truncated: el.scrollWidth > el.clientWidth + 0.5,
        lines,
      };
    });
    return {
      names,
      pcts,
      legendW: Math.round(document.querySelector('.legend')?.getBoundingClientRect().width * 10) / 10,
    };
  });
}

const b = await launch();
const metrics = {};
for (const D of DEVICES) {
  const p = await open(b, D, port, NOW, false);
  await seedLong(p);
  const geo = await measure(p);
  const rows = [];
  const n = await p.locator('.legend button').count();
  for (let i = 0; i < n; i++) {
    const loc = p.locator('.legend button').nth(i);
    await loc.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const h = await sampledHit(loc);
    const label = await loc.locator('.ln').innerText();
    rows.push({ name: `图例${i + 1}`, label, ...h });
    check(
      D[0],
      `${tag} 图例「${label}」热区 ≥44×44（${h.w}×${h.h}）`,
      !h.covered && Math.round(h.w) >= 44 && Math.round(h.h) >= 44,
      h,
    );
  }
  for (const nm of geo.names) {
    const four = nm.width + 0.5 >= 4 * nm.fontSize || (!nm.truncated && nm.lines >= 1);
    // 验收：名字完整（不截断）；默认字号下至少等价 4 个字宽，或已换行完整显示
    check(D[0], `${tag} 图例名「${nm.text}」完整`, !nm.truncated, nm);
    check(
      D[0],
      `${tag} 图例名「${nm.text}」≥4 字或已换行（宽 ${nm.width}px / ${nm.charsFit.toFixed(2)}em，${nm.lines} 行）`,
      !nm.truncated && (nm.charsFit + 0.05 >= 4 || nm.lines >= 2 || [...nm.text].length <= 4),
      { ...nm, four },
    );
    check(D[0], `${tag} 图例名「${nm.text}」不用宋体子集`, !nm.usesSerifSubset, { fontFamily: nm.fontFamily });
  }
  for (const pct of geo.pcts) {
    check(D[0], `${tag} 占比「${pct.text}」不折行不截断`, !pct.truncated && pct.lines <= 1, pct);
  }
  metrics[D[0]] = { legendW: geo.legendW, names: geo.names, pcts: geo.pcts, hits: rows };

  await p.evaluate(() => {
    const s = document.querySelector('main.scroll');
    if (s) s.scrollTop = 0;
  });
  await p.waitForTimeout(200);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: `${out}/${tag}-${D[0]}-long.png` });
  const box = await p.locator('.st-ov-b').boundingBox();
  if (box) {
    await p.screenshot({
      path: `${out}/${tag}-${D[0]}-long-legend.png`,
      clip: {
        x: Math.max(0, box.x - 4),
        y: Math.max(0, box.y - 4),
        width: box.width + 8,
        height: box.height + 8,
      },
    });
  }
  await p.context().close();
}
await b.close();
writeFileSync(`${out}/${tag}-metrics.json`, JSON.stringify(metrics, null, 2));
process.exitCode = done() ? 1 : 0;
