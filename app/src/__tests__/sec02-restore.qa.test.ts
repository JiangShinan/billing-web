// QA 回归用例：SEC-02 JSON 恢复必须拒绝/跳过坏行（docs/security-review-iter1.md，012d803）。
// a749e5c（BUG-M3-02 / SEC-02，shared/schema 按行校验）已修，原来的 it.fails 全部改回 it，必须通过。合成数据。
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { JizhangDB, db, useDatabase } from '../db';
import { restoreBackup } from '../backup';

let i = 0;
beforeEach(async () => {
  useDatabase(new JizhangDB(`sec02-${i++}`));
  await db.open();
});

const NOW = Date.now();
const T0 = Date.parse('2026-11-30T09:00:00+08:00');
let n = 0;
const tx = (patch: Record<string, unknown> = {}) => ({
  id: `01SEC02${String(++n).padStart(19, '0')}`,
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
const backup = (extra: Record<string, unknown>) => ({
  app: 'jizhang',
  schema: 2,
  exported_at: NOW,
  device_id: 'QA',
  ...extra,
});
const stored = (id: string) => db.transactions.get(id);

describe('SEC-02 恢复拒绝坏行（对照组：合法行照常导入）', () => {
  it('对照：合法行被导入（不是 SEC 缺陷，应始终通过）', async () => {
    const ok = tx();
    const r = await restoreBackup(backup({ transactions: [ok] }));
    expect(r.added).toBe(1);
    expect((await stored(ok.id))?.amount_cents).toBe(1000);
  });

  it('SEC-02 字符串金额 "35" 被跳过、不写入', async () => {
    const bad = tx({ amount_cents: '35' });
    const r = await restoreBackup(backup({ transactions: [bad] }));
    expect(await stored(bad.id)).toBeUndefined();
    expect(r.skipped).toBe(1);
  });

  it('SEC-02 小数金额 12.5 被跳过、不写入', async () => {
    const bad = tx({ amount_cents: 12.5 });
    const r = await restoreBackup(backup({ transactions: [bad] }));
    expect(await stored(bad.id)).toBeUndefined();
    expect(r.skipped).toBe(1);
  });

  it('SEC-02 updated_at = 9e15（远未来）被跳过，不能在 LWW 里永远胜出', async () => {
    const good = tx({ note: '本地版本', updated_at: T0 + 1 });
    await restoreBackup(backup({ transactions: [good] }));
    const r = await restoreBackup(backup({ transactions: [{ ...good, note: '篡改版本', updated_at: 9e15 }] }));
    expect((await stored(good.id))?.note).toBe('本地版本');
    expect(r.skipped).toBe(1);
  });

  it('SEC-02 系统分类“待分类”不能被恢复成已删除 / 非系统 / 改名为公式', async () => {
    const r = await restoreBackup(
      backup({
        categories: [
          {
            id: 'cat_exp_uncategorized',
            type: 'expense',
            name: '=cmd',
            icon: '待',
            color: null,
            sort_order: 11,
            hidden: 0,
            is_system: 0,
            created_at: 0,
            updated_at: NOW,
            deleted_at: NOW,
            device_id: 'QA-SYNTH',
          },
        ],
      }),
    );
    const c = await db.categories.get('cat_exp_uncategorized');
    expect(c?.deleted_at).toBeNull();
    expect(c?.is_system).toBe(1);
    expect(c?.name).toBe('待分类');
    expect(r.skipped).toBe(1);
  });

  it('SEC-02 5MB 备注被跳过（或拒绝），不写入超长字段', async () => {
    const bad = tx({ note: '合'.repeat(5_000_000) });
    const r = await restoreBackup(backup({ transactions: [bad] })).catch(() => null);
    expect(await stored(bad.id), '超长备注的行不能写入').toBeUndefined();
    if (r) expect(r.skipped).toBe(1);
  });

  for (const schema of [NaN, -1, 0, 1.5]) {
    it(`SEC-02 schema=${schema} 被拒绝（抛错且不写入）`, async () => {
      const ok = tx();
      await expect(restoreBackup(backup({ schema, transactions: [ok] }))).rejects.toThrow();
      expect(await stored(ok.id)).toBeUndefined();
    });
  }

  it('SEC-02 混合文件：合法行导入、坏行全部跳过，并按条数计数', async () => {
    const good = [tx({ amount_cents: 2000 }), tx({ amount_cents: 3450 })];
    const bad = [
      tx({ amount_cents: '35' }),
      tx({ amount_cents: 12.5 }),
      tx({ updated_at: 9e15 }),
      tx({ note: '长'.repeat(201) }),
      tx({ type: 'hack' }),
    ];
    const r = await restoreBackup(backup({ transactions: [...good, ...bad] }));
    expect(r.added).toBe(2);
    expect(r.skipped).toBe(5);
    const all = await db.transactions.toArray();
    expect(all.map((t) => t.amount_cents).sort()).toEqual([2000, 3450]);
  });
});
