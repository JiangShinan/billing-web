/**
 * 日柱状图点击 / 拖动吸附（design §9.1-4：整列都可点，按住横向拖动逐日扫读）。
 * 柱子只有 8–12px 宽，手指落在柱间缝、柱子上方或者最右边的“未来”区域时，选中离手指最近的一根（只在已过的日子里选）。
 * 返回 1 起的日号；宽度为 0 或 n < 1 时返回 null。
 */
export function nearestDay(x: number, left: number, width: number, n: number, elapsed: number): number | null {
  if (!(width > 0) || n < 1) return null;
  const last = Math.max(1, Math.min(n, Math.floor(elapsed)));
  const slot = width / n;
  const i = Math.floor((x - left) / slot) + 1;
  return Math.min(last, Math.max(1, i));
}
