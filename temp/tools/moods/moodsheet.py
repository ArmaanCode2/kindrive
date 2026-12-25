# python moodsheet.py out.jpg cols cellw file|label ...
import sys
from PIL import Image, ImageDraw, ImageFont
out,cols,cw,*f=sys.argv[1:]; cols=int(cols); cw=int(cw); ch=cw*9//16; cap=22
rows=(len(f)+cols-1)//cols; s=Image.new('RGB',(cw*cols,(ch+cap)*rows),(17,17,17)); d=ImageDraw.Draw(s); font=ImageFont.truetype('arial.ttf',15)
for i,x in enumerate(f):
    path,_,label=x.partition('|'); px=(i%cols)*cw; py=(i//cols)*(ch+cap)
    if path: s.paste(Image.open(path).convert('RGB').resize((cw,ch),Image.LANCZOS),(px,py+cap))
    d.text((px+6,py+2),label,fill=(235,235,235),font=font)
s.save(out,quality=88)
