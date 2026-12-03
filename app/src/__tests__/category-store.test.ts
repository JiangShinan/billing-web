// 分类管理写入（design-system §11；handoff §6.2：所有分类写入先过 checkCategoryChange）。合成数据。
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { JizhangDB, addTransaction, db, saveRecord, useDatabase } from '../db';
import {
  categoryImpact,
  createCategory,
  deleteCategory,
  getOrderModes,
  moveCategory,
  setOrderMode,
  undoDeleteCategory,
  updateCategory,
} from '../category-store';
import {
  checkCategoryName,
  clampCategoryName,
  defaultSealGlyph,
  moveCategoryOrder,
  SUBSET_SEAL_GLYPHS,
} from '../core/categories';
import { rankCategories } from '../core/summary';
import type { Category, CategoryRule } from '../core/types';

let i = 0;
beforeEach(async () => {
  useDatabase(new JizhangDB(`cat-store-${i++}`));
  await db.open();
});
const T0 = Date.parse('2026-11-30T09:00:00+08:00');

describe('纯函数', () => {
  it('名称最多 6 个字，按字符数截断（不按 UTF-16）', () => {
    expect(clampCategoryName('一二三四五六七八')).toBe('一二三四五六');
    expect(clampCategoryName('  咖啡')).toBe('咖啡');
    expect(clampCategoryName('🍜🍜🍜🍜🍜🍜🍜')).toBe('🍜🍜🍜🍜🍜🍜');
  });
  it('重名只和未删除的同类型分类比较，不含自己', () => {
    const all = [
      { id: 'a', type: 'expense', name: '咖啡', deleted_at: null },
      { id: 'b', type: 'expense', name: '人情', deleted_at: 1 },
      { id: 'c', type: 'income', name: '奖金', deleted_at: null },
    ] as Category[];
    expect(checkCategoryName('咖啡', 'expense', all)).toEqual({ kind: 'duplicate', name: '咖啡' });
    expect(checkCategoryName(' 咖啡 ', 'expense', all, 'a')).toBeNull();
    expect(checkCategoryName('人情', 'expense', all)).toBeNull();
    expect(checkCategoryName('奖金', 'expense', all)).toBeNull();
    expect(checkCategoryName('  ', 'expense', all)).toEqual({ kind: 'empty' });
  });
  it('默认印章字取名称第一个字', () => {
    expect(defaultSealGlyph(' 咖啡')).toBe('咖');
    expect(defaultSealGlyph('')).toBe('？');
  });
  it('推荐印章字第一组都在 JZ Serif 子集（serif-chars.txt）里', () => {
    const chars = readFileSync(path.resolve(__dirname, '../../scripts/serif-chars.txt'), 'utf8');
    expect(SUBSET_SEAL_GLYPHS.filter((g) => !chars.includes(g))).toEqual([]);
    expect(SUBSET_SEAL_GLYPHS.length).toBeGreaterThanOrEqual(18);
  });
  it('上移 / 下移只在同类型、同分组（显示 / 隐藏）里交换', () => {
    const mk = (id: string, sort_order: number, hidden: 0 | 1 = 0) =>
      ({ id, type: 'expense', sort_order, hidden, deleted_at: null }) as Category;
    const all = [mk('a', 0), mk('b', 1, 1), mk('c', 2), { ...mk('x', 3), type: 'income' } as Category];
    expect(moveCategoryOrder(all, 'a', 1)).toEqual([
      ['a', 2],
      ['c', 0],
    ]);
    expect(moveCategoryOrder(all, 'a', -1)).toBeNull();
    expect(moveCategoryOrder(all, 'b', 1)).toBeNull();
  });
  it('排序模式 manual：记一笔严格按列表顺序；auto：按最近 30 天使用次数', () => {
    const cats = [
      { id: 'a', type: 'expense', sort_order: 0, hidden: 0, deleted_at: null },
      { id: 'b', type: 'expense', sort_order: 1, hidden: 0, deleted_at: null },
    ] as Category[];
    const txs = [{ category_id: 'b', type: 'expense', occurred_at: T0, deleted_at: null }] as never[];
    expect(rankCategories(cats, txs, 'expense', T0).map((c) => c.id)).toEqual(['b', 'a']);
    expect(rankCategories(cats, txs, 'expense', T0, 'manual').map((c) => c.id)).toEqual(['a', 'b']);
  });
});

describe('新增 / 编辑', () => {
  it('新增：类型跟入口，排在末尾，不是系统分类，打戳并登记 outbox', async () => {
    const c = await createCategory({ type: 'income', name: '合成奖金', icon: '' });
    expect(c).toMatchObject({
      type: 'income',
      name: '合成奖金',
      icon: '合',
      is_system: 0,
      hidden: 0,
      deleted_at: null,
    });
    const max = Math.max(...(await db.categories.toArray()).filter((x) => x.id !== c.id).map((x) => x.sort_order));
    expect(c.sort_order).toBe(max + 1);
    expect(await db.outbox.get(['categories', c.id])).toBeTruthy();
  });
  it('新增重名（同类型未删除）→ 拒绝；不同类型可以同名', async () => {
    await expect(createCategory({ type: 'expense', name: '餐饮', icon: '' })).rejects.toThrow('已有「餐饮」');
    await expect(createCategory({ type: 'income', name: '餐饮', icon: '' })).resolves.toMatchObject({ type: 'income' });
  });
  it('编辑：改名、改印章字、隐藏；type 不在可改范围', async () => {
    const c = await updateCategory('cat_exp_food', { name: '吃饭', icon: '饭', hidden: 1 });
    expect(c).toMatchObject({ name: '吃饭', icon: '饭', hidden: 1, type: 'expense' });
    expect(c.updated_at).toBeGreaterThan(0);
  });
  it('系统分类：可以改名，不能隐藏（checkCategoryChange → SYSTEM_CATEGORY / HIDDEN）', async () => {
    await expect(updateCategory('cat_exp_uncategorized', { name: '未分类' })).resolves.toMatchObject({
      name: '未分类',
    });
    await expect(updateCategory('cat_inc_other', { hidden: 1 })).rejects.toMatchObject({
      name: 'CategoryRuleError',
      codes: ['SYSTEM_CATEGORY/HIDDEN'],
    });
    expect((await db.categories.get('cat_inc_other'))?.hidden).toBe(0);
  });
  it('上移 / 下移：两条一起写，并能切换排序模式（本机 settings）', async () => {
    expect(await moveCategory('cat_exp_food', 1)).toBe(true);
    const [food, tr] = await Promise.all([db.categories.get('cat_exp_food'), db.categories.get('cat_exp_transport')]);
    expect([food?.sort_order, tr?.sort_order]).toEqual([1, 0]);
    expect(await moveCategory('cat_exp_transport', -1)).toBe(false);
    await setOrderMode('expense', 'manual');
    expect(await getOrderModes()).toEqual({ expense: 'manual', income: 'auto' });
  });
});

describe('删除（软删除，§11.5）', () => {
  it('影响统计：账目数、生效预算、导入规则', async () => {
    await addTransaction({ type: 'expense', amount_cents: 500, category_id: 'cat_exp_gift', occurred_at: T0 });
    await saveRecord('budgets', {
      id: '01CATBUDGET000000000000001',
      category_id: 'cat_exp_gift',
      amount_cents: 30000,
      effective_from: '2026-11',
      created_at: T0,
      updated_at: T0,
      deleted_at: null,
      device_id: '',
    });
    const im = await categoryImpact('cat_exp_gift');
    expect(im.txCount).toBe(1);
    expect(im.budget?.amount_cents).toBe(30000);
    expect(im.ruleCount).toBe(0);
    expect(await categoryImpact('cat_exp_learning')).toEqual({ txCount: 0, budget: null, ruleCount: 0 });
  });
  it('删除：历史账目不动；规则改挂兜底；撤销后一起恢复', async () => {
    const t = await addTransaction({
      type: 'expense',
      amount_cents: 500,
      category_id: 'cat_exp_gift',
      occurred_at: T0,
    });
    const rule: CategoryRule = {
      id: '01CATRULE00000000000000001',
      keyword: '份子',
      match_field: 'any',
      category_id: 'cat_exp_gift',
      priority: 1,
      hit_count: 0,
      created_at: T0,
      updated_at: T0,
      deleted_at: null,
      device_id: '',
    };
    await saveRecord('category_rules', rule);
    const d = await deleteCategory('cat_exp_gift');
    expect((await db.categories.get('cat_exp_gift'))?.deleted_at).not.toBeNull();
    expect((await db.transactions.get(t.id))?.category_id).toBe('cat_exp_gift');
    expect((await db.category_rules.get(rule.id))?.category_id).toBe('cat_exp_uncategorized');
    await undoDeleteCategory(d);
    expect((await db.categories.get('cat_exp_gift'))?.deleted_at).toBeNull();
    expect((await db.category_rules.get(rule.id))?.category_id).toBe('cat_exp_gift');
  });
  it('系统分类不能删除', async () => {
    await expect(deleteCategory('cat_exp_uncategorized')).rejects.toMatchObject({ name: 'CategoryRuleError' });
    expect((await db.categories.get('cat_exp_uncategorized'))?.deleted_at).toBeNull();
  });
  it('删掉「人情」以后可以再新建一个「人情」（新分类，新 id）', async () => {
    await deleteCategory('cat_exp_gift');
    const c = await createCategory({ type: 'expense', name: '人情', icon: '礼' });
    expect(c.id).not.toBe('cat_exp_gift');
  });
});

describe('恢复路径接 checkCategoryChange / checkCategoryRef（backup.ts）', () => {
  const tx = (id: string, patch: Record<string, unknown>) => ({
    id,
    type: 'expense',
    amount_cents: 100,
    category_id: 'cat_exp_food',
    occurred_at: T0,
    note: '合成',
    channel: null,
    exclude_from_stats: 0,
    source: 'manual',
    external_id: null,
    counterparty: null,
    raw_channel: null,
    refund_of: null,
    import_batch_id: null,
    raw: null,
    created_at: T0,
    updated_at: T0,
    deleted_at: null,
    device_id: 'QA',
    ...patch,
  });
  it('type 违规：本机较新时算「已是最新」，备份较新时跳过并写明规则码', async () => {
    const { restoreBackup } = await import('../backup');
    const food = (await db.categories.get('cat_exp_food'))!;
    const r = await restoreBackup({
      app: 'jizhang',
      schema: 2,
      categories: [{ ...food, type: 'income', updated_at: T0 }],
    });
    expect(r.skipped).toBe(1);
    expect(r.rejected[0]?.reason).toContain('CATEGORY_TYPE_IMMUTABLE');
    await updateCategory('cat_exp_food', { name: '吃饭' });
    const r2 = await restoreBackup({
      app: 'jizhang',
      schema: 2,
      categories: [{ ...food, type: 'income', updated_at: 1 }],
    });
    expect(r2).toMatchObject({ skipped: 0, unchanged: 1 });
  });
  it('交易指向已删除分类：保留（历史账目不动）；指向不存在的分类：改挂兜底', async () => {
    const { restoreBackup } = await import('../backup');
    await deleteCategory('cat_exp_gift');
    await restoreBackup({
      app: 'jizhang',
      schema: 2,
      transactions: [
        tx('01CATREF000000000000000001', { category_id: 'cat_exp_gift' }),
        tx('01CATREF000000000000000002', { category_id: 'cat_nope' }),
        tx('01CATREF000000000000000003', { category_id: 'cat_nope', type: 'income' }),
      ],
    });
    expect((await db.transactions.get('01CATREF000000000000000001'))?.category_id).toBe('cat_exp_gift');
    expect((await db.transactions.get('01CATREF000000000000000002'))?.category_id).toBe('cat_exp_uncategorized');
    expect((await db.transactions.get('01CATREF000000000000000003'))?.category_id).toBe('cat_inc_other');
  });
  it('同一份备份里新增的自定义分类，交易引用它不算失效', async () => {
    const { restoreBackup } = await import('../backup');
    const cat = {
      id: '01CATNEW000000000000000001',
      type: 'expense',
      name: '合成',
      icon: '合',
      color: null,
      sort_order: 50,
      hidden: 0,
      is_system: 0,
      created_at: T0,
      updated_at: T0,
      deleted_at: null,
      device_id: 'QA',
    };
    await restoreBackup({
      app: 'jizhang',
      schema: 2,
      transactions: [tx('01CATREF000000000000000004', { category_id: cat.id })],
      categories: [cat],
    });
    expect((await db.transactions.get('01CATREF000000000000000004'))?.category_id).toBe(cat.id);
  });
});
