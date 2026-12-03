# 旧 vs 新 对比图：左旧（当前 main 构建，WebKit iPhone 14）右新（设计预览）
from PIL import Image, ImageDraw, ImageFont
import os
D = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
F = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 34, index=2) if os.path.exists('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc') else ImageFont.load_default()
def load(p): 
    im = Image.open(p).convert('RGB'); return im.resize((780, round(im.height * 780 / im.width)), Image.LANCZOS)
def pair(old, new, out, title):
    a, b = load(f'{D}/{old}'), load(f'{D}/{new}')
    H = max(a.height, b.height); pad = 48; top = 110
    s = Image.new('RGB', (780 * 2 + pad * 3, H + top + pad), (222, 214, 196))
    s.paste(a, (pad, top)); s.paste(b, (780 + pad * 2, top))
    d = ImageDraw.Draw(s)
    d.text((pad, 34), '旧（现 main）', font=F, fill=(92, 85, 71)); d.text((780 + pad * 2, 34), '新（设计方向）', font=F, fill=(30, 27, 22))
    d.text((s.width - pad - 34 * len(title), 34), title, font=F, fill=(92, 85, 71))
    s.thumbnail((1800, 1800)); s.save(f'{D}/{out}'); print(out, s.size)
pair('assets/old/ledger.png', '01-ledger.png', 'compare-ledger.png', '明细')
pair('assets/old/record.png', '02-record.png', 'compare-record.png', '记一笔')
pair('assets/old/stats-coming-soon.png', '03-stats.png', 'compare-stats.png', '统计')
pair('assets/old/ledger-empty.png', '04-empty-ledger.png', 'compare-empty.png', '空状态')
