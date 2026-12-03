import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { JizhangDB, addTransaction, db, setDeleted, useDatabase } from '../db';
import { dataVersion, generateExportFiles, makeExportFiles, readSnapshot } from '../backup';
import { exportSummary, oldestOccurredAt, readReminder, recordJsonExported } from '../export-reminder-store';

const at = (s: string) => Date.parse(s + '+08:00');
let i = 0;
beforeEach(async () => {
  useDatabase(new JizhangDB(`gen${i++}`));
  await db.open();
});
const add = (iso: string, note = '') =>
  addTransaction({ type: 'expense', amount_cents: 1234, category_id: 'cat_exp_food', occurred_at: at(iso), note });

describe('导出页 5b：分批生成（generateExportFiles）', () => {
  it('内容与 makeExportFiles 逐字节一致（格式契约 §7.2 不变），进度单调到 total', async () => {
    for (let k = 0; k < 25; k++)
      await add(
        `2026-11-${String(1 + (k % 28)).padStart(2, '0')}T09:${String(k).padStart(2, '0')}:00`,
        `第${k}笔,"引号"`,
      );
    const progress: [number, number][] = [];
    const g = await generateExportFiles({ chunk: 7, onProgress: (d, t) => progress.push([d, t]) }, () => 42);
    const ref = makeExportFiles(await readSnapshot(), 42);
    expect(g.csv).toBe(ref.csv);
    expect(g.json).toBe(ref.json);
    expect(g.count).toBe(25);
    expect(progress.at(-1)).toEqual([25, 25]);
    expect(progress.map((p) => p[0])).toEqual([...progress.map((p) => p[0])].sort((a, b) => a - b));
  });
  it('取消：抛 AbortError', async () => {
    for (let k = 0; k < 10; k++) await add('2026-11-02T10:00:00');
    const ac = new AbortController();
    const p = generateExportFiles({ chunk: 3, signal: ac.signal, onProgress: () => ac.abort() });
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('数据版本：新增、软删除都会让版本变化（5c「已过期」）', async () => {
    const t = await add('2026-11-02T10:00:00');
    const v1 = await dataVersion();
    expect(await dataVersion()).toBe(v1);
    await add('2026-11-03T10:00:00');
    const v2 = await dataVersion();
    expect(v2).not.toBe(v1);
    await setDeleted(t.id, true);
    expect(await dataVersion()).not.toBe(v2);
  });
});

describe('5a 摘要与提醒存储', () => {
  it('摘要只算未删除记录；最早时间走 occurred_at', async () => {
    expect(await exportSummary()).toEqual({ count: 0, first: null, last: null });
    expect(await oldestOccurredAt()).toBeNull();
    const a = await add('2026-06-01T08:00:00');
    await add('2026-11-30T20:00:00');
    await add('2026-08-01T08:00:00');
    await setDeleted(a.id, true);
    expect(await exportSummary()).toEqual({
      count: 2,
      first: at('2026-08-01T08:00:00'),
      last: at('2026-11-30T20:00:00'),
    });
    expect(await oldestOccurredAt()).toBe(at('2026-08-01T08:00:00'));
  });
  it('导出 JSON 后记下本月；提醒状态只在 settings（不进备份）', async () => {
    recordJsonExported(at('2026-11-30T12:00:00'));
    await new Promise((r) => setTimeout(r, 20));
    expect(await readReminder()).toEqual({ exported_month: '2026-11' });
    const s = await readSnapshot();
    expect(JSON.stringify(makeExportFiles(s).json)).not.toContain('export_reminder');
  });
});
