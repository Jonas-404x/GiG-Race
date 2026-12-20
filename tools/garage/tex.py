"""Zeichnet Wandbild, Boden, Reifendecken, Bildschirme und Tribüne. Aufruf im Ordner GARAGE_DIR/gar."""
from PIL import Image, ImageDraw, ImageFont
import random, math, os
random.seed(4); F='C:/Windows/Fonts/'
os.makedirs('tex',exist_ok=True)
def f(n,s): return ImageFont.truetype(F+n,s)
BLK='ariblk.ttf'; MONO='consolab.ttf'; OR=(232,88,20); DK=(24,27,31); LT=(206,209,211)
def skew(text,font,fill,shear=.2):
    l,t,r,b=font.getbbox(text); im=Image.new('RGBA',(r+60,b+20)); ImageDraw.Draw(im).text((10,0),text,font=font,fill=fill)
    w=int(im.width+im.height*shear); return im.transform((w,im.height),Image.AFFINE,(1,shear,-im.height*shear,0,1,0),Image.BICUBIC)
# Rückwand 16 x 2.4 m
W,H=2048,308; im=Image.new('RGB',(W,H),(33,37,42)); d=ImageDraw.Draw(im)
d.polygon([(0,H),(0,H-70),(760,H-70),(1010,H)],fill=OR); d.polygon([(1290,0),(2048,0),(2048,H),(1120,H)],fill=(45,50,56))
for i in range(3): d.polygon([(1180+i*50,H),(1205+i*50,H),(1355+i*50,0),(1330+i*50,0)],fill=OR if i<2 else LT)
t=skew('GiG-RACE',f(BLK,150),LT); im.paste(t,(90,15),t)
t=skew('BOX 07',f(BLK,110),LT); im.paste(t,(1480,50),t)
im.save('tex/wall.png')
# Seitenbanner
im=Image.new('RGB',(1024,384),(28,31,36)); d=ImageDraw.Draw(im); d.polygon([(0,384),(0,250),(620,384)],fill=OR)
for k,(n,c) in enumerate([('TREVAXO',(230,200,60)),('DRAXENT',(225,95,60)),('ZELORA',(60,200,180)),('VANTORY',LT)]):
    d.text((60+k%2*500,50+k//2*130),n,font=f(BLK,72),fill=c)
im.save('tex/side.png')
# Boden: heller Epoxid mit feinen Spuren
n=1024; im=Image.effect_noise((n,n),9).convert('L'); big=Image.effect_noise((64,64),30).resize((n,n),3); im=Image.blend(im,big,.35)
im=im.point(lambda v:int(142+(v-128)*.35)); im=Image.merge('RGB',(im,im.point(lambda v:min(255,v+2)),im.point(lambda v:min(255,v+5)))); d=ImageDraw.Draw(im,'RGBA')
for _ in range(160):
    x,y,a,l=random.random()*n,random.random()*n,random.random()*6.3,random.random()*90; d.line((x,y,x+math.cos(a)*l,y+math.sin(a)*l),fill=(70,74,78,random.randint(8,34)),width=1)
for _ in range(30):
    x,y,r=random.random()*n,random.random()*n,random.random()*14+3; d.ellipse((x-r,y-r,x+r,y+r),fill=(60,62,66,random.randint(5,18)))
im.save('tex/floor.png')
# Reifendecke
im=Image.new('RGB',(512,128),(22,24,27)); d=ImageDraw.Draw(im)
for x in range(0,512,16): d.line((x,0,x,128),fill=(31,34,38),width=2)
for y in range(0,128,16): d.line((0,y,512,y),fill=(31,34,38),width=2)
for x in (0,256): d.rectangle((x+30,40,x+226,88),fill=OR); d.text((x+42,44),'GiG-RACE',font=f(BLK,34),fill=(245,245,245))
im.save('tex/blanket.png')
# Tribüne mit Zuschauern in der Abenddämmerung
im=Image.new('RGB',(1024,256),(28,32,40)); d=ImageDraw.Draw(im)
for r in range(22):
    y=60+r*8
    for x in range(0,1024,5):
        if random.random()<.8:
            c=random.choice([(90,60,50),(120,110,105),(50,65,95),(130,70,35),(70,70,75),(105,95,60)]); k=random.uniform(.4,.95); d.ellipse((x,y+random.randint(-1,1),x+4,y+5),fill=tuple(int(v*k) for v in c))
d.rectangle((0,0,1024,26),fill=(16,18,22))
for x in range(20,1024,128): d.rectangle((x,24,x+60,32),fill=(255,225,170))
im.save('tex/crowd.png')
im=Image.new('RGB',(8,256)); d=ImageDraw.Draw(im)
A,B,C=(34,52,92),(120,96,116),(250,158,88)
for y in range(256):
    k=y/255; a,b,q=(A,B,k/.6) if k<.6 else (B,C,(k-.6)/.4); d.line((0,y,8,y),fill=tuple(int(a[i]+(b[i]-a[i])*q) for i in range(3)))
im.save('tex/sky.png')
im=Image.new('RGB',(1024,64),(225,226,228)); d=ImageDraw.Draw(im)
for x in range(0,1024,256): d.rectangle((x,0,x+128,64),fill=OR); d.text((x+136,16),'GiG-RACE',font=f(BLK,21),fill=DK); d.text((x+10,16),'DRAXENT',font=f(BLK,21),fill=(255,255,255))
im.save('tex/pitwall.png')
# Bildschirme: Zeiten, Strecke, Telemetrie
def scr(name,fn):
    im=Image.new('RGB',(512,288),(9,14,20)); d=ImageDraw.Draw(im); fn(d); im.save('tex/'+name+'.png')
def s1(d):
    d.rectangle((0,0,512,34),fill=OR); d.text((12,5),'RENNEN   RUNDE 18/30',font=f(MONO,22),fill=(255,255,255))
    for i,(p,g) in enumerate([('ADLER','FÜHRT'),('GiG 07','+1.284'),('BRANDT','+4.011'),('CONTI','+7.930'),('DUVAL','+9.402'),('EKLUND','+12.66'),('FOSTER','+15.08'),('GRASSI','+21.37')]):
        y=42+i*30; d.rectangle((0,y,512,y+27),fill=(60,32,16) if i==1 else (18,25,33) if i%2 else (13,19,26)); d.text((12,y+2),f'{i+1:>2}  {p:<9}{g:>9}  1:4{i%9}.{217+i*83}',font=f(MONO,21),fill=(255,190,130) if i==1 else (205,216,222))
def s2(d):
    P=[(90,210),(70,120),(140,60),(230,90),(290,50),(400,70),(440,140),(370,170),(330,140),(270,170),(300,230),(180,240),(90,210)]
    d.line(P,fill=(225,232,236),width=9,joint='curve'); d.line(P[:5],fill=OR,width=5)
    for i in (2,5,7,9,11): x,y=P[i]; d.ellipse((x-8,y-8,x+8,y+8),fill=[(80,200,120),(255,210,60),(80,160,255),OR,(230,70,70)][i%5])
    d.text((14,8),'SPIELBERG  LUFT 21  BAHN 34',font=f(MONO,20),fill=(140,165,176))
def s3(d):
    for k,c in enumerate([(80,190,255),(90,220,130),OR]):
        y=70+k*80; pts=[(x,y+26*math.sin(x/(23+k*9)+k)+10*math.sin(x/7)) for x in range(0,512,4)]; d.line((0,y+38,512,y+38),fill=(34,46,56)); d.line(pts,fill=c,width=3)
    d.text((12,6),'TELEMETRIE  07',font=f(MONO,20),fill=(140,165,176))
scr('scr1',s1); scr('scr2',s2); scr('scr3',s3)
