// Chuva e poças, do tempo que o servidor informa para o jogo (`venue.weather`). É só desenho: nada aqui muda o lance.
import { BufferAttribute, BufferGeometry, CanvasTexture, Group, LineSegments, Mesh, PlaneGeometry, Points, ShaderMaterial, Vector3, type Material, type MeshStandardMaterial, type Object3D } from 'three';
import type { Venue } from './ground.ts';
import type { Pitch } from './paint.ts';

export type Sky = NonNullable<Venue['weather']>;

/** Gotas por intensidade; aparelho de entrada leva metade. */
const DROPS = { none: 0, light: 1800, heavy: 4200, storm: 6500 } as const;
/** Quanto o sol enfraquece. */
export const dimOf = (sky: Sky | undefined): number => (sky ? { none: 1, light: 0.8, heavy: 0.62, storm: 0.5 }[sky.rain] : 1);

/** Caixa de gotas que acompanha a câmera: quem sai por baixo ou por um lado volta pelo outro. */
const BOX = new Vector3(44, 22, 44);
/** Uma poça (ou parte dela), em metros no chão da cena. */
interface Pool { x: number; z: number; r: number }

/** Sequência fixa: o mesmo jogo mostra a mesma chuva. */
const spread = (i: number): [number, number, number] => { const x = (i * 0.7548776662) % 1; return [x, (i * 0.5698402909) % 1, (i * 0.3819660113 + 0.5 * x) % 1]; };

function drops(count: number): LineSegments {
  const at = new Float32Array(count * 6), end = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = spread(i);
    for (let k = 0; k < 2; k++) { at.set([x * BOX.x, y * BOX.y, z * BOX.z], i * 6 + k * 3); end[i * 2 + k] = k; }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(at, 3)); geometry.setAttribute('end', new BufferAttribute(end, 1));
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { time: { value: 0 }, box: { value: BOX } },
    vertexShader: `uniform float time; uniform vec3 box; attribute float end; varying float fade;
      void main() {
        vec3 fall = vec3(3.4, -11.0, 1.4); // com vento: os pingos caem inclinados
        vec3 p = mod(position + fall * time - cameraPosition + box * 0.5, box) - box * 0.5 + cameraPosition;
        p -= fall * 0.032 * end;
        float d = distance(p, cameraPosition);
        fade = (1.0 - end * 0.8) * smoothstep(2.0, 7.0, d) * (1.0 - smoothstep(16.0, 24.0, d));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: 'varying float fade; void main() { gl_FragColor = vec4(0.82, 0.86, 0.92, fade * 0.32); }',
  });
  const lines = new LineSegments(geometry, material); lines.frustumCulled = false; lines.renderOrder = 5;
  return lines;
}

/** Poças: manchas irregulares, sempre nos mesmos lugares, mais cheias onde a água junta (meio e áreas). */
function puddles(pitch: Pitch, night: { value: number }): { water: Mesh; pools: Pool[] } {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 336;
  const pen = canvas.getContext('2d')!, w = canvas.width, h = canvas.height, pools: Pool[] = [];
  let seed = 7; const next = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const spot = (x: number, y: number, r: number): void => {
    const g = pen.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.75, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    pen.fillStyle = g; pen.beginPath(); pen.arc(x, y, r, 0, 7); pen.fill();
    pools.push({ x: (x / w - 0.5) * pitch.length, z: (y / h - 0.5) * pitch.width, r: (r / w) * pitch.length * 0.85 });
  };
  const heart = [[0.5, 0.5], [0.08, 0.5], [0.92, 0.5], [0.3, 0.2], [0.72, 0.78]] as const;
  for (let i = 0; i < 70; i++) {
    const [cx, cy] = i < 40 ? heart[i % heart.length]! : [next(), next()] as const;
    const x = (cx + (next() - 0.5) * (i < 40 ? 0.16 : 0)) * w, y = (cy + (next() - 0.5) * (i < 40 ? 0.24 : 0)) * h, r = 5 + next() * 13;
    for (let k = 0; k < 4; k++) spot(x + (next() - 0.5) * r * 2.4, y + (next() - 0.5) * r, r * (0.5 + next() * 0.6));
  }
  // A água reflete o céu, a sombra da arquibancada e os quatro refletores. É conta própria, sem depender do aparelho.
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { map: { value: new CanvasTexture(canvas) }, time: { value: 0 }, night, lamp: { value: new Vector3(pitch.length / 2 + 18, 30, pitch.width / 2 + 22) } },
    vertexShader: `varying vec2 at; varying vec3 world;
      void main() { at = uv; vec4 p = modelMatrix * vec4(position, 1.0); world = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `uniform sampler2D map; uniform float time; uniform float night; uniform vec3 lamp; varying vec2 at; varying vec3 world;
      void main() {
        float a = texture2D(map, at).a;
        if (a < 0.03) discard;
        vec3 v = normalize(world - cameraPosition);
        // Ondinhas: a imagem refletida treme.
        vec2 wave = vec2(sin(world.x * 5.0 + time * 6.0) + sin(world.z * 3.3 - time * 4.0), sin(world.z * 4.4 + time * 5.0) + sin(world.x * 2.7 + time * 3.0)) * 0.012;
        vec3 r = normalize(vec3(v.x + wave.x, -v.y, v.z + wave.y));
        float up = clamp(r.y, 0.0, 1.0);
        // Céu; perto do horizonte, a arquibancada e as placas, em faixas verticais que a água estica.
        vec3 sky = mix(mix(vec3(0.74, 0.79, 0.85), vec3(0.50, 0.60, 0.74), sqrt(up)), mix(vec3(0.24, 0.28, 0.38), vec3(0.10, 0.13, 0.22), sqrt(up)), night);
        float turn = atan(r.x, r.z);
        float streak = 0.5 + 0.25 * sin(turn * 45.0 + wave.x * 140.0) + 0.25 * sin(turn * 19.0 - wave.y * 90.0);
        vec3 stands = mix(vec3(0.24, 0.27, 0.32), vec3(0.48, 0.52, 0.60), streak) * (1.0 - 0.45 * night);
        sky = mix(stands, sky, smoothstep(0.12, 0.40, up));
        float shine = 0.0;
        for (int i = 0; i < 4; i++) {
          vec3 l = normalize(vec3(i < 2 ? lamp.x : -lamp.x, lamp.y, i == 0 || i == 2 ? lamp.z : -lamp.z) - world);
          float d = max(dot(r, l), 0.0);
          shine += pow(d, 300.0) * 1.4 + pow(d, 24.0) * 0.3 + pow(d, 6.0) * 0.08;
        }
        shine *= 0.15 + night;
        // Anéis dos pingos batendo na água: um por quadrado de chão, cada um no seu tempo.
        vec2 cell = floor(world.xz * 1.3), within = fract(world.xz * 1.3) - 0.5;
        float seed = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453), age = fract(time * 1.4 + seed * 7.0);
        vec2 off = (vec2(fract(seed * 91.7), fract(seed * 47.3)) - 0.5) * 0.4;
        float ring = (1.0 - smoothstep(0.015, 0.05, abs(length(within - off) - age * 0.3))) * (1.0 - age) * (1.0 - smoothstep(18.0, 40.0, distance(world, cameraPosition)));
        float grazing = 0.34 + 0.4 * pow(1.0 - clamp(-v.y, 0.0, 1.0), 3.0);
        vec3 colour = sky + vec3(1.0, 0.97, 0.9) * shine + ring * mix(0.45, 0.3, night);
        gl_FragColor = vec4(colour, clamp(a * a * grazing + ring * a * 0.5 + shine * a, 0.0, 0.9));
      }`,
  });
  const water = new Mesh(new PlaneGeometry(pitch.length, pitch.width), material);
  water.rotation.x = -Math.PI / 2; water.position.y = 0.012;
  return { water, pools };
}

/** Respingos dos pés de quem corre dentro da água: um punhado de gotas que sobem e caem. */
const SPRAY = 480, BURST = 8, LIFE = 0.45;

function spray(): Points {
  const from = new Float32Array(SPRAY * 3), fly = new Float32Array(SPRAY * 3), born = new Float32Array(SPRAY).fill(-9);
  for (let i = 0; i < SPRAY; i++) { const [a, b, c] = spread(i + 11); fly.set([(a - 0.5) * 2.2, 0.9 + b * 1.6, (c - 0.5) * 2.2], i * 3); }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(from, 3)); geometry.setAttribute('fly', new BufferAttribute(fly, 3)); geometry.setAttribute('born', new BufferAttribute(born, 1));
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { time: { value: 0 } },
    vertexShader: `uniform float time; attribute vec3 fly; attribute float born; varying float fade;
      void main() {
        float age = time - born;
        vec3 p = position + fly * age; p.y -= 4.9 * age * age;
        fade = age < 0.0 || age > ${LIFE.toFixed(2)} || p.y < 0.0 ? 0.0 : 1.0 - age / ${LIFE.toFixed(2)};
        vec4 eye = viewMatrix * vec4(p, 1.0);
        gl_PointSize = fade > 0.0 ? clamp(60.0 / -eye.z, 1.0, 7.0) : 0.0;
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: 'varying float fade; void main() { if (fade <= 0.0 || length(gl_PointCoord - 0.5) > 0.5) discard; gl_FragColor = vec4(0.86, 0.90, 0.95, 0.75 * fade); }',
  });
  const points = new Points(geometry, material); points.frustumCulled = false; points.renderOrder = 4;
  return points;
}

export class Weather {
  readonly root = new Group();
  readonly #rain: ShaderMaterial | null = null;
  readonly #water: ShaderMaterial | null = null;
  readonly #spray: Points | null = null;
  readonly #pools: Pool[] = [];
  readonly #splashed = new Float32Array(22);
  #time = 0;
  #next = 0;
  constructor(sky: Sky, pitch: Pitch, weak: boolean, night: { value: number }) {
    const count = Math.round(DROPS[sky.rain] * (weak ? 0.5 : 1));
    if (count) { const lines = drops(count); this.#rain = lines.material as ShaderMaterial; this.root.add(lines); }
    if (sky.pitch !== 'flooded') return;
    const { water, pools } = puddles(pitch, night); this.#water = water.material as ShaderMaterial; this.#pools = pools;
    this.#spray = spray(); this.root.add(water, this.#spray);
  }
  /** `game`: segundos de jogo que passaram; com a imagem parada, a chuva para junto. `men`: onde está e a que velocidade vai cada atleta, como no quadro. */
  step(game: number, men: readonly { x: number; y: number; vx: number; vy: number; on: boolean }[]): void {
    this.#time = (this.#time + game) % 600;
    for (const m of [this.#rain, this.#water, this.#spray?.material as ShaderMaterial | undefined]) if (m) m.uniforms['time']!.value = this.#time;
    if (!this.#spray || !game) return;
    const from = this.#spray.geometry.attributes['position'] as BufferAttribute, born = this.#spray.geometry.attributes['born'] as BufferAttribute;
    let any = false;
    men.forEach((p, i) => {
      // Um punhado a cada passada, só de quem corre com o pé na água.
      if (!p.on || Math.hypot(p.vx, p.vy) < 1.6 || Math.abs(this.#time - this.#splashed[i]!) < 0.2) return;
      if (!this.#pools.some((w) => (w.x - p.x) ** 2 + (w.z + p.y) ** 2 < w.r * w.r)) return;
      this.#splashed[i] = this.#time; any = true;
      for (let k = 0; k < BURST; k++, this.#next = (this.#next + 1) % SPRAY) { from.setXYZ(this.#next, p.x, 0.04, -p.y); born.setX(this.#next, this.#time); }
    });
    if (any) { from.needsUpdate = true; born.needsUpdate = true; }
  }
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
