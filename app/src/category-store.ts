/**
 * 分类管理的写入（design-system §11，US-16～18；handoff §6.2）。
 * 所有分类写入先过 `checkCategoryChange`（@jizhang/schema/system-categories，不含 zod，可进首包）：
 * 任何分类创建后不能改 type；系统分类（待分类、其他收入）不能删、不能隐藏、不能降级。违规就抛错、不写入。
 * 写入一律走 saveRecord / patchRecord（打戳 + 登记 outbox；stamp.test 守门），Dexie schema 不变。
 */
import Dexie from 'dexie';
import { checkCategoryChange, fallbackCategoryId, isSystemCategoryId } from '@jizhang/schema/system-categories';
import type { Budget, Category, CategoryRule, TxType } from './core/types';
import {
  checkCategoryName,
  clampCategoryName,
  moveCategoryOrder,
  nextSortOrder,
  orderModeKey,
  type CategoryOrderMode,
} from './core/categories';
import { db, deviceId, getSetting, nowMs, patchRecord, saveRecord, setSetting } from './db';
import { ulid } from './core/ulid';

/** 分类规则拒绝（不会出现在正常界面操作里；出现说明有 bug 或脏数据）。message 是人话，codes 给排查用 */
export class CategoryRuleError extends Error {
  constructor(
    message: string,
    readonly codes: string[] = [],
  ) {
    super(message);
    this.name = 'CategoryRuleError';
  }
}

/** 在 rw 事务里：读上一版 → checkCategoryChange → 打戳写入 → 登记 outbox */
async function writeCategory(next: Category): Promise<Category> {
  await deviceId(); // 先取（可能写 settings），saveRecord 在事务里再取时直接命中缓存
  return db.transaction('rw', [db.categories, db.outbox], async () => {
    const prev = await db.categories.get(next.id);
    const chk = checkCategoryChange(prev, next);
    if (!chk.ok) {
      throw new CategoryRuleError(
        chk.code === 'SYSTEM_CATEGORY' ? '系统分类不能删除或隐藏' : '分类创建后不能改类型',
        chk.violations.map((v) => `${v.rule}/${v.reason}`),
      );
    }
    return saveRecord('categories', next);
  });
}

async function assertName(name: string, type: TxType, selfId?: string) {
  const problem = checkCategoryName(name, type, await db.categories.toArray(), selfId);
  if (problem?.kind === 'duplicate') throw new CategoryRuleError(`已有「${problem.name}」`);
  if (problem) throw new CategoryRuleError('名称要 1～6 个字');
}

export interface NewCategory {
  type: TxType;
  name: string;
  icon: string;
}
/** 新增（§11.3）：类型由入口决定；排在末尾；永远不是系统分类 */
export async function createCategory(input: NewCategory): Promise<Category> {
  const name = clampCategoryName(input.name).trim();
  await assertName(name, input.type);
  const now = nowMs();
  return writeCategory({
    id: ulid(now),
    type: input.type,
    name,
    icon: [...input.icon][0] ?? [...name][0]!,
    color: null,
    sort_order: nextSortOrder(await db.categories.toArray()),
    hidden: 0,
    is_system: 0,
    created_at: now,
    updated_at: now,
    deleted_at: null,
    device_id: '',
  });
}

export type CategoryPatch = Partial<Pick<Category, 'name' | 'icon' | 'hidden'>>;
/** 编辑：只开放名称、印章字、是否在记一笔里显示。type 不在补丁里，界面也没有类型切换 */
export async function updateCategory(id: string, patch: CategoryPatch): Promise<Category> {
  const prev = await db.categories.get(id);
  if (!prev) throw new CategoryRuleError('这个分类已经不存在');
  const next: Category = { ...prev };
  if (patch.name !== undefined) {
    next.name = clampCategoryName(patch.name).trim();
    await assertName(next.name, prev.type, id);
  }
  if (patch.icon !== undefined) next.icon = [...patch.icon][0] ?? prev.icon;
  if (patch.hidden !== undefined) next.hidden = patch.hidden;
  return writeCategory(next);
}

/** 上移 / 下移：和相邻一条交换 sort_order（两条一起写，同一事务）。到头了返回 false */
export async function moveCategory(id: string, dir: -1 | 1): Promise<boolean> {
  const moves = moveCategoryOrder(await db.categories.toArray(), id, dir);
  if (!moves) return false;
  await deviceId();
  await db.transaction('rw', [db.categories, db.outbox], async () => {
    for (const [cid, sort_order] of moves) await patchRecord<Category>('categories', cid, { sort_order });
  });
  return true;
}

/** 删除会影响什么（§11.5 确认分级）：未删除的账目数、生效中的分类预算、指向它的导入规则 */
export interface DeleteImpact {
  txCount: number;
  budget: Budget | null;
  ruleCount: number;
}
export async function categoryImpact(id: string): Promise<DeleteImpact> {
  const [txCount, budgets, ruleCount] = await Promise.all([
    countCategoryTx(id),
    db.budgets
      .where('category_id')
      .equals(id)
      .filter((b) => b.deleted_at === null)
      .toArray(),
    db.category_rules
      .where('category_id')
      .equals(id)
      .filter((r) => r.deleted_at === null)
      .count(),
  ]);
  budgets.sort((a, b) => (a.effective_from < b.effective_from ? 1 : -1));
  return { txCount, budget: budgets[0] ?? null, ruleCount };
}

/** 某分类下未删除的账目数（全部月份） */
export const countCategoryTx = (id: string) =>
  db.transactions
    .where('[category_id+occurred_at]')
    .between([id, Dexie.minKey], [id, Dexie.maxKey])
    .filter((t) => t.deleted_at === null)
    .count();

/** 删除的撤销信息：分类 id + 被改挂到兜底分类的规则（撤销时改回来） */
export interface DeletedCategory {
  id: string;
  ruleIds: string[];
}
/**
 * 软删除（§11.5，PM 裁定 Q9）：分类打 deleted_at；历史账目不动；预算按 deleted_at 自然停用；
 * 指向它的导入规则改挂同类型兜底分类。系统分类由 checkCategoryChange 拒绝（DELETED）。
 */
export async function deleteCategory(id: string): Promise<DeletedCategory> {
  const prev = await db.categories.get(id);
  if (!prev) throw new CategoryRuleError('这个分类已经不存在');
  if (isSystemCategoryId(id)) throw new CategoryRuleError('系统分类不能删除或隐藏', ['SYSTEM_CATEGORY/DELETED']);
  await deviceId();
  const fb = fallbackCategoryId(prev.type);
  return db.transaction('rw', [db.categories, db.category_rules, db.outbox], async () => {
    const cur = (await db.categories.get(id))!;
    const chk = checkCategoryChange(cur, { ...cur, deleted_at: nowMs() });
    if (!chk.ok) throw new CategoryRuleError('系统分类不能删除或隐藏', chk.codes);
    await patchRecord<Category>('categories', id, { deleted_at: nowMs() });
    const rules = await db.category_rules.where('category_id').equals(id).toArray();
    const ruleIds: string[] = [];
    for (const r of rules) {
      if (r.deleted_at !== null) continue;
      await patchRecord<CategoryRule>('category_rules', r.id, { category_id: fb });
      ruleIds.push(r.id);
    }
    return { id, ruleIds };
  });
}

/** 撤销删除：分类、规则原来的目标一起恢复（预算随分类恢复自然生效） */
export async function undoDeleteCategory(d: DeletedCategory): Promise<void> {
  await deviceId();
  await db.transaction('rw', [db.categories, db.category_rules, db.outbox], async () => {
    const cur = await db.categories.get(d.id);
    if (!cur) return;
    await patchRecord<Category>('categories', d.id, { deleted_at: null });
    for (const rid of d.ruleIds) {
      const r = await db.category_rules.get(rid);
      if (!r || r.deleted_at !== null || r.category_id === d.id) continue;
      await patchRecord<CategoryRule>('category_rules', rid, { category_id: d.id });
    }
  });
}

/** 排序模式（Q8）：auto = 记一笔按最近 30 天使用次数；manual = 严格按分类列表顺序 */
export const getOrderMode = (type: TxType) => getSetting<CategoryOrderMode>(orderModeKey(type), 'auto');
export const setOrderMode = (type: TxType, mode: CategoryOrderMode) => setSetting(orderModeKey(type), mode);
export async function getOrderModes(): Promise<Record<TxType, CategoryOrderMode>> {
  const [expense, income] = await Promise.all([getOrderMode('expense'), getOrderMode('income')]);
  return { expense, income };
}
