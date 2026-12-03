import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  allocateAngles,
  circlesOverlap,
  dotExtent,
  dotFitsRing,
  GEOM,
  layoutDonut,
  midRadius,
  minAngle,
  mixHex,
  ringPath,
} from '../donut-layout';
import { CHART_HEX, OTHER_HEX, PAPER_HI } from '../chart-colors';
import { donutSlices, type CategoryTotal } from '../stats';

const TAU = 2 * Math.PI;
const ct = (id: string, cents: number) => ({ category_id: id, cents, count: 1 }) as CategoryTotal;

/** 每个布局都要满足的几何不变量 */
function assertLayout(values: number[]) {
  const lay = layoutDonut(values);
  const rm = midRadius(GEOM);
  const ext = dotExtent(GEOM);
  expect(lay).toHaveLength(values.length);
  // 首尾相接、总和正好 360°
  expect(lay[0]!.a0).toBe(0);
  expect(lay.at(-1)!.a1).toBe(TAU);
  for (let i = 1; i < lay.length; i++) expect(lay[i]!.a0).toBe(lay[i - 1]!.a1);
  const sumDeg = lay.reduce((s, l) => s + ((l.a1 - l.a0) * 180) / Math.PI, 0);
  expect(sumDeg).toBeCloseTo(360, 9);
  for (const l of lay) {
    // 圈心在环宽正中
    expect(Math.hypot(l.x - GEOM.c, l.y - GEOM.c)).toBeCloseTo(rm, 9);
    // 整个圈（含描边）在内外墨线之间
    expect(rm + ext + GEOM.rule / 2).toBeLessThanOrEqual(GEOM.r1);
    expect(rm - ext - GEOM.rule / 2).toBeGreaterThanOrEqual(GEOM.r0);
    // 每段都够放一个圈
    if (lay.length > 1) expect(l.a1 - l.a0).toBeGreaterThanOrEqual(minAngle(GEOM) - 1e-12);
  }
  // 两两不重叠（按选中时的最大半径 + gap 算）
  for (let i = 0; i < lay.length; i++)
    for (let j = i + 1; j < lay.length; j++) {
      const a = lay[i]!,
        b = lay[j]!;
      expect(circlesOverlap(a.x, a.y, ext + GEOM.gap / 2, b.x, b.y, ext + GEOM.gap / 2)).toBe(false);
    }
  return lay;
}

describe('donut-layout：古籍圈点几何', () => {
  it('朱圈尺寸本身放得进环宽', () => {
    expect(dotFitsRing(GEOM)).toBe(true);
    expect(minAngle(GEOM)).toBeGreaterThan(0);
    expect(minAngle(GEOM)).toBeLessThan(TAU / 8);
  });

  it('单一分类：整圈 0→2π，圈在 12 点钟方向', () => {
    const [l] = assertLayout([12345]);
    expect(l!.a0).toBe(0);
    expect(l!.a1).toBe(TAU);
    expect(l!.x).toBeCloseTo(GEOM.c, 9);
    expect(l!.y).toBeCloseTo(GEOM.c - midRadius(GEOM), 9);
    // 整圈 path 拆成两个半圆弧，不会退化成空
    expect(ringPath(GEOM, 0, TAU).match(/A/g)).toHaveLength(4);
  });

  it('极小占比 0.1%：按最小可见角度画，圈不与相邻圈重叠', () => {
    const lay = assertLayout([99900, 100]);
    expect(lay[1]!.a1 - lay[1]!.a0).toBeCloseTo(minAngle(GEOM), 12);
  });

  it('多个极小段挤在一起（98% + 4×0.5%）也互不重叠', () => {
    assertLayout([98000, 500, 500, 500, 500]);
  });

  it('10+ 分类：先经 donutSlices 合并成 ≤7 段，再布局', () => {
    const totals = Array.from({ length: 12 }, (_, i) => ct(`c${i}`, 10000 - i * 800));
    const slices = donutSlices(totals, { scale: 1000 });
    expect(slices.length).toBeLessThanOrEqual(7);
    assertLayout(slices.map((s) => s.cents));
    // 长尾全是极小值也成立
    const tail = [ct('big', 1_000_000), ...Array.from({ length: 11 }, (_, i) => ct(`t${i}`, 10 + i))];
    assertLayout(donutSlices(tail, { scale: 1000 }).map((s) => s.cents));
  });

  it('不经合并直接给 12 段（防御）：仍然两两不重叠', () => {
    assertLayout(Array.from({ length: 12 }, (_, i) => (i === 0 ? 100000 : 1)));
  });

  it('段数多到放不下最小角度时等分', () => {
    const n = Math.ceil(TAU / minAngle(GEOM)) + 1;
    const a = allocateAngles(
      new Array(n).fill(1).map((_, i) => i + 1),
      minAngle(GEOM),
    );
    a.forEach((x) => expect(x).toBeCloseTo(TAU / n, 12));
  });

  it('没有小段时角度与金额严格成比例', () => {
    const a = allocateAngles([3, 2, 1], minAngle(GEOM));
    expect(a[0]! / a[2]!).toBeCloseTo(3, 12);
    expect(a.reduce((s, x) => s + x, 0)).toBeCloseTo(TAU, 12);
  });

  it('注水法级联：钉住后又跌破最小角的段也会被钉住', () => {
    const m = minAngle(GEOM);
    const a = allocateAngles([1000, 60, 1, 1, 1, 1, 1, 1], m);
    a.forEach((x) => expect(x).toBeGreaterThanOrEqual(m - 1e-12));
    expect(a.reduce((s, x) => s + x, 0)).toBeCloseTo(TAU, 12);
  });

  it('mixHex：0 原色、1 纸色', () => {
    expect(mixHex('#8f6a14', PAPER_HI, 0)).toBe('#8f6a14');
    expect(mixHex('#8f6a14', PAPER_HI, 1)).toBe(PAPER_HI);
  });

  it('JS 系列色与 tokens.css 一致（藤黄 = #8f6a14）', () => {
    const css = readFileSync(new URL('../../styles/tokens.css', import.meta.url), 'utf8');
    CHART_HEX.forEach((hex, i) => expect(css).toContain(`--c-${i + 1}: ${hex};`));
    expect(css).toContain(`--c-8: ${OTHER_HEX};`);
    expect(css).toContain(`--paper-hi: ${PAPER_HI};`);
    expect(CHART_HEX[4]).toBe('#8f6a14');
  });
});
