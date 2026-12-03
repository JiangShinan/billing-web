import { describe, expect, it } from 'vitest';
import {
  EDGE_IGNORE,
  FULL_RATIO,
  REVEAL,
  actionWidth,
  follow,
  isEdgeStart,
  isFullSwipe,
  labelOpacity,
  release,
  shouldLock,
} from '../swipe';

describe('isEdgeStart / shouldLock', () => {
  it('左缘 20px 以内交给系统返回', () => {
    expect(isEdgeStart(0)).toBe(true);
    expect(isEdgeStart(EDGE_IGNORE - 0.1)).toBe(true);
    expect(isEdgeStart(EDGE_IGNORE)).toBe(false);
    expect(isEdgeStart(80)).toBe(false);
  });
  it('横向 ≥10 且 |dx| ≥ 1.5 |dy| 才锁定左滑；向右或纵向为主不锁定', () => {
    expect(shouldLock(-10, 0)).toBe(true);
    expect(shouldLock(-15, 10)).toBe(true); // 15 >= 15
    expect(shouldLock(-14, 10)).toBe(false);
    expect(shouldLock(-9, 0)).toBe(false);
    expect(shouldLock(20, 0)).toBe(false);
    expect(shouldLock(-40, 40)).toBe(false);
  });
});

describe('follow', () => {
  it('只向左，夹在 [-行宽, 0]', () => {
    expect(follow(20, 390)).toBe(0);
    expect(follow(-48, 390)).toBe(-48);
    expect(follow(-500, 390)).toBe(-390);
    expect(follow(0, 390)).toBe(0);
  });
});

describe('release', () => {
  const W = 390;
  it('滑过一半松手即删', () => {
    expect(release(-W * FULL_RATIO, 0, W)).toBe('delete');
    expect(release(-W, 0, W)).toBe('delete');
  });
  it('位移 ≥36 或向左速度 ≥0.3 停驻', () => {
    expect(release(-36, 0, W)).toBe('open');
    expect(release(-20, -0.3, W)).toBe('open');
    expect(release(-35, -0.29, W)).toBe('close');
    expect(release(-10, 0, W)).toBe('close');
    expect(release(0, -1, W)).toBe('open'); // 很快的轻扫
  });
});

describe('isFullSwipe / labelOpacity / actionWidth', () => {
  it('未过半：文字透明度随露出比例，键宽等于位移', () => {
    expect(isFullSwipe(-48, 390)).toBe(false);
    expect(labelOpacity(-48, 390)).toBeCloseTo(48 / REVEAL);
    expect(labelOpacity(-REVEAL, 390)).toBe(1);
    expect(actionWidth(-48, 390)).toBe(48);
  });
  it('过半：透明度 1，键宽跟行宽', () => {
    expect(isFullSwipe(-195, 390)).toBe(true);
    expect(labelOpacity(-200, 390)).toBe(1);
    expect(actionWidth(-200, 390)).toBe(390);
  });
});
