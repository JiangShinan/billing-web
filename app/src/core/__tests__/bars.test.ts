import { describe, expect, it } from 'vitest';
import { BAR_GAP, nearestDay } from '../bars';

// 30 天、宽 300：每列 10px，从 left=20 起
describe('nearestDay：日柱点击 / 拖动吸附', () => {
  const pick = (x: number, elapsed = 30) => nearestDay(x, 20, 300, 30, elapsed, 0);
  it('落在哪一列就选哪一天，包括柱间缝', () => {
    expect(pick(20)).toBe(1);
    expect(pick(24)).toBe(1);
    expect(pick(29.9)).toBe(1);
    expect(pick(30)).toBe(2);
    expect(pick(165)).toBe(15);
    expect(pick(319.9)).toBe(30);
  });
  it('超出图左右两边：吸附到第一根 / 最后一根', () => {
    expect(pick(-50)).toBe(1);
    expect(pick(10)).toBe(1);
    expect(pick(400)).toBe(30);
  });
  it('点到未来日期：吸附到今天（最后一根已过的）', () => {
    expect(pick(300, 18)).toBe(18);
    expect(pick(150, 18)).toBe(14);
    expect(pick(319, 1)).toBe(1);
  });
  it('柱间有 2px 缝：分界在缝正中（30 天、宽 298 → 每列 8px、步长 10px）', () => {
    expect(BAR_GAP).toBe(2);
    const at = (x: number) => nearestDay(x, 0, 298, 30, 30); // 默认 gap = 2
    expect(at(0)).toBe(1);
    expect(at(8.9)).toBe(1); // 第 1 根 0–8，缝 8–10，分界 9
    expect(at(9.1)).toBe(2);
    expect(at(18.9)).toBe(2); // 第 2 根 10–18，缝 18–20，分界 19
    expect(at(19.1)).toBe(3);
    expect(at(297)).toBe(30);
  });
  it('异常输入返回 null', () => {
    expect(nearestDay(10, 0, 0, 30, 30)).toBeNull();
    expect(nearestDay(10, 0, 300, 0, 0)).toBeNull();
  });
});
