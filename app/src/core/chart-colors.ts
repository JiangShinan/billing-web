// 图表系列色的 JS 副本：环形图要在 JS 里算古籍淡彩（向纸色混），CSS 变量拿不到 hex。
// 必须与 styles/tokens.css 的 --c-1…--c-8、--paper-hi 保持一致（chart-colors.test.ts 会核对）。
export const CHART_HEX = ['#b3261e', '#1e1b16', '#8c5a2b', '#3e6a7a', '#8f6a14', '#5e7d57', '#8a8273'] as const;
export const OTHER_HEX = '#c9bfa8';
export const PAPER_HI = '#fbf8ee';

/** 纹理（色觉辅助）：每个系列一种，图例色块与扇区一致 */
export const TEXTURES = ['solid', 'diag', 'dots', 'hline', 'cross', 'vline', 'anti'] as const;
export type Texture = (typeof TEXTURES)[number] | 'grain';
