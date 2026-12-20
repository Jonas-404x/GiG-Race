import urllib.request, urllib.parse, json, os, math, time, sys
from concurrent.futures import ThreadPoolExecutor
UA={'User-Agent':'track-import/1.0'}
T={'nuerburgring':('Nuerburgring',50.332,6.941),'spa':('Spa',50.4345,5.9705),'monza':('Monza',45.6205,9.2875),'hockenheim':('Hockenheim',49.3300,8.5740),'spielberg':('Spielberg',47.2215,14.7640),'silverstone':('Silverstone',52.0730,-1.0145),'zandvoort':('Zandvoort',52.3885,4.5450),'brandshatch':('BrandsHatch',51.3565,0.2610)}
def get(u,data=None,t=120):
    for k in range(5):
        try: return urllib.request.urlopen(urllib.request.Request(u,data=data,headers=UA),timeout=t).read()
        except Exception as e: err=e; time.sleep(8*(k+1))
    raise err
os.makedirs('dem',exist_ok=True)
for id,(n,la,lo) in T.items():
    if not os.path.exists(id+'.csv'): open(id+'.csv','wb').write(get(f'https://raw.githubusercontent.com/TUMFTM/racetrack-database/master/tracks/{n}.csv'))
    if not os.path.exists(id+'.json'):
        dy=2300/111320; dx=2600/(111320*math.cos(math.radians(la)))
        bb=f'{la-dy},{lo-dx},{la+dy},{lo+dx}'
        q=f'[out:json][timeout:120][bbox:{bb}];(way[highway~"^(raceway|motorway|trunk|primary|secondary|tertiary|unclassified|residential|service)$"];way[building];wr[natural~"^(wood|water|sand|beach|scrub|heath)$"];wr[landuse~"^(forest|farmland|meadow|residential|commercial|industrial|vineyard|reservoir)$"];way[leisure=stadium];wr["building"="grandstand"];);out geom;'
        for host in ('https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter','https://overpass-api.de/api/interpreter'):
            try:
                b=get(host,urllib.parse.urlencode({'data':q}).encode(),180); json.loads(b); break
            except Exception as e: print(id,host,e); time.sleep(15)
        open(id+'.json','wb').write(b); time.sleep(3)
    z=13; f=lambda la,lo:((lo+180)/360*2**z,(1-math.asinh(math.tan(math.radians(la)))/math.pi)/2*2**z)
    dy=2700/111320; dx=2900/(111320*math.cos(math.radians(la)))
    x0,y0=f(la+dy,lo-dx); x1,y1=f(la-dy,lo+dx)
    J=[(x,y) for x in range(int(x0),int(x1)+1) for y in range(int(y0),int(y1)+1) if not os.path.exists(f'dem/{z}_{x}_{y}.png')]
    def d(p): open(f'dem/{z}_{p[0]}_{p[1]}.png','wb').write(get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{p[0]}/{p[1]}.png'))
    list(ThreadPoolExecutor(6).map(d,J))
    e=json.load(open(id+'.json',encoding='utf8'))['elements']
    from collections import Counter
    print(id,len(e),Counter((k+'='+v) for x in e for k,v in x.get('tags',{}).items() if k in('highway','natural','landuse') and v in('raceway','wood','forest','water','farmland')),sum('building' in x.get('tags',{}) for x in e),os.path.getsize(id+'.json')//1024,'KB',flush=True)
