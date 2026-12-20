"""Färbt die blauen Overalls in Teamfarben."""
import bpy, numpy as np, os
S=os.environ['GARAGE_DIR']
def load(p):
    i=bpy.data.images.load(p); w,h=i.size; a=np.empty(w*h*i.channels,'f4'); i.pixels.foreach_get(a); return a.reshape(h,w,i.channels)[::-1,:,:3].copy()
def down(a,n):
    k=a.shape[0]//n; return a[:n*k,:n*k].reshape(n,k,n,k,3).mean((1,3)) if k>1 else a
def save(a,p):
    h,w,_=a.shape; i=bpy.data.images.new('o',w,h); px=np.ones((h,w,4),'f4'); px[...,:3]=np.clip(a,0,1)[::-1]; i.pixels.foreach_set(px.ravel()); i.filepath_raw=p; i.file_format='PNG'; i.save()
for m in ['m101','m102','m104']:
    a=load(f'{S}/rb/{m}_body_color.tga'); h,w,_=a.shape
    r,g,b=a[...,0],a[...,1],a[...,2]; mask=np.clip((b-r*1.25-.04)*14,0,1)[...,None]
    L=(.2*r+.4*g+.4*b)[...,None]; s=L/np.median(L[mask>.9])
    X,Y=np.meshgrid(np.arange(w)/w,np.arange(h)/h)
    sleeve=((Y>.43)&(Y<.845)&((X<.30)|(X>.70)))[...,None]
    col=np.where(sleeve,np.array([.80,.27,.055]),np.array([.125,.133,.148]))*np.power(s,1.25)
    save(down(a*(1-mask)+col*mask,1024),f'{S}/rb/{m}_suit.png')
    save(down(load(f'{S}/rb/{m}_head_color.tga'),512),f'{S}/rb/{m}_head.png')
    he=load(f'{S}/rb/{m}_helmet_color.tga').mean(2,keepdims=True)
    k=max(1,min(he.shape[:2])//256); he=he[::k,::k]
    save(he*(np.array([1,.36,.07]) if m!='m104' else np.array([.16,.17,.19])),f'{S}/rb/{m}_cap.png')
