// 示例数据（全部为虚构，标注「示例」）。生成：旧版截图用的备份文件 + 预览 HTML 的数据参考
const T = (d, h, m) => Date.parse(`2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+08:00`);
const rows = [
  [3, 8, 42, 'expense', 1800, 'cat_exp_food', '示例·早餐 豆浆油条', 'wechat'],
  [3, 9, 15, 'expense', 400, 'cat_exp_transport', '示例·地铁通勤', 'alipay'],
  [3, 11, 5, 'expense', 3200, 'cat_exp_food', '示例·午饭 兰州拉面', 'wechat'],
  [2, 8, 30, 'expense', 2200, 'cat_exp_food', '示例·咖啡 + 可颂', 'alipay'],
  [2, 12, 20, 'expense', 4600, 'cat_exp_food', '示例·午饭 轻食沙拉', 'wechat'],
  [2, 18, 50, 'expense', 12900, 'cat_exp_shopping', '示例·耳机收纳盒', 'alipay'],
  [2, 21, 10, 'expense', 3500, 'cat_exp_fun', '示例·电影票', 'wechat'],
  [1, 9, 0, 'income', 1200000, 'cat_inc_salary', '示例·11月工资', 'bank'],
  [1, 10, 12, 'expense', 280000, 'cat_exp_housing', '示例·12月房租', 'bank'],
  [1, 13, 40, 'expense', 5800, 'cat_exp_daily', '示例·超市 纸巾牙膏', 'wechat'],
  [1, 19, 25, 'expense', 3500, 'cat_exp_subscription', '示例·视频会员', 'alipay'],
];
const tx = rows.map(([d, h, m, type, amt, cat, note, ch], i) => ({
  exclude_from_stats: 0, source: 'manual', external_id: null, counterparty: null, raw_channel: null, refund_of: null,
  import_batch_id: null, raw: null, deleted_at: null, device_id: 'DEMO',
  id: `01DEMOREDESIGN${String(i).padStart(12, '0')}`, type, amount_cents: amt, category_id: cat, occurred_at: T(d, h, m),
  note, channel: ch, created_at: T(d, h, m), updated_at: T(d, h, m),
}));
const out = { app: 'jizhang', schema: 1, exported_at: 0, device_id: 'DEMO', origin: '', transactions: tx, categories: [], budgets: [] };
import { writeFileSync } from 'node:fs';
writeFileSync(process.argv[2] ?? '/tmp/jz-redesign-demo.json', JSON.stringify(out));
