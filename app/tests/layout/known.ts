// 已确认、暂未修的真问题登记处（main d957bdc 上自测得到）。规则：
// - 不放宽阈值、不加白名单；每条必须写清楚原因和建议；key = pages.spec.ts 里 check() 的状态名
// - 条目必须仍然出现：问题修好后用例会失败并提示「已知问题没有再出现」，到这里把条目删掉
// - devices 不写 = 三个机型都要出现；写了 = 只在这些机型登记（别的机型出现同类问题仍然算失败）
import type { KnownIssue } from '../helpers/layout-geometry';

const R = {
  BARS: '指针选日由整块柱图按横坐标吸附，柱间点击选最近一天，柱图可点高度三机型连续 120px；单根 button.col 宽 6–10px，供键盘和读屏逐日选择，几何检查按单根按钮判断，因此保留登记。',
};

export const KNOWN: Record<string, KnownIssue[]> = {
  '统计·上个月': [{ kind: 'hit-area', match: 'button\\.col', reason: R.BARS }],
  '统计·收入': [{ kind: 'hit-area', match: 'button\\.col', reason: R.BARS }],
  '统计·数据不足7天': [{ kind: 'hit-area', match: 'button\\.col', reason: R.BARS }],
  '统计·有数据·滚到底': [{ kind: 'hit-area', match: 'button\\.col', reason: R.BARS }],
  '其他·更新提示条·统计': [{ kind: 'hit-area', match: 'button\\.col', reason: R.BARS }],
  '统计·有数据·顶部': [{ kind: 'hit-area', match: 'button\\.col', reason: R.BARS }],
  '统计·极端大金额': [{ kind: 'hit-area', match: 'button\\.col', reason: R.BARS }],
};
