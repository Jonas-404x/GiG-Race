"""Überträgt die Bewegungen auf die Mechaniker und speichert people.blend."""
import bpy,os,math
from mathutils import Vector
S=os.environ['GARAGE_DIR']
bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene; sc.render.fps=30
chars=[('02','m101','m_work_mid'),('03','m102','m_idle_look_around_01'),('05','m104','m_crouch_idle')]
for n,(i,tex,an) in enumerate(chars):
    b=set(bpy.data.objects); bpy.ops.import_scene.fbx(filepath=f'{S}/rb/Construction_Male_{i}.fbx',use_anim=False); new=[o for o in bpy.data.objects if o not in b]
    arm=next(o for o in new if o.type=='ARMATURE'); ms=[o for o in new if o.type=='MESH']
    print('CHAR',i,[(o.name,[m.name for m in o.data.materials],len(o.data.polygons)) for o in ms],arm.name,tuple(arm.scale),len(arm.data.bones),[x.name for x in arm.data.bones][:4])
    b=set(bpy.data.objects); ba=set(bpy.data.actions); bpy.ops.import_scene.fbx(filepath=f'{S}/rb/{an}.max.fbx'); an_o=[o for o in bpy.data.objects if o not in b]
    acts=[a for a in bpy.data.actions if a not in ba]; print('ANIM',an,[(a.name,tuple(a.frame_range),[s.identifier for s in a.slots]) for a in acts][:0],[(o.name,o.type,tuple(round(x,3) for x in o.scale)) for o in an_o][:4])
    src=next((o for o in an_o if o.type=='ARMATURE'),None)
    if src: print('BONES gleich',len(set(x.name for x in src.data.bones)&set(x.name for x in arm.data.bones)),len(src.data.bones))
    f0,f1=[int(x) for x in src.animation_data.action.frame_range]; f1=min(f1,f0+300)
    arm.animation_data_clear(); arm.matrix_world=src.matrix_world.copy(); order=list(arm.data.bones); order=[x for x in arm.data.bones if not x.parent]; k0=0
    while k0<len(order): order+=list(order[k0].children); k0+=1
    for pb in arm.pose.bones: pb.rotation_mode='QUATERNION'
    last={}
    for f in range(f0,f1+1,3):
        sc.frame_set(f); bpy.context.view_layer.update(); M={}
        if f==f0: base=src.matrix_world.copy()
        rel=base.inverted()@src.matrix_world
        for bn in order:
            sp=src.pose.bones.get(bn.name); par=bn.parent
            m=(rel@sp.matrix).copy() if sp else None
            rest=(M[par.name]@par.matrix_local.inverted()@bn.matrix_local) if par else bn.matrix_local.copy()
            if m is None: m=rest
            elif par: m=m.to_quaternion().to_matrix().to_4x4(); m.translation=rest.translation
            else: t=m.translation.copy(); m=m.to_quaternion().to_matrix().to_4x4(); m.translation=t
            M[bn.name]=m
            kw=dict(parent_matrix=M[par.name],parent_matrix_local=par.matrix_local) if par else {}
            loc=bn.convert_local_to_pose(m,bn.matrix_local,invert=True,**kw); q=loc.to_quaternion(); pb=arm.pose.bones[bn.name]
            if bn.name in last and last[bn.name].dot(q)<0: q.negate()
            last[bn.name]=q; pb.rotation_quaternion=q; pb.keyframe_insert('rotation_quaternion',frame=f-f0+1)
            if not par: pb.location=loc.translation; pb.keyframe_insert('location',frame=f-f0+1)
    for o in an_o: bpy.data.objects.remove(o,do_unlink=True)
    arm.name='person_%d'%n; arm['tex']=tex
    for o in ms:
        for m in o.data.materials:
            k=m.name.lower(); f='head' if 'head' in k else 'cap' if 'helmet' in k else 'suit' if 'body' in k else None
            if not f: m.name=f'{tex}_belt'; m.diffuse_color=(.03,.03,.035,1); m.use_nodes=True; m.node_tree.nodes.clear(); q_=m.node_tree.nodes.new('ShaderNodeBsdfPrincipled'); z_=m.node_tree.nodes.new('ShaderNodeOutputMaterial'); m.node_tree.links.new(q_.outputs[0],z_.inputs[0]); q_.inputs['Base Color'].default_value=(.02,.02,.022,1); continue
            m.use_nodes=True; nt=m.node_tree; nt.nodes.clear(); out=nt.nodes.new('ShaderNodeOutputMaterial'); p=nt.nodes.new('ShaderNodeBsdfPrincipled'); t=nt.nodes.new('ShaderNodeTexImage')
            t.image=bpy.data.images.load(f'{S}/rb/{tex}_{f}.png'); nt.links.new(t.outputs[0],p.inputs['Base Color']); nt.links.new(p.outputs[0],out.inputs[0]); p.inputs['Roughness'].default_value={'head':.55,'cap':.3,'suit':.85}[f]
            m.name=f'{tex}_{f}'
    arm.location.x+=n*1.5+0
bpy.ops.wm.save_as_mainfile(filepath=S+'/gar/people.blend')
