// 逐帧位移检查：提示条收起 / 展开是 --upd-dur（320ms）的 CSS 过渡，内容（h1）随之位移 total px。
// 以前断言「单帧最大位移 < 30px」，高负载下两帧间隔拉到 91ms，正常的平滑位移一帧就走了 32.9px，误报。
// 这里按帧间隔折算：单帧位移 ≤ 总位移 × 「缓动曲线在一个帧间隔长的窗口里最多走的进度」× 1.1 + 1px。
// 平滑过渡永远满足；一帧跳完（没有过渡、或过渡被去掉）时，位移 = 整段 total，大于上限，照样抓得到。
// 帧间隔 ≥ 过渡时长（320ms）时一帧本来就可能走完，这种极端卡顿没有判别力，由「过渡帧数」和终点位置兜底。
export const UPD_EASE: readonly [number, number, number, number] = [0.45, 0, 0.25, 1]; // app.css --upd-ease
export const UPD_DUR_MS = 320; // app.css --upd-dur

export interface Frame {
  t: number; // rAF 回调的时间戳（ms）
  top: number;
}

/** CSS cubic-bezier 过渡在时刻 t（0..dur）的进度 0..1 */
export function easeProgress(
  t: number,
  dur = UPD_DUR_MS,
  b: readonly [number, number, number, number] = UPD_EASE,
): number {
  const x = Math.min(1, Math.max(0, t / dur));
  const [x1, y1, x2, y2] = b;
  const X = (s: number) => 3 * (1 - s) * (1 - s) * s * x1 + 3 * (1 - s) * s * s * x2 + s * s * s;
  const Y = (s: number) => 3 * (1 - s) * (1 - s) * s * y1 + 3 * (1 - s) * s * s * y2 + s * s * s;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (X(m) < x) lo = m;
    else hi = m;
  }
  return Y((lo + hi) / 2);
}

/** 长度为 dtMs 的任意一个时间窗里，过渡进度最多能走多少（0..1）：在整段时长上滑动窗口取最大 */
export function maxProgressDelta(dtMs: number, durMs = UPD_DUR_MS): number {
  if (dtMs >= durMs) return 1;
  let best = 0;
  for (let t = 0; t + dtMs <= durMs + 1e-9; t += 0.5)
    best = Math.max(best, easeProgress(t + dtMs, durMs) - easeProgress(t, durMs));
  return best;
}

/** 间隔 dtMs 的一帧里，总位移 totalPx 的平滑过渡最多能走多远（含 10% + 1px 余量：rAF 时间戳与合成器采样的误差） */
export function stepLimit(totalPx: number, dtMs: number, durMs = UPD_DUR_MS): number {
  return Math.abs(totalPx) * maxProgressDelta(dtMs, durMs) * 1.1 + 1;
}

export interface StepReport {
  total: number;
  worst: { step: number; dt: number; limit: number; index: number } | null; // 超过上限的最严重一帧；null = 全部平滑
  maxDt: number;
  /** 起点和终点之间的过渡帧个数 */
  between: number;
}

export function analyzeFrames(frames: Frame[], thresholdPx = 3): StepReport {
  const first = frames[0]!.top;
  const last = frames.at(-1)!.top;
  const total = last - first;
  let worst: StepReport['worst'] = null;
  let maxDt = 0;
  for (let i = 1; i < frames.length; i++) {
    const dt = frames[i]!.t - frames[i - 1]!.t;
    maxDt = Math.max(maxDt, dt);
    const step = frames[i]!.top - frames[i - 1]!.top;
    const limit = stepLimit(total, dt);
    if (Math.abs(step) > limit && (!worst || Math.abs(step) - limit > Math.abs(worst.step) - worst.limit))
      worst = { step, dt, limit, index: i };
  }
  const lo = Math.min(first, last) + thresholdPx;
  const hi = Math.max(first, last) - thresholdPx;
  const between = frames.filter((f) => f.top > lo && f.top < hi).length;
  return { total, worst, maxDt, between };
}
