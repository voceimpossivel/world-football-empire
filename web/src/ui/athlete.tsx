import { useEffect, useRef, useState } from 'react';
import type { ClubLook } from '../app/identity.ts';
import { useUi } from '../app/context.tsx';
import { Shirt } from './club.tsx';

export interface Athlete { id: string; name: string; club: ClubLook; keeper: boolean; heightCm?: number }
/** O modelo pesa alguns megabytes: quem pediu economia de dados fica com o desenho. */
export const frugal = () => (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;

interface Shot { name: string; birth: string; file: string; author: string; license: string; /** Largura da foto, esquerda e topo do recorte, em lados do recorte. */ box: [number, number, number] }
let shots: Promise<Map<string, Shot>> | null = null;
const shotsBy = () => shots ??= Promise.all([import('../app/photos.json'), import('../app/face-boxes.json')]).then(([photos, boxes]) => {
  const at = boxes.default as unknown as Record<string, Shot['box']>;
  return new Map((photos.default as Omit<Shot, 'box'>[]).flatMap((p) => { const box = at[p.file]; return box ? [[`${p.name}|${p.birth}`, { ...p, box }] as const] : []; }));
});

/** Rosto na lista: recorte da foto de licença livre de um adulto. Sem foto com rosto claro, sem o arquivo ou antes dos 18 anos fica a camisa; autor e licença estão na ficha. */
export function Face({ birthDate, age, ...who }: Athlete & { birthDate: string; age: number }) {
  const [shot, setShot] = useState<Shot | null>(null), [ready, setReady] = useState(false), grown = age >= 18;
  useEffect(() => {
    let on = true;
    setShot(null); setReady(false);
    if (grown && !frugal()) void shotsBy().then((all) => { if (on) setShot(all.get(`${who.name}|${birthDate}`) ?? null); }, () => { /* sem a lista fica a camisa */ });
    return () => { on = false; };
  }, [who.name, birthDate, grown]);
  const [wide, left, top] = shot?.box ?? [1, 0, 0];
  return <>
    {shot && <span className="jersey face" data-ready={ready || undefined} title={`${shot.author} · ${shot.license}`}><img src={`/photos/${shot.file}`} alt="" loading="lazy" style={{ width: `${wide * 100}%`, left: `${-left * 100}%`, top: `${-top * 100}%` }} onLoad={() => setReady(true)} onError={() => setShot(null)} /></span>}
    {!ready && <Jersey {...who} />}
  </>;
}

/** Camisa do atleta em 3D, de costas e sem corpo: cor de pele e cabelo inventados não aparecem em lista de gente real. O desenho simples fica no lugar até ela ficar pronta, ou de vez se o 3D estiver desligado. */
export function Jersey({ id, name, club, keeper, large = false }: Athlete & { large?: boolean }) {
  const { prefs } = useUi(), ref = useRef<HTMLSpanElement>(null), [url, setUrl] = useState<string | null>(null);
  const { main, second } = club.colours ?? {};
  useEffect(() => {
    setUrl(null);
    if (!prefs.pitch || frugal()) return;
    let on = true;
    // Só entra na fila o que está à vista ou quase.
    const eye = new IntersectionObserver((seen) => {
      if (!seen.some((e) => e.isIntersecting)) return;
      eye.disconnect();
      void import('../match3d/studio.ts').then((s) => s.jersey({ id, name, club, keeper }, () => on, large ? 480 : undefined)).then((u) => { if (on) setUrl(u); }).catch(() => { /* sem WebGL ou sem rede: fica o desenho */ });
    }, { rootMargin: '200px' });
    eye.observe(ref.current!);
    return () => { on = false; eye.disconnect(); };
    // `club` muda de objeto a cada leitura; o que importa são o nome e as cores.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, name, club.name, main, second, keeper, large, prefs.pitch]);
  return <span className="jersey" ref={ref} aria-hidden="true">{url ? <img src={url} alt="" /> : <Shirt club={club} keeper={keeper} />}</span>;
}

/** O atleta, que gira com o dedo, o mouse ou as setas. */
export function Stand({ id, name, club, keeper, heightCm }: Athlete) {
  const { i18n: { t }, prefs } = useUi(), canvas = useRef<HTMLCanvasElement>(null), turn = useRef<((by: number) => number) | null>(null), from = useRef<number | null>(null);
  const [state, setState] = useState<'wait' | 'known' | 'invented' | 'none'>('wait');
  const spin = (by: number) => { const at = turn.current?.(by); if (at !== undefined) canvas.current!.setAttribute('aria-valuenow', String(at)); };
  const { main, second } = club.colours ?? {}, wants = prefs.pitch && !frugal();
  useEffect(() => {
    if (!wants) { setState('none'); return; }
    let on = true, end = () => { /* nada aberto ainda */ };
    setState('wait');
    const still = prefs.motion || matchMedia('(prefers-reduced-motion: reduce)').matches;
    void import('../match3d/studio.ts').then((s) => s.stand(canvas.current!, { id, name, club, keeper, ...(heightCm ? { heightCm } : {}) }, !still, () => on)).then((s) => {
      if (!s) return;
      if (!on) { s.dispose(); return; }
      end = s.dispose; turn.current = s.turn; canvas.current!.setAttribute('aria-valuenow', String(s.turn(0))); setState(s.known ? 'known' : 'invented');
    }).catch(() => { if (on) setState('none'); });
    return () => { on = false; turn.current = null; end(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, name, club.name, main, second, keeper, heightCm, wants, prefs.motion]);
  if (state === 'none') return <Shirt club={club} keeper={keeper} />;
  return (
    <figure className="stand" data-state={state}>
      <canvas key={[id, club.name, main, second, keeper, heightCm, wants, prefs.motion].join('|')} ref={canvas} role="slider" tabIndex={0} aria-label={t('athlete.turn', { name })} aria-valuemin={-180} aria-valuemax={180} aria-valuetext={t(state === 'known' ? 'athlete.known' : 'athlete.invented')}
        onKeyDown={(e) => { const by = e.key === 'ArrowLeft' ? -0.35 : e.key === 'ArrowRight' ? 0.35 : 0; if (by) { e.preventDefault(); spin(by); } }}
        onPointerDown={(e) => { from.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (from.current === null) return; spin((e.clientX - from.current) / 90); from.current = e.clientX; }}
        onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }} />
      {state !== 'wait' && <figcaption>{t(state === 'known' ? 'athlete.known' : 'athlete.invented')}</figcaption>}
    </figure>
  );
}
