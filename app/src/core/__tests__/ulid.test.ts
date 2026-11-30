import { describe, expect, it } from 'vitest';
import { ulid, ulidTime } from '../ulid';

describe('ulid', () => {
  it('26 位 Crockford Base32', () => expect(ulid()).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/));
  it('编码时间', () => expect(ulidTime(ulid(1764480000000))).toBe(1764480000000));
  it('同毫秒单调递增、不重复', () => {
    const ids = Array.from({ length: 1000 }, () => ulid(1764480000000));
    expect(new Set(ids).size).toBe(1000);
    expect([...ids].sort()).toEqual(ids);
  });
});
