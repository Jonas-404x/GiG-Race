import json, math, os, sys, base64
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates
from scipy.spatial import cKDTree
sys.path.insert(0,'.')
exec(open('fetch.py').read().split("def get(")[0])
R=6371008.8
def build(id,out):
    n,la0,lo0=T[id]
    c=math.cos(math.radians(la0))
    xy=lambda la,lo:((lo-lo0)*111319.5*c,-(la-la0)*111319.5)          # x Ost, z Süd
    csv=np.loadtxt(id+'.csv',delimiter=',',comments='#')
    P=np.c_[csv[:,0],-csv[:,1]]                                        # y Nord -> z Süd
    el=json.load(open(id+'.json',encoding='utf8'))['elements']
    ways=[(e.get('tags',{}),np.array([xy(g['lat'],g['lon']) for g in e['geometry']])) for e in el if e['type']=='way' and 'geometry' in e]
    race=[(t,w) for t,w in ways if t.get('highway')=='raceway']
    def dens(w,s=4):
        o=[]
        for a,b in zip(w[:-1],w[1:]):
            k=max(1,int(np.hypot(*(b-a))/s)); o+= [a+(b-a)*i/k for i in range(k)]
        return np.array(o+[w[-1]])
    Q=np.concatenate([dens(w) for _,w in race]); tree=cKDTree(Q)
    # Anpassung: Verschiebung grob suchen, dann starr verfeinern
    best=None
    for dx in range(-1500,1501,60):
        for dz in range(-1500,1501,60):
            d,_=tree.query(P[::12]+[dx,dz],distance_upper_bound=120); m=np.minimum(d,120).mean()
            if best is None or m<best[0]: best=(m,dx,dz)
    X=P+[best[1],best[2]]; A=np.eye(2); tr=np.array(best[1:],float)
    for it in range(60):
        d,i=tree.query(X); ok=d<max(8,np.percentile(d,85)); a=P[ok]; b=Q[i[ok]]
        ca,cb=a.mean(0),b.mean(0); U,_,Vt=np.linalg.svd((a-ca).T@(b-cb)); D=np.diag([1,np.linalg.det(Vt.T@U.T)]); A=Vt.T@D@U.T; tr=cb-A@ca; X=(A@P.T).T+tr
    d,_=tree.query(X); rot=math.degrees(math.atan2(A[1,0],A[0,0]))
    # Höhenmodell
    def dem(x,z):
        la=la0-z/111319.5; lo=lo0+x/(111319.5*c); k=2**13
        tx=(lo+180)/360*k; ty=(1-np.arcsinh(np.tan(np.radians(la)))/math.pi)/2*k
        x0,y0=int(tx.min()),int(ty.min()); nx,ny=int(tx.max())-x0+1,int(ty.max())-y0+1
        M=np.zeros((ny*256,nx*256))
        for i in range(nx):
            for j in range(ny):
                im=np.asarray(Image.open(f'dem/13_{x0+i}_{y0+j}.png').convert('RGB')).astype(float)
                M[j*256:j*256+256,i*256:i*256+256]=im[:,:,0]*256+im[:,:,1]+im[:,:,2]/256-32768
        return map_coordinates(gaussian_filter(M,1.6),[(ty-y0)*256-.5,(tx-x0)*256-.5],order=1,mode='nearest')
    y=dem(X[:,0],X[:,1]); y=gaussian_filter1d(y,11,mode='wrap')   # 5-m-Punkte
    y0=y.min(); mg=750; cell=25
    gx0,gz0=X.min(0)-mg; gx1,gz1=X.max(0)+mg; nx=int((gx1-gx0)/cell)+1; nz=int((gz1-gz0)/cell)+1
    GX,GZ=np.meshgrid(gx0+np.arange(nx)*cell,gz0+np.arange(nz)*cell); H=dem(GX,GZ)-y0
    # Bodenart, 10 m je Feld: 0 Wiese 1 Wald 2 Wasser 3 Acker 4 Siedlung 5 Sand 6 Straße
    lc=10; W=int((gx1-gx0)/lc)+1; Hh=int((gz1-gz0)/lc)+1; im=Image.new('L',(W,Hh),0); dr=ImageDraw.Draw(im)
    cls=lambda t: 2 if t.get('natural')=='water' or t.get('landuse')=='reservoir' else 1 if t.get('natural')=='wood' or t.get('landuse')=='forest' else 5 if t.get('natural') in('sand','beach') else 3 if t.get('landuse') in('farmland','vineyard') else 4 if t.get('landuse') in('residential','commercial','industrial') else 7 if t.get('natural') in('scrub','heath') else None
    px=lambda w:[((p[0]-gx0)/lc,(p[1]-gz0)/lc) for p in w]
    polys=[]
    for t,w in ways:
        k=cls(t)
        if k and len(w)>3: polys.append((k,w,[]))
    for e in el:
        if e['type']=='relation' and cls(e.get('tags',{})):
            seg=[[],[]]
            for m in e.get('members',[]):
                if m['type']=='way' and 'geometry' in m: seg[m['role']=='inner'].append([xy(g['lat'],g['lon']) for g in m['geometry']])
            def rings(S):
                S=[s[:] for s in S]; o=[]
                while S:
                    r=S.pop()
                    while r[0]!=r[-1]:
                        for i,s in enumerate(S):
                            if s[0]==r[-1]: r+=s[1:]; S.pop(i); break
                            if s[-1]==r[-1]: r+=s[::-1][1:]; S.pop(i); break
                        else: break
                    if len(r)>3: o.append(np.array(r))
                return o
            inn=rings(seg[1])
            for r in rings(seg[0]): polys.append((cls(e['tags']),r,inn))
    order={4:0,3:1,5:2,7:3,1:4,2:5}
    for k,r,inn in sorted(polys,key=lambda p:order[p[0]]):
        m=Image.new('1',(W,Hh),0); dm=ImageDraw.Draw(m); dm.polygon(px(r),fill=1)
        for q in inn: dm.polygon(px(q),fill=0)
        im.paste(k,(0,0),m)
    road={'motorway':3,'trunk':2,'primary':1,'secondary':1,'tertiary':1,'unclassified':1,'residential':1}
    for t,w in ways:
        if t.get('highway') in road and not t.get('tunnel'): dr.line(px(w),fill=6,width=road[t['highway']])
    L=np.asarray(im).ravel(); rle=[]; s=0
    for i in range(1,len(L)+1):
        if i==len(L) or L[i]!=L[s]: rle+= [int(L[s]),i-s]; s=i
    # Gebäude bis 450 m neben der Strecke
    tt=cKDTree(X); B=[]
    for t,w in ways:
        if 'building' not in t or len(w)<4: continue
        w=w[:-1]; cen=w.mean(0); ds,i=tt.query(cen)
        area=abs(np.dot(w[:,0],np.roll(w[:,1],1))-np.dot(w[:,1],np.roll(w[:,0],1)))/2
        if ds>450 or area<40 or (ds>250 and area<110): continue
        g=t['building'] in('grandstand','stadium') or 'grandstand' in t.get('leisure','')+t.get('name','').lower() or 'tribüne' in t.get('name','').lower()
        h=t.get('height'); 
        try: h=float(str(h).replace('m','').split()[0])
        except: h=None
        if not h: h=float(t['building:levels'].split(';')[0].split(',')[0])*3.2+1.5 if t.get('building:levels','').replace('.','').isdigit() else (9 if g else 8 if area>900 else 6)
        # vereinfachen
        k=[w[0]]
        for q in w[1:]:
            if np.hypot(*(q-k[-1]))>1.5: k.append(q)
        if len(k)<3: continue
        B.append([1 if g else 0,round(min(h,45),1)]+[round(float(v),1) for q in k for v in q])
    # Boxengasse laut Karte: Seite (rechts +)
    hd=np.roll(X,-2,0)-np.roll(X,2,0); hd/=np.hypot(*hd.T)[:,None]; rt=np.c_[-hd[:,1],hd[:,0]]   # rechts bei x Ost, z Süd
    pit=[w for t,w in race if 'pit' in (t.get('name','')+t.get('service','')+t.get('raceway','')+t.get('description','')).lower() or 'box' in t.get('name','').lower()]
    S=np.r_[0,np.cumsum(np.hypot(*np.diff(X,axis=0).T))]; tot=S[-1]+np.hypot(*(X[0]-X[-1])); pi=[]
    for w in pit:
        for q in dens(w,10):
            ds,i=tt.query(q); pi.append((((S[i]+tot/2)%tot)-tot/2,float((q-X[i])@rt[i])))
    near=[p for p in pi if abs(p[0])<700 and 5<abs(p[1])<60]
    sd=np.median([p[1] for p in near]) if near else 0
    cl=np.sum(X[:,0]*np.roll(X[:,1],-1)-np.roll(X[:,0],-1)*X[:,1])>0
    print(f"{id:13s} {tot:7.0f} m  fit {np.median(d):.1f}/{np.percentile(d,95):.1f} m rot {rot:.2f}  Breite {np.median(csv[:,2]+csv[:,3]):.1f}  Höhe {y.max()-y.min():.0f} m  max Steig. {np.abs(np.diff(y)/np.diff(S)).max()*100:.0f}%  Uhrzeiger {cl}  Box d {sd:.0f} s {min([p[0] for p in near],default=0):.0f}..{max([p[0] for p in near],default=0):.0f}  Gebäude {len(B)} Trib {sum(b[0] for b in B)} Netz {nx}x{nz}")
    center=[[round(float(a),2),round(float(b),2),round(float(h-y0),2),round(float(r+l),1)] for (a,b),h,r,l in zip(X,y,csv[:,2],csv[:,3])]
    env=dict(x0=round(gx0,1),z0=round(gz0,1),cell=cell,nx=nx,nz=nz,h=[int(round(v*10)) for v in H.ravel()],lc=lc,w=W,hh=Hh,rle=rle,b=B)
    if out: os.makedirs(out,exist_ok=True); json.dump(env,open(f'{out}/{id}.json','w'),separators=(',',':')); json.dump(center,open(id+'.center.json','w'),separators=(',',':')); im.point(lambda v:v*35).save(id+'.lc.png')
    return X
if __name__=='__main__':
    for id in (sys.argv[1:] or T): build(id,'out')
    os.system('ls -la out')
