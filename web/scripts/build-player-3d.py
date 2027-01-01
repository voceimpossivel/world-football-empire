"""
Monta web/public/match3d/player.bin, faces.bin, player.webp, face.webp, lines.webp e cloth.webp: o jogador da partida em 3D (malha, esqueleto,
movimentos, texturas e as mudanças de corpo e rosto que fazem um jogador diferente do outro).

Só precisa rodar de novo para mudar o modelo ou os movimentos; os arquivos prontos ficam no repositório.
  python build-player-3d.py <pasta data do MakeHuman> <cmu_2020_dfe3e9e0.h5> <humanoid_CMU_V2020.xml> <pasta de saída>
  Com "-" no lugar dos dois arquivos de movimento, aproveita os movimentos do player.bin que já está na pasta de saída.
  Dependências: numpy scipy pillow, e h5py mujoco para refazer os movimentos

Origem e licença, também em web/public/match3d/CREDITS.md:
- corpo, camiseta, calça (cortada em calção), chuteira, cabelo e texturas: MakeHuman, CC0 1.0. Pacote makehuman-data do Ubuntu.
- movimentos: captura de movimento da Carnegie Mellon University (mocap.cs.cmu.edu), livre para copiar, mudar e
  redistribuir, na versão ajustada a um esqueleto pelo dm_control (storage.googleapis.com/dm_control).
"""
import json, sys
import numpy as np
from pathlib import Path
from PIL import Image
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation as R, Slerp

MH, H5, XML, OUT = Path(sys.argv[1]), sys.argv[2], sys.argv[3], Path(sys.argv[4]); MOVES = H5 != '-'
HEIGHT = 1.80
SHOULDER = .188  # metros do meio do corpo à articulação do ombro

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
BASE = np.load(MH / '3dobjs/base.npz'); base = BASE['coord'].astype(float)
targets = np.load(MH / 'targets.npz')
def target(name):
    d = np.zeros_like(base); d[targets[f'targets/{name}.index']] = targets[f'targets/{name}.vector'].reshape(-1, 3) * 1e-3; return d
def morph(name, k): base[:] += k * target(f'macrodetails/{name}')
for race in ('caucasian', 'african', 'asian'): morph(f'{race}-male-young', 1 / 3)
morph('universal-male-young-averagemuscle-averageweight', .85)
morph('universal-male-young-maxmuscle-averageweight', .15)
morph('proportions/male-young-averagemuscle-averageweight-idealproportions', .15)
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

# Mão solta: o modelo vem com os dedos esticados e abertos. Dobra cada junta para a palma e encolhe um pouco a mão.
full_rig = json.loads((MH / 'rigs/default.mhskel').read_text())
def relax():
    at = lambda n, end='head': base[full_rig['joints'][f'{n}____{end}']].mean(0)
    for s in 'LR':
        wrist = at(f'wrist.{s}'); along = at(f'finger3-1.{s}') - wrist; across = at(f'finger2-1.{s}') - at(f'finger5-1.{s}'); palm = np.cross(across, along); palm /= np.linalg.norm(palm); palm *= np.sign(palm @ (at(f'finger1-3.{s}', 'tail') - wrist))
        share = lambda names: np.bincount(np.array([v for n in names for v, _ in source.get(n, [])], int), np.array([w for n in names for _, w in source.get(n, [])]), len(base))
        for f, turn in ((2, (9, 12, 7)), (3, (12, 15, 8)), (4, (15, 17, 9)), (5, (17, 18, 10)), (1, (2, 8, 8))):
            for k in (3, 2, 1):
                here = at(f'finger{f}-{k}.{s}'); way = at(f'finger{f}-{k}.{s}', 'tail') - here; axis = np.cross(way, palm); axis /= np.linalg.norm(axis); w = np.clip(share([f'finger{f}-{j}.{s}' for j in range(k, 4)]), 0, 1)[:, None]
                base[:] += w * (R.from_rotvec(axis * np.radians(turn[k - 1])).apply(base - here) + here - base)
        w = np.clip(share([f'finger{f}-{k}.{s}' for f in range(1, 6) for k in (1, 2, 3)] + [f'metacarpal{k}.{s}' for k in range(1, 5)]), 0, 1)[:, None]; base[:] += w * (base - wrist) * -.02
# Proporção medida em atletas: braço mais comprido, canela um pouco menor, punho e panturrilha mais fortes.
for m, k in (('lowerleg-scale-vert-decr', .35), ('upperleg-scale-vert-decr', .1), ('upperleg-muscle-incr', .3), ('upperleg-scale-depth-incr', .15), ('lowerarm-scale-horiz-incr', .3), ('lowerarm-scale-depth-incr', .3)):
    for s_ in 'lr': base[:] += k * target(f'armslegs/{s_}-{m}')
for m, k in (('scale-horiz-decr', .12),): base[:] += k * target(f'torso/torso-{m}')
relax()
def stretch(upper, lower):
    """Comprimento do braço e do antebraço, ao longo do próprio osso, sem engrossar nem afinar."""
    known_ = np.flatnonzero(W.sum(1) > .5); near_ = known_[cKDTree(base[known_]).query(base)[1]]; w_ = W[near_]
    for m, s in (('Left', 'L'), ('Right', 'R')):
        a, e, h = (joint(f'{m}{n}_head') for n in ('Arm', 'ForeArm', 'Hand')); mine = w_[:, [AT[f'{n}{s}'] for n in ('arm', 'forearm', 'hand')]].sum(1)[:, None]
        t, u = (np.clip(((base - p) @ (q - p)) / ((q - p) @ (q - p)), 0, 1)[:, None] for p, q in ((a, e), (e, h)))
        base[:] += mine * (t * (e - a) * (upper - 1) + u * (h - e) * (lower - 1))
stretch(1.08, .885)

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

KEPT = {}
def once(name, make):
    """O que se decide uma vez, no corpo padrão, vale para todos os outros: só os pontos mudam de lugar."""
    if name not in KEPT: KEPT[name] = make()
    return KEPT[name]
def on_head(p, uv):
    """Faces que pertencem à cabeça, pelo lugar delas na textura."""
    x, y, w, h = CROP; return (p[:, :, 1] > 1.5).all(1) & (np.abs(p[:, :, 0]) < .13).all(1) & ((uv[:, :, 0] > x) & (uv[:, :, 0] < x + w) & (uv[:, :, 1] > y) & (uv[:, :, 1] < y + h)).all(1)
def whole_head(p):
    """Faces da pele da cabeça no modelo inteiro, sem o que fica dentro da boca."""
    raw, at = BASE['fgstr'].tobytes(), list(BASE['fgidx']) + [None]; names = [raw[a:b].decode() for a, b in zip(at, at[1:])]
    skin = BASE['group'] == names.index('body'); q, t = BASE['fvert'][skin].astype(int), BASE['fuvs'][skin].astype(int)
    mine = on_head(p[q], BASE['texco'][t].astype(float))
    return q[mine], t[mine]
# O pedaço da textura de pele do MakeHuman onde fica a cabeça: x, y, largura, altura, com y para cima.
CROP = (.6328, .1406, .3672, .6875)

def shaped():
    """O jogador vestido, no corpo que está em `base` agora."""
    body = fitted('proxymeshes', 'male1591', 'proxy'); cloth = fitted('clothes', 'male_casualsuit06'); boots = fitted('clothes', 'shoes05')
    eyes = fitted('eyes', 'low-poly')

    floor = once('floor', lambda: boots['pos'][:, 1].min()); K = once('K', lambda: HEIGHT / (body['pos'][:, 1].max() - floor))
    fix = lambda p: (p - [0, floor, 0]) * K
    for part in (body, cloth, boots, eyes): part['pos'] = fix(part['pos'])
    def skeleton():
        at = np.array([fix(joint(b[2])) for b in BONES])
        # O ombro gira no meio da cabeça do úmero, e não na beirada do deltoide, onde o esqueleto do MakeHuman o põe: era isso que estufava a camisa e alargava o jogador.
        for s in 'LR': at[AT[f'arm{s}'], 0] *= SHOULDER / abs(at[AT[f'arm{s}'], 0])
        return at
    HEAD = once('HEAD', skeleton)

    # Camiseta e calça vêm juntas: a calça é o pedaço que chega ao tornozelo. Cortada acima do joelho, vira calção.
    ids = pieces(cloth); low = np.array([cloth['pos'][ids == i, 1].min() if (ids == i).any() else 9 for i in range(ids.max() + 1)])
    trouser = once('trouser', lambda: low[ids] < .5)
    shirt = keep(copy.deepcopy(cloth), ~trouser[cloth['quad'][:, 0]]); shorts = keep(copy.deepcopy(cloth), trouser[cloth['quad'][:, 0]])
    knee = HEAD[AT['shinL'], 1]; HEM = knee + .075
    p = shorts['pos']; above = once('above', lambda: p[:, 1] >= HEM)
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
    shirt['pos'] += n * (.003 + .004 * loose)

    # Camisa de jogo cai solta: cobre o alto do calção, não segue a cintura, e a manga chega perto do cotovelo.
    p = shirt['pos']; hip, top_ = HEAD[AT['hips']], 1.30; sleeve = np.clip((shirt['w'][:, [AT[a + b] for a in ('arm', 'forearm') for b in 'LR']].sum(1) - .25) / .5, 0, 1); trunk_ = 1 - sleeve
    end = once('hem', lambda: p[np.unique(shirt['quad'])][:, 1].min()); down = np.clip((top_ - p[:, 1]) / (top_ - end), 0, 1) * trunk_
    chest_ = once('chest', lambda: (np.abs(p[(np.abs(p[:, 1] - 1.30) < .03) & (trunk_ > .9), 0]).max()))
    mid = np.stack([0 * p[:, 0], p[:, 1], hip[2] + .012 + 0 * p[:, 0]], 1); away = p - mid; far_ = np.linalg.norm(away[:, [0, 2]] / [1, .60], axis=1)
    want = np.maximum(far_ + .015 * down, chest_ * (.90 - .07 * np.sin(np.pi * np.clip(down * 1.1, 0, 1)))); p += away * [1, 0, 1] * ((want / np.maximum(far_, 1e-6) - 1) * np.clip(down * 2.2, 0, 1))[:, None]
    p[:, 1] -= .060 * down ** 1.2
    for s in 'LR':
        a, b = HEAD[AT[f'arm{s}']], HEAD[AT[f'forearm{s}']]; way = (b - a) / np.linalg.norm(b - a); mine = sleeve * (np.sign(p[:, 0]) == np.sign(a[0])); t = np.clip((p - a) @ way, 0, None); p += way * (t * .30 * mine)[:, None]
    shirt['pos'] = p
    # A barra acompanha um pouco as coxas, como o calção embaixo dela.
    legs_ = cKDTree(shorts['pos'][np.unique(shorts['quad'])]); sw = shorts['w'][np.unique(shorts['quad'])][legs_.query(p)[1]]; k_ = np.clip((hip[1] + .09 - p[:, 1]) / .13, 0, .92) * trunk_; shirt['w'] = shirt['w'] * (1 - k_[:, None]) + sw * k_[:, None]

    # O calção que fica por baixo da camisa sai: só sobra a beirada, para nunca furar o pano.
    hem_ = once('hem_', lambda: p[np.unique(shirt['quad'])][:, 1].min()); under_ = once('under', lambda: (shorts['pos'][shorts['quad']][:, :, 1] > hem_ + .045).all(1)); shorts = keep(shorts, ~under_)

    # Na axila o osso de cada ponto muda de uma vez, e o pano rasgaria com o braço erguido: espalha os pesos pelos vizinhos.
    q_ = shirt['quad']; to = np.vstack([q_[:, [k, (k + 1) % 4]] for k in range(4)]); to = np.vstack([to, to[:, ::-1]])
    for _ in range(6):
        sum_ = shirt['w'].copy(); np.add.at(sum_, to[:, 0], shirt['w'][to[:, 1]]); shirt['w'] = sum_ / np.maximum(sum_.sum(1, keepdims=True), 1e-9)

    # Gola e punhos: 0,4 na borda, 0 a três centímetros dela. Somado à região, diz onde vai a segunda cor. A barra de baixo fica de fora.
    border = rim(shirt); border = border[border[:, 1] > 1.15]; shirt['trim'] = once('collar', lambda: .4 * np.clip(1 - cKDTree(border).query(shirt['pos'])[0] / .034, 0, 1))

    # Corpo escondido pela roupa sai, para não furar o pano quando ele dobra. A pele perto das barras fica.
    bn = normals(body); worn = np.vstack([shirt['pos'][np.unique(shirt['quad'])], shorts['pos'][np.unique(shorts['quad'])]])
    near = cKDTree(worn).query(body['pos'])[0]
    waist = HEAD[AT['hips'], 1]
    edges = np.vstack([r[(np.abs(r[:, 1] - waist) > .16)] for r in (rim(shirt), rim(shorts))])
    edge = cKDTree(edges).query(body['pos'])[0]
    # O punho pende ao lado das costelas: para a pele do tronco só contam a gola e a barra, senão ela fura a camisa quando o braço sobe.
    cuff = (np.abs(edges[:, 0]) > .2) & (edges[:, 1] > 1.2) & (edges[:, 1] < 1.42); trunk = body['w'][:, [AT[a + b] for a in ('arm', 'forearm', 'hand') for b in 'LR']].sum(1) < .75
    edge = np.where(trunk, cKDTree(edges[~cuff]).query(body['pos'])[0], edge)
    hidden = (near < .07) & (edge > .055) & (body['pos'][:, 1] > HEM) & (body['pos'][:, 1] < HEAD[AT['neck'], 1] + .03)
    ankle = HEAD[AT['footL'], 1]
    hidden |= body['pos'][:, 1] < ankle - .035
    rim_ = rim(boots); hidden |= (cKDTree(boots['pos'][np.unique(boots['quad'])]).query(body['pos'])[0] < .035) & (cKDTree(rim_).query(body['pos'])[0] > .02) & (body['pos'][:, 1] < rim_[:, 1].max() - .01)
    ghost = body['w'].sum(1) < .5  # sem osso: o que a calça cobria
    hidden, ghost = once('hidden', lambda: (hidden, ghost))
    # O que sobra de pele sob a camisa, na axila e nos ombros, recua três centímetros, para não furar o pano com o braço erguido.
    body['pos'] = body['pos'] - bn * (.03 * (hidden & (body['pos'][:, 1] > 1.2) & (body['pos'][:, 1] < HEAD[AT['neck'], 1] - .06)))[:, None]
    body = keep(body, ~hidden[body['quad']].all(1) & ~ghost[body['quad']].any(1))
    # Meião: engrossa a canela.
    SOCK = knee - .055
    sock = once('sock', lambda: (body['pos'][:, 1] < SOCK) & (np.abs(body['pos'][:, 0]) < .4))
    body['pos'] += normals(body) * (sock * np.clip((body['pos'][:, 1] - ankle) / .03, -.5, 1) * .006)[:, None]
    # Panturrilha e caneleira: a perna de jogador não é um cano.
    leg = body['pos']; bump = lambda y, at, wide: np.exp(-((y - at) / wide) ** 2); n_ = normals(body)
    swell = sock * (bump(leg[:, 1], ankle + (SOCK - ankle) * .70, .075) * np.clip(-n_[:, 2], 0, 1) * .011 + bump(leg[:, 1], ankle + (SOCK - ankle) * .55, .085) * np.clip(n_[:, 2], 0, 1) * .006)
    body['pos'] = leg + n_ * swell[:, None]
    boots['pos'] += normals(boots) * .003
    # Chuteira é mais justa que o tênis do modelo: estreita, baixa e com o bico fino.
    b_ = boots['pos'].copy(); half, tip = np.quantile(b_[:, 2], .5), b_[:, 2].max(); inner = [np.median(b_[(np.sign(b_[:, 0]) == s) & (b_[:, 1] < ankle), 0]) for s in (1, -1)]
    def slim(p, more=0.):  # o pé dentro da chuteira encolhe junto, um pouco mais, para não furar
        low = np.clip((ankle + .01 - p[:, 1]) / .05, 0, 1) * (np.abs(p[:, 0]) < .4); mid = np.where(p[:, 0] > 0, *inner); toe = np.clip((p[:, 2] - half) / (tip - half), 0, 1)
        return np.stack([mid + (p[:, 0] - mid) * (1 - low * (.12 + .06 * toe + more)), p[:, 1] * (1 - low * (.06 + .16 * toe + more)), p[:, 2]], 1)
    print('chuteira', round(float(b_[:, 2].max() - b_[:, 2].min()), 3), 'largura', round(float(np.ptp(b_[b_[:, 0] > 0][:, 0])), 3))
    boots['pos'] = slim(b_); body['pos'] = slim(body['pos'], .14)
    # O calçado traz um pedaço de meia, solto do resto: vai na cor do meião.
    bq = boots['quad']; pair = np.vstack([bq[:, [0, 1]], bq[:, [1, 2]], bq[:, [2, 3]]]); _, piece = connected_components(coo_matrix((np.ones(len(pair)), pair.T), shape=(len(boots['pos']),) * 2))
    high_ = [k for k in np.unique(piece[bq]) if boots['pos'][piece == k, 1].max() > rim_[:, 1].max() - .02]; boots['trim'] = once('socks', lambda: .4 * np.isin(piece, high_))

    # Cabeça: a do corpo leve serve de longe; de perto entra a do modelo inteiro, com dez vezes mais pontos. As duas acabam na mesma costura da textura, no pescoço.
    onhead = once('onhead', lambda: on_head(body['pos'][body['quad']], body['uv'][body['quv']]))
    far = keep(copy.copy(body), onhead); body = keep(copy.copy(body), ~onhead)
    # Uma volta da cabeça leve, três milímetros para dentro, tapa as frestas da costura quando a cabeça inteira está em cena.
    joined = once('joined', lambda: np.isin(far['quad'], np.unique(body['quad'])).any(1)); skirt = keep(dict(copy.copy(far), pos=far['pos'] - normals(dict(far, quad=np.concatenate([far['quad'], body['quad']]))) * .003), joined)
    fine = once('fine', lambda: whole_head(fix(base)))
    face = dict(pos=fix(base), w=W, quad=fine[0], quv=fine[1], uv=BASE['texco'].astype(float))
    # A beira do pescoço da cabeça inteira encosta na beira do corpo, ponto a ponto: sem isso sobra fresta entre as duas.
    def rims():
        rim = lambda q: (lambda e, c: e[c == 1])(*np.unique(np.sort(np.vstack([q[:, [k, (k + 1) % 4]] for k in range(4)]), 1), axis=0, return_counts=True))
        be, fv = rim(body['quad']), np.unique(rim(face['quad'])); top = HEAD[AT['neck'], 1]
        be = be[(be[:, 0] != be[:, 1]) & (body['pos'][be][:, :, 1] > top - .02).all(1)]; fv = fv[face['pos'][fv, 1] < top + .12]
        a, b, f = body['pos'][be[:, 0]], body['pos'][be[:, 1]], face['pos'][fv][:, None]
        t = np.clip(((f - a) * (b - a)).sum(2) / np.maximum(((b - a) ** 2).sum(1), 1e-12), 0, 1); d = np.linalg.norm(a + (b - a) * t[:, :, None] - f, axis=2); k = d.argmin(1); r = np.arange(len(fv)); ok = d[r, k] < .012
        print('costura', len(fv), int(ok.sum()), 'maior passo', round(float(d[r, k][ok].max()), 4) if ok.any() else None)
        return fv[ok], be[k[ok]], t[r, k][ok][:, None]
    fv, be, t = once('rims', rims); face['w'] = face['w'].copy()
    for key in ('pos', 'w'): face[key][fv] = body[key][be[:, 0]] * (1 - t) + body[key][be[:, 1]] * t
    return dict(body=body, eyes=eyes, shirt=shirt, shorts=shorts, boots=boots, far=far, skirt=skirt, face=face), HEAD, SOCK, HEM
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
import copy
PARTS, HEAD, SOCK, HEM = shaped()
body, eyes, shirt, shorts, boots, far, skirt, face = PARTS.values()

# ----- cabelo e barba: cópias da pele da cabeça que o jogo afasta do crânio conforme o corte de cada um -----
def split(part, times=1):
    """Divide cada face em quatro. Os pontos do meio lembram de quais vieram, para seguirem as mudanças de rosto."""
    for _ in range(times):
        q, t = part['quad'], part['quv']; pos, uv, w, mix = part['pos'], part['uv'], part['w'], part['mix']
        def mids(idx, n):
            e = np.sort(np.stack([idx, np.roll(idx, -1, 1)], 2).reshape(-1, 2), 1); u, inv = np.unique(e, axis=0, return_inverse=True); return u, inv.reshape(-1, 4) + n
        from scipy.sparse import csr_matrix, vstack
        def half(u, n): r = np.arange(len(u)).repeat(u.shape[1]); return csr_matrix((np.full(u.size, 1 / u.shape[1]), (r, u.ravel())), (len(u), n))
        n, m = len(pos), len(uv); eu, em = mids(q, n); tu, tm = mids(t, m); cu, ct = n + len(eu) + np.arange(len(q)), m + len(tu) + np.arange(len(t))
        P_, T_ = vstack([half(np.arange(n)[:, None], n), half(eu, n), half(q, n)]).tocsr(), vstack([half(np.arange(m)[:, None], m), half(tu, m), half(t, m)]).tocsr()
        ring = lambda a, e, c: np.concatenate([np.stack([a[:, k], e[:, k], c, e[:, k - 1]], 1) for k in range(4)])
        part = dict(pos=P_ @ pos, w=P_ @ w, mix=P_ @ mix, uv=T_ @ uv, quad=ring(q, em, cu), quv=ring(t, tm, ct))
    return part
from scipy.sparse import identity
def curve(x, *pts):
    from scipy.interpolate import PchipInterpolator
    a = np.array(pts, float); return PchipInterpolator(a[:, 0], a[:, 1])(np.clip(x, a[0, 0], a[-1, 0]))
def around(p): return np.degrees(np.arctan2(np.abs(p[..., 0]), p[..., 2] - .062))  # 0 na testa, 180 na nuca
def hair_field(p):
    """Metros acima da linha do cabelo; negativo na pele."""
    line = curve(around(p), (0, 1.742), (20, 1.745), (36, 1.747), (50, 1.735), (60, 1.716), (66, 1.690), (74, 1.668), (87, 1.668), (93, 1.683), (100, 1.692), (109, 1.688), (117, 1.660), (128, 1.636), (145, 1.618), (180, 1.614))
    return p[..., 1] - line
def beard_field(p):
    """Metros para dentro da barba cheia; negativo na pele, nos lábios e no pescoço."""
    x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]; a = around(p)
    cheek = curve(a, (0, 1.636), (14, 1.634), (22, 1.628), (32, 1.626), (45, 1.634), (60, 1.650), (72, 1.676), (84, 1.676))
    under = curve(a, (0, 1.560), (30, 1.566), (60, 1.590), (84, 1.622))
    lips = (np.hypot(x / .0285, (y - 1.6135) / .0125) - 1) * .0125
    f = np.minimum(np.minimum(cheek - y, y - under), lips); f = np.minimum(f, (84 - a) * .0014)
    return np.where(z > .03, f, np.minimum(f, -.01))
EAR = np.linalg.norm(target('ears/l-ear-wing-incr') + target('ears/r-ear-wing-incr'), axis=1); EAR = np.clip(EAR / EAR.max() * 5, 0, 1)
crown = dict(face, mix=identity(len(face['pos']), format='csr')); f = crown['pos'][crown['quad']]
scalp = split(keep(copy.copy(crown), (hair_field(f) > -.012).any(1) & (EAR[face['quad']] < .6).all(1))); chin = keep(copy.copy(crown), (beard_field(f) > -.004).any(1))

# ----- uma malha só: cada parte sabe sua região, e o desenho escolhe a cor por ela -----
SKIN, SHIRT, SHORTS, BOOT, HAIR, EYE, FACE = range(7)
# Lugar de cada textura no atlas 2048 x 1024: x, y, largura, altura, de 0 a 1, com y para cima. O rosto tem arquivo próprio.
PLACE = {SKIN: (0, 0, .5, 1), SHIRT: (.5, .5, .25, .5), SHORTS: (.5, .5, .25, .5), BOOT: (.75, .5, .25, .5), EYE: (0, 0, 1, 1)}
PLACE[FACE] = PLACE[HAIR] = (-CROP[0] / CROP[2], -CROP[1] / CROP[3], 1 / CROP[2], 1 / CROP[3])
cols = {k: [] for k in ('pos', 'nor', 'uv', 'reg', 'bi', 'bw')}; groups = []; total = 0; placed = []
def add(part, region, group, source):
    global total
    n = normals(part); key = np.stack([part['quad'].ravel(), part['quv'].ravel()], 1)
    u, inv = np.unique(key, axis=0, return_inverse=True); q = inv.reshape(-1, 4) + total
    x, y, w, h = PLACE[int(region)]; uv = part['uv'][u[:, 1]]
    top4 = np.argsort(-part['w'][u[:, 0]], 1)[:, :4]; bw = np.take_along_axis(part['w'][u[:, 0]], top4, 1); bw /= bw.sum(1, keepdims=True)
    cols['pos'].append(part['pos'][u[:, 0]]); cols['nor'].append(n[u[:, 0]]); cols['uv'].append(np.clip(np.clip(uv, 0, 1) * [w, h] + [x, y], 0, 1))
    cols['reg'].append(region + part.get('trim', np.zeros(len(part['pos'])))[u[:, 0]]); cols['bi'].append(top4); cols['bw'].append(bw)
    tri = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]); tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
    if groups and groups[-1][0] == group: groups[-1][1].append(tri)
    else: groups.append((group, [tri]))
    placed.append((source, part.get('mix'), u[:, 0])); total += len(u); print(group, region, len(u), 'vértices', len(tri), 'triângulos')
add(body, SKIN, 'body', 'body'); add(eyes, EYE, 'body', 'eyes'); add(shirt, SHIRT, 'body', 'shirt'); add(shorts, SHORTS, 'body', 'shorts'); add(boots, BOOT, 'body', 'boots')
add(far, FACE, 'far', 'far'); add(face, FACE, 'face', 'face'); add(skirt, FACE, 'face', 'skirt'); add(scalp, HAIR, 'hair', 'face'); add(chin, HAIR + .4, 'beard', 'face')
V = {k: np.concatenate(v) for k, v in cols.items()}
# Quanto cada ponto do cabelo e da barba está para dentro da linha onde eles nascem.
TUFTS = {g: sorted([int(np.min(t)), int(np.max(t)) + 1]) for g, ts in groups if g in ('hair', 'beard') for t in ts}
V['grow'] = np.concatenate([np.clip(.5 + f(V['pos'][slice(*TUFTS[g])]) * k, 0, 1) for g, f, k in (('hair', hair_field, 8), ('beard', beard_field, 20))])

# ----- o que muda de um jogador para outro: quanto cada ponto anda em cada medida, do MakeHuman (CC0) -----
def both(name): return [f'l-{name}', f'r-{name}']
def pair(folder, name, less='decr', more='incr', sides=False):
    """Medida com dois lados: positivo aumenta, negativo diminui."""
    of = lambda end: sum(target(f'{folder}/{n}-{end}') for n in (both(name) if sides else [name])); return (of(more) - of(less)) / 2
one = lambda folder, name, sides=False: sum(target(f'{folder}/{n}') for n in (both(name) if sides else [name]))
macro = lambda name: target(f'macrodetails/{name}')
mean_race = sum(macro(f'{r}-male-young') for r in ('caucasian', 'african', 'asian')) / 3
MEASURES = {
    # corpo
    'muscle': lambda: macro('universal-male-young-maxmuscle-averageweight') - macro('universal-male-young-averagemuscle-averageweight'),
    'weight': lambda: (macro('universal-male-young-averagemuscle-maxweight') - macro('universal-male-young-averagemuscle-minweight')) / 2,
    'shoulders': lambda: pair('torso', 'torso-scale-horiz'), 'vshape': lambda: pair('torso', 'torso-vshape'), 'belly': lambda: pair('stomach', 'stomach-tone', 'incr', 'decr'),
    'thighs': lambda: pair('armslegs', 'upperleg-muscle', sides=True), 'calves': lambda: pair('armslegs', 'lowerleg-muscle', sides=True), 'arms': lambda: pair('armslegs', 'upperarm-muscle', sides=True),
    'neckWide': lambda: pair('neck', 'neck-scale-horiz'), 'neckDeep': lambda: pair('neck', 'neck-scale-depth'),
    # cabeça
    'shapeA': lambda: macro('african-male-young') - mean_race, 'shapeB': lambda: macro('asian-male-young') - mean_race, 'older': lambda: pair('head', 'head-age'),
    'headWide': lambda: pair('head', 'head-scale-horiz'), 'headLong': lambda: pair('head', 'head-scale-vert'), 'headDeep': lambda: pair('head', 'head-scale-depth'), 'headFat': lambda: pair('head', 'head-fat'),
    **{k: (lambda k=k: one('head', f'head-{k}')) for k in ('oval', 'round', 'square', 'rectangular', 'triangular', 'invertedtriangular', 'diamond')},
    'foreheadTall': lambda: pair('forehead', 'forehead-scale-vert'), 'temples': lambda: pair('forehead', 'forehead-temple'), 'foreheadOut': lambda: pair('forehead', 'forehead-trans', 'backward', 'forward'),
    'browAngle': lambda: pair('eyebrows', 'eyebrows-angle', 'down', 'up'), 'browHigh': lambda: pair('eyebrows', 'eyebrows-trans', 'down', 'up'), 'browOut': lambda: pair('eyebrows', 'eyebrows-trans', 'backward', 'forward'),
    'eyeSize': lambda: pair('eyes', 'eye-scale', sides=True), 'eyeApart': lambda: pair('eyes', 'eye-trans', 'in', 'out', sides=True), 'eyeHigh': lambda: pair('eyes', 'eye-trans', 'down', 'up', sides=True), 'eyeOpen': lambda: pair('eyes', 'eye-height2', sides=True),
    'eyeSlant': lambda: pair('eyes', 'eye-corner2', 'down', 'up', sides=True), 'eyeFold': lambda: pair('eyes', 'eye-epicanthus', 'out', 'in', sides=True), 'eyeBag': lambda: pair('eyes', 'eye-bag', sides=True),
    'noseWide': lambda: pair('nose', 'nose-scale-horiz'), 'noseLong': lambda: pair('nose', 'nose-scale-vert'), 'noseOut': lambda: pair('nose', 'nose-scale-depth'), 'noseHump': lambda: pair('nose', 'nose-hump'), 'noseTip': lambda: pair('nose', 'nose-point', 'down', 'up'),
    'noseTipWide': lambda: pair('nose', 'nose-point-width'), 'nostrils': lambda: pair('nose', 'nose-nostrils-width'), 'noseFlare': lambda: pair('nose', 'nose-flaring'), 'noseBridge': lambda: pair('nose', 'nose-width1'), 'noseMiddle': lambda: pair('nose', 'nose-width2'), 'noseHigh': lambda: pair('nose', 'nose-trans', 'down', 'up'),
    'mouthWide': lambda: pair('mouth', 'mouth-scale-horiz'), 'mouthHigh': lambda: pair('mouth', 'mouth-trans', 'down', 'up'), 'mouthOut': lambda: pair('mouth', 'mouth-trans', 'backward', 'forward'), 'mouthCorners': lambda: pair('mouth', 'mouth-angles', 'down', 'up'),
    'lipTop': lambda: pair('mouth', 'mouth-upperlip-height') + pair('mouth', 'mouth-upperlip-volume') / 2, 'lipBottom': lambda: pair('mouth', 'mouth-lowerlip-height') + pair('mouth', 'mouth-lowerlip-volume') / 2,
    'chinWide': lambda: pair('chin', 'chin-width'), 'chinLong': lambda: pair('chin', 'chin-height'), 'chinOut': lambda: pair('chin', 'chin-prominent'), 'jawOut': lambda: pair('chin', 'chin-prognathism'), 'jawLow': lambda: pair('chin', 'chin-jaw-drop'), 'jawBones': lambda: pair('chin', 'chin-bones'), 'chinCleft': lambda: pair('chin', 'chin-cleft'),
    'cheekBones': lambda: pair('cheek', 'cheek-bones', sides=True), 'cheekFull': lambda: pair('cheek', 'cheek-volume', sides=True), 'cheekInner': lambda: pair('cheek', 'cheek-inner', sides=True), 'cheekHigh': lambda: pair('cheek', 'cheek-trans', 'down', 'up', sides=True),
    'earSize': lambda: pair('ears', 'ear-scale', sides=True), 'earWing': lambda: pair('ears', 'ear-wing', sides=True),
}
BODILY = {'muscle', 'weight', 'shoulders', 'vshape', 'belly', 'thighs', 'calves', 'arms'}
def gather(parts):
    out = []
    for source, mix, at in placed: p = parts[source]['pos']; out.append((mix @ p if mix is not None else p)[at])
    return np.concatenate(out)
PLAIN = base.copy(); REST = gather(PARTS); JOINT = lambda: (joint('Head_head') - [0, KEPT['floor'], 0]) * KEPT['K']; HEAD_AT = JOINT(); headed = V['pos'][:, 1] > HEAD[AT['neck'], 1] + .01
moves = []
for name, make in MEASURES.items():
    d = make(); base[:] = PLAIN + d; now = gather(shaped()[0]) - REST
    if name in BODILY:  # a cabeça do corpo mais largo continua presa ao mesmo osso
        now[headed] -= (JOINT() - HEAD_AT) * [0, 1, 1]
    else:  # medidas do rosto não mexem na roupa
        now[V['pos'][:, 1] < HEAD[AT['chest'], 1]] = 0; now[(V['reg'] >= .9) & (V['reg'] < 3.5)] = 0
        if name in ('shapeA', 'shapeB'): now -= (JOINT() - HEAD_AT); now[~headed] = 0; now *= np.clip((V['pos'][:, 1] - HEAD[AT['neck'], 1]) / .05, 0, 1)[:, None]
    far_ = np.abs(now).max(); hit = np.flatnonzero(np.abs(now).max(1) > max(far_ / 254, 4e-5)); moves.append((name, far_, hit, np.round(now[hit] / far_ * 127).astype('i1')))
    print('medida', name, len(hit), 'pontos, até', round(far_ * 1000, 1), 'mm')
base[:] = PLAIN

# ----- textura: valores em volta de 1/2, que clareiam ou escurecem a cor escolhida no jogo; na pele, com cor (lábios, orelhas, juntas) -----
def gray(path, size, resize=Image.LANCZOS):
    im = Image.open(path)
    if im.mode == 'RGBA': im = Image.alpha_composite(Image.new('RGBA', im.size, (60, 60, 60, 255)), im)
    return np.asarray(im.convert('L').resize(size, resize), float)
atlas = np.full((1024, 2048, 3), 128.0)
def put(img, place):
    x, y, w, h = place; H_, W_, _ = atlas.shape; img = img if img.ndim == 3 else img[..., None]; r = slice(int((1 - y - h) * H_), int((1 - y) * H_)); c = slice(int(x * W_), int((x + w) * W_)); atlas[r, c] = np.clip(img, 0, 255)
def inside(size, *parts):
    from PIL import ImageDraw
    w, h = size; mask = Image.new('L', (w, h)); d = ImageDraw.Draw(mask)
    for part in parts:
        for q in part['uv'][part['quv']]: d.polygon([(x * w, (1 - y) * h) for x, y in q], fill=255)
    return np.asarray(mask) > 0
def spread(img, *parts):
    """Fora dos pedaços da peça, repete a cor da beirada: sem isso o fundo da textura risca as costuras."""
    from scipy.ndimage import binary_erosion, distance_transform_edt
    _, near_ = distance_transform_edt(~binary_erosion(inside(img.shape[1::-1], *parts), iterations=1), return_indices=True)
    return img[near_[0], near_[1]]
size = lambda pl: (int(pl[2] * 2048), int(pl[3] * 1024))
SKINS = [np.asarray(Image.open(MH / f'skins/textures/young_{n}_male_diffuse{k}.png').convert('RGB'), float) for n, k in (('lightskinned', 2), ('darkskinned', ''))]
# Cor média da pele: o rosto, da bochecha à testa.
light, dark = ((s / np.median(s[950:1130, 1620:1700], axis=(0, 1))) for s in SKINS)
put(np.asarray(Image.fromarray(np.clip(light ** 1.6 * 128, 0, 255).astype('u1')).resize((1024, 1024), Image.LANCZOS)), PLACE[SKIN])
ao = gray(MH / 'clothes/male_casualsuit06/male_casualsuit06_ao.png', size(PLACE[SHIRT])); ao = spread(ao, shirt, shorts); put(ao / np.percentile(ao, 80) * 128, PLACE[SHIRT])
b = gray(MH / 'clothes/shoes05/shoes05_diffuse.png', size(PLACE[BOOT])); put(28 + spread(b, boots) * .62, PLACE[BOOT])

# Rosto: pele clara à esquerda e escura à direita; e, noutro arquivo, onde nasce o cabelo (vermelho), a barba (verde) e a sobrancelha (azul).
def rested(part, w, h, values=None):
    """Posição no corpo em repouso de cada ponto da textura do rosto."""
    out = np.full((h, w, 3), np.nan); uv = part['uv'][part['quv']] * PLACE[FACE][2:] + PLACE[FACE][:2]; pos = (part['pos'] if values is None else values)[part['quad']]
    for a, p in zip(np.concatenate([uv[:, [0, 1, 2]], uv[:, [0, 2, 3]]]) * [w, h], np.concatenate([pos[:, [0, 1, 2]], pos[:, [0, 2, 3]]])):
        (x0, y0), (x1, y1) = np.floor(a.min(0) - 1).astype(int), np.ceil(a.max(0) + 1).astype(int); X, Y = np.meshgrid(np.arange(max(x0, 0), min(x1, w - 1) + 1), np.arange(max(y0, 0), min(y1, h - 1) + 1))
        m = np.array([a[1] - a[0], a[2] - a[0]]).T; det = np.linalg.det(m)
        if abs(det) < 1e-9 or not X.size: continue
        s_, t_ = np.linalg.inv(m) @ np.stack([X.ravel() + .5 - a[0, 0], Y.ravel() + .5 - a[0, 1]]); ok = (s_ > -.02) & (t_ > -.02) & (s_ + t_ < 1.02)
        out[h - 1 - Y.ravel()[ok], X.ravel()[ok]] = p[0] + s_[ok, None] * (p[1] - p[0]) + t_[ok, None] * (p[2] - p[0])
    from scipy.ndimage import distance_transform_edt
    _, near_ = distance_transform_edt(np.isnan(out[..., 0]), return_indices=True); return out[near_[0], near_[1]]
FW, FH = 768, 1408
where_ = rested(face, FW, FH); grows = np.where(rested(face, FW, FH, np.repeat(EAR[:, None], 3, 1))[..., 0] > .5, -.05, hair_field(where_))
def crop(s):
    x, y, w, h = CROP; return np.stack([np.asarray(Image.fromarray(s[..., k].astype('f4')).crop((x * 2048, (1 - y - h) * 2048, (x + w) * 2048, (1 - y) * 2048)).resize((FW, FH), Image.LANCZOS)) for k in range(3)], 2)
from scipy.ndimage import gaussian_filter
soft = lambda x, r: np.stack([gaussian_filter(x[..., k], r) for k in range(3)], 2)
tone = [crop(light), crop(dark)]; tone[1] = tone[1] * .55 + tone[1].mean(2, keepdims=True) * .45
# As fotos trazem um couro cabeludo pintado. O cabelo é do jogo: ali fica só o grão da pele clara, em volta da cor média.
grain = tone[0] / np.maximum(soft(tone[0], 24), .05); under_hair = np.clip((grows + .022) / .02, 0, 1)[..., None]
for k in range(2): tone[k] = tone[k] * (1 - under_hair) + grain * np.array([.97, .95, .94]) * under_hair
def brow_field():
    out = np.zeros(where_.shape[:2]); near_ = (np.abs(where_[..., 1] - 1.71) < .03) & (where_[..., 2] > .09) & (np.abs(where_[..., 0]) < .07); at_ = where_[near_]
    for name, share in (('eyebrow008', .5), ('eyebrow012', .5)):
        part = split(dict(fitted('eyebrows', name), mix=identity(1)) | dict(mix=identity(len(fitted('eyebrows', name)['pos']), format='csr')), 3); part['pos'] = (part['pos'] - [0, KEPT['floor'], 0]) * KEPT['K']
        im = np.asarray(Image.open(MH / f'eyebrows/{name}/{name}.png').convert('RGBA'), float)[..., 3] / 255; H_, W_ = im.shape
        flat = np.stack([part['quad'].ravel(), part['quv'].ravel()], 1); p, t = part['pos'][flat[:, 0]], part['uv'][flat[:, 1]]
        # Cada ponto do rosto pega a sobrancelha dos três pontos mais próximos da peça.
        d, i = cKDTree(p[:, :2]).query(at_[:, :2], 4); w = 1 / (d + 1e-5); w /= w.sum(1, keepdims=True); uv = (t[i] * w[..., None]).sum(1)
        a = im[np.clip(((1 - uv[:, 1]) * H_).astype(int), 0, H_ - 1), np.clip((uv[:, 0] * W_).astype(int), 0, W_ - 1)] * (d[:, 0] < .004); out[near_] += share * a
    return gaussian_filter(out, .8)
fields = np.stack([.5 + grows * 8, .5 + beard_field(where_) * 20, brow_field()], 2)
OUT.mkdir(parents=True, exist_ok=True)
Image.fromarray(atlas.astype(np.uint8)).save(OUT / 'player.webp', quality=86, method=6)
# Relevo fino da pele, de fotos: poros, linhas de expressão e rugas, só o claro e escuro miúdo. Fora do rosto fica neutro.
old_ = crop(np.asarray(Image.open(MH / 'skins/textures/old_lightskinned_male_diffuse.png').convert('RGB'), float)).mean(2); old_ = old_ / np.maximum(gaussian_filter(old_, 11), 1)
at = where_; in_eye = np.exp(-(((np.abs(at[..., 0]) - .0303) / .017) ** 2 + ((at[..., 1] - 1.687) / .008) ** 2) ** 2); in_mouth = np.exp(-((at[..., 0] / .029) ** 2 + ((at[..., 1] - 1.6145) / .011) ** 2) ** 2); in_nose = np.exp(-((at[..., 0] / .02) ** 2 + ((at[..., 1] - 1.642) / .006) ** 2) ** 2)
clean = (1 - np.clip((grows + .012) / .012, 0, 1)) * (1 - in_eye) * (1 - in_mouth) * (1 - in_nose) * (at[..., 1] > 1.55)
Image.fromarray(np.clip(128 + (old_ - 1) * clean * 420, 0, 255).astype('u1')).save(OUT / 'lines.webp', quality=78, method=6)
# A foto tem uma nesga de dentes entre os lábios: a boca do jogo fica fechada.
shut = np.exp(-((at[..., 1] - 1.6141) / .0022) ** 2) * (np.abs(at[..., 0]) < .028)
for k in range(2): tone[k] = tone[k] * (1 - shut[..., None]) + np.array([.42, .24, .22]) * shut[..., None]
Image.fromarray(np.clip(np.clip(np.concatenate(tone, 1), 0, None) ** 1.6 * 128, 0, 255).astype('u1')).save(OUT / 'face.webp', quality=84, method=6)
Image.fromarray(np.clip(fields * 255, 0, 255).astype('u1')).resize((FW // 2, FH // 2), Image.LANCZOS).save(OUT / 'fields.webp', quality=92, method=6)
# Dobras do tecido, na mesma posição da camisa e do calção no atlas, em arquivo próprio e mais nítido.
Image.open(MH / 'clothes/male_casualsuit06/male_casualsuit06_normal.png').convert('RGB').resize((1024, 1024), Image.LANCZOS).save(OUT / 'cloth.webp', quality=88, method=6)

# ----- movimentos -----
def feet(q, hips, HEAD=HEAD):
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
if MOVES:
    import h5py, mujoco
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
else:
    old = (OUT / 'player.bin').read_bytes(); n_ = int(np.frombuffer(old, '<u4', 1)[0]); was = json.loads(old[4:4 + n_]); CLIPS = was['clips']
    kept = {k: np.frombuffer(old, '<i2', was['arrays'][k][1], 4 + n_ + was['arrays'][k][0]) for k in ('quat', 'hips')}
    assert [b['name'] for b in was['bones']] == NAME; OLD = np.array([b['at'] for b in was['bones']])
    if np.abs(OLD - HEAD).max() > 1e-4:
        # O esqueleto mudou: cada osso gira o que falta para apontar para onde apontava no movimento gravado, e o pé volta ao chão.
        def swing(a, b):
            a, b = a / np.linalg.norm(a), b / np.linalg.norm(b); c = np.cross(a, b); n = np.linalg.norm(c); return R.identity() if n < 1e-9 else R.from_rotvec(c / n * np.arctan2(n, a @ b))
        fit = []; NEXT = {'thigh': 'shin', 'shin': 'foot', 'arm': 'forearm', 'forearm': 'hand'}
        for i, b in enumerate(BONES):
            kind, s = b[0][:-1], b[0][-1]; up = fit[PARENT[i]] if PARENT[i] >= 0 else R.identity()
            if kind in NEXT and s in 'LR':
                c = AT[NEXT[kind] + s]; g = up if kind in ('shin', 'forearm') else R.identity(); fit.append(swing(g.apply(HEAD[c] - HEAD[i]), OLD[c] - OLD[i]) * g)
            else: fit.append(up if kind in ('foot', 'toe', 'hand') else R.identity())
        q = kept['quat'].reshape(-1, len(BONES), 4) / 32767.; hips = kept['hips'].reshape(-1, 3) / 10000.; before, _ = feet(q, hips, OLD)
        q = np.stack([((fit[PARENT[i]].inv() if PARENT[i] >= 0 else R.identity()) * R.from_quat(q[:, i]) * fit[i]).as_quat() for i in range(len(BONES))], 1); hips = hips * (HEAD[0, 1] / OLD[0, 1])
        after, _ = feet(q, hips); hips[:, 1] += before - after; first = 0
        for c in CLIPS:
            for t in range(c.get('from', first) + 1, c.get('from', first) + c['frames']): q[t] *= np.where((q[t] * q[t - 1]).sum(-1, keepdims=True) < 0, -1, 1)
            first += c['frames']
        kept = dict(quat=np.round(q * 32767).astype('<i2').ravel(), hips=np.round(hips * 10000).astype('<i2').ravel()); print('movimentos passados para o esqueleto novo')

# ----- arquivo: uint32 tamanho do cabeçalho, cabeçalho JSON, e os vetores em seguida, cada um alinhado em 4 bytes -----
def shut_mouth(tris):
    """O modelo não tem o fundo da boca: fecha a abertura entre os lábios com os pontos da própria borda, que acompanham cada rosto."""
    spot = {}; weld = np.array([spot.setdefault(tuple(np.round(p * 1e4).astype(int)), i) for i, p in enumerate(V['pos'])]); t = weld[tris]
    half = [(a, b) for x in t for a, b in ((x[0], x[1]), (x[1], x[2]), (x[2], x[0])) if a != b]; both = set(half)
    mouth = lambda i: abs(V['pos'][i, 0]) < .04 and 1.6 < V['pos'][i, 1] < 1.63 and V['pos'][i, 2] > .12
    follow = {b: a for a, b in half if (b, a) not in both and mouth(a) and mouth(b)}; new = []
    while follow:
        first, at_ = next(iter(follow.items())); loop = [first]
        while at_ != first and at_ in follow: loop.append(at_); at_ = follow.pop(at_)
        follow.pop(first, None)
        if len(loop) < 6: continue
        # De canto a canto, em zigue-zague: um lado de cima, outro de baixo.
        k = int(np.argmin(V['pos'][loop, 0])); loop = loop[k:] + loop[:k]; i, j = 0, len(loop)
        while j - i > 2:
            new.append((loop[i], loop[i + 1], loop[j % len(loop)])); i += 1
            if j - i > 2: new.append((loop[i], loop[j - 1], loop[j % len(loop)])); j -= 1
    print('boca fechada com', len(new), 'triângulos'); return np.array(new, int).reshape(-1, 3)
for g, t in groups:
    if g == 'face': t.append(shut_mouth(np.concatenate(t)))
index = np.concatenate([np.concatenate(t) for _, t in groups]); start = 0; parts = {}
for g, t in groups: n_ = sum(len(x) for x in t) * 3; parts[g] = [start, n_]; start += n_
low_, high = V['pos'].min(0), V['pos'].max(0)
bw = np.floor(V['bw'] * 255 + .5).astype(int); bw[:, 0] += 255 - bw.sum(1)
arrays = {
    'position': np.round((V['pos'] - low_) / (high - low_) * 65535).astype('<u2'), 'normal': np.round(V['nor'] * 127).astype('i1'), 'uv': np.round(V['uv'] * 65535).astype('<u2'),
    'region': np.round(V['reg'] * 40).astype('u1'), 'bone': V['bi'].astype('u1'), 'weight': bw.astype('u1'), 'grow': np.round(V['grow'] * 255).astype('u1'), 'index': index.astype('<u2'),
    'quat': np.round(np.concatenate(QUATS) * 32767).astype('<i2') if MOVES else kept['quat'], 'hips': np.round(np.concatenate(HIPS) * 10000).astype('<i2') if MOVES else kept['hips']}
blob, where = b'', {}
for k, a in arrays.items(): where[k] = [len(blob), a.size]; blob += a.tobytes(); blob += b'\0' * (-len(blob) % 4)
head = json.dumps(dict(vertices=total, box=[low_.round(6).tolist(), high.round(6).tolist()], parts=parts, tufts=TUFTS, arrays=where, clips=CLIPS,
    bones=[dict(name=n_, parent=PARENT[i], at=HEAD[i].round(5).tolist()) for i, n_ in enumerate(NAME)], sock=round(SOCK, 4), hem=round(HEM, 4)), separators=(',', ':')).encode()
head += b' ' * (-len(head) % 4)
(OUT / 'player.bin').write_bytes(np.uint32(len(head)).tobytes() + head + blob)
print(total, 'vértices', len(index), 'triângulos', (OUT / 'player.bin').stat().st_size, 'bytes', (OUT / 'player.webp').stat().st_size, 'bytes de textura')

# ----- faces.bin: mesmo formato; para cada medida, os pontos que andam e quanto, em 1/127 do maior passo -----
blob, table = b'', {}
for name, most, hit, step in moves:
    table[name] = dict(most=round(float(most), 6), n=len(hit), at=len(blob)); blob += hit.astype('<u2').tobytes(); blob += b'\0' * (-len(blob) % 4); blob += step.tobytes(); blob += b'\0' * (-len(blob) % 4)
head = json.dumps(dict(vertices=total, measures=table), separators=(',', ':')).encode(); head += b' ' * (-len(head) % 4)
(OUT / 'faces.bin').write_bytes(np.uint32(len(head)).tobytes() + head + blob)
print('faces.bin', (OUT / 'faces.bin').stat().st_size, 'bytes')

# ----- suit.bin: o terno de dirigente, parado na pose de repouso. Só o retrato do estúdio usa: a partida não carrega nada disto. -----
# Ajustado ao corpo do mesmo jeito que a camiseta (fitted), com o mesmo chão e a mesma escala de shaped().
suit_ = fitted('clothes', 'male_elegantsuit01')
suit_['pos'] = (suit_['pos'] - [0, KEPT['floor'], 0]) * KEPT['K']
hip_ = HEAD[AT['hips'], 1]
up_ = np.all(suit_['pos'][suit_['quad']][:, :, 1] > hip_ - .06, axis=1) & np.all(suit_['pos'][suit_['quad']][:, :, 1] < 1.5, axis=1)
quads_ = suit_['quad'][up_]
used_ = np.unique(quads_); remap_ = -np.ones(len(suit_['pos']), int); remap_[used_] = np.arange(len(used_))
pos_ = suit_['pos'][used_].astype('<f4')
part_ = dict(pos=suit_['pos'], quad=quads_); nor_ = normals(part_)[used_].astype('<f4')
tris_ = np.concatenate([remap_[quads_][:, [0, 1, 2]], remap_[quads_][:, [0, 2, 3]]]).astype('<u2')
head_ = json.dumps(dict(vertices=len(used_), triangles=len(tris_), box=[pos_.min(0).round(4).tolist(), pos_.max(0).round(4).tolist()]), separators=(',', ':')).encode()
head_ += b' ' * (-len(head_) % 4)
(OUT / 'suit.bin').write_bytes(np.uint32(len(head_)).tobytes() + head_ + pos_.tobytes() + nor_.tobytes() + tris_.tobytes())
print('suit.bin', len(used_), 'vértices', len(tris_), 'triângulos', (OUT / 'suit.bin').stat().st_size, 'bytes')
