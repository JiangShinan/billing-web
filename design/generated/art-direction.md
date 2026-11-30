# 生图美术指导 v0.2（A 纸本手账）

> 作者：设计 ｜ 2026-11-30（UTC+8）｜ 适用：MiniMax 开发期生成静态素材，最终由设计拍板

## 顶尖设计师会怎么做
1. 生图只做氛围，不承载信息：金额、分类、按钮全部由代码绘制。
2. **画面里不出现任何文字**。AI 写汉字几乎都会出错，标题一律用 JZ Serif 由代码叠加。
3. 一屏只有一个视觉焦点，插画不能抢金额和“记”按钮。
4. 色板锁死：米白 #F6F1E4、墨 #1E1B16 / #5C5547、朱红 #B3261E。**空状态插画 S1/S2 不再放朱红印，代码也不补画**——每屏已经有朱红的“记”按钮，规范也写了“空状态不再额外用朱红”。**“朱红面积 < 5%”只用于画面上没有其他朱红元素的情况**（启动屏 S3）。
5. 能用 CSS/SVG 画的就不用位图，例如格线、细纸纹，这样体积为 0 也不会糊。
6. 插画裁到内容边界，四周留约 8% 边距，避免被 `object-fit` 误裁主体。
7. 迭代 1 不做深色。本期不按深色反相验收，也不为深色另出一套图。
8. 先出样品、对照真机截图评审，通过后再批量做。

## 统一提示词骨架
正向：`traditional Chinese ink line drawing, sumi-e brush strokes, hand-drawn journal illustration, monochrome ink #1E1B16 on warm off-white paper #F6F1E4, minimal, lots of negative space, flat, no shading gradients, no text, no letters, no characters, no watermark, no seal, no stamp`
负向：`text, Chinese characters, letters, signature, watermark, vermilion seal, red stamp, 3D, glossy, photorealistic, drop shadow, gradient background, cartoon mascot, neon, busy composition`

（已从正向骨架中删除 vermilion seal / 朱红印这一句。）

## 第一批样品（先做这 3 张）
| # | 用途 | 画面内容 | 规格 |
|---|---|---|---|
| S1 | 流水空状态插画 | 一本摊开的空白手账、一支毛笔斜放在上面，纯墨线稿。**不要朱红印，代码也不再叠加印章字** | 透明底 WebP，裁到内容边界、四周留约 8% 边距；导出 **480×480**，显示 **160×160pt**，≤40KB |
| S2 | 统计/预算空状态插画 | 一把算盘的墨线稿，同 S1 的笔触和线宽。**不要朱红印。铜钱不再补生成** | 同 S1 |
| S3 | 启动屏背景 | 米白纸面，四周极淡的宣纸纤维，中间大片留白（印章和“记账”二字由代码居中叠加） | 用 **944×2048** 的原图，页面里 `object-fit: cover`。导出 **PNG ≤ 60 KB**（N5）。超过 60 KB 时先用 **pngquant** 压；还超就缩到 **472×1024** |

## 暂不生图
- 纸纹底：建议用 SVG `feTurbulence` 噪点，透明度 3–4%，体积几乎为 0，也能无缝平铺。位图纸纹放大会糊，平铺还容易露接缝。
- App 图标：保留现有朱红方印“记”（矢量），AI 出的字不可靠。
- 分类印章：保持字体渲染。
- 铜钱变体：不再补生成。

## 评审标准（样品通过条件）
- 放进 390×844 截图里，看对比的是空状态页和启动页：不抢主任务，笔触与宋体标题协调。
- 画面里没有任何文字或伪文字；S1/S2 没有朱红印；S3 若出现朱红，面积小于 5%。放大 3 倍边缘不脏。
- 体积和尺寸达标。迭代 1 不做深色，本期不按反相验收。

## 文件约定（存放位置）
- **定稿图是产品资源**，放在 `app/src/assets/art/`（例如 `empty-ledger-v1.webp`；启动屏 PNG 若用固定 URL 引用则放 `app/public/`），**由前端在接入时提交**。设计不直接改 app 目录。
- **`design/generated/` 只放原图和预览图，不进 git**。原图在 `design/generated/raw/`，预览放在 `design/generated/` 下；`.gitignore` 已忽略该目录里的位图。
- 提示词：`design/generated/prompts/S1.txt` 等（每次生成都记录 seed 和参数）。
- 没经设计拍板的素材，不能放进 `app/src/assets/art/`。
