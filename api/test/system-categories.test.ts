import { describe, expect, it } from 'vitest';
import {
  FALLBACK_CATEGORY_ID_BY_TYPE, SYSTEM_CATEGORIES, checkCategoryChange, SYSTEM_CATEGORY_IDS, checkCategoryRef, checkSystemCategoryChange, fallbackCategoryId,
  isSystemCategoryId, normalizeSystemCategory, type CategoryLike,
} from '../../shared/schema/src/system-categories';
import * as main from '@jizhang/schema';

const sys = (o: Partial<CategoryLike> & Record<string, unknown> = {}) => ({
  id: 'cat_exp_uncategorized', type: 'expense', name: '待分类', icon: '待', sort_order: 11, color: null,
  is_system: 1, hidden: 0, deleted_at: null as number | null, created_at: 0, updated_at: 0, device_id: 'seed', ...o,
});
const plain = (o: Partial<CategoryLike> & Record<string, unknown> = {}) => ({ ...sys(), id: 'cat_exp_food', name: '餐饮', is_system: 0, ...o });
const reasons = (r: ReturnType<typeof checkSystemCategoryChange>) => (r.ok ? [] : r.violations.map((v) => `${v.field}:${v.reason}`));

describe('系统分类清单（与前端 F1 种子一致）', () => {
  it('固定 id → type', () => {
    expect(SYSTEM_CATEGORIES).toEqual({ cat_exp_uncategorized: 'expense', cat_inc_other: 'income' });
    expect(SYSTEM_CATEGORY_IDS).toEqual(['cat_exp_uncategorized', 'cat_inc_other']);
    expect(Object.isFrozen(SYSTEM_CATEGORIES) && Object.isFrozen(SYSTEM_CATEGORY_IDS)).toBe(true);
  });
  it('isSystemCategoryId：只认清单里的 id；原型键、非字符串不算', () => {
    expect(isSystemCategoryId('cat_inc_other')).toBe(true);
    for (const x of ['cat_exp_food', '__proto__', 'constructor', 'toString', '', 1, null, undefined]) expect(isSystemCategoryId(x)).toBe(false);
  });
  it('fallbackCategoryId', () => {
    expect(fallbackCategoryId('expense')).toBe('cat_exp_uncategorized');
    expect(fallbackCategoryId('income')).toBe('cat_inc_other');
    expect(FALLBACK_CATEGORY_ID_BY_TYPE).toEqual({ expense: 'cat_exp_uncategorized', income: 'cat_inc_other' });
    for (const id of Object.values(FALLBACK_CATEGORY_ID_BY_TYPE)) expect(isSystemCategoryId(id)).toBe(true);
  });
  it('主入口也转出同一批函数', () => {
    expect(main.checkSystemCategoryChange).toBe(checkSystemCategoryChange);
    expect(main.SYSTEM_CATEGORIES).toBe(SYSTEM_CATEGORIES);
  });
});

describe('checkSystemCategoryChange：允许的修改', () => {
  it.each([
    ['改名', { name: '未分类' }],
    ['改排序', { sort_order: 0 }],
    ['改图标', { icon: '？' }],
    ['改颜色', { color: '#c00' }],
  ])('系统分类%s：通过', (_n, o) => {
    expect(checkSystemCategoryChange(sys(), sys({ ...o, updated_at: 5 }))).toEqual({ ok: true });
  });
  it('本机缺失时写入合规的系统分类：通过', () => {
    expect(checkSystemCategoryChange(undefined, sys({ name: '改过名' }))).toEqual({ ok: true });
  });
  it('普通分类随意改（含删除、隐藏、改 type）：不归本规则管', () => {
    expect(checkSystemCategoryChange(plain(), plain({ deleted_at: 9, hidden: 1, type: 'income' }))).toEqual({ ok: true });
  });
});

describe('checkSystemCategoryChange：拒绝', () => {
  it.each([
    ['改 type', sys({ type: 'income' }), ['type:TYPE_CHANGED']],
    ['is_system 改 0', sys({ is_system: 0 }), ['is_system:NOT_SYSTEM']],
    ['软删', sys({ deleted_at: 123 }), ['deleted_at:DELETED']],
    ['隐藏', sys({ hidden: 1 }), ['hidden:HIDDEN']],
    ['降级 + 删除 + 隐藏一起', sys({ is_system: 0, deleted_at: 1, hidden: 1 }), ['is_system:NOT_SYSTEM', 'deleted_at:DELETED', 'hidden:HIDDEN']],
  ])('系统分类%s', (_n, after, expected) => {
    const r = checkSystemCategoryChange(sys(), after);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.code).toBe('SYSTEM_CATEGORY');
    expect(reasons(r)).toEqual(expected);
  });
  it('改 id（系统 → 别的 id）', () => {
    expect(reasons(checkSystemCategoryChange(sys(), plain({ id: 'cat_new' })))).toEqual(['id:ID_CHANGED']);
  });
  it('本机缺失时写回成普通分类（P2-1）', () => {
    expect(reasons(checkSystemCategoryChange(undefined, sys({ is_system: 0, name: '改名' })))).toEqual(['is_system:NOT_SYSTEM']);
  });
  it('本机缺失时写入已删除 / 隐藏 / 错 type 的系统分类', () => {
    expect(reasons(checkSystemCategoryChange(undefined, sys({ id: 'cat_inc_other', type: 'expense', deleted_at: 1, hidden: 1 }))))
      .toEqual(['type:TYPE_CHANGED', 'deleted_at:DELETED', 'hidden:HIDDEN']);
  });
  it('非系统 id 冒充系统分类（新增或改写）', () => {
    expect(reasons(checkSystemCategoryChange(undefined, plain({ id: 'cat_fake_sys', is_system: 1 })))).toEqual(['is_system:FAKE_SYSTEM']);
    expect(reasons(checkSystemCategoryChange(plain(), plain({ is_system: 1 })))).toEqual(['is_system:FAKE_SYSTEM']);
  });
});

describe('normalizeSystemCategory（客户端修复用）', () => {
  it('系统 id：修回 is_system / type / deleted_at / hidden，保留名字、排序、图标和时间戳', () => {
    const bad = sys({ is_system: 0, type: 'income', deleted_at: 5, hidden: 1, name: '我的待分类', updated_at: 7 });
    const fixed = normalizeSystemCategory(bad);
    expect(fixed).toMatchObject({ is_system: 1, type: 'expense', deleted_at: null, hidden: 0, name: '我的待分类', updated_at: 7 });
    expect(checkSystemCategoryChange(undefined, fixed).ok).toBe(true);
  });
  it('合规记录原样返回（同一对象）；非系统冒充者去掉 is_system', () => {
    const ok = sys();
    expect(normalizeSystemCategory(ok)).toBe(ok);
    expect(normalizeSystemCategory(plain({ is_system: 1 })).is_system).toBe(0);
  });
});

describe('checkCategoryRef（引用完整性，客户端用）', () => {
  it('正常引用', () => expect(checkCategoryRef(plain(), 'expense')).toEqual({ ok: true }));
  it('不存在 / 已删除 / 类型不符 → 给出同类型兜底', () => {
    expect(checkCategoryRef(undefined, 'income')).toEqual({ ok: false, problem: 'MISSING', fallback: 'cat_inc_other' });
    expect(checkCategoryRef(plain({ deleted_at: 1 }), 'expense')).toEqual({ ok: false, problem: 'DELETED', fallback: 'cat_exp_uncategorized' });
    expect(checkCategoryRef(plain({ type: 'income' }), 'expense')).toEqual({ ok: false, problem: 'TYPE_MISMATCH', fallback: 'cat_exp_uncategorized' });
  });
  it('规则 / 预算不区分类型：只查存在与删除', () => {
    expect(checkCategoryRef(plain({ type: 'income' }))).toEqual({ ok: true });
    expect(checkCategoryRef(plain({ type: 'income', deleted_at: 1 }))).toEqual({ ok: false, problem: 'DELETED', fallback: 'cat_inc_other' });
  });
});

describe('「其他收入」cat_inc_other 与「待分类」同样受保护（PM 裁定）', () => {
  const inc = (o: Record<string, unknown> = {}) => sys({ id: 'cat_inc_other', type: 'income', name: '其他收入', icon: '余', sort_order: 17, ...o });
  it('改名 / 排序 / 图标通过', () => {
    expect(checkSystemCategoryChange(inc(), inc({ name: '杂项收入', sort_order: 1, icon: '杂' }))).toEqual({ ok: true });
  });
  it.each([
    ['改 type', { type: 'expense' }, 'type:TYPE_CHANGED'],
    ['is_system 改 0', { is_system: 0 }, 'is_system:NOT_SYSTEM'],
    ['软删', { deleted_at: 1 }, 'deleted_at:DELETED'],
    ['隐藏', { hidden: 1 }, 'hidden:HIDDEN'],
  ])('%s：拒绝', (_n, o, expected) => {
    expect(reasons(checkSystemCategoryChange(inc(), inc(o)))).toEqual([expected]);
    expect(reasons(checkSystemCategoryChange(undefined, inc(o)))).toEqual([expected]);
  });
  it('改 id：拒绝', () => {
    expect(reasons(checkSystemCategoryChange(inc(), inc({ id: 'cat_inc_misc', is_system: 0 })))).toEqual(['id:ID_CHANGED']);
  });
});

describe('checkCategoryChange：所有分类创建后不能改 type（PM 补充裁定）', () => {
  const rules = (r: ReturnType<typeof checkCategoryChange>) => (r.ok ? [] : r.violations.map((v) => `${v.rule}/${v.field}:${v.reason}`));
  it('普通分类改 type：拒绝 CATEGORY_TYPE_IMMUTABLE', () => {
    const r = checkCategoryChange(plain(), plain({ type: 'income' }));
    expect(r).toEqual({
      ok: false, code: 'CATEGORY_TYPE_IMMUTABLE', codes: ['CATEGORY_TYPE_IMMUTABLE'],
      violations: [{ rule: 'CATEGORY_TYPE_IMMUTABLE', field: 'type', reason: 'TYPE_CHANGED' }],
    });
  });
  it.each([
    ['改名', { name: '吃饭' }], ['改排序', { sort_order: 99 }], ['改图标', { icon: '饭' }], ['改颜色', { color: '#0a0' }],
    ['删除', { deleted_at: 5 }], ['隐藏', { hidden: 1 }],
  ])('普通分类%s：通过', (_n, o) => {
    expect(checkCategoryChange(plain(), plain(o))).toEqual({ ok: true });
  });
  it('新建（before 为 undefined）：不比较 type，任意类型都通过', () => {
    expect(checkCategoryChange(undefined, plain({ id: 'cat_new', type: 'income' }))).toEqual({ ok: true });
  });
  it('系统分类改 type：两类违规都报，主码 SYSTEM_CATEGORY', () => {
    const r = checkCategoryChange(sys(), sys({ type: 'income' }));
    expect(!r.ok && r.code).toBe('SYSTEM_CATEGORY');
    expect(!r.ok && r.codes).toEqual(['SYSTEM_CATEGORY', 'CATEGORY_TYPE_IMMUTABLE']);
    expect(rules(r)).toEqual(['SYSTEM_CATEGORY/type:TYPE_CHANGED', 'CATEGORY_TYPE_IMMUTABLE/type:TYPE_CHANGED']);
  });
  it('系统分类其他违规照样带出（软删 + 隐藏），改名通过', () => {
    expect(rules(checkCategoryChange(sys(), sys({ deleted_at: 1, hidden: 1 })))).toEqual(['SYSTEM_CATEGORY/deleted_at:DELETED', 'SYSTEM_CATEGORY/hidden:HIDDEN']);
    expect(checkCategoryChange(sys(), sys({ name: '未分类' }))).toEqual({ ok: true });
  });
  it('本机缺失系统分类：不比较 type，但系统规则仍按固定清单拦', () => {
    expect(rules(checkCategoryChange(undefined, sys({ type: 'income' })))).toEqual(['SYSTEM_CATEGORY/type:TYPE_CHANGED']);
  });
  it('id 不同：视为两条分类，不比较 type；涉及系统 id 时只报 ID_CHANGED', () => {
    expect(checkCategoryChange(plain(), plain({ id: 'cat_other_plain', type: 'income' }))).toEqual({ ok: true });
    expect(rules(checkCategoryChange(sys(), plain({ id: 'cat_new', type: 'income' })))).toEqual(['SYSTEM_CATEGORY/id:ID_CHANGED']);
  });
  it('非系统 id 冒充系统 + 改 type：两类都报', () => {
    expect(rules(checkCategoryChange(plain(), plain({ is_system: 1, type: 'income' }))))
      .toEqual(['SYSTEM_CATEGORY/is_system:FAKE_SYSTEM', 'CATEGORY_TYPE_IMMUTABLE/type:TYPE_CHANGED']);
  });
  it('checkSystemCategoryChange 语义不变：普通分类改 type 它不管', () => {
    expect(checkSystemCategoryChange(plain(), plain({ type: 'income' }))).toEqual({ ok: true });
  });
  it('主入口转出', () => expect(main.checkCategoryChange).toBe(checkCategoryChange));
});
