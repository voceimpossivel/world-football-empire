# Campo da escalação e faixas dos títulos: estádio à noite, feito aqui, sem foto, marca ou modelo de terceiros.
# uso: python pitch.py LARGURA ALTURA AMOSTRAS SAIDA.png lying|standing|corner; precisa do pacote bpy (Blender) e numpy. Depois, finish.py.
# Imprime onde caem os quatro cantos do campo: são os números de --near, --far e --from no style.css.
import bpy, numpy as np, math, sys
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
W,H,S,OUT,MODE=int(sys.argv[1]),int(sys.argv[2]),int(sys.argv[3]),sys.argv[4],sys.argv[5]
rng=np.random.default_rng(11)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene; col=sc.collection; X,Y=34,52.5
def obj(name,v,f,m):
    d=bpy.data.meshes.new(name); d.vertices.add(len(v)); d.vertices.foreach_set('co',np.asarray(v,np.float32).ravel()); f=np.asarray(f,np.int32); k=f.shape[1]
    d.loops.add(f.size); d.loops.foreach_set('vertex_index',f.ravel()); d.polygons.add(len(f)); d.polygons.foreach_set('loop_start',np.arange(0,f.size,k,dtype=np.int32)); d.update(calc_edges=True); d.materials.append(m)
    o=bpy.data.objects.new(name,d); col.objects.link(o); return o
def mat(name,color=(1,1,1),rough=.6,emit=None,strength=0):
    m=bpy.data.materials.new(name); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=(*color,1); b.inputs['Roughness'].default_value=rough
    if emit: b.inputs['Emission Color'].default_value=(*emit,1); b.inputs['Emission Strength'].default_value=strength
    return m
def flat(name,pts,z,m): return obj(name,[(x,y,z) for x,y in pts],[tuple(range(len(pts)))],m)
# --- gramado: faixas do corte, manchas largas de uso e fio miúdo
g=mat('grass',(.05,.2,.03),.9); n=g.node_tree; l=n.links; b=n.nodes['Principled BSDF']; b.inputs['Specular IOR Level'].default_value=.03
pos=n.nodes.new('ShaderNodeNewGeometry'); sep=n.nodes.new('ShaderNodeSeparateXYZ'); l.new(pos.outputs['Position'],sep.inputs[0])
def op(kind,a,b2=None):
    m=n.nodes.new('ShaderNodeMath'); m.operation=kind
    for i,v in enumerate((a,b2)):
        if v is None: continue
        if isinstance(v,(int,float)): m.inputs[i].default_value=v
        else: l.new(v,m.inputs[i])
    return m.outputs[0]
def noise(scale,detail,stretch=(1,1,1)):
    mp=n.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=stretch; l.new(pos.outputs['Position'],mp.inputs[0]); t=n.nodes.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=scale; t.inputs['Detail'].default_value=detail; l.new(mp.outputs[0],t.inputs['Vector']); return t.outputs[0]
def mix(kind,f,a,c):
    m=n.nodes.new('ShaderNodeMixRGB'); m.blend_type=kind
    for i,v in enumerate((f,a,c)):
        if isinstance(v,(int,float)): m.inputs[i].default_value=v
        elif isinstance(v,tuple): m.inputs[i].default_value=(*v,1)
        else: l.new(v,m.inputs[i])
    return m.outputs[0]
band=op('GREATER_THAN',op('SINE',op('MULTIPLY',op('ADD',sep.outputs['Y'],Y),math.pi/5.25)),0)
c=mix('MIX',band,(.018,.088,.016),(.034,.138,.024))
c=mix('MULTIPLY',.55,c,mix('MIX',noise(.09,5),(.62,.66,.5),(1.15,1.12,1.05)))
c=mix('MULTIPLY',.75,c,mix('MIX',noise(5,9),(.3,.36,.26),(1.6,1.6,1.5)))
c=mix('MULTIPLY',.5,c,mix('MIX',noise(30,3,(1,.25,1)),(.4,.45,.35),(1.6,1.6,1.5)))
l.new(c,b.inputs['Base Color']); bu=n.nodes.new('ShaderNodeBump'); bu.inputs['Strength'].default_value=.6; bu.inputs['Distance'].default_value=.05; l.new(noise(14,8),bu.inputs['Height']); l.new(bu.outputs[0],b.inputs['Normal'])
flat('ground',[(-60,-110),(60,-110),(60,65),(-60,65)],0,g)
# --- linhas nas medidas da regra
chalk=mat('chalk',(.82,.84,.82),.8); T=.09
def line(x0,y0,x1,y1):
    d=np.array([x1-x0,y1-y0],float); d/=np.linalg.norm(d); p=np.array([-d[1],d[0]])*T; a,e=np.array([x0,y0])-d*T,np.array([x1,y1])+d*T; flat('l',[a-p,e-p,e+p,a+p],.012,chalk)
def ring(cx,cy,r,a0,a1):
    a=np.linspace(a0,a1,72); i=np.arange(71); v=np.concatenate([np.stack([cx+np.cos(a)*(r+s),cy+np.sin(a)*(r+s),np.full(72,.012)],1) for s in (-T,T)]); obj('r',v,np.stack([i,i+1,i+73,i+72],1),chalk)
for a in ((-X,-Y,X,-Y),(X,-Y,X,Y),(X,Y,-X,Y),(-X,Y,-X,-Y),(-X,0,X,0)): line(*a)
ring(0,0,9.15,0,2*math.pi); ring(0,0,.15,0,2*math.pi)
for s in (-1,1):
    for w,d in ((20.16,16.5),(9.16,5.5)): line(-w,s*Y,-w,s*(Y-d)); line(-w,s*(Y-d),w,s*(Y-d)); line(w,s*(Y-d),w,s*Y)
    ring(0,s*(Y-11),.15,0,2*math.pi); h=math.acos(5.5/9.15); m=-s*math.pi/2; ring(0,s*(Y-11),9.15,m-h,m+h)
    for t in (-1,1): m=math.atan2(-s,-t); ring(t*X,s*Y,1,m-math.pi/4,m+math.pi/4)
# --- traves e redes
post=mat('post',(.9,.9,.9),.35); net=mat('net',(.75,.78,.82),.9)
def bar(p,q,r,m):
    p,q=Vector(p),Vector(q); cu=bpy.data.curves.new('b','CURVE'); cu.dimensions='3D'; cu.bevel_depth=r; sp=cu.splines.new('POLY'); sp.points.add(1); sp.points[0].co=(*p,1); sp.points[1].co=(*q,1); cu.materials.append(m); col.objects.link(bpy.data.objects.new('b',cu))
for s in (-1,1):
    y=s*Y; bar((-3.66,y,0),(-3.66,y,2.44),.07,post); bar((3.66,y,0),(3.66,y,2.44),.07,post); bar((-3.66,y,2.44),(3.66,y,2.44),.07,post)
    for x in np.linspace(-3.66,3.66,25): bar((x,y,2.44),(x,y+s*2,0),.012,net)
    for t in np.linspace(0,1,10): bar((-3.66,y+s*2*t,2.44*(1-t)),(3.66,y+s*2*t,2.44*(1-t)),.012,net)
# --- placas, arquibancadas e torcida nos quatro lados
led=[mat('led0',(0,0,0),.4,(.015,.07,.42),1.5),mat('led1',(0,0,0),.4,(1,.42,.02),1.7)]
concrete=mat('concrete',(.018,.026,.045),.85); wall=mat('wall',(.015,.022,.04),.6); ribbon=mat('ribbon',(0,0,0),.4,(1,.5,.04),2.2); fascia=mat('fascia',(0,0,0),.4,(.2,.42,1),2.2); roof=mat('roof',(.01,.014,.026),.6)
people=mat('people',rough=.85); nt=people.node_tree; at=nt.nodes.new('ShaderNodeAttribute'); at.attribute_name='c'; pb=nt.nodes['Principled BSDF']; nt.links.new(at.outputs['Color'],pb.inputs['Base Color']); nt.links.new(at.outputs['Color'],pb.inputs['Emission Color']); pb.inputs['Emission Strength'].default_value=.07
pal=np.array([[.75,.78,.85],[.85,.5,.03],[.5,.04,.03],[.03,.06,.2],[.05,.05,.07],[.35,.2,.13]])
def loop(d,z,k=9):
    """Contorno do campo afastado `d` metros, com cantos arredondados."""
    r=max(d,.5)*.9; P=[]
    for cx,cy,a0 in ((X+d-r,Y+d-r,0),(-(X+d-r),Y+d-r,90),(-(X+d-r),-(Y+d-r),180),(X+d-r,-(Y+d-r),270)):
        for a in np.radians(np.linspace(a0,a0+90,k)): P.append((cx+r*math.cos(a),cy+r*math.sin(a),z))
    return np.array(P)
# De trás do gol, a câmera olha por cima da arquibancada de cá: ela não é construída.
near=lambda P: P[:,1]<-Y-2 if MODE!='corner' else np.zeros(len(P),bool)
def strip(d0,z0,d1,z1,m):
    a,c2=loop(d0,z0),loop(d1,z1); k=len(a); i=np.arange(k); j=(i+1)%k; f=np.stack([i,j,j+k,i+k],1); v=np.concatenate([a,c2]); f=f[~near(v[f].mean(1))]; obj('s',v,f,m)
strip(9.5,1.4,28,10.5,concrete); strip(9.5,0,9.5,1.4,wall); strip(28,10.5,28,13.5,wall); strip(27.6,12.6,27.6,13.1,ribbon); strip(27.5,13.5,48,26,concrete); strip(26,29,60,31,roof); strip(26,28.3,26,29,fascia)
def crowd(d0,z0,d1,z1,rows):
    A=[]
    for k in range(rows):
        t=(k+.4)/rows; P=loop(d0+(d1-d0)*t,z0+(z1-z0)*t+.6,14); Q=np.roll(P,-1,0); L=np.linalg.norm(Q-P,axis=1)
        for p,q,s in zip(P,Q,L):
            m=int(s/.56)
            if m: u=(np.arange(m)+.5)/m; u=u[rng.random(m)>.07]; A.append(p+(q-p)*u[:,None]+rng.normal(0,.1,(len(u),3)))
    P=np.concatenate(A); P=P[~near(P)]; k=len(P); o=np.array([[0,0,.45],[.22,0,0],[0,.22,0],[-.22,0,0],[0,-.22,0],[0,0,-.45]]); f=np.array([[0,1,2],[0,2,3],[0,3,4],[0,4,1],[5,2,1],[5,3,2],[5,4,3],[5,1,4]])
    c=pal[rng.choice(6,k,p=[.16,.12,.12,.26,.26,.08])]*rng.uniform(.4,1.15,(k,1)); c[rng.random(k)>.9975]=[70,76,90]
    ob=obj('crowd',(P[:,None]+o[None]).reshape(-1,3),(np.arange(k)[:,None,None]*6+f[None]).reshape(-1,3),people); a=ob.data.color_attributes.new('c','FLOAT_COLOR','POINT'); a.data.foreach_set('color',np.concatenate([np.repeat(c,6,0),np.ones((k*6,1))],1).astype(np.float32).ravel()); print('torcida',k)
crowd(9.8,1.6,27.6,10.4,22); crowd(28,13.8,47,25.6,24)
P=loop(5,0,2); i=0
for p,q in zip(P,np.roll(P,-1,0)):
    s=np.linalg.norm(q-p); m=max(1,int(s/8))
    for k in range(m):
        a,c2=p+(q-p)*(k/m),p+(q-p)*((k+1)/m); i+=1
        if near(np.array([a+c2])/2)[0]: continue
        obj('led',[a,c2,c2+[0,0,1],a+[0,0,1]],[(0,1,2,3)],led[i%5==0])
# --- refletores
lamp=mat('lamp',(0,0,0),.4,(1,.96,.88),90)
for x in (-1,1):
    for y in (-42,-14,14,42):
        c0=Vector((x*60.5,y,30.5)); aim=Vector((x*8,y*.55,0)); q=(aim-c0).to_track_quat('-Z','Y'); L=bpy.data.lights.new('s','SPOT'); L.energy=100000; L.color=(1,.96,.9); L.shadow_soft_size=2; L.spot_size=1.5; L.spot_blend=.8; o=bpy.data.objects.new('s',L); col.objects.link(o); o.location=c0; o.rotation_mode='QUATERNION'; o.rotation_quaternion=q
        for a in range(6):
            for e in range(2):
                m=c0+q@Vector(((a-2.5)*1.9,(e-.5)*1.8,0)); r=.75; obj('lamp',[m+q@Vector((u*r,w*r,0)) for u,w in ((-1,-1),(1,-1),(1,1),(-1,1))],[(0,1,2,3)],lamp)
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.014,.03,.085,1); w.node_tree.nodes['Background'].inputs[1].default_value=.8
cam=bpy.data.cameras.new('c'); co=bpy.data.objects.new('cam',cam); col.objects.link(co); sc.camera=co; cam.clip_end=900
at_,to,cam.angle={'lying':((0,-178,86),(0,-7,0),math.radians(29.5)),'standing':((0,-150,175),(0,-1.5,0),math.radians(30.5)),'corner':((-41,-58,11),(16,22,4),math.radians(62))}[MODE]
co.location=at_; co.rotation_mode='QUATERNION'; co.rotation_quaternion=(Vector(to)-co.location).to_track_quat('-Z','Y')
sc.render.engine='CYCLES'; c=sc.cycles; c.samples=S; c.use_adaptive_sampling=True; c.adaptive_threshold=.02; c.use_denoising=True; c.denoiser='OPENIMAGEDENOISE'; c.max_bounces=4; c.sample_clamp_indirect=5
sc.render.resolution_x=W; sc.render.resolution_y=H; sc.view_settings.view_transform='AgX'; sc.view_settings.look='AgX - Medium High Contrast'; sc.view_settings.exposure=.3
bpy.context.view_layer.update()
for name,p in (('perto',(-X,-Y,0)),('longe',(-X,Y,0))): v=world_to_camera_view(sc,co,Vector(p)); print(name,'esquerda %.1f%% base %.1f%%'%(v.x*100,v.y*100))
sc.render.image_settings.file_format='PNG'; sc.render.image_settings.color_depth='16'; sc.render.filepath=OUT; bpy.ops.render.render(write_still=True)
