// 已确认、暂未修的真问题登记处（main d957bdc 上自测得到）。规则：
// - 不放宽阈值、不加白名单；每条必须写清楚原因和建议；key = pages.spec.ts 里 check() 的状态名
// - 条目必须仍然出现：问题修好后用例会失败并提示「已知问题没有再出现」，到这里把条目删掉
// - devices 不写 = 三个机型都要出现；写了 = 只在这些机型登记（别的机型出现同类问题仍然算失败）
import type { KnownIssue } from '../helpers/layout-geometry';

const R = {
  LEGEND:
    '统计页「分类图例」每行是一个 button，行高 30px，实际点击区高 30 < 44（PM 点击区规则）。建议前端把行高 / 热区做到 ≥44，或把这些行改成非按钮。',
  BARS: '统计页日柱状图 28–31 根柱子，每根盒子宽 8–10px，点击区宽 ≈10 < 44（PM 点击区规则）。柱子密度决定了做不到每根 ≥44 宽：需要 PM / 设计决定豁免方式（例如改成拖选，或前后一天按钮），决定前先登记在案。',
  ERRBAR: '错误条「知道了」按钮盒子 42×44，宽 < 44（实际点击区 43×45，仍差 1px）。前端把 min-width 提到 44 即可。',
  TOASTME:
    '「我的」页 toast 的 bottom 由 [data-toast-anchor]（版本行）推算；版本行在视口外（页面没滚到底）时 toast 贴着屏幕底部，压在 Dock 上，toast 本身可点击，拦截 Dock 点击，持续 2–5 秒（有新版本的 toast 是粘性的，直到点「刷新」）。',
  HERO: '同上：合计金额超出视口。',
  AMT: '记一笔金额 12 位字符走 .m 号（2.5rem），390 宽下 ¥1,235,667.39 超出输出框 21px（SE / 15PM 不超）。',
  ORPHAN:
    '统计页「今日」小标题在 375 宽（SE）、极端金额下折行，末行只剩「天」一个字（单字折行）。建议前端给这一行 nowrap 或缩字距。',
};

export const KNOWN: Record<string, KnownIssue[]> = {
  '其他·有新版本 toast·我的': [
    {
      kind: 'toast-covers',
      match: '^toast 盖住了 \\d+ 个可点元素',
      reason: R.TOASTME,
      devices: ['iphone14-webkit', 'iphonese-webkit'],
    },
  ],
  '我的·分享被拒重试': [{ kind: 'toast-covers', match: '^toast 盖住了 \\d+ 个可点元素', reason: R.TOASTME }],
  '我的·导出后 toast': [
    {
      kind: 'toast-covers',
      match: '^toast 盖住了 \\d+ 个可点元素',
      reason: R.TOASTME,
      devices: ['iphone14-webkit', 'iphonese-webkit'],
    },
  ],
  '我的·恢复失败错误条': [{ kind: 'hit-area', match: '「知道了」', reason: R.ERRBAR }],
  '我的·恢复成功 toast': [
    {
      kind: 'toast-covers',
      match: '^toast 盖住了 \\d+ 个可点元素',
      reason: R.TOASTME,
      devices: ['iphone14-webkit', 'iphonese-webkit'],
    },
  ],
  '我的·版本号复制 toast': [
    { kind: 'toast-covers', match: '^toast 盖住了 \\d+ 个可点元素', reason: R.TOASTME, devices: ['iphone14-webkit'] },
  ],
  '明细·删除失败错误条': [{ kind: 'hit-area', match: '「知道了」', reason: R.ERRBAR }],
  '明细·极端大金额': [
    { kind: 'out-of-viewport', match: 'sum-expense', reason: R.HERO, devices: ['iphone14-webkit', 'iphonese-webkit'] },
    { kind: 'overflow', match: 'sum-(expense|income)', reason: R.HERO },
  ],
  '统计·上个月': [
    { kind: 'hit-area', match: 'button\\.col', reason: R.BARS },
    { kind: 'hit-area', match: 'button「[^」]*\\d%」', reason: R.LEGEND },
  ],
  '统计·收入': [
    { kind: 'hit-area', match: 'button\\.col', reason: R.BARS },
    { kind: 'hit-area', match: 'button「[^」]*\\d%」', reason: R.LEGEND },
  ],
  '统计·数据不足7天': [
    { kind: 'hit-area', match: 'button\\.col', reason: R.BARS },
    { kind: 'hit-area', match: 'button「[^」]*\\d%」', reason: R.LEGEND },
  ],
  '统计·有数据·滚到底': [{ kind: 'hit-area', match: 'button\\.col', reason: R.BARS }],
  '统计·有数据·顶部': [
    { kind: 'hit-area', match: 'button\\.col', reason: R.BARS },
    { kind: 'hit-area', match: 'button「[^」]*\\d%」', reason: R.LEGEND },
  ],
  '统计·极端大金额': [
    { kind: 'hit-area', match: 'button\\.col', reason: R.BARS },
    { kind: 'hit-area', match: 'button「[^」]*\\d%」', reason: R.LEGEND },
    { kind: 'orphan-char', match: 'span\\.dt', reason: R.ORPHAN, devices: ['iphonese-webkit'] },
  ],
  '记一笔·长算式': [
    { kind: 'overflow', match: 'output\\[data-testid=amount\\]', reason: R.AMT, devices: ['iphone14-webkit'] },
  ],
};
