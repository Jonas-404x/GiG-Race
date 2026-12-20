"""Backt das Licht der Garage und schreibt garage.glb, garage_licht.webp, garage.hdr und garage_leute.glb."""
import bpy, os, sys, math, numpy as np
S = os.environ['GARAGE_DIR']; OUT = S + '/gar/out/'; os.makedirs(OUT, exist_ok=True)
QUICK = 'quick' in sys.argv; LMAX = 6.0; TURN = .95
bpy.ops.wm.open_mainfile(filepath=S + '/gar/garage.blend'); sc = bpy.context.scene; vl = bpy.context.view_layer; sc.frame_set(20)
pr = bpy.context.preferences.addons['cycles'].preferences
for t in ('OPTIX', 'HIP', 'ONEAPI', 'CUDA'):
    try:
        pr.compute_device_type = t; pr.refresh_devices()
        if any(d.type == t for d in pr.devices):
            for d in pr.devices: d.use = d.type == t
            sc.cycles.device = 'GPU'; break
    except Exception: pass
def join(g):
    os_ = [o for o in sc.objects if o.type == 'MESH' and o.get('g') == g]; bpy.ops.object.select_all(action='DESELECT')
    for o in os_:
        o.data = o.data.copy(); o.data.name = g
        if o.data.uv_layers: o.data.uv_layers[0].name = 'UVMap'
        while len(o.data.uv_layers) > 1: o.data.uv_layers.remove(o.data.uv_layers[-1])
        while o.data.color_attributes: o.data.color_attributes.remove(o.data.color_attributes[0])
        o.select_set(True)
    vl.objects.active = os_[0]; bpy.ops.object.join(); o = vl.objects.active; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); o.name = g; return o
shell, props, emit = join('shell'), join('props'), join('emit')
def only(o): bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); vl.objects.active = o
b = sc.render.bake; b.use_pass_direct = True; b.use_pass_indirect = True; b.use_pass_color = False; b.margin = 6
sc.cycles.use_denoising = False; sc.cycles.sample_clamp_indirect = 2; sc.cycles.sample_clamp_direct = 8
emit.visible_diffuse = False                                          # Leuchtflächen rauschen; ihr Licht geben die Flächenlampen
# Metall hat keine diffuse Farbe: fürs Backen überall reines Weiß ohne Metall annehmen, Licht ist davon unabhängig
# 1 Raum: Lichtkarte in eigener UV
only(shell); uv = shell.data.uv_layers.new(name='Licht'); shell.data.uv_layers.active = uv
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=1.1, island_margin=.0015, area_weight=0, scale_to_bounds=False); bpy.ops.object.mode_set(mode='OBJECT')
N = 1024 if QUICK else 2048; img = bpy.data.images.new('licht', N, N, float_buffer=True)
metal = {}
for m in {m for o in (shell, props) for m in o.data.materials if m}:
    for n in m.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            metal[m.name] = n.inputs['Metallic'].default_value; i = n.inputs['Metallic']
            for l in list(i.links): m['_ml'] = l.from_node.name + '|' + l.from_socket.name; m.node_tree.links.remove(l)
            i.default_value = 0
for m in shell.data.materials:
    t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img; t.name = '_bake'; m.node_tree.nodes.active = t
sc.cycles.samples = 128 if QUICK else 1500; bpy.ops.object.bake(type='DIFFUSE')
a = np.empty(N * N * 4, 'f4'); img.pixels.foreach_get(a); a = a.reshape(N, N, 4); L = a[..., :3]; lit = L[L.max(2) > .01]
print('LICHT Raum', np.percentile(lit, [5, 50, 95, 99.5]).round(2))
for _ in range(3):                                                     # leichtes Entrauschen nur zwischen ähnlichen Nachbarn
    acc = L.copy(); w = np.ones(L.shape[:2] + (1,), 'f4')
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
        q = np.roll(L, (dx, dy), (0, 1)); k = np.exp(-((np.log(q + .02) - np.log(L + .02)) ** 2).sum(2, keepdims=True) * 30); acc += q * k; w += k
    L = acc / w
a[..., :3] = np.sqrt(np.clip(L / LMAX, 0, 1)); a[..., 3] = 1
im = bpy.data.images.new('licht_aus', N, N); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(a.ravel()); im.file_format = 'WEBP'; im.filepath_raw = OUT + 'garage_licht.webp'; im.save(quality=88)
for m in shell.data.materials: m.node_tree.nodes.remove(m.node_tree.nodes['_bake'])
shell.data.uv_layers.active = shell.data.uv_layers['UVMap']; shell.data.uv_layers['UVMap'].active_render = True
# 2 Dinge: Licht je Ecke
only(props); ca = props.data.color_attributes.new(name='Licht', type='FLOAT_COLOR', domain='CORNER'); props.data.color_attributes.active_color = ca
b.target = 'VERTEX_COLORS'; sc.cycles.samples = 64 if QUICK else 700; bpy.ops.object.bake(type='DIFFUSE'); b.target = 'IMAGE_TEXTURES'
ca = props.data.color_attributes['Licht']; n = len(ca.data); c = np.empty(n * 4, 'f4'); ca.data.foreach_get('color', c); c = c.reshape(n, 4); print('LICHT Dinge', np.percentile(c[:, :3], [5, 50, 95, 99.5]).round(2))
# Ecken desselben Punkts mit gleicher Normale mitteln: weniger Rauschen, weniger Punkte
vi = np.empty(n, 'i4'); props.data.loops.foreach_get('vertex_index', vi); nn = np.empty(n * 3, 'f4'); props.data.corner_normals.foreach_get('vector', nn); nn = np.round(nn.reshape(n, 3) * 8).astype('i4')
_, inv = np.unique(np.column_stack([vi, nn]), axis=0, return_inverse=True); inv = inv.ravel(); s = np.zeros((inv.max() + 1, 3)); np.add.at(s, inv, c[:, :3]); c[:, :3] = (s / np.bincount(inv)[:, None])[inv]
c[:, :3] = np.sqrt(np.clip(c[:, :3] / LMAX, 0, 1)); c[:, 3] = 1; ca.data.foreach_set('color', c.ravel().astype('f4'))
for m in bpy.data.materials:
    if m.name in metal:
        p = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'); p.inputs['Metallic'].default_value = metal[m.name]
        if '_ml' in m: a_, s_ = m['_ml'].split('|'); m.node_tree.links.new(m.node_tree.nodes[a_].outputs[s_], p.inputs['Metallic']); del m['_ml']
emit.visible_diffuse = True
# 3 Rundumbild für Spiegelungen im Lack, schon in Blickrichtung der Szene gedreht
c_ = bpy.data.cameras.new('rund'); c_.type = 'PANO'; c_.panorama_type = 'EQUIRECTANGULAR'; co = bpy.data.objects.new('rund', c_); sc.collection.objects.link(co); co.location = (0, 0, 1.0)
d = __import__('mathutils').Vector((math.cos(TURN), -math.sin(TURN), 0)); co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); sc.camera = co
r = sc.render; r.resolution_x, r.resolution_y = 512, 256; sc.cycles.samples = 256; sc.cycles.use_denoising = True; r.image_settings.file_format = 'HDR'; r.filepath = OUT + 'garage.hdr'; bpy.ops.render.render(write_still=True)
# 4 Ausgabe
for i in bpy.data.images:
    if i.size[0] > 512 and i.name.split('.')[0] not in ('wall', 'side', 'floor', 'crowd', 'pitwall') and i.source == 'FILE' and 'm10' not in i.name: i.scale(512, max(1, round(512 * i.size[1] / i.size[0])))
kw = dict(export_format='GLB', use_selection=True, export_image_format='WEBP', export_image_quality=82, export_yup=True, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6, export_draco_color_quantization=12, export_draco_position_quantization=14)
bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in (shell, props, emit)]
bpy.ops.export_scene.gltf(filepath=OUT + 'garage.glb', export_animations=False, export_vertex_color='ACTIVE', export_all_vertex_colors=True, **kw)
bpy.ops.object.select_all(action='DESELECT')
for o in sc.objects:
    if o.name.startswith(('person_', 'halter_')) or 'hipoly' in o.name: o.select_set(True)
sc.render.fps = 30
bpy.ops.export_scene.gltf(filepath=OUT + 'garage_leute.glb', export_animations=True, export_animation_mode='ACTIVE_ACTIONS', export_force_sampling=False, export_optimize_animation_size=True, **kw)
for f in os.listdir(OUT): print('DATEI', f, round(os.path.getsize(OUT + f) / 1e6, 2), 'MB')
bpy.ops.wm.save_as_mainfile(filepath=S + '/gar/fertig.blend')
