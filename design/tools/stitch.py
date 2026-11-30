import sys
from PIL import Image, ImageDraw, ImageFont
D='/workspace/jizhang/design/mockups/'
names={'A':'A 纸本手账','B':'B 终端极客','C':'C iOS 原生质感'}
titles=['首页 / 流水','记一笔','月统计','预算']
F='/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
FR='/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
for s in (sys.argv[1:] or 'ABC'):
    ims=[Image.open(f'{D}screens/{s}-{k}.png').convert('RGB') for k in ['home','add','stats','budget']]
    w,h=ims[0].size; g=60; top=200; pad=80
    W=pad*2+4*w+3*g; H=top+h+pad+40
    bg=(232,232,236); out=Image.new('RGB',(W,H),bg); d=ImageDraw.Draw(out)
    d.text((pad,40),f'样稿 {names[s]}',font=ImageFont.truetype(F,56,index=2),fill=(20,20,24))
    for i,im in enumerate(ims):
        x=pad+i*(w+g)
        d.text((x,top-56),titles[i],font=ImageFont.truetype(FR,34,index=2),fill=(70,70,78))
        m=Image.new('L',(w,h),0); ImageDraw.Draw(m).rounded_rectangle([0,0,w-1,h-1],radius=96,fill=255)
        d.rounded_rectangle([x-3,top-3,x+w+2,top+h+2],radius=99,outline=(170,170,178),width=3)
        out.paste(im,(x,top),m)
    out.save(f'{D}style-{s}.png',optimize=True); print(s,out.size)
