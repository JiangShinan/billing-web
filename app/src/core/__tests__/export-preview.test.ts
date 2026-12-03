import { describe, expect, it } from 'vitest';
import { copiedText, formatBytes, formatLabel, groupInt, previewAria, utf8Bytes } from '../export-preview';

describe('全屏导出页文案（§3A.8 / 5f 5g）', () => {
  it('千分位', () => {
    expect([groupInt(5), groupInt(1248), groupInt(5000), groupInt(1234567)]).toEqual([
      '5',
      '1,248',
      '5,000',
      '1,234,567',
    ]);
  });
  it('读屏与 toast 文案按规范', () => {
    expect(previewAria(5000)).toBe('导出内容，共 5,000 条');
    expect(copiedText(5000)).toBe('已复制全部（5,000 条）');
    expect(formatLabel('csv')).toBe('CSV · UTF-8');
  });
  it('UTF-8 字节数（含 BOM、中文 3 字节）与体积格式', () => {
    expect(utf8Bytes('\uFEFFa餐')).toBe(3 + 1 + 3);
    expect([formatBytes(512), formatBytes(319_488), formatBytes(3 * 1024 * 1024)]).toEqual([
      '512 B',
      '312.0 KB',
      '3.0 MB',
    ]);
  });
});
