import json
G = __import__("os").environ.get("GEO", "geo") + "/"   # Ordner aus fetch.py
M=[('nuerburgring','Nürburgring','GP-Strecke, Deutschland','Eifelhügel, Mercedes-Arena und die schnelle Schumacher-S: 54 m Höhenunterschied und viele Anbremszonen.','eifel',11.5,['#c8202a','#eeeeea']),
('spa','Spa-Francorchamps','Belgien','Eau Rouge, Raidillon, Pouhon: sieben Kilometer durch die Ardennen mit über 100 m Höhenunterschied.','ardennes',12,['#c8202a','#e8c020']),
('monza','Monza','Italien','Die schnellste Strecke im Kalender: Vollgas durch den königlichen Park, dazwischen harte Schikanen.','park',11,['#c8202a','#eeeeea','#1f8a4c']),
('hockenheim','Hockenheimring','Deutschland','Lange Parabolika, Spitzkehre und das enge Motodrom vor vollen Tribünen.','plain',13,['#c8202a','#eeeeea']),
('spielberg','Spielberg','Spielberg, Österreich','Kurz, steil, schnell: wenige Kurven, dafür Alpenblick und kräftige Steigungen.','alps',12,['#c8202a','#eeeeea']),
('silverstone','Silverstone','England','Altes Flugfeld mit Hochgeschwindigkeitskurven: Maggotts, Becketts und Chapel am Stück.','field',13.8,['#c8202a','#eeeeea','#2350a0']),
('zandvoort','Zandvoort','Niederlande','Schmale Achterbahn durch die Nordseedünen mit schnellen, blinden Kurven.','dunes',11,['#c8202a','#eeeeea']),
('brandshatch','Brands Hatch','England','Naturarena in Kent: Paddock Hill Bend fällt ins Nichts, danach geht es in den Wald.','field',11,['#c8202a','#eeeeea'])]
o="""/*
 * GiG-Race – Streckendaten echter Rennstrecken. Erzeugt mit tools/tracks, nicht von Hand ändern (außer den Kopfzeilen).
 * line: Mittellinie [x Ost, z Süd, Höhe] in Metern, Abstand rund 10 m; Punkt 0 = Start/Ziel.
 * Verlauf: TUM racetrack-database (LGPL-3.0). Höhen: AWS Terrain Tiles. Umgebung (public/tracks/<id>.json): © OpenStreetMap-Mitwirkende (ODbL).
 */
export const TRACKS = [
"""
for id,n,c,d,t,w,k in M:
    L=json.load(open(G+id+'.center.json')); L=L[::2]
    P=json.dumps(dict(id=id,name=n,place=c,desc=d,theme=t,width=w,curbs=k),ensure_ascii=False)
    o+="  { "+P[1:-1]+",\n    pit: PIT_"+id+",\n    line: "+json.dumps([[round(a,1),round(b,1),round(h,1)] for a,b,h,_ in L],separators=(',',':'))+" },\n"
o+="];\n"
pit=json.load(open(G+'pit.json')) if __import__('os').path.exists(G+'pit.json') else {}
for m in M: o=o.replace('PIT_'+m[0],json.dumps(pit.get(m[0],dict(side=-1,entry=300,exit=300,boxes=14))).replace('"',''))
open('../../public/js/track/trackData.js','w',encoding='utf8',newline='\n').write(o)
