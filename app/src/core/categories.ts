import type { Category, TxType } from './types';

/**
 * 默认分类（PRD 第 9 节）。用固定 id 而不是 ULID：多台设备各自初始化时 id 一致，迭代 2 同步不会出现两套“餐饮”。
 */
type Seed = [id: string, type: TxType, name: string, icon: string, isSystem?: 1];
const SEEDS: Seed[] = [
  ['cat_exp_food', 'expense', '餐饮', '餐'],
  ['cat_exp_transport', 'expense', '交通', '行'],
  ['cat_exp_shopping', 'expense', '购物', '购'],
  ['cat_exp_daily', 'expense', '日用', '日'],
  ['cat_exp_housing', 'expense', '居住', '居'],
  ['cat_exp_fun', 'expense', '娱乐', '乐'],
  ['cat_exp_subscription', 'expense', '订阅', '订'],
  ['cat_exp_medical', 'expense', '医疗', '医'],
  ['cat_exp_learning', 'expense', '学习', '学'],
  ['cat_exp_gift', 'expense', '人情', '礼'],
  ['cat_exp_transfer', 'expense', '转账红包', '红'],
  ['cat_exp_uncategorized', 'expense', '待分类', '待', 1],
  ['cat_inc_salary', 'income', '工资', '薪'],
  ['cat_inc_bonus', 'income', '奖金', '奖'],
  ['cat_inc_reimburse', 'income', '报销', '报'],
  ['cat_inc_invest', 'income', '理财收益', '息'],
  ['cat_inc_transfer', 'income', '转账红包', '红'],
  ['cat_inc_other', 'income', '其他收入', '余', 1],
];

export function defaultCategories(now: number, deviceId: string): Category[] {
  return SEEDS.map(([id, type, name, icon, sys], i) => ({
    id,
    type,
    name,
    icon,
    color: null,
    sort_order: i,
    hidden: 0,
    is_system: sys ?? 0,
    created_at: now,
    updated_at: now,
    deleted_at: null,
    device_id: deviceId,
  }));
}
