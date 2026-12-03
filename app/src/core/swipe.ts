/** 左滑删除手势（设计稿 02-swipe-delete / §3A.6）。纯函数，便于单测。单位都是 CSS 像素。 */

/** iOS 边缘返回：起点在左缘这么多像素以内，本行不接管 */
export const EDGE_IGNORE = 20;
/** 横向位移至少这么多，且 |dx| ≥ 1.5 |dy|，才进入左滑 */
export const LOCK_DX = 10;
export const LOCK_RATIO = 1.5;
/** 停驻时露出的删除键宽度 */
export const REVEAL = 72;
/** 松手停驻的位移 / 速度阈值 */
export const SETTLE_DX = 36;
export const SETTLE_V = 0.3; // px/ms
/** 滑过行宽这么多比例，松手即删（删除键铺满整行） */
export const FULL_RATIO = 0.5;

export type SwipePhase = 'idle' | 'pending' | 'dragging' | 'open' | 'gone';

export interface SwipeState {
  phase: SwipePhase;
  /** 行内容的 translateX，只 ≤ 0 */
  x: number;
}

export const idle: SwipeState = { phase: 'idle', x: 0 };
export const open: SwipeState = { phase: 'open', x: -REVEAL };

/** 起点是否交给系统边缘返回 */
export const isEdgeStart = (clientX: number) => clientX < EDGE_IGNORE;

/** 还没锁定方向时，这次移动该不该接管为左滑。返回 null = 继续交给纵向滚动。 */
export function shouldLock(dx: number, dy: number): boolean {
  return dx <= -LOCK_DX && Math.abs(dx) >= LOCK_RATIO * Math.abs(dy);
}

/** 跟手：只允许向左。rowW 用来把位移夹在 [-rowW, 0]。 */
export function follow(dx: number, rowW: number): number {
  const w = Math.max(rowW, REVEAL);
  return Math.max(-w, Math.min(0, dx));
}

export type ReleaseAction = 'close' | 'open' | 'delete';

/** 松手：全滑删除、停驻、或回弹。vx 是向左为负的速度（px/ms）。 */
export function release(x: number, vx: number, rowW: number): ReleaseAction {
  const w = Math.max(rowW, 1);
  if (x <= -w * FULL_RATIO) return 'delete';
  if (x <= -SETTLE_DX || vx <= -SETTLE_V) return 'open';
  return 'close';
}

/** 删除键是否铺满整行（文案改「松手删除」并跟手） */
export const isFullSwipe = (x: number, rowW: number) => x <= -Math.max(rowW, 1) * FULL_RATIO;

/** 删除键文字透明度：跟手未铺满时按露出比例，铺满或停驻为 1 */
export function labelOpacity(x: number, rowW: number): number {
  if (isFullSwipe(x, rowW)) return 1;
  return Math.min(1, Math.abs(x) / REVEAL);
}

/** 删除键当前宽度：未铺满时跟手（至少到停驻宽），铺满后跟行宽 */
export function actionWidth(x: number, rowW: number): number {
  if (isFullSwipe(x, rowW)) return Math.max(rowW, Math.abs(x));
  return Math.max(Math.abs(x), 0);
}
