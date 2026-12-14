// 下钻明细副标题孤字修复自查：三机型（SE 375×667 / 14 390×844 / 15PM 430×932），长分类名数据。
// 用法：pnpm build 后 node scripts/serve.mjs <端口>；node design/redesign/impl/drilldown-subtitle/shoot.mjs <端口> <before|after>
// 数据：分类改名为 6 字（分类名上限）；渠道 支付宝 / 银行卡 / 微信 / 无；金额含大额。只用合成数据，不读 secrets。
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
const RENAME = { cat_exp_food: '每月生活开支', cat_exp_housing: '共享单车月卡' };
// [分类, 金额分, 渠道, 备注]
const ROWS = [
  ['cat_exp_food', 1234567, 'alipay', ''],
  ['cat_exp_food', 38600, 'bank', '周末聚餐'],
  ['cat_exp_food', 2250, 'wechat', ''],
  ['cat_exp_food', 1800, null, '早餐'],
  ['cat_exp_food', 999, 'cash', ''],
  ['cat_exp_housing', 12400, 'alipay', ''],
  ['cat_exp_shopping', 6800, 'wechat', ''],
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
      rows.forEach(([cat, cents, channel, note], i) => {
        const at = base + i * 3_600_000 + i * 60_000;
        st.put({
          id: `01DDSUB${String(i).padStart(19, '0')}`,
          type: 'expense',
          amount_cents: cents,
          category_id: cat,
          occurred_at: at,
          note,
          channel,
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
}

/** 每一行：副标题行数、末行字数（孤字）、是否被省略、时间 / 渠道是否完整可见、金额是否完整 */
async function measure(page) {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-testid="tx-row"]')];
    return rows.map((row) => {
      const s = row.querySelector('.s');
      const m = row.querySelector('.m');
      const a = row.querySelector('.a');
      const lines = new Map();
      const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        for (let i = 0; i < n.length; i++) {
          const rg = document.createRange();
          rg.setStart(n, i);
          rg.setEnd(n, i + 1);
          const r = [...rg.getClientRects()].find((x) => x.width > 0);
          if (!r) continue;
          const k = Math.round(r.top);
          lines.set(k, (lines.get(k) || 0) + 1);
        }
      }
      const perLine = [...lines.entries()].sort((x, y) => x[0] - y[0]).map((x) => x[1]);
      const nm = s.querySelector('.s-n');
      const rest = s.querySelector('.s-r');
      const mr = m.getBoundingClientRect();
      const ar = a.getBoundingClientRect();
      const cardR = row.getBoundingClientRect();
      const restR = rest ? rest.getBoundingClientRect() : null;
      return {
        text: s.textContent,
        lines: perLine.length,
        perLine,
        orphan: perLine.length > 1 && perLine[perLine.length - 1] === 1,
        ellipsized: nm ? nm.scrollWidth > nm.clientWidth + 0.5 : s.scrollWidth > s.clientWidth + 0.5,
        restVisible: rest ? restR.right <= mr.right + 0.5 && rest.scrollWidth <= rest.clientWidth + 0.5 : true,
        subW: Math.round(s.getBoundingClientRect().width * 10) / 10,
        amountText: a.textContent,
        amountFits: a.scrollWidth <= a.clientWidth + 0.5 && ar.right <= cardR.right + 0.5,
        rowH: Math.round(cardR.height * 10) / 10,
      };
    });
  });
}

const b = await launch();
const metrics = {};
for (const D of DEVICES) {
  const p = await open(b, D, port, NOW, false);
  await seedLong(p);
  await tab(p, '统计');
  await p.waitForSelector('[data-testid="rank-row"]');
  await p.getByTestId('rank-row').filter({ hasText: '每月生活开支' }).click();
  await p.waitForSelector('[data-testid="drill-page"] [data-testid="tx-row"]');
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(700);
  const geo = await measure(p);
  for (const g of geo) {
    check(D[0], `${tag} 「${g.text.replace(/　/g, ' ')}」单行 / 无孤字（${g.lines} 行 ${JSON.stringify(g.perLine)}，省略 ${g.ellipsized}）`, g.lines === 1 && !g.orphan, g);
    check(D[0], `${tag} 「${g.text.replace(/　/g, ' ')}」渠道、时间完整、金额完整`, g.restVisible && g.amountFits, g);
  }
  const rows = [];
  const n = await p.getByTestId('tx-row').count();
  for (let i = 0; i < n; i++) {
    const loc = p.getByTestId('tx-row').nth(i);
    await loc.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const h = await sampledHit(loc);
    rows.push({ i: i + 1, ...h });
    check(D[0], `${tag} 明细行${i + 1} 热区 ≥44 高（${h.w}×${h.h}）`, !h.covered && h.h >= 44, h);
  }
  metrics[D[0]] = { rows: geo, hits: rows };
  await p.evaluate(() => {
    const s = document.querySelector('main.scroll');
    if (s) s.scrollTop = 0;
  });
  await p.waitForTimeout(250);
  await p.screenshot({ path: `${out}/${tag}-${D[0]}-drill.png` });
  await p.context().close();
}
await b.close();
writeFileSync(`${out}/${tag}-metrics.json`, JSON.stringify(metrics, null, 2));
process.exitCode = done() ? 1 : 0;
