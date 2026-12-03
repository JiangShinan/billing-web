// 统计页环形图（丙 · 古籍圈点）DOM 几何断言：三种机型 × 四类边界数据（单一 / 0.1% / 10+ 分类 / 普通 + 挤在一起的小段）。
// 断言全部基于渲染后的 DOM（getScreenCTM / getBoundingClientRect / elementFromPoint），不读组件内部状态：
//   ① 朱圈两两不重叠；② 朱圈（含描边）完整落在内外墨线之间，圈心在环宽正中；
//   ③ 没有外引线（小段靠合并 + 最小可见角度），选中弧与整个环不压图例；
//   ④ 扇区首尾相接、角度和正好 360°，沿环宽正中一圈逐点取样都打在扇区上（无白缝）。
// 设 PIE_SHOTS=<目录> 时顺便按设备像素比截图（整屏 + 环形图区域），供人工放大检查。
import { expect, test, type Page } from '@playwright/test';
import { waitDbReady } from '../helpers/idb-ready';

const NOW = new Date('2026-12-03T12:30:00+08:00');
const DEC = Date.parse('2026-12-01T09:00:00+08:00');

type Case = { name: string; rows: [string, number][]; rename?: Record<string, string> };
const CATS = [
  'food',
  'housing',
  'shopping',
  'transport',
  'fun',
  'daily',
  'learning',
  'medical',
  'gift',
  'subscription',
  'transfer',
  'uncategorized',
].map((c) => `cat_exp_${c}`);
const CASES: Case[] = [
  {
    name: 'single',
    rows: [
      ['cat_exp_food', 3200],
      ['cat_exp_food', 4550],
      ['cat_exp_food', 1800],
    ],
  },
  {
    name: 'tiny',
    rows: [
      ['cat_exp_housing', 99900],
      ['cat_exp_subscription', 100],
    ],
  },
  { name: 'many', rows: CATS.map((c, i) => [c, Math.round(52000 / (i + 1) ** 1.3)] as [string, number]) },
  {
    name: 'smalls',
    rows: [
      ['cat_exp_housing', 196000],
      ['cat_exp_food', 1000],
      ['cat_exp_fun', 1000],
      ['cat_exp_gift', 1000],
      ['cat_exp_daily', 1000],
    ],
  },
  {
    name: 'big',
    rows: [
      ['cat_exp_housing', 98_000_000],
      ['cat_exp_shopping', 25_345_678],
      ['cat_exp_food', 1_234_500],
    ],
  },
  {
    name: 'normal',
    rows: [
      ['cat_exp_food', 38600],
      ['cat_exp_transport', 12400],
      ['cat_exp_shopping', 25900],
      ['cat_exp_daily', 6800],
      ['cat_exp_fun', 9900],
      ['cat_exp_housing', 4200],
    ],
  },
  {
    name: 'longnames',
    // 默认种子里「待分类」「转账红包」在 SE 上会被截成「待…」「转账…」；再加两个 6 字名（分类名上限）
    rename: { cat_exp_food: '每月生活开支', cat_exp_housing: '共享单车月卡' },
    rows: [
      ['cat_exp_transfer', 38600],
      ['cat_exp_uncategorized', 25900],
      ['cat_exp_food', 22400],
      ['cat_exp_housing', 12400],
      ['cat_exp_shopping', 6800],
    ],
  },
];
const DEVICES = [
  { name: 'se', viewport: { width: 375, height: 667 }, dpr: 2, safe: [0, 0] },
  { name: 'iphone14', viewport: { width: 390, height: 844 }, dpr: 3, safe: [47, 34] },
  { name: 'iphone15pm', viewport: { width: 430, height: 932 }, dpr: 3, safe: [59, 34] },
];

async function seed(page: Page, rows: [string, number][], rename?: Record<string, string>) {
  // 等 App（Dexie）把库建好、升级完再裸开。不能自己轮询裸开库：库不存在时第一次裸开会抢先建出空 v1 库，
  // Dexie 随后升级时不再灌默认分类（categories 为 0）。见 docs/07g-idb-race.md
  await waitDbReady(page);
  await page.evaluate(
    async ({ rows, rename, base }) => {
      const db = await new Promise<IDBDatabase>((res) => {
        const r = indexedDB.open('jizhang');
        r.onsuccess = () => res(r.result);
      });
      const tx = db.transaction(['categories', 'transactions'], 'readwrite');
      if (rename) {
        const cats = tx.objectStore('categories');
        for (const [id, name] of Object.entries(rename)) {
          const cur = await new Promise<Record<string, unknown> | undefined>((res, rej) => {
            const q = cats.get(id);
            q.onsuccess = () => res(q.result as Record<string, unknown> | undefined);
            q.onerror = () => rej(q.error);
          });
          if (cur) {
            cur.name = name;
            cur.updated_at = base;
            cats.put(cur);
          }
        }
      }
      const st = tx.objectStore('transactions');
      rows.forEach(([cat, cents], i) => {
        const at = base + i * 3_600_000;
        st.put({
          id: `01PIEQD${String(i).padStart(19, '0')}`,
          type: 'expense',
          amount_cents: cents,
          category_id: cat,
          occurred_at: at,
          note: '圈点测试',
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
      await new Promise((res) => (tx.oncomplete = res));
      db.close();
    },
    { rows, rename, base: DEC },
  );
}

/** 在浏览器里量一次几何，返回所有违规（空数组 = 全部通过）和统计数字 */
async function measure(page: Page) {
  return page.evaluate(() => {
    const bad: string[] = [];
    const svg = document.querySelector<SVGSVGElement>('.donut svg')!;
    const m = svg.getScreenCTM()!;
    const k = Math.hypot(m.a, m.b); // 用户单位 → CSS px
    const pt = (x: number, y: number) => new DOMPoint(x, y).matrixTransform(m);
    const c = Number(svg.dataset.c),
      r0 = Number(svg.dataset.r0),
      r1 = Number(svg.dataset.r1),
      rule = Number(svg.dataset.rule);
    const C = pt(c, c);
    // 墨线实际量一下：外线 bbox 宽 = 2·r1（描边不计入 getBBox）
    const rules = [...svg.querySelectorAll<SVGCircleElement>('.dn-rule')]
      .map((e) => e.r.baseVal.value)
      .sort((a, b) => a - b);
    if (Math.abs(rules[0]! - r0) > 1e-6 || Math.abs(rules[1]! - r1) > 1e-6) bad.push(`墨线半径 ${rules} ≠ ${r0}/${r1}`);
    const inner = (r0 + rule / 2) * k,
      outer = (r1 - rule / 2) * k,
      mid = ((r0 + r1) / 2) * k;
    // ① ② 朱圈
    const dots = [...svg.querySelectorAll<SVGCircleElement>('.qd-o')].map((e) => {
      const p = pt(e.cx.baseVal.value, e.cy.baseVal.value);
      const sw = parseFloat(getComputedStyle(e).strokeWidth);
      const box = e.getBoundingClientRect();
      return {
        x: p.x,
        y: p.y,
        r: (e.r.baseVal.value + sw / 2) * k,
        box,
        key: e.closest('.qd')!.getAttribute('data-key'),
      };
    });
    for (const d of dots) {
      const dist = Math.hypot(d.x - C.x, d.y - C.y);
      if (Math.abs(dist - mid) > 0.02) bad.push(`${d.key} 圈心不在环宽正中：${dist.toFixed(3)} vs ${mid}`);
      if (dist + d.r > outer + 1e-6) bad.push(`${d.key} 压外墨线：${(dist + d.r).toFixed(2)} > ${outer}`);
      if (dist - d.r < inner - 1e-6) bad.push(`${d.key} 压内墨线：${(dist - d.r).toFixed(2)} < ${inner}`);
      // bbox 也必须在外墨线 bbox 内
      const ob = svg.querySelectorAll('.dn-rule')[0]!.getBoundingClientRect();
      if (d.box.left < ob.left || d.box.right > ob.right || d.box.top < ob.top || d.box.bottom > ob.bottom)
        bad.push(`${d.key} bbox 出外圈`);
    }
    for (let i = 0; i < dots.length; i++)
      for (let j = i + 1; j < dots.length; j++) {
        const a = dots[i]!,
          b = dots[j]!;
        const gap = Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
        if (gap < 0) bad.push(`朱圈重叠 ${a.key} / ${b.key}：${gap.toFixed(2)}`);
      }
    // ③ 引线与图例
    const leaders = svg.querySelectorAll('.dn-leader, [data-leader]').length;
    const legend = document.querySelector('.legend')!.getBoundingClientRect();
    const hit = (r: DOMRect) =>
      !(r.right <= legend.left || r.left >= legend.right || r.bottom <= legend.top || r.top >= legend.bottom);
    const g = svg.querySelector('.dn-g')!.getBoundingClientRect();
    if (hit(g)) bad.push('环形图（含选中弧）压到图例');
    const mark = svg.querySelector('.dn-mark');
    if (mark && hit(mark.getBoundingClientRect())) bad.push('选中弧压到图例');
    document.querySelectorAll<HTMLElement>('.legend .ln').forEach((el) => {
      if (el.scrollWidth > el.clientWidth + 0.5) bad.push(`图例名「${el.textContent}」被截断`);
      const ff = getComputedStyle(el).fontFamily;
      if (/(^|,\s*)["']?JZ Serif["']?/i.test(ff)) bad.push(`图例名「${el.textContent}」用了宋体子集：${ff}`);
    });
    document.querySelectorAll<HTMLElement>('.legend .lp').forEach((el) => {
      if (el.scrollWidth > el.clientWidth + 0.5) bad.push(`图例占比「${el.textContent}」被截断`);
      const range = document.createRange();
      range.selectNodeContents(el);
      const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
      if (tops.size > 1) bad.push(`图例占比「${el.textContent}」折行`);
    });
    document.querySelectorAll<HTMLElement>('.legend button').forEach((el, i) => {
      const r = el.getBoundingClientRect();
      if (r.width < 44 - 0.5 || r.height < 44 - 0.5)
        bad.push(`图例第 ${i + 1} 行热区 ${r.width.toFixed(1)}×${r.height.toFixed(1)} < 44`);
    });
    document.querySelectorAll('.legend li').forEach((li, i, all) => {
      const a = li.getBoundingClientRect(),
        b = all[i + 1]?.getBoundingClientRect();
      if (b && a.bottom > b.top + 0.5) bad.push('图例行重叠');
    });
    // 圆心文字（金额 / 分类名 / 占比）四角都在内墨线以内
    document.querySelectorAll('.donut-c > *').forEach((el) => {
      const r = el.getBoundingClientRect();
      const lim = (r0 - rule / 2) * k;
      for (const [x, y] of [
        [r.left, r.top],
        [r.right, r.top],
        [r.left, r.bottom],
        [r.right, r.bottom],
      ] as const)
        if (Math.hypot(x - C.x, y - C.y) > lim) bad.push(`圆心文字「${el.textContent}」压内墨线`);
    });
    // ④ 角度与无缝
    const fills = [...svg.querySelectorAll<SVGPathElement>('.dn-fill')];
    const arcs = fills.map((f) => [Number(f.dataset.a0), Number(f.dataset.a1)] as const);
    let sum = 0;
    arcs.forEach(([a0, a1], i) => {
      sum += a1 - a0;
      if (i === 0 && a0 !== 0) bad.push(`首段不从 0° 开始：${a0}`);
      if (i > 0 && a0 !== arcs[i - 1]![1]) bad.push(`第 ${i} 段与前一段不相接：${arcs[i - 1]![1]} → ${a0}`);
    });
    if (arcs.length && arcs.at(-1)![1] !== 360) bad.push(`末段不止于 360°：${arcs.at(-1)![1]}`);
    if (Math.abs(sum - 360) > 1e-6) bad.push(`角度和 ${sum} ≠ 360`);
    let gaps = 0;
    const SAMPLES = 1440;
    for (const rr of [r0 + rule, (r0 + r1) / 2 + 7, r1 - rule]) {
      for (let s = 0; s < SAMPLES; s++) {
        const a = (s / SAMPLES) * 2 * Math.PI;
        const p = pt(c + rr * Math.sin(a), c - rr * Math.cos(a));
        const el = document.elementFromPoint(p.x, p.y);
        if (!el || !el.classList.contains('dn-fill')) gaps++;
      }
    }
    if (gaps) bad.push(`环上取样 ${gaps} 点没打在扇区上（缝隙）`);
    return { bad, dots: dots.length, slices: fills.length, leaders, sum, k };
  });
}

for (const dev of DEVICES) {
  test.describe(`环形图几何 @${dev.name}`, () => {
    test.use({ viewport: dev.viewport, deviceScaleFactor: dev.dpr });
    for (const cs of CASES) {
      test(`${cs.name}`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.clock.setFixedTime(NOW);
        await page.addInitScript(([t, b]) => {
          const ap = () => {
            const r = document.documentElement;
            if (!r) return false;
            r.style.setProperty('--safe-t', `${t}px`);
            r.style.setProperty('--safe-b', `${b}px`);
            return true;
          };
          if (!ap()) new MutationObserver((_, o) => ap() && o.disconnect()).observe(document, { childList: true });
        }, dev.safe);
        await page.goto('/');
        await expect(page.getByRole('heading', { name: /十二月/ })).toBeVisible();
        await seed(page, cs.rows, cs.rename);
        await page.reload();
        await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '统计' }).click();
        await expect(page.locator('.donut .dn-fill').first()).toBeVisible();
        await page.waitForTimeout(700); // 等入场动画结束再量
        const legendRows = page.locator('.legend button');
        const n = await legendRows.count();
        // 各状态：未选中、选中最小一段（圈最大、位置最挤）、选中第一段
        const states: [string, number | null][] = [
          ['plain', null],
          ['sel-last', n - 1],
          ['sel-first', 0],
        ];
        for (const [st, idx] of states) {
          if (idx !== null) {
            const pressed = page.locator('.legend button[aria-pressed="true"]');
            if (await pressed.count()) await pressed.click();
            await legendRows.nth(idx).click();
            await expect(legendRows.nth(idx)).toHaveAttribute('aria-pressed', 'true');
          }
          const r = await measure(page);
          expect(r.bad, `${dev.name}/${cs.name}/${st}`).toEqual([]);
          expect(r.leaders).toBe(0);
          expect(r.dots).toBe(r.slices);
          expect(r.slices).toBe(n);
          expect(r.slices).toBeLessThanOrEqual(7);
          expect(r.sum).toBeCloseTo(360, 6);
          const dir = process.env.PIE_SHOTS;
          if (dir) {
            const tag = `${dev.name}-${cs.name}-${st}`;
            await page.screenshot({ path: `${dir}/${tag}.png` });
            const b = (await page.locator('.donut').boundingBox())!;
            const clip = { x: b.x - 6, y: b.y - 6, width: b.width + 12, height: b.height + 12 };
            await page.screenshot({ path: `${dir}/raw-ring-${tag}.png`, clip });
          }
        }
        // 无障碍：role=img + aria-label；图例按钮带 aria-pressed；纹理类在
        await expect(page.locator('.donut svg[role="img"]')).toHaveAttribute('aria-label', /\d/);
        expect(await page.locator('.legend i[class^="tx-"]').count()).toBe(n);
        expect(errors).toEqual([]);
      });
    }
  });
}
