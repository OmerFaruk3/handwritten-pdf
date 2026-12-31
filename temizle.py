# tarama zemini: yerel arka planı böl, kontrastı aç
import glob
from PIL import Image,ImageFilter
import numpy as np
for k,o in (('tarama','temizlenmis'),):
    for f in sorted(glob.glob(f'set/{k}-*.png')):
        im=Image.open(f).convert('L'); a=np.asarray(im.filter(ImageFilter.MedianFilter(3))).astype(float)
        bg=np.percentile(a,75); ink=np.percentile(a,1); x=((a-ink)/(bg-ink)); x=((x-.12)/(.80-.12)).clip(0,1)*255
        Image.fromarray(x.astype('uint8')).save(f.replace(f'{k}-',f'{o}-'))
