// F1：种子分类时间戳固定为 0、device_id = 'seed'；已安装设备升级时只改“从未改过的种子”。
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { JizhangDB, db, useDatabase } from '../db';
import { restoreBackup } from '../backup';
import { SEED_DEVICE_ID, defaultCategories, isUntouchedSeed, normalizeSeed, seedCategories } from '../core/categories';

let i = 0;
const V1 = {
  transactions: 'id, occurred_at, [category_id+occurred_at], updated_at, &[source+external_id]',
  categories: 'id, type, sort_order, updated_at',
  budgets: 'id, category_id, effective_from, updated_at',
  settings: 'key',
};

describe('F1 种子分类', () => {
  it('新装设备：18 个种子 created_at = updated_at = 0，device_id = seed；两台设备生成的完全相同', async () => {
    useDatabase(new JizhangDB(`seedA${i++}`));
    await db.open();
    const a = await db.categories.orderBy('id').toArray();
    useDatabase(new JizhangDB(`seedB${i++}`));
    await db.open();
    const b = await db.categories.orderBy('id').toArray();
    expect(a).toHaveLength(18);
    expect(a.every((c) => c.created_at === 0 && c.updated_at === 0 && c.device_id === SEED_DEVICE_ID)).toBe(true);
    expect(b).toEqual(a);
  });

  it('isUntouchedSeed / normalizeSeed：改过名、改过排序、删除过、非种子的都不动', () => {
    const old = defaultCategories(1_700_000_000_000, 'DEV1');
    const food = old[0]!;
    expect(isUntouchedSeed(food)).toBe(true);
    expect(normalizeSeed(food)).toEqual(seedCategories()[0]);
    for (const edited of [
      { ...food, name: '吃饭', updated_at: food.updated_at + 5 },
      { ...food, name: '吃饭' }, // 内容不同，即使时间戳相同也视为改过
      { ...food, sort_order: 9, updated_at: food.updated_at + 1 },
      { ...food, deleted_at: 5, updated_at: food.updated_at + 1 },
      { ...food, id: '01CUSTOM00000000000000000' },
    ])
      expect(normalizeSeed(edited)).toBe(edited);
  });

  it('老设备 v1 → 升级：未改的种子变成 0/seed；老设备改过名的“餐饮”保留，且 LWW 胜过种子', async () => {
    const name = `seedUp${i++}`;
    const v1 = new Dexie(name);
    v1.version(1).stores(V1);
    const T = 1_764_000_000_000;
    const old = defaultCategories(T, 'OLDDEV');
    old[0] = { ...old[0]!, name: '吃饭', updated_at: T + 60_000 }; // 老设备上改过名
    await v1.table('categories').bulkPut(old);
    v1.close();

    const up = new JizhangDB(name);
    await up.open();
    const food = (await up.categories.get('cat_exp_food'))!;
    const fun = (await up.categories.get('cat_exp_fun'))!;
    expect(food).toMatchObject({ name: '吃饭', updated_at: T + 60_000, device_id: 'OLDDEV' });
    expect(fun).toMatchObject({ created_at: 0, updated_at: 0, device_id: SEED_DEVICE_ID });

    // 另一台新装设备的种子（updated_at 0）恢复进来：改名的“吃饭”不被覆盖
    useDatabase(up);
    await restoreBackup({ app: 'jizhang', schema: 2, categories: seedCategories() });
    expect((await up.categories.get('cat_exp_food'))?.name).toBe('吃饭');
    up.close();
  });

  it('恢复旧版本导出的备份：带安装时间戳的未改种子被还原为 0，不会压过本机的改名', async () => {
    useDatabase(new JizhangDB(`seedR${i++}`));
    await db.open();
    await db.categories.update('cat_exp_food', { name: '吃饭', updated_at: 5_000, device_id: 'ME' });
    const oldBackup = defaultCategories(1_764_000_000_000, 'OTHER'); // 别的设备在更晚的时间装的，未改过
    await restoreBackup({ app: 'jizhang', schema: 1, categories: oldBackup });
    expect((await db.categories.get('cat_exp_food'))?.name).toBe('吃饭');
    expect((await db.categories.get('cat_exp_fun'))?.updated_at).toBe(0);
  });
});
