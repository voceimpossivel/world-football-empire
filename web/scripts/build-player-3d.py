"""
Monta web/public/match3d/player.bin, player.webp e cloth.webp: o jogador da partida em 3D (malha, esqueleto, movimentos e textura).

Só precisa rodar de novo para mudar o modelo ou os movimentos; os dois arquivos prontos ficam no repositório.
  python build-player-3d.py <pasta data do MakeHuman> <cmu_2020_dfe3e9e0.h5> <humanoid_CMU_V2020.xml> <pasta de saída>
  Dependências: numpy scipy pillow h5py mujoco

Origem e licença, também em web/public/match3d/CREDITS.md:
- corpo, camiseta, calça (cortada em calção), chuteira, cabelo e texturas: MakeHuman, CC0 1.0. Pacote makehuman-data do Ubuntu.
- movimentos: captura de movimento da Carnegie Mellon University (mocap.cs.cmu.edu), livre para copiar, mudar e
  redistribuir, na versão ajustada a um esqueleto pelo dm_control (storage.googleapis.com/dm_control).
"""
import json, sys
import h5py, mujoco, numpy as np
from pathlib import Path
from PIL import Image
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation as R, Slerp

MH, H5, XML, OUT = Path(sys.argv[1]), sys.argv[2], sys.argv[3], Path(sys.argv[4])
HEIGHT = 1.80

# ----- esqueleto: nome, pai, articulações do MakeHuman (ponta de baixo), ossos de lá que somam peso aqui, corpo no mocap -----
SIDE = lambda s, m: [
    (f'thigh{s}', 'hips', f'{m}UpLeg_head', [f'{m}UpLeg'], f'{s.lower()}femur'),
    (f'shin{s}', f'thigh{s}', f'{m}Leg_head', [f'{m}Leg'], f'{s.lower()}tibia'),
    (f'foot{s}', f'shin{s}', f'{m}Foot_head', [f'{m}Foot'], f'{s.lower()}foot'),
    (f'toe{s}', f'foot{s}', f'{m}ToeBase_head', [f'{m}ToeBase'], f'{s.lower()}toes')]
ARM = lambda s, m: [
    (f'clavicle{s}', 'chest', f'{m}Shoulder_head', [f'{m}Shoulder'], f'{s.lower()}clavicle'),
    (f'arm{s}', f'clavicle{s}', f'{m}Arm_head', [f'{m}Arm'], f'{s.lower()}humerus'),
    (f'forearm{s}', f'arm{s}', f'{m}ForeArm_head', [f'{m}ForeArm'], f'{s.lower()}radius'),
    (f'hand{s}', f'forearm{s}', f'{m}Hand_head', [f'{m}Hand', f'{m}FingerBase', f'{m}HandFinger1', f'{s}Thumb'], f'{s.lower()}hand')]
BONES = [('hips', None, 'Hips_head', ['Hips', 'LHipJoint', 'RHipJoint'], 'root'), *SIDE('L', 'Left'), *SIDE('R', 'Right'),
         ('waist', 'hips', 'LowerBack_head', ['LowerBack'], 'lowerback'), ('spine', 'waist', 'Spine_head', ['Spine'], 'upperback'),
         ('chest', 'spine', 'Spine1_head', ['Spine1'], 'thorax'), ('neck', 'chest', 'Neck_head', ['Neck', 'Neck1'], 'lowerneck'),
         ('head', 'neck', 'Head_head', ['Head'], 'head'), *ARM('L', 'Left'), *ARM('R', 'Right')]
NAME = [b[0] for b in BONES]; AT = {n: i for i, n in enumerate(NAME)}; PARENT = [AT.get(b[1], -1) for b in BONES]

# ----- corpo -----
base = np.load(MH / '3dobjs/base.npz')['coord'].astype(float)
targets = np.load(MH / 'targets.npz')
def morph(name, k):
    t = f'targets/macrodetails/{name}'
    base[targets[t + '.index']] += k * targets[t + '.vector'].reshape(-1, 3) * 1e-3
for race in ('caucasian', 'african', 'asian'): morph(f'{race}-male-young', 1 / 3)
morph('universal-male-young-averagemuscle-averageweight', .45)
morph('universal-male-young-maxmuscle-averageweight', .55)
morph('proportions/male-young-averagemuscle-averageweight-idealproportions', .6)
rig = json.loads((MH / 'rigs/cmu_mb.mhskel').read_text())
source = json.loads((MH / 'rigs/default_weights.mhw').read_text())['weights']
W = np.zeros((len(base), len(BONES)))
for i, b in enumerate(BONES):
    for m in b[3]:
        for ref in rig['bones'][m].get('weights_reference') or rig['bones'][m]['reference']:
            for v, w in source.get(ref, []): W[v, i] += w
FACE = ('jaw', 'levator', 'eye', 'oculi', 'orbicularis', 'oris', 'risorius', 'temporalis', 'tongue', 'special01', 'special03', 'special04')
for ref, pairs in source.items():  # o que o esqueleto do mocap não tem: rosto vai com a cabeça, peito com o tórax
    for v, w in pairs:
        if ref.startswith(FACE): W[v, AT['head']] += w
        elif ref.startswith('breast'): W[v, AT['chest']] += w
W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
joint = lambda n: base[rig['joints'][n]].mean(0)

def fitted(folder, name, ext='mhclo'):
    """Peça de roupa ajustada ao corpo, do jeito do MakeHuman: cada ponto segue três do corpo mais um afastamento."""
    d = MH / folder / name
    z = np.load(d / f'{name}.npz'); scale = np.ones(3); refs, ws, off, reading = [], [], [], False
    for line in (d / f'{name}.{ext}').read_text(errors='replace').splitlines():
        p = line.split()
        if not p or p[0].startswith('#'): continue
        if p[0] in ('x_scale', 'y_scale', 'z_scale'):
            k = 'xyz'.index(p[0][0]); scale[k] = abs(base[int(p[1]), k] - base[int(p[2]), k]) / float(p[3])
        elif p[0] == 'verts': reading = True
        elif reading and p[0].lstrip('-').isdigit():
            if len(p) == 1: refs.append([int(p[0])] * 3); ws.append([1, 0, 0]); off.append([0, 0, 0])
            elif len(p) >= 9: refs.append([int(x) for x in p[:3]]); ws.append([float(x) for x in p[3:6]]); off.append([float(x) for x in p[6:9]])
        elif p[0] == 'delete_verts': reading = False
    refs, ws, off = np.array(refs), np.array(ws), np.array(off)
    n = len(z['coord']); refs, ws, off = refs[:n], ws[:n], off[:n]
    assert len(refs) == n, (name, len(refs), n)
    pos = (base[refs] * ws[..., None]).sum(1) + off * scale
    wt = np.clip((W[refs] * ws[..., None]).sum(1), 0, None)
    return dict(pos=pos, w=wt / np.maximum(wt.sum(1, keepdims=True), 1e-9), quad=z['fvert'].astype(int), quv=z['fuvs'].astype(int), uv=z['texco'].astype(float))

body = fitted('proxymeshes', 'male1591', 'proxy'); cloth = fitted('clothes', 'male_casualsuit06'); boots = fitted('clothes', 'shoes05')
eyes = fitted('eyes', 'low-poly'); hairs = [fitted('hair', h) for h in ('short04', 'short02')]

floor = boots['pos'][:, 1].min(); top = body['pos'][:, 1].max(); K = HEIGHT / (top - floor)
fix = lambda p: (p - [0, floor, 0]) * K
for part in (body, cloth, boots, eyes, *hairs): part['pos'] = fix(part['pos'])
J = {n: fix(joint(n)) for n in rig['joints']}
HEAD = np.array([J[b[2]] for b in BONES])

def keep(part, mask):
    part['quad'], part['quv'] = part['quad'][mask], part['quv'][mask]; return part
def normals(part):
    q, p = part['quad'], part['pos']; n = np.zeros_like(p)
    f = np.cross(p[q[:, 2]] - p[q[:, 0]], p[q[:, 3]] - p[q[:, 1]])
    for k in range(4): np.add.at(n, q[:, k], f)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
def pieces(part):
    """Número do pedaço ligado de cada vértice."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    q = part['quad']; a, b = np.concatenate([q[:, 0], q[:, 1], q[:, 2]]), np.concatenate([q[:, 1], q[:, 2], q[:, 3]])
    n = len(part['pos']); return connected_components(coo_matrix((np.ones(len(a)), (a, b)), (n, n)), directed=False)[1]

def rim(part):
    e = np.sort(np.concatenate([part['quad'][:, [i, (i + 1) % 4]] for i in range(4)]), 1); e = e[e[:, 0] != e[:, 1]]
    u, c = np.unique(e, axis=0, return_counts=True); return part['pos'][np.unique(u[c == 1])]

# Camiseta e calça vêm juntas: a calça é o pedaço que chega ao tornozelo. Cortada acima do joelho, vira calção.
ids = pieces(cloth); low = np.array([cloth['pos'][ids == i, 1].min() if (ids == i).any() else 9 for i in range(ids.max() + 1)])
trouser = low[ids] < .5
import copy
shirt = keep(copy.deepcopy(cloth), ~trouser[cloth['quad'][:, 0]]); shorts = keep(copy.deepcopy(cloth), trouser[cloth['quad'][:, 0]])
knee = HEAD[AT['shinL'], 1]; HEM = knee + .075
p = shorts['pos']; above = p[:, 1] >= HEM
shorts = keep(shorts, above[shorts['quad']].any(1))
for s, sign in (('L', 1), ('R', -1)):
    a, b = HEAD[AT[f'thigh{s}']], HEAD[AT[f'shin{s}']]
    leg = (np.sign(p[:, 0]) == sign) & (p[:, 1] < a[1] - .02)
    t = np.clip((a[1] - p[:, 1]) / (a[1] - b[1]), 0, 1)[:, None]; axis = a + (b - a) * t
    under = leg & ~above
    p[under, 1] = HEM  # a barra fica reta
    # Pano solto: abre para baixo.
    wide = 1 + .30 * np.clip((a[1] - .06 - p[:, 1]) / (a[1] - .06 - HEM), 0, 1)
    p[leg] = np.stack([axis[leg, 0] + (p[leg, 0] - axis[leg, 0]) * wide[leg], p[leg, 1], axis[leg, 2] + (p[leg, 2] - axis[leg, 2]) * wide[leg]], 1)
# Camisa de jogo é mais larga que camiseta.
n = normals(shirt); loose = np.clip((1.45 - shirt['pos'][:, 1]) / .25, 0, 1)[:, None]
shirt['pos'] += n * (.004 + .007 * loose)

# Gola e punhos: 0,4 na borda, 0 a três centímetros dela. Somado à região, diz onde vai a segunda cor. A barra de baixo fica de fora.
border = rim(shirt); border = border[border[:, 1] > 1.15]; shirt['trim'] = .4 * np.clip(1 - cKDTree(border).query(shirt['pos'])[0] / .034, 0, 1)

# Corpo escondido pela roupa sai, para não furar o pano quando ele dobra. A pele perto das barras fica.
bn = normals(body); worn = np.vstack([shirt['pos'][np.unique(shirt['quad'])], shorts['pos'][np.unique(shorts['quad'])]])
near = cKDTree(worn).query(body['pos'])[0]
waist = HEAD[AT['hips'], 1]
edges = np.vstack([r[(np.abs(r[:, 1] - waist) > .16)] for r in (rim(shirt), rim(shorts))])
edge = cKDTree(edges).query(body['pos'])[0]
hidden = (near < .07) & (edge > .055) & (body['pos'][:, 1] > HEM) & (body['pos'][:, 1] < HEAD[AT['neck'], 1] + .03)
ankle = HEAD[AT['footL'], 1]
hidden |= body['pos'][:, 1] < ankle - .035
rim_ = rim(boots); hidden |= (cKDTree(boots['pos'][np.unique(boots['quad'])]).query(body['pos'])[0] < .035) & (cKDTree(rim_).query(body['pos'])[0] > .02) & (body['pos'][:, 1] < rim_[:, 1].max() - .01)
ghost = body['w'].sum(1) < .5  # sem osso: o que a calça cobria
body = keep(body, ~hidden[body['quad']].all(1) & ~ghost[body['quad']].any(1))
# Meião: engrossa a canela.
SOCK = knee - .055
sock = (body['pos'][:, 1] < SOCK) & (np.abs(body['pos'][:, 0]) < .4)
body['pos'] += normals(body) * (sock * np.clip((body['pos'][:, 1] - ankle) / .03, -.5, 1) * .006)[:, None]
boots['pos'] += normals(boots) * .005
# O calçado traz um pedaço de meia, solto do resto: vai na cor do meião.
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
bq = boots['quad']; pair = np.vstack([bq[:, [0, 1]], bq[:, [1, 2]], bq[:, [2, 3]]]); _, piece = connected_components(coo_matrix((np.ones(len(pair)), pair.T), shape=(len(boots['pos']),) * 2))
high_ = [k for k in np.unique(piece[bq]) if boots['pos'][piece == k, 1].max() > rim_[:, 1].max() - .02]; boots['trim'] = .4 * np.isin(piece, high_)
print('pedaços do calçado', {int(k): boots['pos'][piece == k, 1].min().round(3).tolist() for k in high_}, len(np.unique(piece[bq])))

# ----- uma malha só: cada parte sabe sua região, e o desenho escolhe a cor por ela -----
SKIN, SHIRT, SHORTS, BOOT, HAIR, EYE = range(6)
# Lugar de cada textura no atlas 2048 x 1024: x, y, largura, altura, de 0 a 1, com y para cima.
PLACE = {SKIN: (0, 0, .5, 1), SHIRT: (.5, .5, .25, .5), SHORTS: (.5, .5, .25, .5), BOOT: (.75, .5, .25, .5), EYE: (.75, 0, .125, .25), 'hair0': (.5, 0, .25, .5), 'hair1': (.75, .25, .125, .25)}
cols = {k: [] for k in ('pos', 'nor', 'uv', 'reg', 'bi', 'bw')}; groups = []; total = 0
def add(part, region, place, group):
    global total
    n = normals(part); key = np.stack([part['quad'].ravel(), part['quv'].ravel()], 1)
    u, inv = np.unique(key, axis=0, return_inverse=True); q = inv.reshape(-1, 4) + total
    x, y, w, h = place; uv = part['uv'][u[:, 1]]
    top4 = np.argsort(-part['w'][u[:, 0]], 1)[:, :4]; bw = np.take_along_axis(part['w'][u[:, 0]], top4, 1); bw /= bw.sum(1, keepdims=True)
    cols['pos'].append(part['pos'][u[:, 0]]); cols['nor'].append(n[u[:, 0]]); cols['uv'].append(np.clip(uv, 0, 1) * [w, h] + [x, y])
    cols['reg'].append(region + part.get('trim', np.zeros(len(part['pos'])))[u[:, 0]]); cols['bi'].append(top4); cols['bw'].append(bw)
    tri = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]); tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
    if groups and groups[-1][0] == group: groups[-1][1].append(tri)
    else: groups.append((group, [tri]))
    total += len(u); print(group, region, len(u), 'vértices', len(tri), 'triângulos')
add(body, SKIN, PLACE[SKIN], 'body'); add(eyes, EYE, PLACE[EYE], 'body'); add(shirt, SHIRT, PLACE[SHIRT], 'body'); add(shorts, SHORTS, PLACE[SHORTS], 'body'); add(boots, BOOT, PLACE[BOOT], 'body')
for i, h in enumerate(hairs): add(h, HAIR, PLACE[f'hair{i}'], f'hair{i}')
V = {k: np.concatenate(v) for k, v in cols.items()}

# ----- textura: valores em volta de 1/2, que clareiam ou escurecem a cor escolhida no jogo; na pele, com cor (lábios, orelhas, juntas) -----
def gray(path, size, resize=Image.LANCZOS):
    im = Image.open(path)
    if im.mode == 'RGBA': im = Image.alpha_composite(Image.new('RGBA', im.size, (60, 60, 60, 255)), im)
    return np.asarray(im.convert('L').resize(size, resize), float)
atlas = np.full((1024, 2048, 3), 128.0)
def put(img, place):
    x, y, w, h = place; H_, W_, _ = atlas.shape; img = img if img.ndim == 3 else img[..., None]; r = slice(int((1 - y - h) * H_), int((1 - y) * H_)); c = slice(int(x * W_), int((x + w) * W_)); atlas[r, c] = np.clip(img, 0, 255)
def spread(img, *parts):
    """Fora dos pedaços da peça, repete a cor da beirada: sem isso o fundo da textura risca as costuras."""
    from PIL import ImageDraw
    from scipy.ndimage import binary_erosion, distance_transform_edt
    h, w = img.shape; mask = Image.new('L', (w, h)); d = ImageDraw.Draw(mask)
    for part in parts:
        for q in part['uv'][part['quv']]: d.polygon([(x * w, (1 - y) * h) for x, y in q], fill=255)
    _, near_ = distance_transform_edt(~binary_erosion(np.asarray(mask) > 0, iterations=1), return_indices=True)
    return img[near_[0], near_[1]]
size = lambda pl: (int(pl[2] * 2048), int(pl[3] * 1024))
s = np.asarray(Image.open(MH / 'skins/textures/young_lightskinned_male_diffuse2.png').convert('RGB').resize((1024, 1024), Image.LANCZOS), float); put((s / np.median(s[100:400, 200:600], axis=(0, 1))) ** 1.7 * 128, PLACE[SKIN])
ao = gray(MH / 'clothes/male_casualsuit06/male_casualsuit06_ao.png', size(PLACE[SHIRT])); ao = spread(ao, shirt, shorts); put(ao / np.percentile(ao, 80) * 128, PLACE[SHIRT])
b = gray(MH / 'clothes/shoes05/shoes05_diffuse.png', size(PLACE[BOOT])); put(28 + spread(b, boots) * .62, PLACE[BOOT])
e = gray(MH / 'eyes/materials/brown_eye.png', size(PLACE[EYE])); put(e * .75, PLACE[EYE])
for i, h in enumerate(('short04', 'short02')):
    x = gray(MH / f'hair/{h}/{h}_diffuse.png', size(PLACE[f'hair{i}'])); x = spread(x, hairs[i]); put(x / np.median(x) * 110, PLACE[f'hair{i}'])
OUT.mkdir(parents=True, exist_ok=True)
Image.fromarray(atlas.astype(np.uint8)).save(OUT / 'player.webp', quality=86, method=6)
# Dobras do tecido, na mesma posição da camisa e do calção no atlas, em arquivo próprio e mais nítido.
Image.open(MH / 'clothes/male_casualsuit06/male_casualsuit06_normal.png').convert('RGB').resize((1024, 1024), Image.LANCZOS).save(OUT / 'cloth.webp', quality=88, method=6)

# ----- movimentos -----
model = mujoco.MjModel.from_xml_path(XML); data = mujoco.MjData(model); data.qpos[:] = 0; mujoco.mj_forward(model, data)
at = {model.body(i).name.split('/')[-1]: i for i in range(model.nbody)}
quat = lambda q: R.from_quat(np.asarray(q)[..., [1, 2, 3, 0]])
Q0 = {b[4]: quat(data.xquat[at[b[4]]]) for b in BONES}; P0 = {n: data.xpos[i].copy() for n, i in at.items()}
def swing(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b); c = np.cross(a, b); s_ = np.linalg.norm(c)
    return R.identity() if s_ < 1e-9 else R.from_rotvec(c / s_ * np.arctan2(s_, a @ b))
# Pose do nosso esqueleto que corresponde à pose zero do mocap.
G0 = {}
NEXT = {'thigh': 'shin', 'shin': 'foot', 'arm': 'forearm', 'forearm': 'hand'}
for i, b in enumerate(BONES):
    kind, s = b[0][:-1], b[0][-1]; up = G0[b[1]] if b[1] else R.identity()
    if kind in NEXT and s in 'LR':
        g = up if kind in ('shin', 'forearm') else R.identity(); c = AT[NEXT[kind] + s]; src = BONES[c][4]
        G0[b[0]] = swing(g.apply(HEAD[c] - HEAD[i]), P0[src] - P0[b[4]]) * g
    elif kind in ('foot', 'toe', 'hand'): G0[b[0]] = up
    else: G0[b[0]] = R.identity()
f5 = h5py.File(H5); 
# O arquivo não guarda o corpo lhipjoint (parado em relação à raiz) e repete a cabeça: até ela, cada corpo está uma posição antes
# do que está no modelo. Conferido refazendo a pose pelos ângulos das juntas (ver a verificação em `raw`).
names = {n: i - 1 - (at['lhipjoint'] < i <= at['head']) for n, i in at.items()}
HIP0 = HEAD[0, 1]; FPS = 30.0
def raw(clip, a=None, b=None):
    w = f5[f'CMU_{clip}/walkers/walker_0']; body_q = w['body_quaternions'][()].T.reshape(-1, 31, 4)[a:b]; pos = w['position'][()].T[a:b]; dt = float(f5[f'CMU_{clip}'].attrs['dt'])
    toY = R.from_euler('x', -90, degrees=True)  # z para cima vira y para cima
    pos = toY.apply(pos); root = toY * quat(body_q[:, 0])
    ahead = root.apply([0, 0, 1]); yaw = np.unwrap(np.arctan2(ahead[:, 0], ahead[:, 2]))
    data.qpos[:] = w['joints'][()].T[a:b][0]; mujoco.mj_forward(model, data)
    for b_ in BONES:
        off = (quat(body_q[0, 0]) * quat(data.xquat[at[b_[4]]])).inv() * quat(body_q[0, names[b_[4]]])
        assert off.magnitude() < .05, (clip, b_[0], off.magnitude())
    G = [toY * quat(body_q[:, names[b_[4]]]) * Q0[b_[4]].inv() * G0[b_[0]] for b_ in BONES]
    return G, pos, yaw, dt
def local(G, turn):
    """Rotação de cada osso em relação ao pai, com o corpo virado para +z."""
    G = [turn * g for g in G]; return np.stack([(G[i] if PARENT[i] < 0 else G[PARENT[i]].inv() * G[i]).as_quat() for i in range(len(BONES))], 1)
LEG = None
def finish(q, hips, name, seconds, speed=0., loop=False, **more):
    for t in range(1, len(q)): q[t] *= np.where((q[t] * q[t - 1]).sum(-1, keepdims=True) < 0, -1, 1)
    CLIPS.append(dict(name=name, frames=len(q), seconds=round(seconds, 3), speed=round(speed, 3), loop=loop, **more)); QUATS.append(q); HIPS.append(hips)
    print(name, len(q), 'quadros', round(seconds, 2), 's', round(speed, 2), 'm/s', more)
def resample(q, x, n, closed):
    t = np.linspace(0, len(q) - 1, n + 1 if closed else n); t = t[:n]
    return np.stack([Slerp(np.arange(len(q)), R.from_quat(q[:, j]))(t).as_quat() for j in range(q.shape[1])], 1), np.stack([np.interp(t, np.arange(len(x)), x[:, k]) for k in range(x.shape[1])], 1)
def feet(q, hips):
    """Altura da sola mais baixa e o avanço de cada pé, para pôr o corpo no chão e acertar o passo."""
    G = [None] * len(BONES); P = [None] * len(BONES)
    for i in range(len(BONES)):
        l = R.from_quat(q[:, i])
        if PARENT[i] < 0: G[i] = l; P[i] = HEAD[0] + hips
        else: G[i] = G[PARENT[i]] * l; P[i] = P[PARENT[i]] + G[PARENT[i]].apply(HEAD[i] - HEAD[PARENT[i]])
    # O que toca o chão: a sola, na altura que as articulações do pé têm em repouso, ou, caído, o resto do corpo com sua grossura.
    thick = dict(hips=.12, chest=.13, head=.07, **{f'{n}{s}': r for s in 'LR' for n, r in dict(shin=.06, forearm=.05, hand=.03, arm=.07).items()}, **{f'{n}{s}': HEAD[AT[f'{n}{s}'], 1] for s in 'LR' for n in ('foot', 'toe')})
    sole = np.min([P[AT[n]][:, 1] - r for n, r in thick.items()], 0)
    return sole, P[AT['footL']][:, 2] - P[AT['footR']][:, 2]
CLIPS, QUATS, HIPS = [], [], []
SCALE = HIP0 / 1.02  # altura do quadril do mocap em pé
def cycle(name, clip, a=None, b=None, least=.5, most=1.5, side=None):
    G, pos, yaw, dt = raw(clip, a, b); way = np.polyfit(np.arange(len(pos)), pos, 1)[0]
    heading = np.arctan2(way[0], way[2]) if side is None else np.arctan2(way[0], way[2]) - side
    q = local(G, R.from_euler('y', -heading)); n = len(q); best = None
    # A repetição que melhor fecha: mesma pose e mesmo movimento no começo e no fim.
    f = R.from_quat(q.reshape(-1, 4)).as_matrix().reshape(n, len(BONES), 9)[:, [AT[x] for x in NAME if 'hand' not in x and 'toe' not in x]].reshape(n, -1)
    for P_ in range(int(least / dt), min(n - 2, int(most / dt)) + 1):
        for s0 in range(1, n - P_ - 1):
            d = np.abs(f[s0] - f[s0 + P_]).mean() + np.abs(f[s0 - 1] - f[s0 + P_ - 1]).mean() + np.abs(f[s0 + 1] - f[s0 + P_ + 1]).mean()
            if best is None or d < best[0]: best = (d, s0, P_)
    d, s0, P_ = best; q = q[s0:s0 + P_ + 1]; x = pos[s0:s0 + P_ + 1]; speed = np.linalg.norm((x[-1] - x[0])[[0, 2]]) / (P_ * dt)
    x = R.from_euler('y', -heading).apply(x); line = np.linspace(0, 1, P_ + 1)[:, None]; x = x - x[0] * [1, 0, 1] - (x[-1] - x[0]) * line; x[:, [0, 2]] -= x[:, [0, 2]].mean(0)
    # Espalha a diferença que sobrou pelo ciclo todo.
    for j in range(len(BONES)):
        gap = (R.from_quat(q[0, j]) * R.from_quat(q[-1, j]).inv()).as_rotvec(); q[:, j] = (R.from_rotvec(gap * (line - .5) ) * R.from_quat(q[:, j])).as_quat()
    q, x = resample(q, x, 32, True); hips = np.stack([x[:, 0] * SCALE, x[:, 1] * SCALE - HIP0, x[:, 2] * SCALE], 1)
    sole, ahead = feet(q, hips); hips[:, 1] -= np.percentile(sole, 6)
    if side is None or side: k = int(np.argmax(ahead)); q, hips = np.roll(q, -k, 0), np.roll(hips, -k, 0)  # fase 0: pé esquerdo à frente
    finish(q, hips, name, P_ * dt, speed * SCALE, True, gap=round(float(d), 3))
def shot(name, clip, a, b, fps=30, ground=True, front=0, **more):
    G, pos, yaw, dt = raw(clip, a, b); turn = R.from_euler('y', -np.median(yaw[front:front + 5])); q = local(G, turn); x = turn.apply(pos); x = x - x[0] * [1, 0, 1]
    n = max(2, round((len(q) - 1) * dt * fps) + 1); q, x = resample(q, x, n, False); hips = np.stack([x[:, 0] * SCALE, x[:, 1] * SCALE - HIP0, x[:, 2] * SCALE], 1)
    sole, _ = feet(q, hips); hips[:, 1] -= sole if ground else np.percentile(sole, 10)
    if name.startswith('kick'):  # instante do toque: quando o pé passa mais depressa para a frente
        _, ahead = feet(q, hips); fast = np.gradient(-ahead if name == 'kickR' else ahead); more['hit'] = round(float(np.argmax(fast)) / fps, 3)
    finish(q, hips, name, (len(G[0]) - 1) * dt, **more)

cycle('walk', '035_01', least=.8, most=1.4)
cycle('jog', '035_20', least=.5, most=.9)
cycle('run', '016_46', least=.5, most=.9)
cycle('sprint', '127_08', least=.45, most=.8)
cycle('back', '069_53', least=.8, most=1.6, side=np.pi)
cycle('left', '069_66', least=.8, most=1.8, side=np.pi / 2)
cycle('right', '069_63', least=.8, most=1.8, side=-np.pi / 2)
cycle_still = lambda name, clip, a, b: shot(name, clip, a, b, fps=10, loop=True)
cycle_still('idle', '040_12', 2230, 2330)
cycle_still('ready', '124_04', 55, 95)
shot('kickR', '127_02', 140, 215)
shot('kickL', '127_02', 262, 330)
shot('jump', '016_01', 14, 62, ground=False)
shot('catch', '124_04', 100, 190, ground=False)
shot('reach', '040_12', 440, 476)
shot('getup', '077_16', 60, 330, fps=15)
shot('wings', '132_01', 120, 220, fps=10, loop=True)

# ----- arquivo: uint32 tamanho do cabeçalho, cabeçalho JSON, e os vetores em seguida, cada um alinhado em 4 bytes -----
index = np.concatenate([np.concatenate(t) for _, t in groups]); start = 0; parts = {}
for g, t in groups: n_ = sum(len(x) for x in t) * 3; parts[g] = [start, n_]; start += n_
low_, high = V['pos'].min(0), V['pos'].max(0)
bw = np.floor(V['bw'] * 255 + .5).astype(int); bw[:, 0] += 255 - bw.sum(1)
arrays = {
    'position': np.round((V['pos'] - low_) / (high - low_) * 65535).astype('<u2'), 'normal': np.round(V['nor'] * 127).astype('i1'), 'uv': np.round(V['uv'] * 65535).astype('<u2'),
    'region': np.round(V['reg'] * 50).astype('u1'), 'bone': V['bi'].astype('u1'), 'weight': bw.astype('u1'), 'index': index.astype('<u2'),
    'quat': np.round(np.concatenate(QUATS) * 32767).astype('<i2'), 'hips': np.round(np.concatenate(HIPS) * 10000).astype('<i2')}
blob, where = b'', {}
for k, a in arrays.items(): where[k] = [len(blob), a.size]; blob += a.tobytes(); blob += b'\0' * (-len(blob) % 4)
head = json.dumps(dict(vertices=total, box=[low_.round(6).tolist(), high.round(6).tolist()], parts=parts, arrays=where, clips=CLIPS,
    bones=[dict(name=n_, parent=PARENT[i], at=HEAD[i].round(5).tolist()) for i, n_ in enumerate(NAME)], sock=round(SOCK, 4), hem=round(HEM, 4)), separators=(',', ':')).encode()
head += b' ' * (-len(head) % 4)
(OUT / 'player.bin').write_bytes(np.uint32(len(head)).tobytes() + head + blob)
print(total, 'vértices', len(index), 'triângulos', (OUT / 'player.bin').stat().st_size, 'bytes', (OUT / 'player.webp').stat().st_size, 'bytes de textura')
