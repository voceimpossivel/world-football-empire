/** O estádio do clube fora do dia de jogo: o mesmo da partida, vazio, visto do alto. Gira com o dedo ou o mouse. */
import { ACESFilmicToneMapping, Fog, LinearFilter, LinearMipmapLinearFilter, PCFShadowMap, PerspectiveCamera, RepeatWrapping, Scene, SRGBColorSpace, WebGLRenderer, type Texture } from 'three';
import type { ClubLook } from '../app/identity.ts';
import { bytes } from './files.ts';
import { layoutOf, type Venue } from './ground.ts';
import { kitsFor } from './kit.ts';
import { MOODS, plainSky, sky, softwareOnly, sun, surroundings } from './light.ts';
import { image } from './model.ts';
import { disposeAll, goal, stadium, type Screens } from './stadium.ts';
import { town } from './town.ts';
import { grass } from './turf.ts';

/** Medida comum: a do gramado de cada estádio ainda não é conhecida. */
const PITCH = { length: 105, width: 68 };

export interface Arena { /** Gira e devolve o ângulo, de -180 a 180 graus. */ turn: (by: number) => number; night: (yes: boolean) => void; dispose: () => void }

export async function arena(canvas: HTMLCanvasElement, club: ClubLook, venue: Venue, alive: boolean, wanted: () => boolean): Promise<Arena | null> {
  const [heaven, field, cement, trees, tar, windows, cars] = await Promise.all([image('sky'), image('turf'), image('concrete'), image('trees'), image('asphalt'), image('walls'), bytes('cars.bin').catch(() => null)]);
  if (!wanted()) return null;
  const weak = softwareOnly(), r = new WebGLRenderer({ canvas, antialias: true });
  r.toneMapping = ACESFilmicToneMapping; r.debug.checkShaderErrors = false; r.shadowMap.enabled = !weak; r.shadowMap.type = PCFShadowMap;
  const dressed = (t: Texture, anisotropy: number, colour = true) => { const x = t.clone(); if (colour) x.colorSpace = SRGBColorSpace; x.minFilter = LinearMipmapLinearFilter; x.anisotropy = anisotropy; x.needsUpdate = true; return x; };
  const scene = new Scene(), camera = new PerspectiveCamera(32, 16 / 9, 1, 1200), land = layoutOf(PITCH, venue), roof = land.opening, kits = kitsFor(club, { name: '' });
  const photo = heaven.clone(); photo.generateMipmaps = false; photo.minFilter = LinearFilter; photo.needsUpdate = true;
  const rough = dressed(cement, 4, false), road = dressed(tar, 8, false); road.wrapS = road.wrapT = RepeatWrapping;
  const lawn = field.clone(); lawn.colorSpace = SRGBColorSpace; lawn.needsUpdate = true;
  const dome = sky(photo), light = sun(), plain = weak ? plainSky() : null;
  const stands = stadium(PITCH, [kits.home.shirt, kits.home.trim, kits.home.trim], [club.name, club.name], land, rough), halo = stands.getObjectByName('halo');
  (stands.userData['screens'] as Screens).show(null);
  const around = town(land, dressed(trees, 4), rough, road, dressed(windows, 4), weak ? null : cars), fine = around.getObjectByName('cars-fine'), easy = around.getObjectByName('cars-plain'), shade = around.getObjectByName('shade');
  if (fine && easy) easy.visible = false;
  // De longe a sombra precisa cobrir o estádio inteiro.
  const wide = Math.max(...land.parts.map((p) => p.end), 4), X = roof.inner.x + wide, Z = roof.inner.z + wide, top = Math.max(12, ...land.parts.map((p) => p.roof?.y ?? p.top));
  const reach = Math.hypot(X, Z); Object.assign(light.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 4 }); light.shadow.camera.updateProjectionMatrix();
  scene.fog = new Fog('#b9c9d6', 260, 1000);
  scene.add(dome, grass(PITCH, roof, land.lawn, lawn), goal(PITCH, 1, roof), goal(PITCH, -1, roof), stands, around, light, light.target); if (plain) scene.add(plain);

  let angle = 0.7, last = 0, request = 0, slow = weak, seen = true;
  const mood = (yes: boolean) => {
    const m = MOODS[yes ? 'night' : 'day'], u = dome.material.uniforms;
    roof.night.value = yes ? 1 : 0; if (halo) halo.visible = yes; if (shade) shade.visible = !yes;
    light.color.set(m.colour); light.intensity = m.power; light.position.copy(m.from).multiplyScalar(reach * 2); (scene.fog as Fog).color.set(m.fog); r.toneMappingExposure = m.exposure;
    u['top']!.value.set(m.sky.top); u['low']!.value.set(m.sky.low); u['glow']!.value = m.sky.glow;
    if (plain) plain.intensity = m.plain; else { scene.environment?.dispose(); scene.environment = surroundings(r, photo, yes ? 'night' : 'day'); scene.environmentIntensity = m.around; }
  };
  const draw = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    r.setPixelRatio(weak ? 1 : Math.min(devicePixelRatio, 2)); r.setSize(w, h, false); camera.aspect = w / h;
    // Longe o bastante para o estádio inteiro caber na largura, no ângulo em que ele é mais comprido.
    const half = Math.tan((camera.fov / 2) * Math.PI / 180), far = Math.max((reach * 0.94) / (half * camera.aspect), (reach * 0.66) / half);
    camera.position.set(Math.sin(angle) * far * 0.84, top + far * 0.5, -Math.cos(angle) * far * 0.84); camera.lookAt(0, top * 0.25, 0); camera.updateProjectionMatrix();
    r.render(scene, camera);
  };
  const frame = (at: number) => {
    request = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (at - last) / 1000 || 0); last = at;
    if (!seen) return;
    angle += dt * 0.05;
    const from = performance.now(); draw();
    // Aparelho que não acompanha fica com a imagem parada.
    if (performance.now() - from > 60) { slow = true; cancelAnimationFrame(request); }
  };
  mood(false); draw();
  if (alive && !weak) request = requestAnimationFrame(frame);
  const size = new ResizeObserver(draw), sight = new IntersectionObserver((e) => { seen = e.at(-1)!.isIntersecting; }); size.observe(canvas); sight.observe(canvas);
  return {
    turn: (by) => { angle += by; if (by && (!alive || slow)) draw(); return Math.round(Math.atan2(Math.sin(angle), Math.cos(angle)) * 180 / Math.PI); },
    night: (yes) => { mood(yes); draw(); },
    dispose: () => { cancelAnimationFrame(request); size.disconnect(); sight.disconnect(); disposeAll(scene); for (const t of [photo, lawn, rough, road]) t.dispose(); scene.environment?.dispose(); r.dispose(); r.forceContextLoss(); },
  };
}
