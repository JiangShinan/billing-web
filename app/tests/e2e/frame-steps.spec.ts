// 逐帧位移检查的自测（纯计算，不开页面）：平滑过渡在任何帧间隔下都过；一帧跳完的一定被抓到。
// 对应 sw-update.spec「点稍后内容平滑回位」；原来的「单帧最大位移 < 30px」在两帧相隔 91ms 时对平滑位移也会误报（32.9px）。
import { expect, test } from '@playwright/test';
import { analyzeFrames, easeProgress, maxProgressDelta, type Frame } from './helpers/frame-steps';

/** 从 top0 平滑移动 total（负数 = 上移）：dts 是各帧间隔（ms），点击发生在第一帧之后 startOffset ms */
function smooth(top0: number, total: number, dts: number[], startOffset = 0): Frame[] {
  const frames: Frame[] = [{ t: 1000, top: top0 }];
  let t = 1000;
  for (const dt of dts) {
    t += dt;
    frames.push({ t, top: top0 + total * easeProgress(t - 1000 - startOffset) });
  }
  return frames;
}
const even = (n: number, dt: number) => Array.from({ length: n }, () => dt);

test.describe('逐帧位移检查', () => {
  test('窗口内最大进度：16ms ≈ 13%，91ms ≈ 73%，≥320ms = 100%', () => {
    expect(maxProgressDelta(16)).toBeGreaterThan(0.03);
    expect(maxProgressDelta(16)).toBeLessThan(0.16);
    expect(maxProgressDelta(91)).toBeGreaterThan(0.55);
    expect(maxProgressDelta(91)).toBeLessThan(0.85);
    expect(maxProgressDelta(320)).toBe(1);
  });

  test('平滑过渡：正常 16ms 帧 → 通过', () => {
    const r = analyzeFrames(smooth(120, -72, even(45, 16)));
    expect(r.worst).toBeNull();
    expect(r.between).toBeGreaterThanOrEqual(4);
  });

  test('平滑过渡：高负载帧间隔 91ms 落在最快段，单帧 > 30px 也通过（旧阈值会误报）', () => {
    // 91ms 的帧出现在不同位置，取单帧位移最大的一组（跨过最快的那一段）
    let best: Frame[] = [];
    let bestStep = 0;
    for (let k = 0; k <= 12; k++) {
      const dts = [...even(k, 16), 91, ...even(20, 16)];
      const f = smooth(120, -72, dts);
      const m = Math.max(...f.slice(1).map((x, i) => Math.abs(x.top - f[i]!.top)));
      if (m > bestStep) {
        bestStep = m;
        best = f;
      }
    }
    expect(bestStep, '这组数据用旧的「< 30px」会失败').toBeGreaterThan(30);
    expect(analyzeFrames(best).worst).toBeNull();
  });

  test('平滑过渡：整体很卡（每帧都 91ms）→ 通过，过渡帧很少但至少有 1 帧', () => {
    const r = analyzeFrames(smooth(120, -72, even(10, 91)));
    expect(r.worst).toBeNull();
    expect(r.between).toBeGreaterThanOrEqual(1);
  });

  test('反向验证：16ms 帧里一帧跳完 72px（过渡被去掉）→ 抓到', () => {
    const frames: Frame[] = [
      ...Array.from({ length: 5 }, (_, i) => ({ t: 1000 + i * 16, top: 120 })),
      ...Array.from({ length: 10 }, (_, i) => ({ t: 1080 + i * 16, top: 48 })),
    ];
    const r = analyzeFrames(frames);
    expect(r.worst, '应报出超限帧').not.toBeNull();
    expect(Math.abs(r.worst!.step)).toBeCloseTo(72, 0);
    expect(r.between, '没有过渡帧').toBe(0);
  });

  test('反向验证：91ms 帧里一帧跳完 72px → 抓到（折算后上限约 50px）', () => {
    const frames: Frame[] = [
      { t: 1000, top: 120 },
      { t: 1016, top: 120 },
      { t: 1107, top: 48 },
      { t: 1123, top: 48 },
    ];
    const r = analyzeFrames(frames);
    expect(r.worst).not.toBeNull();
    expect(r.worst!.limit).toBeLessThan(65); // 72px 的跳变比 91ms 内平滑过渡能走的最大位移还大
  });

  test('反向验证：分两帧各 36px（仍然太突兀）在 16ms 间隔下 → 抓到', () => {
    const frames: Frame[] = [
      { t: 1000, top: 120 },
      { t: 1016, top: 120 },
      { t: 1032, top: 84 },
      { t: 1048, top: 48 },
      { t: 1064, top: 48 },
    ];
    expect(analyzeFrames(frames).worst).not.toBeNull();
  });
});
