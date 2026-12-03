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

// ---- 分类管理（design-system §11，US-16～18）：纯函数，不碰数据库 ----

/** 分类名最多 6 个字（PM 裁定 Q4）。按字符（码点）数，不按 UTF-16 长度 */
export const CATEGORY_NAME_MAX = 6;
export const charCount = (s: string) => [...s].length;
/** 去掉首尾空白，超过 6 个字的部分截掉（输入框用：第 6 个字以后不再接受） */
export const clampCategoryName = (s: string) => [...s.replace(/^\s+/, '')].slice(0, CATEGORY_NAME_MAX).join('');

export type NameProblem = { kind: 'empty' } | { kind: 'too-long' } | { kind: 'duplicate'; name: string };
/**
 * 名称校验（§11.3）：空 → 禁用保存但不报错；重名只和**未删除**的同类型分类比较（不含自己）。
 */
export function checkCategoryName(
  name: string,
  type: TxType,
  all: readonly Category[],
  selfId?: string,
): NameProblem | null {
  const n = name.trim();
  if (!n) return { kind: 'empty' };
  if (charCount(n) > CATEGORY_NAME_MAX) return { kind: 'too-long' };
  const dup = all.find((c) => c.id !== selfId && c.type === type && c.deleted_at === null && c.name.trim() === n);
  return dup ? { kind: 'duplicate', name: n } : null;
}

/** 某个类型、未删除的分类，按 sort_order（同值按 id）排好 */
export function categoriesOfType(all: readonly Category[], type: TxType): Category[] {
  return all
    .filter((c) => c.type === type && c.deleted_at === null)
    .sort((a, b) => a.sort_order - b.sort_order || (a.id < b.id ? -1 : 1));
}

/** 新分类排在末尾：全部分类（含已删除，避免撤销删除后撞号）里最大的 sort_order + 1 */
export const nextSortOrder = (all: readonly Category[]) => all.reduce((m, c) => Math.max(m, c.sort_order), -1) + 1;

/**
 * 上移 / 下移（§11.2 的无障碍替代）：在同类型、同一分组（显示 / 已隐藏）里和相邻的一条交换 sort_order。
 * 返回要写入的两条 [id, 新 sort_order]；到头了返回 null。两条 sort_order 相同时把被移动的那条挪过对方 1 位。
 */
export function moveCategoryOrder(all: readonly Category[], id: string, dir: -1 | 1): [string, number][] | null {
  const self = all.find((c) => c.id === id);
  if (!self) return null;
  const group = categoriesOfType(all, self.type).filter((c) => c.hidden === self.hidden);
  const i = group.findIndex((c) => c.id === id);
  const other = group[i + dir];
  if (i < 0 || !other) return null;
  if (other.sort_order === self.sort_order) return [[self.id, self.sort_order + dir]];
  return [
    [self.id, other.sort_order],
    [other.id, self.sort_order],
  ];
}

/** 印章字默认取名称的第一个字（§11.3）；名称为空时用「？」占位 */
export const defaultSealGlyph = (name: string) => [...name.trim()][0] ?? '？';

/**
 * 印章字推荐（§11.4）：第一组是 JZ Serif 子集里有的字（默认分类的 18 个印章字 + 子集里常用的单字），保证显示成宋体；
 * 第二组是名称里的每个字（多半不在子集里，会用系统字体显示）。
 */
export const SUBSET_SEAL_GLYPHS = [
  ...new Set(SEEDS.map((s) => s[3])),
  ...'空记账月日年明细统计预算数据关于开放新增收编辑设未单过改笔超已结排每支',
].filter((g, i, a) => a.indexOf(g) === i);
const SUBSET_SET = new Set(SUBSET_SEAL_GLYPHS);
export const isSubsetGlyph = (g: string) => SUBSET_SET.has(g);
export const nameGlyphs = (name: string) => [...new Set([...name.trim()])].filter((g) => !/\s/.test(g));

/** 排序模式（PM 裁定 Q8）：支出、收入分别记，存本机 settings（不同步） */
export type CategoryOrderMode = 'auto' | 'manual';
export const orderModeKey = (type: TxType) => `category_order_mode:${type}`;
