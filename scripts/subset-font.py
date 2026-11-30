"""把 Noto Serif CJK SC Bold（SIL OFL 1.1）子集化为 public/fonts/jz-serif.woff2。
iOS 上 Songti SC 是“可下载字体”而非系统自带，不能指望 font-family 直接命中，所以用小子集网络字体。"""
import pathlib, sys
from fontTools import subset
from fontTools.ttLib import TTCollection

root = pathlib.Path(__file__).resolve().parent.parent
src = '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc'
chars = ''.join(l for l in (root / 'scripts/serif-chars.txt').read_text('utf8').splitlines() if not l.startswith('#'))
chars = ''.join(sorted(set(chars) - {' ', '\n'}))
coll = TTCollection(src)
font = next(f for f in coll.fonts if 'SC' in f['name'].getDebugName(1))
opts = subset.Options()
opts.flavor = 'woff2'
opts.layout_features = ['kern', 'tnum', 'lnum', 'palt']
opts.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]  # 保留版权与 OFL 许可信息
opts.notdef_outline = True
s = subset.Subsetter(opts)
s.populate(text=chars)
s.subset(font)
out = root / 'public/fonts/jz-serif.woff2'
font.flavor = 'woff2'
font.save(out)
print(f'{len(chars)} chars → {out} {out.stat().st_size/1024:.1f} KB')
