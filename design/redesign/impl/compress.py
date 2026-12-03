# 自查截图压缩：256 色调色板（FASTOCTREE + 抖动关），文字边缘足够看清，体积约降到 1/3。用法：python3 compress.py <dir>
import sys, glob
from PIL import Image
for f in glob.glob(f"{sys.argv[1]}/*.png"):
    im = Image.open(f)
    if im.mode == "P":
        continue
    im.convert("RGB").quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(f, optimize=True)
