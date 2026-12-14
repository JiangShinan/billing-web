// 已确认、暂未修的真问题登记处（main d957bdc 上自测得到）。规则：
// - 不放宽阈值、不加白名单；每条必须写清楚原因和建议；key = pages.spec.ts 里 check() 的状态名
// - 条目必须仍然出现：问题修好后用例会失败并提示「已知问题没有再出现」，到这里把条目删掉
// - devices 不写 = 三个机型都要出现；写了 = 只在这些机型登记（别的机型出现同类问题仍然算失败）
import type { KnownIssue } from '../helpers/layout-geometry';

const R = {
  BARS: '统计页日柱状图 28–31 根柱子，每根盒子宽 8–10px，点击区宽 ≈10 < 44（PM 点击区规则）。柱子密度决定了做不到每根 ≥44 宽。PM 已拍板：先在此豁免；计划在 v1.0「切换月份」里改成点击就近吸附。',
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
