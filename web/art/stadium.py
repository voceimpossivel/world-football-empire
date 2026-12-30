# Cena de estádio da entrada e do menu, feita aqui: sem foto, marca ou modelo de terceiros.
# uso: python stadium.py LARGURA ALTURA AMOSTRAS SAIDA.png [tall]; precisa do pacote bpy (Blender) e numpy. Depois, finish.py.
import bpy, bmesh, numpy as np, math, sys
from mathutils import Vector
W,H,S,OUT=int(sys.argv[1]),int(sys.argv[2]),int(sys.argv[3]),sys.argv[4]
MODE=sys.argv[5] if len(sys.argv)>5 else 'wide'
rng=np.random.default_rng(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene; col=sc.collection
def obj(name,mesh): o=bpy.data.objects.new(name,mesh); col.objects.link(o); return o
def mesh(name,v,f):
    m=bpy.data.meshes.new(name); m.vertices.add(len(v)); m.vertices.foreach_set('co',np.asarray(v,np.float32).ravel())
    f=np.asarray(f,np.int32); k=f.shape[1]; m.loops.add(f.size); m.loops.foreach_set('vertex_index',f.ravel()); m.polygons.add(len(f)); m.polygons.foreach_set('loop_start',np.arange(0,f.size,k,dtype=np.int32)); m.update(calc_edges=True); return m
def mat(name,color=(1,1,1),rough=.5,emit=None,strength=0,**k):
    m=bpy.data.materials.new(name); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=(*color,1); b.inputs['Roughness'].default_value=rough
    if emit: b.inputs['Emission Color'].default_value=(*emit,1); b.inputs['Emission Strength'].default_value=strength
    for a,v in k.items(): b.inputs[a].default_value=v
    return m
# --- bola: 32 gomos com costura
R=.11
bm=bmesh.new(); bmesh.ops.create_icosphere(bm,subdivisions=1,radius=1)
bmesh.ops.bevel(bm,geom=bm.verts[:],offset=100/3,offset_type='PERCENT',affect='VERTICES',segments=1,profile=.5)
me=bpy.data.meshes.new('ball'); 
for f in bm.faces: f.material_index=1 if len(f.verts)==5 else 0; f.smooth=True
bm.to_mesh(me); print('gomos',len(bm.faces)); ball=obj('ball',me)
def panel(name,c):
    m=mat(name,c,.32,**{'Coat Weight':.35,'Coat Roughness':.2}); n=m.node_tree; b=n.nodes['Principled BSDF']
    co=n.nodes.new('ShaderNodeTexCoord'); v=n.nodes.new('ShaderNodeTexVoronoi'); v.inputs['Scale'].default_value=95; bu=n.nodes.new('ShaderNodeBump'); bu.inputs['Strength'].default_value=.22; bu.inputs['Distance'].default_value=.02
    ns=n.nodes.new('ShaderNodeTexNoise'); ns.inputs['Scale'].default_value=5; ns.inputs['Detail'].default_value=8; mx=n.nodes.new('ShaderNodeMixRGB'); mx.blend_type='MULTIPLY'; mx.inputs[0].default_value=.35; mx.inputs[1].default_value=(*c,1)
    l=n.links; l.new(co.outputs['Object'],v.inputs['Vector']); l.new(v.outputs['Distance'],bu.inputs['Height']); l.new(bu.outputs['Normal'],b.inputs['Normal']); l.new(co.outputs['Object'],ns.inputs['Vector']); l.new(ns.outputs[0],mx.inputs[2]); l.new(mx.outputs[0],b.inputs['Base Color']); return m
me.materials.append(panel('white',(.86,.87,.88))); me.materials.append(panel('dark',(.012,.018,.035)))
for kind,kw in [('EDGE_SPLIT',dict(split_angle=0)),('SUBSURF',dict(subdivision_type='SIMPLE',levels=4,render_levels=4)),('CAST',dict(factor=1,cast_type='SPHERE')),('SOLIDIFY',dict(thickness=.055,offset=1)),('SUBSURF',dict(levels=2,render_levels=2))]:
    m=ball.modifiers.new(kind+str(len(ball.modifiers)),kind)
    for a,v in kw.items(): setattr(m,a,v)
ball.scale=(R/1.045,)*3; ball.location=(0,0,R+.004); ball.rotation_euler=(.42,.3,.5)
# --- gramado
def lines(n,pos):
    """Tinta branca: linha que passa sob a bola e segue para o fundo."""
    a=math.radians(-24); l=n.links
    d=n.nodes.new('ShaderNodeVectorMath'); d.operation='DOT_PRODUCT'; d.inputs[1].default_value=(math.cos(a),-math.sin(a),0); l.new(pos,d.inputs[0])
    ab=n.nodes.new('ShaderNodeMath'); ab.operation='ABSOLUTE'; l.new(d.outputs['Value'],ab.inputs[0]); lt=n.nodes.new('ShaderNodeMath'); lt.operation='LESS_THAN'; lt.inputs[1].default_value=.062; l.new(ab.outputs[0],lt.inputs[0]); return lt.outputs[0]
def grassmat(name,dark,light,trans):
    m=mat(name,light,.5); n=m.node_tree; b=n.nodes['Principled BSDF']; l=n.links; b.inputs['Specular IOR Level'].default_value=.35
    if trans: b.inputs['Subsurface Weight'].default_value=.0; b.inputs['Transmission Weight'].default_value=.0
    g=n.nodes.new('ShaderNodeNewGeometry'); s=n.nodes.new('ShaderNodeSeparateXYZ'); l.new(g.outputs['Position'],s.inputs[0])
    w=n.nodes.new('ShaderNodeMath'); w.operation='SINE'; mu=n.nodes.new('ShaderNodeMath'); mu.operation='MULTIPLY'; mu.inputs[1].default_value=math.pi/5.5; l.new(s.outputs['Y'],mu.inputs[0]); l.new(mu.outputs[0],w.inputs[0]); gt=n.nodes.new('ShaderNodeMath'); gt.operation='GREATER_THAN'; gt.inputs[1].default_value=0; l.new(w.outputs[0],gt.inputs[0])
    ns=n.nodes.new('ShaderNodeTexNoise'); ns.inputs['Scale'].default_value=9; ns.inputs['Detail'].default_value=6; l.new(g.outputs['Position'],ns.inputs['Vector'])
    c1=n.nodes.new('ShaderNodeMixRGB'); c1.inputs[1].default_value=(*dark,1); c1.inputs[2].default_value=(*light,1); l.new(ns.outputs[0],c1.inputs[0])
    c2=n.nodes.new('ShaderNodeMixRGB'); c2.blend_type='MULTIPLY'; c2.inputs[2].default_value=(.52,.6,.5,1); l.new(c1.outputs[0],c2.inputs[1]); l.new(gt.outputs[0],c2.inputs[0])
    c3=n.nodes.new('ShaderNodeMixRGB'); c3.inputs[2].default_value=(.8,.82,.8,1); l.new(c2.outputs[0],c3.inputs[1]); l.new(lines(n,g.outputs['Position']),c3.inputs[0]); l.new(c3.outputs[0],b.inputs['Base Color']); return m
ground=obj('ground',mesh('g',[(-70,-6,0),(70,-6,0),(70,46,0),(-70,46,0)],[(0,1,2,3)])); ground.data.materials.append(grassmat('soil',(.012,.05,.012),(.03,.11,.022),0))
blade=grassmat('blade',(.045,.18,.03),(.13,.36,.06),1)
def patch(n,size,hmin,hmax,wid):
    x=rng.uniform(-size/2,size/2,n); y=rng.uniform(-size/2,size/2,n); a=rng.uniform(0,2*np.pi,n); h=rng.uniform(hmin,hmax,n); lean=rng.uniform(.15,.75,n)*h; b=rng.uniform(0,2*np.pi,n)
    dx,dy=np.cos(a)*wid,np.sin(a)*wid; lx,ly=np.cos(b)*lean,np.sin(b)*lean; z=np.zeros(n)
    v=np.stack([np.stack([x-dx,y-dy,z],1),np.stack([x+dx,y+dy,z],1),np.stack([x+lx*.4+dx*.8,y+ly*.4+dy*.8,h*.62],1),np.stack([x+lx*.4-dx*.8,y+ly*.4-dy*.8,h*.62],1),np.stack([x+lx,y+ly,h],1)],1).reshape(-1,3)
    i=np.arange(n)*5; t=np.concatenate([np.stack([i,i+1,i+2],1),np.stack([i,i+2,i+3],1),np.stack([i+3,i+2,i+4],1)]); m=mesh('p',v,t); m.materials.append(blade); m.polygons.foreach_set('use_smooth',np.ones(len(t),bool)); return m
near=[patch(17000,.5,.014,.03,.0011) for _ in range(3)]; mid=[patch(9000,2,.016,.034,.0035) for _ in range(2)]
for ix in range(-7,8):
    for iy in range(-4,9):
        o=obj('n',near[rng.integers(3)]); o.location=(ix*.5,iy*.5,0); o.rotation_euler[2]=rng.integers(4)*math.pi/2
for ix in range(-9,10):
    for iy in range(0,14):
        o=obj('m',mid[rng.integers(2)]); o.location=(ix*2,5.2+iy*2,0); o.rotation_euler[2]=rng.integers(4)*math.pi/2
# amassa a grama sob a bola
# --- arquibancada em arco, torcida, placas e cobertura
def arc(r,z,n=160,a0=-1.25,a1=1.25): a=np.linspace(a0,a1,n); return np.stack([np.sin(a)*r*1.25,np.cos(a)*r-14,np.full(n,z)],1)
def strip(name,r0,z0,r1,z1,m):
    a,b=arc(r0,z0),arc(r1,z1); n=len(a); v=np.concatenate([a,b]); i=np.arange(n-1); o=obj(name,mesh(name,v,np.stack([i,i+1,i+1+n,i+n],1))); o.data.materials.append(m); return o
concrete=mat('concrete',(.02,.03,.05),.8)
strip('low',58,1.2,76,8.2,concrete); strip('wall',76,8.2,76.1,11,mat('w',(.02,.03,.055),.5)); strip('up',74,11,96,21,concrete); strip('roof',72,23.6,104,25,mat('roof',(.012,.016,.03),.5)); strip('fascia',72,23.1,72,23.6,mat('fascia',(.02,.03,.06),.4,(.2,.42,1),2.2)); strip('ribbon',73.8,10.1,73.8,10.6,mat('rib',(0,0,0),.4,(1,.55,.04),2.4))
def crowd(r0,z0,r1,z1,rows,name):
    P=[];
    for k in range(rows):
        t=(k+.3)/rows; r=r0+(r1-r0)*t; z=z0+(z1-z0)*t+.55; a=np.arange(-1.2,1.2,.55/r)+rng.uniform(-.1,.1)/r; a=a[rng.random(len(a))>.07]; j=rng.normal(0,.12,(len(a),2)); P.append(np.stack([np.sin(a)*r*1.25+j[:,0],np.cos(a)*r-14,np.full(len(a),z)+j[:,1]],1))
    P=np.concatenate(P); n=len(P); o=np.array([[0,0,.42],[.2,0,0],[0,.2,0],[-.2,0,0],[0,-.2,0],[0,0,-.42]]); v=(P[:,None]+o[None]).reshape(-1,3); f=np.array([[0,1,2],[0,2,3],[0,3,4],[0,4,1],[5,2,1],[5,3,2],[5,4,3],[5,1,4]]); t=(np.arange(n)[:,None,None]*6+f[None]).reshape(-1,3)
    pal=np.array([[.75,.78,.85],[.85,.5,.03],[.5,.04,.03],[.03,.06,.2],[.05,.05,.07],[.35,.2,.13]]); c=pal[rng.choice(6,n,p=[.16,.12,.12,.26,.26,.08])]*rng.uniform(.4,1.15,(n,1)); flash=rng.random(n)>.9955; c[flash]=[60,66,80]
    m=mesh(name,v,t); at=m.color_attributes.new('c','FLOAT_COLOR','POINT'); at.data.foreach_set('color',np.concatenate([np.repeat(c,6,0),np.ones((n*6,1))],1).astype(np.float32).ravel()); m.materials.append(people); obj(name,m); print(name,n)
people=mat('people',rough=.8); nt=people.node_tree; at=nt.nodes.new('ShaderNodeAttribute'); at.attribute_name='c'; b=nt.nodes['Principled BSDF']; nt.links.new(at.outputs['Color'],b.inputs['Base Color']); nt.links.new(at.outputs['Color'],b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value=.10
crowd(58.5,1.4,76,8.2,22,'c1'); crowd(74.6,11.3,95,20.6,26,'c2')
for i,(c,s) in enumerate([((.012,.05,.3),.5),((1,.4,.02),.8)]):
    m=mat(f'led{i}',(0,0,0),.4,c,s); a=np.sort(np.concatenate([np.linspace(-1.2,1.2,14),np.linspace(-1.2,1.2,14)+.026]))
    for k in range(1-i,27,2):
        p=[(math.sin(t)*52*1.25,math.cos(t)*52-14) for t in (a[k],a[k+1])]; o=obj('led',mesh('led',[(p[0][0],p[0][1],.05),(p[1][0],p[1][1],.05),(p[1][0],p[1][1],1.0),(p[0][0],p[0][1],1.0)],[(0,1,2,3)])); o.data.materials.append(m)
# --- refletores
lampm=mat('lamp',(0,0,0),.4,(1,.96,.88),160)
disc=bpy.data.meshes.new('disc'); bm=bmesh.new(); bmesh.ops.create_circle(bm,cap_ends=True,segments=20,radius=.36); bm.to_mesh(disc); disc.materials.append(lampm)
for a0 in (-.78,-.36,.36,.78):
    c=Vector((math.sin(a0)*71*1.25,math.cos(a0)*73-14,26.6)); to=(Vector((0,0,0))-c).normalized(); q=to.to_track_quat('-Z','Y') 
    for i in range(7):
        for j in range(3):
            o=obj('l',disc); o.location=c+q@Vector(((i-3)*2,(j-1)*1.9,0)); o.rotation_mode='QUATERNION'; o.rotation_quaternion=to.to_track_quat('Z','Y')
    L=bpy.data.lights.new('s','SPOT'); L.energy=60000; L.color=(1,.95,.88); L.shadow_soft_size=2.2; L.spot_size=1.2; L.spot_blend=.6; o=obj('s',L); o.location=c-Vector((0,1.5,0)); o.rotation_mode='QUATERNION'; o.rotation_quaternion=q
for loc,e,s,c in [((-2.4,-2.2,1.9),16,1.6,(.62,.76,1)),((2.6,-1.4,.9),5,1.2,(1,.72,.4))]:
    L=bpy.data.lights.new('k','AREA'); L.energy=e; L.size=s; L.color=c; o=obj('k',L); o.location=loc; o.rotation_mode='QUATERNION'; o.rotation_quaternion=(Vector((0,0,.1))-Vector(loc)).to_track_quat('-Z','Y')
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.012,.028,.085,1); w.node_tree.nodes['Background'].inputs[1].default_value=.55
cam=bpy.data.cameras.new('c'); co=obj('cam',cam); sc.camera=co
if MODE=='wide': cam.lens=30; co.location=(-.30,-1.05,.155); aim=Vector((-.36,0,.33))
else: cam.sensor_fit='VERTICAL'; cam.sensor_height=36; cam.lens=30; co.location=(0,-1.25,.15); aim=Vector((0,0,.36))
co.rotation_mode='QUATERNION'; co.rotation_quaternion=(aim-co.location).to_track_quat('-Z','Y')
cam.dof.use_dof=True; cam.dof.focus_distance=(Vector((0,-.07,.13))-co.location).length*.985; cam.dof.aperture_fstop=1.7; cam.clip_end=400
sc.render.engine='CYCLES'; c=sc.cycles; c.samples=S; c.use_adaptive_sampling=True; c.adaptive_threshold=.02; c.use_denoising=True; c.denoiser='OPENIMAGEDENOISE'; c.max_bounces=6; c.sample_clamp_indirect=6; c.caustics_reflective=c.caustics_refractive=False
sc.render.resolution_x=W; sc.render.resolution_y=H; sc.render.film_transparent=False; sc.view_settings.view_transform='AgX'; sc.view_settings.look='AgX - Medium High Contrast'; sc.view_settings.exposure=.35
sc.render.image_settings.file_format='PNG'; sc.render.image_settings.color_depth='16'; sc.render.filepath=OUT; bpy.ops.render.render(write_still=True)
