import subprocess,random,json
from PIL import Image,ImageFilter,ImageOps
import numpy as np
F=[l for l in open('formul.txt').read().split('\n') if l]
P=r'\documentclass{article}\usepackage[paperwidth=300pt,paperheight=120pt,margin=8pt]{geometry}\usepackage{amsmath,amssymb,bm}\pagestyle{empty}\begin{document}'
open('dogru.tex','w').write(P+'\n'.join(r'\[%s\]\newpage'%f for f in F)+r'\end{document}')
subprocess.run(['pdflatex','-interaction=batchmode','dogru.tex'],stdout=subprocess.DEVNULL)
subprocess.run(['pdftoppm','-r','200','-gray','-png','dogru.pdf','set/s'])
import glob; rng=np.random.default_rng(1)
for i,f in enumerate(sorted(glob.glob('set/s-*.png'))):
    im=Image.open(f).convert('L'); im.crop(ImageOps.invert(im).getbbox()).save(f'set/temiz-{i:02d}.png')
    # tarama: hafif eğiklik, bulanıklık, gri zemin, gürültü, JPEG
    t=im.rotate(rng.uniform(-1,1),expand=False,fillcolor=255,resample=Image.BICUBIC).filter(ImageFilter.GaussianBlur(0.9))
    a=np.asarray(t).astype(float)*0.82+30+rng.normal(0,9,(t.height,t.width)); t=Image.fromarray(a.clip(0,255).astype('uint8'))
    box=ImageOps.invert(im).getbbox(); m=10; t=t.crop((max(0,box[0]-m),max(0,box[1]-m),box[2]+m,box[3]+m)); t.save('t.jpg',quality=45); Image.open('t.jpg').save(f'set/tarama-{i:02d}.png')
print(len(F),'formül')
