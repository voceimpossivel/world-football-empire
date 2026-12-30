import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useUi } from '../app/context.tsx';
import type { ClubLook } from '../app/identity.ts';
import type { Arena } from '../match3d/arena.ts';
import { frugal } from './athlete.tsx';
import type { GroundPlan } from './ground.tsx';
import { Button } from './kit.tsx';

/** O estádio do clube em 3D, o mesmo da partida, que gira com o dedo, o mouse ou as setas. Sem 3D, a página mostra `children`. */
export function ArenaView({ name, capacity, plan, club, children }: { name: string; capacity: number; plan: GroundPlan | null; club: ClubLook; children: ReactNode }) {
  const { i18n: { t }, prefs } = useUi(), canvas = useRef<HTMLCanvasElement>(null), scene = useRef<Arena | null>(null), from = useRef<number | null>(null);
  const [state, setState] = useState<'wait' | 'ready' | 'none'>('wait'), [night, setNight] = useState(false);
  const wants = prefs.pitch && !frugal(), { main, second } = club.colours ?? {}, shape = JSON.stringify(plan);
  const spin = (by: number) => { const at = scene.current?.turn(by); if (at !== undefined) canvas.current!.setAttribute('aria-valuenow', String(at)); };
  useEffect(() => {
    if (!wants) { setState('none'); return; }
    let on = true;
    setState('wait'); setNight(false);
    const still = prefs.motion || matchMedia('(prefers-reduced-motion: reduce)').matches;
    void import('../match3d/arena.ts').then((m) => m.arena(canvas.current!, club, { name, capacity, plan }, !still, () => on)).then((a) => {
      if (!a) return;
      if (!on) { a.dispose(); return; }
      scene.current = a; canvas.current!.setAttribute('aria-valuenow', String(a.turn(0))); setState('ready');
    }).catch(() => { if (on) setState('none'); });
    return () => { on = false; scene.current?.dispose(); scene.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, capacity, shape, club.name, main, second, wants, prefs.motion]);
  if (state === 'none') return children;
  return (
    <figure className="arena" data-state={state}>
      <canvas key={[name, capacity, shape, club.name, main, second, wants, prefs.motion].join('|')} ref={canvas} role="slider" tabIndex={0} aria-label={t('arena.turn', { name })} aria-valuemin={-180} aria-valuemax={180}
        onKeyDown={(e) => { const by = e.key === 'ArrowLeft' ? -0.25 : e.key === 'ArrowRight' ? 0.25 : 0; if (by) { e.preventDefault(); spin(by); } }}
        onPointerDown={(e) => { from.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (from.current === null) return; spin((from.current - e.clientX) / 160); from.current = e.clientX; }}
        onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }} />
      {state === 'wait' ? <p className="loading" role="status">{t('app.loading')}</p> : <Button aria-pressed={night} onClick={() => { scene.current?.night(!night); setNight(!night); }}>{t('arena.night')}</Button>}
    </figure>
  );
}
