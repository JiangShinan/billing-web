/**
 * 日柱状图点击 / 拖动吸附（design §9.1-4：整列都可点，按住横向拖动逐日扫读）。
 * 柱子只有 8–12px 宽，手指落在柱间缝、柱子上方或者最右边的“未来”区域时，选中离手指最近的一根（只在已过的日子里选）。
 * 返回 1 起的日号；宽度为 0 或 n < 1 时返回 null。
 * 柱间有 gap（.bars 的 gap，默认 2px）：每根的步长是 (宽 + gap) ÷ n，两根之间的分界在缝的正中。
 */
export const BAR_GAP = 2;
export function nearestDay(
  x: number,
  left: number,
  width: number,
  n: number,
  elapsed: number,
  gap = BAR_GAP,
): number | null {
  if (!(width > 0) || n < 1) return null;
  const last = Math.max(1, Math.min(n, Math.floor(elapsed)));
  const pitch = (width + gap) / n;
  const i = Math.floor((x - left + gap / 2) / pitch) + 1;
  return Math.min(last, Math.max(1, i));
}
