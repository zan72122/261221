# python3 tools/sheet.py out.png in1.png in2.png ... [--scale=0.5] [--cols=3]
import sys
from PIL import Image
args=[a for a in sys.argv[1:] if not a.startswith('--')]
opt={a.split('=')[0][2:]:a.split('=')[1] for a in sys.argv[1:] if a.startswith('--')}
sc=float(opt.get('scale',0.5)); cols=int(opt.get('cols',3))
ims=[Image.open(f).convert('RGB') for f in args[1:]]
w,h=ims[0].size; w2,h2=int(w*sc),int(h*sc)
rows=(len(ims)+cols-1)//cols
out=Image.new('RGB',(w2*cols,h2*rows))
for i,im in enumerate(ims): out.paste(im.resize((w2,h2),Image.LANCZOS),((i%cols)*w2,(i//cols)*h2))
out.save(args[0])
