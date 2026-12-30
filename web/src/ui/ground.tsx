import { useId } from 'react';
import type { Routes } from '../api/v1.gen.ts';

export type GroundPlan = NonNullable<NonNullable<Routes['getClubStadium']['response']['home']>['plan']>;
type Side = 'main' | 'opposite' | 'left' | 'right';
const SIDES: readonly Side[] = ['main', 'opposite', 'left', 'right'];

/** Campo de 105 por 68 no meio de 240 por 190, visto de cima, uma unidade por metro. */
const FIELD = { x: 67.5, y: 61, w: 105, h: 68 }, MIDDLE = { x: 120, y: 95 };
/** Quanto do lance de arquibancada a cobertura tapa, de fora para dentro. */
const ROOF = { full: .7, partial: .4 } as const;

/**
 * Desenho do estádio visto de cima, só com o que se sabe dele: contorno, pista, anéis, cobertura de cada lado e tamanho.
 * Sem contorno conhecido a tela não desenha nada.
 */
export function GroundShape({ plan, capacity, label }: { plan: GroundPlan; capacity: number; label: string }) {
  const id = useId();
  const { outline } = plan;
  // Uma elipse que não corte os cantos do campo precisa de mais espaço que um retângulo; a pista também.
  const gap = outline === 'oval' || plan.track ? { x: 20, y: 17 } : { x: 6, y: 6 };
  /** Lado sem número conhecido acompanha o lado mais alto; 0 é lado sem arquibancada. */
  const known = SIDES.map((s) => plan.stands?.[s].tiers ?? 0), most = Math.max(1, Math.min(4, Math.max(...known)));
  const tiers = (s: Side) => Math.min(4, plan.stands?.[s].tiers ?? most);
  const deep = Math.min(42, 8 + 30 * Math.sqrt(capacity / 80_000)), depth = (s: Side) => (deep * tiers(s)) / most;
  /** Contorno a uma parte da profundidade de cada lado: 0 é a beira do campo, 1 é o muro. */
  const at = (part: number) => {
    const x = FIELD.x - gap.x - depth('left') * part, y = FIELD.y - gap.y - depth('main') * part;
    const width = FIELD.x + FIELD.w + gap.x + depth('right') * part - x, height = FIELD.y + FIELD.h + gap.y + depth('opposite') * part - y;
    return { x, y, width, height, ...(outline === 'oval' ? { rx: width / 2, ry: height / 2 } : { rx: outline === 'rounded' ? 14 + 16 * part : 2 }) };
  };
  const wall = at(1), l = wall.x, r = wall.x + wall.width, top = wall.y, low = wall.y + wall.height, c = `${MIDDLE.x},${MIDDLE.y}`;
  const wedge: Record<Side, string> = { main: `${l},${top} ${r},${top} ${c}`, opposite: `${l},${low} ${r},${low} ${c}`, left: `${l},${top} ${l},${low} ${c}`, right: `${r},${top} ${r},${low} ${c}` };
  const hole = (name: string, part: number) => <mask id={`${id}${name}`}><rect width="240" height="190" fill="#fff" /><rect {...at(part)} fill="#000" /></mask>;
  return (
    <svg className="ground-shape" viewBox="0 0 240 190" role="img" aria-label={label}>
      <defs>
        {hole('m', 0)}{hole('full', 1 - ROOF.full)}{hole('partial', 1 - ROOF.partial)}
        <clipPath id={`${id}w`}><rect {...wall} /></clipPath>
        {SIDES.map((s) => <clipPath key={s} id={`${id}${s}`}><polygon points={wedge[s]} /></clipPath>)}
      </defs>
      <g mask={`url(#${id}m)`}>
        <rect className="seats" {...wall} />
        <g clipPath={`url(#${id}w)`}><rect className="stairs" {...at(.5)} strokeWidth={deep} /></g>
        {[...Array(most - 1).keys()].map((n) => <rect key={n} className="aisle" {...at((n + 1) / most)} />)}
        {plan.stands && SIDES.map((s) => { const roof = plan.stands![s].roof; return (roof === 'full' || roof === 'partial') && <g key={s} mask={`url(#${id}${roof})`}><rect className="roof" {...wall} clipPath={`url(#${id}${s})`} /></g>; })}
        {plan.corners === 'open' && <path className="gaps" d={`M${l} ${top}L${r} ${low}M${r} ${top}L${l} ${low}`} />}
      </g>
      <rect className="wall" {...wall} />
      {plan.track && <rect className="track" x={FIELD.x - 14} y={FIELD.y - 8} width={FIELD.w + 28} height={FIELD.h + 16} rx={42} />}
      <rect className="turf" x={FIELD.x} y={FIELD.y} width={FIELD.w} height={FIELD.h} />
      <path className="lines" d={`M${MIDDLE.x} ${FIELD.y}v${FIELD.h}M${FIELD.x} ${MIDDLE.y - 20}h16.5v40h-16.5M${FIELD.x + FIELD.w} ${MIDDLE.y - 20}h-16.5v40h16.5`} />
      <circle className="lines" cx={MIDDLE.x} cy={MIDDLE.y} r={9.15} />
    </svg>
  );
}
