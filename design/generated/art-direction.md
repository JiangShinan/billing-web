# 生图美术指导 v0.1（A 纸本手账）

> 作者：设计 ｜ 2026-11-30（UTC+8）｜ 适用：MiniMax 开发期生成静态素材，最终由设计拍板

## 顶尖设计师会怎么做
1. 生图只做氛围，不承载信息：金额、分类、按钮全部由代码绘制。
2. **画面里不出现任何文字**。AI 写汉字几乎都会出错，印章字和标题一律用 JZ Serif 叠加。
3. 一屏只有一个视觉焦点，插画不能抢金额和“记”按钮。
4. 色板锁死：米白 #F6F1E4、墨 #1E1B16 / #5C5547、朱红 #B3261E，朱红面积小于 5%。
5. 能用 CSS/SVG 画的就不用位图，例如格线、细纸纹，这样体积为 0 也不会糊。
6. 深色模式要能复用：插画用透明底的墨线稿，深色下反相或换墨色。
7. 先出样品、对照真机截图评审，通过后再批量做。

## 统一提示词骨架
正向：`traditional Chinese ink line drawing, sumi-e brush strokes, hand-drawn journal illustration, monochrome ink #1E1B16 on warm off-white paper #F6F1E4, minimal, lots of negative space, single small vermilion #B3261E accent, flat, no shading gradients, no text, no letters, no characters, no watermark`
负向：`text, Chinese characters, letters, signature, watermark, 3D, glossy, photorealistic, drop shadow, gradient background, cartoon mascot, neon, busy composition`

## 第一批样品（先做这 3 张）
| # | 用途 | 画面内容 | 规格 |
|---|---|---|---|
| S1 | 流水空状态插画 | 一本摊开的空白手账、一支毛笔斜放在上面，墨线稿，右下角留一枚空白朱红小方印（不写字，字由代码叠加） | 透明底 PNG→WebP，显示 160×160pt（出 480×480），≤40KB |
| S2 | 统计/预算空状态插画 | 一把算盘或一叠铜钱的墨线稿，同 S1 的笔触和线宽 | 同 S1 |
| S3 | 启动屏背景 | 米白纸面，四周极淡的宣纸纤维，中间大片留白（印章和“记账”二字由代码居中叠加） | 1290×2796 出图，压成 WebP ≤60KB；不行就退回纯色加 SVG 纸纹 |

## 暂不生图
- 纸纹底：建议用 SVG `feTurbulence` 噪点，透明度 3–4%，体积几乎为 0，也能无缝平铺。位图纸纹放大会糊，平铺还容易露接缝。
- App 图标：保留现有朱红方印“记”（矢量），AI 出的字不可靠。
- 分类印章：保持字体渲染。

## 评审标准（样品通过条件）
- 放进 390×844 截图里，看对比的是空状态页和启动页：不抢主任务，笔触与宋体标题协调。
- 画面里没有任何文字或伪文字；朱红面积小于 5%；放大 3 倍边缘不脏。
- 体积达标；深色模式下反相后仍然可读。

## 文件约定
- 提示词：`design/generated/prompts/S1.txt` 等（每次生成都记录 seed 和参数）。
- 原图：`design/generated/raw/`，不入库（请加进 .gitignore）。
- 入库的压缩版：`app/public/art/*.webp`，由前端放入，首屏以外懒加载。
