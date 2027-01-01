// Chuva e poças, do tempo que o servidor informa para o jogo (`venue.weather`). É só desenho: nada aqui muda o lance.
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, Group, LineSegments, Mesh, MeshStandardMaterial, PlaneGeometry, ShaderMaterial, SRGBColorSpace, Vector3, type Material, type Object3D } from 'three';
import type { Venue } from './ground.ts';
import type { Pitch } from './paint.ts';

export type Sky = NonNullable<Venue['weather']>;

/** Gotas por intensidade; aparelho de entrada leva metade. */
const DROPS = { none: 0, light: 700, heavy: 1600, storm: 2600 } as const;
/** Quanto o sol enfraquece. */
export const dimOf = (sky: Sky | undefined): number => (sky ? { none: 1, light: 0.8, heavy: 0.62, storm: 0.5 }[sky.rain] : 1);

/** Caixa de gotas que acompanha a câmera: quem sai por baixo ou por um lado volta pelo outro. */
const BOX = new Vector3(44, 22, 44);

function drops(count: number): LineSegments {
  const at = new Float32Array(count * 6), end = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    // Espalhadas por uma sequência fixa: o mesmo jogo mostra a mesma chuva.
    const x = (i * 0.7548776662) % 1, y = (i * 0.5698402909) % 1, z = (i * 0.3819660113 + 0.5 * x) % 1;
    for (let k = 0; k < 2; k++) { at.set([x * BOX.x, y * BOX.y, z * BOX.z], i * 6 + k * 3); end[i * 2 + k] = k; }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(at, 3)); geometry.setAttribute('end', new BufferAttribute(end, 1));
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { time: { value: 0 }, box: { value: BOX } },
    vertexShader: `uniform float time; uniform vec3 box; attribute float end; varying float fade;
      void main() {
        vec3 fall = vec3(1.6, -11.0, 0.7);
        vec3 p = mod(position + fall * time - cameraPosition + box * 0.5, box) - box * 0.5 + cameraPosition;
        p -= fall * 0.045 * end;
        float d = distance(p, cameraPosition);
        fade = (1.0 - end * 0.7) * smoothstep(1.5, 5.0, d) * (1.0 - smoothstep(16.0, 24.0, d));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: 'varying float fade; void main() { gl_FragColor = vec4(0.82, 0.86, 0.92, fade * 0.7); }',
  });
  const lines = new LineSegments(geometry, material); lines.frustumCulled = false; lines.renderOrder = 5;
  return lines;
}

/** Poças: manchas irregulares, sempre nos mesmos lugares, mais cheias onde a água junta (meio e áreas). */
function puddles(pitch: Pitch): Mesh {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 336;
  const pen = canvas.getContext('2d')!, w = canvas.width, h = canvas.height;
  let seed = 7; const next = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const spot = (x: number, y: number, r: number): void => {
    const g = pen.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.7, 'rgba(255,255,255,0.75)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    pen.fillStyle = g; pen.beginPath(); pen.arc(x, y, r, 0, 7); pen.fill();
  };
  const heart = [[0.5, 0.5], [0.08, 0.5], [0.92, 0.5], [0.3, 0.2], [0.72, 0.78]] as const;
  for (let i = 0; i < 70; i++) {
    const [cx, cy] = i < 40 ? heart[i % heart.length]! : [next(), next()] as const;
    const x = (cx + (next() - 0.5) * (i < 40 ? 0.16 : 0)) * w, y = (cy + (next() - 0.5) * (i < 40 ? 0.24 : 0)) * h, r = 5 + next() * 13;
    for (let k = 0; k < 4; k++) spot(x + (next() - 0.5) * r * 2.4, y + (next() - 0.5) * r, r * (0.5 + next() * 0.6));
  }
  const map = new CanvasTexture(canvas); map.colorSpace = SRGBColorSpace;
  const water = new Mesh(new PlaneGeometry(pitch.length, pitch.width), new MeshStandardMaterial({
    map, color: new Color('#6d8292'), roughness: 0.04, metalness: 0.7, transparent: true, opacity: 0.55, depthWrite: false, envMapIntensity: 1.6,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  water.rotation.x = -Math.PI / 2; water.position.y = 0.012; water.receiveShadow = true;
  return water;
}

export class Weather {
  readonly root = new Group();
  readonly #rain: ShaderMaterial | null = null;
  constructor(sky: Sky, pitch: Pitch, weak: boolean) {
    const count = Math.round(DROPS[sky.rain] * (weak ? 0.5 : 1));
    if (count) { const lines = drops(count); this.#rain = lines.material as ShaderMaterial; this.root.add(lines); }
    if (sky.pitch === 'flooded') this.root.add(puddles(pitch));
  }
  /** `game`: segundos de jogo que passaram; com a imagem parada, a chuva para junto. */
  step(game: number): void { const t = this.#rain?.uniforms['time']; if (t) t.value = ((t.value as number) + game) % 600; }
}

/** Gramado molhado: mais escuro. */
export function soak(turf: Object3D, sky: Sky): void {
  if (sky.pitch === 'dry') return;
  const by = sky.pitch === 'flooded' ? 0.66 : 0.78;
  turf.traverse((o) => {
    const m = (o as Mesh).material as Material | Material[] | undefined;
    for (const one of Array.isArray(m) ? m : m ? [m] : []) (one as Partial<MeshStandardMaterial>).color?.multiplyScalar(by);
  });
}
