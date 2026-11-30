// QA 反例（docs/reviews/backend-review-a749e5c.md 第 4 节 + ADR-0018 + PM 12:13 / 12:14 裁定）。合成数据。
// 后端单测已覆盖规则 1–13、18（api/test/system-categories.test.ts），这里只做前端路径上的集成测试，不重复。
// 系统分类：cat_exp_uncategorized（待分类，支出）、cat_inc_other（其他收入，收入）。id / type / is_system 不能改，
// 不能删、不能隐藏；name / sort_order / icon / color 可以改。兜底改挂：支出 → 待分类，收入 → 其他收入。
// PM 12:14：所有分类创建后都不能改 type（普通分类也一样）。
// 修复没合进来的用 it.fails，注释里写 review 条目和负责人；修好后会“意外通过”，届时改回 it。
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JizhangDB, addTransaction, db, patchRecord, useDatabase } from '../db';
import { restoreBackup, restoreMessage } from '../backup';
import { mergeConflict, mergePulled } from '../core/sync';
import type { Category, Transaction } from '../core/types';

let i = 0;
beforeEach(async () => {
  useDatabase(new JizhangDB(`qa-review-${i++}`));
  await db.open();
  vi.restoreAllMocks();
});

const T0 = Date.parse('2026-11-30T09:00:00+08:00');
let n = 0;
const tx = (patch: Record<string, unknown> = {}) => ({
  id: `01QAREV${String(++n).padStart(19, '0')}`,
  type: 'expense',
  amount_cents: 1000,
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
  device_id: 'QA-SYNTH',
  ...patch,
});
const backup = (extra: Record<string, unknown>) => ({ app: 'jizhang', schema: 2, exported_at: T0, device_id: 'QA', ...extra });
const sysCat = async (id: 'cat_exp_uncategorized' | 'cat_inc_other') => (await db.categories.get(id))!;
/** 系统分类“没被改坏”：仍是系统分类、类型没变、没删、没隐藏 */
const intact = (c: Category | null | undefined, type: 'expense' | 'income') =>
  !!c && c.is_system === 1 && c.type === type && c.deleted_at === null && c.hidden === 0;

// ---------------------------------------------------------------------------------------------
describe('P1-1 同步合并路径篡改系统分类（前端 core/sync.ts:61 mergePulled / :73 mergeConflict；负责人：前端；迭代 2 打开同步前必须修）', () => {
  const tampers: [string, Partial<Category>][] = [
    ['is_system: 0', { is_system: 0 }],
    ['type 改成收入', { type: 'income' }],
    ['软删除', { deleted_at: T0 + 10 }],
    ['隐藏', { hidden: 1 }],
  ];
  for (const [name, patch] of tampers) {
    it.fails(`P1-1 mergePulled：服务端把「待分类」${name}，不能写成坏的`, async () => {
      const local = await sysCat('cat_exp_uncategorized');
      const server = { ...local, ...patch, updated_at: T0 + 10, device_id: 'QA-EVIL' } as Category;
      for (const inOutbox of [false, true]) {
        const d = mergePulled('categories', local, server, inOutbox);
        expect(d.write === null || intact(d.write, 'expense'), JSON.stringify(d.write)).toBe(true);
      }
    });
    it.fails(`P1-1 mergeConflict：冲突返回的服务端记录把「待分类」${name}，不能写成坏的`, async () => {
      const local = await sysCat('cat_exp_uncategorized');
      const server = { ...local, ...patch, updated_at: T0 + 10, device_id: 'QA-EVIL' } as Category;
      const d = mergeConflict('categories', local, server);
      expect(d.write === null || intact(d.write, 'expense'), JSON.stringify(d.write)).toBe(true);
    });
  }
  it.fails('P1-1 mergePulled：「其他收入」被改成支出 + 删除，不能写成坏的', async () => {
    const local = await sysCat('cat_inc_other');
    const d = mergePulled('categories', local, { ...local, type: 'expense', deleted_at: T0, updated_at: T0 + 10 } as Category, false);
    expect(d.write === null || intact(d.write, 'income'), JSON.stringify(d.write)).toBe(true);
  });
  it.fails('P1-1 mergePulled：服务端下发新的假系统分类（非系统 id + is_system 1），不能写成系统分类', () => {
    const fake = { id: 'cat_fake_sys', type: 'expense', name: '假', icon: '假', color: null, sort_order: 1, hidden: 0, is_system: 1, created_at: T0, updated_at: T0, deleted_at: null, device_id: 'QA-EVIL' } as Category;
    const d = mergePulled('categories', undefined, fake, false);
    expect(d.write === null || d.write.is_system === 0, JSON.stringify(d.write)).toBe(true);
  });
  it('对照：服务端给「待分类」改名 / 改排序（允许的字段）照常写入', async () => {
    const local = await sysCat('cat_exp_uncategorized');
    const d = mergePulled('categories', local, { ...local, name: '未归类', sort_order: 3, updated_at: T0 + 10 } as Category, false);
    expect(d.write).toMatchObject({ name: '未归类', sort_order: 3, is_system: 1 });
  });
});

// ---------------------------------------------------------------------------------------------
describe('P2-1 本机缺系统分类时恢复备份（规则 9、10；按固定 id 判断；负责人：前端）', () => {
  it.fails('P2-1 本机缺「待分类」，备份给 is_system 0 / 改名的版本：不能写成普通分类，应按种子补回', async () => {
    await db.categories.delete('cat_exp_uncategorized');
    const r = await restoreBackup(
      backup({ categories: [{ id: 'cat_exp_uncategorized', type: 'expense', name: '改名', icon: '待', color: null, sort_order: 11, hidden: 0, is_system: 0, created_at: T0, updated_at: T0, deleted_at: null, device_id: 'QA-EVIL' }] }),
    );
    const c = await db.categories.get('cat_exp_uncategorized');
    expect(intact(c, 'expense'), JSON.stringify(c)).toBe(true);
    expect(r.skipped).toBeGreaterThanOrEqual(1);
  });
  it.fails('P2-1 本机缺「其他收入」，备份给 type 支出 / 已删除 / 隐藏的版本：不能写成坏的', async () => {
    await db.categories.delete('cat_inc_other');
    await restoreBackup(
      backup({ categories: [{ id: 'cat_inc_other', type: 'expense', name: '其他收入', icon: '余', color: null, sort_order: 17, hidden: 1, is_system: 1, created_at: T0, updated_at: T0, deleted_at: T0, device_id: 'QA-EVIL' }] }),
    );
    expect(intact(await db.categories.get('cat_inc_other'), 'income')).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
describe('P2-2 引用完整性：引用失效 / 类型不符时按类型改挂兜底（规则 14–17；负责人：前端，共享函数 checkCategoryRef 已由后端 4a755ef 提供）', () => {
  it.fails('规则 14：恢复的交易引用不存在的分类 → 支出改挂「待分类」、收入改挂「其他收入」，提示里写条数', async () => {
    const e = tx({ category_id: 'cat_nope' });
    const inc = tx({ type: 'income', category_id: 'cat_nope_in' });
    const r = await restoreBackup(backup({ transactions: [e, inc] }));
    expect(r.added).toBe(2); // 不能整条拒绝，免得丢账
    expect((await db.transactions.get(e.id))?.category_id).toBe('cat_exp_uncategorized');
    expect((await db.transactions.get(inc.id))?.category_id).toBe('cat_inc_other');
    expect(restoreMessage(r)).toMatch(/待分类|其他收入/);
  });
  it.fails('规则 15：恢复的交易引用类型不符的分类 → 支出挂收入分类改挂「待分类」，收入挂支出分类改挂「其他收入」', async () => {
    const e = tx({ category_id: 'cat_inc_salary' });
    const inc = tx({ type: 'income', category_id: 'cat_exp_food' });
    await restoreBackup(backup({ transactions: [e, inc] }));
    expect((await db.transactions.get(e.id))?.category_id).toBe('cat_exp_uncategorized');
    expect((await db.transactions.get(inc.id))?.category_id).toBe('cat_inc_other');
  });
  it.fails('规则 16：新建交易引用已删除的分类 → 改挂「待分类」', async () => {
    await patchRecord<Category>('categories', 'cat_exp_fun', { deleted_at: T0 });
    const t = await addTransaction({ type: 'expense', amount_cents: 500, category_id: 'cat_exp_fun', occurred_at: T0 });
    expect(t.category_id).toBe('cat_exp_uncategorized');
  });
  it('规则 16 对照：历史交易保留原引用（分类删除后不改写旧交易，PRD FR-3.2）', async () => {
    const t = await addTransaction({ type: 'expense', amount_cents: 500, category_id: 'cat_exp_fun', occurred_at: T0 });
    await patchRecord<Category>('categories', 'cat_exp_fun', { deleted_at: T0 });
    expect((await db.transactions.get(t.id))?.category_id).toBe('cat_exp_fun');
  });
  it.fails('规则 17：恢复的分类规则 / 预算引用不存在的分类 → 改挂兜底', async () => {
    const rule = { id: '01QAREVRULE000000000000001', keyword: '咖啡', match_field: 'any', category_id: 'cat_nope', priority: 1, hit_count: 0, created_at: T0, updated_at: T0, deleted_at: null, device_id: 'QA' };
    const budget = { id: '01QAREVBUDGET0000000000001', category_id: 'cat_nope', amount_cents: 100000, effective_from: '2026-11', created_at: T0, updated_at: T0, deleted_at: null, device_id: 'QA' };
    await restoreBackup(backup({ category_rules: [rule], budgets: [budget] }));
    expect((await db.category_rules.get(rule.id))?.category_id).toBe('cat_exp_uncategorized');
    expect((await db.budgets.get(budget.id))?.category_id).toBe('cat_exp_uncategorized');
  });
});

// ---------------------------------------------------------------------------------------------
describe('分类 type 不能改（review §4 13a–13c，ADR-0018 补充裁定 (c)，1663de4 checkCategoryChange → CATEGORY_TYPE_IMMUTABLE；前端处理：保留本地版本、不写入；负责人：前端（恢复 / 合并），后端（push，迭代 2 门槛））', () => {
  it.fails('13a 合并路径：服务端把普通分类「餐饮」改成收入 → 保留本地版本，不写入', async () => {
    const local = (await db.categories.get('cat_exp_food'))!;
    for (const inOutbox of [false, true]) {
      const d = mergePulled('categories', local, { ...local, type: 'income', updated_at: T0 + 10 } as Category, inOutbox);
      expect(d.write === null || d.write.type === 'expense', JSON.stringify(d.write)).toBe(true);
    }
    const c = mergeConflict('categories', local, { ...local, type: 'income', updated_at: T0 + 10 } as Category);
    expect(c.write === null || c.write.type === 'expense', JSON.stringify(c.write)).toBe(true);
  });
  it('13b 恢复路径：系统分类改 type → 拒绝（恢复路径已有系统分类保护，a749e5c）', async () => {
    const before = (await db.categories.get('cat_inc_other'))!;
    const r = await restoreBackup(backup({ categories: [{ ...before, type: 'expense', updated_at: T0 + 10, device_id: 'QA' }] }));
    expect(r.skipped).toBe(1);
    expect(await db.categories.get('cat_inc_other')).toEqual(before);
  });
  it('13c 新建分类（本机没有这个 id），任意 type → 照常恢复', async () => {
    const mk = (id: string, type: 'expense' | 'income') => ({ id, type, name: `合成${type}`, icon: '合', color: null, sort_order: 70, hidden: 0, is_system: 0, created_at: T0, updated_at: T0, deleted_at: null, device_id: 'QA' });
    const r = await restoreBackup(backup({ categories: [mk('01QAREVNEWCAT000000000000E', 'expense'), mk('01QAREVNEWCAT000000000000I', 'income')] }));
    expect(r.added).toBe(2);
    expect((await db.categories.get('01QAREVNEWCAT000000000000I'))?.type).toBe('income');
  });
  it.fails('13a 恢复路径：种子分类「餐饮」的 type 被备份改成收入 → 拒绝，本机仍是支出', async () => {
    const before = (await db.categories.get('cat_exp_food'))!;
    const r = await restoreBackup(backup({ categories: [{ ...before, type: 'income', updated_at: T0 + 10 }] }));
    expect((await db.categories.get('cat_exp_food'))?.type).toBe('expense');
    expect(r.skipped).toBe(1);
  });
  it.fails('13a 恢复路径：普通（自定义）分类的 type 被备份改掉 → 拒绝', async () => {
    const id = '01QAREVCUSTOMCAT0000000001';
    const c = { id, type: 'expense', name: '合成咖啡', icon: '啡', color: null, sort_order: 60, hidden: 0, is_system: 0, created_at: T0, updated_at: T0, deleted_at: null, device_id: 'QA' };
    await restoreBackup(backup({ categories: [c] }));
    const r = await restoreBackup(backup({ categories: [{ ...c, type: 'income', updated_at: T0 + 10 }] }));
    expect((await db.categories.get(id))?.type).toBe('expense');
    expect(r.skipped).toBe(1);
  });
  it('对照：普通分类改名 / 改图标照常恢复', async () => {
    const before = (await db.categories.get('cat_exp_food'))!;
    const r = await restoreBackup(backup({ categories: [{ ...before, name: '吃饭', icon: '饭', updated_at: T0 + 10, device_id: 'QA' }] }));
    expect(r.updated).toBe(1);
    expect((await db.categories.get('cat_exp_food'))?.name).toBe('吃饭');
  });
});

// ---------------------------------------------------------------------------------------------
describe('规则 19：恢复写库中途失败，整体回滚干净（拦截 Dexie）', () => {
  const payload = () =>
    backup({
      transactions: [tx(), tx(), tx()],
      categories: [{ id: '01QAREVCUSTOMCAT0000000002', type: 'expense', name: '合成', icon: '合', color: null, sort_order: 61, hidden: 0, is_system: 0, created_at: T0, updated_at: T0, deleted_at: null, device_id: 'QA' }],
    });
  const counts = async () => ({ tx: await db.transactions.count(), cat: await db.categories.count(), outbox: await db.outbox.count() });

  it('交易写完、分类 bulkPut 失败：交易也回滚，0 条写入，outbox 不留', async () => {
    const before = await counts();
    // 恢复里用 db.table(name) 拿表对象，可能不是 db.categories 同一个实例，所以在原型上拦截、只对 categories 生效
    const proto = Object.getPrototypeOf(db.categories) as { bulkPut: (...a: unknown[]) => unknown };
    const orig = proto.bulkPut;
    vi.spyOn(proto, 'bulkPut').mockImplementation(function (this: { name: string }, ...a: unknown[]) {
      if (this.name === 'categories') return Promise.reject(new DOMException('QA 模拟', 'QuotaExceededError'));
      return orig.apply(this, a);
    });
    await expect(restoreBackup(payload())).rejects.toThrow();
    expect(await counts()).toEqual(before);
  });
  it('outbox 登记失败：本批全部回滚', async () => {
    const before = await counts();
    vi.spyOn(db.outbox, 'bulkPut').mockImplementationOnce(() => Promise.reject(new Error('QA 模拟 outbox 失败')) as never);
    await expect(restoreBackup(payload())).rejects.toThrow();
    expect(await counts()).toEqual(before);
  });
  it('对照：不拦截时正常写入', async () => {
    const r = await restoreBackup(payload());
    expect(r.added).toBe(4);
    expect(await db.transactions.count()).toBe(3);
  });
});

// 规则 20（5 MiB 边界）：前端 54bf70e 已补单测；QA 只在 E2E 上实际选文件验证一次，见 tests/qa/review-a749e5c.spec.ts
export type _T = Transaction;
