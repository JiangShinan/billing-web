"""把 Noto Serif CJK SC Bold（SIL OFL 1.1）子集化为 public/fonts/jz-serif.woff2。
iOS 上 Songti SC 是“可下载字体”而非系统自带，不能指望 font-family 直接命中，所以用小子集网络字体。

源字体没有 tnum 特性，CSS font-variant-numeric: tabular-nums 不会改字宽。
子集完成后把 0–9 的前进宽度统一为 596（源字体里最宽的数字“9”），并把字形水平居中。
"""
import pathlib
import sys

from fontTools import subset
from fontTools.misc.transform import Transform
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTCollection, TTFont

root = pathlib.Path(__file__).resolve().parent.parent
src = '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc'
TABULAR_WIDTH = 596  # 源字体数字 0–9 中最宽（“9”）
MAX_BYTES = int(21.5 * 1024)  # v1.3：Jason 同意在 20 KB 基础上放宽 1–2 KB
DIGITS = '0123456789'


def unify_digit_widths(font, width=TABULAR_WIDTH):
    """把 0–9 的 hmtx 前进宽度统一，并平移 CFF 轮廓使字形水平居中。"""
    cmap = font.getBestCmap()
    glyph_set = font.getGlyphSet()
    top = font['CFF '].cff.topDictIndex[0]
    for ch in DIGITS:
        name = cmap[ord(ch)]
        glyph = glyph_set[name]
        bounds = BoundsPen(glyph_set)
        glyph.draw(bounds)
        if not bounds.bounds:
            raise SystemExit(f'glyph {ch!r} ({name}) has no outline bounds')
        x_min, _y_min, x_max, _y_max = bounds.bounds
        new_lsb = round((width - (x_max - x_min)) / 2)
        dx = new_lsb - x_min
        old = top.CharStrings[name]
        pen = T2CharStringPen(width, glyph_set)
        glyph.draw(TransformPen(pen, Transform(1, 0, 0, 1, dx, 0)))
        top.CharStrings[name] = pen.getCharString(private=old.private, globalSubrs=old.globalSubrs)
        font['hmtx'][name] = (width, new_lsb)
    _update_hhea(font)


def _update_hhea(font):
    glyph_set = font.getGlyphSet()
    hmtx = font['hmtx']
    widths, lsbs, rsbs, extents = [], [], [], []
    for name in font.getGlyphOrder():
        advance, _lsb = hmtx[name]
        widths.append(advance)
        bounds = BoundsPen(glyph_set)
        try:
            glyph_set[name].draw(bounds)
        except Exception:
            continue
        if not bounds.bounds:
            continue
        x_min, _y_min, x_max, _y_max = bounds.bounds
        lsbs.append(round(x_min))
        rsbs.append(round(advance - x_max))
        extents.append(round(x_max))
    hhea = font['hhea']
    hhea.advanceWidthMax = max(widths)
    if lsbs:
        hhea.minLeftSideBearing = min(lsbs)
        hhea.minRightSideBearing = min(rsbs)
        hhea.xMaxExtent = max(extents)


def verify(path: pathlib.Path) -> None:
    font = TTFont(path)
    cmap = font.getBestCmap()
    hmtx = font['hmtx']
    widths = {}
    for ch in DIGITS:
        name = cmap[ord(ch)]
        advance, lsb = hmtx[name]
        widths[ch] = advance
        print(f'  {ch}  advance={advance}  lsb={lsb}')
    if set(widths.values()) != {TABULAR_WIDTH}:
        raise SystemExit(f'0–9 advance widths not unified: {widths}')
    size = path.stat().st_size
    print(f'verify ok: 0–9 advance = {TABULAR_WIDTH}; {path} {size / 1024:.1f} KB')
    if size > MAX_BYTES:
        raise SystemExit(f'font {size / 1024:.1f} KB exceeds 21.5 KB cap')


def main() -> None:
    chars = ''.join(l for l in (root / 'scripts/serif-chars.txt').read_text('utf8').splitlines() if not l.startswith('#'))
    chars = ''.join(sorted(set(chars) - {' ', '\n'}))
    coll = TTCollection(src)
    font = next(f for f in coll.fonts if 'SC' in f['name'].getDebugName(1))
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.hinting = False  # N6：关掉 CFF hinting，28 个补字才能装进 20 KB；iOS/macOS 本来就不用 CFF hint
    opts.layout_features = ['kern', 'tnum', 'lnum', 'palt']
    opts.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]  # 保留版权与 OFL 许可信息
    opts.notdef_outline = True
    opts.drop_tables += ['vhea', 'vmtx', 'VORG']  # v1.3：只做横排，竖排度量用不到，省约 200 B
    s = subset.Subsetter(opts)
    s.populate(text=chars)
    s.subset(font)
    unify_digit_widths(font)
    out = root / 'public/fonts/jz-serif.woff2'
    font.flavor = 'woff2'
    font.save(out)
    print(f'{len(chars)} chars → {out} {out.stat().st_size / 1024:.1f} KB')
    verify(out)


if __name__ == '__main__':
    try:
        main()
    except SystemExit:
        raise
    except Exception as e:
        print(f'subset-font failed: {e}', file=sys.stderr)
        raise
