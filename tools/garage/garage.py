"""Richtet die Boxengarage ein: Raum, Schränke, Reifen, Werkzeug (Poly Haven, CC0), Mechaniker (Rocketbox, MIT)."""
import bpy, bmesh, math, os, random
from mathutils import Vector, Matrix
random.seed(7)
S = os.environ['GARAGE_DIR']; T = S + '/gar/tex/'; GAME = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/models/')
bpy.ops.wm.open_mainfile(filepath=S + '/gar/people.blend')
sc = bpy.context.scene; col = sc.collection; PI = math.pi
for o in [o for o in sc.objects if o.type in ('CAMERA', 'LIGHT')]: bpy.data.objects.remove(o)

def C(h):
    v = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x < .04045 else ((x + .055) / 1.055) ** 2.4 for x in v) + (1,)
def mat(name, c='#808080', r=.5, m=0., img=None, em=0):
    k = bpy.data.materials.new(name); k.use_nodes = True; n = k.node_tree; p = n.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = C(c); p.inputs['Roughness'].default_value = r; p.inputs['Metallic'].default_value = m
    if img:
        t = n.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(T + img, check_existing=True)
        n.links.new(t.outputs[0], p.inputs['Emission Color' if em else 'Base Color'])
        if em: p.inputs['Base Color'].default_value = (0, 0, 0, 1)
    if em:
        p.inputs['Emission Strength'].default_value = em
        if not img: p.inputs['Emission Color'].default_value = C(c)
    return k
anth = mat('anthrazit', '#23272c', .45, .3); grey = mat('grau', '#5b636b', .5, .2); light = mat('hell', '#b9bec2', .55); oran = mat('orange', '#e0531a', .38, .1)
alu = mat('alu', '#aeb4b8', .28, 1); steel = mat('edelstahl', '#8f969b', .32, 1); black = mat('schwarz', '#0e1012', .6); rub = mat('gummi', '#141517', .85)
wallm = mat('wand', '#6d747a', .75); walld = mat('wand_dunkel', '#2b3036', .7); ceil = mat('decke', '#1a1d21', .9); asph = mat('asphalt', '#33363b', .95)
conc = mat('beton', '#8b8d8c', .9); blue = mat('blau', '#2a5fa8', .5); led = mat('led', '#eef5ff', .5, em=14); ledw = mat('led_warm', '#ffd9a0', .5, em=30)
SHELL, PROPS, EMIT = [], [], []

def link(o, g):
    if o.name not in col.objects: col.objects.link(o)
    g.append(o); return o
def mesh(bm, m, loc, rot, g):
    me = bpy.data.meshes.new('n'); bm.to_mesh(me); bm.free(); me.materials.append(m)
    o = bpy.data.objects.new('n', me); o.location = loc; o.rotation_euler = rot; return link(o, PROPS if g is None else g)
def box(m, w, d, h, x, y, z, bev=.008, rz=0, g=None, rx=0):          # z = Unterkante
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    for ax, l in enumerate((w, d, h)):                                # lange Flächen teilen, damit das gebackene Licht Verlauf hat
        n = min(40, int(l / .5))
        for k in range(1, n + 1):
            c = [0, 0, 0]; c[ax] = -l / 2 + k * l / (n + 1); nn = [0, 0, 0]; nn[ax] = 1
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=c, plane_no=nn)
    if bev and min(w, d, h) > bev * 2.5:
        bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.calc_face_angle(0) > 1], offset=bev, segments=1, affect='EDGES')
    uv = bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        n = f.normal
        for l in f.loops: c = l.vert.co; l[uv].uv = (c.x, c.y) if abs(n.z) > .7 else (c.y, c.z) if abs(n.x) > .7 else (c.x, c.z)
    return mesh(bm, m, (x, y, z + h / 2), (rx, 0, rz), g)
def plane(m, w, h, loc, rot=(PI / 2, 0, 0), g=None, uvs=(1, 1), seg=1):
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=seg, y_segments=max(1, round(seg * h / w)), size=.5); uv = bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        for l in f.loops: c = l.vert.co; l[uv].uv = ((c.x + .5) * uvs[0], (c.y + .5) * uvs[1])
    bmesh.ops.scale(bm, vec=(w, h, 1), verts=bm.verts); return mesh(bm, m, loc, rot, g)
def tube(m, pts, r, g=None, res=6, cyc=False):
    c = bpy.data.curves.new('t', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = max(0, res // 2 - 1); c.use_fill_caps = True
    s = c.splines.new('POLY'); s.points.add(len(pts) - 1); s.use_cyclic_u = cyc
    for p, q in zip(s.points, pts): p.co = (*q, 1)
    o = bpy.data.objects.new('t', c); col.objects.link(o); bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
    me.materials.clear(); me.materials.append(m)
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name='UVMap'); me.shade_smooth()
    return link(bpy.data.objects.new('t', me), PROPS if g is None else g)
def cyl(m, r, h, x, y, z, g=None, seg=24, rot=(0, 0, 0), bev=.006):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=h)
    if bev: bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.calc_face_angle(0) > 1], offset=bev, segments=1, affect='EDGES')
    uv = bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        f.smooth = abs(f.normal.z) < .5; A = [math.atan2(l.vert.co.y, l.vert.co.x) / 2 / PI + .5 for l in f.loops]
        if max(A) - min(A) > .5: A = [a + 1 if a < .5 else a for a in A]
        for l, a in zip(f.loops, A): l[uv].uv = (a, l.vert.co.z / h + .5) if abs(f.normal.z) < .5 else (.02, .05)
    return mesh(bm, m, (x, y, z), rot, g)
def group(n, x, y, z, rz):                                            # alle seit n gebauten Teile gemeinsam setzen
    bpy.context.view_layer.update(); Q = Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, 'Z')
    for o in PROPS[n:]: o.matrix_world = Q @ o.matrix_world

# ---------------------------------------------------------------- fertige Modelle
def collect(ms, name):
    bm = bmesh.new(); mats = []
    for o in ms:
        me = o.data.copy(); me.transform(o.matrix_world); base = len(mats); mats += list(me.materials)
        for p in me.polygons: p.material_index += base
        if me.uv_layers: me.uv_layers[0].name = 'UVMap'
        bm.from_mesh(me)
    R = bpy.data.meshes.new(name); bm.to_mesh(R); bm.free()
    for m in mats: R.materials.append(m)
    return R
def bounds(R):
    P = [v.co for v in R.vertices]; return [min(p[k] for p in P) for k in range(3)], [max(p[k] for p in P) for k in range(3)]
def decimate(R, k):
    o = bpy.data.objects.new('d', R); col.objects.link(o); md = o.modifiers.new('d', 'DECIMATE'); md.ratio = k; bpy.context.view_layer.update()
    e = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o); return e
def imported(path):
    b = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=path); new = [o for o in bpy.data.objects if o not in b]; bpy.context.view_layer.update(); return new
LIB = {}; TRI = {}
def tint(i, R):                                                       # rostiges Grün und fremde Aufschriften passen nicht zum Team
    T_ = {'tool_cart': (.55, (.16, .17, .19)), 'metal_toolbox': (.8, (.75, .25, .06)), 'industrial_pastic_container': (.9, (.2, .21, .23))}
    if i not in T_: return
    import numpy as np
    for m in R.materials:
        for n in m.node_tree.nodes:
            if n.type == 'TEX_IMAGE' and n.image and any(l.to_socket.name == 'Base Color' for l in n.outputs[0].links) and not n.image.get('t'):
                im = n.image; a = np.empty(len(im.pixels), 'f4'); im.pixels.foreach_get(a); a = a.reshape(-1, 4); L = a[:, :3].mean(1, keepdims=True); k, c = T_[i]
                a[:, :3] = a[:, :3] * (1 - k) + k * np.clip(L / max(.05, np.median(L)), 0, 2.2) * np.array(c) ** .4545; w_, h_ = im.size; im = bpy.data.images.new(i + '_team', w_, h_); im.pixels.foreach_set(a.ravel()); im.filepath_raw = S + f'/gar/tex/{i}.png'; im.file_format = 'PNG'; im.save(); n.image = im; im['t'] = 1; print('GETOENT', i)
def put(i, x, y, z, rz=0, s=1, dec=1., rx=0):
    if i not in LIB:
        new = imported(f'{S}/ph/{i}/{i}.gltf'); R = collect([o for o in new if o.type == 'MESH' and not o.name.startswith('Icosphere')], i)
        for o in new: bpy.data.objects.remove(o)
        lo, hi = bounds(R); R.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
        if 'extinguisher' in i:                                       # Sockel mit koreanischer Schrift weglassen
            b_ = bmesh.new(); b_.from_mesh(R); bmesh.ops.delete(b_, geom=[v for v in b_.verts if v.co.z < .165], context='VERTS'); b_.to_mesh(R); b_.free(); R.transform(Matrix.Translation((0, 0, -.16)))
        LIB[i] = decimate(R, dec) if dec < 1 else R; tint(i, R)
        TRI[i] = sum(len(p.vertices) - 2 for p in LIB[i].polygons)
    o = bpy.data.objects.new(i, LIB[i]); o.location = (x, y, z); o.rotation_euler = (rx, 0, rz); o.scale = (s,) * 3; return link(o, PROPS)
new = imported(GAME + 'm4gt3_low.glb'); root = next(o for o in new if o.name.split('.')[0] == 'wheel_f')
WH = collect([q for q in [root] + list(root.children_recursive) if q.type == 'MESH'], 'rad')
for o in new: bpy.data.objects.remove(o)
bm = bmesh.new(); bm.from_mesh(WH)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if any(q in WH.materials[f.material_index].name for q in ('disc', 'MECHANICS', 'paint', 'interior'))], context='FACES'); bm.to_mesh(WH); bm.free()
lo, hi = bounds(WH); WH.transform(Matrix.Translation([-(lo[k] + hi[k]) / 2 for k in range(3)])); WH = decimate(WH, .42)
R0 = (hi[2] - lo[2]) / 2; B0 = hi[0] - lo[0]; print('RAD', R0, B0, len(WH.polygons), [m.name for m in WH.materials])
for m in WH.materials:
    p = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not p: continue
    if m.name.startswith('rim'): p.inputs['Base Color'].default_value = C('#5a5f64'); p.inputs['Metallic'].default_value = 1; p.inputs['Roughness'].default_value = .35
    if m.name.startswith('tyre') and not p.inputs['Base Color'].is_linked: p.inputs['Base Color'].default_value = C('#17181a'); p.inputs['Roughness'].default_value = .85
def rad(x, y, z, rot=(0, 0, 0)):
    o = bpy.data.objects.new('rad', WH); o.location = (x, y, z); o.rotation_euler = rot; return link(o, PROPS)
UPRIGHT = -PI / 2                                                     # Felge zeigt nach vorn (-Y)
blank = mat('decke_reifen', '#202326', .9, img='blanket.png')
def stack(x, y, n, cover=True, rz=0):
    cyl(black, .3, .05, x, y, .04)
    for i in range(n):
        z = .07 + B0 / 2 + i * (B0 + .012); rad(x, y, z, (0, -PI / 2, rz + i * .7))
        if cover and i < n - (1 if n > 3 else 0): cyl(blank, R0 + .018, B0 - .02, x, y, z, seg=40, rot=(0, 0, rz + i * .15), bev=.02)

# ================================================================ Raum
X0, X1, YB, YF, HT = -9.5, 7.2, 6.2, -16, 4.6; XM, YM = (X0 + X1) / 2, (YB + YF) / 2
plane(mat('boden', '#8f9499', .42, img='floor.png'), X1 - X0, YB - YF, (XM, YM, 0), (0, 0, 0), SHELL, ((X1 - X0) / 6, (YB - YF) / 6), 16)
plane(wallm, X1 - X0, HT, (XM, YB, HT / 2), g=SHELL, seg=12)
plane(walld, YB - YF, HT, (X0, YM, HT / 2), (PI / 2, 0, PI / 2), SHELL, seg=12)
plane(ceil, X1 - X0, YB - YF, (XM, YM, HT), (PI, 0, 0), SHELL, seg=8)
plane(mat('wandbild', img='wall.png'), 15.6, 2.35, (XM, YB - .03, 3.35), g=SHELL, seg=8)
plane(mat('seitenbild', img='side.png'), 6.4, 2.4, (X0 + .03, 1.5, 2.7), (PI / 2, 0, PI / 2), SHELL, seg=4)
box(anth, X1 - X0, .06, .16, XM, YB - .03, 0, g=SHELL, bev=0); box(oran, X1 - X0, .05, .05, XM, YB - .04, 2.12, g=SHELL, bev=0)
for y in (YB - .25, 1.2, -3.8, -8.8):                                 # offene Front zur Boxengasse: Pfeiler, Sturz, Rolltore
    box(walld, .5, .5, HT, X1, y, 0, g=SHELL, bev=0); box(oran, .52, .52, .12, X1, y, 1.1, g=SHELL, bev=0); box(light, .515, .515, .5, X1, y, 1.35, g=SHELL, bev=0)
box(walld, .55, YB - YF, .95, X1, YM, HT - .95, g=SHELL, bev=0)
for y0, y1 in ((1.45, 5.7), (-3.55, .95), (-8.55, -4.05)):
    for k in range(5): cyl(steel, .055, y1 - y0, X1, (y0 + y1) / 2, HT - 1.0 - k * .09, seg=8, rot=(PI / 2, 0, 0), bev=0)
    box(oran, .07, y1 - y0, .07, X1, (y0 + y1) / 2, HT - 1.52)
# Boxengasse
plane(asph, 30, 70, (X1 + 15, 10, -.01), (0, 0, 0), SHELL, seg=10)
for x in (X1 + 3.2, X1 + 8.2): plane(light, .14, 44, (x, -4, 0), (0, 0, 0), SHELL)
for i in range(9): plane(oran if i % 2 else light, 2.2, .16, (X1 + 1.7, -14 + i * 3., .002), (0, 0, 0), SHELL)
plane(mat('boxenmauer', img='pitwall.png'), 66, 1.05, (X1 + 9.6, 7, .52), (PI / 2, 0, -PI / 2), SHELL, (9, 1), 20); box(conc, .4, 66, .1, X1 + 9.8, 7, 1.05, g=SHELL, bev=0)
for y in range(-24, 41, 3): box(anth, .07, .07, 2.1, X1 + 9.8, y, 1.1, bev=0)
for z in (1.5, 2.1, 2.7, 3.15): tube(grey, [(X1 + 9.8, -26, z), (X1 + 9.8, 40, z)], .018, res=4)
for y in (-9, -1, 8, 17):                                                 # Kommandostände an der Mauer
    box(anth, 1.2, 2.6, .1, X1 + 8.9, y, 2.55); box(oran, 1.22, 2.62, .06, X1 + 8.9, y, 2.5); box(black, .12, 2.1, .5, X1 + 9.2, y, 1.35)
    for q in (-1.2, 1.2): box(steel, .06, .06, 2.5, X1 + 8.5, y + q, 0, bev=0)
plane(mat('tribuene', img='crowd.png', r=.9, em=1.1), 96, 11, (X1 + 26, 14, 6.2), (PI / 2, 0, -PI / 2), EMIT, (4, 1)); box(black, 6, 96, .4, X1 + 24, 14, 12, bev=0)
sky = mat('himmel', r=1, img='sky.png', em=1.6); plane(sky, 120, 34, (X1 + 45, -4, 16), (PI / 2, 0, -PI / 2), EMIT); plane(sky, 80, 34, (X1 + 16, 62, 16), g=EMIT)
for y in (-8, 10, 28):
    tube(anth, [(X1 + 20, y, 0), (X1 + 20, y, 13.5)], .14, res=6)
    for k in range(5):
        for j in range(2): box(ledw, .12, .5, .32, X1 + 19.8, y - 1.2 + k * .6, 13.3 + j * .45, bev=0, g=EMIT)
# Decke: Sechseck-Lichtraster über dem Auto, Traversen, Lüftung, Kabelwanne
hx = .82; done = set()
for i in range(-4, 5):
    for j in range(-4, 5):
        cx = i * hx * 1.5; cy = (j + (i % 2) * .5) * hx * math.sqrt(3)
        if abs(cx) > 4.2 or abs(cy) > 4.0: continue
        P = [(cx + hx * math.cos(a * PI / 3), cy + hx * math.sin(a * PI / 3)) for a in range(6)]
        for a in range(6):
            p, q = P[a], P[(a + 1) % 6]; k = (round(p[0] + q[0], 1), round(p[1] + q[1], 1))
            if k in done: continue
            done.add(k); box(led, math.dist(p, q) - .07, .035, .03, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 4.02, bev=0, rz=math.atan2(q[1] - p[1], q[0] - p[0]), g=EMIT)
def truss(p, q, s=.28):
    p, q = Vector(p), Vector(q); d = (q - p).normalized(); n = d.cross(Vector((0, 0, 1))); L = (q - p).length; c = [n * s / 2, -n * s / 2, Vector((0, 0, -s * .8))]
    for k in c: tube(alu, [p + k, q + k], .022, res=6)
    N = int(L / .45)
    for i in range(N):
        for a, b in ((0, 2), (2, 1), (1, 0)): tube(alu, [p + d * (i * L / N) + c[a], p + d * ((i + 1) * L / N) + c[b]], .009, res=4)
for y in (-4.6, 4.5): truss((X0 + .3, y, 4.3), (X1 - .3, y, 4.3))
for x in (-5.3, 5.3): truss((x, -4.6, 4.3), (x, 4.5, 4.3))
plane(led, .16, 9, (-7.4, 0, 4.4), (PI, 0, 0), EMIT); plane(led, 11, .14, (-1.5, 5.1, 4.45), (PI, 0, 0), EMIT)
tube(alu, [(X0 + .2 + k * .8, 5.75, 4.2) for k in range(20)], .2, res=16)
for x in range(-9, 7, 2): tube(steel, [(x, 5.75 + .21 * math.cos(a * PI / 8), 4.2 + .21 * math.sin(a * PI / 8)) for a in range(16)], .014, res=4, cyc=True)
box(steel, 14.5, .22, .05, -1.4, 5.3, 3.98, bev=0)
for k in range(5): tube([black, black, oran, black, blue][k], [(-8.6 + i * .9, 5.23 + k * .035 + .012 * math.sin(i * 1.7 + k), 4.05) for i in range(17)], .013, res=4)

# ================================================================ Schrankzeile an der Rückwand
def cabinet(x, y, w, front, n, h=.86, d=.62):
    box(anth, w - .01, d, h, x, y, .08, .012); box(black, w - .06, d - .08, .08, x, y + .03, 0, bev=0)
    hs = [.11, .11, .15, .17, .22][:n] if n > 1 else [1]; k = (h - .1) / sum(hs); z = .12
    for q in reversed(hs):
        q *= k; box(front, w - .05, .025, q - .012, x, y - d / 2 - .012, z, .006); box(alu, w - .16, .022, .022, x, y - d / 2 - .04, z + q - .05, .005); z += q
xs = [-5.2 + i * .95 for i in range(8)]
for i, x in enumerate(xs): cabinet(x, 5.78, .95, oran if i in (1, 5) else anth if i % 2 else grey, [5, 4, 1, 5, 5, 4, 1, 5][i])
box(steel, 7.64, .7, .045, -1.875, 5.76, .94, .01); box(steel, 7.64, .02, .1, -1.875, 6.1, .98, bev=0)
for i, x in enumerate(xs[:3]): box(anth, .93, .36, .62, x, 5.98, 1.42, .01); box(oran if i == 1 else grey, .89, .02, .58, x, 5.79, 1.44, .005); box(alu, .3, .02, .02, x, 5.77, 1.48, .004)
box(walld, 2.2, .03, .98, -1.35, 6.14, 1.08, .004)                    # Werkzeugwand
for i in range(9): put('combination_wrench', -2.2 + i * .1, 6.1, 1.45, 0, .75 - .04 * i, dec=.3, rx=PI / 2)
for i in range(5): put('ratchet_wrench', -1.15 + i * .11, 6.08, 1.62, 0, 1. - .08 * i, dec=.3)
for i in range(3): put('Drill_01', -.6 + i * .25, 6.04, 1.6)
for i in range(7): cyl([oran, black, blue][i % 3], .014, .1, -2.2 + i * .08, 6.1, 1.28, seg=8, bev=0); cyl(alu, .004, .12, -2.2 + i * .08, 6.1, 1.2, seg=6, bev=0)
box(alu, 1.9, .012, .012, -1.35, 6.11, 1.34, .003); tube(black, [(-.35 + .16 * math.cos(a / 3), 6.09, 1.25 + .12 * math.sin(a / 3)) for a in range(19)], .012, res=4)
put('metal_tool_chest', -5.15, 5.7, .985, dec=.35); put('metal_toolbox', -4.3, 5.65, .985, .2, dec=.5); put('Drill_01', -3.75, 5.6, .985, .6); put('medical_box', .55, 5.8, .985, -.1)
for i in range(5): put('lubricant_spray', -2.9 + i * .09, 5.88, .985, i, 1.25, dec=.3)
put('oil_tin', -2.3, 5.85, .985, .3, 1.2); put('oil_tin', -2.12, 5.9, .985, 1.2, 1.2); put('industrial_pastic_container', 1.25, 5.75, .985, PI / 2, .75, dec=.5)
for i in range(6): put('combination_wrench', -1.9 + i * .09, 5.6, .99, .1 * i, .6)
S1, S2, S3 = [mat(f'scr{i}', r=.3, img=f'scr{i}.png', em=1.7) for i in (1, 2, 3)]
box(black, .36, .25, .018, 0, 5.62, .985, .004); box(black, .36, .016, .24, 0, 5.76, 1.0, .004, rx=-.25); plane(S3, .33, .2, (0, 5.742, 1.12), (PI / 2 - .25, 0, 0), EMIT)
for x, s in ((-.1, S2), (1.35, S1)): box(black, 1.38, .06, .8, x, 6.02, 1.3, .012); plane(s, 1.32, .745, (x, 5.986, 1.7), g=EMIT); box(steel, .1, .12, .1, x, 6.12, 1.65, bev=0)
# Kommandopult
box(anth, 2.3, .75, .06, 3.85, 4.9, 1.02, .012); box(oran, 2.32, .05, .1, 3.85, 4.52, .98, .01); box(anth, 2.1, .03, .7, 3.85, 5.2, .25, .005)
for x in (2.8, 4.9): box(anth, .08, .66, 1.02, x, 4.92, 0, .01)
for i, s in enumerate((S1, S3, S2)):
    x = 3.1 + i * .75; r = (1 - i) * -.22; y = 4.99 - abs(i - 1) * .06
    box(black, .7, .045, .43, x, y, 1.22, .01, rz=r); plane(s, .66, .385, (x + .027 * math.sin(r), y - .027 * math.cos(r), 1.435), (PI / 2, 0, r), EMIT)
    cyl(steel, .02, .2, x, 5.05, 1.14); box(steel, .2, .14, .015, x, 5.02, 1.08, bev=0)
for x in (3.1, 3.9, 4.5): box(black, .4, .13, .02, x, 4.68, 1.08, .005)
put('metal_stool_01', 3.2, 4.15, 0, .4, dec=.35); put('metal_stool_01', 4.55, 4.1, 0, 1.4, dec=.7)
# Reifenregal, Stapel mit Heizdecken, Reifenwagen
RX = -7.55
for x in (RX - 1.5, RX, RX + 1.5):
    for y in (5.2, 5.85): box(anth, .05, .05, 2.5, x, y, 0, bev=0)
for z in (.12, .95, 1.78):
    for y in (5.25, 5.8): tube(oran, [(RX - 1.5, y, z + .04), (RX + 1.5, y, z + .04)], .025, res=6)
    for i in range(4): rad(RX - 1.11 + i * .74, 5.52, z + .06 + R0 - .02, (0, i * 1.3 + z, UPRIGHT))
stack(5.95, 4.9, 4); stack(6.1, 4.05, 4, rz=1); stack(5.75, 3.2, 3, rz=2); stack(-6.0, 3.9, 4, rz=.5); stack(-6.75, 4.15, 3, False)
n = len(PROPS)
for yy in (-.2, .2): tube(oran, [(-.75, yy, .2), (.75, yy, .2), (.75, yy, 1.0)], .022, res=6)
for xx in (-.75, 0, .75): tube(oran, [(xx, -.2, .2), (xx, .2, .2)], .02, res=6)
tube(oran, [(.75, -.2, 1.0), (.75, .2, 1.0)], .022, res=6)
for xx in (-.6, .6):
    for yy in (-.22, .22): cyl(rub, .08, .04, xx, yy, .08, rot=(PI / 2, 0, 0), seg=16)
for i in (-1, 1): rad(i * .36, 0, .22 + R0, (0, i, UPRIGHT))
rad(0, 0, .22 + R0 + .6, (0, .3, UPRIGHT)); group(n, -4.6, 2.2, 0, .5)
# Transportkisten
def case(x, y, z, w, d, h, rz=0):
    n = len(PROPS); box(black, w - .02, d - .02, h - .02, 0, 0, .01, .004)
    for a in (-1, 1):
        for b in (-1, 1): box(alu, .035, .035, h, a * (w / 2 - .015), b * (d / 2 - .015), 0, .004)
        for q in (0, h - .035): box(alu, w, .035, .035, 0, a * (d / 2 - .015), q, .004); box(alu, .035, d, .035, a * (w / 2 - .015), 0, q, .004)
        box(steel, .09, .02, .11, a * w * .28, -d / 2 - .006, h * .62, .004); box(steel, .14, .02, .1, a * w * .32, -d / 2 - .006, h * .28, .004)
    box(steel, w, .012, .02, 0, -d / 2, h * .66, bev=0); box(oran, w * .34, .006, h * .2, 0, -d / 2 - .004, h * .36, bev=0); group(n, x, y, z, rz)
case(-8.5, 3.3, 0, 1.2, .75, .8, PI / 2); case(-8.5, 3.35, .8, 1.1, .7, .55, PI / 2); case(-8.45, 1.7, 0, 1.3, .8, .95, PI / 2); case(-8.5, .1, 0, 1.0, .75, .65, PI / 2); case(-8.5, .1, .65, .8, .6, .4, PI / 2 + .1)
# Kleinteile
put('korean_fire_extinguisher_01', 2.35, 5.85, 0, 0, 1.15, dec=.35); put('korean_fire_extinguisher_01', 6.6, 1.75, 0, -1.2, 1.15); put('power_box_01', 2.35, 6.0, 1.5, dec=.4)
put('ladder_sectioned_01', -5.85, 5.95, 0, 0, 1.2, dec=.35, rx=-.12); put('plastic_broom', 5.3, 5.9, 0, .1, 1.1, dec=.25, rx=-.15)
put('metal_jerrycan', 5.1, 5.6, 0, .2, dec=.15); put('metal_jerrycan', 4.75, 5.75, 0, -.1); put('industrial_pastic_container', 6.55, 5.6, 0, 0, 1.1)
put('security_camera_01', 6.6, 5.9, 3.2, .6, dec=.4); put('security_camera_01', -9.2, 5.9, 3.3, -.6); put('tool_cart', -3.9, 3.75, 0, .25, .85, dec=.25); put('metal_toolbox', -4.0, 3.75, .81, .4, .9); put('Drill_01', -3.65, 3.7, .81, 2.)
# Wagenheber
n = len(PROPS)
for yy in (-.17, .17): box(oran, 1.15, .05, .09, 0, yy, .06, .01)
box(oran, .4, .36, .1, -.35, 0, .07, .015); cyl(black, .09, .04, .45, 0, .2); tube(steel, [(.45, 0, .18), (.1, 0, .16)], .04, res=8); tube(black, [(-.45, 0, .15), (-1.35, 0, .95)], .02, res=8); tube(rub, [(-1.35, -.16, .95), (-1.35, .16, .95)], .022, res=8)
for a in (-.48, .48):
    for yy in (-.21, .21): cyl(rub, .065, .04, a, yy, .065, rot=(PI / 2, 0, 0), seg=16)
group(n, 3.9, 1.6, 0, -.9)
# Schlagschrauber an Spiralschläuchen
for x, y, rz, c in ((-4.1, -.2, .4, oran), (4.4, 2.4, 2.4, oran), (-3.2, 4.5, 1, blue)):
    tube(c, [(x + .11 * math.cos(a * .7) * (1 - a / 190), y + .11 * math.sin(a * .7) * (1 - a / 190), 4.0 - a * .0165) for a in range(120)] + [(x, y, 1.75)], .012, res=4)
    n = len(PROPS); cyl(oran, .055, .2, 0, 0, 0, rot=(0, PI / 2, 0)); cyl(black, .062, .05, -.11, 0, 0, rot=(0, PI / 2, 0)); cyl(steel, .03, .1, .14, 0, 0, rot=(0, PI / 2, 0)); box(black, .05, .045, .17, -.04, 0, -.2, .012); group(n, x, y, 1.62, rz)
# Bodenmarkierung
for s in (-1, 1): plane(oran, .08, 6.4, (s * 3.15, 0, .004), (0, 0, 0), SHELL); plane(oran, 6.38, .08, (0, s * 3.2, .004), (0, 0, 0), SHELL); plane(light, .05, 6.1, (s * 3.0, 0, .004), (0, 0, 0), SHELL)
for i in range(44): plane(oran if i % 2 else black, .22, .3, (X1 - .45, -8.6 + i * .3, .004), (0, 0, 0), SHELL)

# ================================================================ Mechaniker
PEOPLE = [o for o in sc.objects if o.type == 'MESH' and 'hipoly' in o.name]; sc.frame_set(20)
for name, (x, y, r) in {'person_0': (-2.75, 4.95, PI), 'person_1': (2.35, 3.75, -.35), 'person_2': (4.75, 3.2, -.75)}.items():
    a = bpy.data.objects[name]; e = bpy.data.objects.new('halter_' + name, None); col.objects.link(e); a.parent = e; e.rotation_euler = (0, 0, r); bpy.context.view_layer.update()
    o = next(q for q in PEOPLE if q.parent == a or any(m.type == 'ARMATURE' and m.object == a for m in q.modifiers)); ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); P = [ev.matrix_world @ v.co for v in ev.data.vertices]
    e.location = (x - (min(p.x for p in P) + max(p.x for p in P)) / 2, y - (min(p.y for p in P) + max(p.y for p in P)) / 2, 0)

# ================================================================ Licht und Vorschau
def area(x, y, z, w, h, e, c=(1, .97, .93), rot=(0, 0, 0)):
    l = bpy.data.lights.new('a', 'AREA'); l.shape = 'RECTANGLE'; l.size = w; l.size_y = h; l.energy = e; l.color = c
    o = bpy.data.objects.new('a', l); o.location = (x, y, z); o.rotation_euler = rot; col.objects.link(o); o.visible_camera = False; o.visible_glossy = False
area(0, 0, 3.95, 8, 7.5, 420); area(-1.5, 5.0, 4.3, 11, .5, 150); area(-7.4, 0, 4.3, .5, 9, 110); area(0, -9, 4.3, 10, 6, 160); area(X1 + 14, -4, 9, 22, 30, 2600, (1, .72, .5), (0, .5, 0))
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (.10, .13, .2, 1)
print('DREIECKE', sorted(((TRI[k] * sum(o.name.split('.')[0] == k for o in PROPS), k) for k in TRI), reverse=True)[:14], 'rad', sum(len(p.vertices) - 2 for p in WH.polygons) * sum(o.data == WH for o in PROPS))
for g, os_ in (('shell', SHELL), ('props', PROPS), ('emit', EMIT)):
    print('TEILE', g, len(os_), sum(len(o.data.polygons) for o in os_))
    for o in os_: o['g'] = g
sc.render.engine = 'CYCLES'; pr = bpy.context.preferences.addons['cycles'].preferences
for t in ('OPTIX', 'HIP', 'ONEAPI', 'CUDA'):
    try:
        pr.compute_device_type = t; pr.refresh_devices()
        if any(d.type == t for d in pr.devices):
            for d in pr.devices: d.use = d.type == t
            sc.cycles.device = 'GPU'; print('GPU', t, [d.name for d in pr.devices if d.use]); break
    except Exception: pass
sc.view_settings.view_transform = 'AgX'; sc.cycles.use_denoising = True; sc.cycles.samples = 48
bpy.ops.wm.save_as_mainfile(filepath=S + '/gar/garage.blend')
c = bpy.data.cameras.new('cam'); c.sensor_fit = 'VERTICAL'; c.angle = math.radians(32); co = bpy.data.objects.new('cam', c); col.objects.link(co); sc.camera = co
co.location = (-3.6, -7.6, 1.5); co.rotation_euler = (Vector((0, 0, .62)) - co.location).to_track_quat('-Z', 'Y').to_euler(); c.shift_x = -.16
sc.render.resolution_x = 1280; sc.render.resolution_y = 720; sc.render.filepath = S + '/gar/prev.png'; bpy.ops.render.render(write_still=True)
