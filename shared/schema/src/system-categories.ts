/**
 * 系统分类保护与分类引用检查（纯函数，不依赖 zod，可进前端首包）。
 * 子入口：`@jizhang/schema/system-categories`；主入口 `@jizhang/schema` 也会转出。
 *
 * PM 裁定（2026-11-30，review a749e5c (a)(b)）：
 * - 系统分类的 id、type、is_system 不可改，不可删（含 deleted_at 软删），不可隐藏（hidden）；
 * - 名字（name）、排序（sort_order）、图标（icon）、颜色（color）可改；
 * - 一律按固定 id 判断，不看本机现状（本机缺失时也能拦住"写回成普通分类"）；
 * - 非系统 id 不得声称 is_system = 1。
 * 补充裁定（2026-11-30）：所有分类（含普通分类）创建后都不能改 type → checkCategoryChange（已包含系统分类规则）。
 *
 * id 与 type 来自前端种子（app/src/core/categories.ts，F1 / e9ce9f4）与 PRD 第 9 节；后端不建种子。
 */

/** 系统分类固定清单：id → type（只读） */
export const SYSTEM_CATEGORIES = Object.freeze({
  /** 支出兜底「待分类」 */
  cat_exp_uncategorized: 'expense',
  /** 收入兜底「其他收入」（种子里本来就是 is_system = 1） */
  cat_inc_other: 'income',
  // 以后新增系统分类：在这里加一行 `id: 'expense' | 'income'`，并同步前端种子（app/src/core/categories.ts）
} as const);

export type SystemCategoryId = keyof typeof SYSTEM_CATEGORIES;
export type CategoryType = 'expense' | 'income';

/** 系统分类 id 列表（只读） */
export const SYSTEM_CATEGORY_IDS: readonly SystemCategoryId[] = Object.freeze(
  Object.keys(SYSTEM_CATEGORIES) as SystemCategoryId[],
);

const own = Object.prototype.hasOwnProperty;

/** 是否系统分类 id（按固定清单；`__proto__` 等原型键不算） */
export function isSystemCategoryId(id: unknown): id is SystemCategoryId {
  return typeof id === 'string' && own.call(SYSTEM_CATEGORIES, id);
}

/**
 * 每个类型的兜底分类（引用失配、规则不命中时改挂到这里）。两者都是种子里 is_system = 1 的系统分类。
 */
export const FALLBACK_CATEGORY_ID_BY_TYPE: Readonly<Record<CategoryType, SystemCategoryId>> = Object.freeze({
  expense: 'cat_exp_uncategorized',
  income: 'cat_inc_other',
});

/** 某个类型的兜底系统分类 id：expense → cat_exp_uncategorized，income → cat_inc_other */
export function fallbackCategoryId(type: CategoryType): SystemCategoryId {
  return FALLBACK_CATEGORY_ID_BY_TYPE[type];
}

/** 检查用到的分类字段（实际字段名与 D1 / Dexie 一致：hidden、is_system、deleted_at） */
export interface CategoryLike {
  id: string;
  type: string;
  is_system: number;
  hidden: number;
  deleted_at: number | null;
}

export type SystemCategoryField = 'id' | 'type' | 'is_system' | 'deleted_at' | 'hidden';
export type SystemCategoryReason =
  /** before 与 after 的 id 不同（系统分类不可改 id） */
  | 'ID_CHANGED'
  /** 系统分类的 type 与固定清单不符 */
  | 'TYPE_CHANGED'
  /** 系统 id 的 is_system 不是 1（降级成普通分类） */
  | 'NOT_SYSTEM'
  /** 系统分类被删除（deleted_at 非空） */
  | 'DELETED'
  /** 系统分类被隐藏（hidden = 1） */
  | 'HIDDEN'
  /** 非系统 id 声称 is_system = 1 */
  | 'FAKE_SYSTEM';

export interface SystemCategoryViolation {
  field: SystemCategoryField;
  reason: SystemCategoryReason;
}

export type SystemCategoryCheck =
  | { ok: true }
  | { ok: false; code: 'SYSTEM_CATEGORY'; violations: SystemCategoryViolation[] };

/**
 * 检查一次分类写入（恢复、同步拉取 / 冲突合并、服务端 push）是否违反系统分类规则。
 * @param before 本机 / 服务端现有记录；没有就传 undefined（本机缺失时同样按固定 id 检查 after）
 * @param after  将要写入的记录
 * @returns ok，或 code = 'SYSTEM_CATEGORY' + 全部违反项（字段 + 原因码）
 */
export function checkSystemCategoryChange(before: CategoryLike | undefined, after: CategoryLike): SystemCategoryCheck {
  const v: SystemCategoryViolation[] = [];
  if (before && before.id !== after.id && (isSystemCategoryId(before.id) || isSystemCategoryId(after.id))) {
    v.push({ field: 'id', reason: 'ID_CHANGED' });
  }
  if (isSystemCategoryId(after.id)) {
    if (after.type !== SYSTEM_CATEGORIES[after.id]) v.push({ field: 'type', reason: 'TYPE_CHANGED' });
    if (after.is_system !== 1) v.push({ field: 'is_system', reason: 'NOT_SYSTEM' });
    if (after.deleted_at !== null) v.push({ field: 'deleted_at', reason: 'DELETED' });
    if (after.hidden !== 0) v.push({ field: 'hidden', reason: 'HIDDEN' });
  } else if (after.is_system === 1) {
    v.push({ field: 'is_system', reason: 'FAKE_SYSTEM' });
  }
  return v.length ? { ok: false, code: 'SYSTEM_CATEGORY', violations: v } : { ok: true };
}

/** 通用分类修改检查的规则码：普通分类与系统分类都适用的 type 不可改，以及系统分类规则 */
export type CategoryRuleCode = 'CATEGORY_TYPE_IMMUTABLE' | 'SYSTEM_CATEGORY';

export interface CategoryViolation {
  /** 违反的规则；服务端 rejected.code 用它 */
  rule: CategoryRuleCode;
  field: SystemCategoryField;
  reason: SystemCategoryReason;
}

export type CategoryChangeCheck =
  | { ok: true }
  | {
      ok: false;
      /** 主拒绝码（单条拒绝时用）：有系统分类违规时为 'SYSTEM_CATEGORY'，否则 'CATEGORY_TYPE_IMMUTABLE' */
      code: CategoryRuleCode;
      /** 涉及的全部规则码（去重，按 SYSTEM_CATEGORY、CATEGORY_TYPE_IMMUTABLE 的顺序） */
      codes: CategoryRuleCode[];
      violations: CategoryViolation[];
    };

/**
 * 通用分类修改检查（PM 补充裁定 2026-11-30：**所有分类创建后都不能改 type**，想换类型就新建分类）。
 * 前端编辑、恢复、同步合并和服务端 push 都应调用它；系统分类规则已包含在内（内部调用 checkSystemCategoryChange）。
 *
 * - before 存在、id 相同、before.type !== after.type → 违规 { rule: 'CATEGORY_TYPE_IMMUTABLE', field: 'type', reason: 'TYPE_CHANGED' }，对任何分类都成立；
 * - before 为 undefined（新建，或本机 / 服务端缺失）→ 不比较 type；
 * - before.id !== after.id → 视为两条不同的分类，不比较 type；只有涉及系统 id 时由系统分类规则报 ID_CHANGED；
 * - 系统分类改 type 会同时报两条：SYSTEM_CATEGORY / TYPE_CHANGED（与固定清单不符）和 CATEGORY_TYPE_IMMUTABLE / TYPE_CHANGED。
 */
export function checkCategoryChange(before: CategoryLike | undefined, after: CategoryLike): CategoryChangeCheck {
  const violations: CategoryViolation[] = [];
  const sys = checkSystemCategoryChange(before, after);
  if (!sys.ok) for (const x of sys.violations) violations.push({ rule: 'SYSTEM_CATEGORY', ...x });
  if (before && before.id === after.id && before.type !== after.type) {
    violations.push({ rule: 'CATEGORY_TYPE_IMMUTABLE', field: 'type', reason: 'TYPE_CHANGED' });
  }
  if (!violations.length) return { ok: true };
  const codes = (['SYSTEM_CATEGORY', 'CATEGORY_TYPE_IMMUTABLE'] as const).filter((c) => violations.some((x) => x.rule === c));
  return { ok: false, code: codes[0]!, codes, violations };
}

/**
 * 客户端修复用（可选）：把一条分类改成符合规则的样子，其余字段（name、sort_order、icon、color、时间戳等）原样保留。
 * - 系统 id：is_system = 1、type 按清单、deleted_at = null、hidden = 0；
 * - 非系统 id：is_system = 0。
 * 用途：本机系统分类缺失或已被写坏时，用种子 / 收到的记录修回来，而不是整条丢掉。
 * 不改时间戳：如果修复结果需要同步给其他设备，调用方自己重新打戳（前端 stamp()）。
 */
export function normalizeSystemCategory<T extends CategoryLike>(c: T): T {
  if (isSystemCategoryId(c.id)) {
    const type = SYSTEM_CATEGORIES[c.id];
    if (c.is_system === 1 && c.type === type && c.deleted_at === null && c.hidden === 0) return c;
    return { ...c, is_system: 1, type, deleted_at: null, hidden: 0 };
  }
  return c.is_system === 1 ? { ...c, is_system: 0 } : c;
}

/** 分类引用问题（用于处理历史脏数据：新数据已由 checkCategoryChange 禁止改 type；引用完整性由客户端保证，服务端不加硬外键，见 08 文档 2.5 / ADR-0018） */
export type CategoryRefProblem = 'MISSING' | 'DELETED' | 'TYPE_MISMATCH';

/**
 * 检查一条交易（或规则、预算）对分类的引用。
 * @param category 被引用的分类；不存在传 undefined
 * @param type     交易的类型；规则、预算不区分类型时传 undefined（只查存在与删除）
 * @returns ok；不 ok 时 fallback 是同类型的兜底系统分类（type 未知时按 category 的类型，再不行按支出），客户端可改挂过去
 */
export function checkCategoryRef(
  category: Pick<CategoryLike, 'type' | 'deleted_at'> | undefined,
  type?: CategoryType,
): { ok: true } | { ok: false; problem: CategoryRefProblem; fallback: SystemCategoryId } {
  const fb = () => fallbackCategoryId(type ?? (category?.type === 'income' ? 'income' : 'expense'));
  if (!category) return { ok: false, problem: 'MISSING', fallback: fb() };
  if (category.deleted_at !== null) return { ok: false, problem: 'DELETED', fallback: fb() };
  if (type !== undefined && category.type !== type) return { ok: false, problem: 'TYPE_MISMATCH', fallback: fb() };
  return { ok: true };
}
