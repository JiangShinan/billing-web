# MiniMax 生图样品记录（第一批 S1–S3）

> 作者：前端 ｜ 2026-11-30（Asia/Shanghai）｜ 用途：给设计评审，尚未接入界面、未批量
> 依据：`design/generated/art-direction.md` v0.1、`design/design-system.md` v1.1

## 修订（2026-11-30 12:05，Asia/Shanghai）

设计评审通过题材和线条后，只做本地后处理，没有再次调用 MiniMax。定稿位置按 789343f（设计规范 v1.2.5）：

| 素材 | 定稿路径 | 尺寸 | 体积 | 内容占画布 | 朱红（ΔE<10 vs #B3261E，不透明像素） |
|---|---|---|---|---|---|
| S1 | `app/src/assets/art/s1-ledger-empty.webp` | 480×480 RGBA | 33.85 KB | 墨线像素 9.5%；内容包围盒 84.2%×62.9%（长边外侧边距约 8%） | 0%（最近像素 ΔE ≈ 54） |
| S2 | `app/src/assets/art/s2-abacus-empty.webp` | 480×480 RGBA | 58.73 KB | 墨线像素 13.6%；内容包围盒 60.2%×84.0%（长边外侧边距约 8%） | 0%（最近像素 ΔE ≈ 59） |
| S3 | `app/public/splash/s3-splash-paper-v1.png` | 472×1024 调色板 PNG | 46.60 KB | 铺满纸面，显示时 `object-fit: cover` | 0% |

后处理要点：

1. 去掉 S1、S2 插画里的方印，原位置用邻域纸色填平后重新抠底，无杂色、无残边。空状态不再补画方印。
2. 按内容包围盒裁切，长边两侧各留约 8% 边距，再输出 480×480。S1 把偏淡的毛笔线条往 `--ink-2 #5C5547` 拉了一点。
3. S3 按 N5 交 PNG。原图 944×2048 用 pngquant 压不进 60 KB，按约定缩到 472×1024 后再压（quality 68–92），46.60 KB。文件名带 `v1`，避免以后换图被 SW 旧缓存卡住。
4. `d08d0c5` 放在 `design/generated/` 下的 3 个 WebP 和 1 个 AVIF 已从仓库删除。`design/generated/raw/` 里的原图和 390×844 浅色预览不入库。
5. 尚未接入页面，代码里没有 import，也没有改 `index.html`。

浅色预览（不入库）：

- `design/generated/raw/preview-s1-light.png`
- `design/generated/raw/preview-s2-light.png`
- `design/generated/raw/preview-s3-light.png`

S2 体积 58.73 KB，低于 60 KB 上限，但高于美术指导建议的 40 KB（线密度较高，有损压到 40 KB 会发糊，故保持现状）。

下面是首次生成时的提示词、候选和选择记录，路径以本节为准。

## 调用参数

| 项 | 值 |
|---|---|
| 模型 | `image-01`（历史模型，¥0.025/张；未用 H3，因为 H3 不支持透明底，且单张更贵） |
| 端点 | `POST https://api.minimax.cn/v1/image_generation`（国内端一次通过，未改国际端） |
| `prompt_optimizer` | `false`（避免自动扩写带出文字） |
| `aigc_watermark` | `false` |
| `response_format` | `base64` |
| 随机种子 | 未指定；接口未返回每张图的 seed |
| 负向词字段 | `image-01` 无独立 `negative_prompt`，负向约束写进正向提示词 |

**调用次数：4 次 HTTP 请求，共 10 张图。** 没有重试、没有追加调用。

设计给的负向词骨架（写入提示词）：`text, Chinese characters, letters, signature, watermark, 3D, glossy, photorealistic, drop shadow, gradient background, cartoon mascot, neon, busy composition`

## 统一正向骨架

```
traditional Chinese ink line drawing, sumi-e brush strokes, hand-drawn journal illustration, monochrome ink color #1E1B16 on a warm off-white paper background #F6F1E4, minimal composition, lots of negative space, flat graphic style, no shading, no gradients, no photorealism, no 3D, no drop shadow, no watermark, absolutely no text, no letters, no numbers, no Chinese characters, no calligraphy, no typography, no signatures
```

## 本地后处理（三张通用）

MiniMax 文生图不支持透明底，原图都是 JPEG 米白底。插画（S1/S2）在本地按与纸色的色距抠 alpha，清掉边缘噪点和印章里的伪文字，再做成空白朱红方印（`#B3261E`），方便代码用 JZ Serif 叠加印章字。启动屏（S3）保持不透明纸面，并把画面中心稍微校到 `--paper #F6F1E4`。

原图、清洗过程图和 390×844 预览都在 `design/generated/raw/`，已被 gitignore（png/jpg 不入库）。入库的只有压缩后的 WebP/AVIF 和本文件。

---

## S1 流水空状态

- **用途**：明细空状态插画，显示约 160×160pt，出图 480×480
- **请求**：`width=1024, height=1024, n=3`，request id `075c22ada22b0ba48fdca8b4961d6e61`
- **最终提示词**（骨架 + 下列主题）：

```
Subject: a blank handmade account book opened flat in the center, two completely empty pages with no writing and no printed lines of text, a traditional Chinese calligraphy brush (maobi) with a dark bamboo handle and a wolf-hair tip lying diagonally across the right page, and one tiny blank vermilion #B3261E square seal stamp in the lower-right corner, a plain empty red square with no character inside. Single small vermilion accent only on that seal. Clean thin ink outlines, consistent line weight.
```

### 候选

| 文件 | 选择 | 理由 |
|---|---|---|
| `raw/s1-c1.jpg` | **入选** | 构图最干净：摊开的空白手账、毛笔斜放、留白充足，线宽细，和宋体标题能放在一起。页面上没有字。 |
| `raw/s1-c2.jpg` | 淘汰 | 左页有朱红草书/伪文字，违反「画面里不能有任何文字」。 |
| `raw/s1-c3.jpg` | 淘汰 | 出现三枚印章，右印有字；笔触偏密，不像同一套线稿。 |

### 入选成果

- 入库：`design/generated/s1-ledger-empty.webp`（480×480，RGBA，26.2KB，无损）
- 原图处理后的 PNG（不入库）：`raw/s1-c1-cleaned.png`、`raw/s1-ledger-empty.png`
- **后处理**：原印里有伪文字，已换成空白朱红方印；抠透明底；去掉原图左缘一条 JPEG 脏线。
- **自查**：目视无文字、无伪文字。朱红面积约 **0.08%**（相对画布）/ **2.2%**（相对可见像素），小于 5%。体积低于 40KB 建议值和 60KB 上限。深色模式把墨线反成浅墨后仍然可读（见预览）。

---

## S2 统计 / 预算空状态

- **用途**：统计或预算空状态插画，规格同 S1
- **请求 1（算盘）**：`width=1024, height=1024, n=2`，request id `075c22c54b8bb24031ae26643addd576`
- **请求 2（铜钱）**：`width=1024, height=1024, n=2`，request id `075c22de733443bf2b77453813895be1`

**算盘提示词：**

```
Subject: a traditional Chinese wooden abacus (suanpan) seen from above, plain round beads on rods, unmarked frame, no numerals, no letters, no characters on the beads or the frame. One tiny blank vermilion #B3261E square seal in the lower-right corner with no character inside. Single small vermilion accent only on that seal. Clean thin ink outlines, consistent line weight.
```

**铜钱提示词：**

```
Subject: a small neat stack of ancient Chinese copper coins with square holes in the center, plain rims, the coins have no inscriptions and no characters, no letters, no numbers. One tiny blank vermilion #B3261E square seal in the lower-right corner with no character inside. Single small vermilion accent only on that seal. Clean thin ink outlines, consistent line weight.
```

### 候选

| 文件 | 选择 | 理由 |
|---|---|---|
| `raw/s2a-c1.jpg` | **入选** | 俯视算盘，细线、留白和 S1 是一套；珠子和框上没有数字。 |
| `raw/s2a-c2.jpg` | 淘汰（备选） | 轴侧、有体积和排线阴影，偏三维，和「平涂墨线稿」不一致。 |
| `raw/s2b-c1.jpg` | 淘汰 | 钱面四周有铭文/伪文字。 |
| `raw/s2b-c2.jpg` | 淘汰 | 钱面较干净，但左下有落款，印章里也有字。 |

### 入选成果

- 入库：`design/generated/s2-abacus-empty.webp`（480×480，RGBA，38.4KB，质量 85）
- 原图处理后的 PNG（不入库）：`raw/s2a-c1-cleaned.png`、`raw/s2-abacus-empty.png`
- **后处理**：原印是带字的长印，已换成空白朱红方印；抠透明底。
- **自查**：目视无文字。朱红面积约 **0.34%**（画布）/ **3.0%**（可见像素），小于 5%。体积低于 40KB 建议值。深色反相后线稿仍清楚。

---

## S3 启动屏纸面背景

- **用途**：启动屏背景，中间留给代码叠加方印和「记账」
- **请求**：`width=944, height=2048`（接近 390:844；`image-01` 最长边上限 2048，未能出到美术指导写的 1290×2796），`n=3`，request id `075c22f41946955a85d3a3bf0011ecac`
- **最终提示词**：

```
A full-frame sheet of traditional Chinese Xuan rice paper, warm off-white color #F6F1E4, very faint natural paper fibers and a slight deckle texture only near the four edges, the center is a vast empty clean paper field with no objects, no illustration, no book, no seal, no stamp, no text, no letters, no numbers, no Chinese characters, no calligraphy, no watermark, no logo, no typography. Even soft lighting, flat, not a photograph of a notebook, not a desk, just one sheet of paper filling the entire frame.
```

（S3 没有套用插画那条「朱红点缀」骨架，避免画面里出现印章。）

### 候选

| 文件 | 选择 | 理由 |
|---|---|---|
| `raw/s3-c1.jpg` | 备选 | 纸感均匀，但上沿污渍略抢，中间留白一般。 |
| `raw/s3-c2.jpg` | **入选** | 四边有很淡的宣纸纤维和暖色暗角，中心大片干净留白，最适合叠印章和标题。 |
| `raw/s3-c3.jpg` | 备选 | 渍点分散到中心区域，会和标题抢位置。 |

### 入选成果

- 入库：`design/generated/s3-splash-paper.webp`（944×2048，RGB，41.4KB）；`design/generated/s3-splash-paper.avif`（1.7KB，纹理还在）
- 校色后 PNG（不入库）：`raw/s3-splash-paper.png`
- **后处理**：按中心中位色平移到 `#F6F1E4`，四边暖色暗角保留。不抠透明底。
- **自查**：无文字、无印章、朱红面积 0%。体积低于 60KB。原图规格低于 1290×2796，如果启动屏要覆盖 3x 设备，需要设计确认是否够用，或以后再用别的模型出更大的图。

S1/S2 没有提交 AVIF：本机 `ffmpeg`/`libaom-av1` 会把透明通道丢掉，编出来是不透明的 `yuv444p`，不能用。

---

## 390×844 预览（给设计对照，不入库）

米白底 + 插画放在空状态大致位置，各一版浅色和深色。预览上的「流水 / 统计 / 记 / 记账」是界面文案示意，**不在插画素材里**。

| 文件 | 内容 |
|---|---|
| `raw/preview-s1-light.png`、`raw/preview-s1-dark.png` | 流水空状态（文案：「这个月还没有记录」） |
| `raw/preview-s2-light.png`、`raw/preview-s2-dark.png` | 统计空状态（文案：「11 月还没有支出」） |
| `raw/preview-s3-light.png`、`raw/preview-s3-dark.png` | 启动屏：纸面铺满，中央空白方印 + 「记账」（字由预览叠上，素材本身没有字） |
| `raw/preview-candidates.png` | 10 张原图候选对照 |

深色预览里的插画是把墨线换成 `--ink` 深色值、朱红换成 `--zhu` 深色值后的示意，便于看能否复用同一张透明线稿。启动屏深色预览是把纸面映射到深色纸 token 后的示意，不是单独生的图。

---

## 请设计拍板的问题

1. S1、S2 的空白方印位置和大小是否合适？要不要改成只留空位、由代码完全绘制印章？
2. 设计规范写「空状态不再额外用朱红」，但这批插画按美术指导带了小方印。空状态里要不要保留这枚印？
3. S2 用算盘（铜钱两张都有字，已淘汰）。要不要再补一批无铭文的铜钱？
4. S3 目前是 944×2048，能否接受？
5. 通过后需要批量的下一组（例如分类空状态、导入空状态）请给画面内容和提示词方向。
