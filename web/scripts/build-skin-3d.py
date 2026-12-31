"""
Monta web/public/match3d/face.webp e lines.webp: a pele, os poros e o relevo do rosto, tirados de escaneamentos de pessoas.

  python build-skin-3d.py <pasta dos escaneamentos> [pasta de trabalho]

Fonte: HSRD-100, de Digital Reality Lab, CC BY 4.0 (https://huggingface.co/datasets/digitalrealitylab/HSRD-100). Na pasta, os
arquivos *-Scan-LOD0.zip de HSR0040-Body-074, HSR0042-Body-018 e HSR0023-Body-042, cada um aberto numa subpasta com o próprio nome.
Rodar depois de build-player-3d.py e build-heads-3d.py. Precisa de Python 3.12 com numpy, scipy, pillow, opencv, trimesh, rtree e mediapipe 0.10.21.

A forma do rosto de cada jogador não sai daqui, e ninguém no jogo é retrato das pessoas escaneadas: as três peles são misturadas,
sem sobrancelha, cabelo nem marcas de um lado só.
"""
import gzip,json,sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation as dil,binary_erosion as ero,distance_transform_edt,gaussian_filter as gf
from scipy.sparse import coo_matrix,diags,identity
from scipy.sparse.linalg import splu
from trimesh import Trimesh
from trimesh.proximity import closest_point
from trimesh.triangles import points_to_barycentric
Image.MAX_IMAGE_PIXELS=None
SCANS=Path(sys.argv[1]);WORK=Path(sys.argv[2] if len(sys.argv)>2 else '/tmp/skin3d');WORK.mkdir(parents=True,exist_ok=True)
OUT=Path(__file__).resolve().parent.parent/'public'/'match3d'
OVAL={10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109}
EYE={33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7,263,466,388,387,386,385,384,398,362,382,381,380,374,373,390,249}
def lift(L,P,T,deep,front):
    """Ponto 2D de frente -> triângulo mais à frente e pesos."""
    a,b,c=P[T[:,0]],P[T[:,1]],P[T[:,2]];d=((b-a)[:,0]*(c-a)[:,1]-(b-a)[:,1]*(c-a)[:,0]);ok=np.abs(d)>1e-12;out=[]
    fr=np.flatnonzero(P[T].mean(1)[:,2]>front);ce=P[T[fr]].mean(1)[:,:2]
    for i,(x,y) in enumerate(L):
        with np.errstate(all='ignore'):
            u=((x-a[:,0])*(c-a)[:,1]-(y-a[:,1])*(c-a)[:,0])/d;v=((b-a)[:,0]*(y-a[:,1])-(b-a)[:,1]*(x-a[:,0]))/d
        h=np.flatnonzero(ok&(u>=-1e-6)&(v>=-1e-6)&(u+v<=1+1e-6))
        if not len(h):out.append((-1,0,0));continue
        z=a[h,2]*(1-u[h]-v[h])+b[h,2]*u[h]+c[h,2]*v[h];k=h[z.argmax()]
        if z.max()<deep or i in EYE:
            # beira da pálpebra: o ponto da pele da frente mais perto, e não o fundo do olho
            vv=np.unique(T[fr]);j=vv[np.hypot(P[vv,0]-x,P[vv,1]-y).argmin()];k=np.flatnonzero((T==j).any(1))[0];c_=int(np.flatnonzero(T[k]==j)[0]);out.append((k,float(c_==1),float(c_==2)));continue
        out.append((k,u[k],v[k]))
    return out
at=lambda P,T,o:np.array([P[T[k,0]]*(1-u-v)+P[T[k,1]]*u+P[T[k,2]]*v for k,u,v in o])

def load(n):
    d=f'{SCANS}/{n}/{n}_LOD0';V=[];T=[];FV=[];FT=[]
    for l in open(d+'.obj'):
        if l.startswith('v '):V.append(l.split()[1:4])
        elif l.startswith('vt '):T.append(l.split()[1:3])
        elif l.startswith('f '):
            q=[x.split('/') for x in l.split()[1:]]
            for k in range(1,len(q)-1):FV.append((q[0][0],q[k][0],q[k+1][0]));FT.append((q[0][1],q[k][1],q[k+1][1]))
    return np.array(V,float),np.array(T,float),np.array(FV,int)-1,np.array(FT,int)-1,d+'_u0_v0_diffuse.png'
def splat(P,T,uv,ft,tex,S=1200,span=.36,k=0):
    """Vista de frente (+z) por pontos; devolve cor e profundidade."""
    Z=np.full(S*S,-9.);C=np.zeros((S*S,3),'u1');H,W=tex.shape[:2];A=P[T];e=np.maximum.reduce([np.abs(A[:,i,:2]-A[:,j,:2]).max(1) for i,j in((0,1),(1,2),(0,2))])/span*S
    n=np.clip(np.ceil(e*1.35).astype(int),1,40)
    for k in np.unique(n):
        s=n==k;Ts,fs=T[s],ft[s]
        for i in range(k+1):
            for j in range(k+1-i):
                u,v=i/k,j/k;w=np.array([1-u-v,u,v]);p=np.einsum('nij,i->nj',P[Ts],w);t=np.einsum('nij,i->nj',uv[fs],w)
                x=((p[:,0]/span+.5)*S).astype(int);y=((.5-p[:,1]/span)*S).astype(int);ok=(x>=0)&(x<S)&(y>=0)&(y<S)&(p[:,2]>-.03);q=(y*S+x)[ok];z=p[ok,2];o=np.argsort(z);q=q[o];z=z[o]
                m=z>Z[q];q=q[m];z=z[m];tt=t[ok][o][m];c=tex[np.clip(((1-tt[:,1])*H).astype(int),0,H-1),np.clip((tt[:,0]*W).astype(int),0,W-1)];Z[q]=z;C[q]=c
    return C.reshape(S,S,3),Z.reshape(S,S)
# ----- 1. cabeça de cada escaneamento, de frente e na vertical -----
PEOPLE=('HSR0040-Body-074','HSR0042-Body-018','HSR0023-Body-042')
if True:
    import mediapipe as mp
    fm=mp.solutions.face_mesh.FaceMesh(static_image_mode=True,refine_landmarks=False,min_detection_confidence=.2)
    for n in PEOPLE:
        V,uv,F,Ft,tp=load(n);print(n,V.shape,F.shape,V.min(0),V.max(0));up=int(np.ptp(V,axis=0).argmax());V=V*(1 if np.ptp(V[:,up])<5 else .01 if np.ptp(V[:,up])<500 else .001)
        if up==2:V=V[:,[0,2,1]]*[1,1,-1]
        V[:,1]-=V[:,1].min();top=V[:,1].max();h=V[:,1]>top-.36;f=h[F].all(1);F,Ft=F[f],Ft[f];c=V[V[:,1]>top-.2];c=(c.min(0)+c.max(0))/2-[0,.03,0];V=V-c
        tex=np.asarray(Image.open(tp).convert('RGB'));best=None
        for a in range(0,360,30):
            r=np.radians(a);R=np.array([[np.cos(r),0,np.sin(r)],[0,1,0],[-np.sin(r),0,np.cos(r)]]);P=V@R.T;im,Z=splat(P,F,uv,Ft,tex,S=500);q=fm.process(im)
            if q.multi_face_landmarks:
                L=q.multi_face_landmarks[0].landmark;s=abs((L[1].x-L[234].x)-(L[454].x-L[1].x))
                if best is None or s<best[0]:best=(s,R)
        print('giro',best and best[0]);R=best[1]
        for it in range(3):
            P=V@R.T;im,Z=splat(P,F,uv,Ft,tex);L=fm.process(im).multi_face_landmarks[0].landmark
            g=lambda i:(lambda x,y:np.array([(x-.5)*.36,(.5-y)*.36,np.nanmax(np.where(Z[max(0,int(y*1200)-6):int(y*1200)+7,max(0,int(x*1200)-6):int(x*1200)+7]>-1,Z[max(0,int(y*1200)-6):int(y*1200)+7,max(0,int(x*1200)-6):int(x*1200)+7],np.nan))]))(L[i].x,L[i].y)
            X=np.mean([g(b)-g(a) for a,b in((33,263),(234,454),(61,291),(50,280))],0);X/=np.linalg.norm(X);Y=g(151)-g(199);Y-=X*(X@Y);Y/=np.linalg.norm(Y)
            t=np.radians(0);R=np.array([X,Y,np.cross(X,Y)])@R
        P=V@R.T;im,Z=splat(P,F,uv,Ft,tex);r=fm.process(im).multi_face_landmarks[0].landmark;L=np.array([[q.x,q.y] for q in r])
        u,i=np.unique(F,return_inverse=True);ut,it_=np.unique(Ft,return_inverse=True);np.savez(WORK/f'{n[:7]}.npz',P=P[u],T=i.reshape(-1,3),uv=uv[ut],ft=it_.reshape(-1,3),L=L);Image.fromarray(im).save(WORK/f'{n[:7]}.png');print('ok',len(u))

# ----- 2. o rosto do jogo vestido em cada escaneamento, e a cor e o relevo lidos em cada ponto da textura -----
b=(OUT/'player.bin').read_bytes();b=gzip.decompress(b) if b[:2]==b'\x1f\x8b' else b
n0=int(np.frombuffer(b,'<u4',1)[0]);h=json.loads(b[4:4+n0]);
A_=lambda k,t:np.frombuffer(b,t,h['arrays'][k][1],4+n0+h['arrays'][k][0])
lo,hi=map(np.array,h['box']);P=lo+A_('position','<u2').reshape(-1,3)/65535*(hi-lo);UV=A_('uv','<u2').reshape(-1,2)/65535.;ix=A_('index','<u2').astype(int).reshape(-1,3);R0=A_('region','u1')
F=ix[h['parts']['face'][0]//3:sum(h['parts']['face'])//3];F=F[np.round(R0[F[:,0]]/40)==6]
La=np.array(json.loads((Path(__file__).parent/'face-landmarks.json').read_text()));c0=np.array([0,1.68,0])
u,inv=np.unique(np.round(P[np.unique(F)]*2e4).astype(int),axis=0,return_inverse=True);ids=np.unique(F);w=np.zeros(len(P),int)-1;w[ids]=inv.ravel()
V=np.zeros((len(u),3));np.add.at(V,w[ids],P[ids]);V/=np.bincount(w[ids])[:,None];W=w[F];W=np.unique(W[(W[:,0]!=W[:,1])&(W[:,1]!=W[:,2])&(W[:,0]!=W[:,2])],axis=0)
def vn(P,T):
    n=np.zeros_like(P);x=np.cross(P[T[:,1]]-P[T[:,0]],P[T[:,2]]-P[T[:,0]])
    for k in range(3):np.add.at(n,T[:,k],x)
    return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-12)
oa=lift(La,V-c0,W,.08,.118)
# mapa da textura -> triângulo e pesos
FW,FH=1024,1536;tri=np.full((FH,FW),-1);bar=np.zeros((FH,FW,3))
fuv=UV[F]*[FW,FH];
for k,a in enumerate(fuv):
    x0,y0=np.floor(a.min(0)-1.5).astype(int);x1,y1=np.ceil(a.max(0)+1.5).astype(int);X,Y=np.meshgrid(np.arange(max(x0,0),min(x1,FW-1)+1),np.arange(max(y0,0),min(y1,FH-1)+1));m=np.array([a[1]-a[0],a[2]-a[0]]).T;d=np.linalg.det(m)
    if abs(d)<1e-9 or not X.size:continue
    s,t=np.linalg.inv(m)@np.stack([X.ravel()+.5-a[0,0],Y.ravel()+.5-a[0,1]]);ok=(s>-.04)&(t>-.04)&(s+t<1.04);yy=FH-1-Y.ravel()[ok];xx=X.ravel()[ok];tri[yy,xx]=k;bar[yy,xx]=np.stack([1-s-t,s,t],1)[ok]
on=tri>=0;print('texels',on.mean())
po=np.zeros((FH,FW,3));po[on]=np.einsum('nij,ni->nj',P[F[tri[on]]],bar[on]);_,nr=distance_transform_edt(~on,return_indices=True);pos=po[nr[0],nr[1]];z={}
for tp in PEOPLE:
    name=tp[:7]
    s_=np.load(WORK/f'{name}.npz');Q,S,L=s_['P'],s_['T'],s_['L'];Lb=np.stack([(L[:,0]-.5)*.36,(.5-L[:,1])*.36],1)
    ob=lift(Lb,Q,S,Q[:,2].max()-.13,Q[:,2].max()-.09)
    good=np.array([a[0]>=0 and c[0]>=0 for a,c in zip(oa,ob)]);K=np.array([k for k in np.flatnonzero(good) if k not in OVAL]);A=at(V,W,[oa[k] for k in K]);B=at(Q,S,[ob[k] for k in K])
    a,c=A-A.mean(0),B-B.mean(0);U,_,Vt=np.linalg.svd(c.T@a);Rt=(Vt.T@np.diag([1,1,np.sign(np.linalg.det(Vt.T@U.T))])@U.T);sc=(a*(c@Rt.T)).sum()/(c*c).sum();G=(Q-B.mean(0))@Rt.T*sc+A.mean(0);B=(B-B.mean(0))@Rt.T*sc+A.mean(0)
    e0=np.linalg.norm(A-B,axis=1);keep=e0<.025;K,A,B=K[keep],A[keep],B[keep];print(name,'pontos',len(K),'escala',sc,'mm',e0.mean()*1e3)
    n=len(V);e=np.unique(np.sort(np.vstack([W[:,[0,1]],W[:,[1,2]],W[:,[0,2]]]),1),axis=0);ln=np.linalg.norm(V[e[:,0]]-V[e[:,1]],axis=1);we=.004/np.maximum(ln,1e-3)
    D=coo_matrix((np.r_[we,-we],(np.r_[np.arange(len(e)),np.arange(len(e))],np.r_[e[:,0],e[:,1]])),(len(e),n)).tocsr();LAP=D.T@D;LL=LAP.T@LAP
    R_=np.array([oa[k] for k in K]);J=coo_matrix((np.r_[1-R_[:,1]-R_[:,2],R_[:,1],R_[:,2]],(np.tile(np.arange(len(K)),3),W[R_[:,0].astype(int)].T.ravel())),(len(K),n)).tocsr()
    TM=Trimesh(G,S,process=False);gn=vn(G,S);X=V.copy()
    for lam,far in [(3,0)]*2+[(1,.02)]*4+[(.3,.015)]*5+[(.1,.01)]*6+[(.04,.007)]*4:
        H=lam*(LL*.5+LAP*.2)+diags(np.full(n,1e-6));r=np.zeros((n,3));H=H+J.T@J;r+=J.T@(B-J@V)
        if far:
            q,d,k=closest_point(TM,X);nn=gn[TM.faces[k]].mean(1);ok=(d<far)&((vn(X,W)*nn).sum(1)>.6);H=H+diags(ok*.5);r+=ok[:,None]*.5*(q-V)
        X=V+splu(H.tocsc()).solve(r)
    # cada ponto da textura desce até o escaneamento
    pts=np.einsum('nij,ni->nj',X[w[F[tri[on]]]],bar[on]);nt=vn(X,W);pn=np.einsum('nij,ni->nj',nt[w[F[tri[on]]]],bar[on])
    q=np.empty_like(pts);d=np.empty(len(pts));k=np.empty(len(pts),int)
    for i in range(0,len(pts),100000):q[i:i+100000],d[i:i+100000],k[i:i+100000]=closest_point(TM,pts[i:i+100000])
    bc=points_to_barycentric(TM.triangles[k],q);uv=np.einsum('nij,ni->nj',s_['uv'][s_['ft'][k]],np.clip(np.nan_to_num(bc),0,1));face=(gn[TM.faces[k]].mean(1)*pn).sum(1)
    # relevo: quanto a normal do escaneamento difere da normal lisa da malha, ao longo de u e de v
    adj=coo_matrix((np.ones(len(S)*3),(S.ravel(),S[:,[1,2,0]].ravel())),(len(G),len(G))).tocsr();adj=adj+adj.T+identity(len(G));gs=gn.copy()
    for _ in range(2):gs=adj@gs;gs/=np.maximum(np.linalg.norm(gs,axis=1,keepdims=True),1e-9)
    ns=np.einsum('nij,ni->nj',gs[TM.faces[k]],np.clip(np.nan_to_num(bc),0,1));ns/=np.maximum(np.linalg.norm(ns,axis=1,keepdims=True),1e-9);pn/=np.maximum(np.linalg.norm(pn,axis=1,keepdims=True),1e-9)
    d_=(ns/np.maximum((ns*pn).sum(1),.35)[:,None]-pn);T3=X[w[F]];U3=UV[F];e1,e2=T3[:,1]-T3[:,0],T3[:,2]-T3[:,0];a1,a2=U3[:,1]-U3[:,0],U3[:,2]-U3[:,0];dt=a1[:,0]*a2[:,1]-a1[:,1]*a2[:,0];dt=np.where(np.abs(dt)<1e-12,1e-12,dt)
    Pu=(e1*a2[:,1:2]-e2*a1[:,1:2])/dt[:,None];Pv=(e2*a1[:,0:1]-e1*a2[:,0:1])/dt[:,None];tt=tri[on];gr=np.zeros((FH,FW,2),'f4');gr[on]=np.stack([-(d_*Pu[tt]).sum(1),-(d_*Pv[tt]).sum(1)],1)
    tex=Image.open(f'{SCANS}/{tp}/{tp}_LOD0_u0_v0_diffuse.png').convert('RGB').reduce(2);tex=np.asarray(tex);H_,W_=tex.shape[:2];col=tex[np.clip(((1-uv[:,1])*H_).astype(int),0,H_-1),np.clip((uv[:,0]*W_).astype(int),0,W_-1)]
    C=np.zeros((FH,FW,3),'u1');C[on]=col;ok=np.zeros((FH,FW),bool);ok[on]=(d<.004)&(face>.35);z[name]=dict(C=C,ok=ok,on=on,g=gr);print('válido',ok.sum()/on.sum(),'dist mm',np.median(d)*1e3)

# ----- 3. mistura das três peles -----
F=np.asarray(Image.open(OUT/'fields.webp').convert('RGB').resize((FW,FH),Image.LANCZOS),float)/255
grow=(F[...,0]-.5)/8;brow=F[...,2]
x,y,zz=pos[...,0],pos[...,1],pos[...,2];ax=np.abs(x)
def g3(a,m,r):
    w=np.maximum(gf(m.astype(float),r),1e-4);return np.stack([gf(a[...,k]*m,r) for k in range(3)],2)/w[...,None],w
def clean(n,browpad,hairline):
    C=z[n]['C'].astype(float)/255;on=z[n]['on'];ok=z[n]['ok'].copy()
    lum=C.mean(2);cheek=on&ok&(np.abs(ax-.04)<.015)&(np.abs(y-1.655)<.012)&(zz>.1);med=np.median(C[cheek],0);D=C/med
    hair=(grow>-hairline)|(y<1.575)|((zz<.075)&(ax<.07))|((y<1.632)&(zz<.115))|(y<1.584)
    eb=dil(brow>.12,iterations=browpad)|((np.abs(y-1.7085)<.0105)&(ax>.008)&(ax<.062)&(zz>.09)) # sobrancelha do escaneado sai
    eye=np.hypot((ax-.0303)/.0165,(y-1.687)/.0062)<1;mouth=(np.abs(y-1.6141)<.0028)&(ax<.028)&(zz>.1)
    dark=(D.mean(2)<.5*1)&(zz>.09)&(np.abs(y-1.642)>.012) # restos de sombra dura
    gray_=((C[...,0]-C[...,2])<(med[0]-med[2])*.55)&((grow>-.022)|(zz<.115))&~((np.abs(y-1.6141)<.02)&(ax<.04));gray_=dil(gray_&(y>1.66),iterations=6)
    good=on&ok&~gray_&~hair&~eb&~eye&~dark;good=ero(good,iterations=2)
    # buraco: a cor vem do entorno, do mais perto ao mais largo
    fill=np.ones_like(D)*np.median(D[good],0);
    for r in(60,24,10,5):
        a,w=g3(D,good,r);k=np.clip(w*4,0,1)[...,None];fill=fill*(1-k)+a*k
    mid,_=g3(D,good,9);grain=np.where(good[...,None],D/np.maximum(mid,.05),np.nan)
    # grão nos buracos: mesmo espectro dos poros da bochecha, com fases sorteadas, para não repetir desenho
    src=(np.abs(ax-.047)<.01)&(np.abs(y-1.652)<.012)&(x>0)&(zz>.09);ys,xs=np.where(src);yy,xx=int(np.median(ys)),int(np.median(xs));P=36;q=np.nan_to_num(grain[yy-P:yy+P,xx-P:xx+P],nan=1.)-1;q=np.clip(q,-.35,.35)
    win=np.hanning(2*P)[:,None]*np.hanning(2*P);pad=np.zeros((FH,FW,3));pad[:2*P,:2*P]=(q-q.mean((0,1)))*win[...,None];ph=np.fft.fft2(np.random.default_rng(3).normal(size=(FH,FW)))
    t=np.stack([np.fft.ifft2(np.fft.fft2(pad[...,k])*ph).real for k in range(3)],2);t=1+t/t.std((0,1))*np.minimum(q.std((0,1)),.045)*.8;print(n,'grão',q.std((0,1)),'bom',good.sum()/on.sum(),med)
    soft=np.clip(gf(good.astype(float),2.2)*2-1,0,1)[...,None];return D*soft+fill*t*(1-soft),good,med
def low(a,r):return np.stack([gf(a[...,k],r) for k in range(3)],2)
A,ga,_=clean('HSR0040',5,.004);B,gb,_=clean('HSR0023',5,.004);K,gk,_=clean('HSR0042',5,.004)
la,lb=low(A,14),low(B,14);fore=np.clip((y-1.712)/.008,0,1)[...,None];wa=.72*(1-fore)+.15*fore
tash=np.exp(-((ax/.034)**4)-((y-1.628)/.0085)**4)[...,None]*(zz>.11)[...,None]
light=np.sqrt(la*lb)*(wa*(A/la)+(1-wa)*(B/lb));l0=low(light,22);light=light*(1-tash*.55)+(l0*(.5+.5*light/low(light,4)))*tash*.55
def calm(a,m,chroma,tone):
    # cor larga mais contida: o tom de cada jogador vem do jogo, e as sombras presas na foto não podem brigar com a luz
    l=low(a,10);d=a/l;l=l/np.median(l[m],0);g=l.mean(2,keepdims=True);return g**tone*(1+(l/g-1)*chroma)*d
# metade de cada lado: uma marca só de um lado da pessoa escaneada não pode aparecer em todo jogador
near=np.exp(-((ax/.045)**4)-((y-1.618)/.022)**4)[...,None]*(zz>.09)[...,None]
def even(a):l=low(a,3);e=np.sqrt(l*l[::-1]);return a/l*(l*(1-.6)+e*.6)
light=even(light);K=even(K);la2=low(light,9);light=light*(1-near*.6)+near*.6*(la2*(light/low(light,3)))
light=calm(light,ga,.75,.7);K=calm(K,gk,.75,.65)
S3=np.stack([light,K])
T=[np.clip(np.clip(a,0,None)**1.6*128,0,255).astype('u1') for a in(light,K)]
Image.fromarray(np.concatenate(T,1)).save(OUT/'face.webp',quality=80,method=6)

# relevo: passo da altura (em metros) ao longo de u e de v, dos escaneamentos; fora da pele boa, nenhum
g=0;tw=0
for n,share in(('HSR0042',.55),('HSR0040',.45)):
    hair=(grow>-.004)|(y<1.60)|(zz<.085);eye=np.hypot((ax-.0303)/.0150,(y-1.6865)/.0052)<1;mouth=(np.abs(y-1.6141)<.0016)&(ax<.024)
    m=ero(z[n]['ok']&z[n]['on']&~hair&~eye&~mouth,iterations=1);a=np.where(m[...,None],z[n]['g'],0);a=np.clip(a,-.35,.35)
    if n=='HSR0040':a=a*(1-near)
    else:a=a*(1+.4*near)
    edge=np.clip((zz-.095)/.025,0,1)*np.clip((.062-ax)/.012,0,1);calmf=1-.85*np.clip((y-1.712)/.006,0,1);a=a*(edge*calmf)[...,None];a=a-np.stack([gf(a[...,k],55)/np.maximum(gf(m.astype(float),55),.05) for k in(0,1)],2)*m[...,None]
    f=np.clip(gf(m.astype(float),4)*2-1,0,1)[...,None];g=g+a*f*share;tw=tw+share
g=g*.5+g[::-1]*[.5,-.5]
corner=np.exp(-(((ax-.0275)/.007)**2+((y-1.6150)/.0055)**2)**2)*(zz>.09);g=g*(1-corner[...,None]*.9)
g=np.stack([gf(g[...,k],.8) for k in(0,1)],2);print('relevo',np.abs(g).max(),np.percentile(np.abs(g[g!=0]),[50,90,99]))
# poros: o claro e escuro miúdo das peles reais, no lugar do antigo
fine=.5*sum((S3[k]/low(S3[k],7)).mean(2)-1 for k in(0,1));fine=np.clip(fine,-.2,.2)*np.clip((zz-.02)/.04,0,1)*(np.hypot((ax-.0303)/.019,(y-1.687)/.0085)>1)
L=np.clip(128+fine*420,0,255);R=np.clip(128+g/.3*127,0,255)
Image.fromarray(np.concatenate([L,R[...,0],R[...,1]],1).astype('u1')).save(OUT/'lines.webp',quality=84,method=6)
