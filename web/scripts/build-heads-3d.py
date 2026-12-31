"""Dá ao boneco a forma de cabeças humanas escaneadas. Rode depois de build-player-3d.py, sobre a saída dele:

    python3 scripts/build-heads-3d.py <pasta FaceXModel do ICT FaceKit> public/match3d

O ICT FaceKit (USC ICT, licença MIT, https://github.com/ICT-VGL/ICT-FaceKit) traz um rosto médio, 100 diferenças entre
pessoas tiradas de escaneamentos e expressões. O programa casa a cabeça do boneco com a dele, por marcos do rosto
(head-marks.json) e depois superfície com superfície, e grava em faces.bin quanto cada ponto anda: `scan` até o rosto médio,
`id0`... para cada diferença, e algumas expressões. Precisa de numpy, scipy, trimesh e rtree.
"""
import json, sys
import numpy as np
from pathlib import Path
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree
from trimesh import Trimesh
from trimesh.proximity import closest_point
from trimesh.triangles import points_to_barycentric
ICT, OUT, NM = Path(sys.argv[1]), Path(sys.argv[2]), 40
points = lambda name: np.array([l.split()[1:4] for l in open(ICT / f'{name}.obj') if l.startswith('v ')], 'f4')
plain = points('generic_neutral_mesh'); face_ = lambda name: points(name) - plain; I = np.stack([face_(f'identity{i:03d}') for i in range(100)])
f = [[int(c.split('/')[0]) - 1 for c in l.split()[1:]] for l in open(ICT / 'generic_neutral_mesh.obj') if l.startswith('f ')]; f = np.array([q + [-1] * (4 - len(q)) for q in f])
tris = lambda f: np.vstack([f[:, [0, 1, 2]], f[f[:, 3] >= 0][:, [0, 2, 3]]])
import gzip
open_ = lambda p: (lambda b: gzip.decompress(b) if b[:2] == b'\x1f\x8b' else b)(open(p, 'rb').read())
raw = open_(OUT / 'player.bin'); size = int(np.frombuffer(raw, '<u4', 1)[0]); info = json.loads(raw[4:4 + size])
array = lambda k, t: np.frombuffer(raw, t, info['arrays'][k][1], 4 + size + info['arrays'][k][0])
low, high = map(np.array, info['box']); P = (low + array('position', '<u2').reshape(-1, 3) / 65535 * (high - low)).astype(float); reg = np.round(array('region', 'u1') / 40).astype(int)
F = array('index', '<u2').astype(int).reshape(-1, 3)[info['parts']['face'][0] // 3:sum(info['parts']['face']) // 3]; F = F[reg[F[:, 0]] == 6]
ids = np.unique(F); u, inv = np.unique(np.round(P[ids] * 2e4).astype(int), axis=0, return_inverse=True); w = np.zeros(len(P), int) - 1; w[ids] = inv.ravel()
V = np.zeros((len(u), 3)); np.add.at(V, w[ids], P[ids]); V /= np.bincount(w[ids])[:, None]; W = w[F]; W = np.unique(W[(W[:, 0] != W[:, 1]) & (W[:, 1] != W[:, 2]) & (W[:, 0] != W[:, 2])], axis=0)
Q = plain / 100.; S = tris(f[f[:, 0] < 11248])
marks = json.load(open(Path(__file__).with_name('head-marks.json'))); oa, ob = marks['game'], marks['scan']; K = range(len(oa))
at = lambda P, T, o: np.array([P[T[k, 0]] * (1 - u - v) + P[T[k, 1]] * u + P[T[k, 2]] * v for k, u, v in o])
A, B = at(V, W, oa), at(Q, S, ob)
# ICT na escala do jogo: mesmo tamanho e lugar, sem girar
def simil(A,B):
    a,b=A-A.mean(0),B-B.mean(0);s=(a*b).sum()/(b*b).sum();return s,A.mean(0)-s*B.mean(0)
s,t=simil(A,B);G=Q*s+t;B=B*s+t;print('escala',s,t,'topo ICT',G[:11248,1].max(),'MH',V[:,1].max(),'nuca',G[:11248,2].min(),V[:,2].min(),'largura rosto', 'erro médio mm',np.linalg.norm(A-B,axis=1).mean()*1e3)
def vn(P,T):
    n=np.zeros_like(P);x=np.cross(P[T[:,1]]-P[T[:,0]],P[T[:,2]]-P[T[:,0]])
    for k in range(3):np.add.at(n,T[:,k],x)
    return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-12)
n=len(V);e=np.unique(np.sort(np.vstack([W[:,[0,1]],W[:,[1,2]],W[:,[0,2]]]),1),axis=0);ln=np.linalg.norm(V[e[:,0]]-V[e[:,1]],axis=1);we=1/np.maximum(ln,1e-3)*.004
D=coo_matrix((np.r_[we,-we],(np.r_[np.arange(len(e)),np.arange(len(e))],np.r_[e[:,0],e[:,1]])),(len(e),n)).tocsr();LAP=D.T@D
LL=LAP.T@LAP
R_=np.array([oa[k] for k in K]);J=coo_matrix((np.r_[1-R_[:,1]-R_[:,2],R_[:,1],R_[:,2]],(np.tile(np.arange(len(K)),3),W[R_[:,0].astype(int)].T.ravel())),(len(K),n)).tocsr()
TM=Trimesh(G,S,process=False);gn=vn(G,S);X=V.copy()
ed=np.sort(np.vstack([W[:,[0,1]],W[:,[1,2]],W[:,[0,2]]]),1);ue,cn=np.unique(ed,axis=0,return_counts=True);rim=np.unique(ue[cn==1]);rim=rim[(V[rim,1]<1.66)&(V[rim,2]<.13)];print('beira do pescoço',len(rim),V[rim].min(0),V[rim].max(0))
dr=cKDTree(V[rim]).query(V)[0];fade=np.clip((dr-.004)/.034,0,1);fade=fade*fade*(3-2*fade)  # só a emenda do pescoço não anda
for it,(lam,far) in enumerate([(3,0)]*2+[(1,.02)]*4+[(.3,.015)]*6+[(.08,.01)]*8+[(.03,.006)]*8):
    H=lam*(LL*.5+LAP*.2)+diags(np.where(fade<.05,50,0)+1e-6);r=np.zeros((n,3));lw=1. if it<14 else .3
    H=H+J.T@J*lw;r+=J.T@(B-J@V)*lw
    if far:
        q,d,k=closest_point(TM,X);b=TM.faces[k];nn=gn[b].mean(1);ok=(d<far)&((vn(X,W)*nn).sum(1)>.55);m=ok*fade*.6;H=H+diags(m);r+=m[:,None]*(q-V)
    X=V+splu(H.tocsc()).solve(r)
mi=cKDTree(V).query(V*[-1,1,1])[1];dd=X-V;left=V[:,0]>1e-4;dd[left]=dd[mi[left]]*[-1,1,1];dd[np.abs(V[:,0])<=1e-4,0]=0;
# Atrás não há marco nenhum, e um ponto ou outro escapa para longe: ali vale o andar médio dos vizinhos.
for _ in range(2):
    front=np.clip((V[:,2]-.02)/.05,0,1);near_=cKDTree(V).query(V,13)[1][:,1:];off=np.linalg.norm(dd-np.median(dd[near_],axis=1),axis=1);trust=np.where(off>.003,0,1.)*(.02+.98*front)+front*1e-3
    dd=splu((diags(trust+1e-6)+.25*LL+.02*LAP).tocsc()).solve(trust[:,None]*dd)
X=V+dd;print('atrás, maior salto entre vizinhos mm',np.linalg.norm(dd[near_]-dd[:,None],axis=2).max()*1e3)
q,d,k=closest_point(TM,X);ok=(d<.0025)&((vn(X,W)*gn[TM.faces[k]].mean(1)).sum(1)>.5);print('na superfície',ok.mean(),'dist mediana mm',np.median(d[ok])*1e3)
G_=G;tri=S[k];bc=points_to_barycentric(TM.triangles[k],q)
e=np.unique(np.sort(np.vstack([W[:,[0,1]],W[:,[1,2]],W[:,[0,2]]]),1),axis=0);ln=np.maximum(np.linalg.norm(X[e[:,0]]-X[e[:,1]],axis=1),5e-4)
D=coo_matrix((np.r_[1/ln,-1/ln]*.003,(np.r_[np.arange(len(e)),np.arange(len(e))],np.r_[e[:,0],e[:,1]])),(len(e),n)).tocsr();L=D.T@D
hold=np.where(ok,1.,0);solve=splu((diags(hold*30+1e-5)+L+.3*L.T@L).tocsc())
pair=lambda k:face_('%s_L'%k)+face_('%s_R'%k)
sets=[(f'id{i}',I[i]) for i in range(NM)]+[('blink',pair('eyeBlink')),('squint',pair('eyeSquint')),('smile',pair('mouthSmile')),('jaw',face_('jawOpen')),('frown',pair('browDown')),('browUp',pair('browInnerUp')+pair('browOuterUp'))]
mesh=Trimesh(V,W,process=False);out={}
# cabelo, barba, cabeça de longe: seguem a pele mais perto
other=np.flatnonzero((P[:,1]>1.54)&(np.abs(P[:,0])<.12)&np.isin(reg,(4,5,6,0))&~((np.arange(len(P))<len(w))&(w>=0)));other=other[reg[other]!=0]
eye=other[reg[other]==5];rest=other[reg[other]!=5];q,d,k=closest_point(mesh,P[rest]);b=points_to_barycentric(mesh.triangles[k],q);b=np.clip(b,0,1);b/=b.sum(1,keepdims=True);print('presos à pele',len(rest),'dist máx mm',d.max()*1e3)
def spread(dv,eyes):
    o=np.zeros_like(P);f=w>=0;o[f]=dv[w[f]];o[rest]=(dv[mesh.faces[k]]*b[:,:,None]).sum(1)
    for sg,a in eyes.items():m=eye[np.sign(P[eye,0])==sg];o[m]=a
    return o
sc={1:slice(21451,22221),-1:slice(23021,23791)}
c={sg:(P[eye][np.sign(P[eye,0])==sg].min(0)+P[eye][np.sign(P[eye,0])==sg].max(0))/2 for sg in(1,-1)}
G=G_;cg={sg:(G[sc[sg]].min(0)+G[sc[sg]].max(0))/2 for sg in(1,-1)};rad=lambda p:np.ptp(p,axis=0)/2
print('raio olho jogo',rad(P[eye][P[eye,0]>0]),'ICT',rad(G[sc[1]]))
base=spread(X-V,{sg:cg[sg]-c[sg] for sg in(1,-1)})
# o globo do jogo fica com o tamanho do globo do ICT
for sg in(1,-1):m=eye[np.sign(P[eye,0])==sg];kf=rad(G[sc[sg]])[0]/rad(P[m])[0];base[m]+=(P[m]-c[sg])*(kf-1)
D_=[];neck=np.flatnonzero((G[:11248,1]<1.60)&(G[:11248,1]>1.56))
for name,m in sets:
    m=m/100.*s;m=m-(m[neck].mean(0) if name.startswith('id') else 0)
    dv=np.zeros((n,3));dv[ok]=(m[tri[ok]]*bc[ok][:,:,None]).sum(1);dv=solve.solve(dv*(hold*30)[:,None])*fade[:,None]
    D_.append(spread(dv,{sg:m[sc[sg]].mean(0) if name.startswith('id') else 0*m[0] for sg in(1,-1)}))
D_=np.array(D_);tot=(I**2).sum((1,2));print('variância nos',NM,'primeiros',tot[:NM].sum()/tot.sum());print('pontos que andam',(np.abs(D_).max((0,2))>4e-5).sum())
KEEP=['muscle','weight','shoulders','vshape','belly','thighs','calves','arms','neckWide','neckDeep','earSize','earWing']
b=open_(OUT/'faces.bin');n=int(np.frombuffer(b,'<u4',1)[0]);h=json.loads(b[4:4+n]);s=4+n
assert 'at' in next(iter(h['measures'].values())),'rode build-player-3d.py antes: faces.bin já tem a cabeça'
blob=b'';head={}
def put(a):
    global blob
    blob+=b'\0'*(-len(blob)%4);o=len(blob);blob+=a.tobytes();return o
for k in KEEP:
    m=h['measures'][k];c=(m['n']+1)//2*4;pt=np.frombuffer(b,'<u2',m['n'],s+m['at']);st=np.frombuffer(b,'i1',m['n']*3,s+m['at']+c);head[k]=dict(most=m['most'],n=m['n'],points=put(pt),steps=put(st.reshape(-1,3).T))
D,names=D_,[a for a,_ in sets];pts=np.flatnonzero((np.abs(D).max((0,2))>4e-5)|(np.abs(base).max(1)>4e-5)).astype('<u2');at=put(pts);most=float(np.abs(base).max())
head['scan']=dict(most=most,n=len(pts),points=at,steps=put((np.round(base[pts]/4e-5)*4e-5/most*32767).round().astype('<i2').T),fine=True)
GRID=4e-5  # degrau de 0,04 mm: não se vê, e o arquivo cai quase pela metade
for d,k in zip(D,names):
    most=max(float(np.abs(d).max()),127*GRID);head[str(k)]=dict(most=round(most,6),n=len(pts),points=at,steps=put(np.round(d[pts]/most*127).astype('i1').T))
j=json.dumps(dict(measures=head),separators=(',',':')).encode();j+=b' '*(-(4+len(j))%4);out=np.array([len(j)],'<u4').tobytes()+j+blob
small=gzip.compress(out,9,mtime=0);open(OUT/'faces.bin','wb').write(small);print(len(out),'gz',len(small),len(pts),'base mm',np.abs(base).max()*1e3,[round(float(np.abs(d).max())*1e3,1) for d in D][:12],[(str(k),round(float(np.abs(d).max())*1e3,1)) for k,d in zip(names[40:],D[40:])])
