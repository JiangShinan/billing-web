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

/**
 * F1（docs/08-backend-design.md 2.4）：种子分类的时间戳固定为 0、device_id 固定为 'seed'。
 * 每台设备生成的种子完全相同，任何真实修改（updated_at > 0）在 LWW 里都会胜过种子，
 * 新装设备同步时不会再把别的设备上的改名覆盖回默认值。
 */
export const SEED_DEVICE_ID = 'seed';
export const seedCategories = (): Category[] => defaultCategories(0, SEED_DEVICE_ID);
const SEED_BY_ID = new Map(seedCategories().map((c) => [c.id, c]));
export const isSeedId = (id: string) => SEED_BY_ID.has(id);

/** 从未被修改过的种子分类：id 是种子、created_at === updated_at、内容与种子一致、未删除 */
export function isUntouchedSeed(c: Category): boolean {
  const s = SEED_BY_ID.get(c.id);
  if (!s) return false;
  return (
    c.created_at === c.updated_at &&
    c.deleted_at === null &&
    c.type === s.type &&
    c.name === s.name &&
    c.icon === s.icon &&
    (c.color ?? null) === s.color &&
    c.sort_order === s.sort_order &&
    c.hidden === s.hidden &&
    c.is_system === s.is_system
  );
}

/** 把“从未改过的种子”改写成标准种子（时间戳 0、device 'seed'）；改过的、非种子的原样返回 */
export function normalizeSeed(c: Category): Category {
  return isUntouchedSeed(c) ? { ...c, created_at: 0, updated_at: 0, device_id: SEED_DEVICE_ID } : c;
}
