"""Bereitet ein von Sketchfab geladenes Rennauto (GLB) fürs Spiel auf. Räder und Reifen werden an der Form erkannt.
Aufruf: blender -b --factory-startup --python-exit-code 1 --python tools/prepare_gt3.py -- <id> <quelle.glb> public/models
Einstellungen je Auto in tools/cars.json: length (m), front (+1/-1: Nase im Modell), drop/paint/livery/glass/tail/head/caliper und roles (Muster auf Objekt|Material), yaw (Grad, falls schräg).
Ergebnis: <id>.glb, <id>_low.glb, <id>_far.glb, <id>.json und tools/preview/<id>.png zur Kontrolle."""
import bpy, bmesh, json, math, os, re, sys
import numpy as np
from mathutils import Matrix, Vector

cid, src, out = sys.argv[sys.argv.index("--") + 1:][:3]
here = os.path.dirname(os.path.abspath(__file__))
cfg = json.load(open(os.path.join(here, "cars.json"), encoding="utf8")).get(cid, {})
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
rx = lambda k, d=None: re.compile(cfg.get(k, d), re.I) if cfg.get(k, d) else None
tag = lambda o, m: o.name + "|" + (m.name if m else "-")
objs = [o for o in sc.objects if o.type == "MESH" and not o.name.startswith("Icosphere")]   # Knochensymbol des Blender-Imports
if cfg.get("yaw"):                               # Modell steht schräg: erst gerade rücken (Grad um die Hochachse)
    bpy.context.view_layer.update()
    for o in [o for o in sc.objects if not o.parent]:
        o.matrix_world = Matrix.Rotation(math.radians(cfg["yaw"]), 4, "Z") @ o.matrix_world
    bpy.context.view_layer.update()

# ---------- Lage: Nase nach -Y (glTF +Z), links = +X, Boden z = 0, Länge in Metern
pts = np.array([o.matrix_world @ v.co for o in objs for v in (o.data.vertices if cfg.get("yaw") else ())] or [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box])
lo, hi = pts.min(0), pts.max(0)
ax = 0 if hi[0] - lo[0] > hi[1] - lo[1] else 1
k = cfg.get("length", 4.6) / (hi[ax] - lo[ax])
turn = {(1, -1): 0, (1, 1): math.pi, (0, 1): -math.pi / 2, (0, -1): math.pi / 2}[(ax, cfg.get("front", -1))]
norm = Matrix.Rotation(turn, 4, "Z") @ Matrix.Scale(k, 4) @ Matrix.Translation(-Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2])))
drop = rx("drop", r"shadow|ground|floor_?plane|backdrop")
work = []
for o in objs:
    if o.data.users > 1:
        o.data = o.data.copy()
    M = norm @ o.matrix_world
    o.data.transform(M)
    if M.determinant() < 0:
        o.data.flip_normals()
    o.parent = None
    o.matrix_world = Matrix.Identity(4)
    if len(o.data.polygons) and not all(drop.search(tag(o, m)) for m in (o.data.materials or [None])):
        work.append(o)

# ---------- Zusammenhängende Stücke je Objekt
def islands(me):
    n = len(me.vertices)
    co = np.empty(n * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(n, 3)
    _, idx = np.unique(np.round(co, 4), axis=0, return_inverse=True); idx = idx.ravel()
    ed = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get("vertices", ed); ed = idx[ed.reshape(-1, 2)]
    lab = np.arange(idx.max() + 1)
    while True:                                   # kleinste Nummer wandert über die Kanten
        a = lab.copy()
        m = np.minimum(a[ed[:, 0]], a[ed[:, 1]])
        np.minimum.at(a, ed[:, 0], m); np.minimum.at(a, ed[:, 1], m)
        a = a[a]
        if (a == lab).all():
            break
        lab = a
    return co, lab[idx]
data = []
for o in work:
    me = o.data
    co, lab = islands(me)
    start = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get("loop_start", start)
    lv = np.empty(len(me.loops), np.int32); me.loops.foreach_get("vertex_index", lv)
    pl = lab[lv[start]]
    order = np.argsort(lab, kind="stable"); ids, first = np.unique(lab[order], return_index=True)
    mn = np.minimum.reduceat(co[order], first); mx = np.maximum.reduceat(co[order], first)
    data.append((o, pl, ids, mn, mx))

# ---------- Räder: runde Teile in der Seitenansicht, bodennah, außen. Reifen sind oft in Flanken und Lauffläche zerlegt.
rings = []
for o, pl, ids, mn, mx in data:
    d, c = mx - mn, (mn + mx) / 2
    ok = (np.abs(d[:, 1] - d[:, 2]) < 0.05) & (d[:, 2] > 0.38) & (d[:, 2] < 0.82) & (d[:, 0] < 0.46) & (mn[:, 2] < 0.16) & (np.abs(c[:, 0]) > 0.5)
    rings += [(c[i], d[i]) for i in np.where(ok)[0]]
assert rings, "Keine Räder erkannt"
hub = {}
for at, sg in (("f", -1), ("r", 1)):
    l = [(c, d) for c, d in rings if c[1] * sg > 0.5]
    assert l, "Räder fehlen: " + at
    c0 = max(l, key=lambda q: q[1][2])[0]
    l = [(c, d) for c, d in l if math.hypot(c[1] - c0[1], c[2] - c0[2]) < 0.04]
    big = max(d[2] for _, d in l)
    x0, x1 = min(abs(c[0]) - d[0] / 2 for c, d in l), max(abs(c[0]) + d[0] / 2 for c, d in l)
    hub[at] = {"x": float((x0 + x1) / 2), "y": float(c0[1]), "z": float(c0[2]), "r": float(big / 2), "w": float(x1 - x0), "left": any(c[0] > 0 for c, _ in l)}
print("RÄDER", json.dumps(hub))

# ---------- Werkstoffe
glassR = rx("glass", r"glass|window|windscreen|windshield|vidro|vetro|verre")
paintR, tailR, headR, calR = rx("paint"), rx("tail", r"tail_?li|rear_?li|brake_?li|stop_?li|red_?glass"), rx("head", r"head_?li(ght)?_?(bulb|led|emis)"), rx("caliper", r"calip")
opaque = rx("opaque")
lightR = rx("lights")                            # Lampen mit Textur: vordere und hintere Flächen werden getrennt leuchten
liveryR, extra = rx("livery"), {k: re.compile(v, re.I) for k, v in cfg.get("roles", {}).items()}
roles = {}
def bsdf(m):
    return next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if m and m.node_tree else None
for m in bpy.data.materials:
    b = bsdf(m)
    if b:
        for key in ("Transmission Weight", "Transmission"):
            if key in b.inputs:
                if b.inputs[key].default_value > 0.4:
                    roles[m.name] = "glass"
                b.inputs[key].default_value = 0
                for l in list(b.inputs[key].links):
                    m.node_tree.links.remove(l)
def role(o, m):
    n = tag(o, m)
    if paintR and paintR.search(n): return "paint"
    if liveryR and liveryR.search(n): return "livery"          # Teamlackierung: behält ihre Textur, im Spiel umfärbbar
    for name, r in extra.items():
        if r.search(n): return name
    if tailR.search(n): return "tail"
    if headR.search(n): return "head"
    if m and not (opaque and opaque.search(n)) and (roles.get(m.name) == "glass" or glassR.search(m.name)): return "glass"
    return None
made = {}
def use(o, m):
    if lightR and lightR.search(tag(o, m)): return m      # wird unten nach vorn/hinten geteilt
    r = role(o, m)
    if r == "tail" and m and bsdf(m) and bsdf(m).inputs["Base Color"].links:   # Textur behalten
        r = None
    if r == "livery":
        made.setdefault(r, m).name = "livery"
        return made[r]
    if r:
        return made.get(r) or made.setdefault(r, bpy.data.materials.new(r))
    if m and not m.name.startswith("k_"):
        m.name = "k_" + m.name
    return m

def lamps(c, m, i):
    """Lampenwerkstoff in head_tex (Nase) und tail_tex (Heck) teilen"""
    for name, front in (("head_tex", True), ("tail_tex", False)):
        key = (name, m.name)
        if key not in made:
            made[key] = m.copy(); made[key].name = name
        c.materials.append(made[key]); j = len(c.materials) - 1
        for p in c.polygons:
            if p.material_index == i and (p.center.y < 0) == front: p.material_index = j

# ---------- Lenkrad: alle Stücke, die ganz in der Box [links, hoch, vorn, halbe Breite, halbe Höhe, halbe Tiefe] liegen
sw = cfg.get("wheel")
# ---------- Zerlegen: Karosserie, Räder, Bremssättel
nodes = {}
for o, pl, ids, mn, mx in data:
    where = np.zeros(len(ids), np.int8)          # 0 body, 1 wheel_f, 2 wheel_r, 3 brake_f, 4 brake_r, 9 weg
    for j, at in enumerate(("f", "r")):
        h = hub[at]
        for sd in (1, -1):
            a, b = sorted((sd * (h["x"] - h["w"] / 2 - 0.10), sd * (h["x"] + h["w"] / 2 + 0.05)))
            t = h["r"] + 0.03
            hit = (mn[:, 0] > a) & (mx[:, 0] < b) & (mn[:, 1] > h["y"] - t) & (mx[:, 1] < h["y"] + t) & (mn[:, 2] > h["z"] - t) & (mx[:, 2] < h["z"] + t)
            keep = (sd > 0) == h["left"]
            where[hit] = (1 + j) if keep else 9
            if calR.search(tag(o, o.data.materials[0] if o.data.materials else None)):
                where[hit & keep] = 3 + j if keep else 9
    if sw:
        lo_, hi_ = (sw[0] - sw[3], -sw[2] - sw[5], sw[1] - sw[4]), (sw[0] + sw[3], -sw[2] + sw[5], sw[1] + sw[4])
        where[(mn > lo_).all(1) & (mx < hi_).all(1)] = 5
    poly = where[np.searchsorted(ids, pl)]
    mats = [use(o, m) for m in o.data.materials] or [None]
    for v, name in ((0, "body"), (1, "wheel_f"), (2, "wheel_r"), (3, "brake_f"), (4, "brake_r"), (5, "steer")):
        if not (poly == v).any():
            continue
        c = o.data.copy()
        if (poly != v).any():
            bm = bmesh.new(); bm.from_mesh(c); bm.faces.ensure_lookup_table()
            bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.where(poly != v)[0]], context="FACES")
            bm.to_mesh(c); bm.free()
        for i, m in enumerate(mats):
            if len(c.materials) > i: c.materials[i] = m
        for i, m in enumerate(mats):
            if m and lightR and lightR.search(tag(o, o.data.materials[i])): lamps(c, m, i)
        n = bpy.data.objects.new(name, c); sc.collection.objects.link(n)
        nodes.setdefault(name, []).append(n)
for o in [o for o in sc.objects if not any(o in l for l in nodes.values())]:
    bpy.data.objects.remove(o, do_unlink=True)
assert {"wheel_f", "wheel_r"} <= set(nodes), "Räder unvollständig: " + str(list(nodes))

info = {"length": cfg.get("length", 4.6), "pivots": {}, "wheels": {}}
for at, h in hub.items():
    info["wheels"][at] = {"x": round(h["x"], 4), "z": round(-h["y"], 4), "r": round(h["r"], 4), "w": round(h["w"], 4), "camber": 0, "y": round(h["r"], 4), "was": round(h["z"], 4)}

def join(l):
    bpy.ops.object.select_all(action="DESELECT")
    for n in l: n.select_set(True)
    bpy.context.view_layer.objects.active = l[0]
    if len(l) > 1: bpy.ops.object.join()
    return bpy.context.view_layer.objects.active
final = {}
for name, l in nodes.items():
    for n in l:
        while len(n.data.uv_layers) > 1: n.data.uv_layers.remove(n.data.uv_layers[-1])
        if n.data.uv_layers: n.data.uv_layers[0].name = "UVMap"
        for a in [a.name for a in n.data.color_attributes]: n.data.color_attributes.remove(n.data.color_attributes[a])
    o = final[name] = join(l); o.name = name
    if name == "steer":                          # Drehpunkt = Mitte, Achse = kürzeste Ausdehnung
        v = np.array([p.co for p in o.data.vertices]); c = (v.min(0) + v.max(0)) / 2
        w, e = np.linalg.eigh(np.cov((v - v.mean(0)).T)); a = e[:, 0] * (1 if e[1, 0] > 0 else -1)
        o.data.transform(Matrix.Translation(-Vector(c))); o.location = c
        info["pivots"]["steer"] = [round(float(q), 4) for q in (c[0], c[2], -c[1])]
        info["steer"] = [round(float(q), 4) for q in (a[0], a[2], -a[1])]
        print("LENKRAD", info["pivots"]["steer"], info["steer"], len(o.data.polygons))
    elif name != "body":
        h = hub[name[-1]]
        o.data.transform(Matrix.Translation(-Vector((h["x"] if h["left"] else -h["x"], h["y"], h["z"]))))
        if not h["left"]:
            o.data.transform(Matrix.Rotation(math.pi, 4, "Z"))

tris = lambda: sum(len(p.vertices) - 2 for o in final.values() for p in o.data.polygons)
def thin(goal, wheel_share=0.22):
    """Ausdünnen je Werkstoff, Nähte vorher verschweißen, damit keine Löcher entstehen"""
    for name, o in final.items():
        n = sum(len(p.vertices) - 2 for p in o.data.polygons)
        want = goal * (wheel_share / 2 if name.startswith("wheel") else 0.02 if name.startswith("brake") else 1 - wheel_share)
        if n <= want * 1.05: continue
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=4e-5)
        bm.to_mesh(o.data); bm.free()
        if o.data.has_custom_normals:
            with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o]):
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
        box = [(min(v.co[i] for v in o.data.vertices), max(v.co[i] for v in o.data.vertices)) for i in range(3)]
        d = o.modifiers.new("thin", "DECIMATE"); d.ratio = want / n; d.use_collapse_triangulate = True
        bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier="thin")
        for v in o.data.vertices: v.co = [min(b, max(a, c)) for c, (a, b) in zip(v.co, box)]
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
def shrink(px):
    # Farb- und Graubilder ohne Deckkraft lassen sich nach dem Skalieren sonst nicht als PNG sichern: als frisches Bild anlegen
    for img in list(bpy.data.images):
        if img.size[0] and not img.get("neu"):
            n = bpy.data.images.new(img.name + "_n", img.size[0], img.size[1], alpha=True)
            n.colorspace_settings.name = img.colorspace_settings.name
            n.alpha_mode = img.alpha_mode
            buf = np.empty(img.size[0] * img.size[1] * img.channels, np.float32); img.pixels.foreach_get(buf)
            if img.channels != 4:
                q = np.ones((img.size[0] * img.size[1], 4), np.float32); b = buf.reshape(-1, img.channels)
                q[:, :3] = b[:, :3] if img.channels >= 3 else b[:, :1]; buf = q.ravel()
            n.pixels.foreach_set(buf); n.file_format = "PNG"; n.update(); n.pack(); n["neu"] = 1
            img.user_remap(n); bpy.data.images.remove(img)
    big = {n.image for m in bpy.data.materials if m.name.startswith(("livery", "head_tex", "tail_tex")) and m.node_tree for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image}
    for img in bpy.data.images:
        lim = px if img in big or px <= 256 else px // 2       # nur die Lackierung braucht volle Schärfe
        if img.size[0] and max(img.size) > lim:
            f = lim / max(img.size); img.scale(max(1, int(img.size[0] * f)), max(1, int(img.size[1] * f)))
def export(name, q):
    bpy.ops.object.select_all(action="DESELECT")
    for o in final.values(): o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, name), export_format="GLB", use_selection=True, export_yup=True, export_apply=True, export_animations=False,
                              export_image_format="WEBP", export_image_quality=82, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                              export_draco_position_quantization=q, export_draco_normal_quantization=10, export_draco_texcoord_quantization=13)
raw = tris()
thin(cfg.get("full", 190000)); shrink(cfg.get("tex", 2048)); export(cid + ".glb", 15); info["tris"] = tris()
thin(cfg.get("low", 55000)); shrink(1024); export(cid + "_low.glb", 14); a = tris()
thin(cfg.get("far", 11000)); shrink(256); export(cid + "_far.glb", 13)
if "eye" in cfg:        # [links, hoch, vorn] in Metern: Augpunkt für die Cockpitkamera
    info["eye"] = cfg["eye"]
json.dump(info, open(os.path.join(out, cid + ".json"), "w"), indent=1)
print("OK", cid, "roh", raw, "voll", info["tris"], "leicht", a, "fern", tris(), "Teile", sorted(final))
print("WERKSTOFFE", sorted({m.name for o in final.values() for m in o.data.materials if m}))
