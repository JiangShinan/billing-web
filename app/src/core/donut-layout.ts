// 环形图（丙 · 古籍圈点）几何布局：纯函数，无 DOM。StatsPage 只负责把结果画成 SVG。
//
// 约束（Jason 2026-12-03）：
// 1. 朱圈放在环宽正中（半径 = (r0 + r1) / 2），整个圈（含描边）必须留在内外墨线之间；
// 2. 任意两个朱圈不重叠：每段的“画出来的角度”至少是 minAngle，朱圈在段中线上，所以相邻两圈的
//    圆心角距离 ≥ minAngle，弦长 ≥ 圈直径 + gap；
// 3. 小占比不用外引线：donutSlices 先把第 7 名以后并成“其他”，剩下仍不够 minAngle 的段按 minAngle 画，
//    差额按比例从富余的段里扣（注水法），所有段的角度加起来正好 2π；真实百分比以图例/排行为准；
// 4. 扇区首尾相接、不留缝：段与段共用同一个角度值（下一段的起点 === 上一段的终点，最后一段终点强制 = 2π），
//    下面再垫一整圈底色，分界用墨线画在上面，内外边缘被墨线描边盖住，不会出现抗锯齿白缝。

export interface DonutGeom {
  /** 圆心（SVG 用户单位 = CSS px，1:1） */
  c: number;
  /** 内半径 / 外半径（色带边界，墨线就描在这两个半径上） */
  r0: number;
  r1: number;
  /** 朱圈半径（选中时的最大半径）与描边宽度 */
  dot: number;
  dotStroke: number;
  /** 两圈之间至少留的空隙 */
  gap: number;
  /** 墨线宽度：朱圈不能压到墨线上 */
  rule: number;
}

export const GEOM: DonutGeom = { c: 84, r0: 50, r1: 72, dot: 4.4, dotStroke: 1.5, gap: 3, rule: 1.6 };

export interface ArcLayout {
  /** 起止角，弧度，0 = 12 点钟方向，顺时针 */
  a0: number;
  a1: number;
  /** 段中线 */
  mid: number;
  /** 朱圈圆心 */
  x: number;
  y: number;
}

/** 环宽正中的半径 */
export const midRadius = (g: DonutGeom) => (g.r0 + g.r1) / 2;

/** 朱圈外沿半径（含一半描边） */
export const dotExtent = (g: DonutGeom) => g.dot + g.dotStroke / 2;

/** 相邻两圈不重叠所需的最小圆心角：弦长 2·rm·sin(θ/2) ≥ 2·外沿 + gap */
export function minAngle(g: DonutGeom): number {
  const chord = 2 * dotExtent(g) + g.gap;
  // +1e-6：恰好相切时浮点误差会判成“重叠”，留一点余量
  return 2 * Math.asin(Math.min(1, chord / (2 * midRadius(g)))) + 1e-6;
}

/** 朱圈是否完整落在环里（不压内外墨线） */
export function dotFitsRing(g: DonutGeom): boolean {
  return dotExtent(g) + g.rule / 2 <= (g.r1 - g.r0) / 2;
}

/**
 * 按数值分配角度（弧度），每段 ≥ min，总和正好 2π。
 * 注水法：先把不足 min 的段钉在 min，剩余角度按原值比例分给其他段；如果分完又有段跌破 min，再钉住重算。
 * 段数太多（n·min > 2π）时退化为等分。
 */
export function allocateAngles(values: readonly number[], min: number): number[] {
  const n = values.length;
  const TAU = 2 * Math.PI;
  if (n === 0) return [];
  if (n === 1) return [TAU];
  if (n * min >= TAU) return values.map(() => TAU / n);
  const sum = values.reduce((s, v) => s + Math.max(v, 0), 0);
  if (sum <= 0) return values.map(() => TAU / n);
  const pinned = new Array<boolean>(n).fill(false);
  let out = values.map((v) => (Math.max(v, 0) / sum) * TAU);
  for (let guard = 0; guard < n; guard++) {
    let changed = false;
    out.forEach((a, i) => {
      if (!pinned[i] && a < min) {
        pinned[i] = true;
        changed = true;
      }
    });
    if (!changed) break;
    const free = TAU - pinned.filter(Boolean).length * min;
    const freeSum = values.reduce((s, v, i) => (pinned[i] ? s : s + Math.max(v, 0)), 0);
    out = values.map((v, i) => (pinned[i] ? min : (Math.max(v, 0) / freeSum) * free));
  }
  return out;
}

/** 完整布局：角度首尾相接，最后一段终点严格等于 2π；朱圈在环宽正中、段中线上 */
export function layoutDonut(values: readonly number[], g: DonutGeom = GEOM): ArcLayout[] {
  const TAU = 2 * Math.PI;
  const angles = allocateAngles(values, minAngle(g));
  const rm = midRadius(g);
  let acc = 0;
  return angles.map((a, i) => {
    const a0 = acc;
    acc = i === angles.length - 1 ? TAU : acc + a;
    const a1 = acc;
    const mid = angles.length === 1 ? 0 : (a0 + a1) / 2;
    return { a0, a1, mid, x: g.c + rm * Math.sin(mid), y: g.c - rm * Math.cos(mid) };
  });
}

/** 极坐标 → SVG 坐标（保留 2 位小数，避免长串浮点进 DOM） */
export function polar(g: DonutGeom, r: number, a: number): [number, number] {
  const f = (n: number) => Math.round(n * 100) / 100;
  return [f(g.c + r * Math.sin(a)), f(g.c - r * Math.cos(a))];
}

/** 环形扇区 path；整圈（≥ 2π）拆成两个半圆弧，避免起终点重合时 arc 退化 */
export function ringPath(g: DonutGeom, a0: number, a1: number, r0 = g.r0, r1 = g.r1): string {
  if (a1 - a0 >= 2 * Math.PI - 1e-9) {
    const ring = (r: number, sweep: 0 | 1) => {
      const [x0, y0] = polar(g, r, 0);
      const [x1, y1] = polar(g, r, Math.PI);
      return `M${x0} ${y0}A${r} ${r} 0 1 ${sweep} ${x1} ${y1}A${r} ${r} 0 1 ${sweep} ${x0} ${y0}Z`;
    };
    return ring(r1, 1) + ring(r0, 0);
  }
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [ax, ay] = polar(g, r1, a0);
  const [bx, by] = polar(g, r1, a1);
  const [cx, cy] = polar(g, r0, a1);
  const [dx, dy] = polar(g, r0, a0);
  return `M${ax} ${ay}A${r1} ${r1} 0 ${large} 1 ${bx} ${by}L${cx} ${cy}A${r0} ${r0} 0 ${large} 0 ${dx} ${dy}Z`;
}

/** 选中段外侧的朱色圈点弧（不平移扇区，避免扇区错位、压出墨线） */
export function arcStroke(g: DonutGeom, r: number, a0: number, a1: number): string {
  if (a1 - a0 >= 2 * Math.PI - 1e-9) {
    const [x0, y0] = polar(g, r, 0);
    const [x1, y1] = polar(g, r, Math.PI);
    return `M${x0} ${y0}A${r} ${r} 0 1 1 ${x1} ${y1}A${r} ${r} 0 1 1 ${x0} ${y0}`;
  }
  const [ax, ay] = polar(g, r, a0);
  const [bx, by] = polar(g, r, a1);
  return `M${ax} ${ay}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${bx} ${by}`;
}

/** 两圆是否重叠（含描边） */
export function circlesOverlap(ax: number, ay: number, ar: number, bx: number, by: number, br: number): boolean {
  return Math.hypot(ax - bx, ay - by) < ar + br;
}

/** 把 #rrggbb 向纸色混 t（0 = 原色，1 = 纸色），用于古籍淡彩 */
export function mixHex(hex: string, paper: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = p(hex),
    b = p(paper);
  return (
    '#' +
    a
      .map((v, i) =>
        Math.round(v + (b[i]! - v) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
