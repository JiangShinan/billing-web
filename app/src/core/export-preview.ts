/** 全屏导出页（design-system §3A.8 第 3 步，高保真 5f / 5g）用到的纯函数 */
export type ExportExt = 'json' | 'csv';

/** 千分位整数：5000 → "5,000" */
export const groupInt = (n: number) => String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** UTF-8 字节数（与导出文件一致；CSV 含 BOM） */
export const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;

/** 体积：< 1 KB 用 B，< 1 MB 用 KB（1 位小数），否则 MB */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const formatLabel = (ext: ExportExt) => (ext === 'json' ? 'JSON · UTF-8' : 'CSV · UTF-8');
/** 读屏：「导出内容，共 5,000 条」 */
export const previewAria = (count: number) => `导出内容，共 ${groupInt(count)} 条`;
/** 5g：「已复制全部（5,000 条）」 */
export const copiedText = (count: number) => `已复制全部（${groupInt(count)} 条）`;
/** 复制失败（剪贴板不可用）时已经全选，让用户自己拷贝 */
export const SELECT_FALLBACK_TEXT = '已全选内容，请长按选择「拷贝」';
export const ENTRY_TEXT = '下载没反应？查看并复制内容';
export const SAFARI_HINT = '在 Safari 中打开本 App 可以直接下载文件';
