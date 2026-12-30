# Brilho dos refletores e gravação em WebP. uso: python finish.py ENTRADA.png SAIDA.webp LARGURA QUALIDADE; precisa de numpy e pillow.
import sys, numpy as np
from PIL import Image, ImageFilter
src,out,w,q=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4])
im=Image.open(src).convert('RGB'); a=np.asarray(im,np.float32)/255
hi=np.clip((a.max(2,keepdims=True)-.82)/.18,0,1)*a
g=Image.fromarray((np.clip(hi,0,1)*255).astype('uint8')); k=im.width/2560
b=sum(np.asarray(g.filter(ImageFilter.GaussianBlur(r*k)),np.float32)/255*m for r,m in [(18,.35),(70,.55),(220,.8)])
b*=np.array([.92,.97,1.08]); a=1-(1-a)*(1-np.clip(b,0,1))
y,x=np.mgrid[0:a.shape[0],0:a.shape[1]]; d=((x/a.shape[1]-.5)**2+(y/a.shape[0]-.5)**2)**.5; a*=(1-.45*np.clip(d-.35,0,1))[...,None]
im=Image.fromarray((np.clip(a,0,1)*255).astype('uint8')); im=im.resize((w,round(im.height*w/im.width)),Image.LANCZOS); im.save(out,quality=q,method=6); print(im.size)
