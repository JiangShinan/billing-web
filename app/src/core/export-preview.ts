/** 全屏导出页（design-system §3A.8 第 3 步，高保真 5f / 5g）用到的纯函数 */
import { dayKey } from './time';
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

// ---- 导出页 5a–5c（§3A.8：迭代 1 只保留「全部导出」，不做按月 / 按范围）----
export const EXPORT_ALL = '全部导出';
export const extLabel = (ext: ExportExt) => (ext === 'json' ? 'JSON' : 'CSV');
const ymd = (ms: number) => dayKey(ms).split('-').map(Number) as [number, number, number];
/** 时间跨度：同年「2026年6月1日 – 11月30日」，跨年两头都写年份，同一天只写一天 */
export function spanText(first: number, last: number): string {
  const [y1, m1, d1] = ymd(first);
  const [y2, m2, d2] = ymd(last);
  const a = `${y1}年${m1}月${d1}日`;
  if (y1 === y2 && m1 === m2 && d1 === d2) return a;
  return `${a} – ${y1 === y2 ? '' : `${y2}年`}${m2}月${d2}日`;
}
/** 5b：「正在生成 CSV」「已处理 750 / 1,248 条」 */
export const generatingText = (ext: ExportExt) => `正在生成 ${extLabel(ext)}`;
export const progressText = (done: number, total: number) => `已处理 ${groupInt(done)} / ${groupInt(total)} 条`;
/** 进度在 300ms 内完成就不显示（v1.1 §3A.3） */
export const PROGRESS_DELAY_MS = 300;
export const GENERATE_FAILED = '导出失败：读取数据出错，请重试';
