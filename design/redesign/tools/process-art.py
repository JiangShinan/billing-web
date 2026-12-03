# 后处理：纸色底 -> 透明（按“墨色深度”生成 alpha），去朱红印、裁到内容边界。输出 WebP（RGBA，纯墨色 + alpha）
import numpy as np
from PIL import Image
import sys
INK = (0x1E, 0x1B, 0x16)
def process(src, dst, size=None, pad=0.08, gain=1.25, floor=0.10, strip_red=True, crop_box=None, ink=INK):
    im = Image.open(src).convert('RGB')
    if crop_box:  # 去掉角落的印章：比例框 (l,t,r,b)
        w,h = im.size; im = im.crop((int(crop_box[0]*w), int(crop_box[1]*h), int(crop_box[2]*w), int(crop_box[3]*h)))
    a = np.asarray(im).astype(np.float32)/255
    r,g,b = a[...,0],a[...,1],a[...,2]
    lum = 0.299*r+0.587*g+0.114*b
    paper = np.percentile(lum, 90)               # 纸面亮度
    alpha = np.clip((paper - lum)/paper*gain, 0, 1)
    alpha[alpha < floor] = 0                     # 去纸纤维噪点
    if strip_red:
        red = (r - (g+b)/2 > 0.18)
        alpha[red] = 0
    try:
        from scipy import ndimage
        lab,n = ndimage.label(alpha>0.15, structure=np.ones((3,3)))
        sizes = ndimage.sum(np.ones_like(alpha), lab, range(1,n+1))
        keep = np.zeros(n+1,bool); keep[1:] = sizes >= max(60, alpha.size*0.0004)
        alpha[~keep[lab]] = 0
    except ImportError:
        pass
    ys,xs = np.where(alpha > 0.25)
    y0,y1,x0,x1 = ys.min(), ys.max(), xs.min(), xs.max()
    alpha = alpha[y0:y1+1, x0:x1+1]
    h,w = alpha.shape
    side = int(max(h,w)*(1+2*pad)) if size else None
    cw, ch = (side, side) if size else (int(w*(1+2*pad)), int(h*(1+2*pad)))
    canvas = np.zeros((ch,cw),np.float32)
    oy, ox = (ch-h)//2, (cw-w)//2
    canvas[oy:oy+h, ox:ox+w] = alpha
    out = np.zeros((ch,cw,4),np.uint8); out[...,0],out[...,1],out[...,2] = ink
    out[...,3] = (canvas*255).astype(np.uint8)
    img = Image.fromarray(out,'RGBA')
    if size: img = img.resize((size,size), Image.LANCZOS)
    elif max(img.size) > 800: img.thumbnail((800,800), Image.LANCZOS)
    img.save(dst,'WEBP',quality=72,method=6)
    print(dst, img.size, round(__import__('os').path.getsize(dst)/1024,1),'KB')
D='assets/'; R='assets/raw/'
process(R+'ledger-c1.jpg', D+'empty-ledger.webp', size=480)
process(R+'stats-c2.jpg', D+'empty-stats.webp', size=480, crop_box=(0,0,0.9,0.92))
process(R+'budget-c2.jpg', D+'empty-budget.webp', size=480, crop_box=(0.1,0,1,0.9))
process(R+'wash-c1.jpg', D+'hero-wash.webp', crop_box=(0.04,0,1,0.9), pad=0.0, gain=1.6, floor=0.05, ink=(0xF6,0xF1,0xE4))  # 纸色墨痕，专用于墨底 hero
