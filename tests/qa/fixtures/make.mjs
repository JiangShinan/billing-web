// 生成合成测试数据（不含任何真实账单）。运行：node tests/qa/fixtures/make.mjs
import { writeFileSync } from 'node:fs';
const at = (s) => Date.parse(s + '+08:00');
let n = 0;
const tx = (type, cents, cat, when, note = '') => {
  const id = `01QA${String(++n).padStart(22, '0')}`;
  const t = at(when);
  return { id, type, amount_cents: cents, category_id: cat, occurred_at: t, note, channel: null, exclude_from_stats: 0,
    source: 'manual', external_id: null, counterparty: null, raw_channel: null, refund_of: null, import_batch_id: null,
    raw: null, created_at: t, updated_at: t, deleted_at: null, device_id: 'QA-SYNTH' };
};
const file = (name, transactions) => writeFileSync(new URL(name, import.meta.url), JSON.stringify(
  { app: 'jizhang', schema: 1, exported_at: at('2026-11-30T12:00:00'), device_id: 'QA-SYNTH', origin: '', transactions, categories: [], budgets: [] }, null, 1));

// US-05：最近 30 天 10 笔交通、5 笔餐饮、2 笔购物；31 天前 20 笔娱乐（不应计入）
n = 0;
file('us05.json', [
  ...Array.from({ length: 10 }, (_, i) => tx('expense', 400, 'cat_exp_transport', `2026-11-${String(10 + i).padStart(2, '0')}T08:30:00`)),
  ...Array.from({ length: 5 }, (_, i) => tx('expense', 2500, 'cat_exp_food', `2026-11-${String(20 + i).padStart(2, '0')}T12:00:00`)),
  ...Array.from({ length: 2 }, (_, i) => tx('expense', 9900, 'cat_exp_shopping', `2026-11-2${i}T20:00:00`)),
  ...Array.from({ length: 20 }, (_, i) => tx('expense', 100, 'cat_exp_fun', `2026-10-${String(1 + i).padStart(2, '0')}T21:00:00`)),
]);
// US-06：11-29 有 ¥20、¥15；11-30 有 ¥35
n = 100;
file('us06.json', [
  tx('expense', 2000, 'cat_exp_food', '2026-11-29T12:10:00', '合成午饭'),
  tx('expense', 1500, 'cat_exp_transport', '2026-11-29T19:40:00', '合成打车'),
  tx('expense', 3500, 'cat_exp_food', '2026-11-30T11:50:00', '合成牛肉面'),
]);
// US-07：本月支出 ¥1,234.50（1000 + 200 + 34.50）、收入 ¥100.00；上月一笔不应计入；一笔已删除不应计入
n = 200;
const del = tx('expense', 88800, 'cat_exp_shopping', '2026-11-15T10:00:00', '合成已删除');
del.deleted_at = del.updated_at;
file('us07.json', [
  tx('expense', 100000, 'cat_exp_housing', '2026-11-01T09:00:00', '合成房租'),
  tx('expense', 20000, 'cat_exp_shopping', '2026-11-12T15:00:00'),
  tx('expense', 3450, 'cat_exp_food', '2026-11-28T18:30:00'),
  tx('income', 10000, 'cat_inc_reimburse', '2026-11-20T10:00:00', '合成报销'),
  tx('expense', 50000, 'cat_exp_fun', '2026-10-31T23:59:00', '合成上月'),
  del,
]);
// 坏文件：字段非法（演示 BUG-M3-02）
n = 300;
const bad = tx('expense', 100, 'cat_exp_food', '2026-11-30T09:00:00', '合成：字符串金额');
bad.amount_cents = '35';
const bad2 = tx('expense', 100, 'cat_exp_food', '2026-11-30T09:10:00', '合成：小数分');
bad2.amount_cents = 12.5;
file('bad-fields.json', [tx('expense', 1000, 'cat_exp_food', '2026-11-30T08:00:00', '合成：正常 10 元'), bad, bad2]);
// 坏文件：缺 id 的行
file('bad-missing-id.json', [{ amount_cents: 100 }]);
writeFileSync(new URL('not-json.json', import.meta.url), '这不是 JSON {');
writeFileSync(new URL('other-app.json', import.meta.url), JSON.stringify({ app: 'other', schema: 1 }));
