"""生成 App 图标与 iOS 启动屏（米白纸 + 朱红方印“记”）。"""
import pathlib
from PIL import Image, ImageDraw, ImageFont
root = pathlib.Path(__file__).resolve().parent.parent / 'public'
PAPER, INK, ZHU = (246, 241, 228), (30, 27, 22), (179, 38, 30)
FONT = '/usr/share/fonts/opentype/noto/NotoSerifCJK-Black.ttc'
import os
if not os.path.exists(FONT): FONT = '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc'
SC = 2  # ttc 内 SC 的索引：JP, KR, SC, TC, HK

def seal(size, box_ratio, radius_ratio=.16):
    im = Image.new('RGB', (size, size), PAPER)
    d = ImageDraw.Draw(im)
    b = int(size * box_ratio); o = (size - b) // 2
    d.rounded_rectangle([o, o, o + b, o + b], radius=int(b * radius_ratio), fill=ZHU)
    f = ImageFont.truetype(FONT, int(b * .62), index=SC)
    d.text((size / 2, size / 2 + b * .02), '记', font=f, fill=PAPER, anchor='mm')
    return im

(root / 'icons').mkdir(exist_ok=True); (root / 'splash').mkdir(exist_ok=True)
for n, r in [(180, .74), (192, .74), (512, .74), (1024, .74)]:
    seal(n, r).save(root / f'icons/icon-{n}.png', optimize=True)
seal(512, .56).save(root / 'icons/maskable-512.png', optimize=True)  # 安全区 80% 内
seal(180, .74).save(root / 'apple-touch-icon.png', optimize=True)
seal(32, .9).save(root / 'favicon.png', optimize=True)

# iOS 启动屏（竖屏，物理像素）。(css宽, css高, dpr)
DEVICES = [(375, 667, 2), (414, 896, 2), (375, 812, 3), (414, 896, 3), (390, 844, 3), (428, 926, 3),
           (393, 852, 3), (430, 932, 3), (402, 874, 3), (440, 956, 3), (320, 568, 2)]
links = []
for w, h, r in DEVICES:
    W, H = w * r, h * r
    im = Image.new('RGB', (W, H), PAPER); d = ImageDraw.Draw(im)
    b = int(88 * r); x = (W - b) // 2; y = int(H * .40) - b // 2
    d.rounded_rectangle([x, y, x + b, y + b], radius=int(b * .16), fill=ZHU)
    d.text((W / 2, y + b / 2 + b * .02), '记', font=ImageFont.truetype(FONT, int(b * .62), index=SC), fill=PAPER, anchor='mm')
    d.text((W / 2, y + b + 28 * r), '记账', font=ImageFont.truetype(FONT, int(22 * r), index=SC), fill=INK, anchor='mt')
    name = f'splash/splash-{W}x{H}.png'
    im.save(root / name, optimize=True)
    links.append(f'<link rel="apple-touch-startup-image" href="/{name}" media="(device-width: {w}px) and (device-height: {h}px) and (-webkit-device-pixel-ratio: {r}) and (orientation: portrait)">')
(root.parent / 'scripts/splash-links.html').write_text('\n    '.join(links), 'utf8')
print('ok', len(links))
