import { describe, expect, it } from 'vitest';
import { nearestDay } from '../bars';

// 30 天、宽 300：每列 10px，从 left=20 起
describe('nearestDay：日柱点击 / 拖动吸附', () => {
  const pick = (x: number, elapsed = 30) => nearestDay(x, 20, 300, 30, elapsed);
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
  it('异常输入返回 null', () => {
    expect(nearestDay(10, 0, 0, 30, 30)).toBeNull();
    expect(nearestDay(10, 0, 300, 0, 0)).toBeNull();
  });
});
